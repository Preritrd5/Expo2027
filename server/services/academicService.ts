import {
  makeAcademicComboId,
  normalizeAcademicConfig,
  semesterToAcademicYear,
  type AcademicConfigState,
  type AcademicOffering,
} from '../../src/shared/academicConfig.ts';
import type { ExpoDatabase } from '../../src/shared/types.ts';
import { ensureDbShape, runDbMutation, saveDb } from '../store.ts';
import { TeamCreationError } from './teamService.ts';

export interface AcademicOfferingWithStats extends AcademicOffering {
  departmentName: string;
  teamCount: number;
}

export interface AcademicConfigPayload {
  departments: AcademicConfigState['departments'];
  subjects: AcademicConfigState['subjects'];
  offerings: AcademicOfferingWithStats[];
  summary: {
    departmentsCount: number;
    activeDepartmentsCount: number;
    academicYearsCount: number;
    semestersCount: number;
    uniqueSubjectsCount: number;
    offeringsCount: number;
    activeOfferingsCount: number;
    ambiguousTeamsCount: number;
  };
}

export function buildAcademicConfigPayload(db: ExpoDatabase): AcademicConfigPayload {
  ensureDbShape(db);
  const cfg = normalizeAcademicConfig(db.academicConfig);
  const deptByCode = new Map(cfg.departments.map((d) => [d.code.toUpperCase(), d]));
  const subjByCode = new Map(cfg.subjects.map((s) => [s.code.toUpperCase(), s]));

  const teamCountByOffering = new Map<string, number>();
  let ambiguousTeamsCount = 0;

  for (const t of db.teams) {
    if (t.isActive === false) continue;
    if (t.academicConfigRequired) {
      ambiguousTeamsCount += 1;
      continue;
    }
    const key =
      t.academicOfferingId ||
      (t.department && t.semester && t.subjectCode
        ? makeAcademicComboId(t.department, t.semester, t.subjectCode)
        : '');
    if (key) {
      teamCountByOffering.set(key, (teamCountByOffering.get(key) ?? 0) + 1);
    }
  }

  const offerings: AcademicOfferingWithStats[] = cfg.offerings
    .map((o) => {
      const dept = deptByCode.get(o.departmentCode.toUpperCase());
      const subj = subjByCode.get(o.subjectCode.toUpperCase());
      return {
        ...o,
        departmentName: dept?.name ?? o.departmentCode,
        subjectName: subj?.name ?? o.subjectName ?? o.subjectCode,
        teamCount: teamCountByOffering.get(o.id) ?? 0,
      };
    })
    .sort(
      (a, b) =>
        a.departmentCode.localeCompare(b.departmentCode) ||
        a.semester - b.semester ||
        a.subjectCode.localeCompare(b.subjectCode),
    );

  const activeYears = new Set(offerings.filter((o) => o.isActive).map((o) => o.academicYear));
  const activeSems = new Set(offerings.filter((o) => o.isActive).map((o) => o.semester));

  return {
    departments: cfg.departments,
    subjects: cfg.subjects,
    offerings,
    summary: {
      departmentsCount: cfg.departments.length,
      activeDepartmentsCount: cfg.departments.filter((d) => d.isActive).length,
      academicYearsCount: activeYears.size,
      semestersCount: activeSems.size,
      uniqueSubjectsCount: cfg.subjects.filter((s) => s.isActive).length,
      offeringsCount: offerings.length,
      activeOfferingsCount: offerings.filter((o) => o.isActive).length,
      ambiguousTeamsCount,
    },
  };
}

export async function createAcademicDepartment(
  _db: ExpoDatabase,
  input: { code: string; name: string },
): Promise<AcademicConfigPayload> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = db.academicConfig!;
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (!/^[A-Z0-9&-]{2,16}$/.test(code)) {
      throw new TeamCreationError(
        'Department code must be 2–16 uppercase alphanumeric characters.',
        400,
      );
    }
    if (name.length < 2 || name.length > 120) {
      throw new TeamCreationError('Department name must be 2–120 characters.', 400);
    }
    if (cfg.departments.some((d) => d.code.toUpperCase() === code)) {
      throw new TeamCreationError(`Department "${code}" already exists.`, 409);
    }
    const now = new Date().toISOString();
    cfg.departments.push({ code, name, isActive: true, createdAt: now, updatedAt: now });
    await saveDb();
    return buildAcademicConfigPayload(db);
  });
}

export async function createAcademicSubject(
  _db: ExpoDatabase,
  input: { code: string; name: string },
): Promise<AcademicConfigPayload> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = db.academicConfig!;
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (!/^[A-Z0-9&-]{2,20}$/.test(code)) {
      throw new TeamCreationError(
        'Subject code must be 2–20 uppercase alphanumeric characters.',
        400,
      );
    }
    if (name.length < 2 || name.length > 120) {
      throw new TeamCreationError('Subject name must be 2–120 characters.', 400);
    }
    if (cfg.subjects.some((s) => s.code.toUpperCase() === code)) {
      throw new TeamCreationError(`Subject code "${code}" already exists.`, 409);
    }
    const now = new Date().toISOString();
    cfg.subjects.push({ code, name, isActive: true, createdAt: now, updatedAt: now });
    await saveDb();
    return buildAcademicConfigPayload(db);
  });
}

