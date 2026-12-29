import type { ExpoDatabase, Judge, Volunteer } from '../../src/shared/types.ts';
import type { ImportedJudge, ImportedVolunteer } from '../../src/shared/excelSchemas.ts';
import { normalizeAssignedRooms } from '../../src/shared/evaluationUtils.ts';
import {
  generateClassName,
  normalizeEmail,
  normalizePhone,
  normalizeSrn,
  normalizeText,
} from '../../src/shared/teamImportSchema.ts';
import { generateId } from '../auth.ts';
import { ensureDbShape, runDbMutation, saveDb, userHasRole } from '../store.ts';
import {
  TeamCreationError,
  invalidatePendingChallengesFor,
  restoreUserRoleAuthorization,
  revokeUserRoleAuthorization,
} from './teamService.ts';

export interface VolunteerDraft {
  fullName: string;
  srn: string;
  email: string;
  phone: string;
  department: string;
  semester?: number;
  section: string;
}

export interface JudgeDraft {
  fullName: string;
  email: string;
  phone: string;
  designation: string;
  organization: string;
  department?: string;
  expertise: string;
  subjectExpertise?: string[];
  eligibleSemesters?: number[];
  assignedRooms?: string[];
  assignedTeamIds?: string[];
}

export async function createVolunteersAtomic(
  _db: ExpoDatabase,
  drafts: VolunteerDraft[],
): Promise<Volunteer[]> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    if (drafts.length === 0) {
      throw new TeamCreationError('No volunteers provided for registration.', 400);
    }

    const existingEmails = new Set((db.volunteers ?? []).map((v) => normalizeEmail(v.email)));
    const existingSrns = new Set((db.volunteers ?? []).map((v) => normalizeSrn(v.studentCode)));
    const batchEmails = new Set<string>();
    const batchSrns = new Set<string>();

    for (const d of drafts) {
      const email = normalizeEmail(d.email);
      const srn = normalizeSrn(d.srn);
      if (existingEmails.has(email) || batchEmails.has(email)) {
        throw new TeamCreationError(`Duplicate volunteer email: ${d.email}`, 409);
      }
      if (existingSrns.has(srn) || batchSrns.has(srn)) {
        throw new TeamCreationError(`Duplicate volunteer SRN: ${d.srn}`, 409);
      }
      const adminUser = db.users.find(
        (u) => !u.isDemo && u.email.toLowerCase() === email && u.role === 'admin',
      );
      if (adminUser) {
        throw new TeamCreationError(`Email "${d.email}" belongs to an administrator account.`, 409);
      }
      batchEmails.add(email);
      batchSrns.add(srn);
    }

    const snapshotVolunteers = [...db.volunteers!];
    const snapshotUsers = db.users.map((u) => ({
      ...u,
      authorizedRoles: u.authorizedRoles ? [...u.authorizedRoles] : undefined,
      disabledRoles: u.disabledRoles ? [...u.disabledRoles] : undefined,
    }));
    const created: Volunteer[] = [];
    const nowIso = new Date().toISOString();

    try {
      for (const d of drafts) {
        const email = normalizeEmail(d.email);
        const srn = normalizeSrn(d.srn);
        const dept = normalizeText(d.department).toUpperCase();
        const section = normalizeText(d.section).toUpperCase();
        const sem = d.semester;
        const existingUser = db.users.find(
          (u) =>
            !u.isDemo &&
            u.email.toLowerCase() === email &&
            u.role !== 'admin' &&
            (userHasRole(u, 'volunteer') || Boolean(u.disabledRoles?.includes('volunteer'))),
        );
        if (existingUser) {
          restoreUserRoleAuthorization(db, existingUser.id, 'volunteer');
        }
        const vol: Volunteer = {
          id: generateId('vol'),
          ...(existingUser ? { userId: existingUser.id } : {}),
          fullName: normalizeText(d.fullName),
          studentCode: srn,
          email,
          phone: normalizePhone(d.phone),
          department: dept,
          ...(typeof sem === 'number' ? { semester: sem } : {}),
          section,
          className: sem ? generateClassName(sem, dept, section) : `${dept}-${section}`,
          isActive: true,
          createdAt: nowIso,
        };
        db.volunteers!.unshift(vol);
        created.push(vol);
      }
      await saveDb();
      return created;
    } catch (err) {
      db.volunteers = snapshotVolunteers;
      db.users = snapshotUsers;
      throw err;
    }
  });
}

export function importedVolunteersToDrafts(items: ImportedVolunteer[]): VolunteerDraft[] {
  return items.map((v) => ({
    fullName: v.fullName,
    srn: v.srn,
    email: v.email,
    phone: v.phone,
    department: v.department,
    semester: v.semester,
    section: v.section,
  }));
}

export async function setVolunteerAccess(
  _db: ExpoDatabase,
  volunteerId: string,
  enabled: boolean,
): Promise<Volunteer> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const vol = db.volunteers!.find((v) => v.id === volunteerId);
    if (!vol) {
      throw new TeamCreationError('Volunteer record not found.', 404);
    }
    vol.isActive = enabled;
    vol.updatedAt = new Date().toISOString();

    const user =
      (vol.userId ? db.users.find((u) => u.id === vol.userId) : undefined) ??
      db.users.find((u) => !u.isDemo && u.email.toLowerCase() === vol.email.toLowerCase());

    if (user) {
      if (enabled) {
        restoreUserRoleAuthorization(db, user.id, 'volunteer');
        vol.userId = user.id;
      } else {
        revokeUserRoleAuthorization(db, user.id, 'volunteer');
        invalidatePendingChallengesFor(db, vol.email, 'volunteer');
      }
    } else if (!enabled) {
      invalidatePendingChallengesFor(db, vol.email, 'volunteer');
    }

    await saveDb();
    return vol;
  });
}

