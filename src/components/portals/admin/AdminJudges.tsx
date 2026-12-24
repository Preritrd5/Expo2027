import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import {
  downloadJudgeImportTemplate,
  exportToExcel,
} from '../../../lib/excelUtils.ts';
import type { JudgeImportHeader, RawGenericSheetRow } from '../../../shared/excelSchemas.ts';
import type { EvaluationCriterion } from '../../../shared/types.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  ProgressBar,
  TabGroup,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';
import {
  FileSpreadsheetLoader,
  SkeletonStatGrid,
  SkeletonTable,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCard } from './AdminShared.tsx';
import { DirectoryImportModal } from './DirectoryImportModal.tsx';
import {
  attachOfficialRanks,
  calcRate,
  formatCriteriaSummary,
  getAccountStatusDisplay,
  type AdminJudge,
  type AdminNavigationHint,
  type AdminRoom,
  type AdminTeam,
  type EvalRow,
  type RankedEvalRow,
} from './adminUtils.ts';

type JudgesSubTab = 'judges' | 'coverage' | 'marks';
type EvalStatusFilter = 'ALL' | 'EVALUATED' | 'PENDING';
type JudgeAccountFilter =
  | 'ALL'
  | 'pending_approval'
  | 'activated'
  | 'not_activated'
  | 'disabled';

