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
import {
  buildAcademicGroupKey,
  createDefaultAcademicConfig,
  formatAcademicYearLabel,
  getActiveDepartments,
  getActiveSemestersForDepartmentYear,
  getActiveSubjectsForDepartmentSemester,
  resolveAcademicSelection,
  semesterToAcademicYear,
  type AcademicConfigState,
} from '../../../shared/academicConfig.ts';
import { broadcastPortalSync, subscribePortalSync } from '../../../lib/portalSync.ts';
import { generateClassName } from '../../../shared/teamImportSchema.ts';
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
import {
  AcademicSelectorFields,
  SearchableRoomSelect,
  computeAutoClassName,
  evaluateRoomChoicesForTeam,
} from './AcademicFields.tsx';
import { ExcelImportModal, type BulkImportSubmitResult } from './ExcelImportModal.tsx';
import { QrManagementModal } from './QrManagementModal.tsx';
import { TeamDetailsDrawer } from './TeamDetailsDrawer.tsx';
import { TeamFormModal } from './TeamFormModal.tsx';
import type { AdminNavigationHint, AdminRoom, AdminTeam, MemberDraft } from './adminUtils.ts';

type RoomStatusFilter = 'ALL' | 'ASSIGNED' | 'UNASSIGNED';
type CertFilter = 'ALL' | 'RELEASED' | 'PENDING';
type AttendanceFilter = 'ALL' | 'PRESENT' | 'PARTIAL' | 'ABSENT';
type EvalFilter = 'ALL' | 'COMPLETED' | 'PARTIAL' | 'PENDING';
type GroupByMode = 'none' | 'department' | 'semester' | 'subject';
type SortOption = 'default' | 'code' | 'name' | 'attendance';

