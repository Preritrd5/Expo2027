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
import { saveDb } from '../store.ts';
import { TeamCreationError } from './teamService.ts';

export interface RoomDraft {
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
}

export interface RoomAllocationPlanItem {
  roomId: string;
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
  currentAssigned: number;
  addingTeams: number;
  projectedAssigned: number;
  remainingAfter: number;
  teamIds: string[];
  teamCodes: string[];
}

export interface RoomAllocationPreview {
  mode: 'department_wise' | 'mixed';
  eligibleCount: number;
  availableRoomsCount: number;
  availableSlots: number;
  canAllocateCount: number;
  remainingUnassignedCount: number;
  insufficientCapacityWarning: string | null;
  plan: RoomAllocationPlanItem[];
}

let roomOpQueue: Promise<unknown> = Promise.resolve();

function withRoomLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = roomOpQueue.then(fn, fn);
  roomOpQueue = next.catch(() => {});
  return next;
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
  db: ExpoDatabase,
  drafts: RoomDraft[],
): Promise<Room[]> {
  return withRoomLock(async () => {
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
  db: ExpoDatabase,
  roomId: string,
  patch: Partial<RoomDraft>,
): Promise<Room> {
  return withRoomLock(async () => {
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

export async function deleteRoomAtomic(db: ExpoDatabase, roomId: string): Promise<void> {
  return withRoomLock(async () => {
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
  const activeRooms = db.rooms.filter((r) => r.isActive !== false);
  const activeRoomSet = new Set(activeRooms.map((r) => normalizeRoomNumber(r.roomNo)));
  const activeTeams = db.teams.filter((t) => t.isActive !== false);

  const enrichedRooms = activeRooms.map((r) => {
    const rNo = normalizeRoomNumber(r.roomNo);
    const roomTeams = activeTeams.filter(
      (t) => resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === rNo,
    );
    const roomJudges = db.judges
      .filter((j) =>
        normalizeAssignedRooms(j.assignedRooms ?? [], activeRooms).includes(rNo),
      )
      .map((j) => ({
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

    return {
      ...r,
      roomNo: rNo,
      assignedCount,
      remainingSlots,
      occupancyPct,
      assignedJudges: roomJudges,
      assignedVolunteers: roomVolunteers,
      teams: roomTeams,
    };
  });

  const unassigned = activeTeams.filter((t) => {
    const canonical = resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase();
    return !canonical || !activeRoomSet.has(canonical);
  });

  const assignedTeamsCount = enrichedRooms.reduce((s, r) => s + r.assignedCount, 0);
  const totalCapacity = enrichedRooms.reduce((s, r) => s + r.capacity, 0);
  const remainingSlots = enrichedRooms.reduce((s, r) => s + r.remainingSlots, 0);
  const occupancyPct =
    totalCapacity > 0
      ? Math.min(100, Math.round((assignedTeamsCount / totalCapacity) * 100))
      : 0;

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
  };
}

function buildDepartmentCohorts(teams: Team[]): Team[][] {
  const byDept = new Map<string, Team[]>();
  for (const t of teams) {
    const dept = (t.department || 'GEN').trim().toUpperCase();
    const list = byDept.get(dept);
    if (list) list.push(t);
    else byDept.set(dept, [t]);
  }
  return Array.from(byDept.entries())
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([, list]) => [...list].sort((a, b) => a.teamCode.localeCompare(b.teamCode)));
}

function interleaveByDepartment(teams: Team[]): Team[] {
  const cohorts = buildDepartmentCohorts(teams);
  const mixed: Team[] = [];
  let idx = 0;
  let added = true;
  while (added) {
    added = false;
    for (const c of cohorts) {
      if (idx < c.length) {
        mixed.push(c[idx]);
        added = true;
      }
    }
    idx += 1;
  }
  return mixed;
}

export function planAutoAllocation(
  db: ExpoDatabase,
  mode: 'department_wise' | 'mixed',
): RoomAllocationPreview {
  const activeRooms = db.rooms.filter((r) => r.isActive !== false);
  const activeRoomSet = new Set(activeRooms.map((r) => normalizeRoomNumber(r.roomNo)));
  const activeTeams = db.teams.filter((t) => t.isActive !== false);

  const eligibleTeams = activeTeams.filter((t) => {
    const canonical = resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase();
    return !canonical || !activeRoomSet.has(canonical);
  });

  const roomStates = activeRooms.map((r) => {
    const rNo = normalizeRoomNumber(r.roomNo);
    const currentAssigned = activeTeams.filter(
      (t) => resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === rNo,
    ).length;
    return {
      roomId: r.id,
      roomNo: rNo,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
      currentAssigned,
      remaining: Math.max(0, r.capacity - currentAssigned),
      teamIds: [] as string[],
      teamCodes: [] as string[],
    };
  });

  const availableSlots = roomStates.reduce((s, r) => s + r.remaining, 0);

  if (mode === 'department_wise') {
    const cohorts = buildDepartmentCohorts(eligibleTeams);
    for (const cohort of cohorts) {
      // First look for a single room able to hold the entire remaining cohort (preserving department grouping)
      let queue = [...cohort];
      // Prefer a room already holding this department or smallest room fitting the cohort
      while (queue.length > 0) {
        const fitting = roomStates
          .filter((r) => r.remaining >= queue.length)
          .sort((a, b) => a.remaining - b.remaining || a.roomNo.localeCompare(b.roomNo));
        if (fitting.length > 0) {
          const target = fitting[0];
          for (const t of queue) {
            target.teamIds.push(t.id);
            target.teamCodes.push(t.teamCode);
            target.remaining -= 1;
          }
          queue = [];
        } else {
          // Otherwise pick room with the largest open slots so minimal splitting occurs
          const open = roomStates
            .filter((r) => r.remaining > 0)
            .sort((a, b) => b.remaining - a.remaining || a.roomNo.localeCompare(b.roomNo));
          if (open.length === 0) break;
          const target = open[0];
          const take = Math.min(target.remaining, queue.length);
          const batch = queue.splice(0, take);
          for (const t of batch) {
            target.teamIds.push(t.id);
            target.teamCodes.push(t.teamCode);
            target.remaining -= 1;
          }
        }
      }
    }
  } else {
    // Mixed mode: balance occupancy percentage and remaining slots across rooms while interleaving departments
    const queue = interleaveByDepartment(eligibleTeams);
    for (const t of queue) {
      const open = roomStates
        .filter((r) => r.remaining > 0)
        .sort((a, b) => {
          const occA = (a.currentAssigned + a.teamIds.length) / Math.max(1, a.capacity);
          const occB = (b.currentAssigned + b.teamIds.length) / Math.max(1, b.capacity);
          if (Math.abs(occA - occB) > 0.0001) return occA - occB;
          if (b.remaining !== a.remaining) return b.remaining - a.remaining;
          return a.roomNo.localeCompare(b.roomNo);
        });
      if (open.length === 0) break;
      const target = open[0];
      target.teamIds.push(t.id);
      target.teamCodes.push(t.teamCode);
      target.remaining -= 1;
    }
  }

  const plan: RoomAllocationPlanItem[] = roomStates.map((r) => ({
    roomId: r.roomId,
    roomNo: r.roomNo,
    building: r.building,
    floor: r.floor,
    capacity: r.capacity,
    currentAssigned: r.currentAssigned,
    addingTeams: r.teamIds.length,
    projectedAssigned: r.currentAssigned + r.teamIds.length,
    remainingAfter: r.remaining,
    teamIds: r.teamIds,
    teamCodes: r.teamCodes,
  }));

  const canAllocateCount = plan.reduce((s, p) => s + p.addingTeams, 0);
  const remainingUnassignedCount = Math.max(0, eligibleTeams.length - canAllocateCount);
  const insufficientCapacityWarning =
    eligibleTeams.length > availableSlots
      ? `${eligibleTeams.length} teams require allocation, but only ${availableSlots} slots are available. ${remainingUnassignedCount} team${remainingUnassignedCount === 1 ? '' : 's'} will remain unassigned.`
      : null;

  return {
    mode,
    eligibleCount: eligibleTeams.length,
    availableRoomsCount: roomStates.filter((r) => r.remaining > 0 || r.teamIds.length > 0).length,
    availableSlots,
    canAllocateCount,
    remainingUnassignedCount,
    insufficientCapacityWarning,
    plan,
  };
}

export async function commitAutoAllocation(
  db: ExpoDatabase,
  mode: 'department_wise' | 'mixed',
): Promise<{
  assigned: number;
  remaining: number;
  preview: RoomAllocationPreview;
}> {
  return withRoomLock(async () => {
    if (db.rooms.filter((r) => r.isActive !== false).length === 0) {
      throw new TeamCreationError('Add at least one room first.', 400);
    }
    const preview = planAutoAllocation(db, mode);
    const teamsSnapshot = db.teams.map((t) => ({ ...t }));
    const teamById = new Map(db.teams.map((t) => [t.id, t]));

    try {
      let assigned = 0;
      for (const item of preview.plan) {
        for (const teamId of item.teamIds) {
          const team = teamById.get(teamId);
          if (team && !team.roomNo) {
            team.roomNo = item.roomNo;
            assigned += 1;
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
