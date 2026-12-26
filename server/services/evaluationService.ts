import type {
  Evaluation,
  EvaluationConfig,
  EvaluationCriterion,
  EvaluationCriterionSnapshot,
  EvaluationRevision,
  ExpoDatabase,
  Judge,
  Team,
} from '../../src/shared/types.ts';
import {
  calculateEvaluation,
  normalizeAssignedRooms,
  resolveCanonicalRoomNo,
} from '../../src/shared/evaluationUtils.ts';
import { generateId } from '../auth.ts';
import { ensureDbShape, runDbMutation, saveDb } from '../store.ts';
import { AuthWorkflowError } from './signupService.ts';

const submissionLocks = new Set<string>();

export function getEvaluationConfig(db: ExpoDatabase): EvaluationConfig {
  ensureDbShape(db);
  return (
    db.meta.evaluationConfig ?? {
      version: 1,
      published: true,
      allowDecimals: false,
      roundName: 'Final Evaluation Round',
    }
  );
}

export function getActiveCriteria(db: ExpoDatabase): EvaluationCriterion[] {
  return [...db.criteria]
    .filter((c) => c.isActive !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function getAllCriteria(db: ExpoDatabase): EvaluationCriterion[] {
  return [...db.criteria].sort((a, b) => a.sortOrder - b.sortOrder);
}

function findAuthorizedJudge(db: ExpoDatabase, userId: string, email: string): Judge | null {
  const emailLower = email.trim().toLowerCase();
  const judge = db.judges.find(
    (j) => j.userId === userId || j.email.trim().toLowerCase() === emailLower,
  );
  if (!judge || judge.isActive === false) return null;
  return judge;
}

export function isTeamAssignedToJudge(
  db: ExpoDatabase,
  judge: Judge,
  team: Team,
): boolean {
  if (team.isActive === false) return false;
  if (judge.assignedTeamIds.includes(team.id)) return true;
  const teamRoom = resolveCanonicalRoomNo(team.roomNo, db.rooms);
  if (!teamRoom) return false;
  const judgeRooms = new Set(normalizeAssignedRooms(judge.assignedRooms, db.rooms));
  return judgeRooms.has(teamRoom);
}

export function getJudgeWorkspace(
  db: ExpoDatabase,
  auth: { sub: string; email: string },
) {
  ensureDbShape(db);
  const judge = findAuthorizedJudge(db, auth.sub, auth.email);
  const evalConfig = getEvaluationConfig(db);
  const publishedCriteria = evalConfig.published ? getActiveCriteria(db) : [];

  if (!judge) {
    return {
      judge: null,
      evaluationConfig: evalConfig,
      criteria: publishedCriteria,
      teams: [],
      stats: {
        assignedRooms: 0,
        assignedTeams: 0,
        completedEvaluations: 0,
        pendingEvaluations: 0,
        savedDrafts: 0,
        reopenedCount: 0,
        progressPct: 0,
      },
    };
  }

  const normalizedRooms = normalizeAssignedRooms(judge.assignedRooms, db.rooms);
  const roomSet = new Set(normalizedRooms);
  const teamIdSet = new Set(judge.assignedTeamIds);

  const seenTeamIds = new Set<string>();
  const allocatedTeams = db.teams
    .filter((t) => {
      if (t.isActive === false || seenTeamIds.has(t.id)) return false;
      const canonicalTeamRoom = resolveCanonicalRoomNo(t.roomNo, db.rooms);
      const matched =
        teamIdSet.has(t.id) || (canonicalTeamRoom !== '' && roomSet.has(canonicalTeamRoom));
      if (matched) seenTeamIds.add(t.id);
      return matched;
    })
    .map((t) => {
      const canonicalRoom = resolveCanonicalRoomNo(t.roomNo, db.rooms);
      const teamMembers = db.members.filter((m) => m.teamId === t.id);
      const leader = teamMembers.find((m) => m.isLeader) ?? teamMembers[0];
      const ev =
        db.evaluations.find((e) => e.teamId === t.id && e.judgeId === judge.id) ?? null;

      return {
        ...t,
        roomNo: canonicalRoom,
        leaderName: leader?.fullName ?? '',
        memberCount: teamMembers.length,
        presentCount: teamMembers.filter((m) => m.present).length,
        // Expose only safe non-PII participant information (omit email & phone)
        members: teamMembers.map((m) => ({
          id: m.id,
          fullName: m.fullName,
          studentCode: m.studentCode,
          isLeader: m.isLeader,
          present: m.present,
        })),
        evaluation: ev,
      };
    })
    .sort((a, b) => a.teamCode.localeCompare(b.teamCode));

  let completedEvaluations = 0;
  let savedDrafts = 0;
  let reopenedCount = 0;

  for (const t of allocatedTeams) {
    const st = t.evaluation?.status ?? (t.evaluation ? 'submitted' : null);
    if (st === 'submitted') completedEvaluations += 1;
    else if (st === 'draft') savedDrafts += 1;
    else if (st === 'reopened') reopenedCount += 1;
  }

  const assignedTeams = allocatedTeams.length;
  const pendingEvaluations = Math.max(0, assignedTeams - completedEvaluations);
  const progressPct =
    assignedTeams > 0 ? Math.round((completedEvaluations / assignedTeams) * 100) : 0;

  return {
    judge: {
      ...judge,
      assignedRooms: normalizedRooms,
    },
    evaluationConfig: evalConfig,
    criteria: publishedCriteria,
    teams: allocatedTeams,
    stats: {
      assignedRooms: normalizedRooms.length,
      assignedTeams,
      completedEvaluations,
      pendingEvaluations,
      savedDrafts,
      reopenedCount,
      progressPct,
    },
  };
}

function buildCriteriaSnapshot(criteria: EvaluationCriterion[]): EvaluationCriterionSnapshot[] {
  return criteria.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    maxMarks: c.maxMarks,
    sortOrder: c.sortOrder,
  }));
}

