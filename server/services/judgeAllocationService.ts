import {
  normalizeAcademicConfig,
} from '../../src/shared/academicConfig.ts';
import {
  classifyFacultyDepartment,
  isExplicitDataScienceDepartment,
  normalizeAssignedRooms,
  normalizeDepartmentName,
  resolveCanonicalRoomNo,
} from '../../src/shared/evaluationUtils.ts';
import type { ExpoDatabase, Judge } from '../../src/shared/types.ts';
import { runDbMutation, saveDb } from '../store.ts';
import { compareRoomNumbersNatural } from './roomService.ts';
import { TeamCreationError } from './teamService.ts';

export type RoomJudgeCoverageStatus =
  | 'FULLY_COVERED'
  | 'PARTIAL_COVERAGE'
  | 'UNASSIGNED'
  | 'EMPTY_ROOM'
  | 'CONFLICT';

export interface PreviewJudgeSlot {
  id: string;
  fullName: string;
  email: string;
  department: string;
  organization: string;
  subjectExpertise?: string[];
  assignedTeams: number;
  isExisting: boolean;
  isCrossDepartment: boolean;
  isManualOverride: boolean;
}

export interface AutoAssignRoomProposalRow {
  roomId: string;
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
  teamsCount: number;
  department: string;
  semester: number | null;
  subjectCode: string;
  subjectName: string;
  rawDepartments: string[];
  ambiguousDepartment: boolean;
  coverageStatus: RoomJudgeCoverageStatus;
  coverageLabel: string;
  judge1: PreviewJudgeSlot | null;
  judge2: PreviewJudgeSlot | null;
  extraJudges: PreviewJudgeSlot[];
  existingJudgeIds: string[];
  proposedJudgeIds: string[];
  notes: string[];
}

export interface DepartmentShortageDetail {
  department: string;
  occupiedRooms: number;
  slotsNeeded: number;
  matchedCount: number;
  missingSlots: number;
  matchingActiveJudges: number;
}

export interface JudgeWorkloadPreview {
  judgeId: string;
  fullName: string;
  email: string;
  department: string;
  organization: string;
  existingRooms: string[];
  proposedRooms: string[];
  projectedRoomsCount: number;
  assignedTeamsCount: number;
  existingEvaluations: number;
  isMultiRoom: boolean;
}

export interface AutoAssignJudgesPreview {
  emptyMessage: string | null;
  allowCrossDepartment: boolean;
  canCommitCrossDepartment: boolean;
  summary: {
    totalRegisteredJudges: number;
    availableActiveJudges: number;
    occupiedRooms: number;
    emptyRooms: number;
    requiredJudgeAssignments: number;
    existingAssignments: number;
    proposedNewAssignments: number;
    fullyCoveredRooms: number;
    partiallyCoveredRooms: number;
    roomsWithoutJudges: number;
    conflictRooms: number;
    departmentShortagesCount: number;
    multiRoomAssignmentCount: number;
  };
  shortageWarnings: string[];
  departmentShortages: DepartmentShortageDetail[];
  ambiguousRooms: Array<{
    roomNo: string;
    teamsCount: number;
    departmentLabel: string;
    reason: string;
  }>;
  multiRoomFlags: Array<{
    judgeId: string;
    judgeName: string;
    rooms: string[];
    totalTeams: number;
  }>;
  rows: AutoAssignRoomProposalRow[];
  judgeWorkloads: JudgeWorkloadPreview[];
  eligibleJudges: Array<{
    id: string;
    fullName: string;
    email: string;
    department: string;
    organization: string;
    assignedRooms: string[];
    assignedTeamsCount: number;
  }>;
}

export interface ManualJudgeOverride {
  roomNo: string;
  judgeIds: string[];
}

export interface PlanJudgeAllocationOptions {
  allowCrossDepartment?: boolean;
  overrides?: ManualJudgeOverride[];
}

function buildRoomResolver(rooms: ExpoDatabase['rooms']) {
  const byIdOrNo = new Map<string, string>();
  for (const r of rooms) {
    const clean = r.roomNo.trim().toUpperCase();
    if (!clean) continue;
    byIdOrNo.set(r.id, clean);
    byIdOrNo.set(clean, clean);
  }
  const resolveFast = (raw: string): string => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return '';
    return byIdOrNo.get(trimmed) ?? byIdOrNo.get(trimmed.toUpperCase().replace(/^ROOM\s+/i, '')) ?? trimmed.toUpperCase();
  };
  const normalizeListFast = (rawList: string[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of rawList) {
      const res = resolveFast(r);
      if (res && !seen.has(res)) {
        seen.add(res);
        out.push(res);
      }
    }
    return out;
  };
  return { resolveFast, normalizeListFast };
}

