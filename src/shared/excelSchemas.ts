import { canonicalizeImportedJudgeDepartment } from './evaluationUtils.ts';
import {
  TEAM_IMPORT_FILE_NAME,
  TEAM_IMPORT_HEADERS,
  TEAM_IMPORT_WORKSHEET_NAME,
  generateClassName,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  normalizePhone,
  normalizeSrn,
  normalizeText,
  parseSemester,
  type ImportIssue,
} from './teamImportSchema.ts';

export const VOLUNTEER_IMPORT_FILE_NAME = 'Project_Expo_2027_Volunteers_Template.xlsx';
export const VOLUNTEER_IMPORT_WORKSHEET_NAME = 'Volunteers';
export const VOLUNTEER_IMPORT_HEADERS = [
  'Full Name',
  'SRN',
  'Email',
  'Phone',
  'Department',
  'Semester',
  'Section',
] as const;

export type VolunteerImportHeader = (typeof VOLUNTEER_IMPORT_HEADERS)[number];

export const JUDGE_IMPORT_FILE_NAME = 'Project_Expo_2027_Judges_Template.xlsx';
export const JUDGE_IMPORT_WORKSHEET_NAME = 'Judges';
export const JUDGE_IMPORT_HEADERS = [
  'Full Name',
  'Email',
  'Phone',
  'Designation',
  'Organization',
  'Department',
  'Expertise',
] as const;

export type JudgeImportHeader = (typeof JUDGE_IMPORT_HEADERS)[number];

export const ROOM_IMPORT_FILE_NAME = 'Project_Expo_2027_Rooms_Template.xlsx';
export const ROOM_IMPORT_WORKSHEET_NAME = 'Rooms';
export const ROOM_IMPORT_HEADERS = [
  'Room Number',
  'Building',
  'Floor',
  'Team Capacity',
] as const;

export type RoomImportHeader = (typeof ROOM_IMPORT_HEADERS)[number];

export const IMPORT_SCHEMAS = {
  teams: {
    fileName: TEAM_IMPORT_FILE_NAME,
    sheetName: TEAM_IMPORT_WORKSHEET_NAME,
    headers: TEAM_IMPORT_HEADERS,
  },
  volunteers: {
    fileName: VOLUNTEER_IMPORT_FILE_NAME,
    sheetName: VOLUNTEER_IMPORT_WORKSHEET_NAME,
    headers: VOLUNTEER_IMPORT_HEADERS,
  },
  judges: {
    fileName: JUDGE_IMPORT_FILE_NAME,
    sheetName: JUDGE_IMPORT_WORKSHEET_NAME,
    headers: JUDGE_IMPORT_HEADERS,
  },
  rooms: {
    fileName: ROOM_IMPORT_FILE_NAME,
    sheetName: ROOM_IMPORT_WORKSHEET_NAME,
    headers: ROOM_IMPORT_HEADERS,
  },
} as const;

export interface SchemaColumnSpec {
  header: string;
  width: number;
  textFormat: boolean;
  promptTitle?: string;
  promptBody?: string;
}

export const VOLUNTEER_COLUMN_SPECS: readonly SchemaColumnSpec[] = [
  { header: 'Full Name', width: 28, textFormat: false, promptTitle: 'Full Name', promptBody: 'Volunteer full name.' },
  { header: 'SRN', width: 22, textFormat: true, promptTitle: 'SRN / Student ID', promptBody: 'Unique volunteer student SRN.' },
  { header: 'Email', width: 34, textFormat: false, promptTitle: 'Email Address', promptBody: 'Used for self-service Volunteer Sign Up.' },
  { header: 'Phone', width: 20, textFormat: true, promptTitle: 'Phone Number', promptBody: 'Valid contact number (7-15 digits).' },
  { header: 'Department', width: 16, textFormat: false, promptTitle: 'Department', promptBody: 'Academic department (e.g. CSE, ECE).' },
  { header: 'Semester', width: 13, textFormat: false, promptTitle: 'Semester', promptBody: 'Whole semester number (1 to 10).' },
  { header: 'Section', width: 12, textFormat: false, promptTitle: 'Section', promptBody: 'Section (e.g. A, B).' },
];

export const JUDGE_COLUMN_SPECS: readonly SchemaColumnSpec[] = [
  { header: 'Full Name', width: 28, textFormat: false, promptTitle: 'Full Name', promptBody: 'Judge full name.' },
  { header: 'Email', width: 34, textFormat: false, promptTitle: 'Email Address', promptBody: 'Used for self-service Judge Sign Up.' },
  { header: 'Phone', width: 20, textFormat: true, promptTitle: 'Phone Number', promptBody: 'Valid contact number (7-15 digits).' },
  { header: 'Designation', width: 24, textFormat: false, promptTitle: 'Designation', promptBody: 'Role or title (e.g. Senior Architect, Professor).' },
  { header: 'Organization', width: 28, textFormat: false, promptTitle: 'Organization', promptBody: 'Company, university, or department.' },
  { header: 'Department', width: 20, textFormat: false, promptTitle: 'Department', promptBody: 'Optional department for internal/academic judges.' },
  { header: 'Expertise', width: 28, textFormat: false, promptTitle: 'Expertise', promptBody: 'Domain specialization (e.g. AI/ML, Embedded).' },
];