export async function updateAcademicSubject(
  _db: ExpoDatabase,
  rawCode: string,
  patch: { name?: string; isActive?: boolean },
): Promise<AcademicConfigPayload> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = db.academicConfig!;
    const code = rawCode.trim().toUpperCase();
    const subject = cfg.subjects.find((s) => s.code.toUpperCase() === code);
    if (!subject) {
      throw new TeamCreationError(`Subject "${code}" not found.`, 404);
    }
    const now = new Date().toISOString();
    if (typeof patch.name === 'string') {
      const cleanName = patch.name.trim().replace(/\s+/g, ' ');
      if (cleanName.length < 2 || cleanName.length > 120) {
        throw new TeamCreationError('Subject name must be 2–120 characters.', 400);
      }
      subject.name = cleanName;
      for (const off of cfg.offerings) {
        if (off.subjectCode.toUpperCase() === code) {
          off.subjectName = cleanName;
          off.updatedAt = now;
        }
      }
      // Keep matching teams & members display subject label aligned while preserving subjectCode
      for (const t of db.teams) {
        if ((t.subjectCode ?? '').toUpperCase() === code) {
          t.subject = cleanName;
        }
      }
      for (const m of db.members) {
        if ((m.subjectCode ?? '').toUpperCase() === code) {
          m.subject = cleanName;
        }
      }
    }
    if (typeof patch.isActive === 'boolean') {
      subject.isActive = patch.isActive;
    }
    subject.updatedAt = now;
    await saveDb();
    return buildAcademicConfigPayload(db);
  });
}

export async function upsertAcademicOffering(
  _db: ExpoDatabase,
  input: {
    departmentCode: string;
    semester: number;
    subjectCode: string;
    isActive?: boolean;
  },
): Promise<AcademicConfigPayload> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = db.academicConfig!;
    const deptCode = input.departmentCode.trim().toUpperCase();
    const sem = Math.trunc(Number(input.semester));
    const subjCode = input.subjectCode.trim().toUpperCase();

    const dept = cfg.departments.find((d) => d.code.toUpperCase() === deptCode);
    if (!dept) {
      throw new TeamCreationError(`Department "${deptCode}" is not configured.`, 404);
    }
    const subj = cfg.subjects.find((s) => s.code.toUpperCase() === subjCode);
    if (!subj) {
      throw new TeamCreationError(`Subject "${subjCode}" is not configured.`, 404);
    }
    if (!Number.isInteger(sem) || sem < 1 || sem > 10) {
      throw new TeamCreationError('Semester must be a whole number from 1 to 10.', 400);
    }

    const id = makeAcademicComboId(deptCode, sem, subjCode);
    const year = semesterToAcademicYear(sem) ?? 1;
    const now = new Date().toISOString();
    const existing = cfg.offerings.find(
      (o) =>
        o.departmentCode.toUpperCase() === deptCode &&
        o.semester === sem &&
        o.subjectCode.toUpperCase() === subjCode,
    );
    if (existing) {
      existing.isActive = input.isActive !== false;
      existing.subjectName = subj.name;
      existing.academicYear = year;
      existing.updatedAt = now;
    } else {
      cfg.offerings.push({
        id,
        departmentCode: dept.code,
        academicYear: year,
        semester: sem,
        subjectCode: subj.code,
        subjectName: subj.name,
        isActive: input.isActive !== false,
        createdAt: now,
        updatedAt: now,
      });
    }
    await saveDb();
    return buildAcademicConfigPayload(db);
  });
}

export async function toggleAcademicOffering(
  _db: ExpoDatabase,
  offeringId: string,
  isActive: boolean,
): Promise<AcademicConfigPayload> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = db.academicConfig!;
    const off = cfg.offerings.find((o) => o.id === offeringId);
    if (!off) {
      throw new TeamCreationError('Academic combination not found.', 404);
    }
    off.isActive = isActive;
    off.updatedAt = new Date().toISOString();
    await saveDb();
    return buildAcademicConfigPayload(db);
  });
}

export async function deleteAcademicOffering(
  _db: ExpoDatabase,
  offeringId: string,
): Promise<AcademicConfigPayload> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const cfg = db.academicConfig!;
    const idx = cfg.offerings.findIndex((o) => o.id === offeringId);
    if (idx === -1) {
      throw new TeamCreationError('Academic combination not found.', 404);
    }
    const target = cfg.offerings[idx];
    const referencedByTeam = db.teams.some(
      (t) =>
        t.academicOfferingId === target.id ||
        (t.department.toUpperCase() === target.departmentCode.toUpperCase() &&
          t.semester === target.semester &&
          (t.subjectCode ?? '').toUpperCase() === target.subjectCode.toUpperCase()),
    );
    if (referencedByTeam) {
      throw new TeamCreationError(
        `Cannot delete "${target.id}" because teams are linked to this academic combination. Deactivate it instead to preserve historical data.`,
        409,
      );
    }
    cfg.offerings.splice(idx, 1);
    await saveDb();
    return buildAcademicConfigPayload(db);
  });
}
