import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Award,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit2,
  GraduationCap,
  KeyRound,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api.ts';
import { subscribePortalSync } from '../../lib/portalSync.ts';
import { generateQrDataUrl, triggerBlobDownload } from '../../lib/qrUtils.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import type { CertificateTemplateSettings, Room, Team, TeamMember } from '../../shared/types.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  ProgressBar,
  QRImage,
  inputClass,
  selectClass,
} from '../ui/Primitives.tsx';
import {
  BatchProgressPanel,
  CubeLoader,
  Skeleton,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../ui/loaders/index.ts';
import {
  calcAttendancePercentage,
  getFirstName,
  getInitials,
  usePortalFocusSync,
  validateStudentProjectEdit,
} from './portalUtils.ts';
import { DigitalPassModal, type ExpandedQrTarget } from './student/DigitalPassModal.tsx';
import type { CertificateZipProgress } from '../../lib/pdfUtils.ts';

interface StudentRegistrationItem {
  teamId: string;
  teamCode: string;
  teamName: string;
  projectTitle: string;
  department: string;
  academicYear?: number;
  semester?: number;
  section: string;
  subjectCode?: string;
  subject: string;
  className: string;
  roomNo: string;
  certificateApproved: boolean;
  student: TeamMember;
  team: Team & { leaderName: string; room: Room | null };
  members: TeamMember[];
  certificateSettings: CertificateTemplateSettings | null;
}

interface StudentMeResponse {
  status?: 'linked' | 'missing_team' | 'revoked' | 'not_leader';
  student: TeamMember | null;
  team: (Team & { leaderName: string; room: Room | null }) | null;
  members: TeamMember[];
  selectedTeamId?: string;
  registrations?: StudentRegistrationItem[];
  certificateAccessEnabled?: boolean;
  certificateSettings: CertificateTemplateSettings | null;
}

export const StudentPortal: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const { user } = useAuth();
  const [data, setData] = useState<StudentMeResponse | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [qrView, setQrView] = useState<ExpandedQrTarget | null>(null);
  const [downloadingQrKey, setDownloadingQrKey] = useState<string | null>(null);
  const [qrPackBusy, setQrPackBusy] = useState(false);
  const [certBusyId, setCertBusyId] = useState<string | null>(null);
  const [certZipBusy, setCertZipBusy] = useState(false);
  const [certZipProgress, setCertZipProgress] = useState<CertificateZipProgress | null>(null);
  const [certError, setCertError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Leader password update form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [teamName, setTeamName] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [editTouched, setEditTouched] = useState<{
    teamName?: boolean;
    projectTitle?: boolean;
    projectDescription?: boolean;
  }>({});

  const loadControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const editOpenRef = useRef(editOpen);
  editOpenRef.current = editOpen;
  const selectedTeamIdRef = useRef(selectedTeamId);
  selectedTeamIdRef.current = selectedTeamId;

  const load = useCallback(async (opts?: { silent?: boolean; teamId?: string }) => {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;

    if (!opts?.silent) {
      setLoading(true);
      setLoadError(null);
    }
    const targetId = opts?.teamId ?? selectedTeamIdRef.current;
    const qs = targetId ? `?teamId=${encodeURIComponent(targetId)}` : '';
    try {
      const res = await apiFetch<StudentMeResponse>(`/api/student/me${qs}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setData(res);
      if (res.team?.id) {
        setSelectedTeamId(res.team.id);
      }
      if (res.team && !editOpenRef.current) {
        setTeamName(res.team.teamName);
        setProjectTitle(res.team.projectTitle);
        setProjectDescription(res.team.projectDescription);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load your team details.';
      if (!opts?.silent) {
        setLoadError(msg);
        onToastRef.current('error', msg);
      }
    } finally {
      if (!controller.signal.aborted && !opts?.silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadControllerRef.current?.abort();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, [load]);

  usePortalFocusSync(() => void load({ silent: true }), !editOpen && !saving, 2_000);

  useEffect(() => {
    const unsubscribe = subscribePortalSync((ev) => {
      if (
        (ev.type === 'certificate_access_updated' || ev.type === 'rooms_updated') &&
        !editOpenRef.current
      ) {
        void load({ silent: true });
      }
    });
    const pollTimer = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !editOpenRef.current &&
        !saving
      ) {
        void load({ silent: true });
      }
    }, 10_000);
    return () => {
      unsubscribe();
      window.clearInterval(pollTimer);
    };
  }, [load, saving]);

  const openEditModal = () => {
    if (!data?.team) return;
    setTeamName(data.team.teamName);
    setProjectTitle(data.team.projectTitle);
    setProjectDescription(data.team.projectDescription);
    setEditTouched({});
    setEditError(null);
    setDiscardConfirmOpen(false);
    setEditOpen(true);
  };

  const isEditDirty = Boolean(
    data?.team &&
      (teamName.trim() !== data.team.teamName.trim() ||
        projectTitle.trim() !== data.team.projectTitle.trim() ||
        projectDescription.trim() !== data.team.projectDescription.trim()),
  );

  const editValidation = useMemo(
    () => validateStudentProjectEdit({ teamName, projectTitle, projectDescription }),
    [teamName, projectTitle, projectDescription],
  );
  const hasEditErrors = Object.keys(editValidation).length > 0;

  const requestCloseEdit = () => {
    if (saving) return;
    if (isEditDirty) {
      setDiscardConfirmOpen(true);
    } else {
      setEditOpen(false);
    }
  };

  const confirmDiscardEdit = () => {
    setDiscardConfirmOpen(false);
    setEditOpen(false);
    if (data?.team) {
      setTeamName(data.team.teamName);
      setProjectTitle(data.team.projectTitle);
      setProjectDescription(data.team.projectDescription);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setEditTouched({ teamName: true, projectTitle: true, projectDescription: true });
    setEditError(null);

    if (hasEditErrors || !isEditDirty) return;

    setSaving(true);
    try {
      await apiFetch('/api/student/team', {
        method: 'PATCH',
        body: JSON.stringify({
          teamId: data?.team?.id,
          teamName: teamName.trim(),
          projectTitle: projectTitle.trim(),
          projectDescription: projectDescription.trim(),
        }),
      });
      onToast('success', 'Team name and project details updated.');
      setEditOpen(false);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save changes.';
      setEditError(msg);
      onToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const downloadQr = async (token: string, filename: string, key = token) => {
    if (downloadingQrKey || qrPackBusy) return;
    setDownloadingQrKey(key);
    try {
      const url = await generateQrDataUrl(token, 560);
      const res = await fetch(url);
      triggerBlobDownload(await res.blob(), `${filename}.png`);
      onToast('success', 'QR pass image download started.');
    } catch {
      onToast('error', 'Could not generate QR pass image.');
    } finally {
      setDownloadingQrKey(null);
    }
  };

  const downloadAllQrPasses = async () => {
    if (!data?.team || qrPackBusy) return;
    setQrPackBusy(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const dataUrlToBytes = (dataUrl: string) => {
        const base64 = dataUrl.split(',')[1] ?? '';
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) {
          bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
      };
      for (const m of data.members) {
        const url = await generateQrDataUrl(m.qrToken, 560);
        zip.file(
          `${data.team.teamCode}_${m.studentCode}_${m.fullName.replace(/\W+/g, '_')}_QR.png`,
          dataUrlToBytes(url),
        );
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(blob, `${data.team.teamCode}_Participant_QR_Passes.zip`);
      onToast('success', `Downloaded ${data.members.length} individual QR pass(es).`);
    } catch {
      onToast('error', 'Could not prepare QR passes archive.');
    } finally {
      setQrPackBusy(false);
    }
  };

  const handleDownloadMemberCertificate = async (member: TeamMember) => {
    if (
      !data?.team ||
      data.certificateAccessEnabled === false ||
      !data.certificateSettings ||
      certBusyId ||
      certZipBusy
    ) {
      return;
    }
    setCertBusyId(member.id);
    setCertError(null);
    try {
      const teamQs = data.team.id ? `?teamId=${encodeURIComponent(data.team.id)}` : '';
      const authorized = await apiFetch<{
        team: Team;
        member: TeamMember;
        settings: CertificateTemplateSettings;
      }>(`/api/student/certificates/${encodeURIComponent(member.id)}/download${teamQs}`);
      const { downloadStudentCertificatePdf } = await import('../../lib/pdfUtils.ts');
      await downloadStudentCertificatePdf(
        authorized.member,
        authorized.team,
        authorized.settings,
      );
      onToast('success', `Certificate PDF generated for ${authorized.member.fullName}.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        void load({ silent: true });
      }
      const msg = err instanceof Error ? err.message : 'Failed to generate certificate PDF.';
      setCertError(msg);
      onToast('error', msg);
    } finally {
      setCertBusyId(null);
    }
  };

  const handleDownloadAllCertificates = async () => {
    if (
      !data?.team ||
      data.certificateAccessEnabled === false ||
      !data.certificateSettings ||
      certZipBusy ||
      certBusyId
    ) {
      return;
    }
    setCertZipBusy(true);
    setCertError(null);
    try {
      const teamQs = data.team.id ? `?teamId=${encodeURIComponent(data.team.id)}` : '';
      const authorized = await apiFetch<{
        team: Team;
        members: TeamMember[];
        settings: CertificateTemplateSettings;
      }>(`/api/student/certificates/archive/bundle${teamQs}`);
      const { downloadTeamCertificatesZip } = await import('../../lib/pdfUtils.ts');
      await downloadTeamCertificatesZip(
        [{ ...authorized.team, members: authorized.members }],
        authorized.settings,
        setCertZipProgress,
      );
      onToast(
        'success',
        `Downloaded certificates ZIP for ${authorized.members.length} participant(s).`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        void load({ silent: true });
      }
      const msg = err instanceof Error ? err.message : 'Could not build certificate archive.';
      setCertError(msg);
      onToast('error', msg);
    } finally {
      setCertZipBusy(false);
      setCertZipProgress(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwBusy) return;
    setPwMessage(null);
    if (!currentPassword) {
      setPwMessage({ type: 'error', text: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPwMessage({
        type: 'error',
        text: 'New password must be at least 8 characters and include a letter and a number.',
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwMessage({ type: 'success', text: 'Password updated successfully.' });
      onToast('success', 'Account password updated.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not update password.';
      setPwMessage({ type: 'error', text: msg });
      onToast('error', msg);
    } finally {
      setPwBusy(false);
    }
  };

  const copyTeamCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopiedId(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      onToast('error', 'Clipboard access unavailable.');
    }
  };

  const firstName = getFirstName(user?.fullName);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading student workspace">
        <div className="space-y-2" aria-hidden="true">
          <Skeleton className="h-7 w-56" rounded="sm" />
          <Skeleton className="h-4 w-72 max-w-full" rounded="xs" />
        </div>
        <SkeletonStatGrid count={4} />
        <SkeletonCardGrid count={2} withAvatar />
      </div>
    );
  }

  if (loadError) {
    return (
      <Card padding="lg" className="py-12 text-center space-y-4">
        <AlertCircle className="w-9 h-9 text-[var(--status-danger-text)] mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="type-section-title">Unable to load your workspace</h2>
          <p className="type-body-sm max-w-md mx-auto">{loadError}</p>
        </div>
        <div>
          <Button variant="primary" size="md" onClick={() => void load()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </Card>
    );
  }

  if (data?.status === 'revoked') {
    return (
      <div className="space-y-6">
        <h1 className="type-page-title">Welcome back, {firstName}</h1>
        <EmptyState
          icon={<ShieldAlert className="w-8 h-8" />}
          title="Student Portal Access Disabled"
          description="Portal access for this account has been disabled by an administrator. Contact your faculty coordinator or administrator if you believe this is an error."
        />
      </div>
    );
  }

  if (data?.status === 'not_leader') {
    return (
      <div className="space-y-6">
        <h1 className="type-page-title">Welcome back, {firstName}</h1>
        <EmptyState
          icon={<ShieldAlert className="w-8 h-8" />}
          title="Team-Leader-Only Portal Access"
          description="Only the designated team leader holds Student Portal login access. Individual participant QR passes and certificates can be accessed through your team leader."
        />
      </div>
    );
  }

  if (!data?.team || !data.student) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="type-page-title">Welcome back, {firstName}</h1>
          <p className="type-body-sm mt-1">Manage your project, team and expo participation.</p>
        </div>
        <EmptyState
          icon={<Users className="w-8 h-8" />}
          title="No team assignment found"
          description={`Your authenticated account (${user?.email ?? ''}) is not currently assigned as a team leader. Contact the Admin to verify your team leader registration.`}
          actionLabel="Refresh Workspace"
          onAction={() => void load()}
        />
      </div>
    );
  }

  const { team, student, members, certificateSettings } = data;
  const registrations = data.registrations ?? [];
  const presentCount = members.filter((m) => m.present).length;
  const pendingCount = Math.max(0, members.length - presentCount);
  const attendancePct = calcAttendancePercentage(presentCount, members.length);
  const certificateAccessEnabled = data.certificateAccessEnabled !== false;
  const certificateAvailable = Boolean(
    certificateAccessEnabled && team.certificateApproved && certificateSettings,
  );

  const leaderMember = members.find((m) => m.isLeader) ?? student;

  return (
    <div className="space-y-6 sm:space-y-7">
      {/* 01. Workspace Introduction */}
      <div
        id="stu-overview"
        className="scroll-mt-24 flex flex-col md:flex-row md:items-start justify-between gap-4"
      >
        <div className="flex-1 min-w-0">
          <h1 className="type-page-title">Welcome back, {firstName}</h1>
          <p className="type-body-sm mt-1">
            Designated Team Leader · Manage your project, team roster, QR passes, attendance, and certificates.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 w-full md:w-auto max-w-full">
          <Button
            variant="primary"
            size="sm"
            className="col-span-2 sm:col-span-1 w-full sm:w-auto"
            onClick={() =>
              setQrView({
                title: leaderMember.fullName,
                subtitle: `${leaderMember.studentCode} · ${team.teamName}`,
                badgeLabel: leaderMember.isLeader ? 'Leader Pass' : leaderMember.studentCode,
                roomLabel: team.roomNo ? `Room ${team.roomNo}` : 'Room Pending',
                token: leaderMember.qrToken,
                filename: `${team.teamCode}_${leaderMember.studentCode}_${leaderMember.fullName.replace(/\W+/g, '_')}_QR`,
              })
            }
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            View QR Pass
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="w-full sm:w-auto"
            onClick={() => void load()}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="w-full sm:w-auto"
            onClick={openEditModal}
          >
            <Edit2 className="w-4 h-4" aria-hidden="true" />
            Edit Project
          </Button>
        </div>
      </div>

      {/* Multi-Subject Project Switcher (when student leads multiple subject expo teams) */}
      {registrations.length > 1 && (
        <Card padding="sm" className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-overline">
              My Projects ({registrations.length} Subject Registrations)
            </p>
            <span className="text-xs text-[var(--text-muted)]">
              Switch subject project to view its dedicated room, QR passes, and certificates
            </span>
          </div>
          <div className="md:hidden">
            <select
              aria-label="Switch active subject project"
              value={team.id}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedTeamId(nextId);
                void load({ teamId: nextId });
              }}
              className={selectClass}
            >
              {registrations.map((reg) => (
                <option key={reg.teamId} value={reg.teamId}>
                  {reg.subjectCode || reg.subject} · {reg.teamName} ({reg.roomNo ? `Rm ${reg.roomNo}` : 'Room Pending'})
                </option>
              ))}
            </select>
          </div>
          <div className="hidden md:flex flex-wrap gap-2">
            {registrations.map((reg) => {
              const isSelected = reg.teamId === team.id;
              return (
                <button
                  key={reg.teamId}
                  type="button"
                  onClick={() => {
                    setSelectedTeamId(reg.teamId);
                    void load({ teamId: reg.teamId });
                  }}
                  className={`px-3.5 py-2 min-h-[42px] rounded-[var(--radius-sm)] text-xs font-semibold border transition-colors cursor-pointer text-left ${
                    isSelected
                      ? 'bg-[#2563EB] text-[#FFFFFF] border-[#60A5FA] shadow-sm'
                      : 'theme-canvas-subtle text-[var(--text-primary)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>
                    {reg.subjectCode || reg.subject} · {reg.teamName}
                  </span>
                  <span className={`ml-2 font-mono ${isSelected ? 'text-[#DBEAFE]' : 'text-[var(--text-muted)]'}`}>
                    {reg.roomNo ? `Rm ${reg.roomNo}` : 'Room Pending'}
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* 02. Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <Card padding="none" className="metric-card !min-h-[146px]">
          <p className="type-overline">Team</p>
          <div className="mt-auto pt-3 space-y-1">
            <p className="text-base font-bold text-[#FFFFFF] truncate">{team.teamName}</p>
            <p className="type-mono-id theme-accent-text font-semibold">{team.teamCode}</p>
          </div>
        </Card>

        <Card padding="none" className="metric-card !min-h-[146px]">
          <p className="type-overline">Total Participants</p>
          <div className="mt-auto pt-3 space-y-1">
            <p className="type-stat text-2xl sm:text-3xl text-[#FFFFFF]">{members.length}</p>
            <p className="text-sm text-[#B0BDD1] tabular-nums">
              1 Leader · {Math.max(0, members.length - 1)} Member(s)
            </p>
          </div>
        </Card>

        <Card padding="none" className="metric-card !min-h-[146px]">
          <p className="type-overline">Assigned Room</p>
          <div className="mt-auto pt-3 space-y-1.5">
            {team.roomNo ? (
              <>
                <Badge variant="accent" className="font-mono">
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  Room {team.roomNo}
                </Badge>
                <p className="text-sm text-[#B0BDD1] truncate">
                  {team.room ? `${team.room.building} · ${team.room.floor}` : 'Room Assigned'}
                </p>
              </>
            ) : (
              <>
                <Badge variant="warning">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  Room Pending
                </Badge>
                <p className="text-sm text-[#B0BDD1]">Awaiting allocation</p>
              </>
            )}
          </div>
        </Card>

        <Card padding="none" className="metric-card !min-h-[146px]">
          <p className="type-overline">Attendance Progress</p>
          <div className="mt-auto pt-3 space-y-1">
            <p className="type-stat text-2xl sm:text-3xl text-[#FFFFFF]">{attendancePct}%</p>
            <p className="text-sm text-[#B0BDD1] tabular-nums">
              {presentCount} present · {pendingCount} pending
            </p>
          </div>
        </Card>

        <Card padding="none" className="sm:col-span-2 lg:col-span-1 metric-card !min-h-[146px]">
          <p className="type-overline">Certificates</p>
          <div className="mt-auto pt-3 space-y-1.5">
            {!certificateAccessEnabled ? (
              <>
                <Badge variant="neutral">
                  <Lock className="w-3.5 h-3.5 text-[#FFD447]" aria-hidden="true" />
                  Locked
                </Badge>
                <p className="text-sm text-[#B0BDD1]">Downloads paused by admin</p>
              </>
            ) : (
              <>
                <Badge variant={certificateAvailable ? 'success' : 'neutral'}>
                  <Award className="w-3.5 h-3.5" aria-hidden="true" />
                  {certificateAvailable ? 'Released' : 'Awaiting Release'}
                </Badge>
                <p className="text-sm text-[#B0BDD1]">
                  {certificateAvailable ? 'Ready to download' : 'Pending admin approval'}
                </p>
              </>
            )}
          </div>
        </Card>
      </div>

      {/* 03. Project Details */}
      <Card padding="md" className="space-y-5">
        <div
          id="stu-project"
          className="scroll-mt-24 flex flex-wrap items-start justify-between gap-3"
        >
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-mono-id px-2.5 py-0.5 rounded-[var(--radius-xs)] theme-accent-soft border font-semibold">
                {team.teamCode}
              </span>
              <button
                type="button"
                onClick={() => void copyTeamCode(team.teamCode)}
                aria-label="Copy Team ID"
                className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2 py-0.5 rounded-[var(--radius-xs)] hover:bg-[var(--bg-interactive)] transition-colors cursor-pointer"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--status-success-text)]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy ID
                  </>
                )}
              </button>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-heading)] leading-snug break-words">
              {team.projectTitle}
            </h2>
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              Team: <span className="text-[var(--text-heading)]">{team.teamName}</span>
            </p>
          </div>
        </div>

        <p className="type-body-sm leading-relaxed">
          {team.projectDescription ||
            'No project summary provided yet. Use Edit Project above to add a concise overview.'}
        </p>

        <dl className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-[15px]">
          <div className="space-y-0.5">
            <dt className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]">
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              Team Leader
            </dt>
            <dd className="text-[var(--text-heading)] font-semibold break-words">
              {team.leaderName || student.fullName}
            </dd>
          </div>
          <div className="space-y-0.5">
            <dt className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]">
              <Building2 className="w-4 h-4" aria-hidden="true" />
              Department
            </dt>
            <dd className="text-[var(--text-heading)] font-semibold">{team.department}</dd>
          </div>
          {typeof team.semester === 'number' && (
            <div className="space-y-0.5">
              <dt className="text-sm text-[var(--text-muted)]">Academic Cohort</dt>
              <dd className="text-[var(--text-heading)] font-semibold">
                {team.academicYear ? `Year ${team.academicYear} · ` : ''}Sem {team.semester}
              </dd>
            </div>
          )}
          <div className="space-y-0.5">
            <dt className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]">
              <Layers className="w-4 h-4" aria-hidden="true" />
              Section
            </dt>
            <dd className="text-[var(--text-heading)] font-semibold">{team.section}</dd>
          </div>
          <div className="space-y-0.5">
            <dt className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]">
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              Subject
            </dt>
            <dd className="text-[var(--text-heading)] font-semibold break-words">
              {team.subjectCode ? `${team.subjectCode} — ${team.subject}` : team.subject}
            </dd>
          </div>
          <div className="space-y-0.5">
            <dt className="inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]">
              <GraduationCap className="w-4 h-4" aria-hidden="true" />
              Class
            </dt>
            <dd className="text-[var(--text-heading)] font-semibold break-words">{team.className}</dd>
          </div>
        </dl>
      </Card>

      {/* 04. Team Members */}
      <Card padding="md" className="space-y-4">
        <div
          id="stu-members"
          className="scroll-mt-24 flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <h2 className="type-section-title">Team Members</h2>
            <p className="type-caption mt-0.5">
              Complete registered roster. Each participant receives an individual QR pass and certificate eligibility.
            </p>
          </div>
          <Badge variant="neutral" className="font-mono tabular-nums">
            {members.length} Registered
          </Badge>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {members.map((m) => (
            <div
              key={m.id}
              className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-10 h-10 rounded-[var(--radius-sm)] theme-accent-soft border flex items-center justify-center font-mono text-xs font-semibold shrink-0"
                >
                  {getInitials(m.fullName)}
                </span>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-semibold text-[var(--text-heading)] break-words">
                      {m.fullName}
                    </p>
                    <Badge variant={m.isLeader ? 'accent' : 'neutral'}>
                      {m.isLeader ? 'Leader' : 'Member'}
                    </Badge>
                  </div>
                  <p className="type-mono-id text-[var(--text-muted)]">
                    SRN: {m.studentCode}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <Badge variant={m.present ? 'success' : 'neutral'}>
                      {m.present ? 'Present' : 'Pending Check-In'}
                    </Badge>
                    <Badge variant="neutral">QR Ready</Badge>
                    <Badge variant={certificateAvailable ? 'success' : 'neutral'}>
                      {certificateAvailable ? 'Cert Ready' : 'Cert Pending'}
                    </Badge>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* 05. Digital QR Passes (Every participant has an individual QR pass) */}
      <Card padding="md" className="space-y-5">
        <div
          id="stu-qr"
          className="scroll-mt-24 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <h2 className="type-section-title">Digital QR Passes</h2>
            <p className="type-caption mt-0.5">
              Every participant has an individual QR pass for check-in verification at the Volunteer desk.
            </p>
          </div>
          <Button
            size="sm"
            variant="primary"
            loading={qrPackBusy}
            disabled={qrPackBusy || members.length === 0}
            onClick={() => void downloadAllQrPasses()}
          >
            <Archive className="w-4 h-4" aria-hidden="true" />
            {qrPackBusy ? 'Preparing ZIP...' : `Download All QR Passes (${members.length})`}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {members.map((m) => {
            const memberSlug = m.fullName.replace(/\W+/g, '_');
            const dlKey = `stu_${m.id}`;
            return (
              <div
                key={m.id}
                className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-bold text-[var(--text-heading)] truncate">
                      {m.fullName}
                    </p>
                    <p className="type-mono-id text-[var(--accent)] font-semibold">
                      {m.studentCode}
                    </p>
                  </div>
                  <Badge variant={m.isLeader ? 'accent' : 'neutral'}>
                    {m.isLeader ? 'Leader' : 'Member'}
                  </Badge>
                </div>

                {/* High-contrast white QR canvas inside solid navy card */}
                <div className="flex flex-col items-center justify-center rounded-[var(--radius-sm)] bg-[var(--bg-canvas-subtle)] border border-[var(--border-subtle)] p-4 gap-2.5">
                  <div className="p-3 rounded-[var(--radius-sm)] bg-white shadow-xs">
                    <QRImage
                      value={m.qrToken}
                      size={168}
                      alt={`QR pass for ${m.fullName} (${m.studentCode})`}
                      className="border-0 p-0 w-[160px] h-[160px] sm:w-[144px] sm:h-[144px]"
                    />
                  </div>
                  <p className="text-xs font-mono text-[var(--text-secondary)] text-center truncate max-w-full">
                    {team.teamCode} · {team.roomNo ? `Room ${team.roomNo}` : 'Room Pending'}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] text-center truncate max-w-full">
                    {team.teamName} — {team.projectTitle}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setQrView({
                        title: m.fullName,
                        subtitle: `${m.studentCode} · ${team.teamName}`,
                        badgeLabel: m.isLeader ? 'Leader' : m.studentCode,
                        roomLabel: team.roomNo ? `Room ${team.roomNo}` : 'Room Pending',
                        token: m.qrToken,
                        filename: `${team.teamCode}_${m.studentCode}_${memberSlug}_QR`,
                      })
                    }
                  >
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    View QR
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={downloadingQrKey === dlKey}
                    disabled={Boolean(downloadingQrKey) || qrPackBusy}
                    onClick={() =>
                      void downloadQr(
                        m.qrToken,
                        `${team.teamCode}_${m.studentCode}_${memberSlug}_QR`,
                        dlKey,
                      )
                    }
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* 06. Attendance */}
      <Card padding="md" className="space-y-4">
        <div
          id="stu-attendance"
          className="scroll-mt-24 flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <h2 className="type-section-title">Attendance</h2>
            <p className="type-caption mt-0.5">
              Individual participant check-in status synchronized with Volunteer check-in desks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
            <Badge variant="neutral">Team Members: {members.length}</Badge>
            <Badge variant="success">Present: {presentCount}</Badge>
            <Badge variant="warning">Pending: {pendingCount}</Badge>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Overall Team Attendance</span>
            <span className="font-mono font-semibold text-[var(--text-heading)] tabular-nums">
              {attendancePct}%
            </span>
          </div>
          <ProgressBar value={presentCount} max={members.length} label="Team attendance rate" />
        </div>

        <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[rgba(10,18,36,0.72)]">
          {members.map((m) => (
            <div
              key={m.id}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-heading)] truncate">
                  {m.fullName}
                  <span className="ml-2 font-mono text-xs text-[var(--text-muted)]">
                    ({m.studentCode})
                  </span>
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {m.present && m.markedAt
                    ? `Checked in at ${new Date(m.markedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : 'Waiting for QR scan at volunteer check-in desk'}
                </p>
              </div>
              <Badge variant={m.present ? 'success' : 'neutral'} className="self-start sm:self-center">
                {m.present ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Present
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    Pending
                  </>
                )}
              </Badge>
            </div>
          ))}
        </div>
      </Card>

      {/* 07. Certificate Center */}
      <Card padding="md" className="space-y-4">
        <div
          id="stu-certificate"
          className="scroll-mt-24 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 theme-accent-text" aria-hidden="true" />
            <h2 className="type-section-title">Certificates</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!certificateAccessEnabled ? (
              <Badge variant="neutral">
                <Lock className="w-3.5 h-3.5 text-[#FFD447]" aria-hidden="true" />
                Locked
              </Badge>
            ) : (
              <>
                <Badge variant={certificateAvailable ? 'success' : 'neutral'}>
                  {certificateAvailable ? 'Released' : 'Awaiting Release'}
                </Badge>
                {certificateAvailable && certificateSettings && (
                  <Button
                    size="sm"
                    variant="primary"
                    loading={certZipBusy}
                    loadingIcon={<CubeLoader variant="compact" size={15} />}
                    disabled={certZipBusy || Boolean(certBusyId)}
                    onClick={() => void handleDownloadAllCertificates()}
                  >
                    <Archive className="w-4 h-4" aria-hidden="true" />
                    {certZipBusy
                      ? 'Preparing download...'
                      : `Download All (${members.length})`}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {!certificateAccessEnabled ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[var(--radius-md)] bg-[#142442] border border-[#344B73] py-10 px-6 text-center flex flex-col items-center justify-center gap-3.5"
          >
            <div
              aria-hidden="true"
              className="w-14 h-14 rounded-2xl bg-[#263858] border border-[#3B5480] text-[#FFD447] flex items-center justify-center shadow-[0_6px_16px_rgba(10,20,40,0.28)]"
            >
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h3 className="text-lg font-bold text-[#FFFFFF]">
                Certificate downloads are paused
              </h3>
              <p className="text-sm text-[#B0BDD1] leading-relaxed">
                Your administrator has temporarily disabled certificate downloads. Please check back
                later.
              </p>
            </div>
          </div>
        ) : (
          <>
            {certZipProgress && (
              <BatchProgressPanel
                stage={certZipProgress.stage}
                completed={certZipProgress.completed}
                total={certZipProgress.total}
                percent={certZipProgress.percent}
              />
            )}

            {certError && <Alert variant="error">{certError}</Alert>}

            {certificateAvailable && certificateSettings ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {members.map((m) => {
                  const busyThis = certBusyId === m.id;
                  return (
                    <div
                      key={m.id}
                      className="rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-default)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-heading)] break-words">
                          {m.fullName}
                        </p>
                        <p className="type-mono-id text-[var(--text-muted)]">
                          {m.studentCode} · {m.isLeader ? 'Leader' : 'Member'}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyThis}
                        loadingIcon={<CubeLoader variant="compact" size={15} />}
                        disabled={Boolean(certBusyId) || certZipBusy}
                        onClick={() => void handleDownloadMemberCertificate(m)}
                        className="w-full sm:w-auto shrink-0"
                      >
                        {!busyThis && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
                        {busyThis ? 'Generating certificate...' : 'Download PDF'}
                      </Button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] py-8 px-6 text-center space-y-1.5">
                <p className="text-sm font-medium text-[var(--text-heading)]">
                  Certificates awaiting administrative release
                </p>
                <p className="type-caption max-w-md mx-auto">
                  Once an Administrator approves <span className="font-medium">{team.teamName}</span>,
                  individual participation certificates for every registered team member will unlock here.
                </p>
              </div>
            )}
          </>
        )}
      </Card>

      {/* 08. Leader Profile & Password Management */}
      <Card padding="md" className="space-y-5">
        <div id="stu-profile" className="scroll-mt-24 flex items-center gap-2">
          <KeyRound className="w-5 h-5 theme-accent-text" aria-hidden="true" />
          <div>
            <h2 className="type-section-title">Leader Profile &amp; Security</h2>
            <p className="type-caption">
              Your authenticated team leader credentials and password management.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] p-4 space-y-2.5 text-sm">
            <div>
              <span className="text-xs text-[var(--text-muted)] block">Full Name</span>
              <span className="font-semibold text-[var(--text-heading)]">{user?.fullName || student.fullName}</span>
            </div>
            <div>
              <span className="text-xs text-[var(--text-muted)] block">Email</span>
              <span className="font-mono text-[var(--text-heading)]">{user?.email || student.email}</span>
            </div>
            <div>
              <span className="text-xs text-[var(--text-muted)] block">SRN &amp; Role</span>
              <span className="font-mono text-[var(--text-secondary)]">
                {student.studentCode} · Designated Team Leader
              </span>
            </div>
          </div>

          <form
            onSubmit={handleChangePassword}
            className="lg:col-span-7 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] p-4 space-y-3"
          >
            <p className="text-sm font-semibold text-[var(--text-heading)]">Update Password</p>
            {pwMessage && (
              <Alert variant={pwMessage.type}>{pwMessage.text}</Alert>
            )}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
              <input
                type="password"
                value={currentPassword}
                disabled={pwBusy}
                autoComplete="current-password"
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                aria-label="Current password"
                className={inputClass}
              />
              <input
                type="password"
                value={newPassword}
                disabled={pwBusy}
                autoComplete="new-password"
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 chars)"
                aria-label="New password"
                className={inputClass}
              />
              <input
                type="password"
                value={confirmNewPassword}
                disabled={pwBusy}
                autoComplete="new-password"
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Confirm new password"
                aria-label="Confirm new password"
                className={inputClass}
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" variant="primary" loading={pwBusy} disabled={pwBusy}>
                {pwBusy ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </div>
      </Card>

      {/* Edit Team & Project Modal */}
      <Modal
        open={editOpen}
        onClose={requestCloseEdit}
        title="Edit Team & Project"
        subtitle="Changes reflect immediately across Volunteer, Judge, and Admin portals."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveEdit} noValidate className="space-y-4">
          {editError && <Alert variant="error">{editError}</Alert>}

          {discardConfirmOpen && (
            <Alert variant="warning">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span>You have unsaved changes. Discard them?</span>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setDiscardConfirmOpen(false)}
                  >
                    Keep Editing
                  </Button>
                  <Button size="sm" variant="danger" onClick={confirmDiscardEdit}>
                    Discard
                  </Button>
                </div>
              </div>
            </Alert>
          )}

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="stu-edit-team" className="type-label">
                Team Name <span className="theme-accent-text">*</span>
              </label>
              <span className="text-[11px] font-mono text-[var(--text-subtle)] tabular-nums">
                {teamName.trim().length}/100
              </span>
            </div>
            <input
              id="stu-edit-team"
              type="text"
              required
              maxLength={100}
              disabled={saving}
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              onBlur={() => setEditTouched((p) => ({ ...p, teamName: true }))}
              aria-invalid={Boolean(editTouched.teamName && editValidation.teamName)}
              className={inputClass}
            />
            {editTouched.teamName && editValidation.teamName && (
              <p className="text-xs text-[var(--status-danger-text)]" role="alert">
                {editValidation.teamName}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="stu-edit-title" className="type-label">
                Project Title <span className="theme-accent-text">*</span>
              </label>
              <span className="text-[11px] font-mono text-[var(--text-subtle)] tabular-nums">
                {projectTitle.trim().length}/200
              </span>
            </div>
            <input
              id="stu-edit-title"
              type="text"
              required
              maxLength={200}
              disabled={saving}
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              onBlur={() => setEditTouched((p) => ({ ...p, projectTitle: true }))}
              aria-invalid={Boolean(editTouched.projectTitle && editValidation.projectTitle)}
              className={inputClass}
            />
            {editTouched.projectTitle && editValidation.projectTitle && (
              <p className="text-xs text-[var(--status-danger-text)]" role="alert">
                {editValidation.projectTitle}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="stu-edit-desc" className="type-label">
                Project Summary <span className="text-[var(--text-subtle)]">(Optional)</span>
              </label>
              <span className="text-[11px] font-mono text-[var(--text-subtle)] tabular-nums">
                {projectDescription.trim().length}/1200
              </span>
            </div>
            <textarea
              id="stu-edit-desc"
              rows={3}
              maxLength={1200}
              disabled={saving}
              value={projectDescription}
              onChange={(e) => setProjectDescription(e.target.value)}
              onBlur={() => setEditTouched((p) => ({ ...p, projectDescription: true }))}
              placeholder="Summarize what your prototype does and its real-world application."
              className={inputClass}
            />
            {editTouched.projectDescription && editValidation.projectDescription && (
              <p className="text-xs text-[var(--status-danger-text)]" role="alert">
                {editValidation.projectDescription}
              </p>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={requestCloseEdit} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              disabled={saving || !isEditDirty || hasEditErrors}
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Enlarged Digital Pass QR Modal */}
      <DigitalPassModal
        target={qrView}
        downloading={Boolean(downloadingQrKey)}
        onClose={() => setQrView(null)}
        onDownload={(token, filename) => void downloadQr(token, filename, 'modal')}
      />
    </div>
  );
};
