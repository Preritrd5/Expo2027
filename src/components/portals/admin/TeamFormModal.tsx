import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { Room } from '../../../shared/types.ts';
import { Alert, Badge, Button, ConfirmDialog, Field, Modal, inputClass, selectClass } from '../../ui/Primitives.tsx';
import { validateAdminTeamDraft, type MemberDraft } from './adminUtils.ts';

let draftSeq = 1;
const createEmptyMember = (isLeader = false): MemberDraft => ({
  _uid: `draft_${draftSeq++}`,
  studentCode: '',
  fullName: '',
  email: '',
  phone: '',
  isLeader,
});

interface TeamFormState {
  teamName: string;
  projectTitle: string;
  projectDescription: string;
  department: string;
  section: string;
  subject: string;
  className: string;
  roomNo: string;
  members: MemberDraft[];
}

const initialFormState = (): TeamFormState => ({
  teamName: '',
  projectTitle: '',
  projectDescription: '',
  department: 'CSE',
  section: 'A',
  subject: 'Project Expo',
  className: '6th Sem CSE-A',
  roomNo: '',
  members: [createEmptyMember(true), createEmptyMember(false)],
});

export const TeamFormModal: React.FC<{
  open: boolean;
  onClose: () => void;
  rooms: Room[];
  busy: boolean;
  onCreate: (payload: {
    teamName: string;
    projectTitle: string;
    projectDescription: string;
    department: string;
    section: string;
    subject: string;
    className: string;
    roomNo: string;
    members: Array<Omit<MemberDraft, '_uid'>>;
  }) => Promise<boolean>;
}> = ({ open, onClose, rooms, busy, onCreate }) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState<TeamFormState>(() => initialFormState());
  const [error, setError] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
      setStep(1);
    }
  }, [open]);

  const isDirty =
    form.teamName.trim() !== '' ||
    form.projectTitle.trim() !== '' ||
    form.projectDescription.trim() !== '' ||
    form.roomNo.trim() !== '' ||
    form.members.some(
      (m) => m.studentCode.trim() !== '' || m.fullName.trim() !== '' || m.email.trim() !== '',
    );

  const requestClose = () => {
    if (busy) return;
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  };

  const handleConfirmDiscard = () => {
    setDiscardOpen(false);
    setForm(initialFormState());
    setError(null);
    onClose();
  };

  const handleNextFromStep1 = () => {
    const res = validateAdminTeamDraft(form, form.members);
    if (res.step1Error) {
      setError(res.step1Error);
      return;
    }
    setError(null);
    setStep(2);
  };

  const handleNextFromStep2 = () => {
    const res = validateAdminTeamDraft(form, form.members);
    if (res.step2Error) {
      setError(res.step2Error);
      return;
    }
    setError(null);
    setStep(3);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateAdminTeamDraft(form, form.members);
    if (!res.valid) {
      setError(res.step1Error || res.step2Error || 'Please complete all required fields.');
      return;
    }
    setError(null);
    const ok = await onCreate({
      teamName: form.teamName.trim(),
      projectTitle: form.projectTitle.trim(),
      projectDescription: form.projectDescription.trim(),
      department: form.department.trim(),
      section: form.section.trim(),
      subject: form.subject.trim(),
      className: form.className.trim(),
      roomNo: form.roomNo.trim(),
      members: res.validMembers,
    });
    if (ok) {
      setForm(initialFormState());
      setStep(1);
    }
  };

  const validation = validateAdminTeamDraft(form, form.members);
  const selectedLeader =
    validation.validMembers.find((m) => m.isLeader) ?? validation.validMembers[0];

  return (
    <>
      <Modal
        open={open}
        onClose={requestClose}
        title="Register New Team"
        subtitle="Create a team record with project details, optional room placement, and member accounts."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Step Indicator */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { num: 1 as const, label: '1. Team & Project' },
              { num: 2 as const, label: '2. Members' },
              { num: 3 as const, label: '3. Review' },
            ].map((s) => {
              const active = step === s.num;
              const completed = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => {
                    if (s.num < step) {
                      setError(null);
                      setStep(s.num);
                    }
                  }}
                  disabled={s.num > step}
                  className={`px-3 py-2 rounded-[var(--radius-sm)] border text-xs font-medium text-left transition-colors ${
                    active
                      ? 'theme-accent-soft border cursor-default'
                      : completed
                        ? 'theme-canvas-subtle border-[var(--border-default)] text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-interactive)]'
                        : 'theme-canvas-subtle border-[var(--border-subtle)] text-[var(--text-subtle)] cursor-not-allowed'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {completed && <CheckCircle2 className="w-3.5 h-3.5 theme-accent-text shrink-0" />}
                    <span className="truncate">{s.label}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {error && <Alert variant="error">{error}</Alert>}

          {step === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Team Name">
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={form.teamName}
                  onChange={(e) => setForm({ ...form, teamName: e.target.value })}
                  className={inputClass}
                  placeholder="e.g. Quantum Spark"
                />
              </Field>
              <Field label="Project Title">
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={form.projectTitle}
                  onChange={(e) => setForm({ ...form, projectTitle: e.target.value })}
                  className={inputClass}
                  placeholder="e.g. Smart Energy Grid"
                />
              </Field>
              <Field label="Department">
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  className={inputClass}
                  placeholder="CSE"
                />
              </Field>
              <Field label="Section">
                <input
                  type="text"
                  required
                  maxLength={20}
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value })}
                  className={inputClass}
                  placeholder="A"
                />
              </Field>
              <Field label="Subject">
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  className={inputClass}
                  placeholder="Embedded Systems"
                />
              </Field>
              <Field label="Class">
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={form.className}
                  onChange={(e) => setForm({ ...form, className: e.target.value })}
                  className={inputClass}
                  placeholder="6th Sem CSE-A"
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Assigned Room" hint="Optional">
                  <select
                    value={form.roomNo}
                    onChange={(e) => setForm({ ...form, roomNo: e.target.value })}
                    className={`${selectClass} w-full`}
                  >
                    <option value="">Unassigned</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.roomNo}>
                        {r.roomNo} ({r.building}, {r.floor})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Project Summary" hint="Optional · max 1,200 chars">
                  <textarea
                    rows={2}
                    maxLength={1200}
                    value={form.projectDescription}
                    onChange={(e) => setForm({ ...form, projectDescription: e.target.value })}
                    className={inputClass}
                    placeholder="Concise summary of the prototype and problem solved"
                  />
                </Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="type-card-title text-sm">Team Members ({form.members.length}/8)</h4>
                  <p className="type-caption">
                    Blank extra rows are ignored automatically. Select one team leader.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={form.members.length >= 8}
                  onClick={() =>
                    form.members.length < 8 &&
                    setForm({ ...form, members: [...form.members, createEmptyMember(false)] })
                  }
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Member
                </Button>
              </div>

              <div className="space-y-2.5">
                {form.members.map((m, idx) => (
                  <div
                    key={m._uid}
                    className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono font-semibold text-[var(--text-secondary)]">
                        Member #{idx + 1}
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">
                          <input
                            type="radio"
                            name="adminTeamLeaderIdx"
                            checked={m.isLeader}
                            onChange={() =>
                              setForm({
                                ...form,
                                members: form.members.map((x, i) => ({ ...x, isLeader: i === idx })),
                              })
                            }
                            className="accent-[var(--accent)]"
                          />
                          Team Leader
                        </label>
                        {form.members.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove member ${idx + 1}`}
                            onClick={() => {
                              const remaining = form.members.filter((_, i) => i !== idx);
                              if (remaining.length > 0 && !remaining.some((r) => r.isLeader)) {
                                remaining[0] = { ...remaining[0], isLeader: true };
                              }
                              setForm({ ...form, members: remaining });
                            }}
                            className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-[var(--radius-xs)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <input
                        className={inputClass}
                        placeholder="USN / ID"
                        aria-label={`Member ${idx + 1} USN`}
                        value={m.studentCode}
                        onChange={(e) => {
                          const next = [...form.members];
                          next[idx] = { ...next[idx], studentCode: e.target.value };
                          setForm({ ...form, members: next });
                        }}
                      />
                      <input
                        className={inputClass}
                        placeholder="Full Name"
                        aria-label={`Member ${idx + 1} Full Name`}
                        value={m.fullName}
                        onChange={(e) => {
                          const next = [...form.members];
                          next[idx] = { ...next[idx], fullName: e.target.value };
                          setForm({ ...form, members: next });
                        }}
                      />
                      <input
                        type="email"
                        className={inputClass}
                        placeholder="Email"
                        aria-label={`Member ${idx + 1} Email`}
                        value={m.email}
                        onChange={(e) => {
                          const next = [...form.members];
                          next[idx] = { ...next[idx], email: e.target.value };
                          setForm({ ...form, members: next });
                        }}
                      />
                      <input
                        className={inputClass}
                        placeholder="Phone"
                        aria-label={`Member ${idx + 1} Phone`}
                        value={m.phone}
                        onChange={(e) => {
                          const next = [...form.members];
                          next[idx] = { ...next[idx], phone: e.target.value };
                          setForm({ ...form, members: next });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-base font-bold text-[var(--text-primary)]">{form.teamName}</p>
                    <p className="text-sm text-[var(--text-secondary)]">{form.projectTitle}</p>
                  </div>
                  <Badge variant="accent" className="font-mono">
                    {form.roomNo || 'Unassigned Room'}
                  </Badge>
                </div>
                {form.projectDescription.trim() && (
                  <p className="type-caption">{form.projectDescription.trim()}</p>
                )}
                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                  <span>
                    Dept: <strong className="text-[var(--text-primary)]">{form.department.toUpperCase()}</strong>
                  </span>
                  <span>
                    Section: <strong className="text-[var(--text-primary)]">{form.section.toUpperCase()}</strong>
                  </span>
                  <span>
                    Class: <strong className="text-[var(--text-primary)]">{form.className}</strong>
                  </span>
                  <span>
                    Subject: <strong className="text-[var(--text-primary)]">{form.subject}</strong>
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Members to Register ({validation.validMembers.length})
                  </span>
                  {selectedLeader && (
                    <span className="text-[var(--text-muted)]">
                      Team Leader: <strong className="text-[var(--text-primary)]">{selectedLeader.fullName}</strong>
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {validation.validMembers.map((m) => (
                    <div
                      key={m.studentCode}
                      className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {m.fullName}
                        </p>
                        <p className="type-mono-id text-[var(--text-muted)] truncate">
                          {m.studentCode} · {m.email}
                        </p>
                      </div>
                      {m.isLeader && <Badge variant="accent">Leader</Badge>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={requestClose} disabled={busy}>
              Cancel
            </Button>

            <div className="flex items-center gap-2">
              {step > 1 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setError(null);
                    setStep((prev) => (prev === 3 ? 2 : 1));
                  }}
                  disabled={busy}
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  Back
                </Button>
              )}
              {step === 1 && (
                <Button variant="primary" onClick={handleNextFromStep1}>
                  Next: Members
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              )}
              {step === 2 && (
                <Button variant="primary" onClick={handleNextFromStep2}>
                  Next: Review
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              )}
              {step === 3 && (
                <Button type="submit" variant="primary" loading={busy}>
                  {busy ? 'Creating Team...' : 'Create Team'}
                </Button>
              )}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        onConfirm={handleConfirmDiscard}
        title="Discard new team draft?"
        description="You have unsaved team and member details. Closing now will clear this draft."
        confirmLabel="Discard Draft"
      />
    </>
  );
};