export const AdminJudges: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [judges, setJudges] = useState<AdminJudge[]>([]);
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>([]);
  const [evalRows, setEvalRows] = useState<EvalRow[]>([]);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<JudgesSubTab>('judges');
  const [judgeQuery, setJudgeQuery] = useState('');
  const [judgeStatusFilter, setJudgeStatusFilter] = useState<JudgeAccountFilter>('ALL');

  // Marks & Rankings filters + pagination
  const [marksQuery, setMarksQuery] = useState('');
  const [marksDept, setMarksDept] = useState('ALL');
  const [marksRoom, setMarksRoom] = useState('ALL');
  const [marksStatus, setMarksStatus] = useState<EvalStatusFilter>('ALL');
  const [marksPage, setMarksPage] = useState(1);
  const [marksPageSize, setMarksPageSize] = useState(10);

  // Dialog states
  const [addOpen, setAddOpen] = useState(false);
  const [editJudgeTarget, setEditJudgeTarget] = useState<AdminJudge | null>(null);
  const [viewJudgeTarget, setViewJudgeTarget] = useState<AdminJudge | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [exportJudgesBusy, setExportJudgesBusy] = useState(false);
  const [accessBusyId, setAccessBusyId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [busyAdd, setBusyAdd] = useState(false);

  const [assignJudge, setAssignJudge] = useState<AdminJudge | null>(null);
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);
  const [selectedTeams, setSelectedTeams] = useState<string[]>([]);
  const [teamAssignQuery, setTeamAssignQuery] = useState('');
  const [busyAssign, setBusyAssign] = useState(false);

  const [confirmJudge, setConfirmJudge] = useState<AdminJudge | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [detailRow, setDetailRow] = useState<RankedEvalRow | null>(null);

  const [jForm, setJForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    designation: '',
    organization: '',
    department: '',
    expertise: 'Project Evaluation',
    assignedRooms: '',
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
      const [jRes, eRes, rRes, tRes] = await Promise.all([
        apiFetch<{ judges: AdminJudge[]; criteria: EvaluationCriterion[] }>('/api/admin/judges', {
          signal: controller.signal,
        }),
        apiFetch<{ rows: EvalRow[] }>('/api/admin/evaluations', { signal: controller.signal }),
        apiFetch<{ rooms: AdminRoom[] }>('/api/admin/rooms', { signal: controller.signal }),
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams', { signal: controller.signal }),
      ]);
      if (!controller.signal.aborted) {
        setJudges(jRes.judges);
        setCriteria(jRes.criteria);
        setEvalRows(eRes.rows);
        setRooms(rRes.rooms);
        setTeams(tRes.teams);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load judges and marks';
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

  useEffect(() => {
    if (!navigationHint || navigationHint.tab !== 'judges') return;
    if (
      navigationHint.subTab === 'judges' ||
      navigationHint.subTab === 'coverage' ||
      navigationHint.subTab === 'marks'
    ) {
      setSubTab(navigationHint.subTab);
    }
    if (navigationHint.filter === 'pending') setMarksStatus('PENDING');
    if (navigationHint.openModal === 'add-judge') setAddOpen(true);
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const rankedRows = useMemo(() => attachOfficialRanks(evalRows), [evalRows]);
  const evaluatedTeamsCount = useMemo(
    () => rankedRows.filter((r) => r.evalCount > 0).length,
    [rankedRows],
  );
  const totalSubmissions = useMemo(
    () => rankedRows.reduce((s, r) => s + r.evalCount, 0),
    [rankedRows],
  );
  const evaluationPct = calcRate(evaluatedTeamsCount, rankedRows.length);

  const roomCoverage = useMemo(() => {
    return rooms.map((room) => {
      const assignedJudges = judges.filter((j) =>
        j.assignedRooms.some((r) => r.toUpperCase() === room.roomNo.toUpperCase()),
      );
      const roomEvalRows = rankedRows.filter(
        (r) => r.roomNo.toUpperCase() === room.roomNo.toUpperCase(),
      );
      const evaluatedInRoom = roomEvalRows.filter((r) => r.evalCount > 0).length;
      return {
        room,
        assignedJudges,
        totalTeams: room.teams.length,
        evaluatedInRoom,
      };
    });
  }, [rooms, judges, rankedRows]);

  const uncoveredRoomsCount = useMemo(
    () => roomCoverage.filter((c) => c.totalTeams > 0 && c.assignedJudges.length === 0).length,
    [roomCoverage],
  );

  const filteredJudges = useMemo(() => {
    const q = judgeQuery.trim().toLowerCase();
    return judges.filter((j) => {
      const st = j.isActive === false ? 'disabled' : j.accountStatus ?? 'not_activated';
      if (judgeStatusFilter !== 'ALL' && st !== judgeStatusFilter) return false;
      if (!q) return true;
      return (
        j.fullName.toLowerCase().includes(q) ||
        j.organization.toLowerCase().includes(q) ||
        (j.designation ?? '').toLowerCase().includes(q) ||
        (j.department ?? '').toLowerCase().includes(q) ||
        (j.expertise ?? j.specialization).toLowerCase().includes(q) ||
        j.email.toLowerCase().includes(q) ||
        j.assignedRooms.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [judges, judgeQuery, judgeStatusFilter]);

  const marksDepartments = useMemo(
    () => Array.from(new Set(rankedRows.map((r) => r.department).filter(Boolean))).sort(),
    [rankedRows],
  );
  const marksRooms = useMemo(
    () => Array.from(new Set(rankedRows.map((r) => r.roomNo).filter(Boolean))).sort(),
    [rankedRows],
  );

  const filteredMarks = useMemo(() => {
    const q = marksQuery.trim().toLowerCase();
    return rankedRows.filter((r) => {
      if (marksDept !== 'ALL' && r.department !== marksDept) return false;
      if (marksRoom !== 'ALL' && r.roomNo !== marksRoom) return false;
      if (marksStatus === 'EVALUATED' && r.evalCount === 0) return false;
      if (marksStatus === 'PENDING' && r.evalCount > 0) return false;
      if (!q) return true;
      return (
        r.teamName.toLowerCase().includes(q) ||
        r.teamCode.toLowerCase().includes(q) ||
        r.projectTitle.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.roomNo.toLowerCase().includes(q)
      );
    });
  }, [rankedRows, marksQuery, marksDept, marksRoom, marksStatus]);

  useEffect(() => {
    setMarksPage(1);
  }, [marksQuery, marksDept, marksRoom, marksStatus, marksPageSize]);

  const pagedMarks = useMemo(() => {
    const start = (marksPage - 1) * marksPageSize;
    return filteredMarks.slice(start, start + marksPageSize);
  }, [filteredMarks, marksPage, marksPageSize]);

  const hasMarksFilters =
    marksQuery.trim() !== '' ||
    marksDept !== 'ALL' ||
    marksRoom !== 'ALL' ||
    marksStatus !== 'ALL';

  const openAddJudge = () => {
    setEditJudgeTarget(null);
    setAddError(null);
    setJForm({
      fullName: '',
      email: '',
      phone: '',
      designation: '',
      organization: '',
      department: '',
      expertise: 'Project Evaluation',
      assignedRooms: '',
    });
    setAddOpen(true);
  };

  const openEditJudge = (j: AdminJudge) => {
    setEditJudgeTarget(j);
    setAddError(null);
    setJForm({
      fullName: j.fullName,
      email: j.email,
      phone: j.phone ?? '',
      designation: j.designation ?? '',
      organization: j.organization,
      department: j.department ?? '',
      expertise: j.expertise ?? j.specialization,
      assignedRooms: j.assignedRooms.join(', '),
    });
    setAddOpen(true);
  };

  const handleAddJudge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAdd) return;
    const email = jForm.email.trim().toLowerCase();
    if (!jForm.fullName.trim() || jForm.fullName.trim().length < 2) {
      setAddError('Enter judge full name (min 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setAddError('Enter a valid email address.');
      return;
    }
    if (!jForm.organization.trim() || jForm.organization.trim().length < 2) {
      setAddError('Enter judge organization.');
      return;
    }
    if (
      judges.some((j) => j.id !== editJudgeTarget?.id && j.email.toLowerCase() === email)
    ) {
      setAddError('A judge with this email already exists.');
      return;
    }

    setBusyAdd(true);
    setAddError(null);
    try {
      const roomList = jForm.assignedRooms
        .split(',')
        .map((x) => x.trim().toUpperCase())
        .filter(Boolean);
      const payload = {
        fullName: jForm.fullName.trim(),
        email,
        phone: jForm.phone.trim(),
        designation: jForm.designation.trim(),
        organization: jForm.organization.trim(),
        department: jForm.department.trim(),
        expertise: jForm.expertise.trim() || 'Project Evaluation',
        assignedRooms: roomList,
      };
      if (editJudgeTarget) {
        await apiFetch(`/api/admin/judges/${editJudgeTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onToast('success', `Updated judge ${jForm.fullName.trim()}.`);
      } else {
        await apiFetch('/api/admin/judges', {
          method: 'POST',
          body: JSON.stringify({ ...payload, assignedTeamIds: [] }),
        });
        onToast(
          'success',
          `Registered judge ${jForm.fullName.trim()}. They can verify their email via /judge/signup.`,
        );
      }
      setAddOpen(false);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save judge';
      setAddError(msg);
      onToast('error', msg);
    } finally {
      setBusyAdd(false);
    }
  };

  const handleToggleJudgeAccess = async (j: AdminJudge, enabled: boolean) => {
    setAccessBusyId(j.id);
    try {
      await apiFetch(`/api/admin/judges/${j.id}/access`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      });
      onToast(
        'success',
        enabled
          ? `Enabled Judge Portal access for ${j.fullName}.`
          : `Disabled Judge Portal access for ${j.fullName}.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update judge access');
    } finally {
      setAccessBusyId(null);
    }
  };

  const handleReviewJudgeClaim = async (j: AdminJudge, action: 'approve' | 'reject') => {
    setAccessBusyId(j.id);
    try {
      await apiFetch('/api/admin/account-claims/review', {
        method: 'POST',
        body: JSON.stringify({
          claimId: j.pendingClaimId,
          registrationId: j.id,
          role: 'judge',
          action,
        }),
      });
      onToast(
        'success',
        action === 'approve'
          ? `Approved Judge Portal account for ${j.fullName}.`
          : `Rejected account claim for ${j.fullName}.`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not review judge claim.');
    } finally {
      setAccessBusyId(null);
    }
  };

  const handleCommitBulkJudges = async (rows: RawGenericSheetRow<JudgeImportHeader>[]) => {
    try {
      const res = await apiFetch<{ importedJudges: number }>('/api/admin/judges/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      onToast('success', `Imported ${res.importedJudges} judge(s).`);
      await load();
      return { ok: true, count: res.importedJudges };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Import failed.' };
    }
  };

  const handleExportJudges = async () => {
    if (exportJudgesBusy) return;
    setExportJudgesBusy(true);
    try {
      await exportToExcel(
        filteredJudges.map((j) => ({
          FullName: j.fullName,
          Email: j.email,
          Phone: j.phone ?? '',
          Designation: j.designation ?? '',
          Organization: j.organization,
          Department: j.department ?? '',
          Expertise: j.expertise ?? j.specialization,
          AssignedRooms: j.assignedRooms.join(', '),
          Evaluations: j.evalCount,
          AccountStatus: getAccountStatusDisplay(j.accountStatus, j.isActive === false).label,
        })),
        'Judges',
        'Innovnexus_Judges_Registered.xlsx',
      );
      onToast('success', `Exported ${filteredJudges.length} judge record(s).`);
    } catch {
      onToast('error', 'Failed to export judges workbook.');
    } finally {
      setExportJudgesBusy(false);
    }
  };

  const openAssign = (j: AdminJudge) => {
    setAssignJudge(j);
    setSelectedRooms(j.assignedRooms);
    setSelectedTeams(j.assignedTeamIds);
    setTeamAssignQuery('');
  };

  const handleSaveAssign = async () => {
    if (!assignJudge || busyAssign) return;
    setBusyAssign(true);
    try {
      await apiFetch(`/api/admin/judges/${assignJudge.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedRooms: selectedRooms, assignedTeamIds: selectedTeams }),
      });
      onToast('success', `Updated assignments for ${assignJudge.fullName}.`);
      setAssignJudge(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Assignment failed');
    } finally {
      setBusyAssign(false);
    }
  };

  const handleDeleteJudge = async () => {
    if (!confirmJudge || busyDelete) return;
    setBusyDelete(true);
    try {
      await apiFetch(`/api/admin/judges/${confirmJudge.id}`, { method: 'DELETE' });
      onToast('success', `Removed judge ${confirmJudge.fullName}.`);
      setConfirmJudge(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not remove judge');
    } finally {
      setBusyDelete(false);
    }
  };

  const [exportingMarks, setExportingMarks] = useState(false);

  const exportMarks = async () => {
    if (exportingMarks) return;
    setExportingMarks(true);
    const source = hasMarksFilters ? filteredMarks : rankedRows;
    try {
      await exportToExcel(
        source.map((r) => ({
          OfficialRank: r.officialRank ?? '—',
          TeamCode: r.teamCode,
          TeamName: r.teamName,
          ProjectTitle: r.projectTitle,
          Department: r.department,
          Section: r.section,
          RoomNo: r.roomNo,
          Evaluations: r.evalCount,
          AverageScore: r.evalCount > 0 ? r.avgScore : 'Pending',
          OutOf: r.maxTotal,
        })),
        'Marks',
        hasMarksFilters ? 'Innovnexus_Marks_Filtered.xlsx' : 'Innovnexus_Marks_Summary.xlsx',
      );
      onToast('success', `Exported ${source.length} team evaluation row(s).`);
    } catch {
      onToast('error', 'Failed to export marks Excel file.');
    } finally {
      setExportingMarks(false);
    }
  };

  const filteredAssignTeams = useMemo(() => {
    const q = teamAssignQuery.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.roomNo.toLowerCase().includes(q),
    );
  }, [teams, teamAssignQuery]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading judges and evaluations">
        <SkeletonStatGrid count={4} />
        <SkeletonTable
          columns={['Judge', 'Assigned Rooms', 'Evaluations', 'Status', 'Actions']}
          rows={5}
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
          Retry Judges &amp; Marks
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Judges & Evaluations"
        description="Manage judge accounts, verify room coverage, track scoring progress, and review official project rankings."
        badge={<Badge variant="accent" className="font-mono">{evaluationPct}% Evaluated</Badge>}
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
                void downloadJudgeImportTemplate()
                  .catch(() => onToast('error', 'Failed to download judge template.'))
                  .finally(() => setTemplateBusy(false));
              }}
            >
              {!templateBusy && <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
              Template
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={exportJudgesBusy}
              disabled={filteredJudges.length === 0 || exportJudgesBusy}
              onClick={() => void handleExportJudges()}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Judges
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={exportingMarks}
              loadingIcon={<FileSpreadsheetLoader />}
              disabled={rankedRows.length === 0 || exportingMarks}
              onClick={() => void exportMarks()}
            >
              {!exportingMarks && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              {exportingMarks ? 'Preparing Excel...' : 'Export Marks'}
            </Button>
            <Button size="sm" variant="primary" onClick={openAddJudge}>
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Judge
            </Button>
          </>
        }
      />

      {/* Overview Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <AdminStatCard
          label="Registered Judges"
          value={judges.length}
          sub={`${totalSubmissions} submitted evaluation(s)`}
          icon={ClipboardCheck}
          onClick={() => setSubTab('judges')}
        />
        <AdminStatCard
          label="Evaluated Teams"
          value={evaluatedTeamsCount}
          sub={`of ${rankedRows.length} teams (${evaluationPct}%)`}
          icon={CheckCircle2}
          onClick={() => setSubTab('marks')}
        />
        <AdminStatCard
          label="Awaiting Evaluation"
          value={Math.max(0, rankedRows.length - evaluatedTeamsCount)}
          sub="Teams without scores yet"
          icon={ClipboardList}
          onClick={() => {
            setSubTab('marks');
            setMarksStatus('PENDING');
          }}
        />
        <AdminStatCard
          label="Rooms Without Judges"
          value={uncoveredRoomsCount}
          sub={`Out of ${rooms.length} expo halls`}
          icon={MapPin}
          onClick={() => setSubTab('coverage')}
        />
      </div>

      {/* Sub-navigation */}
      <div className="overflow-x-auto">
        <TabGroup
          ariaLabel="Judges and marks sections"
          activeId={subTab}
          onChange={(id) => setSubTab(id as JudgesSubTab)}
          tabs={[
            { id: 'judges', label: `Judges (${judges.length})` },
            { id: 'coverage', label: `Room Coverage (${rooms.length})` },
            { id: 'marks', label: `Marks & Rankings (${rankedRows.length})` },
          ]}
        />
      </div>

      {/* SUBTAB 1: JUDGES */}
      {subTab === 'judges' && (
        <div className="space-y-4">
          <AdminFilterBar
            search={judgeQuery}
            onSearchChange={setJudgeQuery}
            searchPlaceholder="Search judge, designation, organization, expertise, or room..."
            searchAriaLabel="Search judges"
            resultCount={filteredJudges.length}
            totalCount={judges.length}
            unitLabel="judges"
            hasActiveFilters={judgeQuery.trim() !== '' || judgeStatusFilter !== 'ALL'}
            onResetFilters={() => {
              setJudgeQuery('');
              setJudgeStatusFilter('ALL');
            }}
            filters={
              <select
                aria-label="Filter judges by account status"
                value={judgeStatusFilter}
                onChange={(e) => setJudgeStatusFilter(e.target.value as JudgeAccountFilter)}
                className={selectClass}
              >
                <option value="ALL">All Account Statuses</option>
                <option value="pending_approval">Approval Pending</option>
                <option value="activated">Activated</option>
                <option value="not_activated">Not Activated</option>
                <option value="disabled">Disabled</option>
              </select>
            }
          />

          {filteredJudges.length === 0 ? (
            <EmptyState
              title={judges.length === 0 ? 'No judges added yet' : 'No matching judges'}
              description={
                judges.length === 0
                  ? 'Register internal or external judges manually or via Excel.'
                  : 'Clear filters to view all judges.'
              }
              actionLabel={judges.length === 0 ? 'Add First Judge' : 'Reset Filters'}
              onAction={() =>
                judges.length === 0
                  ? openAddJudge()
                  : (() => {
                      setJudgeQuery('');
                      setJudgeStatusFilter('ALL');
                    })()
              }
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredJudges.map((j) => {
                const statusInfo = getAccountStatusDisplay(j.accountStatus, j.isActive === false);
                const enabled = j.isActive !== false;
                const busyAccess = accessBusyId === j.id;
                return (
                  <Card key={j.id} padding="md" className="flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="type-card-title truncate">{j.fullName}</h4>
                          <p className="type-caption mt-0.5 truncate">
                            {j.designation ? `${j.designation} · ` : ''}
                            {j.organization}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                            {j.expertise || j.specialization}
                            {j.department ? ` · ${j.department}` : ''}
                          </p>
                        </div>
                        <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                      </div>

                      <div className="text-xs text-[var(--text-subtle)] space-y-0.5">
                        <p className="truncate">{j.email}</p>
                        {j.phone && (
                          <p className="inline-flex items-center gap-1 font-mono">
                            <Phone className="w-3 h-3" aria-hidden="true" />
                            {j.phone}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {j.assignedRooms.length === 0 ? (
                          <Badge variant="warning">No rooms assigned</Badge>
                        ) : (
                          j.assignedRooms.map((rm) => (
                            <Badge key={rm} variant="accent" className="font-mono">
                              {rm}
                            </Badge>
                          ))
                        )}
                      </div>

                      <p className="text-xs text-[var(--text-muted)] tabular-nums">
                        Specific teams: {j.assignedTeamIds.length} · Submitted evaluations: {j.evalCount}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => openAssign(j)}>
                          Assign
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setViewJudgeTarget(j)}>
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEditJudge(j)}>
                          <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {(j.pendingClaimId || j.accountStatus === 'pending_approval') && (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              loading={busyAccess}
                              disabled={busyAccess}
                              onClick={() => void handleReviewJudgeClaim(j, 'approve')}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busyAccess}
                              onClick={() => void handleReviewJudgeClaim(j, 'reject')}
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              Reject
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant={enabled ? 'outline' : 'primary'}
                          loading={busyAccess}
                          disabled={busyAccess}
                          onClick={() => void handleToggleJudgeAccess(j, !enabled)}
                        >
                          {enabled ? (
                            <>
                              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                              Disable
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              Enable
                            </>
                          )}
                        </Button>
                        <button
                          type="button"
                          onClick={() => setConfirmJudge(j)}
                          aria-label={`Remove judge ${j.fullName}`}
                          title="Remove judge"
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: ROOM COVERAGE */}
      {subTab === 'coverage' && (
        <div className="space-y-4">
          {uncoveredRoomsCount > 0 && (
            <Alert variant="warning">
              {uncoveredRoomsCount} occupied expo room(s) currently have no assigned judge.
            </Alert>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {roomCoverage.map(({ room, assignedJudges, totalTeams, evaluatedInRoom }) => {
              const needsJudge = totalTeams > 0 && assignedJudges.length === 0;
              return (
                <Card key={room.id} padding="md" className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-base text-[var(--text-primary)]">
                          {room.roomNo}
                        </span>
                        <Badge variant="neutral" className="font-mono">
                          {totalTeams} team{totalTeams === 1 ? '' : 's'}
                        </Badge>
                        {needsJudge && (
                          <Badge variant="warning">
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            Needs Judge
                          </Badge>
                        )}
                      </div>
                      <p className="type-caption mt-0.5">
                        {room.building} · {room.floor}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
                      {evaluatedInRoom}/{totalTeams} scored
                    </span>
                  </div>

                  <ProgressBar
                    value={evaluatedInRoom}
                    max={totalTeams}
                    label={`${room.roomNo} evaluation completion`}
                  />

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {assignedJudges.length === 0 ? (
                      <span className="text-xs text-[var(--text-subtle)]">
                        No judges assigned to this room.
                      </span>
                    ) : (
                      assignedJudges.map((j) => (
                        <Badge key={j.id} variant="info">
                          {j.fullName} ({j.evalCount} evals)
                        </Badge>
                      ))
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 3: MARKS & RANKINGS */}
      {subTab === 'marks' && (
        <div className="space-y-4">
          <Card padding="sm" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Rubric: {formatCriteriaSummary(criteria)}
              </span>
              <span className="font-mono text-[var(--text-muted)] tabular-nums">
                {evaluatedTeamsCount} / {rankedRows.length} teams evaluated ({evaluationPct}%)
              </span>
            </div>
            <ProgressBar
              value={evaluatedTeamsCount}
              max={rankedRows.length}
              label="Evaluation progress"
            />
          </Card>

          <AdminFilterBar
            search={marksQuery}
            onSearchChange={setMarksQuery}
            searchPlaceholder="Search team, ID, project, or room..."
            searchAriaLabel="Search evaluation marks"
            resultCount={filteredMarks.length}
            totalCount={rankedRows.length}
            unitLabel="teams"
            hasActiveFilters={hasMarksFilters}
            onResetFilters={() => {
              setMarksQuery('');
              setMarksDept('ALL');
              setMarksRoom('ALL');
              setMarksStatus('ALL');
            }}
            filters={
              <>
                <select
                  aria-label="Filter marks by department"
                  value={marksDept}
                  onChange={(e) => setMarksDept(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Departments</option>
                  {marksDepartments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter marks by room"
                  value={marksRoom}
                  onChange={(e) => setMarksRoom(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Rooms</option>
                  {marksRooms.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by evaluation status"
                  value={marksStatus}
                  onChange={(e) => setMarksStatus(e.target.value as EvalStatusFilter)}
                  className={selectClass}
                >
                  <option value="ALL">All Statuses</option>
                  <option value="EVALUATED">Evaluated Only</option>
                  <option value="PENDING">Awaiting Score</option>
                </select>
              </>
            }
          />

          {filteredMarks.length === 0 ? (
            <EmptyState
              title="No matching evaluation rows"
              description="Reset filters to view all official project rankings and scores."
              actionLabel="Reset Filters"
              onAction={() => {
                setMarksQuery('');
                setMarksDept('ALL');
                setMarksRoom('ALL');
                setMarksStatus('ALL');
              }}
            />
          ) : (
            <>
              <div className="hidden md:block table-shell overflow-x-auto">
                <table className="w-full text-[15px] text-left min-w-[820px]">
                  <thead className="table-head">
                    <tr>
                      <th className="px-5 py-4 font-semibold">Official Rank</th>
                      <th className="px-5 py-4 font-semibold">Team</th>
                      <th className="px-5 py-4 font-semibold">Project</th>
                      <th className="px-5 py-4 font-semibold">Room</th>
                      <th className="px-5 py-4 font-semibold">Evaluations</th>
                      <th className="px-5 py-4 font-semibold text-right">Avg Marks</th>
                      <th className="px-5 py-4 font-semibold text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedMarks.map((r) => (
                      <tr key={r.teamId} className="table-row">
                        <td className="px-5 py-4 font-mono text-sm whitespace-nowrap">
                          {r.officialRank !== null ? (
                            <Badge
                              variant={r.officialRank <= 3 ? 'accent' : 'neutral'}
                              className="font-mono"
                            >
                              #{r.officialRank}
                            </Badge>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-5 py-4 whitespace-nowrap">
                          <p className="font-semibold text-[var(--text-heading)]">{r.teamName}</p>
                          <p className="type-mono-id text-[var(--text-muted)]">
                            {r.teamCode} · {r.department}-{r.section}
                          </p>
                        </td>
                        <td className="px-5 py-4 text-[var(--text-primary)] max-w-[240px] truncate">
                          {r.projectTitle}
                        </td>
                        <td className="px-5 py-4 font-mono text-sm theme-accent-text whitespace-nowrap">
                          {r.roomNo}
                        </td>
                        <td className="px-5 py-4 text-sm font-mono tabular-nums text-[var(--text-secondary)]">
                          {r.evalCount}
                        </td>
                        <td className="px-5 py-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          {r.evalCount > 0 ? (
                            <span className="text-[var(--text-heading)]">
                              {r.avgScore} <span className="text-[var(--text-muted)] font-normal">/ {r.maxTotal}</span>
                            </span>
                          ) : (
                            <span className="text-sm font-sans font-normal text-[var(--text-muted)]">
                              Pending
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-right whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={r.evalCount === 0}
                            onClick={() => setDetailRow(r)}
                          >
                            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                            Breakdown
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 gap-3 md:hidden">
                {pagedMarks.map((r) => (
                  <div
                    key={r.teamId}
                    className="rounded-[var(--radius-md)] theme-surface p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {r.officialRank !== null && (
                            <Badge variant={r.officialRank <= 3 ? 'accent' : 'neutral'} className="font-mono">
                              #{r.officialRank}
                            </Badge>
                          )}
                          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {r.teamName}
                          </p>
                        </div>
                        <p className="type-mono-id text-[var(--text-muted)] mt-0.5">
                          {r.teamCode} · {r.department}-{r.section} · {r.roomNo}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-mono text-sm font-semibold tabular-nums">
                        {r.evalCount > 0 ? (
                          <span>
                            {r.avgScore}
                            <span className="text-xs font-normal text-[var(--text-subtle)]">
                              /{r.maxTotal}
                            </span>
                          </span>
                        ) : (
                          <Badge variant="neutral">Pending</Badge>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                      {r.projectTitle}
                    </p>
                    <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--text-subtle)] tabular-nums">
                        {r.evalCount} evaluation{r.evalCount === 1 ? '' : 's'}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={r.evalCount === 0}
                        onClick={() => setDetailRow(r)}
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        Breakdown
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <AdminPagination
                page={marksPage}
                pageSize={marksPageSize}
                totalItems={filteredMarks.length}
                onPageChange={setMarksPage}
                onPageSizeChange={setMarksPageSize}
              />
            </>
          )}
        </div>
      )}

      {/* Add / Edit Judge Modal (NO password field — self-service /judge/signup) */}
      <Modal
        open={addOpen}
        onClose={() => !busyAdd && setAddOpen(false)}
        title={editJudgeTarget ? `Edit Judge — ${editJudgeTarget.fullName}` : 'Register Judge'}
        subtitle="Registered judges verify their email and create credentials via /judge/signup."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleAddJudge} className="space-y-4">
          {addError && <Alert variant="error">{addError}</Alert>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Full Name">
              <input
                type="text"
                required
                value={jForm.fullName}
                onChange={(e) => setJForm({ ...jForm, fullName: e.target.value })}
                className={inputClass}
                placeholder="Dr. Elena Voss"
              />
            </Field>
            <Field label="Email Address">
              <input
                type="email"
                required
                value={jForm.email}
                onChange={(e) => setJForm({ ...jForm, email: e.target.value })}
                className={inputClass}
                placeholder="judge@organization.org"
              />
            </Field>
            <Field label="Phone Number" hint="Optional">
              <input
                type="text"
                value={jForm.phone}
                onChange={(e) => setJForm({ ...jForm, phone: e.target.value })}
                className={inputClass}
                placeholder="9845099887"
              />
            </Field>
            <Field label="Designation" hint="Role or Title">
              <input
                type="text"
                value={jForm.designation}
                onChange={(e) => setJForm({ ...jForm, designation: e.target.value })}
                className={inputClass}
                placeholder="Principal Architect / Assoc. Prof"
              />
            </Field>
            <Field label="Organization">
              <input
                type="text"
                required
                value={jForm.organization}
                onChange={(e) => setJForm({ ...jForm, organization: e.target.value })}
                className={inputClass}
                placeholder="Company or Institution"
              />
            </Field>
            <Field label="Department" hint="Optional">
              <input
                type="text"
                value={jForm.department}
                onChange={(e) => setJForm({ ...jForm, department: e.target.value })}
                className={inputClass}
                placeholder="CSE / Research Lab"
              />
            </Field>
          </div>
          <Field label="Expertise">
            <input
              type="text"
              value={jForm.expertise}
              onChange={(e) => setJForm({ ...jForm, expertise: e.target.value })}
              className={inputClass}
              placeholder="AI & Embedded Systems"
            />
          </Field>
          <Field label="Assigned Room Numbers" hint="Comma-separated">
            <input
              type="text"
              value={jForm.assignedRooms}
              onChange={(e) => setJForm({ ...jForm, assignedRooms: e.target.value })}
              className={inputClass}
              placeholder="C-101, C-102"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setAddOpen(false)} disabled={busyAdd}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busyAdd}>
              {busyAdd ? 'Saving...' : editJudgeTarget ? 'Save Changes' : 'Register Judge'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* View Judge Details Modal */}
      <Modal
        open={Boolean(viewJudgeTarget)}
        onClose={() => setViewJudgeTarget(null)}
        title={viewJudgeTarget?.fullName ?? 'Judge Details'}
        subtitle={
          viewJudgeTarget
            ? `${viewJudgeTarget.designation ? `${viewJudgeTarget.designation} · ` : ''}${viewJudgeTarget.organization}`
            : undefined
        }
        maxWidth="max-w-md"
      >
        {viewJudgeTarget && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Account Activation</span>
              <Badge
                variant={
                  getAccountStatusDisplay(
                    viewJudgeTarget.accountStatus,
                    viewJudgeTarget.isActive === false,
                  ).variant
                }
              >
                {
                  getAccountStatusDisplay(
                    viewJudgeTarget.accountStatus,
                    viewJudgeTarget.isActive === false,
                  ).label
                }
              </Badge>
            </div>
            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2">
              <p>
                <span className="text-[var(--text-muted)]">Email:</span>{' '}
                <strong className="text-[var(--text-primary)]">{viewJudgeTarget.email}</strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Phone:</span>{' '}
                <strong className="text-[var(--text-primary)]">
                  {viewJudgeTarget.phone || 'Not provided'}
                </strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Department:</span>{' '}
                <strong className="text-[var(--text-primary)]">
                  {viewJudgeTarget.department || 'External / Panel'}
                </strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Expertise:</span>{' '}
                <strong className="text-[var(--text-primary)]">
                  {viewJudgeTarget.expertise || viewJudgeTarget.specialization}
                </strong>
              </p>
              <p>
                <span className="text-[var(--text-muted)]">Evaluations Submitted:</span>{' '}
                <strong className="text-[var(--text-primary)] font-mono">
                  {viewJudgeTarget.evalCount}
                </strong>
              </p>
            </div>
          </div>
        )}
      </Modal>

      <DirectoryImportModal
        open={importOpen}
        kind="judges"
        onClose={() => setImportOpen(false)}
        existingEmails={judges.map((j) => j.email)}
        onCommitJudges={handleCommitBulkJudges}
      />

      {/* Assign Judge Modal */}
      <Modal
        open={Boolean(assignJudge)}
        onClose={() => !busyAssign && setAssignJudge(null)}
        title={`Assign ${assignJudge?.fullName || 'Judge'}`}
        subtitle="Select room numbers or specific team overrides for this evaluator."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5">
          <div>
            <p className="type-label mb-2">Assigned Rooms</p>
            {rooms.length === 0 ? (
              <p className="type-caption">No expo rooms created yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {rooms.map((r) => {
                  const active = selectedRooms.includes(r.roomNo);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setSelectedRooms((prev) =>
                          prev.includes(r.roomNo)
                            ? prev.filter((x) => x !== r.roomNo)
                            : [...prev, r.roomNo],
                        )
                      }
                      className={`min-h-[34px] px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-mono border cursor-pointer transition-colors ${
                        active
                          ? 'theme-accent-soft border'
                          : 'border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)]'
                      }`}
                    >
                      {r.roomNo} ({r.assignedCount})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="type-label">Specific Teams (optional override)</p>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {selectedTeams.length} selected
              </span>
            </div>
            <input
              type="search"
              value={teamAssignQuery}
              onChange={(e) => setTeamAssignQuery(e.target.value)}
              placeholder="Filter teams..."
              className={inputClass}
            />
            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
              {filteredAssignTeams.map((t) => {
                const active = selectedTeams.includes(t.id);
                return (
                  <label
                    key={t.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] cursor-pointer text-xs"
                  >
                    <span className="flex items-center gap-2 text-[var(--text-secondary)] min-w-0">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() =>
                          setSelectedTeams((prev) =>
                            prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                          )
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span className="truncate">
                        {t.teamName} ({t.teamCode})
                      </span>
                    </span>
                    <span className="font-mono text-[var(--text-subtle)] shrink-0">
                      {t.roomNo || 'Unassigned'}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setAssignJudge(null)} disabled={busyAssign}>
              Cancel
            </Button>
            <Button variant="primary" loading={busyAssign} onClick={() => void handleSaveAssign()}>
              {busyAssign ? 'Saving...' : 'Save Assignments'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Detailed Evaluation View */}
      <Modal
        open={Boolean(detailRow)}
        onClose={() => setDetailRow(null)}
        title={detailRow ? `${detailRow.teamName} — Evaluation Breakdown` : 'Evaluation Breakdown'}
        subtitle={
          detailRow
            ? `${detailRow.teamCode} · ${detailRow.projectTitle} · Room ${detailRow.roomNo}`
            : undefined
        }
        maxWidth="max-w-xl"
      >
        {detailRow && (
          <div className="space-y-4">
            <div className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] flex items-center justify-between gap-4">
              <div>
                <p className="type-caption">Average Score</p>
                <p className="type-stat text-2xl">
                  {detailRow.avgScore}{' '}
                  <span className="text-sm font-normal text-[var(--text-muted)]">
                    / {detailRow.maxTotal}
                  </span>
                </p>
              </div>
              <div className="text-right">
                <p className="type-caption">Official Rank</p>
                <p className="font-mono text-lg font-bold theme-accent-text">
                  {detailRow.officialRank !== null ? `#${detailRow.officialRank}` : '—'}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {detailRow.details.map((d, idx) => (
                <div
                  key={`${d.judgeName}-${idx}`}
                  className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {d.judgeName}
                    </span>
                    <Badge variant="accent" className="font-mono tabular-nums">
                      {d.totalScore} / {d.maxTotal}
                    </Badge>
                  </div>
                  <p className="type-body-sm">
                    {d.comments ? d.comments : 'No written comments provided.'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmJudge)}
        onClose={() => setConfirmJudge(null)}
        onConfirm={handleDeleteJudge}
        busy={busyDelete}
        title={`Remove Judge ${confirmJudge?.fullName ?? ''}?`}
        description="This removes the judge profile and room assignments. Previously submitted evaluation records remain preserved."
        confirmLabel="Remove Judge"
      />
    </div>
  );
};