function getActiveTeamsByRoom(db: ExpoDatabase) {
  const activeRooms = db.rooms
    .filter((r) => r.isActive !== false)
    .sort((a, b) =>
      compareRoomNumbersNatural(
        a.roomNo.trim().toUpperCase(),
        b.roomNo.trim().toUpperCase(),
      ),
    );
  const { resolveFast, normalizeListFast } = buildRoomResolver(activeRooms);
  const activeTeams = db.teams.filter((t) => t.isActive !== false);
  const activeTeamById = new Map(activeTeams.map((t) => [t.id, t]));
  const teamsByRoom = new Map<string, typeof activeTeams>();
  for (const r of activeRooms) {
    teamsByRoom.set(resolveFast(r.roomNo), []);
  }
  for (const t of activeTeams) {
    const rNo = resolveFast(t.roomNo);
    if (!rNo) continue;
    const list = teamsByRoom.get(rNo);
    if (list) list.push(t);
  }
  return { activeRooms, activeTeams, activeTeamById, teamsByRoom, resolveFast, normalizeListFast };
}

function coverageLabelFor(status: RoomJudgeCoverageStatus): string {
  switch (status) {
    case 'FULLY_COVERED':
      return 'Fully Covered';
    case 'PARTIAL_COVERAGE':
      return 'Partial Coverage';
    case 'UNASSIGNED':
      return 'Unassigned';
    case 'EMPTY_ROOM':
      return 'Not Required';
    case 'CONFLICT':
      return 'Assignment Conflict';
  }
}

