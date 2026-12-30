import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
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
  Shuffle,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import {
  downloadJudgeImportTemplate,
  exportEvaluationResultsExcel,
  exportToExcel,
} from '../../../lib/excelUtils.ts';
import { downloadEvaluationResultsPdf } from '../../../lib/pdfUtils.ts';
import { broadcastPortalSync, subscribePortalSync } from '../../../lib/portalSync.ts';
import {
  createDefaultAcademicConfig,
  type AcademicConfigState,
} from '../../../shared/academicConfig.ts';
import type { JudgeImportHeader, RawGenericSheetRow } from '../../../shared/excelSchemas.ts';
import type { EvaluationConfig, EvaluationCriterion } from '../../../shared/types.ts';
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
  DocumentLoader,
  FileSpreadsheetLoader,
  SkeletonStatGrid,
  SkeletonTable,
} from '../../ui/loaders/index.ts';
import { AdminCriteriaPanel } from './AdminCriteriaPanel.tsx';
import { AdminEvaluationDetailModal } from './AdminEvaluationDetailModal.tsx';
import { AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCard } from './AdminShared.tsx';
import {
  AutoAssignJudgesModal,
  normalizeJudgeAutoPreview,
  type JudgeAutoPreviewData,
} from './AutoAssignJudgesModal.tsx';
import { DirectoryImportModal } from './DirectoryImportModal.tsx';
import {
  attachOfficialRanks,
  formatCriteriaSummary,
  getAccountStatusDisplay,
  type AdminEvaluationSubmission,
  type AdminEvaluationsSummary,
  type AdminJudge,
  type AdminJudgeProgressItem,
  type AdminNavigationHint,
  type AdminRoom,
  type AdminRoomCoverageItem,
  type AdminTeam,
  type EvalRow,
  type RankedEvalRow,
} from './adminUtils.ts';

type JudgesSubTab = 'judges' | 'coverage' | 'criteria' | 'progress' | 'marks';
type EvalStatusFilter =
  | 'ALL'
  | 'COMPLETED'
  | 'PARTIALLY_EVALUATED'
  | 'NOT_STARTED'
  | 'UNASSIGNED';
type JudgeAccountFilter = 'ALL' | 'activated' | 'not_activated' | 'disabled';

function renderTeamEvalBadge(status?: string) {
  if (status === 'COMPLETED') return <Badge variant="success">Fully Evaluated</Badge>;
  if (status === 'PARTIALLY_EVALUATED') return <Badge variant="accent">Partially Evaluated</Badge>;
  if (status === 'UNASSIGNED') return <Badge variant="warning">Unassigned</Badge>;
  return <Badge variant="neutral">Pending</Badge>;
}

function renderCoverageStatusBadge(
  status?: AdminRoomCoverageItem['coverageStatus'],
  judgesCount = 0,
  teamsCount = 0,
) {
  if (status === 'EMPTY_ROOM' || teamsCount === 0) {
    return <Badge variant="neutral">Empty Room: Not Required</Badge>;
  }
  if (status === 'CONFLICT' || judgesCount > 2) {
    return <Badge variant="danger">Assignment Conflict: Review Required</Badge>;
  }
  if (status === 'FULLY_COVERED' || judgesCount === 2) {
    return <Badge variant="success">Fully Covered: 2/2</Badge>;
  }
  if (status === 'PARTIAL_COVERAGE' || judgesCount === 1) {
    return <Badge variant="warning">Partially Covered: 1/2</Badge>;
  }
  return <Badge variant="danger">Unassigned: 0/2</Badge>;
}