export async function saveEvaluationDraft(
  _db: ExpoDatabase,
  auth: { sub: string; email: string },
  payload: {
    teamId: string;
    scores: Record<string, unknown>;
    comments?: string;
    suggestions?: string;
  },
): Promise<{ evaluation: Evaluation }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const judge = findAuthorizedJudge(db, auth.sub, auth.email);
    if (!judge) {
      throw new AuthWorkflowError('Judge profile unavailable or access disabled.', 403);
    }

    const team = db.teams.find((t) => t.id === payload.teamId);
    if (!team || team.isActive === false) {
      throw new AuthWorkflowError('Team not found.', 404);
    }
    if (!isTeamAssignedToJudge(db, judge, team)) {
      throw new AuthWorkflowError('This team is not assigned to your room or panel.', 403);
    }

    const evalConfig = getEvaluationConfig(db);
    if (!evalConfig.published) {
      throw new AuthWorkflowError(
        'Evaluation criteria have not been published by the administrator yet.',
        400,
      );
    }
    const activeCriteria = getActiveCriteria(db);
    if (activeCriteria.length === 0) {
      throw new AuthWorkflowError('Evaluation criteria are not configured.', 400);
    }

    let existing = db.evaluations.find((e) => e.teamId === team.id && e.judgeId === judge.id);
    if (existing && (existing.status ?? 'submitted') === 'submitted') {
      throw new AuthWorkflowError(
        'This evaluation has already been submitted. Request an administrator to reopen it before making edits.',
        409,
      );
    }

    const criteriaToValidate =
      existing?.status === 'reopened' && existing.criteriaSnapshot?.length
        ? existing.criteriaSnapshot.map((s) => ({ ...s, isActive: true }))
        : activeCriteria;

    const calc = calculateEvaluation(criteriaToValidate, payload.scores, {
      allowDecimals: evalConfig.allowDecimals,
      requireComplete: false,
    });
    if (calc.hasErrors) {
      const firstErr = Object.values(calc.criterionErrors).find(Boolean);
      throw new AuthWorkflowError(firstErr || 'Invalid criterion marks entered.', 400);
    }

    const now = new Date().toISOString();
    const cleanComments = (payload.comments ?? '').trim().slice(0, 2000);
    const cleanSuggestions = (payload.suggestions ?? '').trim().slice(0, 2000);

    if (existing) {
      existing.scores = calc.cleanScores;
      existing.totalScore = calc.totalAwarded;
      existing.maxTotal = calc.totalMaximum;
      existing.percentage = calc.percentage;
      existing.comments = cleanComments;
      existing.suggestions = cleanSuggestions;
      existing.updatedAt = now;
      if (!existing.status) existing.status = 'draft';
    } else {
      existing = {
        id: generateId('ev'),
        teamId: team.id,
        judgeId: judge.id,
        evaluationRound: evalConfig.roundName,
        criteriaVersion: evalConfig.version,
        criteriaSnapshot: buildCriteriaSnapshot(activeCriteria),
        status: 'draft',
        scores: calc.cleanScores,
        totalScore: calc.totalAwarded,
        maxTotal: calc.totalMaximum,
        percentage: calc.percentage,
        comments: cleanComments,
        suggestions: cleanSuggestions,
        createdAt: now,
        updatedAt: now,
        revisionCount: 0,
        history: [],
      };
      db.evaluations.push(existing);
    }

    await saveDb();
    return { evaluation: existing };
  });
}