export async function createJudgesAtomic(
  _db: ExpoDatabase,
  drafts: JudgeDraft[],
): Promise<Judge[]> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    if (drafts.length === 0) {
      throw new TeamCreationError('No judges provided for registration.', 400);
    }

    const existingEmails = new Set(db.judges.map((j) => normalizeEmail(j.email)));
    const batchEmails = new Set<string>();

    for (const d of drafts) {
      const email = normalizeEmail(d.email);
      if (existingEmails.has(email) || batchEmails.has(email)) {
        throw new TeamCreationError(`Duplicate judge email: ${d.email}`, 409);
      }
      const adminUser = db.users.find(
        (u) => !u.isDemo && u.email.toLowerCase() === email && u.role === 'admin',
      );
      if (adminUser) {
        throw new TeamCreationError(`Email "${d.email}" belongs to an administrator account.`, 409);
      }
      batchEmails.add(email);
    }

    const snapshotJudges = [...db.judges];
    const snapshotUsers = db.users.map((u) => ({
      ...u,
      authorizedRoles: u.authorizedRoles ? [...u.authorizedRoles] : undefined,
      disabledRoles: u.disabledRoles ? [...u.disabledRoles] : undefined,
    }));
    const created: Judge[] = [];
    const nowIso = new Date().toISOString();

    try {
      for (const d of drafts) {
        const email = normalizeEmail(d.email);
        const expertise = normalizeText(d.expertise) || 'Project Evaluation';
        const knownSubjCodes = new Set(
          (db.academicConfig?.subjects ?? []).map((s) => s.code.toUpperCase()),
        );
        const cleanSubjectExpertise = Array.from(
          new Set(
            (d.subjectExpertise && d.subjectExpertise.length > 0
              ? d.subjectExpertise
              : expertise
                  .split(/[,;/|]+/)
                  .map((t) => t.trim().toUpperCase())
                  .filter((t) => knownSubjCodes.has(t))
            )
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean),
          ),
        );
        const cleanSemesters = Array.from(
          new Set(
            (d.eligibleSemesters ?? [])
              .map((n) => Math.trunc(Number(n)))
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= 10),
          ),
        ).sort((a, b) => a - b);
        const existingUser = db.users.find(
          (u) =>
            !u.isDemo &&
            u.email.toLowerCase() === email &&
            u.role !== 'admin' &&
            (userHasRole(u, 'judge') || Boolean(u.disabledRoles?.includes('judge'))),
        );
        if (existingUser) {
          restoreUserRoleAuthorization(db, existingUser.id, 'judge');
        }
        const judge: Judge = {
          id: generateId('jdg'),
          ...(existingUser ? { userId: existingUser.id } : {}),
          fullName: normalizeText(d.fullName),
          email,
          phone: normalizePhone(d.phone),
          designation: normalizeText(d.designation),
          organization: normalizeText(d.organization),
          department: normalizeText(d.department ?? ''),
          expertise,
          specialization: expertise,
          subjectExpertise: cleanSubjectExpertise,
          eligibleSemesters: cleanSemesters,
          assignedRooms: normalizeAssignedRooms(d.assignedRooms ?? [], db.rooms),
          assignedTeamIds: d.assignedTeamIds ?? [],
          isActive: true,
          createdAt: nowIso,
        };
        db.judges.push(judge);
        created.push(judge);
      }
      await saveDb();
      return created;
    } catch (err) {
      db.judges = snapshotJudges;
      db.users = snapshotUsers;
      throw err;
    }
  });
}

export function importedJudgesToDrafts(items: ImportedJudge[]): JudgeDraft[] {
  return items.map((j) => ({
    fullName: j.fullName,
    email: j.email,
    phone: j.phone,
    designation: j.designation,
    organization: j.organization,
    department: j.department,
    expertise: j.expertise,
    subjectExpertise: j.subjectExpertise,
    eligibleSemesters: j.eligibleSemesters,
  }));
}

export async function setJudgeAccess(
  _db: ExpoDatabase,
  judgeId: string,
  enabled: boolean,
): Promise<Judge> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const judge = db.judges.find((j) => j.id === judgeId);
    if (!judge) {
      throw new TeamCreationError('Judge record not found.', 404);
    }
    judge.isActive = enabled;
    judge.updatedAt = new Date().toISOString();

    const user =
      (judge.userId ? db.users.find((u) => u.id === judge.userId) : undefined) ??
      db.users.find((u) => !u.isDemo && u.email.toLowerCase() === judge.email.toLowerCase());

    if (user) {
      if (enabled) {
        restoreUserRoleAuthorization(db, user.id, 'judge');
        judge.userId = user.id;
      } else {
        revokeUserRoleAuthorization(db, user.id, 'judge');
        invalidatePendingChallengesFor(db, judge.email, 'judge');
      }
    } else if (!enabled) {
      invalidatePendingChallengesFor(db, judge.email, 'judge');
    }

    await saveDb();
    return judge;
  });
}
