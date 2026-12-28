import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  TEAM_IMPORT_COLUMN_SPECS,
  TEAM_IMPORT_FILE_NAME,
  TEAM_IMPORT_HEADERS,
  TEAM_IMPORT_WORKSHEET_NAME,
  groupAndValidateRawRows,
  type ExistingImportContext,
  type ImportIssue,
  type RawSheetImportRow,
  type TeamImportAnalysis,
  type TeamImportHeader,
} from '../shared/teamImportSchema.ts';
import {
  JUDGE_COLUMN_SPECS,
  JUDGE_IMPORT_FILE_NAME,
  JUDGE_IMPORT_HEADERS,
  JUDGE_IMPORT_WORKSHEET_NAME,
  ROOM_COLUMN_SPECS,
  ROOM_IMPORT_FILE_NAME,
  ROOM_IMPORT_HEADERS,
  ROOM_IMPORT_WORKSHEET_NAME,
  VOLUNTEER_COLUMN_SPECS,
  VOLUNTEER_IMPORT_FILE_NAME,
  VOLUNTEER_IMPORT_HEADERS,
  VOLUNTEER_IMPORT_WORKSHEET_NAME,
  validateJudgeRows,
  validateRoomRows,
  validateVolunteerRows,
  type JudgeImportAnalysis,
  type JudgeImportContext,
  type JudgeImportHeader,
  type RawGenericSheetRow,
  type RoomImportAnalysis,
  type RoomImportContext,
  type RoomImportHeader,
  type SchemaColumnSpec,
  type VolunteerImportAnalysis,
  type VolunteerImportContext,
  type VolunteerImportHeader,
} from '../shared/excelSchemas.ts';

export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function yieldPaint(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return Promise.resolve();
}

export async function exportToExcel(
  rows: Record<string, unknown>[],
  sheetName: string,
  fileName: string,
): Promise<void> {
  await yieldPaint();
  const XLSX = await import('xlsx');
  const safeRows = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(row)) {
      out[key] = sanitizeSpreadsheetCell(val);
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(safeRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export interface EvaluationResultsWorkbookInput {
  rows: Array<{
    officialRank: number | null;
    teamCode: string;
    teamName: string;
    projectTitle: string;
    department: string;
    section: string;
    roomNo: string;
    expectedJudges?: number;
    completedJudges?: number;
    evalCount: number;
    judge1Score?: { judgeName: string; totalScore: number | null; maxTotal: number } | null;
    judge2Score?: { judgeName: string; totalScore: number | null; maxTotal: number } | null;
    finalScore?: number | null;
    isFinalPublished?: boolean;
    details?: Array<{ judgeName: string; totalScore: number; maxTotal: number }>;
    avgScore: number;
    maxTotal: number;
    avgPercentage?: number;
    status?: string;
  }>;
  submissions: Array<{
    teamCode: string;
    teamName: string;
    projectTitle: string;
    roomNo: string;
    judgeName: string;
    judgeEmail?: string;
    status?: string;
    scores: Record<string, number>;
    totalScore: number;
    maxTotal: number;
    percentage: number;
    submittedAt: string;
    comments: string;
    suggestions?: string;
  }>;
  judgeProgress: Array<{
    judgeName: string;
    organization: string;
    assignedRooms: string[];
    assignedTeams: number;
    completedEvaluations: number;
    draftEvaluations: number;
    pendingEvaluations: number;
    progressPct: number;
  }>;
  criteria: Array<{
    id?: string;
    sortOrder: number;
    name: string;
    description?: string;
    maxMarks: number;
    isActive?: boolean;
    configVersion?: number;
  }>;
  roundName?: string;
}

function finalizeSheetLayout(
  XLSX: typeof import('xlsx'),
  rows: Array<Record<string, unknown>>,
  headers: string[],
) {
  const safeRows = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const h of headers) {
      out[h] = sanitizeSpreadsheetCell(row[h] ?? '');
    }
    return out;
  });
  const ws = XLSX.utils.json_to_sheet(safeRows, { header: headers });
  const lastCol = colIndexToLetters(Math.max(0, headers.length - 1));
  const lastRow = Math.max(1, safeRows.length + 1);
  ws['!autofilter'] = { ref: `A1:${lastCol}${lastRow}` };
  (ws as Record<string, unknown>)['!views'] = [{ state: 'frozen', ySplit: 1 }];
  ws['!cols'] = headers.map((h) => {
    let maxLen = h.length;
    for (const r of safeRows) {
      const len = String(r[h] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 3)) };
  });
  return ws;
}

