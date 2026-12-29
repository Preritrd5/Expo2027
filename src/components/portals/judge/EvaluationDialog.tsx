import React, { useEffect, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import type { Evaluation, EvaluationCriterion, Team } from '../../../shared/types.ts';
import {
  Alert,
  AnimatedNumber,
  Badge,
  Button,
  Modal,
  ProgressBar,
  inputClass,
} from '../../ui/Primitives.tsx';
import { CubeLoader } from '../../ui/loaders/index.ts';
import { computeLiveEvaluationSummary } from '../portalUtils.ts';

export interface TeamMemberSummary {
  id: string;
  studentCode: string;
  fullName: string;
  department: string;
  section: string;
  isLeader: boolean;
  present: boolean;
}

export interface AllocatedTeam extends Team {
  leaderName: string;
  memberCount: number;
  presentCount: number;
  membersSummary?: TeamMemberSummary[];
  criteria?: EvaluationCriterion[];
  evaluationStatus?: 'pending' | 'draft' | 'submitted';
  evaluation: Evaluation | null;
}

export const EvaluationDialog: React.FC<{
  team: AllocatedTeam | null;
  criteria: EvaluationCriterion[];
  saving: boolean;
  submitError: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    teamId: string;
    scores: Record<string, number>;
    comments: string;
  }) => Promise<void>;
}> = ({ team, criteria, saving, submitError, onClose, onSubmit }) => {
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [comments, setComments] = useState('');
  const [initialScores, setInitialScores] = useState<Record<string, string>>({});
  const [initialComments, setInitialComments] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [discardPrompt, setDiscardPrompt] = useState(false);

  useEffect(() => {
    if (!team) {
      setDiscardPrompt(false);
      setSubmittedOnce(false);
      setTouched({});
      return;
    }
    const init: Record<string, string> = {};
    for (const c of criteria) {
      const saved = team.evaluation?.scores[c.id];
      init[c.id] = saved !== undefined ? String(saved) : '';
    }
    const initComments = team.evaluation?.comments ?? '';
    setDraftScores(init);
    setInitialScores(init);
    setComments(initComments);
    setInitialComments(initComments);
    setTouched({});
    setSubmittedOnce(false);
    setDiscardPrompt(false);
  }, [team, criteria]);

  const summary = useMemo(
    () => computeLiveEvaluationSummary(criteria, draftScores),
    [criteria, draftScores],
  );

  const isDirty = useMemo(() => {
    if (!team) return false;
    if (comments.trim() !== initialComments.trim()) return true;
    return criteria.some((c) => (draftScores[c.id] ?? '') !== (initialScores[c.id] ?? ''));
  }, [team, comments, initialComments, criteria, draftScores, initialScores]);

  const requestClose = () => {
    if (saving) return;
    if (isDirty) {
      setDiscardPrompt(true);
    } else {
      onClose();
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!team || saving || criteria.length === 0) return;

    setSubmittedOnce(true);
    if (summary.hasErrors || comments.length > 1200) {
      return;
    }

    await onSubmit({
      teamId: team.id,
      scores: summary.cleanScores,
      comments: comments.trim(),
    });
  };

  const isEditing = Boolean(team?.evaluation);

  return (
    <Modal
      open={Boolean(team)}
      onClose={requestClose}
      title={team ? `${isEditing ? 'Edit Evaluation' : 'Evaluate Project'} — ${team.teamName}` : 'Evaluate'}
      subtitle={team ? `${team.teamCode} · ${team.projectTitle}` : undefined}
      maxWidth="max-w-xl"
    >
      {team && (
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          {/* Evaluation Context & Status Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isEditing ? 'success' : 'neutral'}>
                {isEditing ? 'Saved Evaluation' : 'New Evaluation'}
              </Badge>
              <span className="inline-flex items-center gap-1 text-xs font-mono text-[var(--text-secondary)]">
                <MapPin className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                Room {team.roomNo || 'N/A'}
              </span>
            </div>
            <span className="text-[11px] text-[var(--text-subtle)]">
              {team.department} · Sec {team.section}
            </span>
          </div>

          {submitError && <Alert variant="error">{submitError}</Alert>}

          {discardPrompt && (
            <Alert variant="warning">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>You have unsaved evaluation marks. Discard changes?</span>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setDiscardPrompt(false)}
                  >
                    Keep Editing
                  </Button>
                  <Button size="sm" variant="danger" onClick={onClose}>
                    Discard
                  </Button>
                </div>
              </div>
            </Alert>
          )}

          {criteria.length === 0 ? (
            <Alert variant="warning">
              Evaluation criteria are currently unavailable. Contact the Admin to configure scoring
              criteria.
            </Alert>
          ) : (
            <>
              {/* Criteria List */}
              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                {criteria.map((c) => {
                  const raw = draftScores[c.id] ?? '';
                  const err = summary.criterionErrors[c.id];
                  const showErr = Boolean((submittedOnce || touched[c.id]) && err);
                  const inputId = `eval-crit-${c.id}`;
                  const errId = `${inputId}-err`;

                  return (
                    <div key={c.id} className="py-3 space-y-1.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                        <div className="min-w-0">
                          <label
                            htmlFor={inputId}
                            className="text-sm font-medium text-[var(--text-primary)] block"
                          >
                            {c.name}
                          </label>
                          <p className="type-caption">{c.description}</p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                          <input
                            id={inputId}
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={c.maxMarks}
                            step="any"
                            disabled={saving}
                            placeholder="0"
                            aria-invalid={showErr}
                            aria-describedby={showErr ? errId : undefined}
                            value={raw}
                            onChange={(e) =>
                              setDraftScores((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            onBlur={() => setTouched((prev) => ({ ...prev, [c.id]: true }))}
                            className={`${inputClass} w-24 sm:w-20 min-h-[40px] text-right font-mono tabular-nums py-1.5 ${
                              showErr
                                ? 'border-[var(--status-danger-border)] focus:border-[var(--status-danger-text)]'
                                : ''
                            }`}
                          />
                          <span className="text-xs font-mono text-[var(--text-muted)] w-11">
                            / {c.maxMarks}
                          </span>
                        </div>
                      </div>
                      {showErr && (
                        <p
                          id={errId}
                          role="alert"
                          className="text-xs text-[var(--status-danger-text)] text-right"
                        >
                          {err}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Live Evaluation Summary */}
              <div className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] p-4 space-y-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <p className="type-caption">Live Evaluation Total</p>
                    <p className="text-[11px] text-[var(--text-subtle)] tabular-nums">
                      {summary.completedCount} of {criteria.length} criteria entered
                      {summary.remainingCount > 0 ? ` · ${summary.remainingCount} remaining` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-mono font-semibold theme-accent-text tabular-nums">
                      <AnimatedNumber value={summary.totalScore} durationMs={160} /> /{' '}
                      {summary.maxTotal}
                    </span>
                    <p className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                      {summary.percentage}%
                    </p>
                  </div>
                </div>
                <ProgressBar
                  value={summary.totalScore}
                  max={summary.maxTotal}
                  label="Evaluation total percentage"
                />
              </div>

              {/* Judge Feedback */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="judge-eval-comments" className="type-label">
                    Judge Feedback &amp; Remarks{' '}
                    <span className="text-[var(--text-subtle)]">(Optional)</span>
                  </label>
                  <span className="text-[11px] font-mono text-[var(--text-subtle)] tabular-nums">
                    {comments.length}/1200
                  </span>
                </div>
                <textarea
                  id="judge-eval-comments"
                  rows={3}
                  maxLength={1200}
                  disabled={saving}
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder="Provide constructive feedback on the project's strengths and areas for improvement."
                  className={inputClass}
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={requestClose} disabled={saving}>
              Cancel
            </Button>
            {criteria.length > 0 && (
              <Button
                type="submit"
                variant="primary"
                loading={saving}
                loadingIcon={<CubeLoader variant="compact" size={15} />}
                disabled={saving || (submittedOnce && summary.hasErrors)}
              >
                {saving
                  ? isEditing
                    ? 'Updating evaluation...'
                    : 'Submitting evaluation...'
                  : isEditing
                    ? 'Save Changes'
                    : 'Submit Evaluation'}
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
};
