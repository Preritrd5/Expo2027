import {
  buildAcademicGroupKey,
  getActiveSemestersForDepartmentYear,
  getActiveSubjectsForDepartmentSemester,
  getActiveYearsForDepartment,
  semesterToAcademicYear,
  type AcademicConfigState,
} from './academicConfig.ts';
import { generateClassName } from './teamImportSchema.ts';
import type { Room, Team } from './types.ts';

export const STANDARD_SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export interface AcademicFormValues {
  department: string;
  academicYear: number;
  semester: number;
  subjectCode: string;
  subject: string;
  section: string;
  className: string;
  roomNo: string;
}

export const EMPTY_ACADEMIC_FORM_VALUES: AcademicFormValues = {
  department: '',
  academicYear: 0,
  semester: 0,
  subjectCode: '',
  subject: '',
  section: '',
  className: '',
  roomNo: '',
};

export function computeAutoClassName(
  department: string,
  semester: number,
  section: string,
): string {
  const cleanDept = department.trim().toUpperCase();
  const cleanSec = section.trim().toUpperCase();
  if (!cleanDept || !semester || semester <= 0 || !cleanSec) return '';
  return generateClassName(semester, cleanDept, cleanSec);
}

export function applyDepartmentSelection<T extends AcademicFormValues>(
  cfg: AcademicConfigState,
  prev: T,
  nextDeptRaw: string,
  opts?: { clearRoom?: boolean },
): T {
  const clearRoom = opts?.clearRoom !== false;
  const nextDept = nextDeptRaw.trim().toUpperCase();
  const cleared: T = {
    ...prev,
    department: nextDept,
    academicYear: 0,
    semester: 0,
    subjectCode: '',
    subject: '',
    className: '',
    ...(clearRoom ? { roomNo: '' } : {}),
  };
  if (!nextDept) return cleared;

  const years = getActiveYearsForDepartment(cfg, nextDept);
  if (years.length === 1) {
    return applyYearSelection(cfg, cleared, years[0], opts);
  }
  return cleared;
}

export function applyYearSelection<T extends AcademicFormValues>(
  cfg: AcademicConfigState,
  prev: T,
  nextYear: number,
  opts?: { clearRoom?: boolean },
): T {
  const clearRoom = opts?.clearRoom !== false;
  const cleared: T = {
    ...prev,
    academicYear: nextYear > 0 ? nextYear : 0,
    semester: 0,
    subjectCode: '',
    subject: '',
    className: '',
    ...(clearRoom ? { roomNo: '' } : {}),
  };
  if (!prev.department || nextYear <= 0) return cleared;

  const sems = getActiveSemestersForDepartmentYear(cfg, prev.department, nextYear);
  if (sems.length === 1) {
    return applySemesterSelection(cfg, cleared, sems[0], opts);
  }
  return cleared;
}

export function applySemesterSelection<T extends AcademicFormValues>(
  cfg: AcademicConfigState,
  prev: T,
  nextSem: number,
  opts?: { clearRoom?: boolean },
): T {
  const clearRoom = opts?.clearRoom !== false;
  if (!prev.department || nextSem <= 0) {
    return {
      ...prev,
      semester: 0,
      subjectCode: '',
      subject: '',
      className: '',
      ...(clearRoom ? { roomNo: '' } : {}),
    };
  }
  const derivedYear = semesterToAcademicYear(nextSem) ?? prev.academicYear;
  const subjs = getActiveSubjectsForDepartmentSemester(cfg, prev.department, nextSem);
  const singleSubj = subjs.length === 1 ? subjs[0] : null;
  return {
    ...prev,
    academicYear: derivedYear,
    semester: nextSem,
    subjectCode: singleSubj?.code ?? '',
    subject: singleSubj?.name ?? '',
    className: computeAutoClassName(prev.department, nextSem, prev.section),
    ...(clearRoom ? { roomNo: '' } : {}),
  };
}

