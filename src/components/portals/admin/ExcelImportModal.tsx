import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  downloadTeamImportTemplate,
  exportTeamImportErrorReport,
  formatIssuesForDisplay,
  parseTeamsExcel,
  type ExcelParseStage,
  type ParsedWorkbookResult,
} from '../../../lib/excelUtils.ts';
import {
  buildAcademicGroupKey,
  createDefaultAcademicConfig,
  type AcademicConfigState,
} from '../../../shared/academicConfig.ts';
import {
  MAX_TEAM_SIZE,
  TEAM_IMPORT_FILE_NAME,
  TEAM_IMPORT_HEADERS,
  TEAM_IMPORT_WORKSHEET_NAME,
  groupAndValidateRawRows,
  normalizeEmail,
  normalizeSrn,
  type ExistingImportContext,
  type ExistingRoomConstraint,
} from '../../../shared/teamImportSchema.ts';
import { Alert, Badge, Button, Modal } from '../../ui/Primitives.tsx';
import { BatchProgressPanel, FileSpreadsheetLoader } from '../../ui/loaders/index.ts';
import type { AdminRoom, AdminTeam } from './adminUtils.ts';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface BulkImportSubmitResult {
  ok: boolean;
  error?: string;
  importedTeams?: number;
  importedStudents?: number;
  invitations?: Array<{
    teamId: string;
    teamName: string;
    leaderEmail: string;
    status: string;
    error?: string;
  }>;
}

