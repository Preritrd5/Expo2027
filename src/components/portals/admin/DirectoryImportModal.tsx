import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  downloadJudgeImportTemplate,
  downloadVolunteerImportTemplate,
  formatIssuesForDisplay,
  parseJudgesExcel,
  parseVolunteersExcel,
  type ExcelParseStage,
  type ParsedJudgeWorkbookResult,
  type ParsedVolunteerWorkbookResult,
} from '../../../lib/excelUtils.ts';
import {
  JUDGE_IMPORT_FILE_NAME,
  JUDGE_IMPORT_HEADERS,
  JUDGE_IMPORT_WORKSHEET_NAME,
  VOLUNTEER_IMPORT_FILE_NAME,
  VOLUNTEER_IMPORT_HEADERS,
  VOLUNTEER_IMPORT_WORKSHEET_NAME,
  validateJudgeRows,
  validateVolunteerRows,
  type JudgeImportHeader,
  type RawGenericSheetRow,
  type VolunteerImportHeader,
} from '../../../shared/excelSchemas.ts';
import { normalizeEmail, normalizeSrn } from '../../../shared/teamImportSchema.ts';
import { Alert, Badge, Button, Modal } from '../../ui/Primitives.tsx';
import { BatchProgressPanel, FileSpreadsheetLoader } from '../../ui/loaders/index.ts';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export type DirectoryImportKind = 'volunteers' | 'judges';

export interface DirectoryImportModalProps {
  open: boolean;
  kind: DirectoryImportKind;
  onClose: () => void;
  existingEmails: string[];
  existingSrns?: string[];
  onCommitVolunteers?: (
    rows: RawGenericSheetRow<VolunteerImportHeader>[],
  ) => Promise<{ ok: boolean; count?: number; error?: string }>;
  onCommitJudges?: (
    rows: RawGenericSheetRow<JudgeImportHeader>[],
  ) => Promise<{ ok: boolean; count?: number; error?: string }>;
}