export function applySubjectSelection<T extends AcademicFormValues>(
  cfg: AcademicConfigState,
  prev: T,
  nextSubjectCode: string,
  opts?: { clearRoom?: boolean },
): T {
  const clearRoom = opts?.clearRoom !== false;
  const code = nextSubjectCode.trim().toUpperCase();
  if (!code) {
    return {
      ...prev,
      subjectCode: '',
      subject: '',
      ...(clearRoom ? { roomNo: '' } : {}),
    };
  }
  const subjs = getActiveSubjectsForDepartmentSemester(cfg, prev.department, prev.semester);
  const matched = subjs.find((s) => s.code.toUpperCase() === code);
  return {
    ...prev,
    subjectCode: matched?.code ?? code,
    subject: matched?.name ?? code,
    ...(clearRoom ? { roomNo: '' } : {}),
  };
}

export function applySectionSelection<T extends AcademicFormValues>(
  prev: T,
  nextSectionRaw: string,
): T {
  const cleanSection = nextSectionRaw.toUpperCase().replace(/\s+/g, ' ').slice(0, 20);
  const trimmed = cleanSection.trim();
  return {
    ...prev,
    section: cleanSection,
    className: trimmed ? computeAutoClassName(prev.department, prev.semester, trimmed) : '',
  };
}

export interface RoomWithTeams extends Room {
  assignedCount?: number;
  teams?: Team[];
}

export interface EvaluatedRoomChoice<R extends RoomWithTeams = RoomWithTeams> {
  room: R;
  occ: number;
  full: boolean;
  compatible: boolean;
  priority: number; // 0 = matching partial cohort, 1 = empty room, 2 = unavailable/incompatible
  displayLabel: string;
  unavailableReason: string | null;
}

export function evaluateRoomChoicesForTeam<R extends RoomWithTeams>(
  rooms: R[],
  cohort: {
    department: string;
    semester: number;
    subjectCode: string;
    subject: string;
  },
  excludeTeamId?: string,
): Array<EvaluatedRoomChoice<R>> {
  const targetGroupKey =
    cohort.department && cohort.semester > 0 && (cohort.subjectCode || cohort.subject)
      ? buildAcademicGroupKey(cohort.department, cohort.semester, cohort.subjectCode || cohort.subject)
      : '';

  return rooms
    .filter((r) => r.isActive !== false)
    .map((room) => {
      const activeTeamsInRoom = (room.teams ?? []).filter((rt) => rt.id !== excludeTeamId);
      const occ = excludeTeamId ? activeTeamsInRoom.length : room.assignedCount ?? activeTeamsInRoom.length;
      const full = occ >= room.capacity;

      const roomGroups = new Map<string, string>();
      for (const rt of activeTeamsInRoom) {
        const key = buildAcademicGroupKey(rt.department, rt.semester, rt.subjectCode || rt.subject);
        const label = `${rt.department || '?'} | Sem ${rt.semester ?? '?'} | ${(rt.subjectCode || rt.subject || '?').toUpperCase()}`;
        if (key) roomGroups.set(key, label);
      }

      const isEmpty = occ === 0;
      const isMatchingCohort =
        !isEmpty &&
        targetGroupKey !== '' &&
        roomGroups.size === 1 &&
        roomGroups.has(targetGroupKey);

      let compatible = false;
      let unavailableReason: string | null = null;

      if (!targetGroupKey) {
        compatible = false;
        unavailableReason = 'Select Dept, Year, Sem & Subject first';
      } else if (full) {
        compatible = false;
        const cohortDesc =
          roomGroups.size === 1 ? Array.from(roomGroups.values())[0] : 'Mixed Cohort';
        unavailableReason = `Room full (${occ}/${room.capacity} Teams · ${cohortDesc})`;
      } else if (isEmpty) {
        compatible = true;
      } else if (isMatchingCohort) {
        compatible = true;
      } else {
        compatible = false;
        const cohortDesc =
          roomGroups.size === 1 ? Array.from(roomGroups.values())[0] : 'Mixed Cohort';
        unavailableReason = `Incompatible (${cohortDesc})`;
      }

      const cohortSegment = isEmpty
        ? 'Empty Room'
        : roomGroups.size === 1
          ? Array.from(roomGroups.values())[0]
          : 'Mixed Cohort';

      const displayLabel = `${room.roomNo} | ${cohortSegment} | ${occ}/${room.capacity} Teams`;
      const priority = compatible ? (isMatchingCohort ? 0 : 1) : 2;

      return {
        room,
        occ,
        full,
        compatible,
        priority,
        displayLabel,
        unavailableReason,
      };
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.room.roomNo.localeCompare(b.room.roomNo, undefined, { numeric: true }),
    );
}