export const ROOM_COLUMN_SPECS: readonly SchemaColumnSpec[] = [
  { header: 'Room Number', width: 22, textFormat: true, promptTitle: 'Room Number', promptBody: 'Unique room number (e.g. A-412, C-301, 007). Stored as text to preserve leading zeros.' },
  { header: 'Building', width: 25, textFormat: false, promptTitle: 'Building', promptBody: 'Building or academic block (e.g. Block A).' },
  { header: 'Floor', width: 20, textFormat: false, promptTitle: 'Floor', promptBody: 'Floor description (e.g. 4th Floor, Ground Floor).' },
  { header: 'Team Capacity', width: 20, textFormat: false, promptTitle: 'Team Capacity', promptBody: 'Whole number of teams allowed (1 to 60).' },
];

export interface RawGenericSheetRow<H extends string> {
  rowNumber: number;
  values: Record<H, string>;
  formulaColumns: H[];
}

export interface ImportedVolunteer {
  fullName: string;
  srn: string;
  email: string;
  phone: string;
  department: string;
  semester: number;
  section: string;
  className: string;
  sourceRow: number;
}

export interface VolunteerImportContext {
  existingEmails?: Set<string>;
  existingSrns?: Set<string>;
}

export interface VolunteerImportAnalysis {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  existingConflictsCount: number;
  volunteers: ImportedVolunteer[];
  issues: ImportIssue[];
  rowErrorsByRow: Map<number, ImportIssue[]>;
}

export function validateVolunteerRows(
  rawRows: RawGenericSheetRow<VolunteerImportHeader>[],
  existing: VolunteerImportContext = {},
): VolunteerImportAnalysis {
  const issues: ImportIssue[] = [];
  const volunteers: ImportedVolunteer[] = [];
  const rowErrorsByRow = new Map<number, ImportIssue[]>();

  const pushIssue = (issue: ImportIssue) => {
    issues.push(issue);
    const list = rowErrorsByRow.get(issue.rowNumber) ?? [];
    list.push(issue);
    rowErrorsByRow.set(issue.rowNumber, list);
  };

  const seenEmails = new Set<string>();
  const seenSrns = new Set<string>();
  let invalidCount = 0;
  let existingConflictsCount = 0;

  for (const raw of rawRows) {
    let rowInvalid = false;
    const rowNumber = raw.rowNumber;

    for (const col of raw.formulaColumns) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: col,
        message: 'Formula expressions are not allowed in import workbooks.',
        severity: 'error',
      });
    }

    const fullName = normalizeText(raw.values['Full Name'] ?? '');
    const srnRaw = raw.values.SRN ?? '';
    const srn = normalizeSrn(srnRaw);
    const emailRaw = raw.values.Email ?? '';
    const email = normalizeEmail(emailRaw);
    const phone = normalizePhone(raw.values.Phone ?? '');
    const department = normalizeText(raw.values.Department ?? '').toUpperCase();
    const sem = parseSemester(raw.values.Semester ?? '');
    const section = normalizeText(raw.values.Section ?? '').toUpperCase();

    if (fullName.length < 2 || fullName.length > 120) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Full Name', message: 'Full Name must be 2–120 characters.', severity: 'error' });
    }
    if (!srn || srn.length < 2 || srn.length > 40 || !/^[A-Z0-9_-]+$/.test(srn)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'SRN', message: 'Provide a valid alphanumeric SRN (2–40 chars).', severity: 'error' });
    } else if (seenSrns.has(srn)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'SRN', message: `Duplicate SRN "${srn}" in spreadsheet.`, severity: 'error' });
    } else if (existing.existingSrns?.has(srn)) {
      rowInvalid = true;
      existingConflictsCount += 1;
      pushIssue({ rowNumber, column: 'SRN', message: `SRN "${srn}" is already registered as a volunteer.`, severity: 'error' });
    }

    if (!isValidEmail(email)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Email', message: 'Invalid email address.', severity: 'error' });
    } else if (seenEmails.has(email)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Email', message: `Duplicate email "${email}" in spreadsheet.`, severity: 'error' });
    } else if (existing.existingEmails?.has(email)) {
      rowInvalid = true;
      existingConflictsCount += 1;
      pushIssue({ rowNumber, column: 'Email', message: `Email "${email}" is already registered.`, severity: 'error' });
    }

    if (!isValidPhone(phone)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Phone', message: 'Invalid phone number (7–15 digits required).', severity: 'error' });
    }
    if (department.length < 2 || department.length > 40) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Department', message: 'Department is required (e.g. CSE).', severity: 'error' });
    }
    if (sem === null) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Semester', message: 'Semester must be a whole number from 1 to 10.', severity: 'error' });
    }
    if (section.length < 1 || section.length > 20) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Section', message: 'Section is required (e.g. A).', severity: 'error' });
    }

    if (srn) seenSrns.add(srn);
    if (email) seenEmails.add(email);

    if (rowInvalid) {
      invalidCount += 1;
    } else {
      volunteers.push({
        fullName,
        srn,
        email,
        phone,
        department,
        semester: sem!,
        section,
        className: generateClassName(sem!, department, section),
        sourceRow: rowNumber,
      });
    }
  }

  return {
    totalRows: rawRows.length,
    validCount: volunteers.length,
    invalidCount,
    existingConflictsCount,
    volunteers,
    issues,
    rowErrorsByRow,
  };
}

