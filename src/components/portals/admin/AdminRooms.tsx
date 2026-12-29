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
import {
  buildAcademicGroupKey,
  createDefaultAcademicConfig,
  diagnoseTeamAcademicStatus,
  getActiveDepartments,
  getActiveSemestersForDepartmentYear,
  getActiveSubjectsForDepartmentSemester,
  resolveAcademicSelection,
  semesterToAcademicYear,
  type AcademicConfigState,
} from '../../../shared/academicConfig.ts';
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
import {
  AcademicSelectorFields,
  computeAutoClassName,
  EMPTY_ACADEMIC_FORM_VALUES,
  type AcademicFormValues,
} from './AcademicFields.tsx';
import { RoomImportModal } from './RoomImportModal.tsx';
import type {
  AdminJudge,
  AdminNavigationHint,
  AdminRoom,
  AdminRoomsSummary,
  AutoAllocationStatus,
} from './adminUtils.ts';

type RoomFilter = 'ALL' | 'AVAILABLE' | 'FULL' | 'EMPTY';
type RoomCoverageFilter = 'ALL' | 'FULLY_COVERED' | 'PARTIAL_COVERAGE' | 'UNASSIGNED' | 'EMPTY_ROOM' | 'CONFLICT';

interface AutoAllocationPreviewResponse {
  mode: 'department_wise';
  totalTeamsCount: number;
  previouslyAssignedCount: number;
  eligibleCount: number;
  availableRoomsCount: number;
  availableSlots: number;
  academicGroupsCount: number;
  canAllocateCount: number;
  remainingUnassignedCount: number;
  roomsRequiredCount: number;
  proposedRoomsCount: number;
  unusedSegregationCapacity: number;
  conflictsCount: number;
  previewFingerprint: string;
  insufficientCapacityWarning: string | null;
  departmentSummary: Array<{
    department: string;
    semester?: number | null;
    subjectCode?: string;
    subjectName?: string;
    groupKey?: string;
    teamCount: number;
    allocatedCount: number;
    unallocatedCount: number;
    roomsUsed?: number;
  }>;
  unallocatedTeams: Array<{
    teamId: string;
    teamCode: string;
    teamName: string;
    department: string;
    semester?: number | null;
    subject?: string;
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
    assignedSemester: number | null;
    assignedSubjectCode: string | null;
    assignedSubjectName: string | null;
    addingTeams: number;
    projectedAssigned: number;
    remainingAfter: number;
    isMixedExisting: boolean;
    statusLabel: string;
    teamCodes: string[];
    teamDetails: Array<{
      id: string;
      teamCode: string;
      teamName: string;
      section: string;
      projectTitle: string;
    }>;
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
      assignedSemester:
        typeof p.assignedSemester === 'number' ? p.assignedSemester : null,
      assignedSubjectCode:
        typeof p.assignedSubjectCode === 'string' ? p.assignedSubjectCode : null,
      assignedSubjectName:
        typeof p.assignedSubjectName === 'string' ? p.assignedSubjectName : null,
      addingTeams: Number(p.addingTeams ?? 0),
      projectedAssigned: Number(p.projectedAssigned ?? 0),
      remainingAfter: Number(p.remainingAfter ?? 0),
      isMixedExisting: Boolean(p.isMixedExisting),
      statusLabel: String(p.statusLabel ?? 'Allocated'),
      teamCodes: Array.isArray(p.teamCodes) ? p.teamCodes.map((c) => String(c)) : [],
      teamDetails: Array.isArray(p.teamDetails)
        ? p.teamDetails.map((td) => {
            const d = (td && typeof td === 'object' ? td : {}) as Record<string, unknown>;
            return {
              id: String(d.id ?? ''),
              teamCode: String(d.teamCode ?? ''),
              teamName: String(d.teamName ?? ''),
              section: String(d.section ?? ''),
              projectTitle: String(d.projectTitle ?? ''),
            };
          })
        : [],
    };
  });

  const rawDeptSummary = Array.isArray(obj.groupSummary)
    ? obj.groupSummary
    : Array.isArray(obj.departmentSummary)
      ? obj.departmentSummary
      : [];
  const departmentSummary = rawDeptSummary.map((d) => {
    const item = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
    return {
      department: String(item.department ?? 'Unspecified'),
      semester: typeof item.semester === 'number' ? item.semester : null,
      subjectCode: typeof item.subjectCode === 'string' ? item.subjectCode : undefined,
      subjectName: typeof item.subjectName === 'string' ? item.subjectName : undefined,
      groupKey: typeof item.groupKey === 'string' ? item.groupKey : undefined,
      teamCount: Number(item.teamCount ?? 0),
      allocatedCount: Number(item.allocatedCount ?? 0),
      unallocatedCount: Number(item.unallocatedCount ?? 0),
      roomsUsed: typeof item.roomsUsed === 'number' ? item.roomsUsed : undefined,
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
      semester: typeof item.semester === 'number' ? item.semester : null,
      subject: typeof item.subject === 'string' ? item.subject : undefined,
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
    totalTeamsCount: Number(obj.totalTeamsCount ?? 0),
    previouslyAssignedCount: Number(obj.previouslyAssignedCount ?? 0),
    eligibleCount: Number(obj.eligibleCount ?? 0),
    availableRoomsCount: Number(obj.availableRoomsCount ?? 0),
    availableSlots: Number(obj.availableSlots ?? 0),
    academicGroupsCount: Number(obj.academicGroupsCount ?? departmentSummary.length),
    canAllocateCount,
    remainingUnassignedCount: Number(obj.remainingUnassignedCount ?? 0),
    roomsRequiredCount,
    proposedRoomsCount: Number(obj.proposedRoomsCount ?? roomsRequiredCount),
    unusedSegregationCapacity: Number(obj.unusedSegregationCapacity ?? 0),
    conflictsCount: Number(obj.conflictsCount ?? 0),
    previewFingerprint: String(obj.previewFingerprint ?? ''),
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
  const [academicConfig, setAcademicConfig] = useState<AcademicConfigState>(() =>
    createDefaultAcademicConfig(),
  );
  const [backendSummary, setBackendSummary] = useState<AdminRoomsSummary | null>(null);
  const [autoAllocationStatus, setAutoAllocationStatus] =
    useState<AutoAllocationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Legacy unassigned academic correction modal state
  const [academicEditTeam, setAcademicEditTeam] = useState<Team | null>(null);
  const [academicEditForm, setAcademicEditForm] = useState<AcademicFormValues>(() => ({
    ...EMPTY_ACADEMIC_FORM_VALUES,
  }));
  const [academicEditError, setAcademicEditError] = useState<string | null>(null);
  const [academicEditBusy, setAcademicEditBusy] = useState(false);

  const [query, setQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('ALL');
  const [blockFilter, setBlockFilter] = useState('ALL');
  const [floorFilter, setFloorFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [semFilter, setSemFilter] = useState('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [coverageFilter, setCoverageFilter] = useState<RoomCoverageFilter>('ALL');

  // Preview modal filters & expandable rows
  const [previewDeptFilter, setPreviewDeptFilter] = useState('ALL');
  const [previewSemFilter, setPreviewSemFilter] = useState('ALL');
  const [previewSubjFilter, setPreviewSubjFilter] = useState('ALL');
  const [previewSearch, setPreviewSearch] = useState('');
  const [expandedPreviewRooms, setExpandedPreviewRooms] = useState<Set<string>>(() => new Set());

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
      const [rRes, jRes, aRes] = await Promise.all([
        apiFetch<{
          rooms: AdminRoom[];
          unassigned: Team[];
          summary?: AdminRoomsSummary;
          autoAllocationStatus?: AutoAllocationStatus;
        }>('/api/admin/rooms', { signal: controller.signal }),
        apiFetch<{ judges: AdminJudge[] }>('/api/admin/judges', {
          signal: controller.signal,
        }),
        apiFetch<AcademicConfigState>('/api/academic-config', {
          signal: controller.signal,
        }).catch(() => null),
      ]);
      if (!controller.signal.aborted && mountedRef.current) {
        setRooms(Array.isArray(rRes.rooms) ? rRes.rooms : []);
        setUnassigned(Array.isArray(rRes.unassigned) ? rRes.unassigned : []);
        setBackendSummary(rRes.summary ?? null);
        setAutoAllocationStatus(rRes.autoAllocationStatus ?? null);
        setJudges(Array.isArray(jRes.judges) ? jRes.judges : []);
        if (aRes?.departments) setAcademicConfig(aRes);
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
      if ((ev.type === 'judges_updated' || ev.type === 'academic_config_updated') && mountedRef.current) {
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

  const blockOptions = useMemo(
    () => Array.from(new Set(rooms.map((r) => r.building).filter(Boolean))).sort(),
    [rooms],
  );
  const floorOptions = useMemo(
    () => Array.from(new Set(rooms.map((r) => r.floor).filter(Boolean))).sort(),
    [rooms],
  );
  const roomDeptOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of rooms) for (const t of r.teams ?? []) if (t.department) s.add(t.department);
    return Array.from(s).sort();
  }, [rooms]);
  const roomSemOptions = useMemo(() => {
    const s = new Set<number>();
    for (const r of rooms) for (const t of r.teams ?? []) if (typeof t.semester === 'number') s.add(t.semester);
    return Array.from(s).sort((a, b) => a - b);
  }, [rooms]);
  const roomSubjOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of rooms) {
      for (const t of r.teams ?? []) {
        const sc = (t.subjectCode || t.subject || '').trim();
        if (sc) s.add(sc);
      }
    }
    return Array.from(s).sort();
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (roomFilter === 'AVAILABLE' && r.assignedCount >= r.capacity) return false;
      if (roomFilter === 'FULL' && r.assignedCount < r.capacity) return false;
      if (roomFilter === 'EMPTY' && r.assignedCount > 0) return false;
      if (blockFilter !== 'ALL' && r.building !== blockFilter) return false;
      if (floorFilter !== 'ALL' && r.floor !== floorFilter) return false;
      if (deptFilter !== 'ALL' && !(r.teams ?? []).some((t) => t.department === deptFilter)) return false;
      if (semFilter !== 'ALL' && !(r.teams ?? []).some((t) => String(t.semester ?? '') === semFilter)) return false;
      if (
        subjectFilter !== 'ALL' &&
        !(r.teams ?? []).some(
          (t) =>
            (t.subjectCode || '').toUpperCase() === subjectFilter.toUpperCase() ||
            t.subject === subjectFilter,
        )
      ) {
        return false;
      }
      if (coverageFilter !== 'ALL') {
        const rJudges = judgesByRoom.get((r.roomNo ?? '').toUpperCase()) ?? [];
        const derivedStatus =
          r.coverageStatus ??
          (r.assignedCount === 0
            ? 'EMPTY_ROOM'
            : rJudges.length > 2 || r.isMixedExisting
              ? 'CONFLICT'
              : rJudges.length === 2
                ? 'FULLY_COVERED'
                : rJudges.length === 1
                  ? 'PARTIAL_COVERAGE'
                  : 'UNASSIGNED');
        if (derivedStatus !== coverageFilter) return false;
      }
      if (!q) return true;
      const roomJudges = judgesByRoom.get((r.roomNo ?? '').toUpperCase()) ?? [];
      return (
        (r.roomNo ?? '').toLowerCase().includes(q) ||
        (r.building ?? '').toLowerCase().includes(q) ||
        (r.floor ?? '').toLowerCase().includes(q) ||
        (r.department ?? '').toLowerCase().includes(q) ||
        (r.subjectCode ?? '').toLowerCase().includes(q) ||
        (r.subject ?? '').toLowerCase().includes(q) ||
        (r.teams ?? []).some(
          (t) =>
            (t.teamName ?? '').toLowerCase().includes(q) ||
            (t.teamCode ?? '').toLowerCase().includes(q) ||
            (t.projectTitle ?? '').toLowerCase().includes(q),
        ) ||
        roomJudges.some((j) => (j.fullName ?? '').toLowerCase().includes(q))
      );
    });
  }, [
    rooms,
    query,
    roomFilter,
    blockFilter,
    floorFilter,
    deptFilter,
    semFilter,
    subjectFilter,
    coverageFilter,
    judgesByRoom,
  ]);

  const filteredUnassigned = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return unassigned;
    return unassigned.filter(
      (t) =>
        (t.teamName ?? '').toLowerCase().includes(q) ||
        (t.teamCode ?? '').toLowerCase().includes(q) ||
        (t.department ?? '').toLowerCase().includes(q) ||
        (t.subjectCode ?? t.subject ?? '').toLowerCase().includes(q) ||
        (t.projectTitle ?? '').toLowerCase().includes(q),
    );
  }, [unassigned, query]);

  const hasActiveFilters =
    query.trim() !== '' ||
    roomFilter !== 'ALL' ||
    blockFilter !== 'ALL' ||
    floorFilter !== 'ALL' ||
    deptFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    subjectFilter !== 'ALL' ||
    coverageFilter !== 'ALL';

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

  const openAcademicCorrection = (t: Team) => {
    const activeDepts = getActiveDepartments(academicConfig);
    const matchedDept = activeDepts.find(
      (d) => d.code.toUpperCase() === (t.department || '').trim().toUpperCase(),
    );
    const dept = matchedDept?.code ?? '';
    const validSems = dept ? getActiveSemestersForDepartmentYear(academicConfig, dept) : [];
    const sem =
      dept && typeof t.semester === 'number' && validSems.includes(t.semester)
        ? t.semester
        : 0;
    const yr = sem > 0 ? (semesterToAcademicYear(sem) ?? t.academicYear ?? 0) : 0;
    const validSubjs =
      dept && sem > 0 ? getActiveSubjectsForDepartmentSemester(academicConfig, dept, sem) : [];
    const matchedSubj = validSubjs.find(
      (s) =>
        s.code.toUpperCase() === (t.subjectCode || t.subject || '').toUpperCase() ||
        s.name.toLowerCase() === (t.subject || '').toLowerCase(),
    );
    const cleanSec = (t.section || '').trim().toUpperCase();
    setAcademicEditError(null);
    setAcademicEditTeam(t);
    setAcademicEditForm({
      department: dept,
      academicYear: yr,
      semester: sem,
      subjectCode: matchedSubj?.code ?? '',
      subject: matchedSubj?.name ?? '',
      section: cleanSec || 'A',
      className:
        dept && sem > 0 && cleanSec ? computeAutoClassName(dept, sem, cleanSec) : '',
      roomNo: '',
    });
  };

  const handleSaveAcademicCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!academicEditTeam || academicEditBusy) return;
    setAcademicEditError(null);

    const check = resolveAcademicSelection(academicConfig, {
      department: academicEditForm.department,
      academicYear: academicEditForm.academicYear,
      semester: academicEditForm.semester,
      subjectCode: academicEditForm.subjectCode,
      subject: academicEditForm.subject,
      requireActive: true,
    });
    if (!check.valid) {
      setAcademicEditError(
        check.error || 'Select a valid Department, Academic Year, Semester, and Subject.',
      );
      return;
    }
    if (!academicEditForm.section.trim()) {
      setAcademicEditError('Select or enter a valid Section.');
      return;
    }

    setAcademicEditBusy(true);
    try {
      await apiFetch(`/api/admin/teams/${academicEditTeam.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          department: academicEditForm.department,
          academicYear: academicEditForm.academicYear,
          semester: academicEditForm.semester,
          subjectCode: academicEditForm.subjectCode,
          subject: academicEditForm.subject,
          section: academicEditForm.section.trim().toUpperCase(),
          className: computeAutoClassName(
            academicEditForm.department,
            academicEditForm.semester,
            academicEditForm.section,
          ),
          clearIncompatibleRoom: true,
          confirmEvaluationRevalidation: true,
        }),
      });
      const updatedName = academicEditTeam.teamName;
      setAcademicEditTeam(null);
      onToastRef.current(
        'success',
        `Academic details updated for ${updatedName}. Ready for room allocation.`,
      );
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      broadcastPortalSync({ type: 'rooms_updated', at: Date.now() });
      await load();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to update academic details.';
      setAcademicEditError(msg);
      onToastRef.current('error', msg);
    } finally {
      setAcademicEditBusy(false);
    }
  };

  const partitionedUnassigned = useMemo(() => {
    const ready: Team[] = [];
    const configRequired: Array<{ team: Team; issues: string[] }> = [];
    for (const t of filteredUnassigned) {
      const diag = diagnoseTeamAcademicStatus(academicConfig, t);
      const isEligible = t.academicEligible !== false && diag.valid;
      if (isEligible) {
        ready.push(t);
      } else {
        const issues =
          Array.isArray(t.academicIssues) && t.academicIssues.length > 0
            ? t.academicIssues
            : diag.issues;
        configRequired.push({ team: t, issues });
      }
    }
    return { ready, configRequired };
  }, [filteredUnassigned, academicConfig]);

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
          body: JSON.stringify({
            mode: 'department_wise',
            previewFingerprint: allocPreview.previewFingerprint,
          }),
        },
      );
      if (!mountedRef.current) return;
      setAllocPreview(null);
      setBusyAutoCommit(false);
      onToastRef.current(
        'success',
        `Auto-allocated ${res.assigned} team(s) by Department + Semester + Subject${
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
                  ? 'Calculating segregated room allocation preview...'
                  : busyAutoCommit
                    ? 'Applying confirmed room allocation...'
                    : (autoUnavailableReason ??
                      'Preview Department + Semester + Subject automatic room allocation')
              }
              onClick={() => void handleOpenAutoPreview()}
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              {previewLoading ? 'Loading Preview...' : 'Auto Allocate Rooms'}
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
          className="rounded-[var(--radius-card)] navy-card p-5 sm:p-6 border border-dashed space-y-4"
          style={{ borderColor: 'var(--status-warning-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--status-warning-text)]">
                Unassigned Teams Queue ({filteredUnassigned.length})
              </h3>
              <p className="type-caption">
                Select a room with open capacity manually or use Auto Allocate Rooms above.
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
            <div className="space-y-4">
              {partitionedUnassigned.ready.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--status-success-text)]">
                      Ready for Allocation ({partitionedUnassigned.ready.length})
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {partitionedUnassigned.ready.map((t) => (
                      <div
                        key={t.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)]"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--text-primary)] break-words">
                            {t.teamName}
                          </p>
                          <p className="type-mono-id text-[var(--text-muted)] break-words">
                            {t.teamCode} · {t.department}
                            {t.semester ? ` · Sem ${t.semester}` : ''}
                            {t.subjectCode || t.subject ? ` · ${t.subjectCode || t.subject}` : ''} · Sec {t.section}
                          </p>
                        </div>
                        <select
                          value=""
                          disabled={assigningTeamId === t.id}
                          aria-label={`Assign room for ${t.teamName}`}
                          onChange={(e) => e.target.value && void handleAssign(t.id, e.target.value)}
                          className={`${selectCompactClass} w-full sm:w-auto sm:max-w-[230px] shrink-0`}
                        >
                          <option value="">Assign...</option>
                          {rooms
                            .map((r) => {
                              const teamGroup = buildAcademicGroupKey(
                                t.department,
                                t.semester,
                                t.subjectCode || t.subject,
                              );
                              const rGroups = new Set(
                                (r.teams ?? [])
                                  .map((rt) =>
                                    buildAcademicGroupKey(
                                      rt.department,
                                      rt.semester,
                                      rt.subjectCode || rt.subject,
                                    ),
                                  )
                                  .filter(Boolean),
                              );
                              const compat =
                                r.assignedCount < r.capacity &&
                                (rGroups.size === 0 || (rGroups.size === 1 && rGroups.has(teamGroup)));
                              const cohortLabel =
                                r.assignedCount === 0
                                  ? 'Empty'
                                  : r.department
                                    ? `${r.department}${r.semester ? ` Sem ${r.semester}` : ''}${r.subjectCode ? ` ${r.subjectCode}` : ''}`
                                    : 'Mixed';
                              return { r, compat, cohortLabel };
                            })
                            .sort((a, b) => Number(b.compat) - Number(a.compat) || a.r.roomNo.localeCompare(b.r.roomNo, undefined, { numeric: true }))
                            .map(({ r, compat, cohortLabel }) => {
                              const full = r.assignedCount >= r.capacity;
                              return (
                                <option key={r.id} value={r.roomNo} disabled={!compat || full}>
                                  {r.roomNo} · {cohortLabel} ({r.assignedCount}/{r.capacity})
                                  {full ? ' · Full' : ''}
                                </option>
                              );
                            })}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {partitionedUnassigned.configRequired.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--status-warning-text)]">
                      Academic Configuration Required ({partitionedUnassigned.configRequired.length})
                    </p>
                    <span className="text-xs text-[var(--text-muted)]">
                      Valid teams allocate normally while legacy teams await configuration updates.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {partitionedUnassigned.configRequired.map(({ team: t, issues }) => (
                      <div
                        key={t.id}
                        className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--status-warning-border)] space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-[var(--text-heading)]">
                                {t.teamName}
                              </span>
                              <Badge variant="neutral" className="font-mono">
                                {t.teamCode}
                              </Badge>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              Current: {t.department || 'No Dept'} ·{' '}
                              {t.semester ? `Sem ${t.semester}` : 'No Sem'} ·{' '}
                              {t.subjectCode || t.subject || 'No Subject'} · Sec {t.section || '—'}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => openAcademicCorrection(t)}
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Update Academic Details
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {issues.map((issue) => (
                            <Badge key={issue} variant="warning">
                              {issue}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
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
          setBlockFilter('ALL');
          setFloorFilter('ALL');
          setDeptFilter('ALL');
          setSemFilter('ALL');
          setSubjectFilter('ALL');
          setCoverageFilter('ALL');
        }}
        filters={
          <>
            <select
              aria-label="Filter rooms by block"
              value={blockFilter}
              onChange={(e) => setBlockFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Blocks</option>
              {blockOptions.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
            <select
              aria-label="Filter rooms by floor"
              value={floorFilter}
              onChange={(e) => setFloorFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Floors</option>
              {floorOptions.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            <select
              aria-label="Filter rooms by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Depts</option>
              {roomDeptOptions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              aria-label="Filter rooms by semester"
              value={semFilter}
              onChange={(e) => setSemFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Semesters</option>
              {roomSemOptions.map((s) => (
                <option key={s} value={String(s)}>Sem {s}</option>
              ))}
            </select>
            <select
              aria-label="Filter rooms by subject"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Subjects</option>
              {roomSubjOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Filter rooms by availability"
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value as RoomFilter)}
              className={selectClass}
            >
              <option value="ALL">All Occupancy</option>
              <option value="AVAILABLE">Has Open Capacity</option>
              <option value="FULL">At Full Capacity</option>
              <option value="EMPTY">Empty Rooms</option>
            </select>
            <select
              aria-label="Filter rooms by judge coverage"
              value={coverageFilter}
              onChange={(e) => setCoverageFilter(e.target.value as RoomCoverageFilter)}
              className={selectClass}
            >
              <option value="ALL">All Judge Coverage</option>
              <option value="FULLY_COVERED">Fully Covered (2/2)</option>
              <option value="PARTIAL_COVERAGE">Partially Covered (1/2)</option>
              <option value="UNASSIGNED">Unassigned (0/2)</option>
              <option value="EMPTY_ROOM">Empty Room</option>
              <option value="CONFLICT">Conflict Review</option>
            </select>
          </>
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
                      {r.isMixedExisting && (
                        <Badge variant="danger">Assignment Conflict — Mixed Cohort</Badge>
                      )}
                      {r.department && !r.isMixedExisting && (
                        <Badge variant="info">
                          {r.department}{r.semester ? ` · Sem ${r.semester}` : ''}{r.subjectCode ? ` · ${r.subjectCode}` : ''}
                        </Badge>
                      )}
                    </div>
                    <p className="type-caption">
                      {r.building} · {r.floor}
                      {r.expectedEvaluations ? ` · Eval ${r.submittedEvaluations ?? 0}/${r.expectedEvaluations} (${r.evalProgressPct ?? 0}%)` : ''}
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
                    <Badge variant={roomTeams.length > 0 ? 'danger' : 'neutral'}>
                      {roomTeams.length > 0 ? 'Unassigned — 0/2' : 'Empty Room — Not Required'}
                    </Badge>
                  ) : (
                    <>
                      {roomJudges.slice(0, 2).map((j, jIdx) => (
                        <Badge key={j.id} variant="info">
                          J{jIdx + 1}: {j.fullName}
                        </Badge>
                      ))}
                      {roomJudges.length === 2 && roomTeams.length > 0 && !r.isMixedExisting && (
                        <Badge variant="success">Fully Covered — 2/2</Badge>
                      )}
                      {roomJudges.length === 1 && roomTeams.length > 0 && (
                        <Badge variant="warning">Partially Covered — 1/2</Badge>
                      )}
                      {(roomJudges.length > 2 || r.isMixedExisting) && (
                        <Badge variant="danger">Assignment Conflict — Review Required</Badge>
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
        title="Automatic Room Allocation"
        subtitle="Teams are strictly segregated by Department → Semester → Subject in natural room order. Compatible sections may share a room."
        maxWidth="max-w-5xl"
      >
        {allocPreview && (() => {
          const deptSummary = allocPreview.departmentSummary ?? [];
          const fullPlan = allocPreview.plan ?? [];
          const proposedRooms = fullPlan.filter((p) => p.addingTeams > 0);
          const filteredProposed = proposedRooms.filter((p) => {
            if (previewDeptFilter !== 'ALL' && p.assignedDepartment !== previewDeptFilter) return false;
            if (previewSemFilter !== 'ALL' && String(p.assignedSemester ?? '') !== previewSemFilter) return false;
            if (previewSubjFilter !== 'ALL' && p.assignedSubjectCode !== previewSubjFilter) return false;
            const q = previewSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              p.roomNo.toLowerCase().includes(q) ||
              (p.assignedSubjectName ?? '').toLowerCase().includes(q) ||
              p.teamCodes.some((tc) => tc.toLowerCase().includes(q))
            );
          });
          const previewDepts = Array.from(new Set(proposedRooms.map((p) => p.assignedDepartment).filter(Boolean) as string[])).sort();
          const previewSems = Array.from(new Set(proposedRooms.map((p) => p.assignedSemester).filter((s): s is number => s !== null))).sort((a, b) => a - b);
          const previewSubjs = Array.from(new Set(proposedRooms.map((p) => p.assignedSubjectCode).filter(Boolean) as string[])).sort();
          const unallocated = allocPreview.unallocatedTeams ?? [];
          return (
            <div className="space-y-4">
              {autoCommitError && <Alert variant="error">{autoCommitError}</Alert>}

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Total / Assigned</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {allocPreview.totalTeamsCount} / {allocPreview.previouslyAssignedCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Unassigned / Groups</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {allocPreview.eligibleCount} / {allocPreview.academicGroupsCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Proposed / Rooms</p>
                  <p className="font-mono font-bold text-base text-[var(--status-success-text)] mt-0.5">
                    +{allocPreview.canAllocateCount} ({allocPreview.proposedRoomsCount})
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Remaining Unassigned</p>
                  <p className="font-mono font-bold text-base text-[var(--status-warning-text)] mt-0.5">
                    {allocPreview.remainingUnassignedCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                  <p className="text-[var(--text-muted)]">Unused Segregation Slots</p>
                  <p className="font-mono font-bold text-base text-[var(--text-heading)] mt-0.5">
                    {allocPreview.unusedSegregationCapacity}
                    {allocPreview.conflictsCount > 0 ? ` · ${allocPreview.conflictsCount} conflict(s)` : ''}
                  </p>
                </div>
              </div>

              {deptSummary.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[var(--text-heading)]">
                    Academic Cohort Breakdown (Department → Semester → Subject)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {deptSummary.map((d, idx) => (
                      <div
                        key={d.groupKey || `${d.department}-${idx}`}
                        className="px-2.5 py-1.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs flex items-center gap-2"
                      >
                        <span className="font-semibold text-[var(--text-heading)]">
                          {d.department}
                          {d.semester ? ` · Sem ${d.semester}` : ''}
                          {d.subjectCode ? ` · ${d.subjectCode}` : ''}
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

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <p className="font-semibold text-[var(--text-heading)]">
                    Proposed Room Assignments ({filteredProposed.length})
                  </p>
                  <span className="text-[var(--text-muted)]">
                    {allocPreview.availableSlots} total open slot(s) across {allocPreview.availableRoomsCount} room(s)
                  </span>
                </div>

                {proposedRooms.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={previewSearch}
                      onChange={(e) => setPreviewSearch(e.target.value)}
                      placeholder="Filter room or team..."
                      className={inputClass}
                    />
                    <select
                      value={previewDeptFilter}
                      onChange={(e) => setPreviewDeptFilter(e.target.value)}
                      className={selectClass}
                    >
                      <option value="ALL">All Departments</option>
                      {previewDepts.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <select
                      value={previewSemFilter}
                      onChange={(e) => setPreviewSemFilter(e.target.value)}
                      className={selectClass}
                    >
                      <option value="ALL">All Semesters</option>
                      {previewSems.map((s) => <option key={s} value={String(s)}>Sem {s}</option>)}
                    </select>
                    <select
                      value={previewSubjFilter}
                      onChange={(e) => setPreviewSubjFilter(e.target.value)}
                      className={selectClass}
                    >
                      <option value="ALL">All Subjects</option>
                      {previewSubjs.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                )}

                {filteredProposed.length === 0 ? (
                  <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                    No proposed room assignments match the current filters under strict academic segregation rules.
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--border-default)]">
                    <table className="w-full text-xs text-left">
                      <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="py-2 px-3">Room</th>
                          <th className="py-2 px-3">Department</th>
                          <th className="py-2 px-3">Semester</th>
                          <th className="py-2 px-3">Subject</th>
                          <th className="py-2 px-3">Teams</th>
                          <th className="py-2 px-3 text-right">Capacity</th>
                          <th className="py-2 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {filteredProposed.map((p) => {
                          const teamCodes = p.teamCodes ?? [];
                          const expanded = expandedPreviewRooms.has(p.roomId);
                          return (
                            <React.Fragment key={p.roomId}>
                              <tr>
                                <td className="py-2 px-3 font-mono font-semibold text-[var(--text-heading)] whitespace-nowrap">
                                  {p.roomNo}{' '}
                                  <span className="font-sans font-normal text-[var(--text-muted)]">
                                    ({p.building})
                                  </span>
                                </td>
                                <td className="py-2 px-3">
                                  <Badge variant="info">{p.assignedDepartment || '—'}</Badge>
                                </td>
                                <td className="py-2 px-3 font-mono">
                                  {p.assignedSemester ? `Sem ${p.assignedSemester}` : '—'}
                                </td>
                                <td className="py-2 px-3 font-medium">
                                  {p.assignedSubjectCode || '—'}
                                </td>
                                <td className="py-2 px-3">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedPreviewRooms((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(p.roomId)) next.delete(p.roomId);
                                        else next.add(p.roomId);
                                        return next;
                                      })
                                    }
                                    className="font-mono text-[11px] text-[var(--accent)] hover:underline cursor-pointer text-left"
                                  >
                                    +{p.addingTeams} ({teamCodes.slice(0, 3).join(', ')}
                                    {teamCodes.length > 3 ? ` +${teamCodes.length - 3}` : ''})
                                  </button>
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-semibold">
                                  {p.projectedAssigned} / {p.capacity}
                                </td>
                                <td className="py-2 px-3">
                                  <Badge variant={p.isMixedExisting ? 'danger' : 'success'}>
                                    {p.statusLabel}
                                  </Badge>
                                </td>
                              </tr>
                              {expanded && (p.teamDetails ?? []).length > 0 && (
                                <tr className="bg-[var(--bg-canvas-subtle)]/60">
                                  <td colSpan={7} className="px-4 py-2 text-[11px] text-[var(--text-secondary)]">
                                    {(p.teamDetails ?? []).map((td) => (
                                      <span key={td.id} className="inline-block mr-3">
                                        <strong className="font-mono text-[var(--text-heading)]">{td.teamCode}</strong> {td.teamName} (Sec {td.section})
                                      </span>
                                    ))}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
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
                          <span className="font-mono">{t.teamCode}</span> · {t.teamName} ({t.department}
                          {t.semester ? ` Sem ${t.semester}` : ''}{t.subject ? ` · ${t.subject}` : ''})
                        </span>
                        <span className="text-[var(--status-warning-text)]">{t.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <Button
                  variant="secondary"
                  disabled={busyAutoCommit || previewLoading}
                  onClick={() => void handleOpenAutoPreview()}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Regenerate Preview
                </Button>
                <div className="flex items-center gap-2">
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

      {/* Update Academic Details Modal (Legacy Queue Correction) */}
      <Modal
        open={Boolean(academicEditTeam)}
        onClose={() => !academicEditBusy && setAcademicEditTeam(null)}
        title={
          academicEditTeam
            ? `Update Academic Details — ${academicEditTeam.teamCode}`
            : 'Update Academic Details'
        }
        subtitle={
          academicEditTeam
            ? `${academicEditTeam.teamName} · ${academicEditTeam.projectTitle}`
            : undefined
        }
        maxWidth="max-w-2xl"
      >
        {academicEditTeam && (
          <form onSubmit={handleSaveAcademicCorrection} className="space-y-4">
            <Alert variant="warning">
              Stored legacy values: <strong>{academicEditTeam.department || 'Unset'}</strong> ·{' '}
              <strong>
                {academicEditTeam.semester ? `Sem ${academicEditTeam.semester}` : 'Unset'}
              </strong>{' '}
              · <strong>{academicEditTeam.subjectCode || academicEditTeam.subject || 'Unset'}</strong>.
              Select a valid Department, Academic Year, Semester, Subject, and Section to move this team into Ready for Allocation.
            </Alert>

            {academicEditError && <Alert variant="error">{academicEditError}</Alert>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <AcademicSelectorFields
                config={academicConfig}
                value={academicEditForm}
                onChange={setAcademicEditForm}
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <Button
                variant="secondary"
                disabled={academicEditBusy}
                onClick={() => setAcademicEditTeam(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={academicEditBusy}>
                {academicEditBusy ? 'Saving...' : 'Save Academic Details'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
