export interface AcademicDepartment {
  code: string;
  name: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AcademicSubject {
  code: string;
  name: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AcademicOffering {
  id: string; // Stable ID e.g. CSE-1-BEC
  departmentCode: string;
  academicYear: number; // 1, 2, 3, 4
  semester: number; // 1, 3, 5, etc.
  subjectCode: string;
  subjectName?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AcademicConfigState {
  departments: AcademicDepartment[];
  subjects: AcademicSubject[];
  offerings: AcademicOffering[];
}

export const ACADEMIC_YEAR_LABELS: Record<number, string> = {
  1: 'First Year',
  2: 'Second Year',
  3: 'Third Year',
  4: 'Fourth Year',
};

export const LEGACY_AMBIGUOUS_SUBJECTS = new Set([
  'project expo',
  'major project',
  'mini project',
  'project',
  'expo',
]);

export function semesterToAcademicYear(semester?: number | null): number | null {
  if (typeof semester !== 'number' || !Number.isFinite(semester)) return null;
  const sem = Math.trunc(semester);
  if (sem <= 0) return null;
  return Math.ceil(sem / 2);
}

export function formatAcademicYearLabel(year?: number | null): string {
  if (typeof year !== 'number' || !Number.isFinite(year)) return '';
  return ACADEMIC_YEAR_LABELS[Math.trunc(year)] ?? `Year ${Math.trunc(year)}`;
}

export function makeAcademicComboId(
  departmentCode: string,
  semester: number,
  subjectCode: string,
): string {
  const dept = departmentCode.trim().toUpperCase();
  const subj = subjectCode.trim().toUpperCase();
  return `${dept}-${Math.trunc(semester)}-${subj}`;
}

export function normalizeSubjectCode(raw?: string | null): string {
  return (raw ?? '').trim().toUpperCase();
}

export function buildAcademicGroupKey(
  departmentCode?: string,
  semester?: number | null,
  subjectCode?: string,
): string {
  const dept = (departmentCode ?? '').trim().toUpperCase();
  const sem = typeof semester === 'number' && Number.isFinite(semester) ? Math.trunc(semester) : 0;
  const subj = (subjectCode ?? '').trim().toUpperCase();
  if (!dept || sem <= 0 || !subj) return '';
  return `${dept}::${sem}::${subj}`;
}

export function createDefaultAcademicConfig(): AcademicConfigState {
  const now = '2026-12-29T00:00:00.000Z';

  const departments: AcademicDepartment[] = [
    { code: 'CSE', name: 'Computer Science Engineering', isActive: true, createdAt: now },
    { code: 'AML', name: 'Artificial Intelligence and Machine Learning', isActive: true, createdAt: now },
    { code: 'EC', name: 'Electronics and Communication', isActive: true, createdAt: now },
    { code: 'DSA', name: 'Data Science and Analytics', isActive: true, createdAt: now },
  ];

  const subjects: AcademicSubject[] = [
    { code: 'BEC', name: 'Basic Electronic Circuit', isActive: true, createdAt: now },
    { code: 'DTI', name: 'Design Thinking and Innovation', isActive: true, createdAt: now },
    { code: 'DBMS', name: 'Database Management Systems', isActive: true, createdAt: now },
    { code: 'OOPS', name: 'Object-Oriented Programming Systems', isActive: true, createdAt: now },
    { code: 'BDT', name: 'Big Data Technologies', isActive: true, createdAt: now },
    { code: 'ML', name: 'Machine Learning', isActive: true, createdAt: now },
    { code: 'AEC', name: 'Analog Electronic Circuit', isActive: true, createdAt: now },
    { code: 'DEC', name: 'Digital Electronic Circuit', isActive: true, createdAt: now },
    { code: 'MPMC', name: 'Microprocessor and Microcontroller', isActive: true, createdAt: now },
    { code: 'VLSI', name: 'Very Large Scale Integration', isActive: true, createdAt: now },
    { code: 'DSP', name: 'Digital Signal Processing', isActive: true, createdAt: now },
  ];

  const subjectByCode = new Map(subjects.map((s) => [s.code, s.name]));

  const combos: Array<[string, number, string]> = [
    // DEPARTMENT 1 — CSE (6)
    ['CSE', 1, 'BEC'],
    ['CSE', 1, 'DTI'],
    ['CSE', 3, 'DBMS'],
    ['CSE', 3, 'OOPS'],
    ['CSE', 5, 'BDT'],
    ['CSE', 5, 'ML'],
    // DEPARTMENT 2 — AML (5)
    ['AML', 1, 'BEC'],
    ['AML', 3, 'DBMS'],
    ['AML', 3, 'OOPS'],
    ['AML', 5, 'BDT'],
    ['AML', 5, 'ML'],
    // DEPARTMENT 3 — EC (6)
    ['EC', 1, 'BEC'],
    ['EC', 3, 'AEC'],
    ['EC', 3, 'DEC'],
    ['EC', 3, 'MPMC'],
    ['EC', 5, 'VLSI'],
    ['EC', 5, 'DSP'],
    // DEPARTMENT 4 — DSA (1)
    ['DSA', 1, 'DTI'],
  ];

  const offerings: AcademicOffering[] = combos.map(([departmentCode, semester, subjectCode]) => ({
    id: makeAcademicComboId(departmentCode, semester, subjectCode),
    departmentCode,
    academicYear: semesterToAcademicYear(semester) ?? 1,
    semester,
    subjectCode,
    subjectName: subjectByCode.get(subjectCode) ?? subjectCode,
    isActive: true,
    createdAt: now,
  }));

  return { departments, subjects, offerings };
}

export function normalizeAcademicConfig(
  raw?: Partial<AcademicConfigState> | null,
): AcademicConfigState {
  const defaults = createDefaultAcademicConfig();
  const departments = Array.isArray(raw?.departments) && raw.departments.length > 0
    ? raw.departments.map((d) => ({
        ...d,
        code: d.code.trim().toUpperCase(),
        name: d.name.trim(),
        isActive: d.isActive !== false,
      }))
    : defaults.departments;

  const subjects = Array.isArray(raw?.subjects) && raw.subjects.length > 0
    ? raw.subjects.map((s) => ({
        ...s,
        code: s.code.trim().toUpperCase(),
        name: s.name.trim(),
        isActive: s.isActive !== false,
      }))
    : defaults.subjects;

  const subjectByCode = new Map(subjects.map((s) => [s.code, s.name]));

  const offerings = Array.isArray(raw?.offerings) && raw.offerings.length > 0
    ? raw.offerings.map((o) => {
        const dept = o.departmentCode.trim().toUpperCase();
        const sem = Math.trunc(Number(o.semester));
        const subj = o.subjectCode.trim().toUpperCase();
        const year =
          typeof o.academicYear === 'number' && Number.isFinite(o.academicYear)
            ? Math.trunc(o.academicYear)
            : semesterToAcademicYear(sem) ?? 1;
        return {
          ...o,
          id: o.id || makeAcademicComboId(dept, sem, subj),
          departmentCode: dept,
          academicYear: year,
          semester: sem,
          subjectCode: subj,
          subjectName: subjectByCode.get(subj) ?? o.subjectName ?? subj,
          isActive: o.isActive !== false,
        };
      })
    : defaults.offerings;

  return { departments, subjects, offerings };
}

export function isLegacyAmbiguousSubjectName(rawSubject?: string | null): boolean {
  const clean = (rawSubject ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!clean) return true;
  return LEGACY_AMBIGUOUS_SUBJECTS.has(clean);
}

export interface AcademicResolutionResult {
  valid: boolean;
  ambiguousLegacy: boolean;
  departmentCode: string;
  departmentName?: string;
  academicYear?: number;
  semester?: number;
  subjectCode?: string;
  subjectName?: string;
  offering?: AcademicOffering;
  error?: string;
}

export function parseAcademicYearInput(raw?: string | number | null): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.trunc(raw);
    return n >= 1 && n <= 4 ? n : null;
  }
  const clean = String(raw ?? '').trim().toLowerCase();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number(clean);
    return n >= 1 && n <= 4 ? n : null;
  }
  if (clean.includes('first') || clean === '1st' || clean === '1st year' || clean === 'year 1' || clean === 'fy') return 1;
  if (clean.includes('second') || clean === '2nd' || clean === '2nd year' || clean === 'year 2' || clean === 'sy') return 2;
  if (clean.includes('third') || clean === '3rd' || clean === '3rd year' || clean === 'year 3' || clean === 'ty') return 3;
  if (clean.includes('fourth') || clean === '4th' || clean === '4th year' || clean === 'year 4') return 4;
  return null;
}

