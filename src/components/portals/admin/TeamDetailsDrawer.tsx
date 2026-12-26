import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit2,
  KeyRound,
  MapPin,
  Plus,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Modal, inputClass } from '../../ui/Primitives.tsx';
import type { TeamMember } from '../../../shared/types.ts';
import { getAccountStatusDisplay, type AdminTeam } from './adminUtils.ts';

export const TeamDetailsDrawer: React.FC<{
  team: AdminTeam | null;
  onClose: () => void;
  onEdit: (team: AdminTeam) => void;
  onViewQr: (team: AdminTeam) => void;
  onToggleCertificate: (team: AdminTeam) => void;
  onRequestDelete: (team: AdminTeam) => void;
  onChangeLeader: (team: AdminTeam, memberId: string) => Promise<void>;
  onToggleLeaderAccess: (team: AdminTeam, enabled: boolean) => Promise<void>;
  onAddMember?: (
    team: AdminTeam,
    draft: { studentCode: string; fullName: string; email: string; phone: string },
  ) => Promise<boolean>;
  onUpdateMember?: (
    team: AdminTeam,
    memberId: string,
    patch: { studentCode: string; fullName: string; email: string; phone: string },
  ) => Promise<boolean>;
  onRemoveMember?: (team: AdminTeam, memberId: string) => Promise<boolean>;
  togglingCert: boolean;
}> = ({
  team,
  onClose,
  onEdit,
  onViewQr,
  onToggleCertificate,
  onRequestDelete,
  onChangeLeader,
  onToggleLeaderAccess,
  onAddMember,
  onUpdateMember,
  onRemoveMember,
  togglingCert,
}) => {
  const [selectedLeaderId, setSelectedLeaderId] = useState('');
  const [leaderActionBusy, setLeaderActionBusy] = useState<
    'change' | 'access' | null
  >(null);
  const [addingMember, setAddingMember] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberForm, setMemberForm] = useState({
    studentCode: '',
    fullName: '',
    email: '',
    phone: '',
  });

  useEffect(() => {
    if (team) {
      const currentLeader = team.members.find((m) => m.isLeader);
      setSelectedLeaderId(currentLeader?.id ?? team.leaderId ?? '');
      setLeaderActionBusy(null);
      setAddingMember(false);
      setEditingMemberId(null);
      setMemberBusy(false);
      setMemberForm({ studentCode: '', fullName: '', email: '', phone: '' });
    }
  }, [team?.id]);

  const currentLeader = team?.members.find((m) => m.isLeader);
  const invBadge = team
    ? getAccountStatusDisplay(team.leaderAccountStatus, team.studentAccessDisabled)
    : null;
  const isDisabled =
    Boolean(team?.studentAccessDisabled) || team?.leaderAccountStatus === 'disabled';

  return (
    <Modal
      open={Boolean(team)}
      onClose={onClose}
      title={team?.teamName ?? 'Team Details'}
      subtitle={
        team
          ? `${team.teamCode}${team.externalTeamId && team.externalTeamId !== team.teamCode ? ` (${team.externalTeamId})` : ''} · ${team.department} Section ${team.section}`
          : undefined
      }
      maxWidth="max-w-2xl"
    >
      {team && (
        <div className="space-y-5">
          {/* Status & Summary Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={team.roomNo ? 'accent' : 'warning'} className="font-mono">
              <MapPin className="w-3 h-3" aria-hidden="true" />
              {team.roomNo ? `Room ${team.roomNo}` : 'Unassigned Room'}
            </Badge>
            <Badge
              variant={
                team.presentCount === team.members.length && team.members.length > 0
                  ? 'success'
                  : 'neutral'
              }
            >
              <Users className="w-3 h-3" aria-hidden="true" />
              {team.presentCount}/{team.members.length} Present
            </Badge>
            <Badge variant={team.evalCount > 0 ? 'info' : 'neutral'}>
              {team.evalCount > 0
                ? `Evaluated (${team.avgScore ?? 0} avg · ${team.evalCount} judge${team.evalCount === 1 ? '' : 's'})`
                : 'Awaiting Evaluation'}
            </Badge>
            <Badge variant={team.certificateApproved ? 'success' : 'neutral'}>
              <Award className="w-3 h-3" aria-hidden="true" />
              {team.certificateApproved ? 'Certificate Released' : 'Certificate Pending'}
            </Badge>
          </div>

          {/* Project Information */}
          <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[var(--text-subtle)]">
              Project Information
            </p>
            <p className="text-base font-semibold text-[var(--text-primary)]">{team.projectTitle}</p>
            <p className="type-body-sm">
              {team.projectDescription || 'No project description provided.'}
            </p>
            <div className="pt-2 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div>
                <span className="text-[var(--text-subtle)] block">Department</span>
                <span className="font-medium text-[var(--text-primary)]">{team.department}</span>
              </div>
              <div>
                <span className="text-[var(--text-subtle)] block">Section</span>
                <span className="font-medium text-[var(--text-primary)]">{team.section}</span>
              </div>
              <div>
                <span className="text-[var(--text-subtle)] block">Class</span>
                <span className="font-medium text-[var(--text-primary)]">{team.className}</span>
              </div>
              <div>
                <span className="text-[var(--text-subtle)] block">Subject</span>
                <span className="font-medium text-[var(--text-primary)]">{team.subject}</span>
              </div>
            </div>
          </div>

          {/* Team-Leader-Only Student Portal Access & Replacement */}
          <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 theme-accent-text shrink-0" aria-hidden="true" />
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  Student Portal Access (Leader Only)
                </p>
              </div>
              {invBadge && <Badge variant={invBadge.variant}>{invBadge.label}</Badge>}
            </div>

            <p className="text-xs text-[var(--text-muted)]">
              Designated Leader: <strong className="text-[var(--text-primary)]">{currentLeader?.fullName ?? '—'}</strong>{' '}
              ({currentLeader?.email ?? '—'}). Only the designated leader can create a Student Portal
              account at <span className="font-mono">/student/signup</span>.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                variant={isDisabled ? 'primary' : 'outline'}
                loading={leaderActionBusy === 'access'}
                disabled={leaderActionBusy !== null}
                onClick={() => {
                  setLeaderActionBusy('access');
                  void onToggleLeaderAccess(team, Boolean(isDisabled)).finally(() =>
                    setLeaderActionBusy(null),
                  );
                }}
              >
                {isDisabled ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Enable Leader Access
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    Disable Leader Access
                  </>
                )}
              </Button>
            </div>

            {team.members.length > 1 && (
              <div className="pt-2.5 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center gap-2">
                <label
                  htmlFor="drawer-change-leader"
                  className="text-xs font-medium text-[var(--text-secondary)] shrink-0"
                >
                  Change Team Leader:
                </label>
                <select
                  id="drawer-change-leader"
                  value={selectedLeaderId}
                  disabled={leaderActionBusy !== null}
                  onChange={(e) => setSelectedLeaderId(e.target.value)}
                  className="flex-1 min-w-0 w-full sm:w-auto min-h-[38px] rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-default)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                >
                  {team.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} ({m.studentCode}){m.isLeader ? ' — Current Leader' : ''}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={leaderActionBusy === 'change'}
                  disabled={
                    leaderActionBusy !== null ||
                    !selectedLeaderId ||
                    selectedLeaderId === currentLeader?.id
                  }
                  onClick={() => {
                    if (!selectedLeaderId || selectedLeaderId === currentLeader?.id) return;
                    setLeaderActionBusy('change');
                    void onChangeLeader(team, selectedLeaderId).finally(() =>
                      setLeaderActionBusy(null),
                    );
                  }}
                >
                  Assign Leader
                </Button>
              </div>
            )}
          </div>

          {/* Team Members */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="type-card-title text-sm">Team Members ({team.members.length}/8)</h4>
              <div className="flex items-center gap-2">
                <span className="type-caption">Leader: {team.leaderName || '—'}</span>
                {onAddMember && team.members.length < 8 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={memberBusy}
                    onClick={() => {
                      setEditingMemberId(null);
                      setMemberForm({ studentCode: '', fullName: '', email: '', phone: '' });
                      setAddingMember((v) => !v);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    {addingMember ? 'Cancel' : 'Add Participant'}
                  </Button>
                )}
              </div>
            </div>

            {addingMember && onAddMember && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (memberBusy) return;
                  setMemberBusy(true);
                  const ok = await onAddMember(team, memberForm);
                  setMemberBusy(false);
                  if (ok) {
                    setAddingMember(false);
                    setMemberForm({ studentCode: '', fullName: '', email: '', phone: '' });
                  }
                }}
                className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={memberForm.studentCode}
                    onChange={(e) => setMemberForm({ ...memberForm, studentCode: e.target.value })}
                    placeholder="SRN / Student ID"
                    aria-label="New participant SRN"
                    className={inputClass}
                  />
                  <input
                    required
                    value={memberForm.fullName}
                    onChange={(e) => setMemberForm({ ...memberForm, fullName: e.target.value })}
                    placeholder="Full Name"
                    aria-label="New participant full name"
                    className={inputClass}
                  />
                  <input
                    type="email"
                    required
                    value={memberForm.email}
                    onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                    placeholder="Email Address"
                    aria-label="New participant email"
                    className={inputClass}
                  />
                  <input
                    value={memberForm.phone}
                    onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })}
                    placeholder="Phone (optional)"
                    aria-label="New participant phone"
                    className={inputClass}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={memberBusy}
                    onClick={() => setAddingMember(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" variant="primary" loading={memberBusy}>
                    Save Participant
                  </Button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              {team.members.map((m: TeamMember) => (
                <div
                  key={m.id}
                  className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2"
                >
                  {editingMemberId === m.id && onUpdateMember ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (memberBusy) return;
                        setMemberBusy(true);
                        const ok = await onUpdateMember(team, m.id, memberForm);
                        setMemberBusy(false);
                        if (ok) setEditingMemberId(null);
                      }}
                      className="space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          required
                          value={memberForm.studentCode}
                          onChange={(e) => setMemberForm({ ...memberForm, studentCode: e.target.value })}
                          aria-label={`Edit ${m.fullName} SRN`}
                          className={inputClass}
                        />
                        <input
                          required
                          value={memberForm.fullName}
                          onChange={(e) => setMemberForm({ ...memberForm, fullName: e.target.value })}
                          aria-label={`Edit ${m.fullName} name`}
                          className={inputClass}
                        />
                        <input
                          type="email"
                          required
                          value={memberForm.email}
                          onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                          aria-label={`Edit ${m.fullName} email`}
                          className={inputClass}
                        />
                        <input
                          value={memberForm.phone}
                          onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })}
                          aria-label={`Edit ${m.fullName} phone`}
                          placeholder="Phone"
                          className={inputClass}
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={memberBusy}
                          onClick={() => setEditingMemberId(null)}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="sm" variant="primary" loading={memberBusy}>
                          Save Member
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-[var(--text-primary)]">
                            {m.fullName}
                          </span>
                          <Badge variant={m.isLeader ? 'accent' : 'neutral'}>
                            {m.isLeader ? 'Leader · Portal Access' : 'Participant'}
                          </Badge>
                        </div>
                        <p className="type-mono-id text-[var(--text-muted)] truncate">
                          {m.studentCode} · {m.email}
                          {m.phone ? ` · ${m.phone}` : ''}
                        </p>
                        {m.present && (m.markedAt || m.markedBy) && (
                          <p className="text-[11px] text-[var(--text-subtle)]">
                            Checked in
                            {m.markedAt
                              ? ` at ${new Date(m.markedAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}`
                              : ''}
                            {m.markedBy ? ` by ${m.markedBy}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {m.present ? (
                          <Badge variant="success">
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Present
                          </Badge>
                        ) : (
                          <Badge variant="neutral">
                            <XCircle className="w-3 h-3" aria-hidden="true" />
                            Pending
                          </Badge>
                        )}
                        {onUpdateMember && (
                          <button
                            type="button"
                            disabled={memberBusy}
                            aria-label={`Edit participant ${m.fullName}`}
                            title="Edit participant"
                            onClick={() => {
                              setAddingMember(false);
                              setEditingMemberId(m.id);
                              setMemberForm({
                                studentCode: m.studentCode,
                                fullName: m.fullName,
                                email: m.email,
                                phone: m.phone || '',
                              });
                            }}
                            className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {onRemoveMember && !m.isLeader && !m.present && team.members.length > 1 && (
                          <button
                            type="button"
                            disabled={memberBusy}
                            aria-label={`Remove participant ${m.fullName}`}
                            title="Remove participant"
                            onClick={async () => {
                              setMemberBusy(true);
                              await onRemoveMember(team, m.id);
                              setMemberBusy(false);
                            }}
                            className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  onClose();
                  onEdit(team);
                }}
              >
                <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                Edit Team
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  onClose();
                  onViewQr(team);
                }}
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                View QR Codes
              </Button>
              <Button
                size="sm"
                variant={team.certificateApproved ? 'outline' : 'primary'}
                loading={togglingCert}
                onClick={() => onToggleCertificate(team)}
              >
                <Award className="w-3.5 h-3.5" aria-hidden="true" />
                {team.certificateApproved ? 'Withhold Certificate' : 'Release Certificate'}
              </Button>
            </div>

            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                onClose();
                onRequestDelete(team);
              }}
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Delete Team
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