export const AdminTeams: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [academicConfig, setAcademicConfig] = useState<AcademicConfigState>(() =>
    createDefaultAcademicConfig(),
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Connected Academic Filters, status filters, grouping, sorting & pagination
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [semFilter, setSemFilter] = useState('ALL');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [roomStatusFilter, setRoomStatusFilter] = useState<RoomStatusFilter>('ALL');
  const [roomNoFilter, setRoomNoFilter] = useState('ALL');
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceFilter>('ALL');
  const [evalFilter, setEvalFilter] = useState<EvalFilter>('ALL');
  const [certFilter, setCertFilter] = useState<CertFilter>('ALL');
  const [groupBy, setGroupBy] = useState<GroupByMode>('none');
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
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmEvalRevalidation, setConfirmEvalRevalidation] = useState(false);

  const [editForm, setEditForm] = useState({
    teamName: '',
    projectTitle: '',
    projectDescription: '',
    department: '',
    academicYear: 1,
    semester: 1,
    section: '',
    subjectCode: '',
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
      const [tRes, rRes, aRes] = await Promise.all([
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams', { signal: controller.signal }),
        apiFetch<{ rooms: AdminRoom[] }>('/api/admin/rooms', { signal: controller.signal }),
        apiFetch<AcademicConfigState>('/api/academic-config', { signal: controller.signal }).catch(() => null),
      ]);
      if (!controller.signal.aborted) {
        setTeams(tRes.teams);
        setRooms(rRes.rooms);
        if (aRes?.departments) setAcademicConfig(aRes);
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

  useEffect(() => {
    return subscribePortalSync((ev) => {
      if (ev.type === 'academic_config_updated' || ev.type === 'rooms_updated' || ev.type === 'evaluations_updated') {
        void load();
      }
    });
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

  const departments = useMemo(() => {
    const set = new Set<string>(academicConfig.departments.filter((d) => d.isActive).map((d) => d.code));
    for (const t of teams) if (t.department) set.add(t.department);
    return Array.from(set).sort();
  }, [academicConfig.departments, teams]);

  const yearsOptions = useMemo(() => {
    const set = new Set<number>();
    for (const o of academicConfig.offerings) {
      if (o.isActive && (deptFilter === 'ALL' || o.departmentCode === deptFilter)) {
        set.add(o.academicYear);
      }
    }
    for (const t of teams) {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) continue;
      const yr = t.academicYear ?? semesterToAcademicYear(t.semester);
      if (yr) set.add(yr);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [academicConfig.offerings, teams, deptFilter]);

  const semesterOptions = useMemo(() => {
    const set = new Set<number>();
    for (const o of academicConfig.offerings) {
      if (!o.isActive) continue;
      if (deptFilter !== 'ALL' && o.departmentCode !== deptFilter) continue;
      if (yearFilter !== 'ALL' && String(o.academicYear) !== yearFilter) continue;
      set.add(o.semester);
    }
    for (const t of teams) {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) continue;
      const yr = t.academicYear ?? semesterToAcademicYear(t.semester);
      if (yearFilter !== 'ALL' && String(yr ?? '') !== yearFilter) continue;
      if (typeof t.semester === 'number') set.add(t.semester);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [academicConfig.offerings, teams, deptFilter, yearFilter]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    const subjNameByCode = new Map(academicConfig.subjects.map((s) => [s.code.toUpperCase(), s.name]));
    for (const o of academicConfig.offerings) {
      if (!o.isActive) continue;
      if (deptFilter !== 'ALL' && o.departmentCode !== deptFilter) continue;
      if (yearFilter !== 'ALL' && String(o.academicYear) !== yearFilter) continue;
      if (semFilter !== 'ALL' && String(o.semester) !== semFilter) continue;
      map.set(o.subjectCode, subjNameByCode.get(o.subjectCode) ?? o.subjectName ?? o.subjectCode);
    }
    for (const t of teams) {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) continue;
      const yr = t.academicYear ?? semesterToAcademicYear(t.semester);
      if (yearFilter !== 'ALL' && String(yr ?? '') !== yearFilter) continue;
      if (semFilter !== 'ALL' && String(t.semester ?? '') !== semFilter) continue;
      const key = (t.subjectCode || t.subject || '').trim();
      if (key && !map.has(key)) map.set(key, t.subject || key);
    }
    return Array.from(map.entries())
      .map(([code, label]) => ({ code, label }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [academicConfig, teams, deptFilter, yearFilter, semFilter]);

  const sectionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const t of teams) {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) continue;
      if (semFilter !== 'ALL' && String(t.semester ?? '') !== semFilter) continue;
      if (subjectFilter !== 'ALL' && (t.subjectCode || t.subject) !== subjectFilter) continue;
      if (t.section) set.add(t.section);
    }
    return Array.from(set).sort();
  }, [teams, deptFilter, semFilter, subjectFilter]);

  const assignedRoomOptions = useMemo(
    () =>
      Array.from(new Set(teams.map((t) => t.roomNo).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true }),
      ),
    [teams],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = teams.filter((t) => {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) return false;
      const yr = t.academicYear ?? semesterToAcademicYear(t.semester);
      if (yearFilter !== 'ALL' && String(yr ?? '') !== yearFilter) return false;
      if (semFilter !== 'ALL' && String(t.semester ?? '') !== semFilter) return false;
      if (
        subjectFilter !== 'ALL' &&
        (t.subjectCode || '').toUpperCase() !== subjectFilter.toUpperCase() &&
        t.subject !== subjectFilter
      ) {
        return false;
      }
      if (sectionFilter !== 'ALL' && t.section.toUpperCase() !== sectionFilter.toUpperCase()) return false;
      if (roomStatusFilter === 'ASSIGNED' && !t.roomNo) return false;
      if (roomStatusFilter === 'UNASSIGNED' && Boolean(t.roomNo)) return false;
      if (roomNoFilter !== 'ALL' && t.roomNo !== roomNoFilter) return false;
      if (attendanceFilter === 'PRESENT' && (t.members.length === 0 || t.presentCount < t.members.length)) return false;
      if (attendanceFilter === 'PARTIAL' && (t.presentCount === 0 || t.presentCount >= t.members.length)) return false;
      if (attendanceFilter === 'ABSENT' && t.presentCount > 0) return false;
      if (evalFilter === 'COMPLETED' && t.evalCount < 2) return false;
      if (evalFilter === 'PARTIAL' && (t.evalCount === 0 || t.evalCount >= 2)) return false;
      if (evalFilter === 'PENDING' && t.evalCount > 0) return false;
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
        (t.subjectCode ?? '').toLowerCase().includes(q) ||
        t.roomNo.toLowerCase().includes(q) ||
        t.leaderName.toLowerCase().includes(q) ||
        t.members.some(
          (m) =>
            m.fullName.toLowerCase().includes(q) || m.studentCode.toLowerCase().includes(q),
        )
      );
    });

    if (groupBy === 'department') {
      return [...base].sort(
        (a, b) => a.department.localeCompare(b.department) || (a.semester ?? 0) - (b.semester ?? 0) || a.teamCode.localeCompare(b.teamCode),
      );
    }
    if (groupBy === 'semester') {
      return [...base].sort(
        (a, b) => (a.semester ?? 0) - (b.semester ?? 0) || a.department.localeCompare(b.department) || a.teamCode.localeCompare(b.teamCode),
      );
    }
    if (groupBy === 'subject') {
      return [...base].sort(
        (a, b) => (a.subjectCode || a.subject).localeCompare(b.subjectCode || b.subject) || a.department.localeCompare(b.department) || a.teamCode.localeCompare(b.teamCode),
      );
    }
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
  }, [
    teams,
    query,
    deptFilter,
    yearFilter,
    semFilter,
    subjectFilter,
    sectionFilter,
    roomStatusFilter,
    roomNoFilter,
    attendanceFilter,
    evalFilter,
    certFilter,
    groupBy,
    sortBy,
  ]);

  // Reset pagination whenever filters change
  useEffect(() => {
    setPage(1);
  }, [
    query,
    deptFilter,
    yearFilter,
    semFilter,
    subjectFilter,
    sectionFilter,
    roomStatusFilter,
    roomNoFilter,
    attendanceFilter,
    evalFilter,
    certFilter,
    groupBy,
    sortBy,
    pageSize,
  ]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const hasActiveFilters =
    query.trim() !== '' ||
    deptFilter !== 'ALL' ||
    yearFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    subjectFilter !== 'ALL' ||
    sectionFilter !== 'ALL' ||
    roomStatusFilter !== 'ALL' ||
    roomNoFilter !== 'ALL' ||
    attendanceFilter !== 'ALL' ||
    evalFilter !== 'ALL' ||
    certFilter !== 'ALL';

  const resetFilters = () => {
    setQuery('');
    setDeptFilter('ALL');
    setYearFilter('ALL');
    setSemFilter('ALL');
    setSubjectFilter('ALL');
    setSectionFilter('ALL');
    setRoomStatusFilter('ALL');
    setRoomNoFilter('ALL');
    setAttendanceFilter('ALL');
    setEvalFilter('ALL');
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
    academicYear: number;
    semester: number;
    section: string;
    subject: string;
    subjectCode: string;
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
      resetFilters();
      onToast('success', 'Team registered successfully.');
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
    setEditError(null);
    setConfirmEvalRevalidation(false);
    setEditTeam(t);
    setEditForm({
      teamName: t.teamName,
      projectTitle: t.projectTitle,
      projectDescription: t.projectDescription,
      department: dept,
      academicYear: yr,
      semester: sem,
      section: cleanSec,
      subjectCode: matchedSubj?.code ?? '',
      subject: matchedSubj?.name ?? '',
      className:
        dept && sem > 0 && cleanSec
          ? computeAutoClassName(dept, sem, cleanSec)
          : t.className || generateClassName(t.semester ?? 0, t.department, cleanSec),
      roomNo: t.roomNo,
    });
  };

  const isEditDirty = Boolean(
    editTeam &&
      (editForm.teamName !== editTeam.teamName ||
        editForm.projectTitle !== editTeam.projectTitle ||
        editForm.projectDescription !== editTeam.projectDescription ||
        editForm.department !== editTeam.department ||
        editForm.semester !== (editTeam.semester ?? 0) ||
        editForm.section !== editTeam.section ||
        editForm.subjectCode !== (editTeam.subjectCode ?? '') ||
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

  const editCohortChanged = Boolean(
    editTeam &&
      buildAcademicGroupKey(
        editTeam.department,
        editTeam.semester,
        editTeam.subjectCode || editTeam.subject,
      ) !==
        buildAcademicGroupKey(
          editForm.department,
          editForm.semester,
          editForm.subjectCode || editForm.subject,
        ),
  );

  const editRoomConflict = useMemo(() => {
    if (!editTeam || !editForm.roomNo.trim()) return null;
    const choices = evaluateRoomChoicesForTeam(
      rooms,
      {
        department: editForm.department,
        semester: editForm.semester,
        subjectCode: editForm.subjectCode,
        subject: editForm.subject,
      },
      editTeam.id,
    );
    const current = choices.find(
      (c) => c.room.roomNo.toUpperCase() === editForm.roomNo.trim().toUpperCase(),
    );
    if (!current || current.compatible) return null;
    return current.unavailableReason || `Room ${current.room.roomNo} is incompatible with this academic cohort.`;
  }, [editTeam, editForm, rooms]);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTeam || busy) return;
    setEditError(null);

    if (editForm.teamName.trim().length < 2 || editForm.projectTitle.trim().length < 2) {
      setEditError('Team Name and Project Title must be at least 2 characters.');
      return;
    }
    const check = resolveAcademicSelection(academicConfig, {
      department: editForm.department,
      academicYear: editForm.academicYear,
      semester: editForm.semester,
      subjectCode: editForm.subjectCode,
      subject: editForm.subject,
      requireActive: true,
    });
    if (!check.valid) {
      setEditError(check.error || 'Select a valid Department, Academic Year, Semester, and Subject.');
      return;
    }
    if (!editForm.section.trim()) {
      setEditError('Select or enter a valid Section.');
      return;
    }
    if (editRoomConflict) {
      setEditError(`Resolve room assignment conflict before saving: ${editRoomConflict}`);
      return;
    }
    if (editCohortChanged && editTeam.evalCount > 0 && !confirmEvalRevalidation) {
      setEditError(
        `Confirm academic revalidation below before changing ${editTeam.teamName}'s academic cohort (${editTeam.evalCount} existing evaluation record(s)).`,
      );
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch<{
        team: AdminTeam;
        clearedIncompatibleRoom?: string | null;
        evaluationWarning?: string | null;
      }>(`/api/admin/teams/${editTeam.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editForm,
          section: editForm.section.trim().toUpperCase(),
          className: computeAutoClassName(
            editForm.department,
            editForm.semester,
            editForm.section,
          ),
          clearIncompatibleRoom: Boolean(editCohortChanged && !editForm.roomNo.trim()),
          confirmEvaluationRevalidation: confirmEvalRevalidation,
        }),
      });
      onToast(
        'success',
        res.evaluationWarning
          ? `Updated ${editForm.teamName}. ${res.evaluationWarning}`
          : `Updated ${editForm.teamName}.`,
      );
      setEditTeam(null);
      broadcastPortalSync({ type: 'rooms_updated', at: Date.now() });
      broadcastPortalSync({ type: 'academic_config_updated', at: Date.now() });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed';
      setEditError(msg);
      onToast('error', msg);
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
      resetFilters();
      onToast(
        'success',
        `Successfully registered ${res.importedTeams} ${res.importedTeams === 1 ? 'team' : 'teams'}.`,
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
        `Assigned ${res.newLeader.fullName} as designated Team Leader (${res.invitation.status === 'activated' ? 'account linked' : 'ready for /student/signup'}).`,
      );
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not change leader');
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

  const handleAddMember = async (
    team: AdminTeam,
    draft: { studentCode: string; fullName: string; email: string; phone: string },
  ): Promise<boolean> => {
    try {
      await apiFetch(`/api/admin/teams/${team.id}/members`, {
        method: 'POST',
        body: JSON.stringify(draft),
      });
      onToast('success', `Added ${draft.fullName.trim()} to ${team.teamName}.`);
      await load();
      return true;
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not add participant.');
      return false;
    }
  };

  const handleUpdateMember = async (
    team: AdminTeam,
    memberId: string,
    patch: { studentCode: string; fullName: string; email: string; phone: string },
  ): Promise<boolean> => {
    try {
      await apiFetch(`/api/admin/teams/${team.id}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onToast('success', `Updated participant ${patch.fullName.trim()}.`);
      await load();
      return true;
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update participant.');
      return false;
    }
  };

  const handleRemoveMember = async (team: AdminTeam, memberId: string): Promise<boolean> => {
    try {
      await apiFetch(`/api/admin/teams/${team.id}/members/${memberId}`, {
        method: 'DELETE',
      });
      onToast('success', `Removed participant from ${team.teamName}.`);
      await load();
      return true;
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not remove participant.');
      return false;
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
        AcademicYear: formatAcademicYearLabel(t.academicYear ?? semesterToAcademicYear(t.semester)),
        Semester: t.semester ?? '',
        SubjectCode: t.subjectCode ?? '',
        Subject: t.subject,
        Section: t.section,
        Class: t.className,
        RoomNo: t.roomNo || 'Unassigned',
        StudentCode: m.studentCode,
        StudentName: m.fullName,
        Role: m.isLeader ? 'Leader' : 'Member',
        Email: m.email,
        Phone: m.phone,
        Attendance: m.present ? 'Present' : 'Absent',
        Evaluations: `${t.evalCount}/2`,
        CertificateApproved: t.certificateApproved ? 'Yes' : 'No',
      })),
    );
    try {
      await exportToExcel(
        rows,
        'TeamsAndStudents',
        hasActiveFilters ? 'Project_Expo_2027_Teams_Filtered.xlsx' : 'Project_Expo_2027_Teams.xlsx',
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
        stackedActions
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
                void downloadTeamImportTemplate(academicConfig)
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
      <div className="metrics-grid">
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
              onChange={(e) => {
                setDeptFilter(e.target.value);
                setYearFilter('ALL');
                setSemFilter('ALL');
                setSubjectFilter('ALL');
                setSectionFilter('ALL');
              }}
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
              aria-label="Filter by academic year"
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setSemFilter('ALL');
                setSubjectFilter('ALL');
              }}
              className={selectClass}
            >
              <option value="ALL">All Years</option>
              {yearsOptions.map((y) => (
                <option key={y} value={String(y)}>
                  {formatAcademicYearLabel(y)}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by semester"
              value={semFilter}
              onChange={(e) => {
                setSemFilter(e.target.value);
                setSubjectFilter('ALL');
                setSectionFilter('ALL');
              }}
              className={selectClass}
            >
              <option value="ALL">All Semesters</option>
              {semesterOptions.map((s) => (
                <option key={s} value={String(s)}>
                  Sem {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by subject"
              value={subjectFilter}
              onChange={(e) => {
                setSubjectFilter(e.target.value);
                setSectionFilter('ALL');
              }}
              className={selectClass}
            >
              <option value="ALL">All Subjects</option>
              {subjectOptions.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by section"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className={selectClass}
            >
              <option value="ALL">All Sections</option>
              {sectionOptions.map((sec) => (
                <option key={sec} value={sec}>
                  Sec {sec}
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
            {assignedRoomOptions.length > 0 && (
              <select
                aria-label="Filter by room number"
                value={roomNoFilter}
                onChange={(e) => setRoomNoFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">Any Room No</option>
                {assignedRoomOptions.map((rm) => (
                  <option key={rm} value={rm}>
                    Room {rm}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Filter by attendance status"
              value={attendanceFilter}
              onChange={(e) => setAttendanceFilter(e.target.value as AttendanceFilter)}
              className={selectClass}
            >
              <option value="ALL">All Attendance</option>
              <option value="PRESENT">All Present</option>
              <option value="PARTIAL">Partial</option>
              <option value="ABSENT">None Present</option>
            </select>
            <select
              aria-label="Filter by evaluation status"
              value={evalFilter}
              onChange={(e) => setEvalFilter(e.target.value as EvalFilter)}
              className={selectClass}
            >
              <option value="ALL">All Evaluations</option>
              <option value="COMPLETED">Fully Evaluated (2/2)</option>
              <option value="PARTIAL">Partially Evaluated (1/2)</option>
              <option value="PENDING">Pending (0/2)</option>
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
              aria-label="Group teams"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
              className={selectClass}
            >
              <option value="none">Group: None</option>
              <option value="department">Group: Department</option>
              <option value="semester">Group: Semester</option>
              <option value="subject">Group: Subject</option>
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
            <table className="w-full text-base text-left min-w-[920px]">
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
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="text-sm text-[var(--text-muted)] truncate">
                          {t.subjectCode ? `${t.subjectCode} — ${t.subject}` : t.subject}
                        </span>
                        {t.academicConfigRequired && (
                          <Badge variant="warning">Academic configuration required</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <p className="text-[var(--text-primary)]">
                        {t.department}{t.semester ? ` · Sem ${t.semester}` : ''} · Sec {t.section}
                      </p>
                      <p className="text-sm text-[var(--text-muted)]">
                        {t.className} · {t.evalCount}/2 eval
                      </p>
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
                className="rounded-[var(--radius-card)] navy-card p-4 sm:p-5 space-y-3"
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
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 py-1 rounded-[var(--radius-xs)] border border-[var(--border-subtle)] cursor-pointer"
                  >
                    {t.certificateApproved ? (
                      <CheckSquare className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-[var(--text-subtle)]" aria-hidden="true" />
                    )}
                    <span>{t.certificateApproved ? 'Cert Released' : 'Cert Pending'}</span>
                  </button>
                </div>

                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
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
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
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
        academicConfig={academicConfig}
        busy={busy}
        onCreate={handleCreate}
      />

      {/* Excel Pre-Import Preview & Upload Modal */}
      <ExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        existingTeams={teams}
        rooms={rooms}
        academicConfig={academicConfig}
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
        onToggleLeaderAccess={handleToggleLeaderAccess}
        onAddMember={handleAddMember}
        onUpdateMember={handleUpdateMember}
        onRemoveMember={handleRemoveMember}
        togglingCert={Boolean(detailsTeam && togglingCertId === detailsTeam.id)}
      />

      {/* Edit Team Modal */}
      <Modal
        open={Boolean(editTeam)}
        onClose={requestCloseEdit}
        title={editTeam ? `Edit Team — ${editTeam.teamCode}` : 'Edit Team'}
        subtitle="Update team details, academic configuration, room placement, or project summary. Attendance, evaluations, and QR IDs are preserved."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          {editTeam?.academicConfigRequired && (
            <Alert variant="warning">
              Legacy academic configuration detected ({editTeam.department || 'Unset'}
              {editTeam.semester ? ` · Sem ${editTeam.semester}` : ''}
              {editTeam.subject ? ` · ${editTeam.subject}` : ''}). Select an active Department, Academic Year, Semester, and Subject to enable automatic room &amp; judge allocation.
            </Alert>
          )}

          {editError && <Alert variant="error">{editError}</Alert>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Team Name" required>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={editForm.teamName}
                onChange={(e) => setEditForm((prev) => ({ ...prev, teamName: e.target.value }))}
                className={inputClass}
              />
            </Field>
            <Field label="Project Title" required>
              <input
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={editForm.projectTitle}
                onChange={(e) => setEditForm((prev) => ({ ...prev, projectTitle: e.target.value }))}
                className={inputClass}
              />
            </Field>

            <AcademicSelectorFields
              config={academicConfig}
              value={editForm}
              clearRoomOnCohortChange={false}
              onChange={(nextAcademic) =>
                setEditForm((prev) => ({
                  ...prev,
                  ...nextAcademic,
                }))
              }
            />

            <div className="sm:col-span-2">
              <Field
                label="Assigned Room"
                hint="Only compatible rooms with available capacity can be selected."
              >
                <SearchableRoomSelect
                  value={editForm.roomNo}
                  onChange={(nextRoomNo) =>
                    setEditForm((prev) => ({ ...prev, roomNo: nextRoomNo }))
                  }
                  rooms={rooms}
                  excludeTeamId={editTeam?.id}
                  cohort={{
                    department: editForm.department,
                    semester: editForm.semester,
                    subjectCode: editForm.subjectCode,
                    subject: editForm.subject,
                  }}
                />
              </Field>
            </div>

            {editRoomConflict && (
              <div className="sm:col-span-2">
                <Alert variant="warning">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Room conflict: <strong>{editRoomConflict}</strong>. Choose a compatible room or clear room placement.
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setEditForm((prev) => ({ ...prev, roomNo: '' }))}
                    >
                      Clear Room to Unassigned
                    </Button>
                  </div>
                </Alert>
              </div>
            )}

            {editCohortChanged && (editTeam?.evalCount ?? 0) > 0 && (
              <div className="sm:col-span-2 space-y-2">
                <Alert variant="warning">
                  {editTeam?.evalCount} evaluation submission(s) exist for this team. Changing its academic cohort keeps submitted marks, attendance, and QR codes intact, but updates its ranking cohort.
                </Alert>
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={confirmEvalRevalidation}
                    onChange={(e) => setConfirmEvalRevalidation(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>I confirm this academic change (preserve submitted evaluations &amp; QR records).</span>
                </label>
              </div>
            )}

            <div className="sm:col-span-2">
              <Field label="Project Summary" hint="Optional · max 1,200 chars">
                <textarea
                  rows={3}
                  maxLength={1200}
                  value={editForm.projectDescription}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, projectDescription: e.target.value }))
                  }
                  className={`${inputClass} min-h-[88px] resize-y`}
                />
              </Field>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={requestCloseEdit} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              disabled={!isEditDirty || Boolean(editRoomConflict)}
            >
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