export async function buildEvaluationResultsWorkbook(
  input: EvaluationResultsWorkbookInput,
): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Sheet 1: Team Rankings (official completed dual-judge evaluations only)
  const rankingHeaders = [
    'Official Rank',
    'Team Code',
    'Team Name',
    'Project Title',
    'Department',
    'Section',
    'Assigned Room',
    'Judge 1',
    'Judge 1 Marks',
    'Judge 2',
    'Judge 2 Marks',
    'Assigned Judges',
    'Completed Judges',
    'Pending Judges',
    'Final Average',
    'Max Total',
    'Percentage (%)',
    'Evaluation Status',
  ];
  const rankingRows = input.rows.map((r) => {
    const expected = r.expectedJudges ?? r.evalCount;
    const completed = r.completedJudges ?? r.evalCount;
    const published =
      r.isFinalPublished !== undefined
        ? r.isFinalPublished
        : r.status
          ? r.status === 'COMPLETED'
          : r.evalCount > 0;
    const finalAvg = r.finalScore ?? r.avgScore;
    const formatSlotMarks = (slot?: { judgeName: string; totalScore: number | null; maxTotal: number } | null) =>
      slot && slot.totalScore !== null ? `${slot.totalScore}/${slot.maxTotal}` : slot ? 'Pending' : '—';
    return {
      'Official Rank': published && r.officialRank !== null ? r.officialRank : 'Pending',
      'Team Code': r.teamCode,
      'Team Name': r.teamName,
      'Project Title': r.projectTitle,
      Department: r.department,
      Section: r.section,
      'Assigned Room': r.roomNo,
      'Judge 1': r.judge1Score?.judgeName ?? r.details?.[0]?.judgeName ?? '—',
      'Judge 1 Marks': r.judge1Score
        ? formatSlotMarks(r.judge1Score)
        : r.details?.[0]
          ? `${r.details[0].totalScore}/${r.details[0].maxTotal}`
          : '—',
      'Judge 2': r.judge2Score?.judgeName ?? r.details?.[1]?.judgeName ?? '—',
      'Judge 2 Marks': r.judge2Score
        ? formatSlotMarks(r.judge2Score)
        : r.details?.[1]
          ? `${r.details[1].totalScore}/${r.details[1].maxTotal}`
          : '—',
      'Assigned Judges': expected,
      'Completed Judges': completed,
      'Pending Judges': Math.max(0, expected - completed),
      'Final Average': published ? finalAvg : 'Pending',
      'Max Total': r.maxTotal,
      'Percentage (%)': published
        ? r.avgPercentage ?? Math.round((finalAvg / Math.max(1, r.maxTotal)) * 10000) / 100
        : 'Pending',
      'Evaluation Status':
        r.status === 'COMPLETED'
          ? 'Fully Evaluated'
          : r.status === 'PARTIALLY_EVALUATED'
            ? 'Partially Evaluated'
            : r.status === 'UNASSIGNED'
              ? 'Unassigned'
              : 'Pending',
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    finalizeSheetLayout(XLSX, rankingRows, rankingHeaders),
    'Team Rankings',
  );

  // Sheet 2: Judge-Wise Marks (official submitted evaluations only)
  const sortedCriteria = [...input.criteria].sort((a, b) => a.sortOrder - b.sortOrder);
  const critHeaders = sortedCriteria.map((c) => `${c.name} (${c.maxMarks})`);
  const judgeHeaders = [
    'Team Code',
    'Team Name',
    'Project Title',
    'Room No',
    'Judge Name',
    'Judge Email',
    ...critHeaders,
    'Total Score',
    'Max Total',
    'Percentage (%)',
    'Submitted At',
    'Comments',
    'Suggestions',
  ];
  const judgeRows = input.submissions
    .filter((s) => (s.status ?? 'submitted') === 'submitted')
    .map((s) => {
      const row: Record<string, unknown> = {
        'Team Code': s.teamCode,
        'Team Name': s.teamName,
        'Project Title': s.projectTitle,
        'Room No': s.roomNo,
        'Judge Name': s.judgeName,
        'Judge Email': s.judgeEmail ?? '',
        'Total Score': s.totalScore,
        'Max Total': s.maxTotal,
        'Percentage (%)': s.percentage,
        'Submitted At': s.submittedAt,
        Comments: s.comments || '',
        Suggestions: s.suggestions || '',
      };
      sortedCriteria.forEach((c, idx) => {
        const colName = critHeaders[idx];
        row[colName] = c.id && s.scores[c.id] !== undefined ? s.scores[c.id] : '';
      });
      return row;
    });
  XLSX.utils.book_append_sheet(
    wb,
    finalizeSheetLayout(XLSX, judgeRows, judgeHeaders),
    'Judge-Wise Marks',
  );

  // Sheet 3: Evaluation Progress
  const progressHeaders = [
    'Judge Name',
    'Organization',
    'Assigned Rooms',
    'Assigned Teams',
    'Submitted',
    'Saved Drafts',
    'Pending',
    'Completion (%)',
  ];
  const progressRows = input.judgeProgress.map((p) => ({
    'Judge Name': p.judgeName,
    Organization: p.organization,
    'Assigned Rooms': p.assignedRooms.join(', ') || 'None',
    'Assigned Teams': p.assignedTeams,
    Submitted: p.completedEvaluations,
    'Saved Drafts': p.draftEvaluations,
    Pending: p.pendingEvaluations,
    'Completion (%)': p.progressPct,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    finalizeSheetLayout(XLSX, progressRows, progressHeaders),
    'Evaluation Progress',
  );

  // Sheet 4: Detailed Criteria
  const criteriaHeaders = [
    'Order',
    'Criterion Name',
    'Description',
    'Max Marks',
    'Status',
    'Rubric Version',
    'Evaluation Round',
  ];
  const criteriaRows = sortedCriteria.map((c) => ({
    Order: c.sortOrder,
    'Criterion Name': c.name,
    Description: c.description || '',
    'Max Marks': c.maxMarks,
    Status: c.isActive === false ? 'Disabled' : 'Active',
    'Rubric Version': c.configVersion ?? 1,
    'Evaluation Round': input.roundName || 'Main Project Evaluation',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    finalizeSheetLayout(XLSX, criteriaRows, criteriaHeaders),
    'Detailed Criteria',
  );

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export async function exportEvaluationResultsExcel(
  input: EvaluationResultsWorkbookInput,
  fileName = 'Project_Expo_2027_Evaluation_Results.xlsx',
): Promise<void> {
  const bytes = await buildEvaluationResultsWorkbook(input);
  triggerXlsxDownload(
    bytes,
    fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetters(zeroIndex: number): string {
  let n = zeroIndex + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

interface TemplateBuildOptions {
  worksheetName: string;
  headers: readonly string[];
  columnSpecs: readonly SchemaColumnSpec[];
  rowCapacity?: number;
  extraValidations?: (lastRow: number) => string[];
}

/**
 * Shared OOXML TemplateGenerator producing a standardized single-worksheet .xlsx:
 * - Charcoal #201F1D header row with #E9C77C bold headings
 * - Alternating Champagne Ivory blank data rows with text formatting for SRN, Phone & IDs
 * - Frozen Row 1, AutoFilter, and column validations
 */
async function buildFormattedTemplateBuffer(opts: TemplateBuildOptions): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const rowCapacity = opts.rowCapacity ?? 200;
  const lastRow = 1 + rowCapacity;
  const lastCol = colIndexToLetters(opts.headers.length - 1);

  const colsXml = opts.columnSpecs
    .map(
      (spec, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${spec.width}" customWidth="1"${
          spec.textFormat ? ' style="4"' : ''
        }/>`,
    )
    .join('');

  const headerCellsXml = opts.headers
    .map((h, idx) => {
      const ref = `${colIndexToLetters(idx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t>${escapeXml(h)}</t></is></c>`;
    })
    .join('');

  const dataRowsXml: string[] = [];
  for (let r = 2; r <= lastRow; r += 1) {
    const isAlt = r % 2 === 1;
    const rowCells = opts.columnSpecs
      .map((spec, idx) => {
        const ref = `${colIndexToLetters(idx)}${r}`;
        const styleIdx = spec.textFormat ? (isAlt ? 5 : 4) : isAlt ? 3 : 2;
        return `<c r="${ref}" s="${styleIdx}"/>`;
      })
      .join('');
    dataRowsXml.push(`<row r="${r}" ht="24" customHeight="1">${rowCells}</row>`);
  }

  const promptValidations = opts.columnSpecs
    .map((spec, idx) => {
      if (!spec.promptTitle || !spec.promptBody || spec.header === 'Role' || spec.header === 'Semester') {
        return null;
      }
      const colLetter = colIndexToLetters(idx);
      return `<dataValidation type="any" allowBlank="1" showInputMessage="1" promptTitle="${escapeXml(
        spec.promptTitle,
      )}" prompt="${escapeXml(spec.promptBody)}" sqref="${colLetter}2:${colLetter}${lastRow}"/>`;
    })
    .filter(Boolean) as string[];

  const extra = opts.extraValidations ? opts.extraValidations(lastRow) : [];
  const dataValidations = [...extra, ...promptValidations];

  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:${lastCol}${lastRow}"/>` +
    `<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="24"/>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData><row r="1" ht="30" customHeight="1">${headerCellsXml}</row>${dataRowsXml.join('')}</sheetData>` +
    `<autoFilter ref="A1:${lastCol}1"/>` +
    (dataValidations.length > 0
      ? `<dataValidations count="${dataValidations.length}">${dataValidations.join('')}</dataValidations>`
      : '') +
    `</worksheet>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="3">` +
    `<font><sz val="11"/><color rgb="FF201C17"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="12"/><color rgb="FFE9C77C"/><name val="Calibri"/></font>` +
    `<font><sz val="11"/><color rgb="FF201C17"/><name val="Calibri"/></font>` +
    `</fonts>` +
    `<fills count="5">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF201F1D"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFFFFDF8"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFFAF6ED"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="3">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FF48443E"/></left><right style="thin"><color rgb="FF48443E"/></right><top style="thin"><color rgb="FF48443E"/></top><bottom style="medium"><color rgb="FFD4A64E"/></bottom><diagonal/></border>` +
    `<border><left style="thin"><color rgb="FFE5DAC6"/></left><right style="thin"><color rgb="FFE5DAC6"/></right><top style="thin"><color rgb="FFE5DAC6"/></top><bottom style="thin"><color rgb="FFE5DAC6"/></bottom><diagonal/></border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="6">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="2" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="49" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="49" fontId="2" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets><sheet name="${escapeXml(opts.worksheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
    `</workbook>`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const wbRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.folder('_rels')?.file('.rels', rootRelsXml);
  const xl = zip.folder('xl');
  xl?.file('workbook.xml', workbookXml);
  xl?.file('styles.xml', stylesXml);
  xl?.folder('_rels')?.file('workbook.xml.rels', wbRelsXml);
  xl?.folder('worksheets')?.file('sheet1.xml', sheetXml);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function triggerXlsxDownload(bytes: Uint8Array, fileName: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function generateTeamImportTemplateBuffer(rowCapacity = 200): Promise<Uint8Array> {
  return buildFormattedTemplateBuffer({
    worksheetName: TEAM_IMPORT_WORKSHEET_NAME,
    headers: TEAM_IMPORT_HEADERS,
    columnSpecs: TEAM_IMPORT_COLUMN_SPECS,
    rowCapacity,
    extraValidations: (lastRow) => [
      `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" promptTitle="Team Role" prompt="Choose Leader or Member (1 Leader per Team ID)" errorTitle="Invalid Role" error="Role must be Leader or Member." sqref="L2:L${lastRow}"><formula1>&quot;Leader,Member&quot;</formula1></dataValidation>`,
      `<dataValidation type="whole" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" promptTitle="Semester" prompt="Enter semester number from 1 to 10 (e.g. 6)" errorTitle="Invalid Semester" error="Semester must be a whole number from 1 to 10." sqref="E2:E${lastRow}"><formula1>1</formula1><formula2>10</formula2></dataValidation>`,
    ],
  });
}

export async function downloadTeamImportTemplate(): Promise<void> {
  await yieldPaint();
  const bytes = await generateTeamImportTemplateBuffer();
  triggerXlsxDownload(bytes, TEAM_IMPORT_FILE_NAME);
}

export async function generateVolunteerImportTemplateBuffer(rowCapacity = 200): Promise<Uint8Array> {
  return buildFormattedTemplateBuffer({
    worksheetName: VOLUNTEER_IMPORT_WORKSHEET_NAME,
    headers: VOLUNTEER_IMPORT_HEADERS,
    columnSpecs: VOLUNTEER_COLUMN_SPECS,
    rowCapacity,
    extraValidations: (lastRow) => [
      `<dataValidation type="whole" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" promptTitle="Semester" prompt="Enter semester number from 1 to 10 (e.g. 6)" errorTitle="Invalid Semester" error="Semester must be a whole number from 1 to 10." sqref="F2:F${lastRow}"><formula1>1</formula1><formula2>10</formula2></dataValidation>`,
    ],
  });
}

export async function downloadVolunteerImportTemplate(): Promise<void> {
  await yieldPaint();
  const bytes = await generateVolunteerImportTemplateBuffer();
  triggerXlsxDownload(bytes, VOLUNTEER_IMPORT_FILE_NAME);
}

export async function generateJudgeImportTemplateBuffer(rowCapacity = 200): Promise<Uint8Array> {
  return buildFormattedTemplateBuffer({
    worksheetName: JUDGE_IMPORT_WORKSHEET_NAME,
    headers: JUDGE_IMPORT_HEADERS,
    columnSpecs: JUDGE_COLUMN_SPECS,
    rowCapacity,
  });
}

export async function downloadJudgeImportTemplate(): Promise<void> {
  await yieldPaint();
  const bytes = await generateJudgeImportTemplateBuffer();
  triggerXlsxDownload(bytes, JUDGE_IMPORT_FILE_NAME);
}

export async function generateRoomImportTemplateBuffer(rowCapacity = 200): Promise<Uint8Array> {
  return buildFormattedTemplateBuffer({
    worksheetName: ROOM_IMPORT_WORKSHEET_NAME,
    headers: ROOM_IMPORT_HEADERS,
    columnSpecs: ROOM_COLUMN_SPECS,
    rowCapacity,
    extraValidations: (lastRow) => [
      `<dataValidation type="whole" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" promptTitle="Team Capacity" prompt="Enter maximum teams allowed (1 to 60)" errorTitle="Invalid Capacity" error="Team Capacity must be a whole number between 1 and 60." sqref="D2:D${lastRow}"><formula1>1</formula1><formula2>60</formula2></dataValidation>`,
    ],
  });
}

export async function downloadRoomImportTemplate(): Promise<void> {
  await yieldPaint();
  const bytes = await generateRoomImportTemplateBuffer();
  triggerXlsxDownload(bytes, ROOM_IMPORT_FILE_NAME);
}

export interface ParsedRoomWorkbookResult {
  fatalError: string | null;
  rawRows: RawGenericSheetRow<RoomImportHeader>[];
  analysis: RoomImportAnalysis | null;
}

export type ExcelParseStage = 'reading' | 'parsing' | 'validating';

export interface ParsedWorkbookResult {
  fatalError: string | null;
  rawRows: RawSheetImportRow[];
  analysis: TeamImportAnalysis | null;
}

export interface ParsedVolunteerWorkbookResult {
  fatalError: string | null;
  rawRows: RawGenericSheetRow<VolunteerImportHeader>[];
  analysis: VolunteerImportAnalysis | null;
}

export interface ParsedJudgeWorkbookResult {
  fatalError: string | null;
  rawRows: RawGenericSheetRow<JudgeImportHeader>[];
  analysis: JudgeImportAnalysis | null;
}

function readCellText(cell: { t?: string; v?: unknown; w?: string } | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (typeof cell.v === 'string') return cell.v.trim();
  if (typeof cell.v === 'number') {
    if (Number.isInteger(cell.v) && Number.isSafeInteger(cell.v)) {
      return String(cell.v);
    }
    return (cell.w ?? String(cell.v)).trim();
  }
  if (typeof cell.v === 'boolean') return cell.v ? 'TRUE' : 'FALSE';
  return String(cell.w ?? cell.v).trim();
}

async function readGenericSheetBuffer<H extends string>(
  buffer: ArrayBuffer | Uint8Array,
  expectedSheetName: string,
  expectedFileName: string,
  headers: readonly H[],
  entityPluralLabel: string,
  onStage?: (stage: ExcelParseStage) => void,
): Promise<{ fatalError: string | null; rawRows: RawGenericSheetRow<H>[]; rawHeaderNames: string[] }> {
  const byteLen = buffer.byteLength;
  if (byteLen === 0) {
    return { fatalError: 'The uploaded Excel file is empty.', rawRows: [], rawHeaderNames: [] };
  }
  if (byteLen > MAX_IMPORT_FILE_BYTES) {
    return {
      fatalError: 'The uploaded Excel file exceeds the 5 MB size limit.',
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  onStage?.('parsing');
  await yieldPaint();
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (view.length < 4 || view[0] !== 0x50 || view[1] !== 0x4b) {
    return {
      fatalError: 'Could not read workbook. Ensure you uploaded a valid, uncorrupted .xlsx file.',
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  const XLSX = await import('xlsx');
  let wb: ReturnType<typeof XLSX.read>;
  try {
    wb = XLSX.read(buffer, { type: 'array', cellFormula: true, cellNF: true });
  } catch {
    return {
      fatalError: 'Could not read workbook. Ensure you uploaded a valid, uncorrupted .xlsx file.',
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    return { fatalError: 'The uploaded workbook contains no worksheets.', rawRows: [], rawHeaderNames: [] };
  }

  if (wb.SheetNames.length > 1) {
    return {
      fatalError: `Unsupported workbook structure: expected 1 worksheet named "${expectedSheetName}", found ${wb.SheetNames.length}.`,
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  const sheetName = wb.SheetNames[0];
  if (sheetName.trim() !== expectedSheetName) {
    return {
      fatalError: `Invalid worksheet name "${sheetName}". Download and use the official ${expectedFileName} template ("${expectedSheetName}").`,
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  const sheet = wb.Sheets[sheetName];
  if (!sheet || !sheet['!ref']) {
    return {
      fatalError: `The "${expectedSheetName}" worksheet is empty.`,
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  if (Array.isArray(sheet['!merges']) && sheet['!merges'].length > 0) {
    return {
      fatalError: 'Merged cells are not supported in bulk registration workbooks.',
      rawRows: [],
      rawHeaderNames: [],
    };
  }

  onStage?.('validating');
  await yieldPaint();

  const range = XLSX.utils.decode_range(sheet['!ref']);
  const headerToCol = new Map<H, number>();
  const duplicateHeaders: string[] = [];
  const rawHeaderNames: string[] = [];

  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    const headerVal = readCellText(sheet[addr] as { t?: string; v?: unknown; w?: string } | undefined);
    if (!headerVal) continue;
    rawHeaderNames.push(headerVal);
    const matched = headers.find((h) => h.toLowerCase() === headerVal.trim().toLowerCase());
    if (matched) {
      if (headerToCol.has(matched)) {
        duplicateHeaders.push(matched);
      } else {
        headerToCol.set(matched, c);
      }
    }
  }

  if (duplicateHeaders.length > 0) {
    return {
      fatalError: `Duplicate column header(s) detected: ${duplicateHeaders.join(', ')}.`,
      rawRows: [],
      rawHeaderNames,
    };
  }

  const missingHeaders = headers.filter((h) => !headerToCol.has(h));
  if (missingHeaders.length > 0) {
    return {
      fatalError: `Missing required column header(s): ${missingHeaders.join(', ')}. Ensure you use ${expectedFileName}.`,
      rawRows: [],
      rawHeaderNames,
    };
  }

  const rawRows: RawGenericSheetRow<H>[] = [];
  for (let r = 1; r <= range.e.r; r += 1) {
    const values = {} as Record<H, string>;
    const formulaColumns: H[] = [];
    let hasAnyValue = false;

    for (const header of headers) {
      const colIdx = headerToCol.get(header)!;
      const addr = XLSX.utils.encode_cell({ r, c: colIdx });
      const cell = sheet[addr] as { t?: string; v?: unknown; w?: string; f?: string } | undefined;
      if (cell?.f) {
        formulaColumns.push(header);
        hasAnyValue = true;
        values[header] = '';
        continue;
      }
      const txt = readCellText(cell);
      if (txt !== '') hasAnyValue = true;
      values[header] = txt;
    }

    if (!hasAnyValue) continue;
    if (rawRows.length >= MAX_IMPORT_ROWS) {
      return {
        fatalError: `Maximum row limit (${MAX_IMPORT_ROWS} ${entityPluralLabel} per import) exceeded.`,
        rawRows: [],
        rawHeaderNames,
      };
    }

    rawRows.push({
      rowNumber: r + 1,
      values,
      formulaColumns,
    });
  }

  if (rawRows.length === 0) {
    return {
      fatalError: `No ${entityPluralLabel} rows found in the "${expectedSheetName}" worksheet.`,
      rawRows: [],
      rawHeaderNames,
    };
  }

  return { fatalError: null, rawRows, rawHeaderNames };
}

export async function parseTeamsExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: ExistingImportContext,
): Promise<ParsedWorkbookResult> {
  const res = await readGenericSheetBuffer<TeamImportHeader>(
    buffer,
    TEAM_IMPORT_WORKSHEET_NAME,
    TEAM_IMPORT_FILE_NAME,
    TEAM_IMPORT_HEADERS,
    'participant',
    onStage,
  );
  if (res.fatalError) {
    const looksLegacy = res.rawHeaderNames.some((h) =>
      ['teamname', 'studentcode', 'isleader'].includes(h.toLowerCase()),
    );
    return {
      fatalError: looksLegacy
        ? `Outdated spreadsheet template detected. Please download ${TEAM_IMPORT_FILE_NAME}.`
        : res.fatalError,
      rawRows: [],
      analysis: null,
    };
  }
  const analysis = groupAndValidateRawRows(res.rawRows as RawSheetImportRow[], existing);
  return { fatalError: null, rawRows: res.rawRows as RawSheetImportRow[], analysis };
}

export async function parseTeamsExcel(
  file: File,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: ExistingImportContext,
): Promise<ParsedWorkbookResult> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return {
      fatalError: 'Only .xlsx Excel workbooks are accepted. Use the standardized template.',
      rawRows: [],
      analysis: null,
    };
  }
  onStage?.('reading');
  await yieldPaint();
  const buffer = await file.arrayBuffer();
  return parseTeamsExcelBuffer(buffer, onStage, existing);
}

export async function parseVolunteersExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: VolunteerImportContext,
): Promise<ParsedVolunteerWorkbookResult> {
  const res = await readGenericSheetBuffer<VolunteerImportHeader>(
    buffer,
    VOLUNTEER_IMPORT_WORKSHEET_NAME,
    VOLUNTEER_IMPORT_FILE_NAME,
    VOLUNTEER_IMPORT_HEADERS,
    'volunteer',
    onStage,
  );
  if (res.fatalError) {
    return { fatalError: res.fatalError, rawRows: [], analysis: null };
  }
  const analysis = validateVolunteerRows(res.rawRows, existing);
  return { fatalError: null, rawRows: res.rawRows, analysis };
}

export async function parseVolunteersExcel(
  file: File,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: VolunteerImportContext,
): Promise<ParsedVolunteerWorkbookResult> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return {
      fatalError: 'Only .xlsx Excel workbooks are accepted. Use the official volunteer template.',
      rawRows: [],
      analysis: null,
    };
  }
  onStage?.('reading');
  await yieldPaint();
  const buffer = await file.arrayBuffer();
  return parseVolunteersExcelBuffer(buffer, onStage, existing);
}

export async function parseJudgesExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: JudgeImportContext,
): Promise<ParsedJudgeWorkbookResult> {
  const res = await readGenericSheetBuffer<JudgeImportHeader>(
    buffer,
    JUDGE_IMPORT_WORKSHEET_NAME,
    JUDGE_IMPORT_FILE_NAME,
    JUDGE_IMPORT_HEADERS,
    'judge',
    onStage,
  );
  if (res.fatalError) {
    return { fatalError: res.fatalError, rawRows: [], analysis: null };
  }
  const analysis = validateJudgeRows(res.rawRows, existing);
  return { fatalError: null, rawRows: res.rawRows, analysis };
}

export async function parseJudgesExcel(
  file: File,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: JudgeImportContext,
): Promise<ParsedJudgeWorkbookResult> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return {
      fatalError: 'Only .xlsx Excel workbooks are accepted. Use the official judge template.',
      rawRows: [],
      analysis: null,
    };
  }
  onStage?.('reading');
  await yieldPaint();
  const buffer = await file.arrayBuffer();
  return parseJudgesExcelBuffer(buffer, onStage, existing);
}

export async function parseRoomsExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: RoomImportContext,
): Promise<ParsedRoomWorkbookResult> {
  const res = await readGenericSheetBuffer<RoomImportHeader>(
    buffer,
    ROOM_IMPORT_WORKSHEET_NAME,
    ROOM_IMPORT_FILE_NAME,
    ROOM_IMPORT_HEADERS,
    'room',
    onStage,
  );
  if (res.fatalError) {
    return { fatalError: res.fatalError, rawRows: [], analysis: null };
  }
  const analysis = validateRoomRows(res.rawRows, existing);
  return { fatalError: null, rawRows: res.rawRows, analysis };
}

export async function parseRoomsExcel(
  file: File,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: RoomImportContext,
): Promise<ParsedRoomWorkbookResult> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return {
      fatalError: 'Only .xlsx Excel workbooks are accepted. Use the official room template.',
      rawRows: [],
      analysis: null,
    };
  }
  onStage?.('reading');
  await yieldPaint();
  const buffer = await file.arrayBuffer();
  return parseRoomsExcelBuffer(buffer, onStage, existing);
}

export interface RoomAllocationWorkbookInput {
  rooms: Array<{
    roomNo: string;
    building: string;
    floor: string;
    capacity: number;
    assignedCount: number;
    assignedJudges?: string[];
    assignedVolunteers?: string[];
    teams: Array<{
      teamCode: string;
      teamName: string;
      projectTitle: string;
      department: string;
      semester?: number;
      section: string;
    }>;
  }>;
  unassigned: Array<{
    teamCode: string;
    teamName: string;
    projectTitle: string;
    department: string;
    semester?: number;
    section: string;
  }>;
}

export async function buildRoomAllocationWorkbook(
  input: RoomAllocationWorkbookInput,
): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Sheet 1: Rooms
  const roomHeaders = [
    'Room Number',
    'Building',
    'Floor',
    'Team Capacity',
    'Assigned Teams',
    'Remaining Slots',
    'Occupancy (%)',
    'Assigned Judges',
    'Assigned Volunteers',
  ];
  const roomRows = input.rooms.map((r) => {
    const remaining = Math.max(0, r.capacity - r.assignedCount);
    const pct = r.capacity > 0 ? Math.min(100, Math.round((r.assignedCount / r.capacity) * 100)) : 0;
    return {
      'Room Number': r.roomNo,
      Building: r.building,
      Floor: r.floor,
      'Team Capacity': r.capacity,
      'Assigned Teams': r.assignedCount,
      'Remaining Slots': remaining,
      'Occupancy (%)': pct,
      'Assigned Judges': (r.assignedJudges ?? []).join(', ') || 'None',
      'Assigned Volunteers': (r.assignedVolunteers ?? []).join(', ') || 'None',
    };
  });
  XLSX.utils.book_append_sheet(wb, finalizeSheetLayout(XLSX, roomRows, roomHeaders), 'Rooms');

  // Sheet 2: Team Allocation
  const allocHeaders = [
    'Team ID',
    'Team Name',
    'Project Title',
    'Department',
    'Semester',
    'Section',
    'Room Number',
    'Building',
    'Floor',
  ];
  const allocRows: Array<Record<string, unknown>> = [];
  for (const r of input.rooms) {
    for (const t of r.teams) {
      allocRows.push({
        'Team ID': t.teamCode,
        'Team Name': t.teamName,
        'Project Title': t.projectTitle,
        Department: t.department,
        Semester: t.semester ?? '',
        Section: t.section,
        'Room Number': r.roomNo,
        Building: r.building,
        Floor: r.floor,
      });
    }
  }
  XLSX.utils.book_append_sheet(
    wb,
    finalizeSheetLayout(XLSX, allocRows, allocHeaders),
    'Team Allocation',
  );

  // Sheet 3: Unassigned Teams
  const unassignedHeaders = [
    'Team ID',
    'Team Name',
    'Project Title',
    'Department',
    'Semester',
    'Section',
  ];
  const unassignedRows = input.unassigned.map((t) => ({
    'Team ID': t.teamCode,
    'Team Name': t.teamName,
    'Project Title': t.projectTitle,
    Department: t.department,
    Semester: t.semester ?? '',
    Section: t.section,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    finalizeSheetLayout(XLSX, unassignedRows, unassignedHeaders),
    'Unassigned Teams',
  );

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export async function exportRoomAllocationExcel(
  input: RoomAllocationWorkbookInput,
  fileName = 'Project_Expo_2027_Room_Allocation.xlsx',
): Promise<void> {
  await yieldPaint();
  const bytes = await buildRoomAllocationWorkbook(input);
  triggerXlsxDownload(bytes, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function formatIssuesForDisplay(issues: ImportIssue[]): ImportIssue[] {
  return [...issues].sort((a, b) => a.rowNumber - b.rowNumber);
}