/**
 * Strictly validates a (department, academicYear?, semester, subject/subjectCode) tuple
 * against the centralized academic configuration without silently converting unknown
 * or ambiguous values into unrelated subjects.
 */
export function resolveAcademicSelection(
  config: AcademicConfigState,
  input: {
    department?: string | null;
    academicYear?: number | string | null;
    semester?: number | string | null;
    subject?: string | null;
    subjectCode?: string | null;
    requireActive?: boolean;
  },
): AcademicResolutionResult {
  const requireActive = input.requireActive !== false;
  const deptInput = (input.department ?? '').trim().toUpperCase();
  if (!deptInput) {
    return { valid: false, ambiguousLegacy: true, departmentCode: '', error: 'Department is required.' };
  }

  const dept = config.departments.find((d) => d.code.toUpperCase() === deptInput);
  if (!dept) {
    return {
      valid: false,
      ambiguousLegacy: false,
      departmentCode: deptInput,
      error: `Unknown department "${deptInput}". Register or select a configured department.`,
    };
  }
  if (requireActive && !dept.isActive) {
    return {
      valid: false,
      ambiguousLegacy: false,
      departmentCode: dept.code,
      departmentName: dept.name,
      error: `Department "${dept.code}" is currently disabled.`,
    };
  }

  const semRaw =
    typeof input.semester === 'number'
      ? input.semester
      : /^\d+$/.test(String(input.semester ?? '').trim())
        ? Number(String(input.semester).trim())
        : null;
  if (semRaw === null || !Number.isInteger(semRaw) || semRaw < 1 || semRaw > 10) {
    return {
      valid: false,
      ambiguousLegacy: true,
      departmentCode: dept.code,
      departmentName: dept.name,
      error: `Provide a valid Semester for department ${dept.code}.`,
    };
  }

  const parsedYear = parseAcademicYearInput(input.academicYear);
  const derivedYear = semesterToAcademicYear(semRaw) ?? 1;
  if (parsedYear !== null && parsedYear !== derivedYear) {
    return {
      valid: false,
      ambiguousLegacy: false,
      departmentCode: dept.code,
      departmentName: dept.name,
      semester: semRaw,
      error: `Academic Year (${formatAcademicYearLabel(parsedYear)}) does not match Semester ${semRaw}.`,
    };
  }

  const rawSubjectToken = (input.subjectCode || input.subject || '').trim().replace(/\s+/g, ' ');
  if (!rawSubjectToken) {
    return {
      valid: false,
      ambiguousLegacy: true,
      departmentCode: dept.code,
      departmentName: dept.name,
      academicYear: derivedYear,
      semester: semRaw,
      error: `Subject is required for ${dept.code} Semester ${semRaw}.`,
    };
  }

  if (isLegacyAmbiguousSubjectName(rawSubjectToken)) {
    return {
      valid: false,
      ambiguousLegacy: true,
      departmentCode: dept.code,
      departmentName: dept.name,
      academicYear: derivedYear,
      semester: semRaw,
      error: `"${rawSubjectToken}" is a legacy placeholder subject. Academic configuration required.`,
    };
  }

  const tokenUpper = rawSubjectToken.toUpperCase();
  const tokenLower = rawSubjectToken.toLowerCase();

  const matchingForDeptSem = config.offerings.filter(
    (o) =>
      o.departmentCode.toUpperCase() === dept.code.toUpperCase() &&
      o.semester === semRaw &&
      (!requireActive || o.isActive),
  );

  if (matchingForDeptSem.length === 0) {
    return {
      valid: false,
      ambiguousLegacy: false,
      departmentCode: dept.code,
      departmentName: dept.name,
      academicYear: derivedYear,
      semester: semRaw,
      error: `No active subjects are configured for ${dept.code} Semester ${semRaw}.`,
    };
  }

  const subjectLookup = new Map(config.subjects.map((s) => [s.code.toUpperCase(), s]));
  const offering = matchingForDeptSem.find((o) => {
    const subj = subjectLookup.get(o.subjectCode.toUpperCase());
    if (requireActive && subj && !subj.isActive) return false;
    const subjName = (subj?.name ?? o.subjectName ?? '').trim().toLowerCase();
    return (
      o.subjectCode.toUpperCase() === tokenUpper ||
      (subjName !== '' && subjName === tokenLower) ||
      `${o.subjectCode} - ${subj?.name ?? ''}`.toLowerCase() === tokenLower ||
      `${o.subjectCode} — ${subj?.name ?? ''}`.toLowerCase() === tokenLower
    );
  });

  if (!offering) {
    const validCodes = matchingForDeptSem.map((o) => o.subjectCode).join(', ');
    return {
      valid: false,
      ambiguousLegacy: false,
      departmentCode: dept.code,
      departmentName: dept.name,
      academicYear: derivedYear,
      semester: semRaw,
      error: `Subject "${rawSubjectToken}" is invalid for ${dept.code} Semester ${semRaw}. Valid subjects: ${validCodes}.`,
    };
  }

  const subjObj = subjectLookup.get(offering.subjectCode.toUpperCase());
  return {
    valid: true,
    ambiguousLegacy: false,
    departmentCode: dept.code,
    departmentName: dept.name,
    academicYear: offering.academicYear,
    semester: offering.semester,
    subjectCode: offering.subjectCode,
    subjectName: subjObj?.name ?? offering.subjectName ?? offering.subjectCode,
    offering: {
      ...offering,
      subjectName: subjObj?.name ?? offering.subjectName ?? offering.subjectCode,
    },
  };
}

