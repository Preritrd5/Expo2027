export const TEAM_IMPORT_WORKSHEET_NAME = 'Teams';
export const TEAM_IMPORT_FILE_NAME = 'Project_Expo_2027_Bulk_Team_Registration.xlsx';
export const MAX_TEAM_SIZE = 8;
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export const TEAM_IMPORT_HEADERS = [
  'Team ID',
  'Team Name',
  'Project Title',
  'Department',
  'Semester',
  'Section',
  'Subject',
  'SRN',
  'Full Name',
  'Email',
  'Phone',
  'Role',
] as const;

export type TeamImportHeader = (typeof TEAM_IMPORT_HEADERS)[number];
export type ParticipantRole = 'Leader' | 'Member';

export interface ColumnSpec {
  header: TeamImportHeader;
  width: number;
  textFormat: boolean;
  promptTitle: string;
  promptBody: string;
}

export const TEAM_IMPORT_COLUMN_SPECS: readonly ColumnSpec[] = [
  {
    header: 'Team ID',
    width: 16,
    textFormat: true,
    promptTitle: 'Team ID',
    promptBody: 'Repeat the same Team ID (e.g. T001) for every member of a team.',
  },
  {
    header: 'Team Name',
    width: 26,
    textFormat: false,
    promptTitle: 'Team Name',
    promptBody: 'Must match across all rows with the same Team ID.',
  },
  {
    header: 'Project Title',
    width: 38,
    textFormat: false,
    promptTitle: 'Project Title',
    promptBody: 'Must match across all rows with the same Team ID.',
  },
  {
    header: 'Department',
    width: 18,
    textFormat: false,
    promptTitle: 'Department',
    promptBody: 'Academic department code (e.g. CSE, ECE, ISE, AI).',
  },
  {
    header: 'Semester',
    width: 14,
    textFormat: false,
    promptTitle: 'Semester',
    promptBody: 'Enter a whole semester number from 1 to 10 (e.g. 6).',
  },
  {
    header: 'Section',
    width: 12,
    textFormat: false,
    promptTitle: 'Section',
    promptBody: 'Class section (e.g. A, B, C).',
  },
  {
    header: 'Subject',
    width: 25,
    textFormat: false,
    promptTitle: 'Subject',
    promptBody: 'Course or expo subject (e.g. Project Expo).',
  },
  {
    header: 'SRN',
    width: 22,
    textFormat: true,
    promptTitle: 'SRN / Student ID',
    promptBody: 'Unique participant SRN / USN / student identifier.',
  },
  {
    header: 'Full Name',
    width: 30,
    textFormat: false,
    promptTitle: 'Full Name',
    promptBody: 'Participant full name.',
  },
  {
    header: 'Email',
    width: 38,
    textFormat: false,
    promptTitle: 'Email Address',
    promptBody: 'Unique valid email. Designated Leader receives Student Portal access.',
  },
  {
    header: 'Phone',
    width: 20,
    textFormat: true,
    promptTitle: 'Phone Number',
    promptBody: 'Valid contact number (7-15 digits, optional + prefix).',
  },
  {
    header: 'Role',
    width: 16,
    textFormat: false,
    promptTitle: 'Team Role',
    promptBody: 'Select Leader or Member. Exactly one Leader per Team ID.',
  },
] as const;

export interface TeamImportRow {
  teamId: string;
  teamName: string;
  projectTitle: string;
  department: string;
  semester: number;
  section: string;
  subject: string;
  srn: string;
  fullName: string;
  email: string;
  phone: string;
  role: ParticipantRole;
  rowNumber: number;
}

export interface RawSheetImportRow {
  rowNumber: number;
  values: Record<TeamImportHeader, string>;
  formulaColumns: TeamImportHeader[];
}

export interface ImportedParticipant {
  srn: string;
  fullName: string;
  email: string;
  phone: string;
  isLeader: boolean;
  sourceRow: number;
}