export async function deleteEvaluationDraft(
  _db: ExpoDatabase,
  auth: { sub: string; email: string },
  teamId: string,
): Promise<void> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const judge = findAuthorizedJudge(db, auth.sub, auth.email);
    if (!judge) {
      throw new AuthWorkflowError('Judge profile unavailable or access disabled.', 403);
    }
    const idx = db.evaluations.findIndex((e) => e.teamId === teamId && e.judgeId === judge.id);
    if (idx === -1) {
      throw new AuthWorkflowError('Saved draft not found.', 404);
    }
    const ev = db.evaluations[idx];
    if ((ev.status ?? 'submitted') !== 'draft') {
      throw new AuthWorkflowError(
        'Submitted or reopened evaluations cannot be deleted.',
        409,
      );
    }
    db.evaluations.splice(idx, 1);
    await saveDb();
  });
}

export async function submitJudgeEvaluation(
  _db: ExpoDatabase,
  auth: { sub: string; email: string },
  payload: {
    teamId: string;
    scores: Record<string, unknown>;
    comments?: string;
    suggestions?: string;
  },
): Promise<{ evaluation: Evaluation }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const judge = findAuthorizedJudge(db, auth.sub, auth.email);
    if (!judge) {
      throw new AuthWorkflowError('Judge profile unavailable or access disabled.', 403);
    }

    const lockKey = `${judge.id}:${payload.teamId}`;
    if (submissionLocks.has(lockKey)) {
      throw new AuthWorkflowError(
        'Submission already in progress for this team. Please wait.',
        409,
      );
    }
    submissionLocks.add(lockKey);

    try {
      const team = db.teams.find((t) => t.id === payload.teamId);
      if (!team || team.isActive === false) {
        throw new AuthWorkflowError('Team not found.', 404);
      }
      if (!isTeamAssignedToJudge(db, judge, team)) {
        throw new AuthWorkflowError('This team is not assigned to your room or panel.', 403);
      }

      const evalConfig = getEvaluationConfig(db);
      if (!evalConfig.published) {
        throw new AuthWorkflowError(
          'Evaluation criteria are not published yet. Contact your event administrator.',
          400,
        );
      }
      const activeCriteria = getActiveCriteria(db);
      if (activeCriteria.length === 0) {
        throw new AuthWorkflowError('Evaluation criteria are not configured.', 400);
      }

      let existing = db.evaluations.find((e) => e.teamId === team.id && e.judgeId === judge.id);
      if (existing && (existing.status ?? 'submitted') === 'submitted') {
        throw new AuthWorkflowError(
          'Evaluation already submitted for this team. Only an administrator can reopen submitted evaluations.',
          409,
        );
      }

      const isResubmission = existing?.status === 'reopened';
      const applicableCriteria =
        isResubmission && existing?.criteriaSnapshot?.length
          ? existing.criteriaSnapshot.map((s) => ({ ...s, isActive: true }))
          : activeCriteria;

      const calc = calculateEvaluation(applicableCriteria, payload.scores, {
        allowDecimals: evalConfig.allowDecimals,
        requireComplete: true,
      });
      if (!calc.isComplete || calc.hasErrors) {
        const firstErr = Object.values(calc.criterionErrors).find(Boolean);
        throw new AuthWorkflowError(
          firstErr || 'Complete all evaluation criteria with valid marks before submitting.',
          400,
        );
      }

      const now = new Date().toISOString();
      const cleanComments = (payload.comments ?? '').trim().slice(0, 2000);
      const cleanSuggestions = (payload.suggestions ?? '').trim().slice(0, 2000);

      if (existing) {
        const prevRevision = existing.history?.length
          ? existing.history[existing.history.length - 1]
          : undefined;
        const nextRevNum = (existing.revisionCount ?? 0) + 1;
        const rev: EvaluationRevision = {
          revision: nextRevNum,
          action: isResubmission ? 'resubmitted' : 'submitted',
          actorEmail: judge.email,
          actorName: judge.fullName,
          ...(isResubmission && prevRevision
            ? {
                previousScores: prevRevision.scores,
                previousTotal: prevRevision.totalScore,
                previousMaxTotal: prevRevision.maxTotal,
              }
            : {}),
          scores: calc.cleanScores,
          totalScore: calc.totalAwarded,
          maxTotal: calc.totalMaximum,
          percentage: calc.percentage,
          remarks: cleanComments,
          suggestions: cleanSuggestions,
          timestamp: now,
        };
        existing.criteriaVersion = existing.criteriaVersion ?? evalConfig.version;
        if (!existing.criteriaSnapshot?.length) {
          existing.criteriaSnapshot = buildCriteriaSnapshot(applicableCriteria);
        }
        existing.evaluationRound = existing.evaluationRound ?? evalConfig.roundName;
        existing.status = 'submitted';
        existing.scores = calc.cleanScores;
        existing.totalScore = calc.totalAwarded;
        existing.maxTotal = calc.totalMaximum;
        existing.percentage = calc.percentage;
        existing.comments = cleanComments;
        existing.suggestions = cleanSuggestions;
        existing.updatedAt = now;
        existing.submittedAt = now;
        existing.revisionCount = nextRevNum;
        existing.history = [...(existing.history ?? []), rev];
      } else {
        const rev: EvaluationRevision = {
          revision: 1,
          action: 'submitted',
          actorEmail: judge.email,
          actorName: judge.fullName,
          scores: calc.cleanScores,
          totalScore: calc.totalAwarded,
          maxTotal: calc.totalMaximum,
          percentage: calc.percentage,
          remarks: cleanComments,
          suggestions: cleanSuggestions,
          timestamp: now,
        };
        existing = {
          id: generateId('ev'),
          teamId: team.id,
          judgeId: judge.id,
          evaluationRound: evalConfig.roundName,
          criteriaVersion: evalConfig.version,
          criteriaSnapshot: buildCriteriaSnapshot(applicableCriteria),
          status: 'submitted',
          scores: calc.cleanScores,
          totalScore: calc.totalAwarded,
          maxTotal: calc.totalMaximum,
          percentage: calc.percentage,
          comments: cleanComments,
          suggestions: cleanSuggestions,
          createdAt: now,
          updatedAt: now,
          submittedAt: now,
          revisionCount: 1,
          history: [rev],
        };
        db.evaluations.push(existing);
      }

      await saveDb();
      return { evaluation: existing };
    } finally {
      submissionLocks.delete(lockKey);
    }
  });
}

