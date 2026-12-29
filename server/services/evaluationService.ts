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
  buildAcademicGroupKey,
  normalizeSubjectCode,
  semesterToAcademicYear,
} from '../../src/shared/academicConfig.ts';
import {
  calculateEvaluation,
  normalizeAssignedRooms,
  normalizeDepartmentName,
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

export function getSubjectCriteria(
  db: ExpoDatabase,
  subjectCode?: string,
): EvaluationCriterion[] {
  const code = normalizeSubjectCode(subjectCode);
  if (!code || !db.subjectCriteria?.[code]) return [];
  return [...db.subjectCriteria[code]].sort((a, b) => a.sortOrder - b.sortOrder);
}

export function getActiveSubjectCriteria(
  db: ExpoDatabase,
  subjectCode?: string,
): EvaluationCriterion[] {
  return getSubjectCriteria(db, subjectCode).filter((c) => c.isActive !== false);
}

export function getCriteriaForTeam(
  db: ExpoDatabase,
  team?: Pick<Team, 'subjectCode' | 'subject'> | null,
): EvaluationCriterion[] {
  const code = normalizeSubjectCode(team?.subjectCode);
  if (code) {
    const subActive = getActiveSubjectCriteria(db, code);
    if (subActive.length > 0) return subActive;
  }
  return getActiveCriteria(db);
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
  const publishedSubjectCriteria: Record<string, EvaluationCriterion[]> = {};
  if (evalConfig.published && db.subjectCriteria) {
    for (const [code, list] of Object.entries(db.subjectCriteria)) {
      const active = [...(list ?? [])]
        .filter((c) => c.isActive !== false)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      if (active.length > 0) publishedSubjectCriteria[code] = active;
    }
  }

  if (!judge) {
    return {
      judge: null,
      evaluationConfig: evalConfig,
      criteria: publishedCriteria,
      subjectCriteria: publishedSubjectCriteria,
      roomSummary: [],
      assignedSubjects: [],
      teams: [],
      stats: {
        assignedRooms: 0,
        assignedTeams: 0,
        totalAssignedTeams: 0,
        completedEvaluations: 0,
        evaluatedTeams: 0,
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
  const roomMetaByNo = new Map(
    db.rooms.map((r) => [r.roomNo.trim().toUpperCase(), r]),
  );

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
      const teamCriteria = evalConfig.published ? getCriteriaForTeam(db, t) : [];

      return {
        ...t,
        academicYear:
          t.academicYear ?? (t.semester ? semesterToAcademicYear(t.semester) : undefined),
        roomNo: canonicalRoom,
        leaderName: leader?.fullName ?? '',
        memberCount: teamMembers.length,
        presentCount: teamMembers.filter((m) => m.present).length,
        criteria: teamCriteria,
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

  const subjectMap = new Map<
    string,
    { subjectCode: string; subject: string; department: string; semester?: number; count: number }
  >();
  const roomBucketMap = new Map<string, typeof allocatedTeams>();
  for (const rm of normalizedRooms) {
    roomBucketMap.set(rm, []);
  }

  for (const t of allocatedTeams) {
    const st = t.evaluation?.status ?? (t.evaluation ? 'submitted' : null);
    if (st === 'submitted') completedEvaluations += 1;
    else if (st === 'draft') savedDrafts += 1;
    else if (st === 'reopened') reopenedCount += 1;

    if (t.roomNo) {
      const list = roomBucketMap.get(t.roomNo) ?? [];
      list.push(t);
      roomBucketMap.set(t.roomNo, list);
    }

    const subjKey = normalizeSubjectCode(t.subjectCode) || t.subject.trim().toUpperCase();
    if (subjKey) {
      const cur = subjectMap.get(subjKey);
      if (cur) {
        cur.count += 1;
      } else {
        subjectMap.set(subjKey, {
          subjectCode: t.subjectCode || subjKey,
          subject: t.subject || subjKey,
          department: t.department,
          semester: t.semester,
          count: 1,
        });
      }
    }
  }

  const roomSummary = Array.from(roomBucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([roomNo, rTeams]) => {
      const meta = roomMetaByNo.get(roomNo);
      const depts = Array.from(new Set(rTeams.map((t) => t.department).filter(Boolean)));
      const sems = Array.from(new Set(rTeams.map((t) => t.semester).filter((s): s is number => Boolean(s))));
      const subjs = Array.from(new Set(rTeams.map((t) => t.subjectCode || t.subject).filter(Boolean)));
      const subjNames = Array.from(new Set(rTeams.map((t) => t.subject).filter(Boolean)));
      const done = rTeams.filter(
        (t) => t.evaluation !== null && (t.evaluation.status === 'submitted' || !t.evaluation.status),
      ).length;
      const drafts = rTeams.filter((t) => t.evaluation?.status === 'draft').length;
      return {
        roomNo,
        building: meta?.building ?? '',
        floor: meta?.floor ?? '',
        department: depts.join(' / '),
        semester: sems.length === 1 ? sems[0] : undefined,
        semesters: sems,
        subjectCode: subjs.join(' / '),
        subject: subjNames.join(' / '),
        totalTeams: rTeams.length,
        evaluatedTeams: done,
        pendingTeams: Math.max(0, rTeams.length - done),
        draftTeams: drafts,
      };
    });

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
    subjectCriteria: publishedSubjectCriteria,
    roomSummary,
    assignedSubjects: Array.from(subjectMap.values()),
    teams: allocatedTeams,
    stats: {
      assignedRooms: normalizedRooms.length,
      assignedTeams,
      totalAssignedTeams: assignedTeams,
      completedEvaluations,
      evaluatedTeams: completedEvaluations,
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
    weightage: c.weightage,
    subjectCode: c.subjectCode,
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
    const activeCriteria = getCriteriaForTeam(db, team);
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
      existing.subjectCode = team.subjectCode || existing.subjectCode;
      existing.weightedUsed = calc.weightedUsed;
      existing.comments = cleanComments;
      existing.suggestions = cleanSuggestions;
      existing.updatedAt = now;
      if (!existing.status) existing.status = 'draft';
    } else {
      existing = {
        id: generateId('ev'),
        teamId: team.id,
        judgeId: judge.id,
        subjectCode: team.subjectCode || undefined,
        weightedUsed: calc.weightedUsed,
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
      const activeCriteria = getCriteriaForTeam(db, team);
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
        existing.subjectCode = team.subjectCode || existing.subjectCode;
        existing.weightedUsed = calc.weightedUsed;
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
          subjectCode: team.subjectCode || undefined,
          weightedUsed: calc.weightedUsed,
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
  const activeRooms = db.rooms.filter((r) => r.isActive !== false);

  // Fast O(1) room resolution & pre-indexed maps to scale cleanly past 172 rooms / 2,064 teams
  const roomByKey = new Map<string, string>();
  for (const r of db.rooms) {
    const clean = r.roomNo.trim().toUpperCase();
    if (!clean) continue;
    roomByKey.set(r.id, clean);
    roomByKey.set(clean, clean);
  }
  const resolveRoomFast = (raw: string): string => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return '';
    return (
      roomByKey.get(trimmed) ??
      roomByKey.get(trimmed.toUpperCase().replace(/^ROOM\s+/i, '')) ??
      trimmed.toUpperCase()
    );
  };

  const activeTeams = db.teams.filter((t) => t.isActive !== false);
  const teamsByRoom = new Map<string, Team[]>();
  const teamCanonicalRoom = new Map<string, string>();
  for (const t of activeTeams) {
    const tRoom = resolveRoomFast(t.roomNo);
    teamCanonicalRoom.set(t.id, tRoom);
    if (tRoom) {
      const list = teamsByRoom.get(tRoom);
      if (list) list.push(t);
      else teamsByRoom.set(tRoom, [t]);
    }
  }

  const judgeRoomsById = new Map<string, string[]>();
  const judgesByRoom = new Map<string, Judge[]>();
  const judgesByDirectTeamId = new Map<string, Judge[]>();
  for (const j of activeJudges) {
    const seenRm = new Set<string>();
    const roomsNormalized: string[] = [];
    for (const rawRm of j.assignedRooms ?? []) {
      const c = resolveRoomFast(rawRm);
      if (c && !seenRm.has(c)) {
        seenRm.add(c);
        roomsNormalized.push(c);
        const list = judgesByRoom.get(c);
        if (list) list.push(j);
        else judgesByRoom.set(c, [j]);
      }
    }
    judgeRoomsById.set(j.id, roomsNormalized);
    for (const tid of j.assignedTeamIds ?? []) {
      const list = judgesByDirectTeamId.get(tid);
      if (list) list.push(j);
      else judgesByDirectTeamId.set(tid, [j]);
    }
  }

  const evalsByTeamId = new Map<string, Evaluation[]>();
  const evalsByJudgeId = new Map<string, Evaluation[]>();
  for (const ev of db.evaluations) {
    const tList = evalsByTeamId.get(ev.teamId);
    if (tList) tList.push(ev);
    else evalsByTeamId.set(ev.teamId, [ev]);

    const jList = evalsByJudgeId.get(ev.judgeId);
    if (jList) jList.push(ev);
    else evalsByJudgeId.set(ev.judgeId, [ev]);
  }

  const assignedJudgesByTeam = new Map<string, Judge[]>();
  for (const t of activeTeams) {
    const tRoom = teamCanonicalRoom.get(t.id) ?? '';
    const roomJ = tRoom ? judgesByRoom.get(tRoom) ?? [] : [];
    const directJ = judgesByDirectTeamId.get(t.id) ?? [];
    if (directJ.length === 0) {
      assignedJudgesByTeam.set(t.id, roomJ);
    } else if (roomJ.length === 0) {
      assignedJudgesByTeam.set(t.id, directJ);
    } else {
      const merged: Judge[] = [...roomJ];
      const seenJ = new Set(roomJ.map((x) => x.id));
      for (const j of directJ) {
        if (!seenJ.has(j.id)) {
          seenJ.add(j.id);
          merged.push(j);
        }
      }
      assignedJudgesByTeam.set(t.id, merged);
    }
  }

  let expectedEvaluations = 0;
  let submittedEvaluations = 0;
  let savedDrafts = 0;
  let fullyEvaluatedTeams = 0;
  let partiallyEvaluatedTeams = 0;
  let teamsAwaitingEvaluation = 0;
  let teamsRequiringEvaluation = 0;

  const teamRowsRaw = activeTeams.map((t) => {
    const canonicalRoom = teamCanonicalRoom.get(t.id) ?? '';
    const expectedJudges = assignedJudgesByTeam.get(t.id) ?? [];
    const teamAllEvals = evalsByTeamId.get(t.id) ?? [];
    const teamSubmitted = teamAllEvals.filter((e) => (e.status ?? 'submitted') === 'submitted');
    const teamDrafts = teamAllEvals.filter((e) => e.status === 'draft');
    const teamReopened = teamAllEvals.filter((e) => e.status === 'reopened');

    if (expectedJudges.length > 0) {
      teamsRequiringEvaluation += 1;
      expectedEvaluations += expectedJudges.length;
    }

    const expectedJudgeIds = new Set(expectedJudges.map((j) => j.id));
    const completedAssignedJudges = teamSubmitted.filter((e) => expectedJudgeIds.has(e.judgeId));
    const orphanedSubmitted = teamSubmitted.filter((e) => !expectedJudgeIds.has(e.judgeId));

    let status: TeamEvalStatus;
    if (expectedJudges.length === 0) {
      status = 'UNASSIGNED';
      teamsAwaitingEvaluation += 1;
    } else if (completedAssignedJudges.length === 0) {
      status = 'NOT_STARTED';
      teamsAwaitingEvaluation += 1;
    } else if (completedAssignedJudges.length >= expectedJudges.length) {
      status = 'COMPLETED';
      fullyEvaluatedTeams += 1;
    } else {
      status = 'PARTIALLY_EVALUATED';
      partiallyEvaluatedTeams += 1;
    }

    const officialEvals = completedAssignedJudges;
    const hasReplacementConflict = orphanedSubmitted.length > 0;
    const hasTooManyJudgesConflict = expectedJudges.length > 2;
    const hasConflict = hasReplacementConflict;
    const conflictReason = hasReplacementConflict
      ? `${orphanedSubmitted.length} historical submission(s) from disabled or replaced judge(s) excluded from official average pending admin review.`
      : hasTooManyJudgesConflict
        ? `Room has ${expectedJudges.length} active judges assigned (standard panel is 2).`
        : null;

    // Equal-weight arithmetic average across official submitted evaluations (full precision)
    const officialAvgPctExact =
      officialEvals.length > 0
        ? officialEvals.reduce((sum, e) => {
            const pct =
              typeof e.percentage === 'number'
                ? e.percentage
                : e.maxTotal > 0
                  ? (e.totalScore / e.maxTotal) * 100
                  : 0;
            return sum + pct;
          }, 0) / officialEvals.length
        : null;

    const allSameMax =
      officialEvals.length > 0 &&
      officialEvals.every((e) => Number(e.maxTotal) === Number(officialEvals[0].maxTotal));
    const referenceMax = allSameMax
      ? Number(officialEvals[0].maxTotal)
      : currentMaxTotal || 100;

    const rawExactScore =
      officialAvgPctExact !== null
        ? (officialAvgPctExact / 100) * referenceMax
        : null;

    const isFinalPublished =
      status === 'COMPLETED' && completedAssignedJudges.length > 0 && rawExactScore !== null;

    // Publish full-precision finalScore ONLY when team is fully evaluated (never publish incomplete average)
    const finalScore = isFinalPublished && rawExactScore !== null
      ? Number(rawExactScore.toFixed(4))
      : null;
    const avgPercentage =
      isFinalPublished && officialAvgPctExact !== null
        ? Number(officialAvgPctExact.toFixed(2))
        : officialEvals.length >= 2 && officialAvgPctExact !== null
          ? Number(officialAvgPctExact.toFixed(2))
          : null;
    const avgScore =
      isFinalPublished && rawExactScore !== null
        ? Number(rawExactScore.toFixed(2))
        : officialEvals.length >= 2 && rawExactScore !== null
          ? Number(rawExactScore.toFixed(2))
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
        isActiveAssignedJudge: expectedJudgeIds.has(e.judgeId),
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

    const details = officialEvals.map(buildDetailItem);
    const orphanedDetails = orphanedSubmitted.map(buildDetailItem);
    const reopenedDetails = teamReopened.map(buildDetailItem);

    const assignedJudgeSlots = expectedJudges.map((j) => {
      const sub = officialEvals.find((e) => e.judgeId === j.id);
      const evAny = teamAllEvals.find((e) => e.judgeId === j.id);
      return sub
        ? {
            judgeId: j.id,
            judgeName: j.fullName,
            totalScore: sub.totalScore,
            maxTotal: sub.maxTotal,
            percentage:
              typeof sub.percentage === 'number'
                ? sub.percentage
                : sub.maxTotal > 0
                  ? Number(((sub.totalScore / sub.maxTotal) * 100).toFixed(2))
                  : 0,
            status: 'submitted',
          }
        : {
            judgeId: j.id,
            judgeName: j.fullName,
            totalScore: null,
            maxTotal: referenceMax,
            percentage: null,
            status: evAny?.status ?? 'pending',
          };
    });

    return {
      teamId: t.id,
      teamCode: t.teamCode,
      teamName: t.teamName,
      projectTitle: t.projectTitle,
      department: t.department,
      academicYear:
        t.academicYear ?? (t.semester ? semesterToAcademicYear(t.semester) : undefined),
      semester: t.semester,
      section: t.section,
      subjectCode: t.subjectCode,
      subject: t.subject,
      rankingGroupKey: buildAcademicGroupKey(
        normalizeDepartmentName(t.department, t.section) || t.department,
        t.semester,
        t.subjectCode || t.subject,
      ),
      rankingGroupLabel: [
        normalizeDepartmentName(t.department, t.section) || t.department,
        t.semester ? `Sem ${t.semester}` : '',
        t.subjectCode || t.subject,
      ]
        .filter(Boolean)
        .join(' · '),
      roomNo: canonicalRoom || 'Unassigned',
      expectedJudges: expectedJudges.length,
      completedJudges: completedAssignedJudges.length,
      submittedCount: officialEvals.length,
      draftCount: teamDrafts.length,
      reopenedCount: teamReopened.length,
      evalCount: officialEvals.length,
      judge1Score: assignedJudgeSlots[0] ?? null,
      judge2Score: assignedJudgeSlots[1] ?? null,
      finalScore,
      isFinalPublished,
      avgScore,
      maxTotal: referenceMax,
      avgPercentage: avgPercentage ?? 0,
      status,
      hasConflict,
      conflictReason,
      details,
      orphanedDetails,
      reopenedDetails,
    };
  });

  // Official Competition Rankings: strictly fully evaluated teams qualify, ranked INDEPENDENTLY within each Department + Semester + Subject cohort
  const rankEligible = teamRowsRaw
    .filter((r) => r.status === 'COMPLETED' && r.submittedCount > 0 && r.expectedJudges > 0);

  const cohorts = new Map<string, typeof rankEligible>();
  for (const row of rankEligible) {
    const list = cohorts.get(row.rankingGroupKey) ?? [];
    list.push(row);
    cohorts.set(row.rankingGroupKey, list);
  }

  const rankByTeamId = new Map<string, number>();
  for (const groupRows of cohorts.values()) {
    groupRows.sort((a, b) => {
      const scoreA = a.finalScore ?? a.avgScore;
      const scoreB = b.finalScore ?? b.avgScore;
      if (b.avgPercentage !== a.avgPercentage) return b.avgPercentage - a.avgPercentage;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.teamCode.localeCompare(b.teamCode);
    });
    let currentRank = 0;
    let prevPct: number | null = null;
    let prevScore: number | null = null;
    groupRows.forEach((row, idx) => {
      const scoreVal = row.finalScore ?? row.avgScore;
      if (
        prevPct === null ||
        row.avgPercentage < prevPct ||
        (row.avgPercentage === prevPct && prevScore !== null && scoreVal < prevScore)
      ) {
        currentRank = idx + 1;
        prevPct = row.avgPercentage;
        prevScore = scoreVal;
      }
      rankByTeamId.set(row.teamId, currentRank);
    });
  }

  const rows = [...teamRowsRaw]
    .map((r) => ({
      ...r,
      officialRank: rankByTeamId.get(r.teamId) ?? null,
    }))
    .sort((a, b) => {
      if (a.officialRank !== null && b.officialRank !== null) {
        if (a.officialRank !== b.officialRank) return a.officialRank - b.officialRank;
        if (b.avgPercentage !== a.avgPercentage) return b.avgPercentage - a.avgPercentage;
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
        academicYear: t?.academicYear,
        semester: t?.semester,
        section: t?.section ?? '',
        subjectCode: e.subjectCode || t?.subjectCode,
        subject: t?.subject ?? '',
        weightedUsed: e.weightedUsed,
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
  const roomCoverage = activeRooms.map((r) => {
    const canonical = resolveRoomFast(r.roomNo);
    const roomTeams = teamsByRoom.get(canonical) ?? [];
    const roomJudges = judgesByRoom.get(canonical) ?? [];
    const roomJudgeIds = new Set(roomJudges.map((j) => j.id));

    const deptSet = Array.from(
      new Set(
        roomTeams
          .map((t) => normalizeDepartmentName(t.department, t.section))
          .filter(Boolean),
      ),
    );
    const department =
      roomTeams.length === 0
        ? '—'
        : deptSet.length === 0
          ? 'Unspecified'
          : deptSet.join(' / ');
    const semSet = Array.from(
      new Set(roomTeams.map((t) => t.semester).filter((s): s is number => Boolean(s))),
    ).sort((a, b) => a - b);
    const subjSet = Array.from(
      new Set(roomTeams.map((t) => t.subjectCode || t.subject).filter(Boolean)),
    );
    const subjNameSet = Array.from(
      new Set(roomTeams.map((t) => t.subject).filter(Boolean)),
    );

    const expected = roomTeams.length * roomJudges.length;
    let submitted = 0;
    let drafts = 0;
    for (const t of roomTeams) {
      for (const e of evalsByTeamId.get(t.id) ?? []) {
        if (!roomJudgeIds.has(e.judgeId)) continue;
        const st = e.status ?? 'submitted';
        if (st === 'submitted') submitted += 1;
        else if (st === 'draft') drafts += 1;
      }
    }
    const pending = Math.max(0, expected - submitted);
    const progressPct =
      expected > 0 ? Math.min(100, Math.round((submitted / expected) * 100)) : 0;

    let coverageStatus:
      | 'FULLY_COVERED'
      | 'PARTIAL_COVERAGE'
      | 'UNASSIGNED'
      | 'EMPTY_ROOM'
      | 'CONFLICT';
    let coverageLabel: string;
    if (roomTeams.length === 0) {
      coverageStatus = 'EMPTY_ROOM';
      coverageLabel = 'Empty Room: Not Required';
    } else if (roomJudges.length > 2) {
      coverageStatus = 'CONFLICT';
      coverageLabel = 'Assignment Conflict: Review Required';
    } else if (roomJudges.length === 2) {
      coverageStatus = 'FULLY_COVERED';
      coverageLabel = 'Fully Covered: 2/2';
    } else if (roomJudges.length === 1) {
      coverageStatus = 'PARTIAL_COVERAGE';
      coverageLabel = 'Partially Covered: 1/2';
    } else {
      coverageStatus = 'UNASSIGNED';
      coverageLabel = 'Unassigned: 0/2';
    }

    return {
      roomId: r.id,
      roomNo: canonical,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      department,
      semester: semSet.length === 1 ? semSet[0] : undefined,
      subjectCode: subjSet.join(' / '),
      subject: subjNameSet.join(' / '),
      teamsCount: roomTeams.length,
      judgesCount: roomJudges.length,
      coverageStatus,
      coverageLabel,
      assignedJudges: roomJudges.map((j) => ({
        id: j.id,
        fullName: j.fullName,
        email: j.email,
        organization: j.organization,
        department: j.department ?? '',
      })),
      teams: roomTeams.map((t) => ({
        id: t.id,
        teamCode: t.teamCode,
        teamName: t.teamName,
        projectTitle: t.projectTitle,
        department: t.department,
        semester: t.semester,
        subjectCode: t.subjectCode,
        subject: t.subject,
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
    const roomsNormalized = judgeRoomsById.get(j.id) ?? [];
    const assignedIds = new Set<string>();
    for (const rNo of roomsNormalized) {
      for (const t of teamsByRoom.get(rNo) ?? []) assignedIds.add(t.id);
    }
    for (const tid of j.assignedTeamIds ?? []) {
      if (teamCanonicalRoom.has(tid)) assignedIds.add(tid);
    }

    const judgeEvals = (evalsByJudgeId.get(j.id) ?? []).filter((e) =>
      assignedIds.has(e.teamId),
    );
    let completed = 0;
    let drafts = 0;
    let reopened = 0;
    for (const e of judgeEvals) {
      const st = e.status ?? 'submitted';
      if (st === 'submitted') completed += 1;
      else if (st === 'draft') drafts += 1;
      else if (st === 'reopened') reopened += 1;
    }
    const pending = Math.max(0, assignedIds.size - completed);
    const progressPct =
      assignedIds.size > 0
        ? Math.min(100, Math.round((completed / assignedIds.size) * 100))
        : 0;

    return {
      judgeId: j.id,
      judgeName: j.fullName,
      organization: j.organization,
      assignedRooms: roomsNormalized,
      assignedTeams: assignedIds.size,
      completedEvaluations: completed,
      pendingEvaluations: pending,
      draftEvaluations: drafts,
      reopenedEvaluations: reopened,
      progressPct,
    };
  });

  const assignedJudgesCount = activeJudges.filter(
    (j) => (judgeRoomsById.get(j.id)?.length ?? 0) > 0 || (j.assignedTeamIds?.length ?? 0) > 0,
  ).length;
  const uncoveredRooms = roomCoverage.filter((c) => c.teamsCount > 0 && c.judgesCount === 0).length;
  const overallProgressPct =
    expectedEvaluations > 0
      ? Math.min(100, Math.round((submittedEvaluations / expectedEvaluations) * 100))
      : 0;

  return {
    criteria: allCriteria,
    activeCriteria,
    subjectCriteria: db.subjectCriteria ?? {},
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
    weightage?: number;
    subjectCode?: string;
    sortOrder?: number;
    isActive?: boolean;
  },
): Promise<{
  criteria: EvaluationCriterion[];
  subjectCriteria: Record<string, EvaluationCriterion[]>;
  evaluationConfig: EvaluationConfig;
}> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const name = input.name.trim();
    const description = input.description.trim();
    const maxMarks = Math.round(Number(input.maxMarks));
    const cleanSubj = input.subjectCode ? normalizeSubjectCode(input.subjectCode) : '';
    const weightageVal =
      typeof input.weightage === 'number' && Number.isFinite(input.weightage)
        ? Math.round(input.weightage * 100) / 100
        : undefined;

    if (name.length < 2 || name.length > 120) {
      throw new AuthWorkflowError('Criterion name must be 2–120 characters.', 400);
    }
    if (description.length > 400) {
      throw new AuthWorkflowError('Description must be 400 characters or fewer.', 400);
    }
    if (!Number.isInteger(maxMarks) || maxMarks < 1 || maxMarks > 500) {
      throw new AuthWorkflowError('Maximum marks must be a whole number from 1 to 500.', 400);
    }
    if (weightageVal !== undefined && (weightageVal <= 0 || weightageVal > 100)) {
      throw new AuthWorkflowError('Weightage must be greater than 0 and at most 100.', 400);
    }

    bumpVersionIfLocked(db);
    const cfg = getEvaluationConfig(db);
    if (!db.subjectCriteria) db.subjectCriteria = {};

    const locateExistingList = (): { list: EvaluationCriterion[]; existing?: EvaluationCriterion } => {
      if (input.id) {
        const globalHit = db.criteria.find((c) => c.id === input.id);
        if (globalHit) return { list: db.criteria, existing: globalHit };
        for (const list of Object.values(db.subjectCriteria ?? {})) {
          const hit = list.find((c) => c.id === input.id);
          if (hit) return { list, existing: hit };
        }
      }
      if (cleanSubj) {
        if (!db.subjectCriteria![cleanSubj]) db.subjectCriteria![cleanSubj] = [];
        return { list: db.subjectCriteria![cleanSubj] };
      }
      return { list: db.criteria };
    };

    if (input.id) {
      const found = locateExistingList();
      if (!found.existing) {
        throw new AuthWorkflowError('Criterion not found.', 404);
      }
      const existing = found.existing;
      existing.name = name;
      existing.description = description;
      existing.maxMarks = maxMarks;
      if (weightageVal !== undefined) existing.weightage = weightageVal;
      else if (input.weightage === undefined) {
        // leave existing weightage unchanged unless explicitly provided
      } else {
        delete existing.weightage;
      }
      if (typeof input.sortOrder === 'number') existing.sortOrder = input.sortOrder;
      if (typeof input.isActive === 'boolean') existing.isActive = input.isActive;
      existing.configVersion = cfg.version;
    } else {
      const targetList = cleanSubj
        ? (db.subjectCriteria[cleanSubj] ??= [])
        : db.criteria;
      const maxSort = targetList.reduce((m, c) => Math.max(m, c.sortOrder), 0);
      targetList.push({
        id: generateId('cr'),
        name,
        description,
        maxMarks,
        ...(weightageVal !== undefined ? { weightage: weightageVal } : {}),
        ...(cleanSubj ? { subjectCode: cleanSubj } : {}),
        sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : maxSort + 1,
        isActive: input.isActive ?? true,
        configVersion: cfg.version,
      });
    }

    await saveDb();
    return {
      criteria: getAllCriteria(db),
      subjectCriteria: db.subjectCriteria ?? {},
      evaluationConfig: cfg,
    };
  });
}

export async function removeCriterion(
  _db: ExpoDatabase,
  criterionId: string,
): Promise<{
  criteria: EvaluationCriterion[];
  subjectCriteria: Record<string, EvaluationCriterion[]>;
  evaluationConfig: EvaluationConfig;
}> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    if (!db.subjectCriteria) db.subjectCriteria = {};

    let targetList: EvaluationCriterion[] | null = null;
    let idx = db.criteria.findIndex((c) => c.id === criterionId);
    if (idx !== -1) {
      targetList = db.criteria;
    } else {
      for (const list of Object.values(db.subjectCriteria)) {
        const subIdx = list.findIndex((c) => c.id === criterionId);
        if (subIdx !== -1) {
          targetList = list;
          idx = subIdx;
          break;
        }
      }
    }

    if (!targetList || idx === -1) {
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
    targetList.splice(idx, 1);
    [...targetList]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((c, i) => {
        c.sortOrder = i + 1;
      });
    await saveDb();
    return {
      criteria: getAllCriteria(db),
      subjectCriteria: db.subjectCriteria ?? {},
      evaluationConfig: getEvaluationConfig(db),
    };
  });
}

export async function reorderCriteria(
  _db: ExpoDatabase,
  orderedIds: string[],
  subjectCode?: string,
): Promise<{
  criteria: EvaluationCriterion[];
  subjectCriteria: Record<string, EvaluationCriterion[]>;
}> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cleanSubj = subjectCode ? normalizeSubjectCode(subjectCode) : '';
    const targetList =
      cleanSubj && db.subjectCriteria?.[cleanSubj]
        ? db.subjectCriteria[cleanSubj]
        : db.criteria;
    const byId = new Map(targetList.map((c) => [c.id, c]));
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
    return {
      criteria: getAllCriteria(db),
      subjectCriteria: db.subjectCriteria ?? {},
    };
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
