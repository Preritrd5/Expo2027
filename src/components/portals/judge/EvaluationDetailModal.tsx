import React from 'react';
import { CheckCircle2, Clock, History, MapPin, RotateCcw, Users } from 'lucide-react';
import type { EvaluationCriterion } from '../../../shared/types.ts';
import { formatDateTime } from '../portalUtils.ts';
import { Badge, Button, Modal } from '../../ui/Primitives.tsx';
import type { AllocatedTeam } from './EvaluationDialog.tsx';

export const EvaluationDetailModal: React.FC<{
  team: AllocatedTeam | null;
  criteria: EvaluationCriterion[];
  onClose: () => void;
}> = ({ team, criteria, onClose }) => {
  const ev = team?.evaluation ?? null;
  const snapshot =
    ev?.criteriaSnapshot && ev.criteriaSnapshot.length > 0
      ? ev.criteriaSnapshot
      : criteria.map((c) => ({ id: c.id, name: c.name, maxMarks: c.maxMarks }));
  const pct =
    ev && ev.maxTotal > 0
      ? Math.round(((ev.percentage ?? (ev.totalScore / ev.maxTotal) * 100) + Number.EPSILON) * 100) / 100
      : 0;

  return (
    <Modal
      open={Boolean(team && ev)}
      onClose={onClose}
      title={team ? `${team.teamCode} — ${team.projectTitle}` : 'Evaluation Record'}
      subtitle={
        team
          ? `${team.teamName} · ${team.department} · Room ${team.roomNo || 'Unassigned'}`
          : undefined
      }
      maxWidth="max-w-2xl"
    >
      {team && ev && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
            <div>
              <p className="type-overline">Official Submitted Score</p>
              <p className="text-2xl font-bold font-mono text-[var(--text-heading)] mt-1">
                {ev.totalScore} / {ev.maxTotal}
                <span className="text-sm font-semibold theme-accent-text ml-2">({pct}%)</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                Locked Submission
              </Badge>
              {ev.evaluationRound && <Badge variant="neutral">{ev.evaluationRound}</Badge>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
              Room {team.roomNo || 'Unassigned'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
              Lead: {team.leaderName || '—'} ({team.presentCount}/{team.memberCount} present)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
              Submitted: {formatDateTime(ev.submittedAt || ev.updatedAt)}
            </span>
          </div>

          <div>
            <p className="type-overline mb-2.5">Criterion-Wise Breakdown</p>
            <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-default)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-left text-xs text-[var(--text-muted)]">
                    <th className="py-2.5 px-3 font-semibold">Criterion</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Max Marks</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Marks Awarded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {snapshot.map((c) => {
                    const mark = ev.scores?.[c.id];
                    return (
                      <tr key={c.id}>
                        <td className="py-2.5 px-3 text-[var(--text-heading)] font-medium">
                          {c.name}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[var(--text-secondary)]">
                          {c.maxMarks}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--text-heading)]">
                          {mark !== undefined ? mark : '—'}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-[var(--bg-canvas-subtle)] font-semibold">
                    <td className="py-2.5 px-3 text-[var(--text-heading)]">Total</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--text-secondary)]">
                      {ev.maxTotal}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--text-heading)]">
                      {ev.totalScore} ({pct}%)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
              <p className="type-overline mb-1.5">Judge Feedback &amp; Remarks</p>
              <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">
                {ev.comments?.trim() ? ev.comments : 'No general remarks recorded.'}
              </p>
            </div>
            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
              <p className="type-overline mb-1.5">Improvement Suggestions</p>
              <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">
                {ev.suggestions?.trim() ? ev.suggestions : 'No suggestions recorded.'}
              </p>
            </div>
          </div>

          {ev.history && ev.history.length > 0 && (
            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] space-y-2">
              <p className="type-overline inline-flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                Audit Trail ({ev.history.length} previous event{ev.history.length > 1 ? 's' : ''})
              </p>
              <div className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                {ev.history.map((h, idx) => (
                  <div
                    key={`${h.timestamp}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-default)] first:border-t-0 first:pt-0"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <RotateCcw className="w-3 h-3 text-[var(--text-muted)]" aria-hidden="true" />
                      Rev #{h.revision} ({h.action}): {h.totalScore}/{h.maxTotal} ({h.percentage}%)
                      {h.reason ? ` · Reason: ${h.reason}` : ''}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {formatDateTime(h.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-between items-center pt-2 border-t border-[var(--border-default)]">
            <p className="text-xs text-[var(--text-muted)]">
              Submitted evaluations cannot be edited directly. Contact Admin to reopen if correction is required.
            </p>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