export async function reopenEvaluation(
  _db: ExpoDatabase,
  params: { evaluationId: string; adminEmail: string; reason: string },
): Promise<{ evaluation: Evaluation }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cleanReason = params.reason.trim();
    if (cleanReason.length < 3 || cleanReason.length > 600) {
      throw new AuthWorkflowError('Provide a reason (3–600 characters) for reopening.', 400);
    }
    const ev = db.evaluations.find((e) => e.id === params.evaluationId);
    if (!ev) {
      throw new AuthWorkflowError('Evaluation record not found.', 404);
    }
    if ((ev.status ?? 'submitted') !== 'submitted') {
      throw new AuthWorkflowError('Only submitted evaluations can be reopened.', 409);
    }

    const now = new Date().toISOString();
    const revNum = (ev.revisionCount ?? 1) + 1;
    const pct =
      typeof ev.percentage === 'number'
        ? ev.percentage
        : ev.maxTotal > 0
          ? Number(((ev.totalScore / ev.maxTotal) * 100).toFixed(2))
          : 0;

    const historyEntry: EvaluationRevision = {
      revision: revNum,
      action: 'reopened',
      actorEmail: params.adminEmail,
      reason: cleanReason,
      previousScores: { ...ev.scores },
      previousTotal: ev.totalScore,
      previousMaxTotal: ev.maxTotal,
      scores: { ...ev.scores },
      totalScore: ev.totalScore,
      maxTotal: ev.maxTotal,
      percentage: pct,
      remarks: ev.comments,
      suggestions: ev.suggestions,
      timestamp: now,
    };

    ev.status = 'reopened';
    ev.reopenedAt = now;
    ev.reopenedBy = params.adminEmail;
    ev.reopenedReason = cleanReason;
    ev.revisionCount = revNum;
    ev.updatedAt = now;
    ev.history = [...(ev.history ?? []), historyEntry];

    await saveDb();
    return { evaluation: ev };
  });
}

export type TeamEvalStatus =
  | 'UNASSIGNED'
  | 'NOT_STARTED'
  | 'PARTIALLY_EVALUATED'
  | 'COMPLETED';