export const DirectoryImportModal: React.FC<DirectoryImportModalProps> = ({
  open,
  kind,
  onClose,
  existingEmails,
  existingSrns = [],
  onCommitVolunteers,
  onCommitJudges,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [volunteerRows, setVolunteerRows] = useState<RawGenericSheetRow<VolunteerImportHeader>[]>([]);
  const [judgeRows, setJudgeRows] = useState<RawGenericSheetRow<JudgeImportHeader>[]>([]);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseStage, setParseStage] = useState<ExcelParseStage>('reading');
  const [templateBusy, setTemplateBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successCount, setSuccessCount] = useState<number | null>(null);

  const isVol = kind === 'volunteers';
  const fileName = isVol ? VOLUNTEER_IMPORT_FILE_NAME : JUDGE_IMPORT_FILE_NAME;
  const worksheetName = isVol ? VOLUNTEER_IMPORT_WORKSHEET_NAME : JUDGE_IMPORT_WORKSHEET_NAME;
  const headers = isVol ? VOLUNTEER_IMPORT_HEADERS : JUDGE_IMPORT_HEADERS;

  const existingEmailSet = useMemo(
    () => new Set(existingEmails.map((e) => normalizeEmail(e))),
    [existingEmails],
  );
  const existingSrnSet = useMemo(
    () => new Set(existingSrns.map((s) => normalizeSrn(s))),
    [existingSrns],
  );

  const volunteerAnalysis = useMemo(() => {
    if (!isVol || volunteerRows.length === 0) return null;
    return validateVolunteerRows(volunteerRows, {
      existingEmails: existingEmailSet,
      existingSrns: existingSrnSet,
    });
  }, [isVol, volunteerRows, existingEmailSet, existingSrnSet]);

  const judgeAnalysis = useMemo(() => {
    if (isVol || judgeRows.length === 0) return null;
    return validateJudgeRows(judgeRows, {
      existingEmails: existingEmailSet,
    });
  }, [isVol, judgeRows, existingEmailSet]);

  const activeAnalysis = isVol ? volunteerAnalysis : judgeAnalysis;
  const sortedIssues = useMemo(
    () => (activeAnalysis ? formatIssuesForDisplay(activeAnalysis.issues) : []),
    [activeAnalysis],
  );

  const resetFile = () => {
    setSelectedFile(null);
    setVolunteerRows([]);
    setJudgeRows([]);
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
      if (isVol) {
        const res: ParsedVolunteerWorkbookResult = await parseVolunteersExcel(file, setParseStage, {
          existingEmails: existingEmailSet,
          existingSrns: existingSrnSet,
        });
        if (res.fatalError) {
          setFatalError(res.fatalError);
          setVolunteerRows([]);
        } else {
          setVolunteerRows(res.rawRows);
        }
      } else {
        const res: ParsedJudgeWorkbookResult = await parseJudgesExcel(file, setParseStage, {
          existingEmails: existingEmailSet,
        });
        if (res.fatalError) {
          setFatalError(res.fatalError);
          setJudgeRows([]);
        } else {
          setJudgeRows(res.rawRows);
        }
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err.message : 'Unable to process Excel workbook.');
      setVolunteerRows([]);
      setJudgeRows([]);
    } finally {
      setParsing(false);
    }
  };

  const handleConfirm = async () => {
    if (
      submitting ||
      !activeAnalysis ||
      sortedIssues.length > 0 ||
      activeAnalysis.validCount === 0
    ) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = isVol
        ? await onCommitVolunteers?.(volunteerRows)
        : await onCommitJudges?.(judgeRows);
      if (result?.ok) {
        setSuccessCount(result.count ?? activeAnalysis.validCount);
      } else {
        setSubmitError(result?.error || 'Could not complete import.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const canConfirm = Boolean(
    !parsing &&
      !fatalError &&
      activeAnalysis &&
      sortedIssues.length === 0 &&
      activeAnalysis.validCount > 0 &&
      successCount === null,
  );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={isVol ? 'Bulk Import Volunteers (Excel)' : 'Bulk Import Judges (Excel)'}
      subtitle={`Upload a populated ${fileName} workbook to register ${
        isVol ? 'volunteers' : 'judges'
      } and enable self-service Sign Up.`}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5">
        <div className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-default)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" className="font-mono">
                Step 1 · Template
              </Badge>
              <span className="text-sm font-semibold text-[var(--text-heading)]">{fileName}</span>
              <Badge variant="neutral" className="font-mono">
                Worksheet: {worksheetName}
              </Badge>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">
              Requires {headers.length} columns ({headers.join(', ')}). Registered emails become
              eligible for{' '}
              <span className="font-mono font-semibold theme-accent-text">
                {isVol ? '/volunteer/signup' : '/judge/signup'}
              </span>
              .
            </p>
          </div>

          <Button
            size="md"
            variant="primary"
            loading={templateBusy}
            loadingIcon={<FileSpreadsheetLoader />}
            disabled={templateBusy || submitting}
            onClick={() => {
              setTemplateBusy(true);
              const fn = isVol ? downloadVolunteerImportTemplate : downloadJudgeImportTemplate;
              void fn()
                .catch(() => setFatalError('Failed to generate Excel template.'))
                .finally(() => setTemplateBusy(false));
            }}
            className="shrink-0"
          >
            {!templateBusy && <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />}
            {templateBusy ? 'Preparing Template...' : 'Download Template'}
          </Button>
        </div>

        {successCount !== null ? (
          <div className="space-y-4">
            <Alert variant="success">
              Successfully registered <strong>{successCount}</strong>{' '}
              {isVol
                ? successCount === 1
                  ? 'volunteer'
                  : 'volunteers'
                : successCount === 1
                  ? 'judge'
                  : 'judges'}
              . They can now create their password at{' '}
              <span className="font-mono">{isVol ? '/volunteer/signup' : '/judge/signup'}</span>.
            </Alert>
            <div className="flex justify-end">
              <Button variant="primary" onClick={handleClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas-subtle)] p-5 text-center space-y-3">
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
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="secondary"
                  disabled={parsing || submitting}
                  onClick={() => inputRef.current?.click()}
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  {selectedFile ? 'Replace Workbook' : `Select ${fileName}`}
                </Button>
                {selectedFile && (
                  <>
                    <span className="text-sm text-[var(--text-heading)] font-medium min-w-0 max-w-full truncate">
                      {selectedFile.name} ({formatBytes(selectedFile.size)})
                    </span>
                    <button
                      type="button"
                      disabled={parsing || submitting}
                      onClick={resetFile}
                      className="text-xs text-[var(--status-danger-text)] inline-flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>

            {parsing && (
              <BatchProgressPanel
                stage={`Validating ${isVol ? 'volunteers' : 'judges'} workbook (${parseStage})...`}
                indeterminate
              />
            )}

            {fatalError && <Alert variant="error">{fatalError}</Alert>}
            {submitError && <Alert variant="error">{submitError}</Alert>}

            {!parsing && !fatalError && activeAnalysis && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                    <p className="text-xs text-[var(--text-muted)]">Total Rows</p>
                    <p className="text-xl font-bold text-[var(--text-heading)] font-mono">
                      {activeAnalysis.totalRows}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-success-bg)] border border-[var(--status-success-border)]">
                    <p className="text-xs text-[var(--status-success-text)] font-medium">Valid Records</p>
                    <p className="text-xl font-bold text-[var(--text-heading)] font-mono">
                      {activeAnalysis.validCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)]">
                    <p className="text-xs text-[var(--status-danger-text)] font-medium">Invalid Records</p>
                    <p className="text-xl font-bold text-[var(--text-heading)] font-mono">
                      {activeAnalysis.invalidCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)]">
                    <p className="text-xs text-[var(--status-warning-text)] font-medium">Existing Conflicts</p>
                    <p className="text-xl font-bold text-[var(--text-heading)] font-mono">
                      {activeAnalysis.existingConflictsCount}
                    </p>
                  </div>
                </div>

                {sortedIssues.length > 0 && (
                  <div className="rounded-[var(--radius-md)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] p-4 space-y-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--status-danger-text)]">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      {sortedIssues.length} validation error(s) — fix the workbook before importing
                    </span>
                    <ul className="max-h-44 overflow-y-auto divide-y divide-[var(--status-danger-border)] text-sm">
                      {sortedIssues.map((issue, idx) => (
                        <li
                          key={`${issue.rowNumber}-${issue.column}-${idx}`}
                          className="py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[var(--text-primary)]"
                        >
                          <span className="font-mono text-xs text-[var(--status-danger-text)]">
                            Row {issue.rowNumber} — {issue.column}
                          </span>
                          <span>{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {sortedIssues.length === 0 && activeAnalysis.validCount > 0 && (
                  <div className="rounded-[var(--radius-sm)] bg-[var(--status-success-bg)] border border-[var(--status-success-border)] px-4 py-3 flex items-center gap-2 text-sm text-[var(--status-success-text)]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      All {activeAnalysis.validCount} record(s) validated cleanly and are ready for
                      import.
                    </span>
                  </div>
                )}

                {isVol && volunteerAnalysis && volunteerAnalysis.volunteers.length > 0 && (
                  <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] navy-card overflow-x-auto max-h-64">
                    <table className="w-full text-xs text-left min-w-[720px]">
                      <thead className="sticky top-0 table-head">
                        <tr>
                          <th className="px-3 py-2.5">SRN</th>
                          <th className="px-3 py-2.5">Full Name</th>
                          <th className="px-3 py-2.5">Email</th>
                          <th className="px-3 py-2.5">Phone</th>
                          <th className="px-3 py-2.5">Class</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-divider)] text-[var(--text-primary)]">
                        {volunteerAnalysis.volunteers.map((v) => (
                          <tr key={`${v.sourceRow}-${v.srn}`}>
                            <td className="px-3 py-2 font-mono font-semibold theme-accent-text">{v.srn}</td>
                            <td className="px-3 py-2 font-medium text-[var(--text-heading)]">{v.fullName}</td>
                            <td className="px-3 py-2">{v.email}</td>
                            <td className="px-3 py-2 font-mono">{v.phone}</td>
                            <td className="px-3 py-2">{v.className}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {!isVol && judgeAnalysis && judgeAnalysis.judges.length > 0 && (
                  <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] navy-card overflow-x-auto max-h-64">
                    <table className="w-full text-xs text-left min-w-[720px]">
                      <thead className="sticky top-0 table-head">
                        <tr>
                          <th className="px-3 py-2.5">Full Name</th>
                          <th className="px-3 py-2.5">Email</th>
                          <th className="px-3 py-2.5">Designation</th>
                          <th className="px-3 py-2.5">Organization</th>
                          <th className="px-3 py-2.5">Expertise</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-divider)] text-[var(--text-primary)]">
                        {judgeAnalysis.judges.map((j) => (
                          <tr key={`${j.sourceRow}-${j.email}`}>
                            <td className="px-3 py-2 font-medium text-[var(--text-heading)]">{j.fullName}</td>
                            <td className="px-3 py-2">{j.email}</td>
                            <td className="px-3 py-2">{j.designation}</td>
                            <td className="px-3 py-2">{j.organization}</td>
                            <td className="px-3 py-2">{j.expertise}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-divider)]">
              <Button variant="secondary" onClick={handleClose} disabled={submitting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={submitting}
                disabled={!canConfirm || submitting}
                onClick={() => void handleConfirm()}
              >
                {submitting
                  ? 'Importing...'
                  : activeAnalysis && activeAnalysis.validCount > 0 && sortedIssues.length === 0
                    ? `Import ${activeAnalysis.validCount} ${isVol ? 'Volunteer' : 'Judge'}${
                        activeAnalysis.validCount === 1 ? '' : 's'
                      }`
                    : 'Confirm Import'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
