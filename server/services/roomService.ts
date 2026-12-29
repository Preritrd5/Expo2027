import crypto from 'crypto';
import {
  buildAcademicGroupKey,
  diagnoseTeamAcademicStatus,
  isLegacyAmbiguousSubjectName,
  normalizeAcademicConfig,
} from '../../src/shared/academicConfig.ts';
import {
  normalizeRoomNumber,
  parseRoomCapacity,
  type ImportedRoom,
} from '../../src/shared/excelSchemas.ts';
import {
  normalizeAssignedRooms,
  resolveCanonicalRoomNo,
} from '../../src/shared/evaluationUtils.ts';
import type { ExpoDatabase, Room, Team } from '../../src/shared/types.ts';
import { generateId } from '../auth.ts';
import { runDbMutation, saveDb } from '../store.ts';
import { TeamCreationError } from './teamService.ts';

export interface RoomDraft {
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
}

export interface RoomAllocationPlanTeamDetail {
  id: string;
  teamCode: string;
  teamName: string;
  section: string;
  projectTitle: string;
}

export interface RoomAllocationPlanItem {
  roomId: string;
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
  currentAssigned: number;
  assignedDepartment: string | null;
  assignedSemester: number | null;
  assignedSubjectCode: string | null;
  assignedSubjectName: string | null;
  addingTeams: number;
  projectedAssigned: number;
  remainingAfter: number;
  isMixedExisting: boolean;
  statusLabel: 'Allocated' | 'Partial' | 'Mixed (Locked)' | 'Unused';
  teamIds: string[];
  teamCodes: string[];
  teamDetails: RoomAllocationPlanTeamDetail[];
}

export interface DepartmentAllocationSummary {
  department: string;
  semester?: number | null;
  subjectCode?: string;
  subjectName?: string;
  groupKey?: string;
  teamCount: number;
  allocatedCount: number;
  unallocatedCount: number;
  roomsUsed?: number;
}

export interface UnallocatedTeamDetail {
  teamId: string;
  teamCode: string;
  teamName: string;
  department: string;
  semester?: number | null;
  subject?: string;
  reason: string;
}

export interface RoomAllocationPreview {
  mode: 'department_wise';
  totalTeamsCount: number;
  previouslyAssignedCount: number;
  eligibleCount: number;
  availableRoomsCount: number;
  availableSlots: number;
  academicGroupsCount: number;
  canAllocateCount: number;
  remainingUnassignedCount: number;
  roomsRequiredCount: number;
  proposedRoomsCount: number;
  unusedSegregationCapacity: number;
  conflictsCount: number;
  previewFingerprint: string;
  insufficientCapacityWarning: string | null;
  departmentSummary: DepartmentAllocationSummary[];
  groupSummary: DepartmentAllocationSummary[];
  unallocatedTeams: UnallocatedTeamDetail[];
  plan: RoomAllocationPlanItem[];
}

export interface AutoAllocationStatus {
  canAllocate: boolean;
  disabledReason: string | null;
}