export const AdminJudges: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [judges, setJudges] = useState<AdminJudge[]>([]);
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>([]);
  const [evaluationConfig, setEvaluationConfig] = useState<EvaluationConfig>({
    version: 1,
    published: true,
    allowDecimals: true,
    roundName: 'Main Project Evaluation',
  });
  const [evalRows, setEvalRows] = useState<EvalRow[]>([]);
  const [submissions, setSubmissions] = useState<AdminEvaluationSubmission[]>([]);
  const [evalSummary, setEvalSummary] = useState<AdminEvaluationsSummary | null>(null);
  const [backendRoomCoverage, setBackendRoomCoverage] = useState<AdminRoomCoverageItem[]>([]);
  const [judgeProgress, setJudgeProgress] = useState<AdminJudgeProgressItem[]>([]);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [academicConfig, setAcademicConfig] = useState<AcademicConfigState>(() =>
    createDefaultAcademicConfig(),
  );
  const [subjectCriteriaMap, setSubjectCriteriaMap] = useState<Record<string, EvaluationCriterion[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<JudgesSubTab>('judges');
  const [judgeQuery, setJudgeQuery] = useState('');
  const [judgeStatusFilter, setJudgeStatusFilter] = useState<JudgeAccountFilter>('ALL');

  // Marks & Rankings filters + pagination
  const [marksQuery, setMarksQuery] = useState('');
  const [marksDept, setMarksDept] = useState('ALL');
  const [marksSem, setMarksSem] = useState('ALL');
  const [marksSubject, setMarksSubject] = useState('ALL');
  const [marksSection, setMarksSection] = useState('ALL');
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
  const [exportingMarks, setExportingMarks] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [accessBusyId, setAccessBusyId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [busyAdd, setBusyAdd] = useState(false);

  // Auto Assign Judges modal states (strictly independent)
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const [autoPreview, setAutoPreview] = useState<JudgeAutoPreviewData | null>(null);
  const [autoPreviewLoading, setAutoPreviewLoading] = useState(false);
  const [autoCommitting, setAutoCommitting] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(null);
  const [allowCrossDept, setAllowCrossDept] = useState(false);
  const [autoOverrides, setAutoOverrides] = useState<Record<string, string[]>>({});

  const [assignJudge, setAssignJudge] = useState<AdminJudge | null>(null);
  const [selectedRooms, setSelectedRooms] = useState<string[]>([]);
  const [selectedTeams, setSelectedTeams] = useState<string[]>([]);
  const [teamAssignQuery, setTeamAssignQuery] = useState('');
  const [busyAssign, setBusyAssign] = useState(false);
  const [confirmRemovalWarning, setConfirmRemovalWarning] = useState(false);

  // Room Coverage modals
  const [coverageRoomTeamsModal, setCoverageRoomTeamsModal] =
    useState<AdminRoomCoverageItem | null>(null);
  const [coverageAssignRoom, setCoverageAssignRoom] =
    useState<AdminRoomCoverageItem | null>(null);
  const [roomAssignSelectedJudgeId, setRoomAssignSelectedJudgeId] = useState('');
  const [busyRoomAssign, setBusyRoomAssign] = useState(false);
  const [removeRoomJudgeTarget, setRemoveRoomJudgeTarget] = useState<{
    roomNo: string;
    judge: AdminJudge;
  } | null>(null);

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
    subjectExpertise: [] as string[],
    eligibleSemesters: [] as number[],
    assignedRooms: '',
  });
  const [subjectSearchQuery, setSubjectSearchQuery] = useState('');

  const controllerRef = useRef<AbortController | null>(null);
  const autoPreviewControllerRef = useRef<AbortController | null>(null);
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
      const jRes = await apiFetch<{
        judges: AdminJudge[];
        criteria: EvaluationCriterion[];
        evaluationConfig?: EvaluationConfig;
      }>('/api/admin/judges', { signal: controller.signal });
      if (controller.signal.aborted) return;
      setJudges(jRes.judges);
      setCriteria(jRes.criteria);
      if (jRes.evaluationConfig) setEvaluationConfig(jRes.evaluationConfig);

      const [eSettled, rSettled, tSettled, aSettled] = await Promise.allSettled([
        apiFetch<{
          rows: EvalRow[];
          criteria: EvaluationCriterion[];
          subjectCriteria?: Record<string, EvaluationCriterion[]>;
          evaluationConfig?: EvaluationConfig;
          summary?: AdminEvaluationsSummary;
          submissions?: AdminEvaluationSubmission[];
          roomCoverage?: AdminRoomCoverageItem[];
          judgeProgress?: AdminJudgeProgressItem[];
        }>('/api/admin/evaluations', { signal: controller.signal }),
        apiFetch<{ rooms: AdminRoom[] }>('/api/admin/rooms', { signal: controller.signal }),
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams', { signal: controller.signal }),
        apiFetch<AcademicConfigState>('/api/academic-config', { signal: controller.signal }),
      ]);
      if (!controller.signal.aborted) {
        if (eSettled.status === 'fulfilled') {
          setEvalRows(eSettled.value.rows);
          if (eSettled.value.criteria) setCriteria(eSettled.value.criteria);
          if (eSettled.value.subjectCriteria) setSubjectCriteriaMap(eSettled.value.subjectCriteria);
          if (eSettled.value.evaluationConfig) setEvaluationConfig(eSettled.value.evaluationConfig);
          if (eSettled.value.summary) setEvalSummary(eSettled.value.summary);
          setSubmissions(eSettled.value.submissions ?? []);
          setBackendRoomCoverage(eSettled.value.roomCoverage ?? []);
          setJudgeProgress(eSettled.value.judgeProgress ?? []);
        }
        if (rSettled.status === 'fulfilled') setRooms(rSettled.value.rooms);
        if (tSettled.status === 'fulfilled') setTeams(tSettled.value.teams);
        if (aSettled.status === 'fulfilled' && aSettled.value?.departments) {
          setAcademicConfig(aSettled.value);
        }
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
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      autoPreviewControllerRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    return subscribePortalSync((ev) => {
      if (
        (ev.type === 'rooms_updated' || ev.type === 'evaluations_updated') &&
        mountedRef.current
      ) {
        void load();
      }
    });
  }, [load]);

  useEffect(() => {
    if (!navigationHint || navigationHint.tab !== 'judges') return;
    if (
      navigationHint.subTab === 'judges' ||
      navigationHint.subTab === 'coverage' ||
      navigationHint.subTab === 'criteria' ||
      navigationHint.subTab === 'progress' ||
      navigationHint.subTab === 'marks'
    ) {
      setSubTab(navigationHint.subTab);
    }
    if (navigationHint.filter === 'pending') setMarksStatus('NOT_STARTED');
    if (navigationHint.openModal === 'add-judge') setAddOpen(true);
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const rankedRows = useMemo(() => attachOfficialRanks(evalRows), [evalRows]);
  const evaluatedTeamsCount = useMemo(
    () => rankedRows.filter((r) => r.evalCount > 0).length,
    [rankedRows],
  );
  const totalSubmissions = evalSummary?.submittedEvaluations ?? submissions.length;
  const accountsCreatedCount = useMemo(
    () =>
      judges.filter(
        (j) =>
          j.isActive !== false &&
          (j.accountStatus === 'activated' || j.accountStatus === 'active'),
      ).length,
    [judges],
  );
  const disabledJudgesCount = useMemo(
    () => judges.filter((j) => j.isActive === false || j.accountStatus === 'disabled').length,
    [judges],
  );
  const evaluationPct = evalSummary?.overallProgressPct ?? 0;

  const uncoveredRoomsCount = useMemo(
    () =>
      backendRoomCoverage.filter((c) => c.teamsCount > 0 && c.assignedJudges.length === 0).length,
    [backendRoomCoverage],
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
  const marksSemesters = useMemo(
    () =>
      Array.from(
        new Set(rankedRows.map((r) => r.semester).filter((s): s is number => typeof s === 'number')),
      ).sort((a, b) => a - b),
    [rankedRows],
  );
  const marksSubjects = useMemo(
    () =>
      Array.from(
        new Set(rankedRows.map((r) => (r.subjectCode || r.subject || '').trim()).filter(Boolean)),
      ).sort(),
    [rankedRows],
  );
  const marksSections = useMemo(
    () => Array.from(new Set(rankedRows.map((r) => r.section).filter(Boolean))).sort(),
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
      if (marksSem !== 'ALL' && String(r.semester ?? '') !== marksSem) return false;
      if (
        marksSubject !== 'ALL' &&
        (r.subjectCode || '').toUpperCase() !== marksSubject.toUpperCase() &&
        r.subject !== marksSubject
      ) {
        return false;
      }
      if (marksSection !== 'ALL' && r.section.toUpperCase() !== marksSection.toUpperCase()) {
        return false;
      }
      if (marksRoom !== 'ALL' && r.roomNo !== marksRoom) return false;
      if (marksStatus !== 'ALL' && r.status !== marksStatus) return false;
      if (!q) return true;
      return (
        r.teamName.toLowerCase().includes(q) ||
        r.teamCode.toLowerCase().includes(q) ||
        r.projectTitle.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        (r.subjectCode ?? '').toLowerCase().includes(q) ||
        (r.subject ?? '').toLowerCase().includes(q) ||
        r.roomNo.toLowerCase().includes(q)
      );
    });
  }, [
    rankedRows,
    marksQuery,
    marksDept,
    marksSem,
    marksSubject,
    marksSection,
    marksRoom,
    marksStatus,
  ]);

  useEffect(() => {
    setMarksPage(1);
  }, [marksQuery, marksDept, marksSem, marksSubject, marksSection, marksRoom, marksStatus, marksPageSize]);

  const pagedMarks = useMemo(() => {
    const start = (marksPage - 1) * marksPageSize;
    return filteredMarks.slice(start, start + marksPageSize);
  }, [filteredMarks, marksPage, marksPageSize]);

  const hasMarksFilters =
    marksQuery.trim() !== '' ||
    marksDept !== 'ALL' ||
    marksSem !== 'ALL' ||
    marksSubject !== 'ALL' ||
    marksSection !== 'ALL' ||
    marksRoom !== 'ALL' ||
    marksStatus !== 'ALL';

  const openAddJudge = () => {
    setEditJudgeTarget(null);
    setAddError(null);
    setSubjectSearchQuery('');
    setJForm({
      fullName: '',
      email: '',
      phone: '',
      designation: '',
      organization: '',
      department: '',
      expertise: 'Project Evaluation',
      subjectExpertise: [],
      eligibleSemesters: [],
      assignedRooms: '',
    });
    setAddOpen(true);
  };

  const openEditJudge = (j: AdminJudge) => {
    setEditJudgeTarget(j);
    setAddError(null);
    setSubjectSearchQuery('');
    setJForm({
      fullName: j.fullName,
      email: j.email,
      phone: j.phone ?? '',
      designation: j.designation ?? '',
      organization: j.organization,
      department: j.department ?? '',
      expertise: j.expertise ?? j.specialization,
      subjectExpertise: Array.isArray(j.subjectExpertise) ? j.subjectExpertise : [],
      eligibleSemesters: Array.isArray(j.eligibleSemesters) ? j.eligibleSemesters : [],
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
    if (judges.some((j) => j.id !== editJudgeTarget?.id && j.email.toLowerCase() === email)) {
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
        subjectExpertise: jForm.subjectExpertise,
        eligibleSemesters: jForm.eligibleSemesters,
        assignedRooms: roomList,
      };
      if (editJudgeTarget) {
        const res = await apiFetch<{ judge: AdminJudge }>(`/api/admin/judges/${editJudgeTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        if (res?.judge) {
          setJudges((prev) => prev.map((x) => (x.id === res.judge.id ? { ...x, ...res.judge } : x)));
        }
        onToastRef.current('success', `Updated judge ${jForm.fullName.trim()}.`);
      } else {
        const res = await apiFetch<{ judge: AdminJudge }>('/api/admin/judges', {
          method: 'POST',
          body: JSON.stringify({ ...payload, assignedTeamIds: [] }),
        });
        setJudgeQuery('');
        setJudgeStatusFilter('ALL');
        setSubTab('judges');
        if (res?.judge) {
          setJudges((prev) => [...prev.filter((x) => x.id !== res.judge.id), res.judge]);
        }
        onToastRef.current('success', 'Judge registered successfully.');
      }
      setAddOpen(false);
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save judge';
      setAddError(msg);
      onToastRef.current('error', msg);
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
      onToastRef.current(
        'success',
        enabled
          ? `Enabled Judge Portal access for ${j.fullName}.`
          : `Disabled Judge Portal access for ${j.fullName}.`,
      );
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Could not update judge access');
    } finally {
      setAccessBusyId(null);
    }
  };

  const handleCommitBulkJudges = async (rows: RawGenericSheetRow<JudgeImportHeader>[]) => {
    try {
      const res = await apiFetch<{ importedJudges: number; judges?: AdminJudge[] }>(
        '/api/admin/judges/bulk-import',
        {
          method: 'POST',
          body: JSON.stringify({ rows }),
        },
      );
      setJudgeQuery('');
      setJudgeStatusFilter('ALL');
      setSubTab('judges');
      if (Array.isArray(res.judges) && res.judges.length > 0) {
        const addedIds = new Set(res.judges.map((j) => j.id));
        setJudges((prev) => [...prev.filter((x) => !addedIds.has(x.id)), ...res.judges!]);
      }
      onToastRef.current(
        'success',
        `Successfully registered ${res.importedJudges} ${res.importedJudges === 1 ? 'judge' : 'judges'}.`,
      );
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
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
          SubjectExpertise: (j.subjectExpertise ?? []).join(', '),
          EligibleSemesters: (j.eligibleSemesters ?? []).join(', '),
          AssignedRooms: j.assignedRooms.join(', '),
          Evaluations: j.evalCount,
          AccountStatus: getAccountStatusDisplay(j.accountStatus, j.isActive === false).label,
        })),
        'Judges',
        'Project_Expo_2027_Judges_Registered.xlsx',
      );
      onToastRef.current('success', `Exported ${filteredJudges.length} judge record(s).`);
    } catch {
      onToastRef.current('error', 'Failed to export judges workbook.');
    } finally {
      setExportJudgesBusy(false);
    }
  };

  const openAssign = (j: AdminJudge) => {
    setAssignJudge(j);
    setSelectedRooms(j.assignedRooms);
    setSelectedTeams(j.assignedTeamIds);
    setTeamAssignQuery('');
    setConfirmRemovalWarning(false);
  };

  const commitJudgeAssignments = async () => {
    if (!assignJudge || busyAssign) return;
    setBusyAssign(true);
    try {
      await apiFetch(`/api/admin/judges/${assignJudge.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedRooms: selectedRooms, assignedTeamIds: selectedTeams }),
      });
      onToastRef.current('success', `Updated assignments for ${assignJudge.fullName}.`);
      setAssignJudge(null);
      setConfirmRemovalWarning(false);
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Assignment failed');
    } finally {
      setBusyAssign(false);
    }
  };

  const handleSaveAssign = () => {
    if (!assignJudge) return;
    const removedRooms = assignJudge.assignedRooms.filter((r) => !selectedRooms.includes(r));
    if (removedRooms.length > 0 && assignJudge.evalCount > 0 && !confirmRemovalWarning) {
      setConfirmRemovalWarning(true);
      return;
    }
    void commitJudgeAssignments();
  };

  const handleAssignJudgeToRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coverageAssignRoom || !roomAssignSelectedJudgeId || busyRoomAssign) return;
    const judge = judges.find((j) => j.id === roomAssignSelectedJudgeId);
    if (!judge) return;
    setBusyRoomAssign(true);
    try {
      const nextRooms = Array.from(
        new Set([...judge.assignedRooms, coverageAssignRoom.roomNo]),
      );
      await apiFetch(`/api/admin/judges/${judge.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedRooms: nextRooms, enforceTwoJudgeLimit: true }),
      });
      onToastRef.current(
        'success',
        `Assigned ${judge.fullName} to Room ${coverageAssignRoom.roomNo}.`,
      );
      setCoverageAssignRoom(null);
      setRoomAssignSelectedJudgeId('');
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Failed to assign judge.');
    } finally {
      setBusyRoomAssign(false);
    }
  };

  const handleRemoveJudgeFromRoom = async () => {
    if (!removeRoomJudgeTarget || busyRoomAssign) return;
    setBusyRoomAssign(true);
    try {
      const { judge, roomNo } = removeRoomJudgeTarget;
      const nextRooms = judge.assignedRooms.filter(
        (r) => r.trim().toUpperCase() !== roomNo.trim().toUpperCase(),
      );
      await apiFetch(`/api/admin/judges/${judge.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assignedRooms: nextRooms }),
      });
      onToastRef.current('success', `Removed ${judge.fullName} from Room ${roomNo}.`);
      setRemoveRoomJudgeTarget(null);
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Failed to remove judge.');
    } finally {
      setBusyRoomAssign(false);
    }
  };

  const handleDeleteJudge = async () => {
    if (!confirmJudge || busyDelete) return;
    setBusyDelete(true);
    try {
      await apiFetch(`/api/admin/judges/${confirmJudge.id}`, { method: 'DELETE' });
      onToastRef.current('success', `Removed judge ${confirmJudge.fullName}.`);
      setConfirmJudge(null);
      broadcastPortalSync({ type: 'judges_updated', at: Date.now() });
      await load();
    } catch (err) {
      onToastRef.current('error', err instanceof Error ? err.message : 'Could not remove judge');
    } finally {
      setBusyDelete(false);
    }
  };

  const fetchAutoAssignPreview = useCallback(
    async (nextCrossDept: boolean, nextOverrides: Record<string, string[]>) => {
      autoPreviewControllerRef.current?.abort();
      const controller = new AbortController();
      autoPreviewControllerRef.current = controller;
      setAutoPreviewLoading(true);
      setAutoError(null);
      try {
        const overrideList = Object.entries(nextOverrides).map(([roomNo, judgeIds]) => ({
          roomNo,
          judgeIds,
        }));
        const raw = await apiFetch<unknown>('/api/admin/judges/auto-assign/preview', {
          method: 'POST',
          timeoutMs: 30_000,
          signal: controller.signal,
          body: JSON.stringify({
            allowCrossDepartment: nextCrossDept,
            ...(overrideList.length > 0 ? { overrides: overrideList } : {}),
          }),
        });
        if (!mountedRef.current || controller.signal.aborted) return;
        const normalized = normalizeJudgeAutoPreview(raw);
        setAutoPreview(normalized);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Failed to generate judge assignment preview.';
        setAutoError(msg);
        onToastRef.current('error', msg);
      } finally {
        if (autoPreviewControllerRef.current === controller) {
          autoPreviewControllerRef.current = null;
        }
        if (mountedRef.current) {
          setAutoPreviewLoading(false);
        }
      }
    },
    [],
  );

  const handleOpenAutoAssign = () => {
    if (autoPreviewLoading || autoCommitting) return;
    setAllowCrossDept(false);
    setAutoOverrides({});
    setAutoError(null);
    setAutoModalOpen(true);
    void fetchAutoAssignPreview(false, {});
  };

  const handleCloseAutoAssign = () => {
    if (autoCommitting) return;
    autoPreviewControllerRef.current?.abort();
    setAutoModalOpen(false);
    setAutoPreviewLoading(false);
    setAutoError(null);
    setAutoOverrides({});
  };

  const handleConfirmAutoAssign = async () => {
    if (!autoPreview || autoCommitting) return;
    setAutoCommitting(true);
    setAutoError(null);
    try {
      const overrideList = Object.entries(autoOverrides).map(([roomNo, judgeIds]) => ({
        roomNo,
        judgeIds,
      }));
      const res = await apiFetch<{
        addedAssignments: number;
        affectedRooms: number;
        affectedJudges: number;
      }>('/api/admin/judges/auto-assign/commit', {
        method: 'POST',
        timeoutMs: 30_000,
        body: JSON.stringify({
          allowCrossDepartment: allowCrossDept,
          ...(overrideList.length > 0 ? { overrides: overrideList } : {}),
        }),
      });
      if (!mountedRef.current) return;
      setAutoModalOpen(false);
      setAutoPreview(null);
      setAutoOverrides({});
      setAutoCommitting(false);
      onToastRef.current(
        'success',
        `Assigned ${res.addedAssignments} judge slot(s) across ${res.affectedRooms} room(s) (${res.affectedJudges} judge(s)).`,
      );
      broadcastPortalSync({
        type: 'judges_updated',
        assignedRooms: res.affectedRooms,
        at: Date.now(),
      });
      await load();
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to commit automatic judge assignments.';
      setAutoError(msg);
      onToastRef.current('error', msg);
      void load();
    } finally {
      if (mountedRef.current) {
        setAutoCommitting(false);
      }
    }
  };

  const exportMarks = async () => {
    if (exportingMarks) return;
    setExportingMarks(true);
    try {
      await exportEvaluationResultsExcel(
        {
          rows: hasMarksFilters ? filteredMarks : rankedRows,
          submissions,
          judgeProgress,
          criteria,
          subjectCriteria: subjectCriteriaMap,
          roundName: evaluationConfig.roundName,
        },
        hasMarksFilters
          ? 'Project_Expo_2027_Evaluation_Results_Filtered.xlsx'
          : 'Project_Expo_2027_Evaluation_Results.xlsx',
      );
      onToastRef.current('success', 'Exported 4-sheet Project Expo 2027 evaluation workbook.');
    } catch {
      onToastRef.current('error', 'Failed to export evaluation results Excel file.');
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
        description="Manage judges, room coverage, evaluation criteria, progress monitoring, and official rankings."
        stackedActions
        badge={<Badge variant="accent" className="font-mono">{evaluationPct}% Progress</Badge>}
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
                  .catch(() => onToastRef.current('error', 'Failed to download judge template.'))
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
              {exportingMarks ? 'Preparing Excel...' : 'Export Results'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={autoPreviewLoading}
              disabled={autoPreviewLoading || autoCommitting}
              onClick={handleOpenAutoAssign}
            >
              {!autoPreviewLoading && <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />}
              Auto Assign Judges
            </Button>
            <Button size="sm" variant="primary" onClick={openAddJudge}>
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Judge
            </Button>
          </>
        }
      />

      {/* Overview Stats */}
      <div className="metrics-grid">
        <AdminStatCard
          label="Registered Judges"
          value={judges.length}
          sub={`${accountsCreatedCount} active accounts · ${disabledJudgesCount} disabled`}
          icon={ClipboardCheck}
          onClick={() => setSubTab('judges')}
        />
        <AdminStatCard
          label="Submitted Evaluations"
          value={totalSubmissions}
          sub={`of ${evalSummary?.expectedEvaluations ?? totalSubmissions} expected (${evaluationPct}%)`}
          icon={CheckCircle2}
          onClick={() => setSubTab('progress')}
        />
        <AdminStatCard
          label="Teams Evaluated"
          value={evaluatedTeamsCount}
          sub={`${evalSummary?.teamsAwaitingEvaluation ?? 0} awaiting · ${evalSummary?.savedDrafts ?? 0} drafts`}
          icon={ClipboardList}
          onClick={() => setSubTab('marks')}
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
      <TabGroup
        ariaLabel="Judges and evaluation modules"
        activeId={subTab}
        onChange={(id) => setSubTab(id as JudgesSubTab)}
        tabs={[
          { id: 'judges', label: `Judges (${judges.length})` },
          { id: 'coverage', label: `Room Coverage (${rooms.length})` },
          { id: 'criteria', label: `Evaluation Criteria (${criteria.filter((c) => c.isActive !== false).length})` },
          { id: 'progress', label: 'Evaluation Progress' },
          { id: 'marks', label: `Marks & Rankings (${rankedRows.length})` },
        ]}
      />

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
                <option value="activated">Account Created</option>
                <option value="not_activated">Awaiting Sign Up</option>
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
                        {(!j.subjectExpertise || j.subjectExpertise.length === 0) ? (
                          <Badge variant="warning">Missing Subject Expertise</Badge>
                        ) : (
                          j.subjectExpertise.map((sc) => (
                            <Badge key={sc} variant="info" className="font-mono">
                              {sc}
                            </Badge>
                          ))
                        )}
                        {j.eligibleSemesters && j.eligibleSemesters.length > 0 && (
                          <Badge variant="neutral" className="font-mono">
                            Sems: {j.eligibleSemesters.join(', ')}
                          </Badge>
                        )}
                        {j.assignedRooms.length === 0 ? (
                          <Badge variant="warning">No rooms assigned</Badge>
                        ) : (
                          j.assignedRooms.map((rm) => (
                            <Badge key={rm} variant="accent" className="font-mono">
                              Room {rm}
                            </Badge>
                          ))
                        )}
                      </div>

                      <p className="text-xs text-[var(--text-muted)] tabular-nums">
                        Assigned teams: {j.assignedTeamCount ?? j.assignedTeamIds.length} · Submitted: {j.evalCount}
                        {j.draftCount ? ` · Drafts: ${j.draftCount}` : ''}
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
            {backendRoomCoverage.map((cov) => {
              const roomFullOnJudges = cov.assignedJudges.length >= 2;
              return (
                <Card key={cov.roomId} padding="md" className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-base text-[var(--text-primary)]">
                          {cov.roomNo}
                        </span>
                        <Badge variant="neutral" className="font-mono">
                          {cov.teamsCount}/{cov.capacity} teams
                        </Badge>
                        {cov.department && cov.department !== '—' && (
                          <Badge variant="info">{cov.department}</Badge>
                        )}
                        {renderCoverageStatusBadge(
                          cov.coverageStatus,
                          cov.assignedJudges.length,
                          cov.teamsCount,
                        )}
                      </div>
                      <p className="type-caption mt-0.5">
                        {cov.building} · {cov.floor}
                      </p>
                    </div>
                    <div className="text-right text-xs font-mono text-[var(--text-muted)] tabular-nums">
                      <p>
                        {cov.submittedEvaluations}/{cov.expectedEvaluations} evals
                      </p>
                      <p>{cov.progressPct}%</p>
                    </div>
                  </div>

                  <ProgressBar
                    value={cov.submittedEvaluations}
                    max={Math.max(1, cov.expectedEvaluations)}
                    label={`${cov.roomNo} evaluation completion`}
                  />

                  <div className="space-y-1.5">
                    <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                      Assigned Judges ({cov.assignedJudges.length}/2)
                    </p>
                    {cov.assignedJudges.length === 0 ? (
                      <p className="text-xs text-[var(--text-subtle)]">
                        {cov.teamsCount === 0
                          ? 'Empty classroom — judge assignment not required.'
                          : 'No judges assigned to this room yet.'}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {cov.assignedJudges.map((j) => {
                          const fullJudge = judges.find((x) => x.id === j.id);
                          return (
                            <span
                              key={j.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] text-xs bg-[var(--bg-canvas-subtle)] border border-[var(--border-default)]"
                            >
                              <span>
                                {j.fullName}
                                {fullJudge ? ` (${fullJudge.evalCount} evals)` : ''}
                              </span>
                              {fullJudge && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${j.fullName} from ${cov.roomNo}`}
                                  onClick={() =>
                                    setRemoveRoomJudgeTarget({ roomNo: cov.roomNo, judge: fullJudge })
                                  }
                                  className="text-[var(--text-muted)] hover:text-[var(--status-danger-text)] cursor-pointer ml-0.5"
                                >
                                  ×
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cov.teamsCount === 0}
                      onClick={() => setCoverageRoomTeamsModal(cov)}
                    >
                      <Users className="w-3.5 h-3.5" aria-hidden="true" />
                      View Allocated Teams ({cov.teamsCount})
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={roomFullOnJudges || cov.teamsCount === 0}
                      title={
                        cov.teamsCount === 0
                          ? 'Empty room does not require judges'
                          : roomFullOnJudges
                            ? 'Room already has 2 active judges assigned'
                            : `Assign judge to ${cov.roomNo}`
                      }
                      onClick={() => {
                        setCoverageAssignRoom(cov);
                        const firstCandidate = judges.find(
                          (j) =>
                            j.isActive !== false &&
                            !cov.assignedJudges.some((aj) => aj.id === j.id),
                        );
                        setRoomAssignSelectedJudgeId(firstCandidate?.id ?? '');
                      }}
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      {roomFullOnJudges ? '2/2 Covered' : 'Assign Judge'}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBTAB 3: EVALUATION CRITERIA */}
      {subTab === 'criteria' && (
        <AdminCriteriaPanel
          criteria={criteria}
          subjectCriteria={subjectCriteriaMap}
          academicConfig={academicConfig}
          evaluationConfig={evaluationConfig}
          submittedCount={totalSubmissions}
          onUpdated={(nextCriteria, nextConfig, nextSubjectCriteria) => {
            setCriteria(nextCriteria);
            if (nextConfig) setEvaluationConfig(nextConfig);
            if (nextSubjectCriteria) setSubjectCriteriaMap(nextSubjectCriteria);
            void load();
          }}
          onToast={onToastRef.current}
        />
      )}

      {/* SUBTAB 4: EVALUATION PROGRESS DASHBOARD */}
      {subTab === 'progress' && (
        <div className="space-y-5">
          {evalSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <AdminStatCard
                label="Assigned / Active Judges"
                value={evalSummary.assignedJudges}
                sub={`of ${evalSummary.activeJudges} active judges`}
                icon={Users}
              />
              <AdminStatCard
                label="Teams Fully Evaluated"
                value={evalSummary.fullyEvaluatedTeams}
                sub={`of ${evalSummary.teamsRequiringEvaluation} needing eval (${evalSummary.partiallyEvaluatedTeams} partial)`}
                icon={CheckCircle2}
              />
              <AdminStatCard
                label="Submitted vs Expected"
                value={evalSummary.submittedEvaluations}
                sub={`Expected: ${evalSummary.expectedEvaluations} · Awaiting: ${evalSummary.teamsAwaitingEvaluation}`}
                icon={BarChart3}
              />
              <AdminStatCard
                label="Saved Drafts"
                value={evalSummary.savedDrafts}
                sub={`${evalSummary.overallProgressPct}% overall completion`}
                icon={ClipboardList}
              />
            </div>
          )}

          <Card padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="type-heading-sm">Per-Judge Completion Tracking</h3>
                <p className="type-body-sm">
                  Tracks assigned teams vs official submissions and pending evaluations per judge.
                </p>
              </div>
              <Badge variant="accent" className="font-mono">
                {evaluationPct}% Overall
              </Badge>
            </div>

            {judgeProgress.length === 0 ? (
              <EmptyState
                title="No Judges Registered"
                description="Register judges and assign them to rooms to monitor live scoring progress."
              />
            ) : (
              <>
                <div className="hidden md:block table-shell overflow-x-auto">
                  <table className="w-full text-base text-left min-w-[760px]">
                    <thead className="table-head">
                      <tr>
                        <th className="py-4 px-5 font-semibold">Judge</th>
                        <th className="py-4 px-5 font-semibold">Assigned Rooms</th>
                        <th className="py-4 px-5 font-semibold text-right">Teams</th>
                        <th className="py-4 px-5 font-semibold text-right">Submitted</th>
                        <th className="py-4 px-5 font-semibold text-right">Drafts</th>
                        <th className="py-4 px-5 font-semibold text-right">Pending</th>
                        <th className="py-4 px-5 font-semibold text-right">Completion</th>
                      </tr>
                    </thead>
                    <tbody>
                      {judgeProgress.map((jp) => (
                        <tr key={jp.judgeId} className="table-row">
                          <td className="py-4 px-5">
                            <p className="text-base font-semibold text-[var(--text-heading)]">{jp.judgeName}</p>
                            <p className="text-sm text-[var(--text-muted)] mt-0.5">{jp.organization}</p>
                          </td>
                          <td className="py-4 px-5 font-mono text-[15px] text-[var(--text-secondary)]">
                            {jp.assignedRooms.length > 0 ? jp.assignedRooms.join(', ') : 'None'}
                          </td>
                          <td className="py-4 px-5 text-right font-mono text-base font-semibold tabular-nums">
                            {jp.assignedTeams}
                          </td>
                          <td className="py-4 px-5 text-right font-mono text-base font-semibold tabular-nums text-[var(--status-success-text)]">
                            {jp.completedEvaluations}
                          </td>
                          <td className="py-4 px-5 text-right font-mono text-base font-semibold tabular-nums text-[var(--status-warning-text)]">
                            {jp.draftEvaluations}
                          </td>
                          <td className="py-4 px-5 text-right font-mono text-base font-semibold tabular-nums">
                            {jp.pendingEvaluations}
                          </td>
                          <td className="py-4 px-5 text-right font-mono text-base font-bold tabular-nums theme-accent-text">
                            {jp.progressPct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Per-Judge Progress Cards */}
                <div className="grid grid-cols-1 gap-3 md:hidden">
                  {judgeProgress.map((jp) => (
                    <div
                      key={jp.judgeId}
                      className="p-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-default)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--text-heading)] truncate">
                            {jp.judgeName}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] truncate">{jp.organization}</p>
                        </div>
                        <span className="font-mono text-sm font-bold theme-accent-text shrink-0">
                          {jp.progressPct}%
                        </span>
                      </div>
                      <p className="text-xs font-mono text-[var(--text-secondary)]">
                        Rooms: {jp.assignedRooms.length > 0 ? jp.assignedRooms.join(', ') : 'None'}
                      </p>
                      <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-[var(--border-subtle)] text-center text-[11px] font-mono">
                        <div>
                          <span className="text-[var(--text-muted)] block">Teams</span>
                          <strong className="text-xs text-[var(--text-heading)]">{jp.assignedTeams}</strong>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block">Done</span>
                          <strong className="text-xs text-[var(--status-success-text)]">{jp.completedEvaluations}</strong>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block">Draft</span>
                          <strong className="text-xs text-[var(--status-warning-text)]">{jp.draftEvaluations}</strong>
                        </div>
                        <div>
                          <span className="text-[var(--text-muted)] block">Pending</span>
                          <strong className="text-xs text-[var(--text-heading)]">{jp.pendingEvaluations}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      {/* SUBTAB 5: MARKS & RANKINGS */}
      {subTab === 'marks' && (
        <div className="space-y-4">
          <Card padding="sm" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                Rubric ({evaluationConfig.roundName}): {formatCriteriaSummary(criteria)}
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-[var(--text-muted)] tabular-nums">
                  {evaluatedTeamsCount} / {rankedRows.length} teams with official scores ({evaluationPct}% submission rate)
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  loading={exportingPdf}
                  loadingIcon={<DocumentLoader variant="inline" />}
                  disabled={rankedRows.length === 0 || exportingPdf}
                  onClick={() => {
                    if (exportingPdf) return;
                    setExportingPdf(true);
                    void downloadEvaluationResultsPdf(
                      hasMarksFilters ? filteredMarks : rankedRows,
                      evaluationConfig.roundName,
                    )
                      .then(() => {
                        onToastRef.current('success', 'Evaluation results PDF download initiated.');
                      })
                      .catch(() => {
                        onToastRef.current('error', 'Failed to generate evaluation results PDF.');
                      })
                      .finally(() => setExportingPdf(false));
                  }}
                >
                  {!exportingPdf && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
                  {exportingPdf ? 'Generating PDF...' : 'Export PDF'}
                </Button>
              </div>
            </div>
            <ProgressBar
              value={totalSubmissions}
              max={Math.max(1, evalSummary?.expectedEvaluations ?? rankedRows.length)}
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
              setMarksSem('ALL');
              setMarksSubject('ALL');
              setMarksSection('ALL');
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
                  aria-label="Filter marks by semester"
                  value={marksSem}
                  onChange={(e) => setMarksSem(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Semesters</option>
                  {marksSemesters.map((s) => (
                    <option key={s} value={String(s)}>
                      Sem {s}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter marks by subject"
                  value={marksSubject}
                  onChange={(e) => setMarksSubject(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Subjects</option>
                  {marksSubjects.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter marks by section"
                  value={marksSection}
                  onChange={(e) => setMarksSection(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">All Sections</option>
                  {marksSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Sec {sec}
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
                  <option value="COMPLETED">Fully Evaluated</option>
                  <option value="PARTIALLY_EVALUATED">Partially Evaluated</option>
                  <option value="NOT_STARTED">Pending</option>
                  <option value="UNASSIGNED">Unassigned</option>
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
                setMarksSem('ALL');
                setMarksSubject('ALL');
                setMarksSection('ALL');
                setMarksRoom('ALL');
                setMarksStatus('ALL');
              }}
            />
          ) : (
            <>
              <div className="hidden md:block table-shell overflow-x-auto">
                <table className="w-full text-sm text-left min-w-[1040px]">
                  <thead className="table-head">
                    <tr>
                      <th className="px-4 py-3.5 font-semibold">Rank</th>
                      <th className="px-4 py-3.5 font-semibold">Team &amp; ID</th>
                      <th className="px-4 py-3.5 font-semibold">Dept</th>
                      <th className="px-4 py-3.5 font-semibold">Room</th>
                      <th className="px-4 py-3.5 font-semibold">Judge 1 Marks</th>
                      <th className="px-4 py-3.5 font-semibold">Judge 2 Marks</th>
                      <th className="px-4 py-3.5 font-semibold text-right">Final Average</th>
                      <th className="px-4 py-3.5 font-semibold">Status</th>
                      <th className="px-4 py-3.5 font-semibold text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedMarks.map((r) => {
                      const published =
                        r.isFinalPublished !== undefined
                          ? r.isFinalPublished
                          : r.status === 'COMPLETED';
                      const fmtJudgeSlot = (
                        slot?: RankedEvalRow['judge1Score'],
                        fallbackDetail?: RankedEvalRow['details'][number],
                      ) => {
                        if (slot) {
                          return (
                            <div>
                              <p className="font-medium text-[var(--text-heading)] truncate max-w-[140px]">
                                {slot.judgeName}
                              </p>
                              <p className="font-mono text-xs text-[var(--text-muted)]">
                                {slot.totalScore !== null
                                  ? `${slot.totalScore}/${slot.maxTotal}`
                                  : 'Pending'}
                              </p>
                            </div>
                          );
                        }
                        if (fallbackDetail) {
                          return (
                            <div>
                              <p className="font-medium text-[var(--text-heading)] truncate max-w-[140px]">
                                {fallbackDetail.judgeName}
                              </p>
                              <p className="font-mono text-xs text-[var(--text-muted)]">
                                {fallbackDetail.totalScore}/{fallbackDetail.maxTotal}
                              </p>
                            </div>
                          );
                        }
                        return <span className="text-[var(--text-muted)]">—</span>;
                      };

                      return (
                        <tr key={r.teamId} className="table-row">
                          <td className="px-4 py-3.5 font-mono whitespace-nowrap">
                            {published && r.officialRank !== null ? (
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
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <p className="font-semibold text-[var(--text-heading)]">{r.teamName}</p>
                            <p className="type-mono-id text-[var(--text-muted)]">{r.teamCode}</p>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-[var(--text-secondary)]">
                            <p className="font-medium text-[var(--text-primary)]">
                              {r.department}-{r.section}
                              {r.semester ? ` · Sem ${r.semester}` : ''}
                            </p>
                            {(r.subjectCode || r.subject) && (
                              <p className="text-xs text-[var(--text-muted)]">
                                {r.subjectCode ? `${r.subjectCode} · ` : ''}
                                {r.subject}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-mono theme-accent-text whitespace-nowrap">
                            {r.roomNo}
                          </td>
                          <td className="px-4 py-3.5">
                            {fmtJudgeSlot(r.judge1Score, r.details[0])}
                          </td>
                          <td className="px-4 py-3.5">
                            {fmtJudgeSlot(r.judge2Score, r.details[1])}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {published ? (
                              <div>
                                <span className="text-[var(--text-heading)]">
                                  {r.finalScore ?? r.avgScore}{' '}
                                  <span className="text-[var(--text-muted)] font-normal">
                                    / {r.maxTotal}
                                  </span>
                                </span>
                                {r.avgPercentage !== undefined && (
                                  <p className="text-xs theme-accent-text font-normal">
                                    {r.avgPercentage}%
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs font-sans font-normal text-[var(--text-muted)]">
                                Pending ({r.completedJudges ?? r.evalCount}/{r.expectedJudges ?? 2})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1">
                              {renderTeamEvalBadge(r.status)}
                              {r.hasConflict && <Badge variant="danger">Conflict</Badge>}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={
                                r.evalCount === 0 &&
                                (r.reopenedCount ?? 0) === 0 &&
                                (r.orphanedDetails?.length ?? 0) === 0
                              }
                              onClick={() => setDetailRow(r)}
                            >
                              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                              Breakdown
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 gap-3 md:hidden">
                {pagedMarks.map((r) => {
                  const published =
                    r.isFinalPublished !== undefined
                      ? r.isFinalPublished
                      : r.status === 'COMPLETED';
                  return (
                    <div
                      key={r.teamId}
                      className="rounded-[var(--radius-card)] navy-card p-4 sm:p-5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {published && r.officialRank !== null && (
                              <Badge variant={r.officialRank <= 3 ? 'accent' : 'neutral'} className="font-mono">
                                #{r.officialRank}
                              </Badge>
                            )}
                            <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                              {r.teamName}
                            </p>
                          </div>
                          <p className="type-mono-id text-[var(--text-muted)] mt-0.5">
                            {r.teamCode} · {r.department}-{r.section}
                            {r.semester ? ` · Sem ${r.semester}` : ''}
                            {r.subjectCode ? ` · ${r.subjectCode}` : ''} · {r.roomNo}
                          </p>
                        </div>
                        <div className="text-right shrink-0 font-mono text-sm font-semibold tabular-nums">
                          {published ? (
                            <span>
                              {r.finalScore ?? r.avgScore}
                              <span className="text-xs font-normal text-[var(--text-subtle)]">
                                /{r.maxTotal}
                              </span>
                            </span>
                          ) : (
                            renderTeamEvalBadge(r.status)
                          )}
                        </div>
                      </div>
                      {(r.judge1Score || r.judge2Score) && (
                        <div className="grid grid-cols-2 gap-2 text-xs text-[var(--text-secondary)]">
                          <span>
                            J1: {r.judge1Score?.judgeName ?? '—'} (
                            {r.judge1Score && r.judge1Score.totalScore !== null
                              ? `${r.judge1Score.totalScore}/${r.judge1Score.maxTotal}`
                              : 'Pending'}
                            )
                          </span>
                          <span>
                            J2: {r.judge2Score?.judgeName ?? '—'} (
                            {r.judge2Score && r.judge2Score.totalScore !== null
                              ? `${r.judge2Score.totalScore}/${r.judge2Score.maxTotal}`
                              : 'Pending'}
                            )
                          </span>
                        </div>
                      )}
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                        {r.projectTitle}
                      </p>
                      <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--text-subtle)] tabular-nums">
                          {r.completedJudges ?? r.evalCount}/{r.expectedJudges ?? r.evalCount} judges
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            r.evalCount === 0 &&
                            (r.reopenedCount ?? 0) === 0 &&
                            (r.orphanedDetails?.length ?? 0) === 0
                          }
                          onClick={() => setDetailRow(r)}
                        >
                          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                          Breakdown
                        </Button>
                      </div>
                    </div>
                  );
                })}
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

      {/* Add / Edit Judge Modal */}
      <Modal
        open={addOpen}
        onClose={() => !busyAdd && setAddOpen(false)}
        title={editJudgeTarget ? `Edit Judge — ${editJudgeTarget.fullName}` : 'Register Judge'}
        subtitle="Registered judges create their own login password at /judge/signup."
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
            <Field label="Department" hint="Academic department matching">
              <select
                value={jForm.department}
                onChange={(e) => setJForm({ ...jForm, department: e.target.value })}
                className={selectClass}
              >
                <option value="">External / Any Panel</option>
                {jForm.department &&
                  !academicConfig.departments.some((d) => d.code === jForm.department) && (
                    <option value={jForm.department}>{jForm.department}</option>
                  )}
                {academicConfig.departments
                  .filter((d) => d.isActive)
                  .map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.code} — {d.name}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <Field label="Expertise Summary">
            <input
              type="text"
              value={jForm.expertise}
              onChange={(e) => setJForm({ ...jForm, expertise: e.target.value })}
              className={inputClass}
              placeholder="AI & Embedded Systems"
            />
          </Field>
          <Field label="Academic Subject Expertise" hint="Searchable multi-select for room matching">
            <div className="space-y-2 rounded-[var(--radius-sm)] border border-[var(--border-default)] p-3 theme-canvas-subtle">
              <input
                type="search"
                value={subjectSearchQuery}
                onChange={(e) => setSubjectSearchQuery(e.target.value)}
                placeholder="Search subjects (e.g. DBMS, ML, VLSI)..."
                className={inputClass}
              />
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pt-1">
                {academicConfig.subjects
                  .filter((s) => s.isActive)
                  .filter(
                    (s) =>
                      !subjectSearchQuery.trim() ||
                      s.code.toLowerCase().includes(subjectSearchQuery.toLowerCase()) ||
                      s.name.toLowerCase().includes(subjectSearchQuery.toLowerCase()),
                  )
                  .map((s) => {
                    const selected = jForm.subjectExpertise.includes(s.code);
                    return (
                      <button
                        key={s.code}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setJForm((prev) => ({
                            ...prev,
                            subjectExpertise: selected
                              ? prev.subjectExpertise.filter((c) => c !== s.code)
                              : [...prev.subjectExpertise, s.code],
                          }))
                        }
                        className={`px-2.5 py-1 rounded-[var(--radius-xs)] text-xs font-medium border cursor-pointer transition-colors ${
                          selected
                            ? 'theme-accent-soft border'
                            : 'border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span className="font-mono font-bold">{s.code}</span> · {s.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          </Field>
          <Field label="Eligible Semesters" hint="Leave empty for all semesters">
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((sem) => {
                const active = jForm.eligibleSemesters.includes(sem);
                return (
                  <button
                    key={sem}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setJForm((prev) => ({
                        ...prev,
                        eligibleSemesters: active
                          ? prev.eligibleSemesters.filter((x) => x !== sem)
                          : [...prev.eligibleSemesters, sem].sort((a, b) => a - b),
                      }))
                    }
                    className={`px-2.5 py-1 rounded-[var(--radius-xs)] text-xs font-mono border cursor-pointer ${
                      active
                        ? 'theme-accent-soft border'
                        : 'border-[var(--border-default)] text-[var(--text-muted)]'
                    }`}
                  >
                    Sem {sem}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="Assigned Room Numbers" hint="Comma-separated">
            <input
              type="text"
              value={jForm.assignedRooms}
              onChange={(e) => setJForm({ ...jForm, assignedRooms: e.target.value })}
              className={inputClass}
              placeholder="A-412, C-102"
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
              <span className="text-[var(--text-muted)]">Account Status</span>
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
          {confirmRemovalWarning && (
            <Alert variant="warning">
              <strong className="block font-semibold mb-0.5">Confirm Room Unassignment</strong>
              {assignJudge?.fullName} already has {assignJudge?.evalCount} submitted evaluation(s).
              Historical submissions remain preserved, while pending room queue visibility will update. Click &quot;Confirm Save&quot; to proceed.
            </Alert>
          )}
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
                      onClick={() => {
                        setConfirmRemovalWarning(false);
                        setSelectedRooms((prev) =>
                          prev.includes(r.roomNo)
                            ? prev.filter((x) => x !== r.roomNo)
                            : [...prev, r.roomNo],
                        );
                      }}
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
            <Button variant="primary" loading={busyAssign} onClick={handleSaveAssign}>
              {busyAssign ? 'Saving...' : confirmRemovalWarning ? 'Confirm Save' : 'Save Assignments'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* View Allocated Teams in Room Modal */}
      <Modal
        open={Boolean(coverageRoomTeamsModal)}
        onClose={() => setCoverageRoomTeamsModal(null)}
        title={coverageRoomTeamsModal ? `Room ${coverageRoomTeamsModal.roomNo} — Allocated Teams` : 'Room Teams'}
        subtitle={
          coverageRoomTeamsModal
            ? `${coverageRoomTeamsModal.building} · ${coverageRoomTeamsModal.teamsCount} team(s) placed`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {coverageRoomTeamsModal && (
          <div className="space-y-3">
            <div className="max-h-80 overflow-y-auto space-y-2">
              {coverageRoomTeamsModal.teams.map((t) => {
                const row = rankedRows.find((r) => r.teamId === t.id);
                return (
                  <div
                    key={t.id}
                    className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs theme-accent-text">{t.teamCode}</p>
                      <p className="text-sm font-semibold text-[var(--text-heading)] truncate">
                        {t.projectTitle}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">{t.teamName}</p>
                    </div>
                    {renderTeamEvalBadge(row?.status)}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
              <Button variant="secondary" size="sm" onClick={() => setCoverageRoomTeamsModal(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Assign Judge to Specific Room Modal */}
      <Modal
        open={Boolean(coverageAssignRoom)}
        onClose={() => !busyRoomAssign && setCoverageAssignRoom(null)}
        title={
          coverageAssignRoom ? `Assign Judge to Room ${coverageAssignRoom.roomNo}` : 'Assign Judge'
        }
        subtitle="Adding a judge automatically makes all teams in this room visible in their Judge Portal."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAssignJudgeToRoom} className="space-y-4">
          <Field label="Select Judge">
            <select
              required
              value={roomAssignSelectedJudgeId}
              onChange={(e) => setRoomAssignSelectedJudgeId(e.target.value)}
              className={`${selectClass} w-full`}
            >
              <option value="">Choose an active judge...</option>
              {judges
                .filter(
                  (j) =>
                    j.isActive !== false &&
                    !coverageAssignRoom?.assignedJudges.some((aj) => aj.id === j.id),
                )
                .map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.fullName} ({j.organization})
                  </option>
                ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busyRoomAssign}
              onClick={() => setCoverageAssignRoom(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!roomAssignSelectedJudgeId}
              loading={busyRoomAssign}
            >
              Assign to Room
            </Button>
          </div>
        </form>
      </Modal>

      {/* Remove Judge from Room Confirmation */}
      <ConfirmDialog
        open={Boolean(removeRoomJudgeTarget)}
        onClose={() => !busyRoomAssign && setRemoveRoomJudgeTarget(null)}
        onConfirm={handleRemoveJudgeFromRoom}
        busy={busyRoomAssign}
        title={`Remove ${removeRoomJudgeTarget?.judge.fullName ?? 'Judge'} from Room ${removeRoomJudgeTarget?.roomNo ?? ''}?`}
        description={
          removeRoomJudgeTarget && removeRoomJudgeTarget.judge.evalCount > 0
            ? `This judge has ${removeRoomJudgeTarget.judge.evalCount} submitted evaluation(s). Removing the room assignment hides unsubmitted teams in that room while preserving submitted records.`
            : 'This judge will no longer see teams from this room unless reassigned.'
        }
        confirmLabel="Remove from Room"
      />

      {/* Auto Assign Judges Modal */}
      <AutoAssignJudgesModal
        open={autoModalOpen}
        preview={autoPreview}
        loading={autoPreviewLoading}
        committing={autoCommitting}
        error={autoError}
        overrides={autoOverrides}
        onChangeOverrides={setAutoOverrides}
        onToggleCrossDepartment={(next) => {
          setAllowCrossDept(next);
          setAutoOverrides({});
          void fetchAutoAssignPreview(next, {});
        }}
        onRegenerate={() => void fetchAutoAssignPreview(allowCrossDept, autoOverrides)}
        onConfirm={() => void handleConfirmAutoAssign()}
        onClose={handleCloseAutoAssign}
      />

      {/* Detailed Evaluation View + Reopen Evaluation */}
      <AdminEvaluationDetailModal
        row={detailRow}
        criteria={criteria}
        onClose={() => setDetailRow(null)}
        onReopened={load}
        onToast={onToastRef.current}
      />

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