export function buildAdminEvaluationsPayload(db: ExpoDatabase) {
  ensureDbShape(db);
  const evalConfig = getEvaluationConfig(db);
  const allCriteria = getAllCriteria(db);
  const activeCriteria = getActiveCriteria(db);
  const currentMaxTotal = activeCriteria.reduce((s, c) => s + Number(c.maxMarks), 0);

  const activeJudges = db.judges.filter((j) => j.isActive !== false);
  const judgeById = new Map(db.judges.map((j) => [j.id, j]));
  const teamById = new Map(db.teams.map((t) => [t.id, t]));

  // Authoritative counts & room/team maps
  const assignedJudgesByTeam = new Map<string, Judge[]>();
  const activeTeams = db.teams.filter((t) => t.isActive !== false);

  for (const t of activeTeams) {
    const tRoom = resolveCanonicalRoomNo(t.roomNo, db.rooms);
    const assigned = activeJudges.filter((j) => {
      if (j.assignedTeamIds.includes(t.id)) return true;
      if (!tRoom) return false;
      const roomsSet = new Set(normalizeAssignedRooms(j.assignedRooms, db.rooms));
      return roomsSet.has(tRoom);
    });
    assignedJudgesByTeam.set(t.id, assigned);
  }

  let expectedEvaluations = 0;
  let submittedEvaluations = 0;
  let savedDrafts = 0;
  let fullyEvaluatedTeams = 0;
  let partiallyEvaluatedTeams = 0;
  let teamsAwaitingEvaluation = 0;
  let teamsRequiringEvaluation = 0;

  const teamRowsRaw = activeTeams.map((t) => {
    const canonicalRoom = resolveCanonicalRoomNo(t.roomNo, db.rooms);
    const expectedJudges = assignedJudgesByTeam.get(t.id) ?? [];
    const teamAllEvals = db.evaluations.filter((e) => e.teamId === t.id);
    const teamSubmitted = teamAllEvals.filter((e) => (e.status ?? 'submitted') === 'submitted');
    const teamDrafts = teamAllEvals.filter((e) => e.status === 'draft');
    const teamReopened = teamAllEvals.filter((e) => e.status === 'reopened');

    if (expectedJudges.length > 0) {
      teamsRequiringEvaluation += 1;
      expectedEvaluations += expectedJudges.length;
    }

    const expectedJudgeIds = new Set(expectedJudges.map((j) => j.id));
    const completedAssignedJudges = teamSubmitted.filter((e) => expectedJudgeIds.has(e.judgeId));

    let status: TeamEvalStatus;
    if (expectedJudges.length === 0) {
      status = 'UNASSIGNED';
      teamsAwaitingEvaluation += 1;
    } else if (teamSubmitted.length === 0) {
      status = 'NOT_STARTED';
      teamsAwaitingEvaluation += 1;
    } else if (completedAssignedJudges.length >= expectedJudges.length) {
      status = 'COMPLETED';
      fullyEvaluatedTeams += 1;
    } else {
      status = 'PARTIALLY_EVALUATED';
      partiallyEvaluatedTeams += 1;
    }

    // Equal-weight normalized average across official submitted evaluations (supports differing max totals cleanly)
    const avgPercentage =
      teamSubmitted.length > 0
        ? Number(
            (
              teamSubmitted.reduce((sum, e) => {
                const pct =
                  typeof e.percentage === 'number'
                    ? e.percentage
                    : e.maxTotal > 0
                      ? (e.totalScore / e.maxTotal) * 100
                      : 0;
                return sum + pct;
              }, 0) / teamSubmitted.length
            ).toFixed(2),
          )
        : null;

    const allSameMax =
      teamSubmitted.length > 0 &&
      teamSubmitted.every((e) => Number(e.maxTotal) === Number(teamSubmitted[0].maxTotal));
    const referenceMax = allSameMax
      ? Number(teamSubmitted[0].maxTotal)
      : currentMaxTotal || 100;
    const avgScore =
      avgPercentage !== null
        ? Number(((avgPercentage / 100) * referenceMax).toFixed(2))
        : 0;

    const buildDetailItem = (e: Evaluation) => {
      const j = judgeById.get(e.judgeId);
      const pct =
        typeof e.percentage === 'number'
          ? e.percentage
          : e.maxTotal > 0
            ? Number(((e.totalScore / e.maxTotal) * 100).toFixed(2))
            : 0;
      return {
        evaluationId: e.id,
        judgeId: e.judgeId,
        judgeName: j?.fullName ?? 'Judge',
        judgeEmail: j?.email,
        status: e.status ?? 'submitted',
        totalScore: e.totalScore,
        maxTotal: e.maxTotal,
        percentage: pct,
        scores: e.scores,
        comments: e.comments,
        suggestions: e.suggestions ?? '',
        submittedAt: e.submittedAt ?? e.updatedAt,
        reopenedAt: e.reopenedAt,
        reopenedBy: e.reopenedBy,
        reopenedReason: e.reopenedReason,
        revisionCount: e.revisionCount ?? 1,
        criteriaSnapshot: e.criteriaSnapshot ?? buildCriteriaSnapshot(activeCriteria),
        history: e.history ?? [],
      };
    };

    const details = teamSubmitted.map(buildDetailItem);
    const reopenedDetails = teamReopened.map(buildDetailItem);

    return {
      teamId: t.id,
      teamCode: t.teamCode,
      teamName: t.teamName,
      projectTitle: t.projectTitle,
      department: t.department,
      semester: t.semester,
      section: t.section,
      subject: t.subject,
      roomNo: canonicalRoom || 'Unassigned',
      expectedJudges: expectedJudges.length,
      completedJudges: completedAssignedJudges.length,
      submittedCount: teamSubmitted.length,
      draftCount: teamDrafts.length,
      reopenedCount: teamReopened.length,
      evalCount: teamSubmitted.length,
      avgScore,
      maxTotal: referenceMax,
      avgPercentage: avgPercentage ?? 0,
      status,
      details,
      reopenedDetails,
    };
  });

  // Official Competition Rankings: strictly finalized/submitted teams with assigned judges & submissions
  const rankEligible = teamRowsRaw
    .filter((r) => r.submittedCount > 0 && r.expectedJudges > 0)
    .sort((a, b) => {
      if (b.avgPercentage !== a.avgPercentage) return b.avgPercentage - a.avgPercentage;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      return a.teamCode.localeCompare(b.teamCode);
    });

  const rankByTeamId = new Map<string, number>();
  let currentRank = 0;
  let prevPct: number | null = null;
  rankEligible.forEach((row, idx) => {
    if (prevPct === null || row.avgPercentage < prevPct) {
      currentRank = idx + 1;
      prevPct = row.avgPercentage;
    }
    rankByTeamId.set(row.teamId, currentRank);
  });

  const rows = [...teamRowsRaw]
    .map((r) => ({
      ...r,
      officialRank: rankByTeamId.get(r.teamId) ?? null,
    }))
    .sort((a, b) => {
      if (a.officialRank !== null && b.officialRank !== null) {
        if (a.officialRank !== b.officialRank) return a.officialRank - b.officialRank;
        return a.teamCode.localeCompare(b.teamCode);
      }
      if (a.officialRank !== null) return -1;
      if (b.officialRank !== null) return 1;
      return b.submittedCount - a.submittedCount || a.teamCode.localeCompare(b.teamCode);
    });

  // Individual Judge-Team evaluation submissions (including reopened) for Criterion-wise Marks table
  const activeTeamIds = new Set(activeTeams.map((t) => t.id));
  const submissions = db.evaluations
    .filter((e) => (e.status ?? 'submitted') !== 'draft' && activeTeamIds.has(e.teamId))
    .map((e) => {
      const t = teamById.get(e.teamId);
      const j = judgeById.get(e.judgeId);
      const pct =
        typeof e.percentage === 'number'
          ? e.percentage
          : e.maxTotal > 0
            ? Number(((e.totalScore / e.maxTotal) * 100).toFixed(2))
            : 0;
      return {
        evaluationId: e.id,
        teamId: e.teamId,
        teamCode: t?.teamCode ?? '',
        teamName: t?.teamName ?? 'Removed Team',
        projectTitle: t?.projectTitle ?? '',
        department: t?.department ?? '',
        semester: t?.semester,
        section: t?.section ?? '',
        subject: t?.subject ?? '',
        roomNo: t ? resolveCanonicalRoomNo(t.roomNo, db.rooms) || 'Unassigned' : 'Unassigned',
        judgeId: e.judgeId,
        judgeName: j?.fullName ?? 'Judge',
        status: e.status ?? 'submitted',
        scores: e.scores,
        totalScore: e.totalScore,
        maxTotal: e.maxTotal,
        percentage: pct,
        comments: e.comments,
        suggestions: e.suggestions ?? '',
        criteriaVersion: e.criteriaVersion ?? 1,
        criteriaSnapshot: e.criteriaSnapshot ?? buildCriteriaSnapshot(activeCriteria),
        submittedAt: e.submittedAt ?? e.updatedAt,
        updatedAt: e.updatedAt,
        reopenedAt: e.reopenedAt,
        reopenedBy: e.reopenedBy,
        reopenedReason: e.reopenedReason,
        revisionCount: e.revisionCount ?? 1,
        history: e.history ?? [],
      };
    })
    .sort((a, b) => (b.submittedAt || b.updatedAt).localeCompare(a.submittedAt || a.updatedAt));

  for (const e of db.evaluations) {
    if (!activeTeamIds.has(e.teamId)) continue;
    const st = e.status ?? 'submitted';
    if (st === 'submitted') submittedEvaluations += 1;
    else if (st === 'draft') savedDrafts += 1;
  }

  // Room coverage metrics
  const roomCoverage = db.rooms.map((r) => {
    const canonical = resolveCanonicalRoomNo(r.roomNo, db.rooms);
    const roomTeams = activeTeams.filter(
      (t) => resolveCanonicalRoomNo(t.roomNo, db.rooms) === canonical,
    );
    const roomJudges = activeJudges.filter((j) =>
      normalizeAssignedRooms(j.assignedRooms, db.rooms).includes(canonical),
    );
    const roomTeamIds = new Set(roomTeams.map((t) => t.id));
    const roomJudgeIds = new Set(roomJudges.map((j) => j.id));

    const expected = roomTeams.length * roomJudges.length;
    const submitted = db.evaluations.filter(
      (e) =>
        roomTeamIds.has(e.teamId) &&
        roomJudgeIds.has(e.judgeId) &&
        (e.status ?? 'submitted') === 'submitted',
    ).length;
    const drafts = db.evaluations.filter(
      (e) =>
        roomTeamIds.has(e.teamId) &&
        roomJudgeIds.has(e.judgeId) &&
        e.status === 'draft',
    ).length;
    const pending = Math.max(0, expected - submitted);
    const progressPct = expected > 0 ? Math.min(100, Math.round((submitted / expected) * 100)) : 0;

    return {
      roomId: r.id,
      roomNo: canonical,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      teamsCount: roomTeams.length,
      judgesCount: roomJudges.length,
      assignedJudges: roomJudges.map((j) => ({
        id: j.id,
        fullName: j.fullName,
        email: j.email,
        organization: j.organization,
      })),
      teams: roomTeams.map((t) => ({
        id: t.id,
        teamCode: t.teamCode,
        teamName: t.teamName,
        projectTitle: t.projectTitle,
      })),
      expectedEvaluations: expected,
      submittedEvaluations: submitted,
      pendingEvaluations: pending,
      draftEvaluations: drafts,
      progressPct,
    };
  });

  // Judge-level progress summary
  const judgeProgress = activeJudges.map((j) => {
    const roomsNormalized = normalizeAssignedRooms(j.assignedRooms, db.rooms);
    const roomSet = new Set(roomsNormalized);
    const assigned = activeTeams.filter(
      (t) =>
        j.assignedTeamIds.includes(t.id) ||
        (resolveCanonicalRoomNo(t.roomNo, db.rooms) !== '' &&
          roomSet.has(resolveCanonicalRoomNo(t.roomNo, db.rooms))),
    );
    const assignedIds = new Set(assigned.map((t) => t.id));
    const judgeEvals = db.evaluations.filter(
      (e) => e.judgeId === j.id && assignedIds.has(e.teamId),
    );
    const completed = judgeEvals.filter((e) => (e.status ?? 'submitted') === 'submitted').length;
    const drafts = judgeEvals.filter((e) => e.status === 'draft').length;
    const reopened = judgeEvals.filter((e) => e.status === 'reopened').length;
    const pending = Math.max(0, assigned.length - completed);
    const progressPct =
      assigned.length > 0 ? Math.min(100, Math.round((completed / assigned.length) * 100)) : 0;

    return {
      judgeId: j.id,
      judgeName: j.fullName,
      organization: j.organization,
      assignedRooms: roomsNormalized,
      assignedTeams: assigned.length,
      completedEvaluations: completed,
      pendingEvaluations: pending,
      draftEvaluations: drafts,
      reopenedEvaluations: reopened,
      progressPct,
    };
  });

  const assignedJudgesCount = activeJudges.filter(
    (j) => normalizeAssignedRooms(j.assignedRooms, db.rooms).length > 0 || j.assignedTeamIds.length > 0,
  ).length;
  const uncoveredRooms = roomCoverage.filter((c) => c.teamsCount > 0 && c.judgesCount === 0).length;
  const overallProgressPct =
    expectedEvaluations > 0
      ? Math.min(100, Math.round((submittedEvaluations / expectedEvaluations) * 100))
      : 0;

  return {
    criteria: allCriteria,
    activeCriteria,
    evaluationConfig: evalConfig,
    summary: {
      totalJudges: db.judges.length,
      activeJudges: activeJudges.length,
      assignedJudges: assignedJudgesCount,
      totalTeams: activeTeams.length,
      teamsRequiringEvaluation,
      fullyEvaluatedTeams,
      partiallyEvaluatedTeams,
      teamsAwaitingEvaluation,
      expectedEvaluations,
      submittedEvaluations,
      savedDrafts,
      overallProgressPct,
      uncoveredRooms,
    },
    rows,
    submissions,
    roomCoverage,
    judgeProgress,
  };
}

