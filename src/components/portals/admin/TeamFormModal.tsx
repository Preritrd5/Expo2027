import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Edit2, Plus, Trash2 } from 'lucide-react';
import {
  createDefaultAcademicConfig,
  formatAcademicYearLabel,
  getActiveSubjectsForDepartmentSemester,
  resolveAcademicSelection,
  type AcademicConfigState,
} from '../../../shared/academicConfig.ts';
import { Alert, Badge, Button, ConfirmDialog, Field, Modal, inputClass } from '../../ui/Primitives.tsx';
import {
  AcademicSelectorFields,
  EMPTY_ACADEMIC_FORM_VALUES,
  SearchableRoomSelect,
} from './AcademicFields.tsx';
import { validateAdminTeamDraft, type AdminRoom, type MemberDraft } from './adminUtils.ts';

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
  academicYear: number;
  semester: number;
  section: string;
  subjectCode: string;
  subject: string;
  className: string;
  roomNo: string;
  members: MemberDraft[];
}

const initialFormState = (): TeamFormState => ({
  teamName: '',
  projectTitle: '',
  projectDescription: '',
  ...EMPTY_ACADEMIC_FORM_VALUES,
  members: [createEmptyMember(true), createEmptyMember(false)],
});

export const TeamFormModal: React.FC<{
  open: boolean;
  onClose: () => void;
  rooms: AdminRoom[];
  academicConfig?: AcademicConfigState;
  busy: boolean;
  onCreate: (payload: {
    teamName: string;
    projectTitle: string;
    projectDescription: string;
    department: string;
    academicYear: number;
    semester: number;
    section: string;
    subject: string;
    subjectCode: string;
    className: string;
    roomNo: string;
    members: Array<Omit<MemberDraft, '_uid'>>;
  }) => Promise<boolean>;
}> = ({ open, onClose, rooms, academicConfig, busy, onCreate }) => {
  const cfg = useMemo(
    () => academicConfig ?? createDefaultAcademicConfig(),
    [academicConfig],
  );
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

  const subjectsForDeptSem = useMemo(
    () =>
      form.department && form.semester > 0
        ? getActiveSubjectsForDepartmentSemester(cfg, form.department, form.semester)
        : [],
    [cfg, form.department, form.semester],
  );

  const isDirty =
    form.teamName.trim() !== '' ||
    form.projectTitle.trim() !== '' ||
    form.projectDescription.trim() !== '' ||
    form.department !== '' ||
    form.academicYear > 0 ||
    form.semester > 0 ||
    form.subjectCode !== '' ||
    form.section.trim() !== '' ||
    form.roomNo.trim() !== '' ||
    form.members.some(
      (m) =>
        m.studentCode.trim() !== '' ||
        m.fullName.trim() !== '' ||
        m.email.trim() !== '' ||
        m.phone.trim() !== '',
    );

  const requestClose = () => {
    if (busy) return;
    if (isDirty) {
      setDiscardOpen(true);
      return;
    }
    setForm(initialFormState());
    onClose();
  };

  const handleConfirmDiscard = () => {
    setDiscardOpen(false);
    setForm(initialFormState());
    setError(null);
    setStep(1);
    onClose();
  };

  const validateStep1 = (): string | null => {
    const res = validateAdminTeamDraft(form, form.members);
    if (res.step1Error) return res.step1Error;
    if (!form.department || form.academicYear <= 0 || form.semester <= 0 || !form.subjectCode) {
      return 'Select a valid Department, Academic Year, Semester, and Subject.';
    }
    if (subjectsForDeptSem.length === 0) {
      return `No active subjects are configured for ${form.department} Semester ${form.semester}.`;
    }
    const academicCheck = resolveAcademicSelection(cfg, {
      department: form.department,
      academicYear: form.academicYear,
      semester: form.semester,
      subjectCode: form.subjectCode,
      subject: form.subject,
      requireActive: true,
    });
    if (!academicCheck.valid) {
      return academicCheck.error || 'Selected academic combination is invalid.';
    }
    return null;
  };

  const handleNextFromStep1 = () => {
    const stepErr = validateStep1();
    if (stepErr) {
      setError(stepErr);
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
    if (busy) return;
    const step1Err = validateStep1();
    if (step1Err) {
      setError(step1Err);
      return;
    }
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
      department: form.department.trim().toUpperCase(),
      academicYear: form.academicYear,
      semester: form.semester,
      section: form.section.trim().toUpperCase(),
      subject: form.subject.trim(),
      subjectCode: form.subjectCode.trim().toUpperCase(),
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
          <div className="grid grid-cols-3 gap-2.5">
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
                  className={`px-3.5 py-2.5 rounded-[var(--radius-sm)] border text-xs font-medium text-left transition-colors ${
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Row 1 */}
              <Field label="Team Name" required>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={form.teamName}
                  onChange={(e) => setForm((prev) => ({ ...prev, teamName: e.target.value }))}
                  className={inputClass}
                  placeholder="e.g. Quantum Spark"
                />
              </Field>
              <Field label="Project Title" required>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={form.projectTitle}
                  onChange={(e) => setForm((prev) => ({ ...prev, projectTitle: e.target.value }))}
                  className={inputClass}
                  placeholder="e.g. Smart Energy Grid"
                />
              </Field>

              {/* Rows 2, 3, 4 */}
              <AcademicSelectorFields
                config={cfg}
                value={form}
                onChange={(nextAcademic) =>
                  setForm((prev) => ({
                    ...prev,
                    ...nextAcademic,
                  }))
                }
              />

              {/* Row 5 — Full width */}
              <div className="sm:col-span-2">
                <Field
                  label="Assigned Room"
                  hint="Only compatible rooms with available capacity can be selected."
                >
                  <SearchableRoomSelect
                    value={form.roomNo}
                    onChange={(nextRoomNo) =>
                      setForm((prev) => ({ ...prev, roomNo: nextRoomNo }))
                    }
                    rooms={rooms}
                    cohort={{
                      department: form.department,
                      semester: form.semester,
                      subjectCode: form.subjectCode,
                      subject: form.subject,
                    }}
                  />
                </Field>
              </div>

              {/* Row 6 — Full width */}
              <div className="sm:col-span-2">
                <Field label="Project Summary" hint="Optional · max 1,200 chars">
                  <textarea
                    rows={3}
                    maxLength={1200}
                    value={form.projectDescription}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, projectDescription: e.target.value }))
                    }
                    className={`${inputClass} min-h-[88px] resize-y`}
                    placeholder="Concise summary of the prototype and problem solved"
                  />
                </Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                <span>
                  Inherited Academic Cohort:{' '}
                  <strong className="text-[var(--text-heading)]">
                    {form.department} · {formatAcademicYearLabel(form.academicYear)} · Sem{' '}
                    {form.semester} · {form.subjectCode} ({form.subject}) · {form.className}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="type-card-title text-sm">Team Members ({form.members.length}/8)</h4>
                  <p className="type-caption">
                    All members inherit {form.className}. Select exactly one designated Team Leader.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={form.members.length >= 8}
                  onClick={() =>
                    form.members.length < 8 &&
                    setForm((prev) => ({
                      ...prev,
                      members: [...prev.members, createEmptyMember(false)],
                    }))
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
                              setForm((prev) => ({
                                ...prev,
                                members: prev.members.map((x, i) => ({
                                  ...x,
                                  isLeader: i === idx,
                                })),
                              }))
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
                              setForm((prev) => {
                                const remaining = prev.members.filter((_, i) => i !== idx);
                                if (remaining.length > 0 && !remaining.some((r) => r.isLeader)) {
                                  remaining[0] = { ...remaining[0], isLeader: true };
                                }
                                return { ...prev, members: remaining };
                              });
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
                        placeholder="USN / SRN *"
                        aria-label={`Member ${idx + 1} USN`}
                        value={m.studentCode}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => {
                            const next = [...prev.members];
                            next[idx] = { ...next[idx], studentCode: val };
                            return { ...prev, members: next };
                          });
                        }}
                      />
                      <input
                        className={inputClass}
                        placeholder="Full Name *"
                        aria-label={`Member ${idx + 1} Full Name`}
                        value={m.fullName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => {
                            const next = [...prev.members];
                            next[idx] = { ...next[idx], fullName: val };
                            return { ...prev, members: next };
                          });
                        }}
                      />
                      <input
                        type="email"
                        className={inputClass}
                        placeholder="Email *"
                        aria-label={`Member ${idx + 1} Email`}
                        value={m.email}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => {
                            const next = [...prev.members];
                            next[idx] = { ...next[idx], email: val };
                            return { ...prev, members: next };
                          });
                        }}
                      />
                      <input
                        className={inputClass}
                        placeholder="Phone (Optional)"
                        aria-label={`Member ${idx + 1} Phone`}
                        value={m.phone}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => {
                            const next = [...prev.members];
                            next[idx] = { ...next[idx], phone: val };
                            return { ...prev, members: next };
                          });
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
              <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-bold text-[var(--text-heading)]">{form.teamName}</p>
                    <p className="text-sm text-[var(--text-secondary)]">{form.projectTitle}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="accent" className="font-mono">
                      {form.roomNo || 'Unassigned — Allocate Later'}
                    </Badge>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setError(null);
                        setStep(1);
                      }}
                    >
                      <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit Team Details
                    </Button>
                  </div>
                </div>

                {form.projectDescription.trim() && (
                  <p className="type-caption text-[var(--text-secondary)]">
                    {form.projectDescription.trim()}
                  </p>
                )}

                <div className="pt-2.5 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-[var(--text-muted)]">
                  <div>
                    Department:{' '}
                    <strong className="text-[var(--text-primary)]">{form.department}</strong>
                  </div>
                  <div>
                    Academic Year:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {formatAcademicYearLabel(form.academicYear)}
                    </strong>
                  </div>
                  <div>
                    Semester:{' '}
                    <strong className="text-[var(--text-primary)]">Semester {form.semester}</strong>
                  </div>
                  <div>
                    Subject:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {form.subjectCode} — {form.subject}
                    </strong>
                  </div>
                  <div>
                    Section:{' '}
                    <strong className="text-[var(--text-primary)]">{form.section}</strong>
                  </div>
                  <div>
                    Class:{' '}
                    <strong className="text-[var(--text-primary)]">{form.className}</strong>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Members to Register ({validation.validMembers.length})
                    </span>
                    {selectedLeader && (
                      <span className="text-[var(--text-muted)]">
                        Team Leader:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {selectedLeader.fullName}
                        </strong>
                      </span>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setError(null);
                      setStep(2);
                    }}
                  >
                    <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Edit Members
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                        {m.phone && (
                          <p className="text-[11px] text-[var(--text-muted)] truncate">{m.phone}</p>
                        )}
                      </div>
                      <Badge variant={m.isLeader ? 'accent' : 'neutral'}>
                        {m.isLeader ? 'Team Leader' : 'Member'}
                      </Badge>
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
                  {busy ? 'Confirming...' : 'Confirm Registration'}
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
