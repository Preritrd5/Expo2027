import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  downloadRoomImportTemplate,
  formatIssuesForDisplay,
  parseRoomsExcel,
  type ExcelParseStage,
  type ParsedRoomWorkbookResult,
} from '../../../lib/excelUtils.ts';
import {
  ROOM_IMPORT_FILE_NAME,
  ROOM_IMPORT_HEADERS,
  ROOM_IMPORT_WORKSHEET_NAME,
  normalizeRoomNumber,
  validateRoomRows,
  type RawGenericSheetRow,
  type RoomImportHeader,
} from '../../../shared/excelSchemas.ts';
import { Alert, Badge, Button, Modal } from '../../ui/Primitives.tsx';
import { BatchProgressPanel, FileSpreadsheetLoader } from '../../ui/loaders/index.ts';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface RoomImportModalProps {
  open: boolean;
  onClose: () => void;
  existingRoomNumbers: string[];
  onCommitRooms: (
    rows: RawGenericSheetRow<RoomImportHeader>[],
  ) => Promise<{ ok: boolean; count?: number; error?: string }>;
}

export const RoomImportModal: React.FC<RoomImportModalProps> = ({
  open,
  onClose,
  existingRoomNumbers,
  onCommitRooms,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [roomRows, setRoomRows] = useState<RawGenericSheetRow<RoomImportHeader>[]>([]);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseStage, setParseStage] = useState<ExcelParseStage>('reading');
  const [templateBusy, setTemplateBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successCount, setSuccessCount] = useState<number | null>(null);

  const existingSet = useMemo(
    () => new Set(existingRoomNumbers.map((r) => normalizeRoomNumber(r))),
    [existingRoomNumbers],
  );

  const analysis = useMemo(() => {
    if (roomRows.length === 0) return null;
    return validateRoomRows(roomRows, { existingRoomNumbers: existingSet });
  }, [roomRows, existingSet]);

  const sortedIssues = useMemo(
    () => (analysis ? formatIssuesForDisplay(analysis.issues) : []),
    [analysis],
  );

  const resetFile = () => {
    setSelectedFile(null);
    setRoomRows([]);
    setFatalError(null);
    setSubmitError(null);
    setSuccessCount(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleClose = () => {
    if (submitting) return;
    resetFile();
    onClose();
  };

  const handleFile = async (file: File) => {
    setParsing(true);
    setParseStage('reading');
    setFatalError(null);
    setSubmitError(null);
    setSuccessCount(null);
    setSelectedFile(file);
    try {
      const res: ParsedRoomWorkbookResult = await parseRoomsExcel(file, setParseStage, {
        existingRoomNumbers: existingSet,
      });
      if (res.fatalError) {
        setFatalError(res.fatalError);
        setRoomRows([]);
      } else {
        setRoomRows(res.rawRows);
      }
    } catch {
      setFatalError('Unexpected error reading Excel file. Download and use the official template.');
      setRoomRows([]);
    } finally {
      setParsing(false);
    }
  };

  const canConfirm = Boolean(
    analysis &&
      !fatalError &&
      !parsing &&
      !submitting &&
      analysis.validCount > 0 &&
      analysis.invalidCount === 0 &&
      analysis.issues.length === 0,
  );

  const handleConfirm = async () => {
    if (!canConfirm || !analysis) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await onCommitRooms(roomRows);
      if (res.ok) {
        setSuccessCount(res.count ?? analysis.validCount);
      } else {
        setSubmitError(res.error || 'Import failed during server validation.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Bulk Import Rooms (Excel)"
      subtitle={`Upload ${ROOM_IMPORT_FILE_NAME} (${ROOM_IMPORT_WORKSHEET_NAME} sheet) to preview and register multiple expo rooms atomically.`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-5">
        {/* Step 1: Download Template Banner */}
        <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Step 1 — Standardized 1-Sheet Room Template
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Columns: {ROOM_IMPORT_HEADERS.join(' · ')} (Capacity 1–60 teams per room).
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={templateBusy}
            loadingIcon={<FileSpreadsheetLoader />}
            disabled={templateBusy}
            onClick={() => {
              setTemplateBusy(true);
              void downloadRoomImportTemplate().finally(() => setTemplateBusy(false));
            }}
          >
            {!templateBusy && <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
            Download Template
          </Button>
        </div>

        {/* Success State */}
        {successCount !== null && (
          <Alert variant="success">
            <strong className="font-semibold">
              {successCount} {successCount === 1 ? 'room' : 'rooms'} imported successfully.
            </strong>{' '}
            All rooms are now active across Team Registration, Allocation, Judge Coverage, and Exports.
          </Alert>
        )}

        {/* File Drop / Select Zone */}
        {!selectedFile ? (
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className="flex flex-col items-center justify-center gap-3 p-8 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--border-default)] hover:border-[var(--accent)] theme-canvas-subtle text-center cursor-pointer transition-colors"
          >
            <Upload className="w-8 h-8 theme-accent-text" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-[var(--text-heading)]">
                Drag and drop <span className="font-mono">.xlsx</span> room workbook here
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                or click to browse files from your device
              </p>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
          </label>
        ) : (
          <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <FileSpreadsheet className="w-5 h-5 theme-accent-text shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-heading)] truncate">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-[var(--text-muted)] font-mono">
                  {formatBytes(selectedFile.size)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] bg-[var(--bg-interactive)] hover:bg-[var(--bg-interactive-hover)] border border-[var(--border-default)] cursor-pointer">
                Replace File
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                  }}
                />
              </label>
              <Button size="sm" variant="ghost" disabled={submitting} onClick={resetFile}>
                <Trash2 className="w-3.5 h-3.5 text-[var(--status-danger-text)]" aria-hidden="true" />
                Remove
              </Button>
            </div>
          </div>
        )}

        {parsing && (
          <BatchProgressPanel
            stage={`Stage: ${parseStage === 'reading' ? 'Reading file' : parseStage === 'parsing' ? 'Parsing worksheet' : 'Validating rows'}...`}
            completed={parseStage === 'reading' ? 1 : parseStage === 'parsing' ? 2 : 3}
            total={3}
            percent={parseStage === 'reading' ? 33 : parseStage === 'parsing' ? 66 : 95}
          />
        )}

        {fatalError && <Alert variant="error">{fatalError}</Alert>}
        {submitError && <Alert variant="error">{submitError}</Alert>}

        {/* Step 2 & 3: Calculated Stats + Row Errors + Preview Table */}
        {analysis && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Total Rooms
                </p>
                <p className="text-lg font-bold font-mono text-[var(--text-heading)] mt-0.5">
                  {analysis.totalRows}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Valid Rooms
                </p>
                <p className="text-lg font-bold font-mono text-[var(--status-success-text)] mt-0.5">
                  {analysis.validCount}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Invalid Rooms
                </p>
                <p className="text-lg font-bold font-mono text-[var(--status-danger-text)] mt-0.5">
                  {analysis.invalidCount}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Duplicate Rooms
                </p>
                <p className="text-lg font-bold font-mono text-[var(--status-warning-text)] mt-0.5">
                  {analysis.duplicateCount}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] col-span-2 sm:col-span-1">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Total Capacity
                </p>
                <p className="text-lg font-bold font-mono theme-accent-text mt-0.5">
                  {analysis.totalCapacity}
                </p>
              </div>
            </div>

            {sortedIssues.length > 0 && (
              <Alert variant="error">
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  <p className="font-semibold">
                    {sortedIssues.length} validation error{sortedIssues.length === 1 ? '' : 's'} detected — fix your spreadsheet and re-upload:
                  </p>
                  <ul className="space-y-1 text-xs">
                    {sortedIssues.slice(0, 25).map((iss, idx) => (
                      <li key={`${iss.rowNumber}-${iss.column}-${idx}`}>
                        <strong>
                          Row {iss.rowNumber} — {iss.column}:
                        </strong>{' '}
                        {iss.message}
                      </li>
                    ))}
                  </ul>
                </div>
              </Alert>
            )}

            <div className="overflow-x-auto max-h-72 rounded-[var(--radius-sm)] border border-[var(--border-default)]">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Row</th>
                    <th className="py-2.5 px-3 font-semibold">Room Number</th>
                    <th className="py-2.5 px-3 font-semibold">Building</th>
                    <th className="py-2.5 px-3 font-semibold">Floor</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Team Capacity</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Validation Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {roomRows.map((raw) => {
                    const rowIssues = analysis.rowErrorsByRow.get(raw.rowNumber) ?? [];
                    const hasErr = rowIssues.length > 0;
                    const normalizedNo = normalizeRoomNumber(raw.values['Room Number'] ?? '');
                    return (
                      <tr
                        key={raw.rowNumber}
                        className={hasErr ? 'bg-[var(--status-danger-bg)]' : 'hover:bg-[var(--bg-interactive-hover)]/45'}
                      >
                        <td className="py-2 px-3 font-mono text-[var(--text-muted)]">
                          {raw.rowNumber}
                        </td>
                        <td className="py-2 px-3 font-mono font-semibold text-[var(--text-heading)]">
                          {normalizedNo || '—'}
                        </td>
                        <td className="py-2 px-3 text-[var(--text-primary)]">
                          {raw.values.Building || '—'}
                        </td>
                        <td className="py-2 px-3 text-[var(--text-secondary)]">
                          {raw.values.Floor || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[var(--text-heading)]">
                          {raw.values['Team Capacity'] || '—'}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {hasErr ? (
                            <Badge variant="danger">
                              <AlertCircle className="w-3 h-3" aria-hidden="true" />
                              {rowIssues[0].column}: {rowIssues[0].message}
                            </Badge>
                          ) : (
                            <Badge variant="success">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              Valid
                            </Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <Button variant="secondary" disabled={submitting} onClick={handleClose}>
            {successCount !== null ? 'Close' : 'Cancel'}
          </Button>
          {successCount === null && (
            <Button
              variant="primary"
              loading={submitting}
              disabled={!canConfirm}
              onClick={() => void handleConfirm()}
            >
              {analysis && analysis.validCount > 0
                ? `Import ${analysis.validCount} ${analysis.validCount === 1 ? 'Room' : 'Rooms'}`
                : 'Import Rooms'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};