export interface ImportedJudge {
  fullName: string;
  email: string;
  phone: string;
  designation: string;
  organization: string;
  department: string;
  expertise: string;
  subjectExpertise?: string[];
  eligibleSemesters?: number[];
  sourceRow: number;
}

export interface JudgeImportContext {
  existingEmails?: Set<string>;
}

export interface JudgeImportAnalysis {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  existingConflictsCount: number;
  judges: ImportedJudge[];
  issues: ImportIssue[];
  rowErrorsByRow: Map<number, ImportIssue[]>;
}

export function validateJudgeRows(
  rawRows: RawGenericSheetRow<JudgeImportHeader>[],
  existing: JudgeImportContext = {},
): JudgeImportAnalysis {
  const issues: ImportIssue[] = [];
  const judges: ImportedJudge[] = [];
  const rowErrorsByRow = new Map<number, ImportIssue[]>();

  const pushIssue = (issue: ImportIssue) => {
    issues.push(issue);
    const list = rowErrorsByRow.get(issue.rowNumber) ?? [];
    list.push(issue);
    rowErrorsByRow.set(issue.rowNumber, list);
  };

  const seenEmails = new Set<string>();
  let invalidCount = 0;
  let existingConflictsCount = 0;

  for (const raw of rawRows) {
    let rowInvalid = false;
    const rowNumber = raw.rowNumber;

    for (const col of raw.formulaColumns) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: col,
        message: 'Formula expressions are not allowed in import workbooks.',
        severity: 'error',
      });
    }

    const fullName = normalizeText(raw.values['Full Name'] ?? '');
    const email = normalizeEmail(raw.values.Email ?? '');
    const phone = normalizePhone(raw.values.Phone ?? '');
    const designation = normalizeText(raw.values.Designation ?? '');
    const organization = normalizeText(raw.values.Organization ?? '');
    const department = canonicalizeImportedJudgeDepartment(
      normalizeText(raw.values.Department ?? ''),
    );
    const expertise = normalizeText(raw.values.Expertise ?? '');

    if (fullName.length < 2 || fullName.length > 120) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Full Name', message: 'Full Name must be 2–120 characters.', severity: 'error' });
    }
    if (!isValidEmail(email)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Email', message: 'Invalid email address.', severity: 'error' });
    } else if (seenEmails.has(email)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Email', message: `Duplicate email "${email}" in spreadsheet.`, severity: 'error' });
    } else if (existing.existingEmails?.has(email)) {
      rowInvalid = true;
      existingConflictsCount += 1;
      pushIssue({ rowNumber, column: 'Email', message: `Email "${email}" is already registered as a judge.`, severity: 'error' });
    }

    if (phone && !isValidPhone(phone)) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Phone', message: 'Invalid phone number (7–15 digits required).', severity: 'error' });
    }
    if (designation.length < 2 || designation.length > 120) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Designation', message: 'Designation is required (2–120 chars).', severity: 'error' });
    }
    if (organization.length < 2 || organization.length > 120) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Organization', message: 'Organization is required (2–120 chars).', severity: 'error' });
    }
    if (expertise.length > 120) {
      rowInvalid = true;
      pushIssue({ rowNumber, column: 'Expertise', message: 'Expertise must be 120 characters or fewer.', severity: 'error' });
    }

    if (email) seenEmails.add(email);

    if (rowInvalid) {
      invalidCount += 1;
    } else {
      const subjTokens = expertise
        .split(/[,;/|]+/)
        .map((x) => x.trim().toUpperCase())
        .filter((x) => /^[A-Z0-9&-]{2,12}$/.test(x));
      judges.push({
        fullName,
        email,
        phone,
        designation,
        organization,
        department,
        expertise: expertise || 'Project Evaluation',
        ...(subjTokens.length > 0 ? { subjectExpertise: Array.from(new Set(subjTokens)) } : {}),
        sourceRow: rowNumber,
      });
    }
  }

  return {
    totalRows: rawRows.length,
    validCount: judges.length,
    invalidCount,
    existingConflictsCount,
    judges,
    issues,
    rowErrorsByRow,
  };
}