export function getActiveDepartments(config: AcademicConfigState): AcademicDepartment[] {
  return config.departments.filter((d) => d.isActive);
}

export function getActiveYearsForDepartment(
  config: AcademicConfigState,
  departmentCode: string,
): number[] {
  const dept = departmentCode.trim().toUpperCase();
  if (!dept) return [];
  const activeSubjects = new Set(config.subjects.filter((s) => s.isActive).map((s) => s.code));
  const years = new Set<number>();
  for (const o of config.offerings) {
    if (
      o.isActive &&
      o.departmentCode.toUpperCase() === dept &&
      activeSubjects.has(o.subjectCode)
    ) {
      years.add(o.academicYear);
    }
  }
  return Array.from(years).sort((a, b) => a - b);
}

export function getActiveSemestersForDepartmentYear(
  config: AcademicConfigState,
  departmentCode: string,
  academicYear?: number | null,
): number[] {
  const dept = departmentCode.trim().toUpperCase();
  if (!dept) return [];
  const activeSubjects = new Set(config.subjects.filter((s) => s.isActive).map((s) => s.code));
  const sems = new Set<number>();
  for (const o of config.offerings) {
    if (
      o.isActive &&
      o.departmentCode.toUpperCase() === dept &&
      activeSubjects.has(o.subjectCode) &&
      (academicYear == null || o.academicYear === academicYear)
    ) {
      sems.add(o.semester);
    }
  }
  return Array.from(sems).sort((a, b) => a - b);
}