function hasSubmittedEvaluationsOnCurrentConfig(db: ExpoDatabase): boolean {
  const ver = getEvaluationConfig(db).version;
  return db.evaluations.some(
    (e) =>
      (e.status ?? 'submitted') !== 'draft' &&
      (e.criteriaVersion ?? 1) === ver,
  );
}

function bumpVersionIfLocked(db: ExpoDatabase): void {
  const cfg = getEvaluationConfig(db);
  if (hasSubmittedEvaluationsOnCurrentConfig(db)) {
    cfg.version += 1;
    db.meta.evaluationConfig = cfg;
  }
}

export async function upsertCriterion(
  _db: ExpoDatabase,
  input: {
    id?: string;
    name: string;
    description: string;
    maxMarks: number;
    sortOrder?: number;
    isActive?: boolean;
  },
): Promise<{ criteria: EvaluationCriterion[]; evaluationConfig: EvaluationConfig }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const name = input.name.trim();
    const description = input.description.trim();
    const maxMarks = Math.round(Number(input.maxMarks));

    if (name.length < 2 || name.length > 120) {
      throw new AuthWorkflowError('Criterion name must be 2–120 characters.', 400);
    }
    if (description.length > 400) {
      throw new AuthWorkflowError('Description must be 400 characters or fewer.', 400);
    }
    if (!Number.isInteger(maxMarks) || maxMarks < 1 || maxMarks > 500) {
      throw new AuthWorkflowError('Maximum marks must be a whole number from 1 to 500.', 400);
    }

    bumpVersionIfLocked(db);
    const cfg = getEvaluationConfig(db);

    if (input.id) {
      const existing = db.criteria.find((c) => c.id === input.id);
      if (!existing) {
        throw new AuthWorkflowError('Criterion not found.', 404);
      }
      existing.name = name;
      existing.description = description;
      existing.maxMarks = maxMarks;
      if (typeof input.sortOrder === 'number') existing.sortOrder = input.sortOrder;
      if (typeof input.isActive === 'boolean') existing.isActive = input.isActive;
      existing.configVersion = cfg.version;
    } else {
      const maxSort = db.criteria.reduce((m, c) => Math.max(m, c.sortOrder), 0);
      db.criteria.push({
        id: generateId('cr'),
        name,
        description,
        maxMarks,
        sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : maxSort + 1,
        isActive: input.isActive ?? true,
        configVersion: cfg.version,
      });
    }

    await saveDb();
    return { criteria: getAllCriteria(db), evaluationConfig: cfg };
  });
}