export interface ImportedTeam {
  externalTeamId: string;
  teamName: string;
  projectTitle: string;
  department: string;
  semester: number;
  section: string;
  subject: string;
  className: string;
  roomId: string | null;
  projectSummary: string | null;
  members: ImportedParticipant[];
}

export interface ImportIssue {
  rowNumber: number;
  teamId?: string;
  column: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ExistingImportContext {
  existingTeamIds?: Set<string>;
  existingEmails?: Set<string>;
  existingSrns?: Set<string>;
}

export interface TeamImportAnalysis {
  totalRows: number;
  totalTeams: number;
  totalParticipants: number;
  totalLeaders: number;
  totalMembers: number;
  validTeamsCount: number;
  invalidTeamsCount: number;
  duplicateParticipantsCount: number;
  teams: ImportedTeam[];
  invalidTeamIds: Set<string>;
  issues: ImportIssue[];
  rowErrorsByRow: Map<number, ImportIssue[]>;
}

export function generateClassName(
  semester: number,
  department: string,
  section: string,
): string {
  const cleanSem = Math.trunc(semester);
  const suffix =
    cleanSem % 100 >= 11 && cleanSem % 100 <= 13
      ? 'th'
      : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[cleanSem % 10] ?? 'th';

  return `${cleanSem}${suffix} Sem ${department.trim().toUpperCase()}-${section.trim().toUpperCase()}`;
}

export function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeComparable(value: string): string {
  return normalizeText(value).toLowerCase();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeSrn(value: string): string {
  return value.trim().replace(/\s+/g, '').toUpperCase();
}

export function normalizePhone(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(value));
}

export function isValidPhone(value: string): boolean {
  const cleaned = value.trim();
  if (!cleaned || !/^\+?[\d\s().-]+$/.test(cleaned)) return false;
  const digits = cleaned.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function parseSemester(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 1 || num > 10) return null;
  return num;
}

export function parseParticipantRole(raw: string): ParticipantRole | null {
  const clean = raw.trim().toLowerCase();
  if (clean === 'leader') return 'Leader';
  if (clean === 'member') return 'Member';
  return null;
}

export function groupAndValidateRawRows(
  rawRows: RawSheetImportRow[],
  existing: ExistingImportContext = {},
): TeamImportAnalysis {
  const issues: ImportIssue[] = [];
  const validParsedRows: TeamImportRow[] = [];

  const existingTeamIds = new Set(
    Array.from(existing.existingTeamIds ?? []).map((x) => x.trim().toUpperCase()),
  );
  const existingEmails = new Set(
    Array.from(existing.existingEmails ?? []).map((x) => normalizeEmail(x)),
  );
  const existingSrns = new Set(
    Array.from(existing.existingSrns ?? []).map((x) => normalizeSrn(x)),
  );

  for (const raw of rawRows) {
    const v = raw.values;
    const rawTeamId = normalizeText(v['Team ID'] ?? '').toUpperCase();

    if (raw.formulaColumns.length > 0) {
      for (const col of raw.formulaColumns) {
        issues.push({
          rowNumber: raw.rowNumber,
          teamId: rawTeamId || undefined,
          column: col,
          message: `Formula expressions are not allowed in "${col}".`,
          severity: 'error',
        });
      }
      continue;
    }

    const rowErrors: ImportIssue[] = [];
    const pushErr = (column: string, message: string) => {
      rowErrors.push({
        rowNumber: raw.rowNumber,
        teamId: rawTeamId || undefined,
        column,
        message,
        severity: 'error',
      });
    };

    const teamName = normalizeText(v['Team Name'] ?? '');
    const projectTitle = normalizeText(v['Project Title'] ?? '');
    const department = normalizeText(v['Department'] ?? '').toUpperCase();
    const semester = parseSemester(v['Semester'] ?? '');
    const section = normalizeText(v['Section'] ?? '').toUpperCase();
    const subject = normalizeText(v['Subject'] ?? '');
    const srn = normalizeSrn(v['SRN'] ?? '');
    const fullName = normalizeText(v['Full Name'] ?? '');
    const email = normalizeEmail(v['Email'] ?? '');
    const phone = normalizePhone(v['Phone'] ?? '');
    const role = parseParticipantRole(v['Role'] ?? '');

    if (!rawTeamId) pushErr('Team ID', 'Team ID is required.');
    else if (rawTeamId.length > 32) pushErr('Team ID', 'Team ID must be 32 characters or fewer.');

    if (!teamName || teamName.length < 2) pushErr('Team Name', 'Team Name is required (min 2 chars).');
    if (!projectTitle || projectTitle.length < 2) {
      pushErr('Project Title', 'Project Title is required (min 2 chars).');
    }
    if (!department) pushErr('Department', 'Department is required.');
    if (semester === null) pushErr('Semester', 'Semester must be a whole number between 1 and 10.');
    if (!section) pushErr('Section', 'Section is required.');
    if (!subject) pushErr('Subject', 'Subject is required.');
    if (!srn || srn.length < 2) pushErr('SRN', 'SRN is required.');
    if (!fullName || fullName.length < 2) pushErr('Full Name', 'Full Name is required.');
    if (!email || !isValidEmail(email)) pushErr('Email', 'Invalid email address.');
    if (!phone || !isValidPhone(phone)) pushErr('Phone', 'Invalid phone number.');
    if (!role) pushErr('Role', 'Role must be "Leader" or "Member".');

    if (rowErrors.length > 0) {
      issues.push(...rowErrors);
      continue;
    }

    validParsedRows.push({
      teamId: rawTeamId,
      teamName,
      projectTitle,
      department,
      semester: semester!,
      section,
      subject,
      srn,
      fullName,
      email,
      phone,
      role: role!,
      rowNumber: raw.rowNumber,
    });
  }

  const teamsMap = new Map<string, ImportedTeam>();
  const batchSrnRows = new Map<string, number>();
  const batchEmailRows = new Map<string, number>();
  let duplicateParticipantsCount = 0;

  for (const row of validParsedRows) {
    const teamKey = row.teamId.trim().toUpperCase();

    if (!teamsMap.has(teamKey)) {
      teamsMap.set(teamKey, {
        externalTeamId: teamKey,
        teamName: row.teamName,
        projectTitle: row.projectTitle,
        department: row.department,
        semester: row.semester,
        section: row.section,
        subject: row.subject,
        className: generateClassName(row.semester, row.department, row.section),
        roomId: null,
        projectSummary: null,
        members: [],
      });

      if (existingTeamIds.has(teamKey)) {
        issues.push({
          rowNumber: row.rowNumber,
          teamId: teamKey,
          column: 'Team ID',
          message: `Team ${teamKey} is already registered in this event.`,
          severity: 'error',
        });
      }
    }

    const team = teamsMap.get(teamKey)!;

    const checks: Array<[string, boolean, string]> = [
      [
        'Team Name',
        normalizeComparable(team.teamName) === normalizeComparable(row.teamName),
        `Team Name does not match the other rows of Team ${teamKey}.`,
      ],
      [
        'Project Title',
        normalizeComparable(team.projectTitle) === normalizeComparable(row.projectTitle),
        `Project title does not match the other rows of Team ${teamKey}.`,
      ],
      [
        'Department',
        normalizeComparable(team.department) === normalizeComparable(row.department),
        `Department does not match the other rows of Team ${teamKey}.`,
      ],
      [
        'Semester',
        team.semester === row.semester,
        `Semester does not match the other rows of Team ${teamKey}.`,
      ],
      [
        'Section',
        normalizeComparable(team.section) === normalizeComparable(row.section),
        `Section does not match the other rows of Team ${teamKey}.`,
      ],
      [
        'Subject',
        normalizeComparable(team.subject) === normalizeComparable(row.subject),
        `Subject does not match the other rows of Team ${teamKey}.`,
      ],
    ];

    for (const [col, ok, message] of checks) {
      if (!ok) {
        issues.push({
          rowNumber: row.rowNumber,
          teamId: teamKey,
          column: col,
          message,
          severity: 'error',
        });
      }
    }

    if (existingSrns.has(row.srn)) {
      duplicateParticipantsCount += 1;
      issues.push({
        rowNumber: row.rowNumber,
        teamId: teamKey,
        column: 'SRN',
        message: 'This student is already registered for the event.',
        severity: 'error',
      });
    } else if (batchSrnRows.has(row.srn)) {
      duplicateParticipantsCount += 1;
      issues.push({
        rowNumber: row.rowNumber,
        teamId: teamKey,
        column: 'SRN',
        message: `Duplicate SRN ${row.srn} (already listed on row ${batchSrnRows.get(row.srn)}).`,
        severity: 'error',
      });
    } else {
      batchSrnRows.set(row.srn, row.rowNumber);
    }

    if (existingEmails.has(row.email)) {
      duplicateParticipantsCount += 1;
      issues.push({
        rowNumber: row.rowNumber,
        teamId: teamKey,
        column: 'Email',
        message: 'This email is already registered for the event.',
        severity: 'error',
      });
    } else if (batchEmailRows.has(row.email)) {
      duplicateParticipantsCount += 1;
      issues.push({
        rowNumber: row.rowNumber,
        teamId: teamKey,
        column: 'Email',
        message: `Duplicate email ${row.email} (already listed on row ${batchEmailRows.get(row.email)}).`,
        severity: 'error',
      });
    } else {
      batchEmailRows.set(row.email, row.rowNumber);
    }

    team.members.push({
      srn: row.srn,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      isLeader: row.role === 'Leader',
      sourceRow: row.rowNumber,
    });
  }

  for (const team of teamsMap.values()) {
    const leaders = team.members.filter((m) => m.isLeader);
    const firstRow = team.members[0]?.sourceRow ?? 0;

    if (leaders.length === 0) {
      issues.push({
        rowNumber: firstRow,
        teamId: team.externalTeamId,
        column: 'Role',
        message: `Team ${team.externalTeamId} must contain exactly one Leader.`,
        severity: 'error',
      });
    } else if (leaders.length > 1) {
      issues.push({
        rowNumber: leaders[1].sourceRow,
        teamId: team.externalTeamId,
        column: 'Role',
        message: `Team ${team.externalTeamId} contains multiple leaders.`,
        severity: 'error',
      });
    }

    if (team.members.length > MAX_TEAM_SIZE) {
      issues.push({
        rowNumber: team.members[MAX_TEAM_SIZE].sourceRow,
        teamId: team.externalTeamId,
        column: 'Team ID',
        message: `Team ${team.externalTeamId} exceeds eight participants.`,
        severity: 'error',
      });
    }
  }

  const invalidTeamIds = new Set<string>();
  const rowErrorsByRow = new Map<number, ImportIssue[]>();

  for (const issue of issues) {
    if (issue.teamId) invalidTeamIds.add(issue.teamId);
    const cur = rowErrorsByRow.get(issue.rowNumber) ?? [];
    cur.push(issue);
    rowErrorsByRow.set(issue.rowNumber, cur);
  }

  const teams = Array.from(teamsMap.values());
  const validTeamsCount = teams.filter((t) => !invalidTeamIds.has(t.externalTeamId)).length;
  const invalidTeamsCount = teams.length - validTeamsCount;
  const totalParticipants = teams.reduce((sum, t) => sum + t.members.length, 0);
  const totalLeaders = teams.reduce(
    (sum, t) => sum + t.members.filter((m) => m.isLeader).length,
    0,
  );
  const totalMembers = Math.max(0, totalParticipants - totalLeaders);

  return {
    totalRows: rawRows.length,
    totalTeams: teams.length,
    totalParticipants,
    totalLeaders,
    totalMembers,
    validTeamsCount,
    invalidTeamsCount,
    duplicateParticipantsCount,
    teams,
    invalidTeamIds,
    issues,
    rowErrorsByRow,
  };
}