export function normalizeRoomNumber(raw: string): string {
  return normalizeText(raw).toUpperCase();
}

export function parseRoomCapacity(raw: string): number | null {
  const clean = normalizeText(raw);
  if (!/^\d+$/.test(clean)) return null;
  const num = Number(clean);
  if (!Number.isSafeInteger(num) || num < 1 || num > 60) return null;
  return num;
}

export interface ImportedRoom {
  roomNo: string;
  building: string;
  floor: string;
  capacity: number;
  sourceRow: number;
}

export interface RoomImportContext {
  existingRoomNumbers?: Set<string>;
}

export interface RoomImportAnalysis {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  existingConflictsCount: number;
  totalCapacity: number;
  rooms: ImportedRoom[];
  issues: ImportIssue[];
  rowErrorsByRow: Map<number, ImportIssue[]>;
}

export function validateRoomRows(
  rawRows: RawGenericSheetRow<RoomImportHeader>[],
  existing: RoomImportContext = {},
): RoomImportAnalysis {
  const issues: ImportIssue[] = [];
  const rooms: ImportedRoom[] = [];
  const rowErrorsByRow = new Map<number, ImportIssue[]>();

  const pushIssue = (issue: ImportIssue) => {
    issues.push(issue);
    const list = rowErrorsByRow.get(issue.rowNumber) ?? [];
    list.push(issue);
    rowErrorsByRow.set(issue.rowNumber, list);
  };

  const seenRooms = new Set<string>();
  let invalidCount = 0;
  let duplicateCount = 0;
  let existingConflictsCount = 0;
  let totalCapacity = 0;

  for (const raw of rawRows) {
    let rowInvalid = false;
    const rowNumber = raw.rowNumber;

    for (const col of raw.formulaColumns) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: col,
        message: 'Formula expressions are not allowed in import workbooks.',
        severity: 'error',
      });
    }

    const roomNo = normalizeRoomNumber(raw.values['Room Number'] ?? '');
    const building = normalizeText(raw.values.Building ?? '');
    const floor = normalizeText(raw.values.Floor ?? '');
    const cap = parseRoomCapacity(raw.values['Team Capacity'] ?? '');

    if (!roomNo) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Room Number',
        message: 'Room Number is required.',
        severity: 'error',
      });
    } else if (roomNo.length > 24 || !/^[A-Z0-9][A-Z0-9\-_/. ]*$/.test(roomNo)) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Room Number',
        message: 'Enter a valid Room Number (1–24 alphanumeric/hyphen characters).',
        severity: 'error',
      });
    } else if (seenRooms.has(roomNo)) {
      rowInvalid = true;
      duplicateCount += 1;
      pushIssue({
        rowNumber,
        column: 'Room Number',
        message: `Duplicate room number ${roomNo} found within the uploaded file.`,
        severity: 'error',
      });
    } else if (existing.existingRoomNumbers?.has(roomNo)) {
      rowInvalid = true;
      duplicateCount += 1;
      existingConflictsCount += 1;
      pushIssue({
        rowNumber,
        column: 'Room Number',
        message: `Room ${roomNo} already exists.`,
        severity: 'error',
      });
    }

    if (!building) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Building',
        message: 'Building is required.',
        severity: 'error',
      });
    } else if (building.length > 80) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Building',
        message: 'Building must be 80 characters or fewer.',
        severity: 'error',
      });
    }

    if (!floor) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Floor',
        message: 'Floor is required.',
        severity: 'error',
      });
    } else if (floor.length > 40) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Floor',
        message: 'Floor must be 40 characters or fewer.',
        severity: 'error',
      });
    }

    if (cap === null) {
      rowInvalid = true;
      pushIssue({
        rowNumber,
        column: 'Team Capacity',
        message: 'Capacity must be a whole number between 1 and 60.',
        severity: 'error',
      });
    }

    if (roomNo) seenRooms.add(roomNo);

    if (rowInvalid) {
      invalidCount += 1;
    } else {
      totalCapacity += cap!;
      rooms.push({
        roomNo,
        building,
        floor,
        capacity: cap!,
        sourceRow: rowNumber,
      });
    }
  }

  return {
    totalRows: rawRows.length,
    validCount: rooms.length,
    invalidCount,
    duplicateCount,
    existingConflictsCount,
    totalCapacity,
    rooms,
    issues,
    rowErrorsByRow,
  };
}