export function planJudgeAutoAllocation(
  db: ExpoDatabase,
  options: PlanJudgeAllocationOptions = {},
): AutoAssignJudgesPreview {
  const allowCrossDepartment = Boolean(options.allowCrossDepartment);
  const {
    activeRooms,
    activeTeamById,
    teamsByRoom,
    resolveFast,
    normalizeListFast,
  } = getActiveTeamsByRoom(db);
  const activeJudges = db.judges
    .filter((j) => j.isActive !== false)
    .sort(
      (a, b) =>
        compareRoomNumbersNatural(a.fullName, b.fullName) ||
        a.id.localeCompare(b.id),
    );

  const activeJudgeById = new Map<string, Judge>(activeJudges.map((j) => [j.id, j]));
  const hasCseFaculty = activeJudges.some(
    (j) => classifyFacultyDepartment(j.department) === 'CSE',
  );
  const hasExplicitDsFaculty = activeJudges.some((j) =>
    isExplicitDataScienceDepartment(j.department),
  );
  const mandatoryCseDsPairing = hasCseFaculty && hasExplicitDsFaculty;
  const evalCountByJudgeId = new Map<string, number>();
  for (const ev of db.evaluations) {
    if ((ev.status ?? 'submitted') !== 'submitted') continue;
    evalCountByJudgeId.set(ev.judgeId, (evalCountByJudgeId.get(ev.judgeId) ?? 0) + 1);
  }

  const academicConfig = normalizeAcademicConfig(db.academicConfig);
  const configuredSubjectsByCode = new Map(
    academicConfig.subjects.map((s) => [s.code.toUpperCase(), s.name]),
  );
  const configuredSubjectsByName = new Map(
    academicConfig.subjects.map((s) => [s.name.trim().toLowerCase(), s.code.toUpperCase()]),
  );

  // Track dynamic judge workloads & O(1) existing room-to-judges index
  const existingJudgesByRoom = new Map<string, Judge[]>();
  const judgeState = new Map<
    string,
    {
      judge: Judge;
      normDept: string;
      subjectExpertiseSet: Set<string>;
      eligibleSemestersSet: Set<number>;
      existingRooms: string[];
      roomsSet: Set<string>;
      directExtraTeamIds: Set<string>;
      teamsCount: number;
    }
  >();

  for (const j of activeJudges) {
    const existingRooms = normalizeListFast(j.assignedRooms ?? []);
    const roomsSet = new Set(existingRooms);
    const subjectExpertiseSet = new Set(
      (j.subjectExpertise ?? []).map((s) => s.trim().toUpperCase()).filter(Boolean),
    );
    const eligibleSemestersSet = new Set(
      (j.eligibleSemesters ?? [])
        .map((n) => Math.trunc(Number(n)))
        .filter((n) => Number.isInteger(n) && n > 0),
    );
    let teamsCount = 0;
    for (const rNo of existingRooms) {
      teamsCount += teamsByRoom.get(rNo)?.length ?? 0;
      const rList = existingJudgesByRoom.get(rNo);
      if (rList) rList.push(j);
      else existingJudgesByRoom.set(rNo, [j]);
    }
    const directExtraTeamIds = new Set<string>();
    for (const tid of j.assignedTeamIds ?? []) {
      const t = activeTeamById.get(tid);
      if (!t) continue;
      const tRoom = resolveFast(t.roomNo);
      if (!tRoom || !roomsSet.has(tRoom)) {
        directExtraTeamIds.add(tid);
        teamsCount += 1;
      }
    }
    judgeState.set(j.id, {
      judge: j,
      normDept: normalizeDepartmentName(j.department),
      subjectExpertiseSet,
      eligibleSemestersSet,
      existingRooms,
      roomsSet,
      directExtraTeamIds,
      teamsCount,
    });
  }

  const overridesByRoom = new Map<string, string[]>();
  for (const ov of options.overrides ?? []) {
    const canonical = resolveFast(ov.roomNo);
    if (!canonical) continue;
    const deduped: string[] = [];
    const seen = new Set<string>();
    for (const jid of ov.judgeIds ?? []) {
      const clean = jid.trim();
      if (!clean || seen.has(clean)) continue;
      if (!activeJudgeById.has(clean)) {
        throw new TeamCreationError(
          `Selected judge (${clean}) is inactive or unavailable.`,
          400,
        );
      }
      seen.add(clean);
      deduped.push(clean);
    }
    if (deduped.length > 2) {
      throw new TeamCreationError(
        `Room ${canonical} cannot exceed two assigned judges.`,
        409,
      );
    }
    overridesByRoom.set(canonical, deduped);
  }

  interface MutableRoomPlan {
    roomId: string;
    roomNo: string;
    building: string;
    floor: string;
    capacity: number;
    teamsCount: number;
    department: string;
    semester: number | null;
    subjectCode: string;
    subjectName: string;
    requiresSubjectExpertise: boolean;
    rawDepartments: string[];
    ambiguousDepartment: boolean;
    existingJudges: Judge[];
    isConflictExisting: boolean;
    slots: Array<{
      judge: Judge;
      isExisting: boolean;
      isCrossDepartment: boolean;
      isManualOverride: boolean;
    }>;
    notes: string[];
  }

  const resolveTeamSubjectCode = (t: (typeof db.teams)[number]): string => {
    const explicit = (t.subjectCode ?? '').trim().toUpperCase();
    if (explicit) return explicit;
    const rawSubj = (t.subject ?? '').trim();
    if (!rawSubj) return '';
    if (configuredSubjectsByCode.has(rawSubj.toUpperCase())) return rawSubj.toUpperCase();
    return configuredSubjectsByName.get(rawSubj.toLowerCase()) ?? '';
  };

  const roomPlans: MutableRoomPlan[] = activeRooms.map((r) => {
    const roomNo = resolveFast(r.roomNo);
    const roomTeams = teamsByRoom.get(roomNo) ?? [];
    const rawDepts = Array.from(
      new Set(
        roomTeams
          .map((t) =>
            t.department
              ? t.section && !t.department.includes('-')
                ? `${t.department}-${t.section}`
                : t.department
              : '',
          )
          .filter(Boolean),
      ),
    );
    const normDepts = Array.from(
      new Set(
        roomTeams
          .map((t) => normalizeDepartmentName(t.department, t.section))
          .filter(Boolean),
      ),
    );
    const semSet = Array.from(
      new Set(
        roomTeams
          .map((t) => (typeof t.semester === 'number' && t.semester > 0 ? Math.trunc(t.semester) : null))
          .filter((s): s is number => s !== null),
      ),
    );
    const subjCodeSet = Array.from(
      new Set(roomTeams.map((t) => resolveTeamSubjectCode(t)).filter(Boolean)),
    );

    const existingJudges = existingJudgesByRoom.get(roomNo) ?? [];
    const existingCseCount = existingJudges.filter(
      (j) => classifyFacultyDepartment(j.department) === 'CSE',
    ).length;
    const existingDsCount = existingJudges.filter(
      (j) => classifyFacultyDepartment(j.department) === 'DS',
    ).length;
    const isConflictExisting =
      roomTeams.length > 0 &&
      (existingJudges.length > 2 ||
        (mandatoryCseDsPairing && (existingCseCount > 1 || existingDsCount > 1)));

    let department = 'Unspecified';
    let semester: number | null = semSet.length === 1 ? semSet[0] : null;
    let subjectCode = subjCodeSet.length === 1 ? subjCodeSet[0] : '';
    let subjectName = subjectCode
      ? configuredSubjectsByCode.get(subjectCode) ?? subjectCode
      : roomTeams[0]?.subject ?? '';
    let requiresSubjectExpertise = Boolean(
      subjectCode && configuredSubjectsByCode.has(subjectCode),
    );
    let ambiguousDepartment = false;
    const notes: string[] = [];

    if (roomTeams.length === 0) {
      department = '—';
      semester = null;
      subjectCode = '';
      subjectName = '';
      requiresSubjectExpertise = false;
      notes.push('Empty classroom — judge assignment not required.');
    } else if (normDepts.length === 0) {
      department = 'Unspecified';
      ambiguousDepartment = true;
      notes.push('Missing department information; flagged for manual review.');
    } else if (normDepts.length > 1) {
      department = normDepts.join(' / ');
      ambiguousDepartment = true;
      notes.push(
        `Multiple departments in room (${normDepts.join(', ')}); flagged for manual review.`,
      );
    } else if (semSet.length > 1 || subjCodeSet.length > 1) {
      department = normDepts[0];
      ambiguousDepartment = true;
      notes.push(
        `Mixed semesters or subjects in room (${semSet.map((s) => `Sem ${s}`).join(', ')} / ${subjCodeSet.join(', ')}); flagged for manual review.`,
      );
    } else {
      department = normDepts[0];
    }

    if (isConflictExisting) {
      if (existingJudges.length > 2) {
        notes.push(
          `Assignment conflict: ${existingJudges.length} active judges already assigned (maximum allowed is 2). Review manually.`,
        );
      } else {
        notes.push(
          'Cross-department conflict: mandatory pairing requires 1 CSE judge and 1 Data Science (DS) judge per class. Review manually.',
        );
      }
    }

    const initialSlots = existingJudges.map((j) => ({
      judge: j,
      isExisting: true,
      isCrossDepartment:
        roomTeams.length > 0 &&
        !ambiguousDepartment &&
        normalizeDepartmentName(j.department) !== '' &&
        normalizeDepartmentName(j.department) !== department,
      isManualOverride: false,
    }));

    return {
      roomId: r.id,
      roomNo,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      teamsCount: roomTeams.length,
      department,
      semester,
      subjectCode,
      subjectName,
      requiresSubjectExpertise,
      rawDepartments: rawDepts,
      ambiguousDepartment,
      existingJudges,
      isConflictExisting,
      slots: initialSlots,
      notes,
    };
  });

  // Apply explicit manual overrides supplied by the preview modal (preserving existing assignments)
  for (const rp of roomPlans) {
    if (rp.teamsCount === 0 || rp.isConflictExisting) continue;
    const overrideIds = overridesByRoom.get(rp.roomNo);
    if (!overrideIds) continue;

    // Keep all existing active assignments on this room intact; update proposed open slots from overrideIds
    const existingSet = new Set(rp.existingJudges.map((j) => j.id));
    for (const ovId of overrideIds) {
      if (existingSet.has(ovId)) continue;
      if (rp.slots.length >= 2) break;
      const judge = activeJudgeById.get(ovId)!;
      const js = judgeState.get(judge.id)!;
      if (!js.roomsSet.has(rp.roomNo)) {
        js.roomsSet.add(rp.roomNo);
        js.teamsCount += rp.teamsCount;
      }
      rp.slots.push({
        judge,
        isExisting: false,
        isCrossDepartment:
          !rp.ambiguousDepartment && js.normDept !== rp.department,
        isManualOverride: true,
      });
    }
  }

  const pickBestJudge = (
    rp: MutableRoomPlan,
    requireSameDept: boolean,
  ): Judge | null => {
    const alreadyInRoom = new Set(rp.slots.map((s) => s.judge.id));
    const candidates = activeJudges.filter((j) => {
      if (alreadyInRoom.has(j.id)) return false;
      const js = judgeState.get(j.id)!;
      if (requireSameDept && js.normDept !== rp.department) {
        return false;
      }
      if (rp.requiresSubjectExpertise) {
        if (!js.subjectExpertiseSet.has(rp.subjectCode)) {
          return false;
        }
      }
      if (rp.semester !== null && js.eligibleSemestersSet.size > 0) {
        if (!js.eligibleSemestersSet.has(rp.semester)) {
          return false;
        }
      }
      return true;
    });

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
      const sa = judgeState.get(a.id)!;
      const sb = judgeState.get(b.id)!;

      // In cross-department pass, still prefer same department if one existed
      if (!requireSameDept && !rp.ambiguousDepartment) {
        const aMatch = sa.normDept === rp.department ? 0 : 1;
        const bMatch = sb.normDept === rp.department ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
      }

      // 1. Prioritize judges with fewer assigned teams
      if (sa.teamsCount !== sb.teamsCount) return sa.teamsCount - sb.teamsCount;
      // 2. Followed by fewer assigned rooms
      if (sa.roomsSet.size !== sb.roomsSet.size) {
        return sa.roomsSet.size - sb.roomsSet.size;
      }
      // 3. Deterministic tie-break
      return (
        compareRoomNumbersNatural(a.fullName, b.fullName) ||
        a.id.localeCompare(b.id)
      );
    });

    return candidates[0] ?? null;
  };

  const pickBestJudgeByFacultyDept = (
    rp: MutableRoomPlan,
    targetDept: 'CSE' | 'DS',
  ): Judge | null => {
    const alreadyInRoom = new Set(rp.slots.map((s) => s.judge.id));
    const candidates = activeJudges.filter((j) => {
      if (alreadyInRoom.has(j.id)) return false;
      return classifyFacultyDepartment(j.department) === targetDept;
    });

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
      const sa = judgeState.get(a.id)!;
      const sb = judgeState.get(b.id)!;
      // 1. Prioritize judges with fewer assigned teams
      if (sa.teamsCount !== sb.teamsCount) return sa.teamsCount - sb.teamsCount;
      // 2. Followed by fewer assigned rooms
      if (sa.roomsSet.size !== sb.roomsSet.size) {
        return sa.roomsSet.size - sb.roomsSet.size;
      }
      // 3. Deterministic tie-break
      return (
        compareRoomNumbersNatural(a.fullName, b.fullName) ||
        a.id.localeCompare(b.id)
      );
    });

    return candidates[0] ?? null;
  };

  // Phase A: Mandatory Cross-Department (1 CSE + 1 DS) pairing OR Strict Same-Department allocation
  const deptNeedStats = new Map<
    string,
    { occupiedRooms: number; slotsNeeded: number; matchedCount: number }
  >();

  if (mandatoryCseDsPairing) {
    for (const rp of roomPlans) {
      if (rp.teamsCount === 0 || rp.isConflictExisting) continue;
      if (overridesByRoom.has(rp.roomNo)) continue;

      const hasCse = rp.slots.some(
        (s) => classifyFacultyDepartment(s.judge.department) === 'CSE',
      );
      const hasDs = rp.slots.some(
        (s) => classifyFacultyDepartment(s.judge.department) === 'DS',
      );

      if (!hasCse && rp.slots.length < 2) {
        const cseJudge = pickBestJudgeByFacultyDept(rp, 'CSE');
        if (cseJudge) {
          const js = judgeState.get(cseJudge.id)!;
          if (!js.roomsSet.has(rp.roomNo)) {
            js.roomsSet.add(rp.roomNo);
            js.teamsCount += rp.teamsCount;
          }
          rp.slots.push({
            judge: cseJudge,
            isExisting: false,
            isCrossDepartment: true,
            isManualOverride: false,
          });
        }
      }

      if (!hasDs && rp.slots.length < 2) {
        const dsJudge = pickBestJudgeByFacultyDept(rp, 'DS');
        if (dsJudge) {
          const js = judgeState.get(dsJudge.id)!;
          if (!js.roomsSet.has(rp.roomNo)) {
            js.roomsSet.add(rp.roomNo);
            js.teamsCount += rp.teamsCount;
          }
          rp.slots.push({
            judge: dsJudge,
            isExisting: false,
            isCrossDepartment: true,
            isManualOverride: false,
          });
        }
      }

      const finalCse = rp.slots.some(
        (s) => classifyFacultyDepartment(s.judge.department) === 'CSE',
      );
      const finalDs = rp.slots.some(
        (s) => classifyFacultyDepartment(s.judge.department) === 'DS',
      );
      if (finalCse && finalDs) {
        rp.notes.push('Mandatory cross-department panel: 1 CSE + 1 DS judge.');
      } else {
        const missing = !finalCse && !finalDs ? 'CSE and DS' : !finalCse ? 'CSE' : 'DS';
        rp.notes.push(
          `Mandatory cross-department pairing incomplete: missing eligible ${missing} judge.`,
        );
      }
    }
  } else {
    for (const rp of roomPlans) {
      if (rp.teamsCount === 0) continue;
      if (!rp.ambiguousDepartment && !rp.isConflictExisting) {
        const dStat = deptNeedStats.get(rp.department) ?? {
          occupiedRooms: 0,
          slotsNeeded: 0,
          matchedCount: 0,
        };
        dStat.occupiedRooms += 1;
        const needed = Math.max(0, 2 - rp.slots.length);
        dStat.slotsNeeded += needed;
        deptNeedStats.set(rp.department, dStat);
      }

      if (rp.isConflictExisting || rp.ambiguousDepartment) continue;
      // Skip filling automatically if admin manually overrode this room's slots
      if (overridesByRoom.has(rp.roomNo)) continue;

      while (rp.slots.length < 2) {
        const candidate = pickBestJudge(rp, true);
        if (!candidate) break;
        const js = judgeState.get(candidate.id)!;
        if (!js.roomsSet.has(rp.roomNo)) {
          js.roomsSet.add(rp.roomNo);
          js.teamsCount += rp.teamsCount;
        }
        rp.slots.push({
          judge: candidate,
          isExisting: false,
          isCrossDepartment: false,
          isManualOverride: false,
        });
        const dStat = deptNeedStats.get(rp.department);
        if (dStat) dStat.matchedCount += 1;
      }
    }
  }

  // Phase B: Explicit cross-department fallback if admin approved cross-department assignment (standard mode only)
  if (allowCrossDepartment && !mandatoryCseDsPairing) {
    for (const rp of roomPlans) {
      if (
        rp.teamsCount === 0 ||
        rp.isConflictExisting ||
        rp.ambiguousDepartment ||
        overridesByRoom.has(rp.roomNo)
      ) {
        continue;
      }
      while (rp.slots.length < 2) {
        const candidate = pickBestJudge(rp, false);
        if (!candidate) break;
        const js = judgeState.get(candidate.id)!;
        const isCross = js.normDept !== rp.department;
        if (!js.roomsSet.has(rp.roomNo)) {
          js.roomsSet.add(rp.roomNo);
          js.teamsCount += rp.teamsCount;
        }
        rp.slots.push({
          judge: candidate,
          isExisting: false,
          isCrossDepartment: isCross,
          isManualOverride: false,
        });
        if (isCross) {
          rp.notes.push(
            `Cross-department assignment approved: ${candidate.fullName} (${js.normDept || 'Panel'}).`,
          );
        }
      }
    }
  }

  // Build shortages, ambiguous rooms, multi-room flags, and final preview structure
  const departmentShortages: DepartmentShortageDetail[] = [];
  const shortageWarnings: string[] = [];

  for (const [dept, st] of Array.from(deptNeedStats.entries()).sort((a, b) =>
    compareRoomNumbersNatural(a[0], b[0]),
  )) {
    const matchingActiveJudges = activeJudges.filter(
      (j) => normalizeDepartmentName(j.department) === dept,
    ).length;
    const missingSlots = roomPlans
      .filter((rp) => rp.teamsCount > 0 && !rp.ambiguousDepartment && !rp.isConflictExisting && rp.department === dept)
      .reduce((acc, rp) => acc + Math.max(0, 2 - rp.slots.length), 0);

    if (missingSlots > 0) {
      departmentShortages.push({
        department: dept,
        occupiedRooms: st.occupiedRooms,
        slotsNeeded: st.slotsNeeded,
        matchedCount: st.slotsNeeded - missingSlots,
        missingSlots,
        matchingActiveJudges,
      });
      shortageWarnings.push(
        `${dept}: ${missingSlots} judge assignment slot(s) remain unfilled (${matchingActiveJudges} active ${dept} judge(s) registered).`,
      );
    }
  }

  const ambiguousRooms = mandatoryCseDsPairing
    ? []
    : roomPlans
        .filter((rp) => rp.teamsCount > 0 && rp.ambiguousDepartment)
        .map((rp) => ({
          roomNo: rp.roomNo,
          teamsCount: rp.teamsCount,
          departmentLabel: rp.department,
          reason: rp.notes[0] ?? 'Department requires manual verification.',
        }));

  if (ambiguousRooms.length > 0) {
    shortageWarnings.push(
      `${ambiguousRooms.length} occupied room(s) have missing or mixed department information and require manual review.`,
    );
  }

  const toSlotView = (
    slot: MutableRoomPlan['slots'][number],
  ): PreviewJudgeSlot => {
    const js = judgeState.get(slot.judge.id)!;
    return {
      id: slot.judge.id,
      fullName: slot.judge.fullName,
      email: slot.judge.email,
      department: js.normDept || slot.judge.department || 'Panel',
      organization: slot.judge.organization,
      subjectExpertise: Array.from(js.subjectExpertiseSet),
      assignedTeams: js.teamsCount,
      isExisting: slot.isExisting,
      isCrossDepartment: slot.isCrossDepartment,
      isManualOverride: slot.isManualOverride,
    };
  };

  let existingAssignments = 0;
  let proposedNewAssignments = 0;
  let fullyCoveredRooms = 0;
  let partiallyCoveredRooms = 0;
  let roomsWithoutJudges = 0;
  let conflictRooms = 0;
  let emptyRooms = 0;
  let occupiedRooms = 0;
  let requiredJudgeAssignments = 0;

  const rows: AutoAssignRoomProposalRow[] = roomPlans.map((rp) => {
    let coverageStatus: RoomJudgeCoverageStatus;
    if (rp.teamsCount === 0) {
      emptyRooms += 1;
      coverageStatus = 'EMPTY_ROOM';
    } else {
      occupiedRooms += 1;
      requiredJudgeAssignments += 2;
      const existingInRoom = rp.slots.filter((s) => s.isExisting).length;
      const addedInRoom = rp.slots.filter((s) => !s.isExisting).length;
      existingAssignments += existingInRoom;
      proposedNewAssignments += addedInRoom;

      if (rp.isConflictExisting) {
        conflictRooms += 1;
        coverageStatus = 'CONFLICT';
      } else if (rp.slots.length >= 2) {
        fullyCoveredRooms += 1;
        coverageStatus = 'FULLY_COVERED';
      } else if (rp.slots.length === 1) {
        partiallyCoveredRooms += 1;
        coverageStatus = 'PARTIAL_COVERAGE';
        if (!rp.ambiguousDepartment && !allowCrossDepartment) {
          rp.notes.push(
            `Only 1 eligible ${rp.department} judge assigned; approve cross-department fallback or add another judge.`,
          );
        }
      } else {
        roomsWithoutJudges += 1;
        coverageStatus = 'UNASSIGNED';
        if (!rp.ambiguousDepartment && !allowCrossDepartment) {
          rp.notes.push(
            `No eligible ${rp.department} judges available; approve cross-department assignment or register ${rp.department} judges.`,
          );
        }
      }
    }

    const slotsView = rp.slots.map(toSlotView);
    const judge1 = slotsView[0] ?? null;
    const judge2 = slotsView[1] ?? null;
    const extraJudges = slotsView.slice(2);

    return {
      roomId: rp.roomId,
      roomNo: rp.roomNo,
      building: rp.building,
      floor: rp.floor,
      capacity: rp.capacity,
      teamsCount: rp.teamsCount,
      department: rp.department,
      semester: rp.semester,
      subjectCode: rp.subjectCode,
      subjectName: rp.subjectName,
      rawDepartments: rp.rawDepartments,
      ambiguousDepartment: rp.ambiguousDepartment,
      coverageStatus,
      coverageLabel: coverageLabelFor(coverageStatus),
      judge1,
      judge2,
      extraJudges,
      existingJudgeIds: rp.existingJudges.map((j) => j.id),
      proposedJudgeIds: slotsView.map((s) => s.id),
      notes: rp.notes,
    };
  });

  const judgeWorkloads: JudgeWorkloadPreview[] = activeJudges.map((j) => {
    const js = judgeState.get(j.id)!;
    const proposedRooms = Array.from(js.roomsSet).sort(compareRoomNumbersNatural);
    return {
      judgeId: j.id,
      fullName: j.fullName,
      email: j.email,
      department: js.normDept || j.department || 'Panel',
      organization: j.organization,
      existingRooms: js.existingRooms,
      proposedRooms,
      projectedRoomsCount: proposedRooms.length,
      assignedTeamsCount: js.teamsCount,
      existingEvaluations: evalCountByJudgeId.get(j.id) ?? 0,
      isMultiRoom: proposedRooms.length > 1,
    };
  });

  const multiRoomFlags = judgeWorkloads
    .filter((jw) => jw.isMultiRoom)
    .map((jw) => ({
      judgeId: jw.judgeId,
      judgeName: jw.fullName,
      rooms: jw.proposedRooms,
      totalTeams: jw.assignedTeamsCount,
    }));

  // Determine exact required edge-case alert messages
  let emptyMessage: string | null = null;
  const openSlotsRemaining = rows
    .filter((r) => r.teamsCount > 0 && r.coverageStatus !== 'CONFLICT')
    .reduce((acc, r) => acc + Math.max(0, 2 - r.proposedJudgeIds.length), 0);

  if (occupiedRooms === 0) {
    emptyMessage = 'No teams have been allocated to rooms yet.';
  } else if (
    proposedNewAssignments === 0 &&
    partiallyCoveredRooms === 0 &&
    roomsWithoutJudges === 0 &&
    conflictRooms === 0
  ) {
    emptyMessage = 'All occupied rooms already have two assigned judges.';
  } else if (activeJudges.length < 2 || (!allowCrossDepartment && openSlotsRemaining > 0 && activeJudges.length >= 2 && departmentShortages.length > 0)) {
    emptyMessage =
      activeJudges.length < 2
        ? 'Insufficient eligible judges to provide two judges per occupied room.'
        : null;
  }

  if (
    !emptyMessage &&
    occupiedRooms > 0 &&
    openSlotsRemaining > 0 &&
    activeJudges.length < 2
  ) {
    emptyMessage = 'Insufficient eligible judges to provide two judges per occupied room.';
  }

  const canCommitCrossDepartment =
    !mandatoryCseDsPairing &&
    !allowCrossDepartment &&
    activeJudges.length >= 2 &&
    rows.some(
      (r) =>
        r.teamsCount > 0 &&
        !r.ambiguousDepartment &&
        r.coverageStatus !== 'CONFLICT' &&
        r.proposedJudgeIds.length < 2,
    );

  if (
    !emptyMessage &&
    allowCrossDepartment &&
    openSlotsRemaining > 0 &&
    activeJudges.length < 2
  ) {
    emptyMessage = 'Insufficient eligible judges to provide two judges per occupied room.';
  }

  return {
    emptyMessage,
    allowCrossDepartment,
    canCommitCrossDepartment,
    summary: {
      totalRegisteredJudges: db.judges.length,
      availableActiveJudges: activeJudges.length,
      occupiedRooms,
      emptyRooms,
      requiredJudgeAssignments,
      existingAssignments,
      proposedNewAssignments,
      fullyCoveredRooms,
      partiallyCoveredRooms,
      roomsWithoutJudges,
      conflictRooms,
      departmentShortagesCount: departmentShortages.length,
      multiRoomAssignmentCount: multiRoomFlags.length,
    },
    shortageWarnings,
    departmentShortages,
    ambiguousRooms,
    multiRoomFlags,
    rows,
    judgeWorkloads,
    eligibleJudges: activeJudges.map((j) => {
      const js = judgeState.get(j.id)!;
      return {
        id: j.id,
        fullName: j.fullName,
        email: j.email,
        department: js.normDept || j.department || 'Panel',
        organization: j.organization,
        assignedRooms: Array.from(js.roomsSet).sort(compareRoomNumbersNatural),
        assignedTeamsCount: js.teamsCount,
      };
    }),
  };
}

