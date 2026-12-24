import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckSquare,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import {
  downloadTeamImportTemplate,
  exportToExcel,
  type ParsedWorkbookResult,
} from '../../../lib/excelUtils.ts';
import type { Room } from '../../../shared/types.ts';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';
import {
  FileSpreadsheetLoader,
  SkeletonStatGrid,
  SkeletonTable,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCard } from './AdminShared.tsx';
import { ExcelImportModal, type BulkImportSubmitResult } from './ExcelImportModal.tsx';
import { QrManagementModal } from './QrManagementModal.tsx';
import { TeamDetailsDrawer } from './TeamDetailsDrawer.tsx';
import { TeamFormModal } from './TeamFormModal.tsx';
import type { AdminNavigationHint, AdminRoom, AdminTeam, MemberDraft } from './adminUtils.ts';

type RoomStatusFilter = 'ALL' | 'ASSIGNED' | 'UNASSIGNED';
type CertFilter = 'ALL' | 'RELEASED' | 'PENDING';
type SortOption = 'default' | 'code' | 'name' | 'attendance';

export const AdminTeams: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters, sorting & pagination
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [roomStatusFilter, setRoomStatusFilter] = useState<RoomStatusFilter>('ALL');
  const [certFilter, setCertFilter] = useState<CertFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modals & Drawers
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detailsTeam, setDetailsTeam] = useState<AdminTeam | null>(null);
  const [editTeam, setEditTeam] = useState<AdminTeam | null>(null);
  const [qrTeam, setQrTeam] = useState<AdminTeam | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminTeam | null>(null);
  const [discardEditOpen, setDiscardEditOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [togglingCertId, setTogglingCertId] = useState<string | null>(null);

  const [editForm, setEditForm] = useState({
    teamName: '',
    projectTitle: '',
    projectDescription: '',
    department: '',
    section: '',
    subject: '',
    className: '',
    roomNo: '',
  });

  const controllerRef = useRef<AbortController | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const [tRes, rRes] = await Promise.all([
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams', { signal: controller.signal }),
        apiFetch<{ rooms: AdminRoom[] }>('/api/admin/rooms', { signal: controller.signal }),
      ]);
      if (!controller.signal.aborted) {
        setTeams(tRes.teams);
        setRooms(rRes.rooms);
        setDetailsTeam((prev) => (prev ? tRes.teams.find((t) => t.id === prev.id) ?? null : null));
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load teams';
      setLoadError(msg);
      onToastRef.current('error', msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      controllerRef.current?.abort();
    };
  }, [load]);

  // Apply quick-action hints passed from Overview or Command Menu
  useEffect(() => {
    if (!navigationHint || navigationHint.tab !== 'teams') return;
    if (navigationHint.openModal === 'add-team') setAddOpen(true);
    if (navigationHint.openModal === 'import-excel') setImportOpen(true);
    if (navigationHint.filter === 'unassigned') setRoomStatusFilter('UNASSIGNED');
    if (navigationHint.filter === 'pending-cert') setCertFilter('PENDING');
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const departments = useMemo(
    () => Array.from(new Set(teams.map((t) => t.department).filter(Boolean))).sort(),
    [teams],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = teams.filter((t) => {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) return false;
      if (roomStatusFilter === 'ASSIGNED' && !t.roomNo) return false;
      if (roomStatusFilter === 'UNASSIGNED' && Boolean(t.roomNo)) return false;
      if (certFilter === 'RELEASED' && !t.certificateApproved) return false;
      if (certFilter === 'PENDING' && t.certificateApproved) return false;
      if (!q) return true;
      return (
        t.teamCode.toLowerCase().includes(q) ||
        t.teamName.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q) ||
        t.department.toLowerCase().includes(q) ||
        t.section.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.roomNo.toLowerCase().includes(q) ||
        t.leaderName.toLowerCase().includes(q) ||
        t.members.some(
          (m) =>
            m.fullName.toLowerCase().includes(q) || m.studentCode.toLowerCase().includes(q),
        )
      );
    });

    if (sortBy === 'code') {
      return [...base].sort((a, b) => a.teamCode.localeCompare(b.teamCode));
    }
    if (sortBy === 'name') {
      return [...base].sort((a, b) => a.teamName.localeCompare(b.teamName));
    }
    if (sortBy === 'attendance') {
      return [...base].sort((a, b) => {
        const ra = a.members.length > 0 ? a.presentCount / a.members.length : 0;
        const rb = b.members.length > 0 ? b.presentCount / b.members.length : 0;
        return rb - ra;
      });
    }
    return base;
  }, [teams, query, deptFilter, roomStatusFilter, certFilter, sortBy]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setPage(1);
  }, [query, deptFilter, roomStatusFilter, certFilter, sortBy, pageSize]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const hasActiveFilters =
    query.trim() !== '' ||
    deptFilter !== 'ALL' ||
    roomStatusFilter !== 'ALL' ||
    certFilter !== 'ALL';

  const resetFilters = () => {
    setQuery('');
    setDeptFilter('ALL');
    setRoomStatusFilter('ALL');
    setCertFilter('ALL');
  };

  const summary = useMemo(() => {
    const students = teams.reduce((acc, t) => acc + t.members.length, 0);
    const unassigned = teams.filter((t) => !t.roomNo).length;
    const released = teams.filter((t) => t.certificateApproved).length;
    return { students, unassigned, released };
  }, [teams]);

  const handleToggleCert = async (team: AdminTeam) => {
    if (togglingCertId === team.id) return;
    setTogglingCertId(team.id);
    const next = !team.certificateApproved;
    try {
      await apiFetch(`/api/admin/teams/${team.id}/certificate-toggle`, {
        method: 'POST',
        body: JSON.stringify({ approved: next }),
      });
      setTeams((prev) =>
        prev.map((t) =>
          t.id === team.id
            ? {
                ...t,
                certificateApproved: next,
                certificateApprovedAt: next ? new Date().toISOString() : undefined,
              }
            : t,
        ),
      );
      setDetailsTeam((prev) =>
        prev?.id === team.id
          ? {
              ...prev,
              certificateApproved: next,
              certificateApprovedAt: next ? new Date().toISOString() : undefined,
            }
          : prev,
      );
      onToast(
        'success',
        next ? `Certificate released for ${team.teamName}.` : `Certificate withheld for ${team.teamName}.`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update certificate status');
    } finally {
      setTogglingCertId(null);
    }
  };

  const handleCreate = async (payload: {
    teamName: string;
    projectTitle: string;
    projectDescription: string;
    department: string;
    section: string;
    subject: string;
    className: string;
    roomNo: string;
    members: Array<Omit<MemberDraft, '_uid'>>;
  }): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await apiFetch('/api/admin/teams', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onToast('success', `Team "${payload.teamName}" created.`);
      setAddOpen(false);
      await load();
      return true;
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add team');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (t: AdminTeam) => {
    setEditTeam(t);
    setEditForm({
      teamName: t.teamName,
      projectTitle: t.projectTitle,
      projectDescription: t.projectDescription,
      department: t.department,
      section: t.section,
      subject: t.subject,
      className: t.className,
      roomNo: t.roomNo,
    });
  };

  const isEditDirty = Boolean(
    editTeam &&
      (editForm.teamName !== editTeam.teamName ||
        editForm.projectTitle !== editTeam.projectTitle ||
        editForm.projectDescription !== editTeam.projectDescription ||
        editForm.department !== editTeam.department ||
        editForm.section !== editTeam.section ||
        editForm.subject !== editTeam.subject ||
        editForm.className !== editTeam.className ||
        editForm.roomNo !== editTeam.roomNo),
  );

  const requestCloseEdit = () => {
    if (busy) return;
    if (isEditDirty) {
      setDiscardEditOpen(true);
      return;
    }
    setEditTeam(null);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTeam || busy) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/teams/${editTeam.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      onToast('success', `Updated ${editForm.teamName}.`);
      setEditTeam(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/teams/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', `Removed team "${deleteTarget.teamName}".`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleBulkImport = async (
    rows: ParsedWorkbookResult['rawRows'],
  ): Promise<BulkImportSubmitResult> => {
    try {
      const res = await apiFetch<{
        importedTeams: number;
        importedStudents: number;
        invitations: BulkImportSubmitResult['invitations'];
      }>('/api/admin/teams/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      onToast(
        'success',
        `Imported ${res.importedTeams} team(s) (${res.importedStudents} students).`,
      );
      await load();
      return {
        ok: true,
        importedTeams: res.importedTeams,
        importedStudents: res.importedStudents,
        invitations: res.invitations,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel import failed';
      onToast('error', msg);
      return { ok: false, error: msg };
    }
  };

  const handleChangeLeader = async (team: AdminTeam, memberId: string) => {
    try {
      const res = await apiFetch<{
        newLeader: { fullName: string };
        invitation: { status: string; error?: string };
      }>(`/api/admin/teams/${team.id}/change-leader`, {
        method: 'POST',
        body: JSON.stringify({ memberId }),
      });
      onToast(
        'success',
        `Assigned ${res.newLeader.fullName} as designated Team Leader (${res.invitation.status === 'activated' ? 'activated' : 'ready for /student/signup'}).`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not change leader');
    }
  };

  const handleResendInvite = async (team: AdminTeam) => {
    try {
      const res = await apiFetch<{
        invitation: { status: string; error?: string };
      }>(`/api/admin/teams/${team.id}/resend-invite`, {
        method: 'POST',
      });
      if (res.invitation.status === 'sent') {
        onToast('success', `Password recovery assistance sent for ${team.teamName}.`);
      } else {
        onToast(
          'error',
          res.invitation.error || `Recovery status: ${res.invitation.status}`,
        );
      }
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not resend invitation');
    }
  };

  const handleToggleLeaderAccess = async (team: AdminTeam, enabled: boolean) => {
    try {
      await apiFetch(`/api/admin/teams/${team.id}/leader-access`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      });
      onToast(
        'success',
        enabled
          ? `Student portal access restored for ${team.teamName}'s leader.`
          : `Student portal access disabled for ${team.teamName}.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update portal access');
    }
  };

  const handleReviewClaim = async (team: AdminTeam, action: 'approve' | 'reject') => {
    try {
      const leader = team.members.find((m) => m.isLeader);
      await apiFetch('/api/admin/account-claims/review', {
        method: 'POST',
        body: JSON.stringify({
          claimId: team.pendingClaimId,
          registrationId: leader?.id,
          role: 'student',
          action,
        }),
      });
      onToast(
        'success',
        action === 'approve'
          ? `Approved Student Portal account for ${team.leaderName || team.teamName}.`
          : `Rejected account claim for ${team.leaderName || team.teamName}.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not review account claim');
    }
  };

  const [exportingExcel, setExportingExcel] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);

  const handleExportExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    const source = hasActiveFilters ? filtered : teams;
    const rows = source.flatMap((t) =>
      t.members.map((m) => ({
        TeamCode: t.teamCode,
        TeamName: t.teamName,
        ProjectTitle: t.projectTitle,
        Department: t.department,
        Section: t.section,
        Subject: t.subject,
        Class: t.className,
        RoomNo: t.roomNo || 'Unassigned',
        StudentCode: m.studentCode,
        StudentName: m.fullName,
        Role: m.isLeader ? 'Leader' : 'Member',
        Email: m.email,
        Phone: m.phone,
        Attendance: m.present ? 'Present' : 'Absent',
        CertificateApproved: t.certificateApproved ? 'Yes' : 'No',
      })),
    );
    try {
      await exportToExcel(
        rows,
        'TeamsAndStudents',
        hasActiveFilters ? 'Innovnexus_Teams_Filtered.xlsx' : 'Innovnexus_Teams.xlsx',
      );
      onToast(
        'success',
        `Exported ${rows.length} student row(s) from ${source.length} ${hasActiveFilters ? 'filtered ' : ''}team(s).`,
      );
    } catch {
      onToast('error', 'Failed to export Excel workbook.');
    } finally {
      setExportingExcel(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Loading teams">
        <SkeletonStatGrid count={4} />
        <SkeletonTable
          columns={['Team', 'Project', 'Dept / Class', 'Room', 'Check-in', 'Actions']}
          rows={6}
        />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <Alert variant="error">{loadError}</Alert>
        <Button variant="secondary" onClick={() => void load()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Retry Loading Teams
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Teams & QR Passes"
        description="Manage registered project teams, student rosters, spreadsheet imports, and individual QR passes."
        badge={<Badge variant="accent" className="font-mono">{teams.length} Teams</Badge>}
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={templateBusy}
              loadingIcon={<FileSpreadsheetLoader />}
              disabled={templateBusy}
              onClick={() => {
                setTemplateBusy(true);
                void downloadTeamImportTemplate()
                  .catch(() => onToast('error', 'Failed to download Excel template.'))
                  .finally(() => setTemplateBusy(false));
              }}
            >
              {!templateBusy && <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
              {templateBusy ? 'Preparing...' : 'Template'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={exportingExcel}
              loadingIcon={<FileSpreadsheetLoader />}
              disabled={(hasActiveFilters ? filtered : teams).length === 0 || exportingExcel}
              onClick={() => void handleExportExcel()}
            >
              {!exportingExcel && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              {exportingExcel
                ? 'Preparing Excel...'
                : hasActiveFilters
                  ? `Export Filtered (${filtered.length})`
                  : 'Export All'}
            </Button>
            <Button size="sm" variant="primary" onClick={() => setAddOpen(true)}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Team
            </Button>
          </>
        }
      />

      {/* Compact Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <AdminStatCard
          label="Registered Teams"
          value={teams.length}
          sub={`${summary.students} total participants`}
          icon={Users}
        />
        <AdminStatCard
          label="Unassigned Rooms"
          value={summary.unassigned}
          sub="Awaiting room placement"
          icon={MapPin}
          onClick={
            summary.unassigned > 0
              ? () => setRoomStatusFilter((prev) => (prev === 'UNASSIGNED' ? 'ALL' : 'UNASSIGNED'))
              : undefined
          }
          actionHint={roomStatusFilter === 'UNASSIGNED' ? 'Show All' : 'Filter'}
        />
        <AdminStatCard
          label="Certificates Released"
          value={summary.released}
          sub={`of ${teams.length} teams approved`}
          icon={Award}
        />
        <AdminStatCard
          label="Total Participants"
          value={summary.students}
          sub="Across all registered teams"
          icon={Users}
        />
      </div>

      {/* Search & Filters */}
      {teams.some((t) => Boolean(t.pendingClaimId)) && (
        <Alert variant="warning">
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span>
              <strong>{teams.filter((t) => Boolean(t.pendingClaimId)).length}</strong> team leader
              account claim(s) awaiting administrator approval. Open a team drawer below to approve
              or reject.
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const first = teams.find((t) => Boolean(t.pendingClaimId));
                if (first) setDetailsTeam(first);
              }}
            >
              Review Next Claim
            </Button>
          </div>
        </Alert>
      )}

      <AdminFilterBar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search team, ID, project, USN, student, room..."
        searchAriaLabel="Search teams and students"
        resultCount={filtered.length}
        totalCount={teams.length}
        unitLabel="teams"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        filters={
          <>
            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by room allocation"
              value={roomStatusFilter}
              onChange={(e) => setRoomStatusFilter(e.target.value as RoomStatusFilter)}
              className={selectClass}
            >
              <option value="ALL">All Rooms</option>
              <option value="ASSIGNED">Room Assigned</option>
              <option value="UNASSIGNED">Unassigned Only</option>
            </select>
            <select
              aria-label="Filter by certificate status"
              value={certFilter}
              onChange={(e) => setCertFilter(e.target.value as CertFilter)}
              className={selectClass}
            >
              <option value="ALL">All Certificates</option>
              <option value="RELEASED">Released</option>
              <option value="PENDING">Pending</option>
            </select>
            <select
              aria-label="Sort teams"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className={selectClass}
            >
              <option value="default">Sort: Default</option>
              <option value="code">Sort: Team ID</option>
              <option value="name">Sort: Team Name</option>
              <option value="attendance">Sort: Attendance</option>
            </select>
          </>
        }
      />

      {filtered.length === 0 ? (
        <EmptyState
          title={hasActiveFilters ? 'No matching teams' : 'No teams registered yet'}
          description={
            hasActiveFilters
              ? 'No teams matched the current search or filters.'
              : 'Add a team manually or import a spreadsheet to register students for the Project Expo.'
          }
          actionLabel={hasActiveFilters ? 'Reset Filters' : 'Add First Team'}
          onAction={hasActiveFilters ? resetFilters : () => setAddOpen(true)}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block table-shell overflow-x-auto">
            <table className="w-full text-[15px] text-left min-w-[920px]">
              <thead className="table-head">
                <tr>
                  <th className="px-5 py-4 font-semibold">Team</th>
                  <th className="px-5 py-4 font-semibold">Project</th>
                  <th className="px-5 py-4 font-semibold">Dept / Class</th>
                  <th className="px-5 py-4 font-semibold">Room</th>
                  <th className="px-5 py-4 font-semibold">Attendance</th>
                  <th className="px-5 py-4 font-semibold text-center">Certificate</th>
                  <th className="px-5 py-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((t) => (
                  <tr key={t.id} className="table-row">
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={() => setDetailsTeam(t)}
                        className="text-left group cursor-pointer"
                      >
                        <p className="font-semibold text-[var(--text-heading)] group-hover:text-[var(--accent)] transition-colors">
                          {t.teamName}
                        </p>
                        <p className="type-mono-id text-[var(--text-muted)]">
                          {t.teamCode} · {t.leaderName || '—'}
                        </p>
                      </button>
                    </td>
                    <td className="px-5 py-4 max-w-[240px]">
                      <p className="text-[var(--text-primary)] font-medium truncate" title={t.projectTitle}>
                        {t.projectTitle}
                      </p>
                      <p className="text-sm text-[var(--text-muted)] truncate">{t.subject}</p>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <p className="text-[var(--text-primary)]">
                        {t.department} · Sec {t.section}
                      </p>
                      <p className="text-sm text-[var(--text-muted)]">{t.className}</p>
                    </td>
                    <td className="px-5 py-4 font-mono text-sm whitespace-nowrap">
                      {t.roomNo ? (
                        <Badge variant="accent" className="font-mono whitespace-nowrap">
                          {t.roomNo}
                        </Badge>
                      ) : (
                        <span className="text-[var(--text-muted)]">Unassigned</span>
                      )}
                    </td>
                    <td className="px-5 py-4 tabular-nums text-sm whitespace-nowrap">
                      <span className="text-[var(--text-heading)] font-semibold">{t.presentCount}</span>
                      <span className="text-[var(--text-muted)]"> / {t.members.length} present</span>
                    </td>
                    <td className="px-5 py-4 text-center whitespace-nowrap">
                      <button
                        type="button"
                        disabled={togglingCertId === t.id}
                        onClick={() => void handleToggleCert(t)}
                        aria-pressed={t.certificateApproved}
                        title={
                          t.certificateApproved
                            ? 'Click to withhold certificate'
                            : 'Click to release certificate'
                        }
                        className="inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] hover:bg-[var(--bg-interactive-hover)] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {t.certificateApproved ? (
                          <CheckSquare className="w-4 h-4 theme-accent-text shrink-0" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-sm font-medium text-[var(--text-primary)]">
                          {t.certificateApproved ? 'Released' : 'Pending'}
                        </span>
                      </button>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailsTeam(t)}
                          title="View team details"
                          aria-label={`View details for ${t.teamName}`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer"
                        >
                          <Eye className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrTeam(t)}
                          title="View Team & Student QR Codes"
                          aria-label={`View QR codes for ${t.teamName}`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer"
                        >
                          <QrCode className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          title="Edit team"
                          aria-label={`Edit ${t.teamName}`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(t)}
                          title="Delete team"
                          aria-label={`Delete ${t.teamName}`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {paginated.map((t) => (
              <div
                key={t.id}
                className="rounded-[var(--radius-md)] theme-surface p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setDetailsTeam(t)}
                      className="text-left font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      {t.teamName}
                    </button>
                    <p className="type-mono-id text-[var(--text-muted)]">
                      {t.teamCode} · {t.department}-{t.section}
                    </p>
                  </div>
                  <Badge variant={t.roomNo ? 'accent' : 'neutral'} className="font-mono shrink-0">
                    {t.roomNo || 'No Room'}
                  </Badge>
                </div>

                <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{t.projectTitle}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <span className="tabular-nums">
                    Attendance: <strong className="text-[var(--text-primary)]">{t.presentCount}/{t.members.length}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={togglingCertId === t.id}
                    onClick={() => void handleToggleCert(t)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] cursor-pointer"
                  >
                    {t.certificateApproved ? (
                      <CheckSquare className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
                    )}
                    <span>{t.certificateApproved ? 'Cert Released' : 'Cert Pending'}</span>
                  </button>
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => setDetailsTeam(t)}>
                      Details
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setQrTeam(t)}>
                      QR
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openEdit(t)}>
                      Edit
                    </Button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(t)}
                    aria-label={`Delete ${t.teamName}`}
                    className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      {/* Multi-Step Add Team Modal */}
      <TeamFormModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        rooms={rooms}
        busy={busy}
        onCreate={handleCreate}
      />

      {/* Excel Pre-Import Preview & Upload Modal */}
      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        existingTeams={teams}
        onImport={handleBulkImport}
      />

      {/* Team Details Drawer */}
      <TeamDetailsDrawer
        team={detailsTeam ? teams.find((t) => t.id === detailsTeam.id) ?? detailsTeam : null}
        onClose={() => setDetailsTeam(null)}
        onEdit={openEdit}
        onViewQr={(t) => setQrTeam(t)}
        onToggleCertificate={(t) => void handleToggleCert(t)}
        onRequestDelete={(t) => setDeleteTarget(t)}
        onChangeLeader={handleChangeLeader}
        onResendInvite={handleResendInvite}
        onToggleLeaderAccess={handleToggleLeaderAccess}
        onReviewClaim={handleReviewClaim}
        togglingCert={Boolean(detailsTeam && togglingCertId === detailsTeam.id)}
      />

      {/* Edit Team Modal */}
      <Modal
        open={Boolean(editTeam)}
        onClose={requestCloseEdit}
        title={`Edit ${editTeam?.teamName || 'Team'}`}
        subtitle="Changes sync immediately to the student portal and member metadata."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Team Name">
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={editForm.teamName}
                onChange={(e) => setEditForm({ ...editForm, teamName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Project Title">
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={editForm.projectTitle}
                onChange={(e) => setEditForm({ ...editForm, projectTitle: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Department">
              <input
                type="text"
                required
                minLength={2}
                maxLength={40}
                value={editForm.department}
                onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Section">
              <input
                type="text"
                required
                minLength={1}
                maxLength={20}
                value={editForm.section}
                onChange={(e) => setEditForm({ ...editForm, section: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Subject">
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={editForm.subject}
                onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Class">
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={editForm.className}
                onChange={(e) => setEditForm({ ...editForm, className: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Room No">
            <select
              value={editForm.roomNo}
              onChange={(e) => setEditForm({ ...editForm, roomNo: e.target.value })}
              className={inputClass}
            >
              <option value="">Unassigned</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.roomNo}>
                  {r.roomNo} ({r.building}, {r.floor})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Project Description" hint="Max 1,200 chars">
            <textarea
              rows={3}
              maxLength={1200}
              value={editForm.projectDescription}
              onChange={(e) => setEditForm({ ...editForm, projectDescription: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={requestCloseEdit} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!isEditDirty}>
              {busy ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={discardEditOpen}
        onClose={() => setDiscardEditOpen(false)}
        onConfirm={() => {
          setDiscardEditOpen(false);
          setEditTeam(null);
        }}
        title="Discard unsaved team changes?"
        description="You modified this team's details. Closing will revert those unsaved edits."
        confirmLabel="Discard Changes"
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        busy={deleteBusy}
        title={`Delete ${deleteTarget?.teamName ?? 'Team'}?`}
        description={
          deleteTarget
            ? `This permanently deletes ${deleteTarget.teamName} (${deleteTarget.teamCode}), its ${deleteTarget.members.length} registered student record(s), and any associated judge evaluations.`
            : ''
        }
        confirmLabel="Delete Team"
      />

      <QrManagementModal team={qrTeam} onClose={() => setQrTeam(null)} onToast={onToast} />
    </div>
  );
};
