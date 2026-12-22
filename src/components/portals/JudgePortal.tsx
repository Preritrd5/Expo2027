import React, { useEffect, useState } from 'react';
import { ClipboardEdit, CheckCircle2, MapPin } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { Evaluation, EvaluationCriterion, Judge, Team } from '../../shared/types.ts';
import { Modal, Field, inputClass, buttonPrimary, buttonSecondary, SkeletonRows } from '../ui/Primitives.tsx';

interface AllocatedTeam extends Team {
  leaderName: string;
  memberCount: number;
  presentCount: number;
  evaluation: Evaluation | null;
}

export const JudgePortal: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [judge, setJudge] = useState<Judge | null>(null);
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>([]);
  const [teams, setTeams] = useState<AllocatedTeam[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTeam, setActiveTeam] = useState<AllocatedTeam | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comments, setComments] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        judge: Judge | null;
        criteria: EvaluationCriterion[];
        teams: AllocatedTeam[];
      }>('/api/judge/teams');
      setJudge(res.judge);
      setCriteria(res.criteria);
      setTeams(res.teams);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load assigned teams');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openEval = (t: AllocatedTeam) => {
    const initial: Record<string, number> = {};
    for (const c of criteria) {
      initial[c.id] = t.evaluation?.scores[c.id] ?? 0;
    }
    setScores(initial);
    setComments(t.evaluation?.comments ?? '');
    setActiveTeam(t);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) return;
    try {
      await apiFetch('/api/judge/evaluations', {
        method: 'POST',
        body: JSON.stringify({ teamId: activeTeam.id, scores, comments }),
      });
      onToast('success', `Marks saved for ${activeTeam.teamName}.`);
      setActiveTeam(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not save marks');
    }
  };

  const total = criteria.reduce((s, c) => s + (Number(scores[c.id]) || 0), 0);
  const maxTotal = criteria.reduce((s, c) => s + c.maxMarks, 0);

  if (loading) return <SkeletonRows count={5} />;

  return (
    <div className="space-y-6">
      <div className="rounded-xl theme-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs theme-accent-text font-medium">Judge Evaluation Panel</p>
          <h2 className="text-2xl font-bold text-white mt-0.5">{judge?.fullName || 'Judge'}</h2>
          <p className="text-xs text-slate-400 mt-1">
            Allocated Rooms:{' '}
            <span className="font-mono text-white">
              {judge?.assignedRooms.length ? judge.assignedRooms.join(', ') : 'None assigned yet'}
            </span>
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-2xl font-mono font-semibold text-white tabular-nums">
            {teams.filter((t) => t.evaluation).length} / {teams.length}
          </p>
          <p className="text-xs text-slate-400">Teams evaluated</p>
        </div>
      </div>

      {teams.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.12] p-12 text-center">
          <p className="text-sm font-medium text-white">No teams allocated to your room yet</p>
          <p className="text-xs text-slate-400 mt-1">
            Ask the Admin to assign your room number or teams so they appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {teams.map((t) => (
            <div key={t.id} className="rounded-xl theme-surface p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-mono theme-accent-text">{t.teamCode}</span>
                  <span className="inline-flex items-center gap-1 font-mono text-slate-300">
                    <MapPin className="w-3.5 h-3.5" />
                    Room {t.roomNo || 'N/A'}
                  </span>
                </div>
                <h3 className="text-lg font-semibold text-white">{t.teamName}</h3>
                <p className="text-sm text-slate-300 mt-0.5">{t.projectTitle}</p>
                <p className="text-xs text-slate-500 mt-2">
                  {t.department} · Sec {t.section} · {t.subject} · {t.className}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Leader: {t.leaderName} · Attendance: {t.presentCount}/{t.memberCount}
                </p>
              </div>

              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] text-slate-500">Your Marks</p>
                  <p className="text-lg font-mono font-semibold text-white tabular-nums">
                    {t.evaluation ? `${t.evaluation.totalScore} / ${t.evaluation.maxTotal}` : 'Not scored'}
                  </p>
                </div>
                <button type="button" onClick={() => openEval(t)} className={`${buttonPrimary} text-xs py-2 px-3`}>
                  {t.evaluation ? <ClipboardEdit className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {t.evaluation ? 'Edit Marks' : 'Enter Marks'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(activeTeam)}
        onClose={() => setActiveTeam(null)}
        title={activeTeam ? `Evaluate — ${activeTeam.teamName}` : 'Evaluate'}
        subtitle={activeTeam ? `${activeTeam.teamCode} · Room ${activeTeam.roomNo} · ${activeTeam.projectTitle}` : ''}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {criteria.map((c) => (
              <div key={c.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-white">{c.name}</p>
                  <p className="text-xs text-slate-500">{c.description}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={0}
                    max={c.maxMarks}
                    required
                    value={scores[c.id] ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(c.maxMarks, Number(e.target.value) || 0));
                      setScores((p) => ({ ...p, [c.id]: val }));
                    }}
                    className={`${inputClass} w-20 text-right font-mono tabular-nums py-1.5`}
                  />
                  <span className="text-xs font-mono text-slate-400 w-10">/ {c.maxMarks}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-slate-400">Total Marks</span>
            <span className="text-2xl font-mono font-semibold theme-accent-text tabular-nums">
              {total} / {maxTotal}
            </span>
          </div>

          <Field label="Judge Feedback / Remarks">
            <textarea
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Write brief feedback on strengths and improvements."
              className={inputClass}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setActiveTeam(null)} className={buttonSecondary}>Cancel</button>
            <button type="submit" className={buttonPrimary}>Save Marks</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