export const ExcelImportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  existingTeams: AdminTeam[];
  rooms?: AdminRoom[];
  academicConfig?: AcademicConfigState;
  onImport: (rows: ParsedWorkbookResult['rawRows']) => Promise<BulkImportSubmitResult>;
}> = ({ open, onClose, existingTeams, rooms = [], academicConfig, onImport }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawRows, setRawRows] = useState<ParsedWorkbookResult['rawRows']>([]);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseStage, setParseStage] = useState<ExcelParseStage>('reading');
  const [templateBusy, setTemplateBusy] = useState(false);
  const [errorReportBusy, setErrorReportBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [expandedTeamIds, setExpandedTeamIds] = useState<Set<string>>(() => new Set());
  const [importResult, setImportResult] = useState<BulkImportSubmitResult | null>(null);

  const effectiveAcademicConfig = useMemo(
    () => academicConfig ?? createDefaultAcademicConfig(),
    [academicConfig],
  );

  const existingCtx = useMemo<ExistingImportContext>(() => {
    const existingTeamIds = new Set<string>();
    const existingEmails = new Set<string>();
    const existingSrns = new Set<string>();
    const existingParticipations = new Set<string>();
    const existingEmailToSrn = new Map<string, string>();
    const existingSrnToEmail = new Map<string, string>();

    for (const t of existingTeams) {
      if (t.teamCode) existingTeamIds.add(t.teamCode.toUpperCase());
      if (t.externalTeamId) existingTeamIds.add(t.externalTeamId.toUpperCase());
      const groupKey =
        buildAcademicGroupKey(t.department, t.semester, t.subjectCode || t.subject) ||
        `${t.department.toUpperCase()}::${t.semester ?? 0}::${(t.subjectCode || t.subject).toUpperCase()}`;
      for (const m of t.members) {
        const em = normalizeEmail(m.email);
        const srn = normalizeSrn(m.studentCode);
        existingEmails.add(em);
        existingSrns.add(srn);
        existingParticipations.add(`email:${em}::${groupKey}`);
        existingParticipations.add(`srn:${srn}::${groupKey}`);
        if (em && srn) {
          if (!existingEmailToSrn.has(em)) existingEmailToSrn.set(em, srn);
          if (!existingSrnToEmail.has(srn)) existingSrnToEmail.set(srn, em);
        }
      }
    }

    const existingRooms = new Map<string, ExistingRoomConstraint>();
    for (const r of rooms) {
      const rNo = r.roomNo.trim().toUpperCase();
      const groupKeys = new Set(
        (r.teams ?? [])
          .map((rt) =>
            buildAcademicGroupKey(rt.department, rt.semester, rt.subjectCode || rt.subject),
          )
          .filter(Boolean),
      );
      existingRooms.set(rNo, {
        roomNo: rNo,
        capacity: r.capacity,
        occupied: r.assignedCount ?? (r.teams?.length ?? 0),
        academicGroupKey:
          groupKeys.size === 1 ? Array.from(groupKeys)[0] : groupKeys.size > 1 ? '__MIXED__' : null,
        groupLabel:
          groupKeys.size === 1 ? Array.from(groupKeys)[0].replace(/::/g, ' Sem ') : 'Mixed Cohort',
      });
    }

    return {
      existingTeamIds,
      existingEmails,
      existingSrns,
      existingParticipations,
      existingEmailToSrn,
      existingSrnToEmail,
      academicConfig: effectiveAcademicConfig,
      existingRooms,
    };
  }, [existingTeams, rooms, effectiveAcademicConfig]);

  const analysis = useMemo(() => {
    if (rawRows.length === 0) return null;
    return groupAndValidateRawRows(rawRows, existingCtx);
  }, [rawRows, existingCtx]);

  const sortedIssues = useMemo(
    () => (analysis ? formatIssuesForDisplay(analysis.issues) : []),
    [analysis],
  );

  const resetFile = () => {
    setSelectedFile(null);
    setRawRows([]);
    setFatalError(null);
    setSubmitError(null);
    setExpandedTeamIds(new Set());
    setImportResult(null);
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
    setImportResult(null);
    setSelectedFile(file);
    setExpandedTeamIds(new Set());
    try {
      const result = await parseTeamsExcel(file, setParseStage, existingCtx);
      if (result.fatalError) {
        setFatalError(result.fatalError);
        setRawRows([]);
      } else {
        setRawRows(result.rawRows);
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err.message : 'Unable to process Excel workbook.');
      setRawRows([]);
    } finally {
      setParsing(false);
    }
  };

  const toggleExpandTeam = (teamId: string) => {
    setExpandedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (
      submitting ||
      !analysis ||
      rawRows.length === 0 ||
      analysis.issues.length > 0 ||
      analysis.validTeamsCount === 0
    ) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await onImport(rawRows);
      if (res.ok) {
        setImportResult(res);
      } else {
        setSubmitError(res.error || 'Import could not be completed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const canConfirm = Boolean(
    !parsing &&
      !fatalError &&
      analysis &&
      analysis.issues.length === 0 &&
      analysis.validTeamsCount > 0 &&
      !importResult?.ok,
  );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Bulk Team Import (Excel)"
      subtitle="Download the official single-sheet template, validate participant rows, and register teams atomically."
      maxWidth="max-w-6xl"
    >
      <div className="space-y-6">
        {/* Step 1 — Template Guidance & Download */}
        <div className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-default)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" className="font-mono">
                Step 1 · Template
              </Badge>
              <span className="text-sm font-semibold text-[var(--text-heading)]">
                {TEAM_IMPORT_FILE_NAME}
              </span>
              <Badge variant="neutral" className="font-mono">
                Worksheet: {TEAM_IMPORT_WORKSHEET_NAME}
              </Badge>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Uses {TEAM_IMPORT_HEADERS.length} required columns starting in Row 1. Repeat the same{' '}
              <strong className="text-[var(--text-heading)]">Team ID</strong> for members of one team (up to{' '}
              {MAX_TEAM_SIZE} participants, strictly 1 <strong className="text-[var(--text-heading)]">Leader</strong>).
              Only the designated leader receives Student Portal access.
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
              void downloadTeamImportTemplate(effectiveAcademicConfig)
                .catch(() => setFatalError('Failed to generate Excel template.'))
                .finally(() => setTemplateBusy(false));
            }}
            className="shrink-0"
          >
            {!templateBusy && <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />}
            {templateBusy ? 'Preparing Template...' : 'Download Excel Template'}
          </Button>
        </div>

        {/* Post-Import Completion Summary (separate team registration vs invitation delivery status) */}
        {importResult?.ok && (
          <div className="space-y-4">
            <Alert variant="success">
              Successfully registered <strong>{importResult.importedTeams}</strong>{' '}
              {importResult.importedTeams === 1 ? 'team' : 'teams'} and{' '}
              <strong>{importResult.importedStudents}</strong> registered participant(s) with individual QR passes.
            </Alert>

            {importResult.invitations && importResult.invitations.length > 0 && (
              <div className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-default)] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[var(--text-heading)]">
                    Designated Team Leader Sign-Up Eligibility ({importResult.invitations.length})
                  </p>
                  <Badge variant="neutral">Leader Sign Up Ready</Badge>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-divider)] text-sm">
                  {importResult.invitations.map((inv) => (
                    <div
                      key={inv.teamId}
                      className="py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[var(--text-heading)]">{inv.teamName}</span>
                        <span className="text-[var(--text-muted)] ml-2 font-mono text-xs">
                          {inv.leaderEmail}
                        </span>
                      </div>
                      <Badge variant={inv.status === 'activated' ? 'success' : 'warning'}>
                        {inv.status === 'activated' ? 'Account Created' : 'Awaiting Sign Up'}
                      </Badge>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Designated leaders can now create their account directly at{' '}
                  <strong className="theme-accent-text">/student/signup</strong>. Regular members
                  retain individual QR passes and certificate eligibility.
                </p>
              </div>
            )}

            <div className="flex justify-end">
              <Button variant="primary" onClick={handleClose}>
                Done
              </Button>
            </div>
          </div>
        )}

        {/* Step 2 — Drag-and-Drop Upload Area */}
        {!importResult?.ok && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              className={`rounded-[var(--radius-md)] border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
                dragging
                  ? 'border-[#60A5FA] bg-[rgba(37,99,235,0.18)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] hover:border-[var(--accent)]'
              }`}
            >
              <FileSpreadsheet
                className="w-10 h-10 theme-accent-text mx-auto mb-3"
                aria-hidden="true"
              />
              <p className="text-base font-semibold text-[var(--text-heading)]">
                {selectedFile
                  ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                  : 'Drop your completed .xlsx workbook here'}
              </p>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Accepts standardized .xlsx files matching the "{TEAM_IMPORT_WORKSHEET_NAME}" worksheet
                format
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={parsing || submitting}
                  onClick={() => inputRef.current?.click()}
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  {parsing
                    ? 'Processing...'
                    : selectedFile
                      ? 'Replace File'
                      : 'Browse Files'}
                </Button>
                {selectedFile && (
                  <Button size="sm" variant="ghost" disabled={submitting} onClick={resetFile}>
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    Remove File
                  </Button>
                )}
              </div>
            </div>

            {parsing && (
              <BatchProgressPanel
                indeterminate
                stage={
                  parseStage === 'reading'
                    ? 'Reading .xlsx workbook...'
                    : parseStage === 'parsing'
                      ? 'Parsing "Teams" worksheet rows...'
                      : 'Validating headers, duplicate IDs, and leader assignments...'
                }
              />
            )}

            {submitting && (
              <BatchProgressPanel
                indeterminate
                stage={`Registering ${analysis?.validTeamsCount ?? 0} team(s) and ${analysis?.totalParticipants ?? 0} participant(s)...`}
              />
            )}

            {fatalError && <Alert variant="error">{fatalError}</Alert>}
            {submitError && (
              <Alert variant="error">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{submitError}</span>
                  <Button size="sm" variant="secondary" onClick={() => void handleConfirmImport()}>
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Retry Import
                  </Button>
                </div>
              </Alert>
            )}

            {/* Step 3 — Calculated Statistics */}
            {analysis && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                  {[
                    { label: 'Rows', value: analysis.totalRows, tone: 'text-[var(--text-heading)]' },
                    { label: 'Teams', value: analysis.totalTeams, tone: 'text-[var(--text-heading)]' },
                    { label: 'Participants', value: analysis.totalParticipants, tone: 'theme-accent-text' },
                    { label: 'Leaders', value: analysis.totalLeaders, tone: 'theme-accent-text' },
                    { label: 'Members', value: analysis.totalMembers, tone: 'text-[var(--text-secondary)]' },
                    { label: 'Valid Teams', value: analysis.validTeamsCount, tone: 'text-[var(--status-success-text)]' },
                    { label: 'Invalid Teams', value: analysis.invalidTeamsCount, tone: 'text-[var(--status-danger-text)]' },
                    { label: 'Errors', value: sortedIssues.length, tone: sortedIssues.length > 0 ? 'text-[var(--status-danger-text)]' : 'text-[var(--status-success-text)]' },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] p-3"
                    >
                      <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                        {stat.label}
                      </p>
                      <p className={`font-mono text-xl font-bold tabular-nums mt-0.5 ${stat.tone}`}>
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Academic Distributions */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] p-3 space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      Department Distribution
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(analysis.departmentDistribution).map(([k, v]) => (
                        <Badge key={k} variant="neutral" className="font-mono">
                          {k}: {v}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] p-3 space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      Semester Distribution
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(analysis.semesterDistribution).map(([k, v]) => (
                        <Badge key={k} variant="neutral" className="font-mono">
                          {k}: {v}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] p-3 space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      Subject Distribution
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(analysis.subjectDistribution).map(([k, v]) => (
                        <Badge key={k} variant="accent" className="font-mono">
                          {k}: {v}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Row-Level Validation Errors */}
                {sortedIssues.length > 0 && (
                  <div className="rounded-[var(--radius-md)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--status-danger-text)]">
                        <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {sortedIssues.length} validation error(s) — fix the spreadsheet and re-upload before importing
                      </span>
                      <div className="flex items-center gap-2">
                        {analysis.duplicateParticipantsCount > 0 && (
                          <Badge variant="danger" className="font-mono">
                            {analysis.duplicateParticipantsCount} Duplicate(s)
                          </Badge>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={errorReportBusy}
                          onClick={() => {
                            setErrorReportBusy(true);
                            void exportTeamImportErrorReport(sortedIssues).finally(() =>
                              setErrorReportBusy(false),
                            );
                          }}
                        >
                          Download Error Report
                        </Button>
                      </div>
                    </div>
                    <ul className="max-h-44 overflow-y-auto divide-y divide-[var(--status-danger-border)] text-sm">
                      {sortedIssues.map((issue, idx) => (
                        <li
                          key={`${issue.rowNumber}-${issue.column}-${idx}`}
                          className="py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[var(--text-primary)]"
                        >
                          <span className="font-mono text-xs text-[var(--status-danger-text)] shrink-0">
                            Row {issue.rowNumber} — {issue.column}
                            {issue.teamId ? ` (${issue.teamId})` : ''}
                          </span>
                          <span className="text-[var(--text-secondary)]">{issue.message}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {sortedIssues.length === 0 && analysis.validTeamsCount > 0 && (
                  <div className="rounded-[var(--radius-sm)] bg-[var(--status-success-bg)] border border-[var(--status-success-border)] px-4 py-3 flex items-center gap-2.5 text-sm text-[var(--status-success-text)]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      All {analysis.validTeamsCount} team(s) and {analysis.totalParticipants}{' '}
                      participant(s) passed validation. Review teams below and confirm registration.
                    </span>
                  </div>
                )}

                {/* Step 4 — Expandable Team & Member Preview Table */}
                {analysis.teams.length > 0 && (
                  <div className="rounded-[var(--radius-md)] border border-[var(--border-default)] navy-card overflow-hidden">
                    <div className="max-h-[340px] overflow-auto">
                      <table className="w-full text-[14.5px] text-left min-w-[920px] border-collapse">
                        <thead className="sticky top-0 z-10 table-head">
                          <tr>
                            <th className="px-4 py-3 font-semibold">Team ID</th>
                            <th className="px-4 py-3 font-semibold">Team Name</th>
                            <th className="px-4 py-3 font-semibold">Project Title</th>
                            <th className="px-4 py-3 font-semibold">Dept</th>
                            <th className="px-4 py-3 font-semibold">Sem</th>
                            <th className="px-4 py-3 font-semibold">Sec</th>
                            <th className="px-4 py-3 font-semibold">Leader</th>
                            <th className="px-4 py-3 font-semibold text-center">Members</th>
                            <th className="px-4 py-3 font-semibold text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-divider)]">
                          {analysis.teams.map((team) => {
                            const isInvalid = analysis.invalidTeamIds.has(team.externalTeamId);
                            const expanded = expandedTeamIds.has(team.externalTeamId);
                            const leader = team.members.find((m) => m.isLeader);
                            return (
                              <React.Fragment key={team.externalTeamId}>
                                <tr
                                  onClick={() => toggleExpandTeam(team.externalTeamId)}
                                  className="cursor-pointer hover:bg-[var(--bg-interactive-hover)]/60 transition-colors"
                                >
                                  <td className="px-4 py-3 font-mono font-semibold theme-accent-text whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1.5">
                                      {expanded ? (
                                        <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                                      )}
                                      {team.externalTeamId}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 font-semibold text-[var(--text-heading)]">
                                    {team.teamName}
                                  </td>
                                  <td className="px-4 py-3 text-[var(--text-secondary)] max-w-[240px] truncate">
                                    {team.projectTitle}
                                  </td>
                                  <td className="px-4 py-3 font-mono text-[var(--text-secondary)]">
                                    {team.department}
                                  </td>
                                  <td className="px-4 py-3 font-mono text-[var(--text-secondary)]">
                                    {team.semester}
                                  </td>
                                  <td className="px-4 py-3 font-mono text-[var(--text-secondary)]">
                                    {team.section}
                                  </td>
                                  <td className="px-4 py-3 text-[var(--text-heading)] whitespace-nowrap">
                                    {leader?.fullName || 'Missing'}
                                  </td>
                                  <td className="px-4 py-3 text-center font-mono text-[var(--text-heading)] tabular-nums">
                                    {team.members.length}
                                  </td>
                                  <td className="px-4 py-3 text-right whitespace-nowrap">
                                    <Badge variant={isInvalid ? 'danger' : 'success'}>
                                      {isInvalid ? 'Invalid' : 'Valid'}
                                    </Badge>
                                  </td>
                                </tr>

                                {expanded && (
                                  <tr className="bg-[var(--bg-canvas-subtle)]">
                                    <td colSpan={9} className="px-6 py-3">
                                      <div className="space-y-1.5">
                                        <p className="text-xs text-[var(--text-muted)]">
                                          Generated Class:{' '}
                                          <strong className="theme-accent-text">
                                            {team.className}
                                          </strong>{' '}
                                          · Subject: {team.subject} · Room: Unassigned
                                        </p>
                                        <div className="overflow-x-auto">
                                          <table className="w-full text-xs text-left">
                                            <thead className="text-[var(--text-muted)] border-b border-[var(--border-divider)]">
                                              <tr>
                                                <th className="py-1.5 pr-3">SRN</th>
                                                <th className="py-1.5 pr-3">Full Name</th>
                                                <th className="py-1.5 pr-3">Email</th>
                                                <th className="py-1.5 pr-3">Phone</th>
                                                <th className="py-1.5 pr-3">Role</th>
                                                <th className="py-1.5 text-right">Row Status</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[var(--border-divider)]">
                                              {team.members.map((m) => {
                                                const rowErrs = analysis.rowErrorsByRow.get(m.sourceRow);
                                                return (
                                                  <tr key={`${m.sourceRow}-${m.srn}`}>
                                                    <td className="py-1.5 pr-3 font-mono font-semibold theme-accent-text">
                                                      {m.srn}
                                                    </td>
                                                    <td className="py-1.5 pr-3 font-medium text-[var(--text-heading)]">
                                                      {m.fullName}
                                                    </td>
                                                    <td className="py-1.5 pr-3 text-[var(--text-secondary)]">
                                                      {m.email}
                                                    </td>
                                                    <td className="py-1.5 pr-3 font-mono text-[var(--text-secondary)]">
                                                      {m.phone}
                                                    </td>
                                                    <td className="py-1.5 pr-3">
                                                      <Badge variant={m.isLeader ? 'accent' : 'neutral'}>
                                                        {m.isLeader ? 'Leader' : 'Member'}
                                                      </Badge>
                                                    </td>
                                                    <td className="py-1.5 text-right">
                                                      {rowErrs && rowErrs.length > 0 ? (
                                                        <span className="text-[var(--status-danger-text)]">
                                                          {rowErrs[0].message}
                                                        </span>
                                                      ) : (
                                                        <span className="text-[var(--status-success-text)]">Valid</span>
                                                      )}
                                                    </td>
                                                  </tr>
                                                );
                                              })}
                                            </tbody>
                                          </table>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 5 — Confirm Import */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-divider)]">
              <Button variant="secondary" onClick={handleClose} disabled={submitting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={submitting}
                disabled={!canConfirm || submitting}
                onClick={() => void handleConfirmImport()}
              >
                {submitting
                  ? 'Registering Teams...'
                  : analysis && analysis.validTeamsCount > 0 && sortedIssues.length === 0
                    ? `Import ${analysis.validTeamsCount} Team${analysis.validTeamsCount === 1 ? '' : 's'} — ${analysis.totalParticipants} Participant${analysis.totalParticipants === 1 ? '' : 's'}`
                    : 'Confirm Import'}
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
