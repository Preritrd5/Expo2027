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

/**
 * Builds the official single-worksheet OOXML .xlsx template:
 * - Worksheet: "Teams"
 * - 12 formatted header columns (#201F1D bg, #E9C77C 12pt bold text)
 * - Alternating ivory blank data rows (#FFFDF8 / #FAF6ED) with text formats for Team ID, SRN & Phone
 * - Frozen top header row, auto-filter, and Excel Role & Semester validations
 */
export async function generateTeamImportTemplateBuffer(rowCapacity = 200): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const lastRow = 1 + rowCapacity;
  const lastCol = colIndexToLetters(TEAM_IMPORT_HEADERS.length - 1);

  const colsXml = TEAM_IMPORT_COLUMN_SPECS.map(
    (spec, idx) =>
      `<col min="${idx + 1}" max="${idx + 1}" width="${spec.width}" customWidth="1"${
        spec.textFormat ? ' style="4"' : ''
      }/>`,
  ).join('');

  const headerCellsXml = TEAM_IMPORT_HEADERS.map((h, idx) => {
    const ref = `${colIndexToLetters(idx)}1`;
    return `<c r="${ref}" t="inlineStr" s="1"><is><t>${escapeXml(h)}</t></is></c>`;
  }).join('');

  const dataRowsXml: string[] = [];
  for (let r = 2; r <= lastRow; r += 1) {
    const isAlt = r % 2 === 1;
    const rowCells = TEAM_IMPORT_COLUMN_SPECS.map((spec, idx) => {
      const ref = `${colIndexToLetters(idx)}${r}`;
      const styleIdx = spec.textFormat ? (isAlt ? 5 : 4) : isAlt ? 3 : 2;
      return `<c r="${ref}" s="${styleIdx}"/>`;
    }).join('');
    dataRowsXml.push(`<row r="${r}" ht="24" customHeight="1">${rowCells}</row>`);
  }

  const dataValidations = [
    `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" promptTitle="Team Role" prompt="Choose Leader or Member (1 Leader per Team ID)" errorTitle="Invalid Role" error="Role must be Leader or Member." sqref="L2:L${lastRow}"><formula1>&quot;Leader,Member&quot;</formula1></dataValidation>`,
    `<dataValidation type="whole" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" promptTitle="Semester" prompt="Enter semester number from 1 to 10 (e.g. 6)" errorTitle="Invalid Semester" error="Semester must be a whole number from 1 to 10." sqref="E2:E${lastRow}"><formula1>1</formula1><formula2>10</formula2></dataValidation>`,
    `<dataValidation type="any" allowBlank="1" showInputMessage="1" promptTitle="Team ID" prompt="Use the same Team ID (e.g. T001) across all members of a team." sqref="A2:A${lastRow}"/>`,
    `<dataValidation type="any" allowBlank="1" showInputMessage="1" promptTitle="SRN / Student ID" prompt="Unique participant SRN or student identifier." sqref="H2:H${lastRow}"/>`,
    `<dataValidation type="any" allowBlank="1" showInputMessage="1" promptTitle="Phone Number" prompt="Valid mobile number (7-15 digits, optional + country prefix)." sqref="K2:K${lastRow}"/>`,
  ];

  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:${lastCol}${lastRow}"/>` +
    `<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="24"/>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData><row r="1" ht="30" customHeight="1">${headerCellsXml}</row>${dataRowsXml.join('')}</sheetData>` +
    `<autoFilter ref="A1:${lastCol}1"/>` +
    `<dataValidations count="${dataValidations.length}">${dataValidations.join('')}</dataValidations>` +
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
    `<sheets><sheet name="${TEAM_IMPORT_WORKSHEET_NAME}" sheetId="1" r:id="rId1"/></sheets>` +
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

