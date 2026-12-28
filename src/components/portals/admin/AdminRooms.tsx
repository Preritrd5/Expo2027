import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  MapPin,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import {
  downloadRoomImportTemplate,
  exportRoomAllocationExcel,
} from '../../../lib/excelUtils.ts';
import { downloadRoomAllocationPdf } from '../../../lib/pdfUtils.ts';
import { broadcastPortalSync, subscribePortalSync } from '../../../lib/portalSync.ts';
import type { RawGenericSheetRow, RoomImportHeader } from '../../../shared/excelSchemas.ts';
import type { Team } from '../../../shared/types.ts';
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
  inputClass,
  selectClass,
  selectCompactClass,
} from '../../ui/Primitives.tsx';
import {
  DocumentLoader,
  FileSpreadsheetLoader,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminStatCard } from './AdminShared.tsx';
import { RoomImportModal } from './RoomImportModal.tsx';
import type {
  AdminJudge,
  AdminNavigationHint,
  AdminRoom,
  AdminRoomsSummary,
  AutoAllocationStatus,
} from './adminUtils.ts';

type RoomFilter = 'ALL' | 'AVAILABLE' | 'FULL' | 'EMPTY';

interface AutoAllocationPreviewResponse {
  mode: 'department_wise';
  eligibleCount: number;
  availableRoomsCount: number;
  availableSlots: number;
  canAllocateCount: number;
  remainingUnassignedCount: number;
  roomsRequiredCount: number;
  insufficientCapacityWarning: string | null;
  departmentSummary: Array<{
    department: string;
    teamCount: number;
    allocatedCount: number;
    unallocatedCount: number;
  }>;
  unallocatedTeams: Array<{
    teamId: string;
    teamCode: string;
    teamName: string;
    department: string;
    reason: string;
  }>;
  plan: Array<{
    roomId: string;
    roomNo: string;
    building: string;
    floor: string;
    capacity: number;
    currentAssigned: number;
    assignedDepartment: string | null;
    addingTeams: number;
    projectedAssigned: number;
    remainingAfter: number;
    isMixedExisting: boolean;
    teamCodes: string[];
  }>;
}

function normalizeAutoPreviewResponse(raw: unknown): AutoAllocationPreviewResponse {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Server returned an invalid allocation preview response.');
  }
  const obj = raw as Record<string, unknown>;
  const rawPlan = Array.isArray(obj.plan) ? obj.plan : [];
  const plan = rawPlan.map((item) => {
    const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return {
      roomId: String(p.roomId ?? ''),
      roomNo: String(p.roomNo ?? ''),
      building: String(p.building ?? ''),
      floor: String(p.floor ?? ''),
      capacity: Number(p.capacity ?? 0),
      currentAssigned: Number(p.currentAssigned ?? 0),
      assignedDepartment:
        typeof p.assignedDepartment === 'string' ? p.assignedDepartment : null,
      addingTeams: Number(p.addingTeams ?? 0),
      projectedAssigned: Number(p.projectedAssigned ?? 0),
      remainingAfter: Number(p.remainingAfter ?? 0),
      isMixedExisting: Boolean(p.isMixedExisting),
      teamCodes: Array.isArray(p.teamCodes) ? p.teamCodes.map((c) => String(c)) : [],
    };
  });

  const rawDeptSummary = Array.isArray(obj.departmentSummary) ? obj.departmentSummary : [];
  const departmentSummary = rawDeptSummary.map((d) => {
    const item = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
    return {
      department: String(item.department ?? 'Unspecified'),
      teamCount: Number(item.teamCount ?? 0),
      allocatedCount: Number(item.allocatedCount ?? 0),
      unallocatedCount: Number(item.unallocatedCount ?? 0),
    };
  });

  const rawUnallocated = Array.isArray(obj.unallocatedTeams) ? obj.unallocatedTeams : [];
  const unallocatedTeams = rawUnallocated.map((u) => {
    const item = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>;
    return {
      teamId: String(item.teamId ?? ''),
      teamCode: String(item.teamCode ?? ''),
      teamName: String(item.teamName ?? ''),
      department: String(item.department ?? 'Unspecified'),
      reason: String(item.reason ?? 'Could not allocate.'),
    };
  });

  const canAllocateCount = Number(
    obj.canAllocateCount ?? plan.reduce((sum, p) => sum + p.addingTeams, 0),
  );
  const roomsRequiredCount = Number(
    obj.roomsRequiredCount ?? plan.filter((p) => p.addingTeams > 0).length,
  );

  return {
    mode: 'department_wise',
    eligibleCount: Number(obj.eligibleCount ?? 0),
    availableRoomsCount: Number(obj.availableRoomsCount ?? 0),
    availableSlots: Number(obj.availableSlots ?? 0),
    canAllocateCount,
    remainingUnassignedCount: Number(obj.remainingUnassignedCount ?? 0),
    roomsRequiredCount,
    insufficientCapacityWarning:
      typeof obj.insufficientCapacityWarning === 'string'
        ? obj.insufficientCapacityWarning
        : null,
    departmentSummary,
    unallocatedTeams,
    plan,
  };
}