export async function removeCriterion(
  _db: ExpoDatabase,
  criterionId: string,
): Promise<{ criteria: EvaluationCriterion[]; evaluationConfig: EvaluationConfig }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const idx = db.criteria.findIndex((c) => c.id === criterionId);
    if (idx === -1) {
      throw new AuthWorkflowError('Criterion not found.', 404);
    }
    const usedInHistory = db.evaluations.some(
      (e) =>
        (e.status ?? 'submitted') !== 'draft' &&
        (Object.prototype.hasOwnProperty.call(e.scores, criterionId) ||
          e.criteriaSnapshot?.some((s) => s.id === criterionId)),
    );
    if (usedInHistory) {
      throw new AuthWorkflowError(
        'Cannot delete a criterion referenced by existing submitted evaluations. Disable it instead to preserve historical records.',
        409,
      );
    }
    bumpVersionIfLocked(db);
    db.criteria.splice(idx, 1);
    // Re-sequence sortOrder cleanly
    getAllCriteria(db).forEach((c, i) => {
      c.sortOrder = i + 1;
    });
    await saveDb();
    return { criteria: getAllCriteria(db), evaluationConfig: getEvaluationConfig(db) };
  });
}

export async function reorderCriteria(
  _db: ExpoDatabase,
  orderedIds: string[],
): Promise<{ criteria: EvaluationCriterion[] }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const byId = new Map(db.criteria.map((c) => [c.id, c]));
    let order = 1;
    for (const id of orderedIds) {
      const c = byId.get(id);
      if (c) {
        c.sortOrder = order++;
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) {
      remaining.sortOrder = order++;
    }
    await saveDb();
    return { criteria: getAllCriteria(db) };
  });
}

export async function updateEvaluationConfig(
  _db: ExpoDatabase,
  patch: Partial<Pick<EvaluationConfig, 'published' | 'allowDecimals' | 'roundName'>>,
): Promise<{ evaluationConfig: EvaluationConfig }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = getEvaluationConfig(db);
    if (typeof patch.roundName === 'string') {
      const clean = patch.roundName.trim();
      if (clean.length < 2 || clean.length > 120) {
        throw new AuthWorkflowError('Round name must be 2–120 characters.', 400);
      }
      cfg.roundName = clean;
    }
    if (typeof patch.allowDecimals === 'boolean') {
      cfg.allowDecimals = patch.allowDecimals;
    }
    if (typeof patch.published === 'boolean') {
      if (patch.published && getActiveCriteria(db).length === 0) {
        throw new AuthWorkflowError('Add and enable at least one criterion before publishing.', 400);
      }
      cfg.published = patch.published;
      if (patch.published) cfg.publishedAt = new Date().toISOString();
    }
    db.meta.evaluationConfig = cfg;
    await saveDb();
    return { evaluationConfig: cfg };
  });
}
