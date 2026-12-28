import React, { useMemo, useState } from 'react';
import { History, Lock, RotateCcw } from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import type { EvaluationCriterion } from '../../../shared/types.ts';
import { formatDateTime } from '../portalUtils.ts';
import {
  Alert,
  Badge,
  Button,
  Field,
  Modal,
  inputClass,
} from '../../ui/Primitives.tsx';
import type { EvalSubmissionDetail, RankedEvalRow } from './adminUtils.ts';

export const AdminEvaluationDetailModal: React.FC<{
  row: RankedEvalRow | null;
  criteria: EvaluationCriterion[];
  onClose: () => void;
  onReopened: () => Promise<void> | void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ row, criteria, onClose, onReopened, onToast }) => {
  const [reopenTarget, setReopenTarget] = useState<EvalSubmissionDetail | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopening, setReopening] = useState(false);

  const sortedCriteria = useMemo(
    () => [...criteria].sort((a, b) => a.sortOrder - b.sortOrder),
    [criteria],
  );

  const handleConfirmReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget?.evaluationId || reopening) return;
    if (reopenReason.trim().length < 3) {
      setReopenError('Enter a clear administrative reason (minimum 3 characters).');
      return;
    }
    setReopening(true);
    setReopenError(null);
    try {
      await apiFetch(`/api/admin/evaluations/${reopenTarget.evaluationId}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ reason: reopenReason.trim() }),
      });
      onToast(
        'success',
        `Reopened evaluation by ${reopenTarget.judgeName}. Audit history preserved.`,
      );
      setReopenTarget(null);
      setReopenReason('');
      await onReopened();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reopen evaluation.';
      setReopenError(msg);
      onToast('error', msg);
    } finally {
      setReopening(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(row)}
        onClose={onClose}
        title={row ? `${row.teamName} — Evaluation Breakdown` : 'Evaluation Breakdown'}
        subtitle={
          row
            ? `${row.teamCode} · ${row.projectTitle} · Room ${row.roomNo}`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {row && (
          <div className="space-y-5">
            {/* Summary Banner */}
            <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="type-caption">Official Average Score</p>
                {row.status === 'COMPLETED' || row.isFinalPublished ? (
                  <p className="type-stat text-2xl">
                    {row.finalScore ?? row.avgScore}{' '}
                    <span className="text-sm font-normal text-[var(--text-muted)]">
                      / {row.maxTotal}
                    </span>
                    {row.avgPercentage !== undefined && row.evalCount > 0 && (
                      <span className="text-sm font-semibold theme-accent-text ml-2">
                        ({row.avgPercentage}%)
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-base font-semibold text-[var(--status-warning-text)] mt-1">
                    Pending ({row.completedJudges ?? row.evalCount} of {row.expectedJudges ?? 2} submitted)
                  </p>
                )}
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <p className="type-caption">Judges Completed</p>
                  <p className="font-mono text-sm font-semibold text-[var(--text-heading)]">
                    {row.completedJudges ?? row.evalCount} /{' '}
                    {row.expectedJudges ?? row.evalCount}
                  </p>
                </div>
                <div className="text-right">
                  <p className="type-caption">Official Rank</p>
                  <p className="font-mono text-lg font-bold theme-accent-text">
                    {row.officialRank !== null ? `#${row.officialRank}` : '—'}
                  </p>
                </div>
              </div>
            </div>

            {row.hasConflict && row.conflictReason && (
              <Alert variant="warning">
                <strong className="block font-semibold">Evaluation Conflict Notice</strong>
                {row.conflictReason}
              </Alert>
            )}

            {/* Per-Judge Breakdown + Admin Reopen */}
            <div className="space-y-3">
              <p className="type-overline">Individual Judge Submissions ({row.details.length})</p>
              {row.details.map((d, idx) => {
                const snap =
                  d.criteriaSnapshot && d.criteriaSnapshot.length > 0
                    ? d.criteriaSnapshot
                    : sortedCriteria.map((c) => ({ id: c.id, name: c.name, maxMarks: c.maxMarks }));
                return (
                  <div
                    key={d.evaluationId ?? `${d.judgeName}-${idx}`}
                    className="p-4 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {d.judgeName}
                        </span>
                        {d.judgeEmail && (
                          <span className="text-xs text-[var(--text-muted)] ml-2">
                            {d.judgeEmail}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="success">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          Submitted
                        </Badge>
                        <Badge variant="accent" className="font-mono tabular-nums">
                          {d.totalScore} / {d.maxTotal}
                          {d.percentage !== undefined ? ` (${d.percentage}%)` : ''}
                        </Badge>
                        {d.evaluationId && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReopenTarget(d);
                              setReopenReason('');
                              setReopenError(null);
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Reopen
                          </Button>
                        )}
                      </div>
                    </div>

                    {d.scores && snap.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                        {snap.map((c) => (
                          <div
                            key={c.id}
                            className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface)] border border-[var(--border-default)] text-xs"
                          >
                            <p className="text-[var(--text-muted)] truncate" title={c.name}>
                              {c.name}
                            </p>
                            <p className="font-mono font-semibold text-[var(--text-heading)] mt-0.5">
                              {d.scores?.[c.id] ?? '—'}/{c.maxMarks}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <p className="text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-heading)]">Remarks:</strong>{' '}
                        {d.comments || 'No remarks provided.'}
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-heading)]">Suggestions:</strong>{' '}
                        {d.suggestions || 'None.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span>Submitted: {formatDateTime(d.submittedAt)}</span>
                      {d.revisionCount && d.revisionCount > 1 ? (
                        <span className="inline-flex items-center gap-1">
                          <History className="w-3 h-3" aria-hidden="true" />
                          Revision #{d.revisionCount}
                        </span>
                      ) : null}
                    </div>

                    {d.history && d.history.length > 1 && (
                      <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
                        <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                          Audit Revision Trail ({d.history.length})
                        </p>
                        {d.history.map((h, hIdx) => (
                          <div
                            key={`${d.evaluationId}-h-${hIdx}`}
                            className="text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-[var(--radius-xs)] bg-[var(--bg-surface)]"
                          >
                            <span>
                              Rev #{h.revision ?? hIdx + 1}{' '}
                              <strong className="uppercase">{h.action ?? 'submitted'}</strong>
                              {h.reason || h.reopenReason ? ` — "${h.reason || h.reopenReason}"` : ''}
                              {h.actorEmail ? ` by ${h.actorEmail}` : ''}
                            </span>
                            <span className="font-mono">
                              {h.totalScore}/{h.maxTotal} · {formatDateTime(h.timestamp || h.submittedAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {(row.orphanedDetails?.length ?? 0) > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                  <p className="type-overline text-[var(--status-warning-text)]">
                    Historical / Replaced Judge Submissions Excluded from Average ({row.orphanedDetails!.length})
                  </p>
                  {row.orphanedDetails!.map((od, idx) => (
                    <div
                      key={od.evaluationId ?? `orphaned-${idx}`}
                      className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--status-warning-border)] flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span>
                        <strong className="text-[var(--text-heading)]">{od.judgeName}</strong> (no longer assigned or disabled)
                      </span>
                      <Badge variant="neutral" className="font-mono">
                        {od.totalScore} / {od.maxTotal} ({od.percentage}%)
                      </Badge>
                    </div>
                  ))}
                </div>
              )}

              {(row.reopenedDetails?.length ?? 0) > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                  <p className="type-overline text-[var(--status-warning-text)]">
                    Reopened Evaluations Awaiting Resubmission ({row.reopenedDetails!.length})
                  </p>
                  {row.reopenedDetails!.map((rd, idx) => (
                    <div
                      key={rd.evaluationId ?? `reopened-${idx}`}
                      className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--status-warning-border)] space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-heading)]">
                          {rd.judgeName}
                        </span>
                        <Badge variant="warning">Reopened · Previous: {rd.totalScore}/{rd.maxTotal}</Badge>
                      </div>
                      {rd.reopenedReason && (
                        <p className="text-[var(--text-secondary)]">
                          <strong>Reason:</strong> {rd.reopenedReason}
                          {rd.reopenedBy ? ` (${rd.reopenedBy})` : ''}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Admin Reopen Confirmation Modal */}
      <Modal
        open={Boolean(reopenTarget)}
        onClose={() => !reopening && setReopenTarget(null)}
        title="Reopen Submitted Evaluation"
        subtitle={
          reopenTarget && row
            ? `${row.teamCode} · Judge: ${reopenTarget.judgeName}`
            : undefined
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReopen} className="space-y-4">
          <Alert variant="warning">
            <strong className="block font-semibold mb-0.5">Official Ranking Impact</strong>
            Reopening moves this submission back to Draft status for the judge to revise and re-submit.
            The previous score snapshot and reopen reason are preserved in the audit log, and this evaluation is excluded from rankings until re-submitted.
          </Alert>
          {reopenError && <Alert variant="error">{reopenError}</Alert>}
          <Field label="Reason for Reopening" hint="Required audit reason">
            <textarea
              rows={3}
              required
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              className={inputClass}
              placeholder="e.g. Judge requested correction for Innovation criterion marks after demonstration verification."
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={reopening}
              onClick={() => setReopenTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={reopening}>
              {reopening ? 'Reopening...' : 'Confirm Reopen'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
};