export const AdminRooms: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [unassigned, setUnassigned] = useState<Team[]>([]);
  const [judges, setJudges] = useState<AdminJudge[]>([]);
  const [backendSummary, setBackendSummary] = useState<AdminRoomsSummary | null>(null);
  const [autoAllocationStatus, setAutoAllocationStatus] =
    useState<AutoAllocationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('ALL');

  // Create / Edit Room modal state
  const [addOpen, setAddOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AdminRoom | null>(null);
  const [roomForm, setRoomForm] = useState({
    roomNo: '',
    building: 'Block C',
    floor: '1st Floor',
    capacity: 10,
  });
  const [addError, setAddError] = useState<string | null>(null);
  const [busySaveRoom, setBusySaveRoom] = useState(false);

  // View / Delete / Bulk Import / Auto-Allocation modals
  const [viewRoomTarget, setViewRoomTarget] = useState<AdminRoom | null>(null);
  const [confirmRoom, setConfirmRoom] = useState<AdminRoom | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const [allocPreview, setAllocPreview] = useState<AutoAllocationPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [busyAutoCommit, setBusyAutoCommit] = useState(false);
  const [autoCommitError, setAutoCommitError] = useState<string | null>(null);
  const [assigningTeamId, setAssigningTeamId] = useState<string | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const previewControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const [rRes, jRes] = await Promise.all([
        apiFetch<{
          rooms: AdminRoom[];
          unassigned: Team[];
          summary?: AdminRoomsSummary;
          autoAllocationStatus?: AutoAllocationStatus;
        }>('/api/admin/rooms', { signal: controller.signal }),
        apiFetch<{ judges: AdminJudge[] }>('/api/admin/judges', {
          signal: controller.signal,
        }),
      ]);
      if (!controller.signal.aborted && mountedRef.current) {
        setRooms(Array.isArray(rRes.rooms) ? rRes.rooms : []);
        setUnassigned(Array.isArray(rRes.unassigned) ? rRes.unassigned : []);
        setBackendSummary(rRes.summary ?? null);
        setAutoAllocationStatus(rRes.autoAllocationStatus ?? null);
        setJudges(Array.isArray(jRes.judges) ? jRes.judges : []);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load rooms';
      setLoadError(msg);
      onToastRef.current('error', msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      previewControllerRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    return subscribePortalSync((ev) => {
      if (ev.type === 'judges_updated' && mountedRef.current) {
        void load();
      }
    });
  }, [load]);

  useEffect(() => {
    if (!navigationHint || navigationHint.tab !== 'rooms') return;
    if (navigationHint.openModal === 'add-room') openAddRoom();
    if (navigationHint.filter === 'unassigned') setRoomFilter('AVAILABLE');
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const judgesByRoom = useMemo(() => {
    const map = new Map<string, AdminJudge[]>();
    for (const j of judges) {
      if (j.isActive === false) continue;
      for (const rNo of j.assignedRooms ?? []) {
        const key = String(rNo).toUpperCase();
        const cur = map.get(key) ?? [];
        cur.push(j);
        map.set(key, cur);
      }
    }
    return map;
  }, [judges]);

  const stats = useMemo(() => {
    const assignedTeams = backendSummary?.assignedTeams ?? rooms.reduce((s, r) => s + r.assignedCount, 0);
    const totalCapacity = backendSummary?.totalCapacity ?? rooms.reduce((s, r) => s + r.capacity, 0);
    const remainingSlots = backendSummary?.remainingSlots ?? Math.max(0, totalCapacity - assignedTeams);
    const occupancyPct =
      backendSummary?.occupancyPct ??
      (totalCapacity > 0 ? Math.min(100, Math.round((assignedTeams / totalCapacity) * 100)) : 0);
    return { assignedTeams, totalCapacity, remainingSlots, occupancyPct };
  }, [rooms, backendSummary]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (roomFilter === 'AVAILABLE' && r.assignedCount >= r.capacity) return false;
      if (roomFilter === 'FULL' && r.assignedCount < r.capacity) return false;
      if (roomFilter === 'EMPTY' && r.assignedCount > 0) return false;
      if (!q) return true;
      const roomJudges = judgesByRoom.get((r.roomNo ?? '').toUpperCase()) ?? [];
      return (
        (r.roomNo ?? '').toLowerCase().includes(q) ||
        (r.building ?? '').toLowerCase().includes(q) ||
        (r.floor ?? '').toLowerCase().includes(q) ||
        (r.teams ?? []).some(
          (t) =>
            (t.teamName ?? '').toLowerCase().includes(q) ||
            (t.teamCode ?? '').toLowerCase().includes(q) ||
            (t.projectTitle ?? '').toLowerCase().includes(q),
        ) ||
        roomJudges.some((j) => (j.fullName ?? '').toLowerCase().includes(q))
      );
    });
  }, [rooms, query, roomFilter, judgesByRoom]);

  const filteredUnassigned = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return unassigned;
    return unassigned.filter(
      (t) =>
        (t.teamName ?? '').toLowerCase().includes(q) ||
        (t.teamCode ?? '').toLowerCase().includes(q) ||
        (t.department ?? '').toLowerCase().includes(q) ||
        (t.projectTitle ?? '').toLowerCase().includes(q),
    );
  }, [unassigned, query]);

  const hasActiveFilters = query.trim() !== '' || roomFilter !== 'ALL';

  const openAddRoom = () => {
    setEditTarget(null);
    setAddError(null);
    setRoomForm({ roomNo: '', building: 'Block C', floor: '1st Floor', capacity: 10 });
    setAddOpen(true);
  };

  const openEditRoom = (r: AdminRoom) => {
    setEditTarget(r);
    setAddError(null);
    setRoomForm({
      roomNo: r.roomNo,
      building: r.building,
      floor: r.floor,
      capacity: r.capacity,
    });
    setAddOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busySaveRoom) return;
    const cleanNo = roomForm.roomNo.trim().toUpperCase();
    const cleanBuilding = roomForm.building.trim();
    const cleanFloor = roomForm.floor.trim();
    const cap = Number(roomForm.capacity);

    if (!cleanNo) {
      setAddError('Enter a room number.');
      return;
    }
    if (
      rooms.some(
        (r) => r.id !== editTarget?.id && r.roomNo.toUpperCase() === cleanNo,
      )
    ) {
      setAddError(`Room ${cleanNo} already exists.`);
      return;
    }
    if (!cleanBuilding || !cleanFloor) {
      setAddError('Building and floor are required.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 1 || cap > 60) {
      setAddError('Capacity must be a whole number between 1 and 60.');
      return;
    }
    if (editTarget && cap < editTarget.assignedCount) {
      setAddError(
        `Cannot reduce capacity below ${editTarget.assignedCount} assigned team(s).`,
      );
      return;
    }

    setBusySaveRoom(true);
    setAddError(null);
    try {
      if (editTarget) {
        await apiFetch(`/api/admin/rooms/${editTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            roomNo: cleanNo,
            building: cleanBuilding,
            floor: cleanFloor,
            capacity: cap,
          }),
        });
        onToastRef.current('success', `Room ${cleanNo} updated.`);
      } else {
        await apiFetch('/api/admin/rooms', {
          method: 'POST',
          body: JSON.stringify({
            roomNo: cleanNo,
            building: cleanBuilding,
            floor: cleanFloor,
            capacity: cap,
          }),
        });
        onToastRef.current('success', `Room ${cleanNo} added.`);
      }
      setAddOpen(false);
      broadcastPortalSync({ type: 'rooms_updated', at: Date.now() });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save room';
      setAddError(msg);
      onToastRef.current('error', msg);
    } finally {
      setBusySaveRoom(false);
    }
  };

  const handleCommitBulkRooms = async (rows: RawGenericSheetRow<RoomImportHeader>[]) => {
    try {
      const res = await apiFetch<{ importedRooms: number; rooms: AdminRoom[] }>(
        '/api/admin/rooms/bulk-import',
        {
          method: 'POST',
          body: JSON.stringify({ rows }),
        },
      );
      onToastRef.current(
        'success',
        `${res.importedRooms} ${res.importedRooms === 1 ? 'room' : 'rooms'} imported successfully.`,
      );
      broadcastPortalSync({ type: 'rooms_updated', at: Date.now() });
      await load();
      return { ok: true, count: res.importedRooms };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Import failed.' };
    }
  };

  const handleDeleteRoom = async () => {
    if (!confirmRoom || busyDelete) return;
    setBusyDelete(true);
    try {
      await apiFetch(`/api/admin/rooms/${confirmRoom.id}`, { method: 'DELETE' });
      onToastRef.current('success', `Room ${confirmRoom.roomNo} removed.`);
      setConfirmRoom(null);
      broadcastPortalSync({ type: 'rooms_updated', at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Failed to delete room');
      setConfirmRoom(null);
    } finally {
      setBusyDelete(false);
    }
  };

  const handleAssign = async (teamId: string, roomNo: string) => {
    if (assigningTeamId === teamId) return;
    setAssigningTeamId(teamId);
    try {
      await apiFetch('/api/admin/rooms/assign', {
        method: 'POST',
        body: JSON.stringify({ teamId, roomNo }),
      });
      onToastRef.current('success', roomNo ? `Assigned to ${roomNo}.` : 'Moved to unassigned.');
      broadcastPortalSync({ type: 'rooms_updated', assignedCount: roomNo ? 1 : 0, at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Could not assign room');
    } finally {
      setAssigningTeamId(null);
    }
  };

  const autoUnavailableReason = useMemo(() => {
    if (rooms.length === 0) return 'No rooms available';
    if (unassigned.length === 0) return 'No unassigned teams';
    if (autoAllocationStatus && !autoAllocationStatus.canAllocate) {
      return autoAllocationStatus.disabledReason || 'No compatible room capacity';
    }
    return null;
  }, [autoAllocationStatus, rooms.length, unassigned.length]);

  const handleOpenAutoPreview = async () => {
    if (previewLoading || busyAutoCommit || autoUnavailableReason) return;
    previewControllerRef.current?.abort();
    const controller = new AbortController();
    previewControllerRef.current = controller;
    setPreviewLoading(true);
    setAutoCommitError(null);
    try {
      const rawPreview = await apiFetch<unknown>('/api/admin/rooms/auto-allocate/preview', {
        method: 'POST',
        timeoutMs: 30_000,
        signal: controller.signal,
        body: JSON.stringify({ mode: 'department_wise' }),
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setAllocPreview(normalizeAutoPreviewResponse(rawPreview));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!mountedRef.current) return;
      onToastRef.current(
        'error',
        err instanceof Error ? err.message : 'Failed to preview allocation.',
      );
    } finally {
      if (previewControllerRef.current === controller) {
        previewControllerRef.current = null;
      }
      if (mountedRef.current) {
        setPreviewLoading(false);
      }
    }
  };

  const handleConfirmAutoAllocate = async () => {
    if (!allocPreview || busyAutoCommit) return;
    setBusyAutoCommit(true);
    setAutoCommitError(null);
    try {
      const res = await apiFetch<{ assigned: number; remaining: number }>(
        '/api/admin/rooms/auto-allocate',
        {
          method: 'POST',
          timeoutMs: 30_000,
          body: JSON.stringify({ mode: 'department_wise' }),
        },
      );
      if (!mountedRef.current) return;
      setAllocPreview(null);
      setBusyAutoCommit(false);
      onToastRef.current(
        'success',
        `Auto-allocated ${res.assigned} team(s) department-wise${
          res.remaining ? `, ${res.remaining} left unassigned` : ''
        }.`,
      );
      broadcastPortalSync({ type: 'rooms_updated', assignedCount: res.assigned, at: Date.now() });
      await load();
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Auto-allocation failed.';
      setAutoCommitError(msg);
      onToastRef.current('error', msg);
      // Reconcile local state in case the commit succeeded on the server before a timeout/network drop
      void load();
    } finally {
      if (mountedRef.current) {
        setBusyAutoCommit(false);
      }
    }
  };

  const handleExportRooms = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      await exportRoomAllocationExcel(
        {
          rooms: rooms.map((r) => {
            const roomJudges = judgesByRoom.get(r.roomNo.toUpperCase()) ?? [];
            return {
              roomNo: r.roomNo,
              building: r.building,
              floor: r.floor,
              capacity: r.capacity,
              assignedCount: r.assignedCount,
              assignedJudges: roomJudges.map((j) => j.fullName),
              assignedVolunteers: (r.assignedVolunteers ?? []).map((v) => v.fullName),
              teams: r.teams.map((t) => ({
                teamCode: t.teamCode,
                teamName: t.teamName,
                projectTitle: t.projectTitle,
                department: t.department,
                semester: t.semester,
                section: t.section,
              })),
            };
          }),
          unassigned: unassigned.map((t) => ({
            teamCode: t.teamCode,
            teamName: t.teamName,
            projectTitle: t.projectTitle,
            department: t.department,
            semester: t.semester,
            section: t.section,
          })),
        },
        'Project_Expo_2027_Room_Allocation.xlsx',
      );
      onToastRef.current('success', 'Exported Project_Expo_2027_Room_Allocation.xlsx (3 sheets).');
    } catch {
      onToastRef.current('error', 'Failed to export rooms Excel workbook.');
    } finally {
      setExportBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading rooms">
        <SkeletonStatGrid count={4} />
        <SkeletonCardGrid count={4} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <Alert variant="error">{loadError}</Alert>
        <Button variant="secondary" onClick={() => void load()}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Retry Rooms
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      <AdminPageHeader
        title="Rooms & Allocation"
        description="Configure expo halls, bulk import rooms via Excel, monitor capacity, and assign or balance teams."
        stackedActions
        badge={
          <Badge variant={unassigned.length > 0 ? 'warning' : 'success'} className="font-mono">
            {unassigned.length} Unassigned · {stats.occupancyPct}% Occupied
          </Badge>
        }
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
                void downloadRoomImportTemplate()
                  .catch(() => onToastRef.current('error', 'Failed to download room template.'))
                  .finally(() => setTemplateBusy(false));
              }}
            >
              {!templateBusy && <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
              Download Template
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Excel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={exportBusy}
              loadingIcon={<FileSpreadsheetLoader />}
              disabled={(rooms.length === 0 && unassigned.length === 0) || exportBusy}
              onClick={() => void handleExportRooms()}
            >
              {!exportBusy && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              Export Rooms
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={previewLoading}
              disabled={Boolean(autoUnavailableReason) || previewLoading || busyAutoCommit}
              title={
                previewLoading
                  ? 'Calculating department-wise room allocation preview...'
                  : busyAutoCommit
                    ? 'Applying confirmed room allocation...'
                    : (autoUnavailableReason ??
                      'Preview strict department-wise automatic room allocation')
              }
              onClick={() => void handleOpenAutoPreview()}
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              {previewLoading ? 'Loading Preview...' : 'Auto (Dept-wise)'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={pdfBusy}
              loadingIcon={<DocumentLoader variant="inline" />}
              disabled={rooms.length === 0 || pdfBusy}
              onClick={() => {
                if (pdfBusy) return;
                setPdfBusy(true);
                void downloadRoomAllocationPdf(rooms)
                  .then(() => {
                    onToastRef.current('success', 'Room allocation PDF download initiated.');
                  })
                  .catch(() => {
                    onToastRef.current('error', 'Failed to generate room allocation PDF.');
                  })
                  .finally(() => setPdfBusy(false));
              }}
            >
              {!pdfBusy && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              {pdfBusy ? 'Generating PDF...' : 'Schedule PDF'}
            </Button>
            <Button size="sm" variant="primary" onClick={openAddRoom}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Room
            </Button>
          </>
        }
      />

      {/* Room Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
        <AdminStatCard
          label="Expo Rooms"
          value={rooms.length}
          sub="Active registered halls"
          icon={Building2}
        />
        <AdminStatCard
          label="Total Capacity"
          value={stats.totalCapacity}
          sub={`${stats.occupancyPct}% venue occupancy`}
          icon={MapPin}
        />
        <AdminStatCard
          label="Assigned Teams"
          value={stats.assignedTeams}
          sub="Placed in active halls"
          icon={CheckCircle2}
        />
        <AdminStatCard
          label="Unassigned Teams"
          value={unassigned.length}
          sub="Awaiting room placement"
          icon={Users}
        />
        <AdminStatCard
          label="Remaining Slots"
          value={stats.remainingSlots}
          sub="Open slots across rooms"
          icon={MapPin}
        />
      </div>

      {/* Unassigned Teams Queue */}
      {unassigned.length > 0 && (
        <div
          className="rounded-[var(--radius-card)] navy-card p-5 sm:p-6 border border-dashed space-y-3"
          style={{ borderColor: 'var(--status-warning-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--status-warning-text)]">
                Unassigned Teams Queue ({filteredUnassigned.length})
              </h3>
              <p className="type-caption">
                Select a room with open capacity manually or use Auto (Dept-wise) above.
              </p>
            </div>
            {autoUnavailableReason && (
              <Badge variant="warning">
                Auto-allocate unavailable: {autoUnavailableReason}
              </Badge>
            )}
          </div>

          {filteredUnassigned.length === 0 ? (
            <p className="type-caption py-2">No unassigned teams match the search query.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredUnassigned.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {t.teamName}
                    </p>
                    <p className="type-mono-id text-[var(--text-muted)] truncate">
                      {t.teamCode} · {t.department}-{t.section}
                    </p>
                  </div>
                  <select
                    value=""
                    disabled={assigningTeamId === t.id}
                    aria-label={`Assign room for ${t.teamName}`}
                    onChange={(e) => e.target.value && void handleAssign(t.id, e.target.value)}
                    className={`${selectCompactClass} w-full sm:w-auto sm:max-w-[180px] shrink-0`}
                  >
                    <option value="">Assign...</option>
                    {rooms.map((r) => {
                      const full = r.assignedCount >= r.capacity;
                      return (
                        <option key={r.id} value={r.roomNo} disabled={full}>
                          {r.roomNo} ({r.assignedCount}/{r.capacity}){full ? ' · Full' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Bar */}
      <AdminFilterBar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder="Search room, building, assigned team, or judge..."
        searchAriaLabel="Search rooms"
        resultCount={filteredRooms.length}
        totalCount={rooms.length}
        unitLabel="rooms"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={() => {
          setQuery('');
          setRoomFilter('ALL');
        }}
        filters={
          <select
            aria-label="Filter rooms by availability"
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value as RoomFilter)}
            className={selectClass}
          >
            <option value="ALL">All Rooms</option>
            <option value="AVAILABLE">Has Open Capacity</option>
            <option value="FULL">At Full Capacity</option>
            <option value="EMPTY">Empty Rooms</option>
          </select>
        }
      />

      {rooms.length === 0 ? (
        <EmptyState
          title="No expo rooms added yet"
          description="Create a room manually or import multiple rooms from the official Excel template."
          actionLabel="Add First Room"
          onAction={openAddRoom}
        />
      ) : filteredRooms.length === 0 ? (
        <EmptyState
          title="No rooms match your filters"
          description="Reset your search or room availability filter to view all expo halls."
          actionLabel="Reset Filters"
          onAction={() => {
            setQuery('');
            setRoomFilter('ALL');
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filteredRooms.map((r) => {
            const roomJudges = judgesByRoom.get((r.roomNo ?? '').toUpperCase()) ?? [];
            const roomTeams = r.teams ?? [];
            const isFull = r.assignedCount >= r.capacity;
            const remaining = Math.max(0, r.capacity - r.assignedCount);
            const occPct = r.capacity > 0 ? Math.min(100, Math.round((r.assignedCount / r.capacity) * 100)) : 0;
            const hasDependencies =
              r.assignedCount > 0 ||
              roomJudges.length > 0 ||
              (r.assignedVolunteers?.length ?? 0) > 0;
            return (
              <Card key={r.id} padding="md" className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <MapPin className="w-4 h-4 theme-accent-text shrink-0" aria-hidden="true" />
                      <h4 className="text-base font-bold text-[var(--text-primary)] font-mono">
                        {r.roomNo}
                      </h4>
                      <Badge variant={isFull ? 'warning' : 'neutral'} className="tabular-nums font-mono">
                        {r.assignedCount} / {r.capacity} ({occPct}%)
                      </Badge>
                      <Badge variant="neutral" className="font-mono">
                        {remaining} open
                      </Badge>
                    </div>
                    <p className="type-caption">
                      {r.building} · {r.floor}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      title={`View room ${r.roomNo}`}
                      aria-label={`View room ${r.roomNo}`}
                      onClick={() => setViewRoomTarget(r)}
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      title={`Edit room ${r.roomNo}`}
                      aria-label={`Edit room ${r.roomNo}`}
                      onClick={() => openEditRoom(r)}
                    >
                      <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                    <button
                      type="button"
                      onClick={() => setConfirmRoom(r)}
                      title={
                        hasDependencies
                          ? 'Cannot delete while teams or judges are assigned'
                          : `Delete room ${r.roomNo}`
                      }
                      aria-label={`Delete room ${r.roomNo}`}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <ProgressBar value={r.assignedCount} max={r.capacity} label={`${r.roomNo} capacity`} />

                {/* Assigned Judges Indicator */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="inline-flex items-center gap-1 text-[var(--text-subtle)] mr-1">
                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Judges ({roomJudges.length}/2):
                  </span>
                  {roomJudges.length === 0 ? (
                    <Badge variant={roomTeams.length > 0 ? 'warning' : 'neutral'}>
                      {roomTeams.length > 0 ? '0/2 · Unassigned' : 'Empty Room'}
                    </Badge>
                  ) : (
                    <>
                      {roomJudges.map((j) => (
                        <Badge key={j.id} variant="info">
                          {j.fullName}
                        </Badge>
                      ))}
                      {roomJudges.length === 1 && roomTeams.length > 0 && (
                        <Badge variant="warning">Needs 2nd Judge</Badge>
                      )}
                      {roomJudges.length > 2 && (
                        <Badge variant="danger">Conflict (&gt;2)</Badge>
                      )}
                    </>
                  )}
                </div>

                {roomTeams.length === 0 ? (
                  <p className="type-caption py-4 text-center border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-sm)]">
                    No teams assigned to this room yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {roomTeams.map((t) => (
                      <div
                        key={t.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {t.teamName}
                          </p>
                          <p className="type-caption truncate">
                            {t.teamCode} · {t.department}-{t.section} · {t.projectTitle}
                          </p>
                        </div>
                        <select
                          value={t.roomNo}
                          disabled={assigningTeamId === t.id}
                          aria-label={`Change room for ${t.teamName}`}
                          onChange={(e) => void handleAssign(t.id, e.target.value)}
                          className={`${selectCompactClass} w-full sm:w-auto sm:max-w-[180px] shrink-0`}
                        >
                          <option value="">Unassign</option>
                          {rooms.map((opt) => {
                            const optFull = opt.assignedCount >= opt.capacity && opt.roomNo !== t.roomNo;
                            return (
                              <option key={opt.id} value={opt.roomNo} disabled={optFull}>
                                {opt.roomNo} ({opt.assignedCount}/{opt.capacity})
                                {optFull ? ' · Full' : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Room Modal */}
      <Modal
        open={addOpen}
        onClose={() => !busySaveRoom && setAddOpen(false)}
        title={editTarget ? `Edit Room — ${editTarget.roomNo}` : 'Add Expo Room'}
        subtitle={
          editTarget
            ? 'Modify room number, building, floor, or capacity while keeping assigned teams intact.'
            : 'Create a new project expo room and set its team capacity (1–60).'
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveRoom} className="space-y-4">
          {addError && <Alert variant="error">{addError}</Alert>}
          <Field label="Room Number">
            <input
              type="text"
              required
              maxLength={24}
              value={roomForm.roomNo}
              onChange={(e) => setRoomForm({ ...roomForm, roomNo: e.target.value })}
              className={inputClass}
              placeholder="e.g. A-412"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Building">
              <input
                type="text"
                required
                maxLength={80}
                value={roomForm.building}
                onChange={(e) => setRoomForm({ ...roomForm, building: e.target.value })}
                className={inputClass}
                placeholder="Block A"
              />
            </Field>
            <Field label="Floor">
              <input
                type="text"
                required
                maxLength={40}
                value={roomForm.floor}
                onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                className={inputClass}
                placeholder="4th Floor"
              />
            </Field>
          </div>
          <Field
            label="Team Capacity"
            hint={editTarget ? `Min ${Math.max(1, editTarget.assignedCount)}, max 60` : '1 to 60 teams'}
          >
            <input
              type="number"
              min={editTarget ? Math.max(1, editTarget.assignedCount) : 1}
              max={60}
              required
              value={roomForm.capacity}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) => setRoomForm({ ...roomForm, capacity: Number(e.target.value) })}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setAddOpen(false)} disabled={busySaveRoom}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busySaveRoom}>
              {busySaveRoom
                ? 'Saving...'
                : editTarget
                  ? 'Save Changes'
                  : 'Create Room'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* View Room Details Modal */}
      <Modal
        open={Boolean(viewRoomTarget)}
        onClose={() => setViewRoomTarget(null)}
        title={viewRoomTarget ? `Room ${viewRoomTarget.roomNo} Details` : 'Room Details'}
        subtitle={
          viewRoomTarget ? `${viewRoomTarget.building} · ${viewRoomTarget.floor}` : undefined
        }
        maxWidth="max-w-xl"
      >
        {viewRoomTarget && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[var(--text-muted)]">Capacity</p>
                <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                  {viewRoomTarget.capacity}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[var(--text-muted)]">Assigned Teams</p>
                <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                  {viewRoomTarget.assignedCount}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[var(--text-muted)]">Remaining Slots</p>
                <p className="font-mono font-bold text-base theme-accent-text mt-0.5">
                  {Math.max(0, viewRoomTarget.capacity - viewRoomTarget.assignedCount)}
                </p>
              </div>
            </div>

            <div>
              <p className="type-overline mb-1.5">Assigned Judges</p>
              <div className="flex flex-wrap gap-1.5">
                {(judgesByRoom.get(viewRoomTarget.roomNo.toUpperCase()) ?? []).length === 0 ? (
                  <span className="text-xs text-[var(--text-muted)]">No judges assigned.</span>
                ) : (
                  (judgesByRoom.get(viewRoomTarget.roomNo.toUpperCase()) ?? []).map((j) => (
                    <Badge key={j.id} variant="info">
                      {j.fullName} ({j.organization})
                    </Badge>
                  ))
                )}
              </div>
            </div>

            <div>
              <p className="type-overline mb-1.5">Assigned Volunteers</p>
              <div className="flex flex-wrap gap-1.5">
                {(viewRoomTarget.assignedVolunteers ?? []).length === 0 ? (
                  <span className="text-xs text-[var(--text-muted)]">No room-specific volunteers assigned.</span>
                ) : (
                  (viewRoomTarget.assignedVolunteers ?? []).map((v) => (
                    <Badge key={v.id} variant="neutral">
                      {v.fullName}
                    </Badge>
                  ))
                )}
              </div>
            </div>

            <div>
              <p className="type-overline mb-1.5">
                Allocated Teams ({(viewRoomTarget.teams ?? []).length})
              </p>
              {(viewRoomTarget.teams ?? []).length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No teams placed in this room yet.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto space-y-2">
                  {(viewRoomTarget.teams ?? []).map((t) => (
                    <div
                      key={t.id}
                      className="p-2.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-heading)] truncate">
                          {t.teamCode} — {t.teamName}
                        </p>
                        <p className="text-[var(--text-secondary)] truncate">{t.projectTitle}</p>
                      </div>
                      <Badge variant="neutral">
                        {t.department}-{t.section}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Auto-Allocation Preview & Confirm Modal */}
      <Modal
        open={Boolean(allocPreview)}
        onClose={() => {
          if (!busyAutoCommit) {
            setAutoCommitError(null);
            setAllocPreview(null);
          }
        }}
        title="Preview Auto-Allocation (Department-Wise)"
        subtitle="Teams are strictly grouped by department and filled in natural room order without mixing departments."
        maxWidth="max-w-3xl"
      >
        {allocPreview && (() => {
          const deptSummary = allocPreview.departmentSummary ?? [];
          const fullPlan = allocPreview.plan ?? [];
          const proposedRooms = fullPlan.filter((p) => p.addingTeams > 0);
          const unallocated = allocPreview.unallocatedTeams ?? [];
          return (
            <div className="space-y-4">
              {autoCommitError && <Alert variant="error">{autoCommitError}</Alert>}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Total Unassigned</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {allocPreview.eligibleCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Will Allocate</p>
                  <p className="font-mono font-bold text-base text-[var(--status-success-text)] mt-0.5">
                    {allocPreview.canAllocateCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Rooms Required</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {allocPreview.roomsRequiredCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Cannot Allocate</p>
                  <p className="font-mono font-bold text-base text-[var(--status-warning-text)] mt-0.5">
                    {allocPreview.remainingUnassignedCount}
                  </p>
                </div>
              </div>

              {deptSummary.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--text-heading)]">
                    Department-wise Team Counts
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {deptSummary.map((d) => (
                      <div
                        key={d.department}
                        className="px-2.5 py-1.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs flex items-center gap-2"
                      >
                        <span className="font-semibold text-[var(--text-heading)]">
                          {d.department}
                        </span>
                        <span className="font-mono text-[var(--text-secondary)]">
                          {d.allocatedCount}/{d.teamCount}
                        </span>
                        {d.unallocatedCount > 0 && (
                          <span className="text-[var(--status-warning-text)] font-medium">
                            ({d.unallocatedCount} unallocated)
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {allocPreview.insufficientCapacityWarning && (
                <Alert variant="warning">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {allocPreview.insufficientCapacityWarning}
                  </span>
                </Alert>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <p className="font-semibold text-[var(--text-heading)]">
                    Proposed Room Assignments
                  </p>
                  <span className="text-[var(--text-muted)]">
                    {allocPreview.availableSlots} open slot(s) across {allocPreview.availableRoomsCount}{' '}
                    room(s)
                  </span>
                </div>
                {proposedRooms.length === 0 ? (
                  <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                    No rooms can accept additional teams under strict department isolation rules.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border-default)]">
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="py-2 px-3">Room</th>
                          <th className="py-2 px-3">Department</th>
                          <th className="py-2 px-3 text-right">Current</th>
                          <th className="py-2 px-3 text-right">Adding</th>
                          <th className="py-2 px-3 text-right">Capacity</th>
                          <th className="py-2 px-3 text-right">Remaining</th>
                          <th className="py-2 px-3">Teams</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {proposedRooms.map((p) => {
                          const teamCodes = p.teamCodes ?? [];
                          return (
                            <tr key={p.roomId}>
                              <td className="py-2 px-3 font-mono font-semibold text-[var(--text-heading)] whitespace-nowrap">
                                {p.roomNo}{' '}
                                <span className="font-sans font-normal text-[var(--text-muted)]">
                                  ({p.building})
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                {p.assignedDepartment ? (
                                  <Badge variant="info">{p.assignedDepartment}</Badge>
                                ) : (
                                  <span className="text-[var(--text-muted)]">—</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">{p.currentAssigned}</td>
                              <td className="py-2 px-3 text-right font-mono text-[var(--status-success-text)] font-semibold">
                                +{p.addingTeams}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-semibold">
                                {p.projectedAssigned} / {p.capacity}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-[var(--text-muted)]">
                                {p.remainingAfter}
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                                {teamCodes.slice(0, 4).join(', ')}
                                {teamCodes.length > 4 ? ` +${teamCodes.length - 4} more` : ''}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {unallocated.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--status-warning-text)]">
                    Teams That Cannot Be Allocated ({unallocated.length})
                  </p>
                  <div className="max-h-36 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--status-warning-border)] divide-y divide-[var(--border-subtle)] text-xs">
                    {unallocated.map((t) => (
                      <div
                        key={t.teamId}
                        className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                      >
                        <span className="font-medium text-[var(--text-heading)]">
                          <span className="font-mono">{t.teamCode}</span> · {t.teamName} (
                          {t.department})
                        </span>
                        <span className="text-[var(--status-warning-text)]">{t.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <Button
                  variant="secondary"
                  disabled={busyAutoCommit}
                  onClick={() => {
                    setAutoCommitError(null);
                    setAllocPreview(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={busyAutoCommit}
                  disabled={allocPreview.canAllocateCount === 0}
                  onClick={() => void handleConfirmAutoAllocate()}
                >
                  Confirm Allocation ({allocPreview.canAllocateCount})
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <RoomImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        existingRoomNumbers={rooms.map((r) => r.roomNo)}
        onCommitRooms={handleCommitBulkRooms}
      />

      <ConfirmDialog
        open={Boolean(confirmRoom)}
        onClose={() => !busyDelete && setConfirmRoom(null)}
        onConfirm={handleDeleteRoom}
        busy={busyDelete}
        title={`Delete Room ${confirmRoom?.roomNo ?? ''}?`}
        description={
          confirmRoom &&
          (confirmRoom.assignedCount > 0 ||
            (judgesByRoom.get((confirmRoom.roomNo ?? '').toUpperCase()) ?? []).length > 0)
            ? `Cannot delete while ${confirmRoom.assignedCount} team(s) or ${(judgesByRoom.get((confirmRoom.roomNo ?? '').toUpperCase()) ?? []).length} judge(s) remain assigned to ${confirmRoom.roomNo}. Reassign them first.`
            : `Remove empty room ${confirmRoom?.roomNo ?? ''} from the expo venue list.`
        }
        confirmLabel="Delete Room"
      />
    </div>
  );
};
