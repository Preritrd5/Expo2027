import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ScanLine,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import { exportToExcel } from '../../../lib/excelUtils.ts';
import { downloadAttendancePdf, type AttendancePdfRow } from '../../../lib/pdfUtils.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ProgressBar,
  TabGroup,
  selectClass,
} from '../../ui/Primitives.tsx';
import {
  DocumentLoader,
  DottedLoader,
  FileSpreadsheetLoader,
  SkeletonStatGrid,
  SkeletonTable,
} from '../../ui/loaders/index.ts';
import { AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCard } from './AdminShared.tsx';
import { calcRate, type AdminNavigationHint, type AdminTeam } from './adminUtils.ts';

type AttendanceView = 'present' | 'pending' | 'all' | 'teams';

interface StudentAttendanceRow {
  id: string;
  studentCode: string;
  fullName: string;
  email: string;
  isLeader: boolean;
  teamId: string;
  teamCode: string;
  teamName: string;
  department: string;
  semester?: number;
  section: string;
  subjectCode?: string;
  subject: string;
  className: string;
  roomNo: string;
  present: boolean;
  markedAt?: string;
  markedBy?: string;
}

export const AdminAttendance: React.FC<{
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ navigationHint, onClearHint, onToast }) => {
  const [teams, setTeams] = useState<AdminTeam[]>([]);
  const [presentRows, setPresentRows] = useState<Array<AttendancePdfRow & { markedBy?: string }>>([]);
  const [eventTitle, setEventTitle] = useState('Project Expo 2027');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<AttendanceView>('present');
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [semFilter, setSemFilter] = useState('ALL');
  const [subjFilter, setSubjFilter] = useState('ALL');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [togglingStudentId, setTogglingStudentId] = useState<string | null>(null);
  const [confirmReverse, setConfirmReverse] = useState<StudentAttendanceRow | null>(null);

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
      const [att, tRes] = await Promise.all([
        apiFetch<{
          eventTitle: string;
          rows: Array<AttendancePdfRow & { markedBy?: string }>;
        }>('/api/volunteer/attendance-list', { signal: controller.signal }),
        apiFetch<{ teams: AdminTeam[] }>('/api/admin/teams', { signal: controller.signal }),
      ]);
      if (!controller.signal.aborted) {
        setEventTitle(att.eventTitle);
        setPresentRows(att.rows);
        setTeams(tRes.teams);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load attendance';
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
    if (!navigationHint || navigationHint.tab !== 'attendance') return;
    if (
      navigationHint.subTab === 'present' ||
      navigationHint.subTab === 'pending' ||
      navigationHint.subTab === 'all' ||
      navigationHint.subTab === 'teams'
    ) {
      setViewMode(navigationHint.subTab);
    }
    onClearHint?.();
  }, [navigationHint, onClearHint]);

  const allStudents = useMemo<StudentAttendanceRow[]>(
    () =>
      teams.flatMap((t) =>
        t.members.map((m) => ({
          id: m.id,
          studentCode: m.studentCode,
          fullName: m.fullName,
          email: m.email,
          isLeader: m.isLeader,
          teamId: t.id,
          teamCode: t.teamCode,
          teamName: t.teamName,
          department: t.department,
          semester: t.semester,
          section: t.section,
          subjectCode: t.subjectCode,
          subject: t.subject,
          className: t.className,
          roomNo: t.roomNo || 'Unassigned',
          present: m.present,
          markedAt: m.markedAt,
          markedBy: m.markedBy,
        })),
      ),
    [teams],
  );

  const pendingStudents = useMemo(() => allStudents.filter((s) => !s.present), [allStudents]);
  const presentStudents = useMemo(() => allStudents.filter((s) => s.present), [allStudents]);
  const uniqueEnrolledCount = useMemo(() => {
    const keys = new Set<string>();
    for (const s of allStudents) {
      keys.add(s.email.trim().toLowerCase() || s.studentCode.trim().toUpperCase() || s.id);
    }
    return keys.size;
  }, [allStudents]);
  const uniquePresentCount = useMemo(() => {
    const keys = new Set<string>();
    for (const s of presentStudents) {
      keys.add(s.email.trim().toLowerCase() || s.studentCode.trim().toUpperCase() || s.id);
    }
    return keys.size;
  }, [presentStudents]);
  const fullyCheckedTeams = useMemo(
    () => teams.filter((t) => t.members.length > 0 && t.presentCount === t.members.length).length,
    [teams],
  );
  const attendancePct = calcRate(presentStudents.length, allStudents.length);

  const departments = useMemo(
    () => Array.from(new Set(allStudents.map((s) => s.department).filter(Boolean))).sort(),
    [allStudents],
  );
  const semestersList = useMemo(
    () =>
      Array.from(
        new Set(allStudents.map((s) => s.semester).filter((n): n is number => typeof n === 'number')),
      ).sort((a, b) => a - b),
    [allStudents],
  );
  const subjectsList = useMemo(
    () =>
      Array.from(
        new Set(allStudents.map((s) => (s.subjectCode || s.subject || '').trim()).filter(Boolean)),
      ).sort(),
    [allStudents],
  );

  const roomsList = useMemo(
    () => Array.from(new Set(allStudents.map((s) => s.roomNo).filter(Boolean))).sort(),
    [allStudents],
  );

  const hasActiveFilters =
    query.trim() !== '' ||
    deptFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    subjFilter !== 'ALL' ||
    roomFilter !== 'ALL';

  const resetFilters = () => {
    setQuery('');
    setDeptFilter('ALL');
    setSemFilter('ALL');
    setSubjFilter('ALL');
    setRoomFilter('ALL');
  };

  const filteredStudents = useMemo(() => {
    const source =
      viewMode === 'present'
        ? presentStudents
        : viewMode === 'pending'
          ? pendingStudents
          : allStudents;
    const q = query.trim().toLowerCase();
    return source.filter((s) => {
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
      if (semFilter !== 'ALL' && String(s.semester ?? '') !== semFilter) return false;
      if (
        subjFilter !== 'ALL' &&
        (s.subjectCode || '').toUpperCase() !== subjFilter.toUpperCase() &&
        s.subject !== subjFilter
      ) {
        return false;
      }
      if (roomFilter !== 'ALL' && s.roomNo !== roomFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.teamName.toLowerCase().includes(q) ||
        s.teamCode.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        (s.subjectCode ?? '').toLowerCase().includes(q) ||
        s.subject.toLowerCase().includes(q) ||
        s.roomNo.toLowerCase().includes(q)
      );
    });
  }, [viewMode, presentStudents, pendingStudents, allStudents, query, deptFilter, semFilter, subjFilter, roomFilter]);

  const filteredTeams = useMemo(() => {
    const q = query.trim().toLowerCase();
    return teams.filter((t) => {
      if (deptFilter !== 'ALL' && t.department !== deptFilter) return false;
      if (semFilter !== 'ALL' && String(t.semester ?? '') !== semFilter) return false;
      if (
        subjFilter !== 'ALL' &&
        (t.subjectCode || '').toUpperCase() !== subjFilter.toUpperCase() &&
        t.subject !== subjFilter
      ) {
        return false;
      }
      const teamRoom = t.roomNo || 'Unassigned';
      if (roomFilter !== 'ALL' && teamRoom !== roomFilter) return false;
      if (!q) return true;
      return (
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q) ||
        (t.subjectCode ?? '').toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        teamRoom.toLowerCase().includes(q)
      );
    });
  }, [teams, query, deptFilter, semFilter, subjFilter, roomFilter]);

  const filteredPresentForPdf = useMemo(() => {
    const q = query.trim().toLowerCase();
    return presentRows.filter((r) => {
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (semFilter !== 'ALL' && String(r.semester ?? '') !== semFilter) return false;
      if (
        subjFilter !== 'ALL' &&
        (r.subjectCode || '').toUpperCase() !== subjFilter.toUpperCase() &&
        r.subject !== subjFilter
      ) {
        return false;
      }
      if (roomFilter !== 'ALL' && r.roomNo !== roomFilter) return false;
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.teamName.toLowerCase().includes(q) ||
        r.teamCode.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        (r.subjectCode ?? '').toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.roomNo.toLowerCase().includes(q)
      );
    });
  }, [presentRows, query, deptFilter, semFilter, subjFilter, roomFilter]);

  useEffect(() => {
    setPage(1);
  }, [viewMode, query, deptFilter, semFilter, subjFilter, roomFilter, pageSize]);

  const activeItemsCount = viewMode === 'teams' ? filteredTeams.length : filteredStudents.length;
  const pagedStudents = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, page, pageSize]);

  const pagedTeams = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredTeams.slice(start, start + pageSize);
  }, [filteredTeams, page, pageSize]);

  const updateAttendance = async (studentId: string, present: boolean) => {
    if (togglingStudentId === studentId) return;
    setTogglingStudentId(studentId);
    try {
      await apiFetch('/api/volunteer/mark-attendance', {
        method: 'POST',
        body: JSON.stringify({ studentIds: [studentId], present }),
      });
      onToast('success', present ? 'Marked student present.' : 'Reverted student to pending check-in.');
      setConfirmReverse(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update attendance');
    } finally {
      setTogglingStudentId(null);
    }
  };

  const [exportingExcel, setExportingExcel] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const handleExportExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    try {
      if (viewMode === 'teams') {
        await exportToExcel(
          filteredTeams.map((t) => ({
            TeamCode: t.teamCode,
            TeamName: t.teamName,
            Department: t.department,
            Semester: t.semester ?? '',
            SubjectCode: t.subjectCode ?? '',
            Subject: t.subject,
            Section: t.section,
            RoomNo: t.roomNo || 'Unassigned',
            PresentMembers: t.presentCount,
            TotalMembers: t.members.length,
          })),
          'TeamAttendance',
          'Project_Expo_2027_Team_Attendance.xlsx',
        );
        onToast('success', `Exported ${filteredTeams.length} team attendance row(s).`);
        return;
      }

      await exportToExcel(
        filteredStudents.map((s) => ({
          TeamCode: s.teamCode,
          TeamName: s.teamName,
          StudentCode: s.studentCode,
          StudentName: s.fullName,
          Department: s.department,
          Semester: s.semester ?? '',
          SubjectCode: s.subjectCode ?? '',
          Subject: s.subject,
          Section: s.section,
          RoomNo: s.roomNo,
          Status: s.present ? 'Present' : 'Pending',
          MarkedAt: s.markedAt ? new Date(s.markedAt).toLocaleString() : '',
          MarkedBy: s.markedBy ?? '',
        })),
        'Attendance',
        'Project_Expo_2027_Attendance_Records.xlsx',
      );
      onToast('success', `Exported ${filteredStudents.length} attendance record(s).`);
    } catch {
      onToast('error', 'Failed to export attendance Excel file.');
    } finally {
      setExportingExcel(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading attendance monitoring">
        <SkeletonStatGrid count={4} />
        <SkeletonTable
          columns={['Student', 'Team', 'Dept / Room', 'Status', 'Check-in Log', 'Correction']}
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
          Retry Attendance
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Attendance Monitoring"
        description="Track live check-in progress, inspect volunteer logs, perform manual corrections, and export reports."
        badge={
          <Badge variant="accent" className="font-mono">
            {attendancePct}% Present
          </Badge>
        }
        actions={
          <>
            <Button
              size="sm"
              variant="secondary"
              loading={exportingExcel}
              loadingIcon={<FileSpreadsheetLoader />}
              disabled={activeItemsCount === 0 || exportingExcel}
              onClick={() => void handleExportExcel()}
            >
              {!exportingExcel && <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />}
              {exportingExcel ? 'Preparing Excel...' : 'Export Excel'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={pdfBusy}
              loadingIcon={<DocumentLoader variant="inline" />}
              disabled={filteredPresentForPdf.length === 0 || pdfBusy}
              onClick={() => {
                if (pdfBusy) return;
                setPdfBusy(true);
                void downloadAttendancePdf(eventTitle, filteredPresentForPdf)
                  .then(() => {
                    onToast(
                      'success',
                      `Attendance PDF (${filteredPresentForPdf.length} rows) download initiated.`,
                    );
                  })
                  .catch(() => {
                    onToast('error', 'Failed to generate attendance PDF.');
                  })
                  .finally(() => setPdfBusy(false));
              }}
            >
              {!pdfBusy && <Download className="w-3.5 h-3.5" aria-hidden="true" />}
              {pdfBusy
                ? 'Generating PDF...'
                : hasActiveFilters
                  ? `Present PDF (${filteredPresentForPdf.length})`
                  : `Present PDF (${presentRows.length})`}
            </Button>
          </>
        }
      />

      {/* Attendance Overview */}
      <div className="metrics-grid">
        <AdminStatCard
          label="Enrolled (Unique / Seats)"
          value={uniqueEnrolledCount}
          sub={`${allStudents.length} subject seats · ${teams.length} teams`}
          icon={Users}
        />
        <AdminStatCard
          label="Marked Present"
          value={presentStudents.length}
          sub={`${uniquePresentCount} unique students (${attendancePct}% seats)`}
          icon={CheckCircle2}
          onClick={() => setViewMode('present')}
        />
        <AdminStatCard
          label="Pending Check-In"
          value={pendingStudents.length}
          sub="Awaiting desk scan"
          icon={Clock}
          onClick={() => setViewMode('pending')}
        />
        <AdminStatCard
          label="Full Teams Present"
          value={fullyCheckedTeams}
          sub={`of ${teams.length} teams 100% present`}
          icon={ScanLine}
          onClick={() => setViewMode('teams')}
        />
      </div>

      <Card padding="sm" className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-[var(--text-secondary)]">Overall Check-In Completion</span>
          <span className="font-mono text-[var(--text-primary)] tabular-nums">
            {presentStudents.length} / {allStudents.length} ({attendancePct}%)
          </span>
        </div>
        <ProgressBar
          value={presentStudents.length}
          max={allStudents.length}
          label="Overall attendance rate"
        />
      </Card>

      {/* View Switcher & Filters */}
      <div className="space-y-3">
        <div className="overflow-x-auto">
          <TabGroup
            ariaLabel="Attendance views"
            activeId={viewMode}
            onChange={(id) => setViewMode(id as AttendanceView)}
            tabs={[
              { id: 'present', label: `Present (${presentStudents.length})` },
              { id: 'pending', label: `Pending (${pendingStudents.length})` },
              { id: 'all', label: `All Students (${allStudents.length})` },
              { id: 'teams', label: `By Team (${teams.length})` },
            ]}
          />
        </div>

        <AdminFilterBar
          search={query}
          onSearchChange={setQuery}
          searchPlaceholder="Search student, USN, team, department, or room..."
          searchAriaLabel="Filter attendance records"
          resultCount={activeItemsCount}
          totalCount={
            viewMode === 'present'
              ? presentStudents.length
              : viewMode === 'pending'
                ? pendingStudents.length
                : viewMode === 'teams'
                  ? teams.length
                  : allStudents.length
          }
          unitLabel={viewMode === 'teams' ? 'teams' : 'students'}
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
                aria-label="Filter by semester"
                value={semFilter}
                onChange={(e) => setSemFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Semesters</option>
                {semestersList.map((sem) => (
                  <option key={sem} value={String(sem)}>
                    Sem {sem}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by subject"
                value={subjFilter}
                onChange={(e) => setSubjFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Subjects</option>
                {subjectsList.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by room"
                value={roomFilter}
                onChange={(e) => setRoomFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Rooms</option>
                {roomsList.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </>
          }
        />
      </div>

      {/* Table / Records */}
      {activeItemsCount === 0 ? (
        <EmptyState
          title="No attendance records match"
          description={
            hasActiveFilters
              ? 'Adjust or reset your filters to view attendance records.'
              : 'No records exist in this view yet.'
          }
          actionLabel={hasActiveFilters ? 'Reset Filters' : undefined}
          onAction={hasActiveFilters ? resetFilters : undefined}
        />
      ) : viewMode === 'teams' ? (
        <>
          <div className="hidden md:block table-shell overflow-x-auto">
            <table className="w-full text-base text-left min-w-[720px]">
              <thead className="table-head">
                <tr>
                  <th className="px-5 py-4 font-semibold">Team</th>
                  <th className="px-5 py-4 font-semibold">Dept / Sec</th>
                  <th className="px-5 py-4 font-semibold">Room</th>
                  <th className="px-5 py-4 font-semibold">Checked In</th>
                  <th className="px-5 py-4 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {pagedTeams.map((t) => {
                  const pct = calcRate(t.presentCount, t.members.length);
                  return (
                    <tr key={t.id} className="table-row">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-[var(--text-heading)]">{t.teamName}</p>
                        <p className="type-mono-id text-[var(--text-muted)]">{t.teamCode}</p>
                      </td>
                      <td className="px-5 py-4 text-[var(--text-secondary)] whitespace-nowrap">
                        {t.department} · {t.section}
                      </td>
                      <td className="px-5 py-4 font-mono text-sm theme-accent-text whitespace-nowrap">
                        {t.roomNo || 'Unassigned'}
                      </td>
                      <td className="px-5 py-4 tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[var(--text-heading)]">{t.presentCount}</span>
                        <span className="text-[var(--text-muted)]"> / {t.members.length} ({pct}%)</span>
                      </td>
                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        {t.members.length > 0 && t.presentCount === t.members.length ? (
                          <Badge variant="success">Full Team Present</Badge>
                        ) : t.presentCount > 0 ? (
                          <Badge variant="warning">Partial</Badge>
                        ) : (
                          <Badge variant="neutral">Pending</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {pagedTeams.map((t) => {
              const pct = calcRate(t.presentCount, t.members.length);
              return (
                <div key={t.id} className="rounded-[var(--radius-card)] navy-card p-4 sm:p-5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {t.teamName}
                      </p>
                      <p className="type-mono-id text-[var(--text-muted)]">
                        {t.teamCode} · {t.department}-{t.section}
                      </p>
                    </div>
                    <Badge variant="accent" className="font-mono shrink-0">
                      {t.roomNo || 'Unassigned'}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {t.presentCount}/{t.members.length} present ({pct}%)
                    </span>
                    {t.members.length > 0 && t.presentCount === t.members.length ? (
                      <Badge variant="success">Full Team</Badge>
                    ) : t.presentCount > 0 ? (
                      <Badge variant="warning">Partial</Badge>
                    ) : (
                      <Badge variant="neutral">Pending</Badge>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredTeams.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      ) : (
        <>
          <div className="hidden md:block table-shell overflow-x-auto">
            <table className="w-full text-base text-left min-w-[840px]">
              <thead className="table-head">
                <tr>
                  <th className="px-5 py-4 font-semibold">Student</th>
                  <th className="px-5 py-4 font-semibold">Team</th>
                  <th className="px-5 py-4 font-semibold">Dept / Room</th>
                  <th className="px-5 py-4 font-semibold">Status</th>
                  <th className="px-5 py-4 font-semibold">Check-in Log</th>
                  <th className="px-5 py-4 font-semibold text-right">Correction</th>
                </tr>
              </thead>
              <tbody>
                {pagedStudents.map((s) => (
                  <tr key={s.id} className="table-row">
                    <td className="px-5 py-4 whitespace-nowrap">
                      <p className="font-semibold text-[var(--text-heading)]">{s.fullName}</p>
                      <p className="type-mono-id text-[var(--text-muted)]">
                        {s.studentCode} {s.isLeader ? '· Leader' : ''}
                      </p>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      <p className="text-[var(--text-primary)] font-medium">{s.teamName}</p>
                      <p className="type-mono-id text-[var(--text-muted)]">{s.teamCode}</p>
                    </td>
                    <td className="px-5 py-4 text-sm text-[var(--text-secondary)] whitespace-nowrap">
                      {s.department}-{s.section} ·{' '}
                      <span className="font-mono font-semibold theme-accent-text">{s.roomNo}</span>
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">
                      {s.present ? (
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
                    </td>
                    <td className="px-5 py-4 text-sm text-[var(--text-muted)] whitespace-nowrap">
                      {s.present ? (
                        <span>
                          {s.markedAt
                            ? new Date(s.markedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Checked in'}
                          {s.markedBy ? ` · ${s.markedBy}` : ''}
                        </span>
                      ) : (
                        <span className="text-[var(--text-subtle)]">—</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right whitespace-nowrap">
                      {s.present ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={togglingStudentId === s.id}
                          loadingIcon={<DottedLoader size={14} />}
                          disabled={togglingStudentId === s.id}
                          onClick={() => setConfirmReverse(s)}
                        >
                          Mark Absent
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={togglingStudentId === s.id}
                          loadingIcon={<DottedLoader size={14} />}
                          disabled={togglingStudentId === s.id}
                          onClick={() => void updateAttendance(s.id, true)}
                        >
                          Mark Present
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {pagedStudents.map((s) => (
              <div key={s.id} className="rounded-[var(--radius-card)] navy-card p-4 sm:p-5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {s.fullName}
                    </p>
                    <p className="type-mono-id text-[var(--text-muted)]">
                      {s.studentCode} {s.isLeader ? '· Leader' : ''}
                    </p>
                  </div>
                  {s.present ? (
                    <Badge variant="success">Present</Badge>
                  ) : (
                    <Badge variant="neutral">Pending</Badge>
                  )}
                </div>
                <p className="text-xs text-[var(--text-secondary)] truncate">
                  {s.teamName} ({s.teamCode}) · {s.department}-{s.section} ·{' '}
                  <span className="font-mono theme-accent-text">{s.roomNo}</span>
                </p>
                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-subtle)] truncate">
                    {s.present
                      ? `${
                          s.markedAt
                            ? new Date(s.markedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Checked in'
                        }${s.markedBy ? ` · ${s.markedBy}` : ''}`
                      : 'Awaiting check-in'}
                  </span>
                  {s.present ? (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={togglingStudentId === s.id}
                      disabled={togglingStudentId === s.id}
                      onClick={() => setConfirmReverse(s)}
                    >
                      Mark Absent
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={togglingStudentId === s.id}
                      disabled={togglingStudentId === s.id}
                      onClick={() => void updateAttendance(s.id, true)}
                    >
                      Mark Present
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <AdminPagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredStudents.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirmReverse)}
        onClose={() => setConfirmReverse(null)}
        onConfirm={() => {
          if (confirmReverse) void updateAttendance(confirmReverse.id, false);
        }}
        busy={Boolean(confirmReverse && togglingStudentId === confirmReverse.id)}
        title={`Mark ${confirmReverse?.fullName ?? 'student'} absent?`}
        description={
          confirmReverse
            ? `This will reverse check-in attendance for ${confirmReverse.fullName} (${confirmReverse.studentCode}) in team ${confirmReverse.teamName}.`
            : ''
        }
        confirmLabel="Mark Absent"
      />
    </div>
  );
};