export function getActiveSubjectsForDepartmentSemester(
  config: AcademicConfigState,
  departmentCode: string,
  semester?: number | null,
): Array<{ code: string; name: string; offeringId: string }> {
  const dept = departmentCode.trim().toUpperCase();
  if (!dept || typeof semester !== 'number') return [];
  const subjectByCode = new Map(
    config.subjects.filter((s) => s.isActive).map((s) => [s.code.toUpperCase(), s]),
  );
  const seen = new Set<string>();
  const out: Array<{ code: string; name: string; offeringId: string }> = [];
  for (const o of config.offerings) {
    if (!o.isActive || o.departmentCode.toUpperCase() !== dept || o.semester !== semester) {
      continue;
    }
    const subj = subjectByCode.get(o.subjectCode.toUpperCase());
    if (!subj || seen.has(subj.code)) continue;
    seen.add(subj.code);
    out.push({ code: subj.code, name: subj.name, offeringId: o.id });
  }
  return out;
}

export function formatTeamSubjectDisplay(
  team: { subject?: string; subjectCode?: string },
  config?: AcademicConfigState | null,
): string {
  const code = (team.subjectCode ?? '').trim().toUpperCase();
  if (code) {
    const found = config?.subjects.find((s) => s.code.toUpperCase() === code);
    return found ? `${code} — ${found.name}` : team.subject && team.subject !== code ? `${code} — ${team.subject}` : code;
  }
  return (team.subject ?? '').trim() || 'Unspecified';
}