export async function commitJudgeAutoAllocation(
  _db: ExpoDatabase,
  options: PlanJudgeAllocationOptions = {},
): Promise<{
  addedAssignments: number;
  affectedRooms: number;
  affectedJudges: number;
  preview: AutoAssignJudgesPreview;
}> {
  return runDbMutation(async (db) => {
    const activeRooms = db.rooms.filter((r) => r.isActive !== false);
    if (activeRooms.length === 0) {
      throw new TeamCreationError('No active expo rooms found.', 400);
    }

    const preview = planJudgeAutoAllocation(db, options);
    const snapshot = db.judges.map((j) => ({
      ...j,
      assignedRooms: [...(j.assignedRooms ?? [])],
      assignedTeamIds: [...(j.assignedTeamIds ?? [])],
    }));

    try {
      const { normalizeListFast } = buildRoomResolver(activeRooms);
      const judgeById = new Map(db.judges.map((j) => [j.id, j]));
      const activeJudgesByRoom = new Map<string, Set<string>>();
      const judgeRoomsById = new Map<string, string[]>();
      for (const j of db.judges) {
        const roomsList = normalizeListFast(j.assignedRooms ?? []);
        judgeRoomsById.set(j.id, roomsList);
        if (j.isActive === false) continue;
        for (const rm of roomsList) {
          let set = activeJudgesByRoom.get(rm);
          if (!set) {
            set = new Set();
            activeJudgesByRoom.set(rm, set);
          }
          set.add(j.id);
        }
      }

      const now = new Date().toISOString();
      let addedAssignments = 0;
      const affectedRoomSet = new Set<string>();
      const affectedJudgeSet = new Set<string>();

      for (const row of preview.rows) {
        if (row.teamsCount === 0 || row.coverageStatus === 'CONFLICT') continue;

        const targetIds = Array.from(new Set(row.proposedJudgeIds));
        if (targetIds.length > 2) {
          throw new TeamCreationError(
            `Room ${row.roomNo} cannot exceed two active judges.`,
            409,
          );
        }

        const roomJudgeSet = activeJudgesByRoom.get(row.roomNo) ?? new Set<string>();
        if (roomJudgeSet.size > 2) continue;

        for (const jid of targetIds) {
          const judge = judgeById.get(jid);
          if (!judge || judge.isActive === false) {
            throw new TeamCreationError(
              'Selected judge is disabled or no longer exists. Regenerate preview and try again.',
              409,
            );
          }
          const currentRooms = judgeRoomsById.get(judge.id) ?? [];
          if (!roomJudgeSet.has(judge.id)) {
            if (roomJudgeSet.size >= 2) {
              throw new TeamCreationError(
                `Room ${row.roomNo} already reached the maximum of two active judges.`,
                409,
              );
            }
            const nextRooms = [...currentRooms, row.roomNo].sort(compareRoomNumbersNatural);
            judge.assignedRooms = nextRooms;
            judgeRoomsById.set(judge.id, nextRooms);
            roomJudgeSet.add(judge.id);
            activeJudgesByRoom.set(row.roomNo, roomJudgeSet);
            judge.updatedAt = now;
            addedAssignments += 1;
            affectedRoomSet.add(row.roomNo);
            affectedJudgeSet.add(judge.id);
          }
        }
      }

      if (addedAssignments > 0) {
        await saveDb();
      }

      const freshPreview = planJudgeAutoAllocation(db, {
        allowCrossDepartment: options.allowCrossDepartment,
      });

      return {
        addedAssignments,
        affectedRooms: affectedRoomSet.size,
        affectedJudges: affectedJudgeSet.size,
        preview: freshPreview,
      };
    } catch (err) {
      db.judges = snapshot;
      throw err;
    }
  });
}