export function compareRoomNumbersNatural(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function withRoomLock<T>(fn: (db: ExpoDatabase) => Promise<T>): Promise<T> {
  return runDbMutation((db) => fn(db));
}

export function importedRoomsToDrafts(imported: ImportedRoom[]): RoomDraft[] {
  return imported.map((r) => ({
    roomNo: r.roomNo,
    building: r.building,
    floor: r.floor,
    capacity: r.capacity,
  }));
}

function validateRoomDraftsAgainstDb(
  db: ExpoDatabase,
  drafts: RoomDraft[],
): RoomDraft[] {
  if (drafts.length === 0) {
    throw new TeamCreationError('Provide at least one room to register.', 400);
  }
  const existingSet = new Set(
    db.rooms.map((r) => normalizeRoomNumber(r.roomNo)),
  );
  const batchSet = new Set<string>();
  const normalized: RoomDraft[] = [];

  for (let idx = 0; idx < drafts.length; idx += 1) {
    const d = drafts[idx];
    const roomNo = normalizeRoomNumber(d.roomNo ?? '');
    const building = (d.building ?? '').trim().replace(/\s+/g, ' ');
    const floor = (d.floor ?? '').trim().replace(/\s+/g, ' ');
    const cap = parseRoomCapacity(String(d.capacity ?? ''));

    if (!roomNo || roomNo.length > 24 || !/^[A-Z0-9][A-Z0-9\-_/. ]*$/.test(roomNo)) {
      throw new TeamCreationError(
        `Row ${idx + 1}: Provide a valid Room Number (1–24 alphanumeric characters).`,
        400,
      );
    }
    if (!building || building.length > 80) {
      throw new TeamCreationError(`Room ${roomNo}: Building is required (max 80 characters).`, 400);
    }
    if (!floor || floor.length > 40) {
      throw new TeamCreationError(`Room ${roomNo}: Floor is required (max 40 characters).`, 400);
    }
    if (cap === null) {
      throw new TeamCreationError(
        `Room ${roomNo}: Team Capacity must be a whole number between 1 and 60.`,
        400,
      );
    }
    if (batchSet.has(roomNo)) {
      throw new TeamCreationError(`Duplicate room number "${roomNo}" in batch.`, 409);
    }
    if (existingSet.has(roomNo)) {
      throw new TeamCreationError(`Room ${roomNo} already exists.`, 409);
    }
    batchSet.add(roomNo);
    normalized.push({ roomNo, building, floor, capacity: cap });
  }

  return normalized;
}

/**
 * Unified transactional creation path for both manual Add Room and Bulk Excel Import.
 * Rejects duplicates and rolls back all in-memory additions if persistence fails.
 */
export async function createRoomsAtomic(
  _db: ExpoDatabase,
  drafts: RoomDraft[],
): Promise<Room[]> {
  return withRoomLock(async (db) => {
    const clean = validateRoomDraftsAgainstDb(db, drafts);
    const snapshot = [...db.rooms];
    const nowIso = new Date().toISOString();
    const created: Room[] = [];

    try {
      for (const item of clean) {
        const room: Room = {
          id: generateId('rm'),
          roomNo: item.roomNo,
          building: item.building,
          floor: item.floor,
          capacity: item.capacity,
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.rooms.push(room);
        created.push(room);
      }
      await saveDb();
      return created;
    } catch (err) {
      db.rooms = snapshot;
      throw err;
    }
  });
}

export async function updateRoomAtomic(
  _db: ExpoDatabase,
  roomId: string,
  patch: Partial<RoomDraft>,
): Promise<Room> {
  return withRoomLock(async (db) => {
    const room = db.rooms.find((r) => r.id === roomId);
    if (!room) {
      throw new TeamCreationError('Room not found.', 404);
    }

    const oldRoomNo = normalizeRoomNumber(room.roomNo);
    const nextRoomNo =
      patch.roomNo !== undefined ? normalizeRoomNumber(patch.roomNo) : oldRoomNo;
    const nextBuilding =
      patch.building !== undefined ? patch.building.trim().replace(/\s+/g, ' ') : room.building;
    const nextFloor =
      patch.floor !== undefined ? patch.floor.trim().replace(/\s+/g, ' ') : room.floor;
    const nextCapacity =
      patch.capacity !== undefined ? parseRoomCapacity(String(patch.capacity)) : room.capacity;

    if (!nextRoomNo || nextRoomNo.length > 24 || !/^[A-Z0-9][A-Z0-9\-_/. ]*$/.test(nextRoomNo)) {
      throw new TeamCreationError('Provide a valid Room Number (1–24 alphanumeric characters).', 400);
    }
    if (!nextBuilding || nextBuilding.length > 80) {
      throw new TeamCreationError('Building is required (max 80 characters).', 400);
    }
    if (!nextFloor || nextFloor.length > 40) {
      throw new TeamCreationError('Floor is required (max 40 characters).', 400);
    }
    if (nextCapacity === null) {
      throw new TeamCreationError('Team Capacity must be a whole number between 1 and 60.', 400);
    }

    if (
      nextRoomNo !== oldRoomNo &&
      db.rooms.some((r) => r.id !== roomId && normalizeRoomNumber(r.roomNo) === nextRoomNo)
    ) {
      throw new TeamCreationError(`Room ${nextRoomNo} already exists.`, 409);
    }

    const assignedTeamsCount = db.teams.filter(
      (t) =>
        t.isActive !== false &&
        resolveCanonicalRoomNo(t.roomNo, db.rooms).toUpperCase() === oldRoomNo,
    ).length;

    if (nextCapacity < assignedTeamsCount) {
      throw new TeamCreationError(
        `Cannot reduce capacity to ${nextCapacity}: ${assignedTeamsCount} team(s) are currently assigned to Room ${oldRoomNo}.`,
        409,
      );
    }

    const roomsSnapshot = db.rooms.map((r) => ({ ...r }));
    const teamsSnapshot = db.teams.map((t) => ({ ...t }));
    const judgesSnapshot = db.judges.map((j) => ({ ...j, assignedRooms: [...j.assignedRooms] }));

    try {
      room.roomNo = nextRoomNo;
      room.building = nextBuilding;
      room.floor = nextFloor;
      room.capacity = nextCapacity;
      room.updatedAt = new Date().toISOString();

      if (nextRoomNo !== oldRoomNo) {
        for (const t of db.teams) {
          if (normalizeRoomNumber(t.roomNo) === oldRoomNo || t.roomNo === room.id) {
            t.roomNo = nextRoomNo;
          }
        }
        for (const j of db.judges) {
          j.assignedRooms = normalizeAssignedRooms(
            j.assignedRooms.map((rm) =>
              normalizeRoomNumber(rm) === oldRoomNo || rm === room.id ? nextRoomNo : rm,
            ),
            db.rooms,
          );
        }
      }

      await saveDb();
      return room;
    } catch (err) {
      db.rooms = roomsSnapshot;
      db.teams = teamsSnapshot;
      db.judges = judgesSnapshot;
      throw err;
    }
  });
}

export async function deleteRoomAtomic(_db: ExpoDatabase, roomId: string): Promise<void> {
  return withRoomLock(async (db) => {
    const idx = db.rooms.findIndex((r) => r.id === roomId);
    if (idx === -1) {
      throw new TeamCreationError('Room not found.', 404);
    }
    const target = db.rooms[idx];
    const targetNo = normalizeRoomNumber(target.roomNo);

    const assignedTeamsCount = db.teams.filter(
      (t) =>
        t.isActive !== false &&
        (normalizeRoomNumber(t.roomNo) === targetNo || t.roomNo === target.id),
    ).length;

    const assignedJudgesCount = db.judges.filter((j) =>
      j.assignedRooms.some(
        (rm) => normalizeRoomNumber(rm) === targetNo || rm === target.id,
      ),
    ).length;

    // Volunteers with an explicit room assignment (future/extended property safeguard)
    const assignedVolunteersCount = (db.volunteers ?? []).filter((v) => {
      const volAny = v as unknown as { assignedRooms?: string[]; roomNo?: string };
      if (volAny.roomNo && normalizeRoomNumber(volAny.roomNo) === targetNo) return true;
      return (volAny.assignedRooms ?? []).some(
        (rm) => normalizeRoomNumber(rm) === targetNo || rm === target.id,
      );
    }).length;

    if (assignedTeamsCount > 0 || assignedJudgesCount > 0 || assignedVolunteersCount > 0) {
      const parts: string[] = [];
      if (assignedTeamsCount > 0) parts.push(`${assignedTeamsCount} team(s)`);
      if (assignedJudgesCount > 0) parts.push(`${assignedJudgesCount} judge(s)`);
      if (assignedVolunteersCount > 0) parts.push(`${assignedVolunteersCount} volunteer(s)`);
      throw new TeamCreationError(
        `Cannot delete Room ${target.roomNo} while ${parts.join(' and ')} are assigned to it. Reassign or unassign them first.`,
        409,
      );
    }

    db.rooms.splice(idx, 1);
    await saveDb();
  });
}

export function buildAdminRoomsPayload(db: ExpoDatabase) {
  const activeRooms = db.rooms
    .filter((r) => r.isActive !== false)
    .sort((a, b) => compareRoomNumbersNatural(normalizeRoomNumber(a.roomNo), normalizeRoomNumber(b.roomNo)));
  const activeRoomSet = new Set(activeRooms.map((r) => normalizeRoomNumber(r.roomNo)));
  const activeTeams = db.teams.filter((t) => t.isActive !== false);

  const evalCountByTeam = new Map<string, { submitted: number; expected: number }>();
  const activeJudges = db.judges.filter((j) => j.isActive !== false);
  const roomJudgesLookup = new Map<string, typeof activeJudges>();
  for (const j of activeJudges) {
    for (const rNo of normalizeAssignedRooms(j.assignedRooms ?? [], activeRooms)) {
      const list = roomJudgesLookup.get(rNo.toUpperCase()) ?? [];
      list.push(j);
      roomJudgesLookup.set(rNo.toUpperCase(), list);
    }
  }
  const submittedEvalsByTeamJudge = new Set(
    db.evaluations
      .filter((e) => (e.status ?? 'submitted') === 'submitted')
      .map((e) => `${e.teamId}:${e.judgeId}`),
  );

  const enrichedRooms = activeRooms.map((r) => {
    const rNo = normalizeRoomNumber(r.roomNo);
    const roomTeams = activeTeams.filter(
      (t) => resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === rNo,
    );
    const roomJudgesList = roomJudgesLookup.get(rNo) ?? [];
    const roomJudges = roomJudgesList.map((j) => ({
      id: j.id,
      fullName: j.fullName,
      email: j.email,
      organization: j.organization,
    }));
    const roomVolunteers = (db.volunteers ?? [])
      .filter((v) => {
        const volAny = v as unknown as { assignedRooms?: string[]; roomNo?: string };
        if (volAny.roomNo && normalizeRoomNumber(volAny.roomNo) === rNo) return true;
        return (volAny.assignedRooms ?? []).some(
          (rm) => normalizeRoomNumber(rm) === rNo || rm === r.id,
        );
      })
      .map((v) => ({ id: v.id, fullName: v.fullName, email: v.email }));

    const assignedCount = roomTeams.length;
    const remainingSlots = Math.max(0, r.capacity - assignedCount);
    const occupancyPct =
      r.capacity > 0 ? Math.min(100, Math.round((assignedCount / r.capacity) * 100)) : 0;

    const cohortKeys = new Set<string>();
    const depts = new Set<string>();
    const sems = new Set<number>();
    const subjCodes = new Set<string>();
    const subjNames = new Set<string>();

    let submittedEvals = 0;
    const expectedEvals = roomTeams.length * roomJudgesList.length;

    for (const t of roomTeams) {
      const ck = resolveTeamCohort(t, db);
      if (ck.groupKey) cohortKeys.add(ck.groupKey);
      if (t.department) depts.add(t.department.trim().toUpperCase());
      if (typeof t.semester === 'number') sems.add(t.semester);
      const sc = (t.subjectCode || t.subject || '').trim().toUpperCase();
      if (sc) subjCodes.add(sc);
      if (t.subject) subjNames.add(t.subject);
      for (const j of roomJudgesList) {
        if (submittedEvalsByTeamJudge.has(`${t.id}:${j.id}`)) {
          submittedEvals += 1;
        }
      }
    }
    evalCountByTeam.set(rNo, { submitted: submittedEvals, expected: expectedEvals });

    const isMixedExisting = cohortKeys.size > 1;
    const evalProgressPct =
      expectedEvals > 0 ? Math.min(100, Math.round((submittedEvals / expectedEvals) * 100)) : 0;

    let coverageStatus:
      | 'FULLY_COVERED'
      | 'PARTIAL_COVERAGE'
      | 'UNASSIGNED'
      | 'EMPTY_ROOM'
      | 'CONFLICT' = 'EMPTY_ROOM';
    if (roomTeams.length > 0) {
      if (roomJudgesList.length > 2 || isMixedExisting) coverageStatus = 'CONFLICT';
      else if (roomJudgesList.length === 2) coverageStatus = 'FULLY_COVERED';
      else if (roomJudgesList.length === 1) coverageStatus = 'PARTIAL_COVERAGE';
      else coverageStatus = 'UNASSIGNED';
    }

    return {
      ...r,
      roomNo: rNo,
      assignedCount,
      remainingSlots,
      occupancyPct,
      department: depts.size === 1 ? Array.from(depts)[0] : depts.size > 1 ? Array.from(depts).join(' / ') : null,
      semester: sems.size === 1 ? Array.from(sems)[0] : null,
      subjectCode: subjCodes.size === 1 ? Array.from(subjCodes)[0] : subjCodes.size > 1 ? Array.from(subjCodes).join(' / ') : null,
      subject: subjNames.size === 1 ? Array.from(subjNames)[0] : subjNames.size > 1 ? Array.from(subjNames).join(' / ') : null,
      isMixedExisting,
      coverageStatus,
      expectedEvaluations: expectedEvals,
      submittedEvaluations: submittedEvals,
      evalProgressPct,
      assignedJudges: roomJudges,
      assignedVolunteers: roomVolunteers,
      teams: roomTeams,
    };
  });

  const academicConfig = normalizeAcademicConfig(db.academicConfig);
  const unassigned = activeTeams
    .filter((t) => {
      const canonical = resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase();
      return !canonical || !activeRoomSet.has(canonical);
    })
    .map((t) => {
      const diag = diagnoseTeamAcademicStatus(academicConfig, t);
      return {
        ...t,
        academicConfigRequired: !diag.valid,
        academicEligible: diag.valid,
        academicIssues: diag.issues,
      };
    });

  const assignedTeamsCount = enrichedRooms.reduce((s, r) => s + r.assignedCount, 0);
  const totalCapacity = enrichedRooms.reduce((s, r) => s + r.capacity, 0);
  const remainingSlots = enrichedRooms.reduce((s, r) => s + r.remainingSlots, 0);
  const occupancyPct =
    totalCapacity > 0
      ? Math.min(100, Math.round((assignedTeamsCount / totalCapacity) * 100))
      : 0;

  let autoAllocationStatus: AutoAllocationStatus;
  if (enrichedRooms.length === 0) {
    autoAllocationStatus = {
      canAllocate: false,
      disabledReason: 'No rooms available',
    };
  } else if (unassigned.length === 0) {
    autoAllocationStatus = {
      canAllocate: false,
      disabledReason: 'No unassigned teams',
    };
  } else {
    const preview = planAutoAllocation(db);
    if (preview.canAllocateCount === 0) {
      autoAllocationStatus = {
        canAllocate: false,
        disabledReason:
          preview.unallocatedTeams[0]?.reason || 'No compatible room capacity',
      };
    } else {
      autoAllocationStatus = { canAllocate: true, disabledReason: null };
    }
  }

  return {
    rooms: enrichedRooms,
    unassigned,
    summary: {
      totalRooms: enrichedRooms.length,
      totalCapacity,
      assignedTeams: assignedTeamsCount,
      unassignedTeams: unassigned.length,
      remainingSlots,
      occupancyPct,
    },
    autoAllocationStatus,
  };
}

interface ResolvedTeamCohort {
  valid: boolean;
  groupKey: string;
  department: string;
  semester: number | null;
  subjectCode: string;
  subjectName: string;
  reason?: string;
}

export function resolveTeamCohort(t: Team, db?: ExpoDatabase): ResolvedTeamCohort {
  const dept = (t.department ?? '').trim().toUpperCase();
  const sem = typeof t.semester === 'number' && Number.isFinite(t.semester) && t.semester > 0 ? Math.trunc(t.semester) : null;
  const rawSubjCode = (t.subjectCode ?? '').trim().toUpperCase();
  const rawSubj = (t.subject ?? '').trim();

  if (t.academicConfigRequired === true) {
    return {
      valid: false,
      groupKey: '',
      department: dept || 'Unspecified',
      semester: sem,
      subjectCode: rawSubjCode || '',
      subjectName: rawSubj || 'Unconfigured',
      reason: 'Academic configuration required (update department, semester, and subject first).',
    };
  }
  if (!dept) {
    return {
      valid: false,
      groupKey: '',
      department: 'Unspecified',
      semester: sem,
      subjectCode: rawSubjCode,
      subjectName: rawSubj,
      reason: 'Missing department information.',
    };
  }
  if (sem === null) {
    return {
      valid: false,
      groupKey: '',
      department: dept,
      semester: null,
      subjectCode: rawSubjCode,
      subjectName: rawSubj,
      reason: 'Missing semester information.',
    };
  }

  let subjCode = rawSubjCode;
  let subjName = rawSubj;
  if (!subjCode && rawSubj) {
    if (isLegacyAmbiguousSubjectName(rawSubj)) {
      return {
        valid: false,
        groupKey: '',
        department: dept,
        semester: sem,
        subjectCode: '',
        subjectName: rawSubj,
        reason: `Academic configuration required: ambiguous subject "${rawSubj}".`,
      };
    }
    const cfg = db?.academicConfig ? normalizeAcademicConfig(db.academicConfig) : null;
    const matchedSubj = cfg?.subjects.find(
      (s) =>
        s.code.toUpperCase() === rawSubj.toUpperCase() ||
        s.name.trim().toLowerCase() === rawSubj.toLowerCase(),
    );
    subjCode = matchedSubj?.code ?? rawSubj.toUpperCase();
    subjName = matchedSubj?.name ?? rawSubj;
  } else if (subjCode && db?.academicConfig) {
    const matchedSubj = db.academicConfig.subjects.find(
      (s) => s.code.toUpperCase() === subjCode,
    );
    if (matchedSubj) subjName = matchedSubj.name;
  }

  if (!subjCode) {
    return {
      valid: false,
      groupKey: '',
      department: dept,
      semester: sem,
      subjectCode: '',
      subjectName: '',
      reason: 'Missing subject information.',
    };
  }

  const groupKey = buildAcademicGroupKey(dept, sem, subjCode);
  return {
    valid: true,
    groupKey,
    department: dept,
    semester: sem,
    subjectCode: subjCode,
    subjectName: subjName || subjCode,
  };
}

function buildAcademicCohorts(
  teams: Team[],
  db: ExpoDatabase,
): {
  cohorts: Array<{
    groupKey: string;
    department: string;
    semester: number;
    subjectCode: string;
    subjectName: string;
    teams: Team[];
  }>;
  invalidTeams: Array<{ team: Team; reason: string }>;
} {
  const byGroup = new Map<
    string,
    {
      groupKey: string;
      department: string;
      semester: number;
      subjectCode: string;
      subjectName: string;
      teams: Team[];
    }
  >();
  const invalidTeams: Array<{ team: Team; reason: string }> = [];

  for (const t of teams) {
    const c = resolveTeamCohort(t, db);
    if (!c.valid || !c.semester) {
      invalidTeams.push({ team: t, reason: c.reason || 'Academic configuration required.' });
      continue;
    }
    const existing = byGroup.get(c.groupKey);
    if (existing) {
      existing.teams.push(t);
    } else {
      byGroup.set(c.groupKey, {
        groupKey: c.groupKey,
        department: c.department,
        semester: c.semester,
        subjectCode: c.subjectCode,
        subjectName: c.subjectName,
        teams: [t],
      });
    }
  }

  const cohorts = Array.from(byGroup.values())
    .sort(
      (a, b) =>
        b.teams.length - a.teams.length ||
        compareRoomNumbersNatural(a.department, b.department) ||
        a.semester - b.semester ||
        compareRoomNumbersNatural(a.subjectCode, b.subjectCode),
    )
    .map((g) => ({
      ...g,
      teams: [...g.teams].sort((a, b) => compareRoomNumbersNatural(a.teamCode, b.teamCode)),
    }));
  invalidTeams.sort((a, b) => compareRoomNumbersNatural(a.team.teamCode, b.team.teamCode));
  return { cohorts, invalidTeams };
}

export function planAutoAllocation(
  db: ExpoDatabase,
): RoomAllocationPreview {
  const activeRooms = db.rooms
    .filter((r) => r.isActive !== false)
    .sort((a, b) =>
      compareRoomNumbersNatural(normalizeRoomNumber(a.roomNo), normalizeRoomNumber(b.roomNo)),
    );
  const activeRoomSet = new Set(activeRooms.map((r) => normalizeRoomNumber(r.roomNo)));
  const activeTeams = db.teams.filter((t) => t.isActive !== false);

  const eligibleTeams = activeTeams.filter((t) => {
    const canonical = resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase();
    return !canonical || !activeRoomSet.has(canonical);
  });
  const previouslyAssignedCount = activeTeams.length - eligibleTeams.length;

  const roomStates = activeRooms.map((r) => {
    const rNo = normalizeRoomNumber(r.roomNo);
    const currentTeams = activeTeams.filter(
      (t) => resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === rNo,
    );
    const resolvedCohorts = currentTeams.map((t) => resolveTeamCohort(t, db));
    const groupKeys = new Set(resolvedCohorts.filter((c) => c.valid).map((c) => c.groupKey));
    const hasInvalidExisting = resolvedCohorts.some((c) => !c.valid);
    const isMixedExisting =
      groupKeys.size > 1 || (currentTeams.length > 0 && hasInvalidExisting);
    const firstCohort =
      !isMixedExisting && groupKeys.size === 1
        ? resolvedCohorts.find((c) => c.valid) ?? null
        : null;
    const lockedGroupKey = isMixedExisting
      ? '__MIXED__'
      : firstCohort
        ? firstCohort.groupKey
        : null;

    return {
      roomId: r.id,
      roomNo: rNo,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      currentAssigned: currentTeams.length,
      remaining: Math.max(0, r.capacity - currentTeams.length),
      lockedGroupKey,
      assignedDepartment: isMixedExisting
        ? 'Mixed (Locked)'
        : firstCohort?.department ?? null,
      assignedSemester: isMixedExisting ? null : firstCohort?.semester ?? null,
      assignedSubjectCode: isMixedExisting ? null : firstCohort?.subjectCode ?? null,
      assignedSubjectName: isMixedExisting ? null : firstCohort?.subjectName ?? null,
      isMixedExisting,
      teamIds: [] as string[],
      teamCodes: [] as string[],
      teamDetails: [] as RoomAllocationPlanTeamDetail[],
    };
  });

  const availableSlots = roomStates.reduce((s, r) => s + r.remaining, 0);
  const { cohorts, invalidTeams } = buildAcademicCohorts(eligibleTeams, db);

  const departmentSummary: DepartmentAllocationSummary[] = [];
  const unallocatedTeams: UnallocatedTeamDetail[] = [];

  for (const { team: t, reason } of invalidTeams) {
    unallocatedTeams.push({
      teamId: t.id,
      teamCode: t.teamCode,
      teamName: t.teamName,
      department: t.department || 'Unspecified',
      semester: t.semester ?? null,
      subject: t.subjectCode || t.subject || 'Unconfigured',
      reason,
    });
  }
  if (invalidTeams.length > 0) {
    departmentSummary.push({
      department: 'Configuration Required',
      semester: null,
      subjectCode: 'UNCONFIGURED',
      subjectName: 'Academic configuration required',
      groupKey: '__UNCONFIGURED__',
      teamCount: invalidTeams.length,
      allocatedCount: 0,
      unallocatedCount: invalidTeams.length,
      roomsUsed: 0,
    });
  }

  for (const cohort of cohorts) {
    const queue = [...cohort.teams];
    let allocatedForCohort = 0;
    const usedRoomNos = new Set<string>();
    const preferredBuildings = new Set<string>();
    const preferredFloors = new Set<string>();

    // Step 1: Prioritize existing partially occupied rooms matching exact Dept + Semester + Subject
    const sameCohortPartialRooms = roomStates.filter(
      (r) => r.lockedGroupKey === cohort.groupKey && r.remaining > 0 && !r.isMixedExisting,
    );
    for (const target of sameCohortPartialRooms) {
      preferredBuildings.add(target.building.trim().toUpperCase());
      preferredFloors.add(`${target.building.trim().toUpperCase()}::${target.floor.trim().toUpperCase()}`);
      if (queue.length === 0) break;
      const take = Math.min(target.remaining, queue.length);
      const batch = queue.splice(0, take);
      usedRoomNos.add(target.roomNo);
      for (const t of batch) {
        target.teamIds.push(t.id);
        target.teamCodes.push(t.teamCode);
        target.teamDetails.push({
          id: t.id,
          teamCode: t.teamCode,
          teamName: t.teamName,
          section: t.section,
          projectTitle: t.projectTitle,
        });
        target.remaining -= 1;
        allocatedForCohort += 1;
      }
    }

    // Step 2: Allocate additional empty rooms in natural room order, preferring same floor/wing for this group
    while (queue.length > 0) {
      const candidateEmptyRooms = roomStates.filter(
        (r) =>
          r.lockedGroupKey === null &&
          r.currentAssigned === 0 &&
          r.teamIds.length === 0 &&
          r.remaining > 0,
      );
      if (candidateEmptyRooms.length === 0) break;

      candidateEmptyRooms.sort((a, b) => {
        const aFloor = `${a.building.trim().toUpperCase()}::${a.floor.trim().toUpperCase()}`;
        const bFloor = `${b.building.trim().toUpperCase()}::${b.floor.trim().toUpperCase()}`;
        const aSameFloor = preferredFloors.has(aFloor) ? 0 : 1;
        const bSameFloor = preferredFloors.has(bFloor) ? 0 : 1;
        if (aSameFloor !== bSameFloor) return aSameFloor - bSameFloor;
        const aSameBldg = preferredBuildings.has(a.building.trim().toUpperCase()) ? 0 : 1;
        const bSameBldg = preferredBuildings.has(b.building.trim().toUpperCase()) ? 0 : 1;
        if (aSameBldg !== bSameBldg) return aSameBldg - bSameBldg;
        return compareRoomNumbersNatural(a.roomNo, b.roomNo);
      });

      const target = candidateEmptyRooms[0];
      target.lockedGroupKey = cohort.groupKey;
      target.assignedDepartment = cohort.department;
      target.assignedSemester = cohort.semester;
      target.assignedSubjectCode = cohort.subjectCode;
      target.assignedSubjectName = cohort.subjectName;
      preferredBuildings.add(target.building.trim().toUpperCase());
      preferredFloors.add(`${target.building.trim().toUpperCase()}::${target.floor.trim().toUpperCase()}`);
      usedRoomNos.add(target.roomNo);

      const take = Math.min(target.remaining, queue.length);
      const batch = queue.splice(0, take);
      for (const t of batch) {
        target.teamIds.push(t.id);
        target.teamCodes.push(t.teamCode);
        target.teamDetails.push({
          id: t.id,
          teamCode: t.teamCode,
          teamName: t.teamName,
          section: t.section,
          projectTitle: t.projectTitle,
        });
        target.remaining -= 1;
        allocatedForCohort += 1;
      }
    }

    if (queue.length > 0) {
      const anyOpenEmpty = roomStates.some(
        (r) => r.lockedGroupKey === null && r.remaining > 0,
      );
      const totalOpenAcrossAll = roomStates.reduce((s, r) => s + r.remaining, 0);
      const label = `${cohort.department} Sem ${cohort.semester} (${cohort.subjectCode})`;
      const reason =
        totalOpenAcrossAll === 0
          ? 'All available rooms are at full capacity.'
          : !anyOpenEmpty
            ? `No empty or ${label} room slots remaining (remaining slots are locked to other subjects/semesters/departments to prevent mixing).`
            : `Insufficient compatible room capacity for ${label}.`;
      for (const t of queue) {
        unallocatedTeams.push({
          teamId: t.id,
          teamCode: t.teamCode,
          teamName: t.teamName,
          department: cohort.department,
          semester: cohort.semester,
          subject: cohort.subjectCode,
          reason,
        });
      }
    }

    departmentSummary.push({
      department: cohort.department,
      semester: cohort.semester,
      subjectCode: cohort.subjectCode,
      subjectName: cohort.subjectName,
      groupKey: cohort.groupKey,
      teamCount: cohort.teams.length,
      allocatedCount: allocatedForCohort,
      unallocatedCount: queue.length,
      roomsUsed: usedRoomNos.size,
    });
  }

  const plan: RoomAllocationPlanItem[] = roomStates.map((r) => ({
    roomId: r.roomId,
    roomNo: r.roomNo,
    building: r.building,
    floor: r.floor,
    capacity: r.capacity,
    currentAssigned: r.currentAssigned,
    assignedDepartment: r.assignedDepartment,
    assignedSemester: r.assignedSemester,
    assignedSubjectCode: r.assignedSubjectCode,
    assignedSubjectName: r.assignedSubjectName,
    addingTeams: r.teamIds.length,
    projectedAssigned: r.currentAssigned + r.teamIds.length,
    remainingAfter: r.remaining,
    isMixedExisting: r.isMixedExisting,
    statusLabel: r.isMixedExisting
      ? 'Mixed (Locked)'
      : r.teamIds.length > 0
        ? r.remaining === 0
          ? 'Allocated'
          : 'Partial'
        : r.currentAssigned > 0
          ? r.remaining === 0
            ? 'Allocated'
            : 'Partial'
          : 'Unused',
    teamIds: r.teamIds,
    teamCodes: r.teamCodes,
    teamDetails: r.teamDetails,
  }));

  const canAllocateCount = plan.reduce((s, p) => s + p.addingTeams, 0);
  const remainingUnassignedCount = Math.max(0, eligibleTeams.length - canAllocateCount);
  const roomsRequiredCount = plan.filter((p) => p.addingTeams > 0).length;
  const unusedSegregationCapacity = roomStates
    .filter((r) => r.lockedGroupKey !== null && r.remaining > 0)
    .reduce((s, r) => s + r.remaining, 0);
  const conflictsCount = roomStates.filter((r) => r.isMixedExisting).length + invalidTeams.length;

  const fingerprintRaw = JSON.stringify({
    unassigned: eligibleTeams.map((t) => `${t.id}:${t.department}:${t.semester}:${t.subjectCode || t.subject}`).sort(),
    rooms: roomStates.map((r) => `${r.roomId}:${r.capacity}:${r.currentAssigned}`),
  });
  const previewFingerprint = crypto.createHash('sha1').update(fingerprintRaw).digest('hex').slice(0, 16);

  let insufficientCapacityWarning: string | null = null;
  if (remainingUnassignedCount > 0) {
    const roomsNeededMore = cohorts.reduce((sum, c) => {
      const ds = departmentSummary.find((d) => d.groupKey === c.groupKey);
      if (!ds || ds.unallocatedCount === 0) return sum;
      return sum + Math.ceil(ds.unallocatedCount / Math.max(1, roomStates[0]?.capacity ?? 12));
    }, 0);
    if (eligibleTeams.length > availableSlots) {
      insufficientCapacityWarning = `${eligibleTeams.length} teams require allocation, but only ${availableSlots} slots are available. ${remainingUnassignedCount} team(s) will remain unassigned.`;
    } else if (invalidTeams.length === remainingUnassignedCount) {
      insufficientCapacityWarning = `${remainingUnassignedCount} team(s) require academic configuration (Department / Semester / Subject) before automatic allocation.`;
    } else {
      insufficientCapacityWarning = `${remainingUnassignedCount} team(s) cannot be allocated because distinct Department + Semester + Subject groups never share a room${roomsNeededMore > 0 ? ` (~${roomsNeededMore} additional empty room(s) needed)` : ''}.`;
    }
  }

  return {
    mode: 'department_wise',
    totalTeamsCount: activeTeams.length,
    previouslyAssignedCount,
    eligibleCount: eligibleTeams.length,
    availableRoomsCount: roomStates.filter((r) => r.remaining > 0 || r.teamIds.length > 0).length,
    availableSlots,
    academicGroupsCount: cohorts.length,
    canAllocateCount,
    remainingUnassignedCount,
    roomsRequiredCount,
    proposedRoomsCount: roomsRequiredCount,
    unusedSegregationCapacity,
    conflictsCount,
    previewFingerprint,
    insufficientCapacityWarning,
    departmentSummary,
    groupSummary: departmentSummary,
    unallocatedTeams,
    plan,
  };
}

export async function commitAutoAllocation(
  _db: ExpoDatabase,
  expectedFingerprint?: string,
): Promise<{
  assigned: number;
  remaining: number;
  preview: RoomAllocationPreview;
}> {
  return withRoomLock(async (db) => {
    const activeRooms = db.rooms.filter((r) => r.isActive !== false);
    if (activeRooms.length === 0) {
      throw new TeamCreationError('Add at least one room first.', 400);
    }
    const activeRoomSet = new Set(activeRooms.map((r) => normalizeRoomNumber(r.roomNo)));
    const preview = planAutoAllocation(db);
    if (
      expectedFingerprint &&
      expectedFingerprint !== preview.previewFingerprint
    ) {
      throw new TeamCreationError(
        'Allocation preview is stale because rooms or teams changed. Regenerate Preview before confirming.',
        409,
      );
    }
    const teamsSnapshot = db.teams.map((t) => ({ ...t }));
    const teamById = new Map(db.teams.map((t) => [t.id, t]));

    try {
      let assigned = 0;
      for (const item of preview.plan) {
        if (item.teamIds.length === 0) continue;
        const room = activeRooms.find(
          (r) => normalizeRoomNumber(r.roomNo) === item.roomNo,
        );
        if (!room) continue;
        const roomTeams = db.teams.filter(
          (t) =>
            t.isActive !== false &&
            resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === item.roomNo,
        );
        let currentInRoom = roomTeams.length;
        const existingGroupKeys = new Set(
          roomTeams.map((rt) => resolveTeamCohort(rt, db).groupKey).filter(Boolean),
        );
        for (const teamId of item.teamIds) {
          if (currentInRoom >= room.capacity) break;
          const team = teamById.get(teamId);
          if (!team) continue;
          const cohort = resolveTeamCohort(team, db);
          if (!cohort.valid) continue;
          if (existingGroupKeys.size > 0 && !existingGroupKeys.has(cohort.groupKey)) {
            continue;
          }
          const curRoomCanonical = resolveCanonicalRoomNo(team.roomNo, activeRooms).toUpperCase();
          if (!curRoomCanonical || !activeRoomSet.has(curRoomCanonical)) {
            team.roomNo = item.roomNo;
            existingGroupKeys.add(cohort.groupKey);
            assigned += 1;
            currentInRoom += 1;
          }
        }
      }
      if (assigned > 0) {
        await saveDb();
      }
      return {
        assigned,
        remaining: Math.max(0, preview.eligibleCount - assigned),
        preview,
      };
    } catch (err) {
      db.teams = teamsSnapshot;
      throw err;
    }
  });
}
