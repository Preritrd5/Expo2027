import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit2,
  KeyRound,
  Mail,
  MapPin,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Modal } from '../../ui/Primitives.tsx';
import { getAccountStatusDisplay, type AdminTeam } from './adminUtils.ts';

export const TeamDetailsDrawer: React.FC<{
  team: AdminTeam | null;
  onClose: () => void;
  onEdit: (team: AdminTeam) => void;
  onViewQr: (team: AdminTeam) => void;
  onToggleCertificate: (team: AdminTeam) => void;
  onRequestDelete: (team: AdminTeam) => void;
  onChangeLeader: (team: AdminTeam, memberId: string) => Promise<void>;
  onResendInvite: (team: AdminTeam) => Promise<void>;
  onToggleLeaderAccess: (team: AdminTeam, enabled: boolean) => Promise<void>;
  onReviewClaim?: (team: AdminTeam, action: 'approve' | 'reject') => Promise<void>;
  togglingCert: boolean;
}> = ({
  team,
  onClose,
  onEdit,
  onViewQr,
  onToggleCertificate,
  onRequestDelete,
  onChangeLeader,
  onResendInvite,
  onToggleLeaderAccess,
  onReviewClaim,
  togglingCert,
}) => {
  const [selectedLeaderId, setSelectedLeaderId] = useState('');
  const [leaderActionBusy, setLeaderActionBusy] = useState<
    'change' | 'invite' | 'access' | 'approve' | 'reject' | null
  >(null);

  useEffect(() => {
    if (team) {
      const currentLeader = team.members.find((m) => m.isLeader);
      setSelectedLeaderId(currentLeader?.id ?? team.leaderId ?? '');
      setLeaderActionBusy(null);
    }
  }, [team]);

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
              ({currentLeader?.email ?? '—'}). Only the designated leader can sign up and access the
              Student Portal at <span className="font-mono">/student/signup</span>.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(team.pendingClaimId || team.leaderAccountStatus === 'pending_approval') &&
                onReviewClaim && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={leaderActionBusy === 'approve'}
                      disabled={leaderActionBusy !== null}
                      onClick={() => {
                        setLeaderActionBusy('approve');
                        void onReviewClaim(team, 'approve').finally(() =>
                          setLeaderActionBusy(null),
                        );
                      }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve Account
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={leaderActionBusy === 'reject'}
                      disabled={leaderActionBusy !== null}
                      onClick={() => {
                        setLeaderActionBusy('reject');
                        void onReviewClaim(team, 'reject').finally(() =>
                          setLeaderActionBusy(null),
                        );
                      }}
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Reject Claim
                    </Button>
                  </>
                )}

              {invBadge?.label === 'Activated' && !isDisabled && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={leaderActionBusy === 'invite'}
                  disabled={leaderActionBusy !== null}
                  onClick={() => {
                    setLeaderActionBusy('invite');
                    void onResendInvite(team).finally(() => setLeaderActionBusy(null));
                  }}
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  Send Recovery Assistance
                </Button>
              )}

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
                  className="flex-1 min-h-[38px] rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-default)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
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
            <div className="flex items-center justify-between">
              <h4 className="type-card-title text-sm">Team Members ({team.members.length})</h4>
              <span className="type-caption">Leader: {team.leaderName || '—'}</span>
            </div>
            <div className="space-y-2">
              {team.members.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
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
                  <div className="shrink-0">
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
                  </div>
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