export interface TeamAcademicDiagnostic {
  valid: boolean;
  issues: string[];
  resolution: AcademicResolutionResult;
}

/**
 * Inspects a team's stored academic fields against the centralized AcademicConfigState
 * and returns specific field-level diagnostics for legacy cleanup & allocation gating.
 */
export function diagnoseTeamAcademicStatus(
  config: AcademicConfigState,
  team: {
    department?: string | null;
    academicYear?: number | null;
    semester?: number | null;
    subjectCode?: string | null;
    subject?: string | null;
    academicConfigRequired?: boolean;
  },
): TeamAcademicDiagnostic {
  const resolution = resolveAcademicSelection(config, {
    department: team.department,
    academicYear: team.academicYear,
    semester: team.semester,
    subjectCode: team.subjectCode,
    subject: team.subject,
    requireActive: true,
  });

  if (resolution.valid && !team.academicConfigRequired) {
    return { valid: true, issues: [], resolution };
  }

  const issues: string[] = [];
  const deptRaw = (team.department ?? '').trim().toUpperCase();
  const activeDepts = getActiveDepartments(config);
  const deptMatch = activeDepts.find((d) => d.code.toUpperCase() === deptRaw);
  if (!deptRaw) {
    issues.push('Missing department');
  } else if (!deptMatch) {
    issues.push(
      `Invalid department "${deptRaw}" (valid: ${activeDepts.map((d) => d.code).join(', ')})`,
    );
  }

  const semNum =
    typeof team.semester === 'number' && Number.isFinite(team.semester) && team.semester > 0
      ? Math.trunc(team.semester)
      : null;
  if (semNum === null) {
    issues.push('Missing semester');
  } else if (deptMatch) {
    const validSems = getActiveSemestersForDepartmentYear(config, deptMatch.code);
    if (!validSems.includes(semNum)) {
      issues.push(
        `Invalid semester ${semNum} for ${deptMatch.code} (valid: ${validSems.map((s) => `Sem ${s}`).join(', ')})`,
      );
    }
  }

  const rawSubj = (team.subjectCode || team.subject || '').trim();
  if (!rawSubj) {
    issues.push('Missing subject');
  } else if (isLegacyAmbiguousSubjectName(rawSubj)) {
    issues.push(`Legacy placeholder subject "${rawSubj}"`);
  } else if (deptMatch && semNum !== null) {
    const validSubjs = getActiveSubjectsForDepartmentSemester(config, deptMatch.code, semNum);
    const subjMatched = validSubjs.some(
      (s) =>
        s.code.toUpperCase() === rawSubj.toUpperCase() ||
        s.name.toLowerCase() === rawSubj.toLowerCase(),
    );
    if (!subjMatched) {
      issues.push(
        validSubjs.length > 0
          ? `Subject "${rawSubj}" not offered in ${deptMatch.code} Sem ${semNum} (valid: ${validSubjs.map((s) => s.code).join(', ')})`
          : `No active subjects configured for ${deptMatch.code} Sem ${semNum}`,
      );
    }
  }

  if (issues.length === 0) {
    issues.push(resolution.error || 'Academic configuration required');
  }

  return { valid: false, issues, resolution };
}