export async function downloadTeamImportTemplate(): Promise<void> {
  await yieldPaint();
  const bytes = await generateTeamImportTemplateBuffer();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = TEAM_IMPORT_FILE_NAME;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export type ExcelParseStage = 'reading' | 'parsing' | 'validating';

export interface ParsedWorkbookResult {
  fatalError: string | null;
  rawRows: RawSheetImportRow[];
  analysis: TeamImportAnalysis | null;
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

export async function parseTeamsExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  onStage?: (stage: ExcelParseStage) => void,
  existing?: ExistingImportContext,
): Promise<ParsedWorkbookResult> {
  const byteLen = buffer.byteLength;
  if (byteLen === 0) {
    return { fatalError: 'The uploaded Excel file is empty.', rawRows: [], analysis: null };
  }
  if (byteLen > MAX_IMPORT_FILE_BYTES) {
    return {
      fatalError: 'The uploaded Excel file exceeds the 5 MB size limit.',
      rawRows: [],
      analysis: null,
    };
  }

  onStage?.('parsing');
  await yieldPaint();
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (view.length < 4 || view[0] !== 0x50 || view[1] !== 0x4b) {
    return {
      fatalError: 'Could not read workbook. Ensure you uploaded a valid, uncorrupted .xlsx file.',
      rawRows: [],
      analysis: null,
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
      analysis: null,
    };
  }

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    return {
      fatalError: 'The uploaded workbook contains no worksheets.',
      rawRows: [],
      analysis: null,
    };
  }

  if (wb.SheetNames.length > 1) {
    return {
      fatalError: `Unsupported workbook structure: expected 1 worksheet named "${TEAM_IMPORT_WORKSHEET_NAME}", found ${wb.SheetNames.length}.`,
      rawRows: [],
      analysis: null,
    };
  }

  const sheetName = wb.SheetNames[0];
  if (sheetName.trim() !== TEAM_IMPORT_WORKSHEET_NAME) {
    return {
      fatalError: `Invalid worksheet name "${sheetName}". Download and use the latest ${TEAM_IMPORT_FILE_NAME} template ("${TEAM_IMPORT_WORKSHEET_NAME}").`,
      rawRows: [],
      analysis: null,
    };
  }

  const sheet = wb.Sheets[sheetName];
  if (!sheet || !sheet['!ref']) {
    return {
      fatalError: 'The "Teams" worksheet is empty.',
      rawRows: [],
      analysis: null,
    };
  }

  if (Array.isArray(sheet['!merges']) && sheet['!merges'].length > 0) {
    return {
      fatalError: 'Merged cells are not supported in bulk team registration workbooks.',
      rawRows: [],
      analysis: null,
    };
  }

  onStage?.('validating');
  await yieldPaint();

  const range = XLSX.utils.decode_range(sheet['!ref']);
  const headerToCol = new Map<TeamImportHeader, number>();
  const duplicateHeaders: string[] = [];
  const rawHeaderNames: string[] = [];

  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    const headerVal = readCellText(sheet[addr] as { t?: string; v?: unknown; w?: string } | undefined);
    if (!headerVal) continue;
    rawHeaderNames.push(headerVal);
    const matched = TEAM_IMPORT_HEADERS.find(
      (h) => h.toLowerCase() === headerVal.trim().toLowerCase(),
    );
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
      analysis: null,
    };
  }

  const missingHeaders = TEAM_IMPORT_HEADERS.filter((h) => !headerToCol.has(h));
  if (missingHeaders.length > 0) {
    const looksLegacy = rawHeaderNames.some((h) =>
      ['teamname', 'studentcode', 'isleader'].includes(h.toLowerCase()),
    );
    return {
      fatalError: looksLegacy
        ? `Outdated spreadsheet template detected. Missing required headers: ${missingHeaders.join(', ')}. Please download ${TEAM_IMPORT_FILE_NAME}.`
        : `Missing required column header(s): ${missingHeaders.join(', ')}.`,
      rawRows: [],
      analysis: null,
    };
  }

  const rawRows: RawSheetImportRow[] = [];
  for (let r = 1; r <= range.e.r; r += 1) {
    const values = {} as Record<TeamImportHeader, string>;
    const formulaColumns: TeamImportHeader[] = [];
    let hasAnyValue = false;

    for (const header of TEAM_IMPORT_HEADERS) {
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
        fatalError: `Maximum row limit (${MAX_IMPORT_ROWS} participants per import) exceeded.`,
        rawRows: [],
        analysis: null,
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
      fatalError: 'No participant rows found in the "Teams" worksheet.',
      rawRows: [],
      analysis: null,
    };
  }

  const analysis = groupAndValidateRawRows(rawRows, existing);
  return { fatalError: null, rawRows, analysis };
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

export function formatIssuesForDisplay(issues: ImportIssue[]): ImportIssue[] {
  return [...issues].sort((a, b) => a.rowNumber - b.rowNumber);
}
