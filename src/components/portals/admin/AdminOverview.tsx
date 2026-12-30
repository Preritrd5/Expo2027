import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  Cell,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  Plus,
  RefreshCw,
  ScanLine,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import { useAuth } from '../../../context/AuthContext.tsx';
import { usePrefersReducedMotion } from '../../../lib/motion.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ProgressBar,
  selectClass,
} from '../../ui/Primitives.tsx';
import {
  SkeletonCardGrid,
  SkeletonChartCard,
  SkeletonStatGrid,
} from '../../ui/loaders/index.ts';
import { AdminStatCard } from './AdminShared.tsx';
import { ErrorBoundary } from '../../ui/ErrorBoundary.tsx';
import { subscribePortalSync } from '../../../lib/portalSync.ts';
import {
  calcRate,
  computeAttentionItems,
  type AdminNavigationHint,
  type AdminTab,
  type OverviewPayload,
} from './adminUtils.ts';

export const AdminOverview: React.FC<{
  onNavigate: (tab: AdminTab, hint?: AdminNavigationHint) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onNavigate, onToast }) => {
  const { user } = useAuth();
  const reducedMotion = usePrefersReducedMotion();
  const [data, setData] = useState<OverviewPayload | null>(null);
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [semFilter, setSemFilter] = useState('ALL');
  const [subjFilter, setSubjFilter] = useState('ALL');
  const [secFilter, setSecFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams();
    if (deptFilter !== 'ALL') params.set('department', deptFilter);
    if (yearFilter !== 'ALL') params.set('academicYear', yearFilter);
    if (semFilter !== 'ALL') params.set('semester', semFilter);
    if (subjFilter !== 'ALL') params.set('subject', subjFilter);
    if (secFilter !== 'ALL') params.set('section', secFilter);
    const qs = params.toString() ? `?${params.toString()}` : '';
    try {
      const res = await apiFetch<OverviewPayload>(`/api/admin/overview${qs}`, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setData(res);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to load dashboard overview';
      setLoadError(msg);
      onToastRef.current('error', msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [deptFilter, yearFilter, semFilter, subjFilter, secFilter]);

  useEffect(() => {
    void load();
    return () => {
      controllerRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    return subscribePortalSync((ev) => {
      if (
        ev.type === 'rooms_updated' ||
        ev.type === 'judges_updated' ||
        ev.type === 'evaluations_updated'
      ) {
        void load();
      }
    });
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading admin overview">
        <SkeletonStatGrid count={4} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <SkeletonChartCard variant="donut" className="lg:col-span-5" />
          <SkeletonChartCard variant="bar" className="lg:col-span-7" />
        </div>
        <SkeletonCardGrid count={2} />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <Card padding="lg" className="space-y-4">
        <Alert variant="error">
          {loadError || 'Unable to load administrative overview data.'}
        </Alert>
        <div>
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            Retry Overview
          </Button>
        </div>
      </Card>
    );
  }

  const { stats, departments, roomStats, config } = data;
  const filterOptions = data.filterOptions;
  const semestersBreakdown = data.semestersBreakdown ?? [];
  const subjectsBreakdown = data.subjectsBreakdown ?? [];
  const hasAcademicFilters =
    deptFilter !== 'ALL' ||
    yearFilter !== 'ALL' ||
    semFilter !== 'ALL' ||
    subjFilter !== 'ALL' ||
    secFilter !== 'ALL';
  const attendancePct = calcRate(stats.presentStudents, stats.totalStudents);
  const roomAssignedPct = calcRate(stats.assignedTeams, stats.totalTeams);
  const evaluationPct = calcRate(stats.evaluatedTeams, stats.totalTeams);
  const certPct = calcRate(stats.certificatesApproved, stats.totalTeams);
  const unassignedTeams = Math.max(0, stats.totalTeams - stats.assignedTeams);
  const pendingEvaluations = Math.max(0, stats.totalTeams - stats.evaluatedTeams);
  const pendingCertificates = Math.max(0, stats.totalTeams - stats.certificatesApproved);

  const attentionItems = computeAttentionItems(data);

  const attendanceDonutData = [
    { name: 'Present', value: stats.presentStudents, color: 'var(--chart-primary)' },
    { name: 'Pending Check-in', value: stats.absentStudents, color: 'var(--chart-series-muted)' },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Dashboard Introduction & Primary Quick Actions */}
      <Card variant="hero" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs uppercase tracking-[0.14em] theme-accent-text font-semibold">
                {config.clubName}
              </span>
              <span className="text-[var(--text-subtle)]" aria-hidden="true">·</span>
              <span className="text-xs text-[var(--text-muted)]">
                Signed in as <strong className="font-semibold text-[var(--text-primary)]">{user?.fullName || 'Administrator'}</strong>
              </span>
            </div>
            <h2 className="type-page-title">{config.title}</h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[13px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 theme-accent-text shrink-0" aria-hidden="true" />
                {config.eventDate}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 theme-accent-text shrink-0" aria-hidden="true" />
                {config.venue}
              </span>
              {config.coordinators.length > 0 && (
                <span>Coordinators: {config.coordinators.join(' & ')}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="ghost" onClick={() => void load()} aria-label="Refresh overview metrics">
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </div>

        {/* Practical Quick Actions */}
        <div className="pt-3.5 border-t border-[var(--border-divider)] space-y-2.5 quick-actions-container">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]">
            Quick Actions
          </p>
          <div className="quick-actions-grid">
            <Button
              size="sm"
              variant="primary"
              onClick={() => onNavigate('teams', { tab: 'teams', openModal: 'add-team' })}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              Add Team
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('teams', { tab: 'teams', openModal: 'import-excel' })}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              Import Students
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('rooms')}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
              Manage Rooms
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('attendance')}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <ScanLine className="w-4 h-4 shrink-0" aria-hidden="true" />
              View Attendance
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('judges')}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              Assign Judges
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('certificates')}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
              Manage Certificates
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate('volunteers', { tab: 'volunteers', openModal: 'add-volunteer' })}
              className="!min-h-[42px] !px-3.5 text-[13.5px]"
            >
              <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              Add Volunteer
            </Button>
          </div>
        </div>
      </Card>

      {/* Academic Hierarchy Filter Bar */}
      {filterOptions && (
        <Card padding="sm">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="w-full sm:w-auto grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 [&>select]:w-full sm:[&>select]:w-auto">
              <select
                aria-label="Filter overview by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Departments</option>
                {filterOptions.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter overview by academic year"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Years</option>
                {filterOptions.academicYears.map((y) => (
                  <option key={y} value={String(y)}>
                    Year {y}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter overview by semester"
                value={semFilter}
                onChange={(e) => setSemFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Semesters</option>
                {filterOptions.semesters.map((s) => (
                  <option key={s} value={String(s)}>
                    Semester {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter overview by subject"
                value={subjFilter}
                onChange={(e) => setSubjFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Subjects</option>
                {filterOptions.subjects.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter overview by section"
                value={secFilter}
                onChange={(e) => setSecFilter(e.target.value)}
                className={selectClass}
              >
                <option value="ALL">All Sections</option>
                {filterOptions.sections.map((sec) => (
                  <option key={sec} value={sec}>
                    Section {sec}
                  </option>
                ))}
              </select>
            </div>
            {hasAcademicFilters && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDeptFilter('ALL');
                  setYearFilter('ALL');
                  setSemFilter('ALL');
                  setSubjFilter('ALL');
                  setSecFilter('ALL');
                }}
              >
                Clear Filters
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* 2. Primary KPI Grid */}
      <div className="metrics-grid">
        <AdminStatCard
          label="Registered Teams"
          value={stats.totalTeams}
          sub={`${stats.assignedTeams} assigned · ${unassignedTeams} unassigned`}
          icon={Users}
          onClick={() => onNavigate('teams')}
          actionHint="Open"
        />
        <AdminStatCard
          label="Unique / Total Students"
          value={stats.uniqueStudents ?? stats.totalStudents}
          sub={`${stats.totalStudents} registrations (${stats.multiSubjectStudents ?? 0} multi-subject) · ${stats.presentStudents} present (${attendancePct}%)`}
          icon={ScanLine}
          onClick={() => onNavigate('attendance')}
          actionHint="Track"
        />
        <AdminStatCard
          label="Evaluated Teams"
          value={stats.evaluatedTeams}
          sub={`${stats.evaluationCompletionPct ?? evaluationPct}% eval progress · ${stats.pendingEvaluations ?? pendingEvaluations} pending evals`}
          icon={ClipboardCheck}
          onClick={() => onNavigate('judges', { tab: 'judges', subTab: 'marks' })}
          actionHint="Marks"
        />
        <AdminStatCard
          label="Certificates Released"
          value={stats.certificatesApproved}
          sub={`${certPct}% of teams · ${pendingCertificates} pending`}
          icon={Award}
          onClick={() => onNavigate('certificates')}
          actionHint="Release"
        />
      </div>

      {/* Secondary Operations Metrics */}
      <div className="metrics-grid">
        <AdminStatCard
          label="Present Check-ins"
          value={stats.presentStudents}
          sub={`${stats.absentStudents} awaiting check-in`}
          icon={CheckCircle2}
          onClick={() => onNavigate('attendance', { tab: 'attendance', subTab: 'present' })}
        />
        <AdminStatCard
          label="Active Expo Rooms"
          value={stats.totalRooms}
          sub={
            stats.occupiedRooms !== undefined
              ? `${stats.fullyCoveredRooms ?? 0}/${stats.occupiedRooms} 2/2 covered · ${roomAssignedPct}% teams placed`
              : `${roomAssignedPct}% of teams placed`
          }
          icon={MapPin}
          onClick={() => onNavigate('rooms')}
        />
        <AdminStatCard
          label="Registered Judges"
          value={stats.totalJudges}
          sub={
            stats.activeJudges !== undefined
              ? `${stats.activeJudges} active · ${stats.uncoveredRooms ?? 0} uncovered rooms`
              : 'Evaluation panel members'
          }
          icon={ClipboardCheck}
          onClick={() => onNavigate('judges')}
        />
        <AdminStatCard
          label="Volunteer Accounts"
          value={stats.totalVolunteers}
          sub="Check-in desk operators"
          icon={UserCheck}
          onClick={() => onNavigate('volunteers')}
        />
      </div>

      {/* 3. Analytics & Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Attendance Distribution Donut */}
        <Card padding="md" className="lg:col-span-5 flex flex-col justify-between min-w-0">
          <div>
            <h3 className="type-card-title">Attendance Distribution</h3>
            <p className="type-caption mt-0.5">
              Participant check-in breakdown across {stats.totalStudents} enrolled students
            </p>
          </div>

          {stats.totalStudents === 0 ? (
            <p className="type-body-sm py-12 text-center">No enrolled students yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 my-4 min-w-0">
              <div className="relative h-48 w-full min-w-0">
                <ErrorBoundary
                  fallback={
                    <div className="h-full flex items-center justify-center text-xs text-[var(--text-subtle)]">
                      Chart unavailable.
                    </div>
                  }
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={attendanceDonutData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={74}
                        paddingAngle={stats.presentStudents > 0 && stats.absentStudents > 0 ? 3 : 0}
                        stroke="none"
                        isAnimationActive={!reducedMotion}
                        animationDuration={450}
                      >
                        {attendanceDonutData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--bg-elevated)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: '12px',
                          color: 'var(--text-primary)',
                          fontSize: '14px',
                          boxShadow: 'var(--shadow-md)',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </ErrorBoundary>
                <div
                  aria-hidden="true"
                  className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
                >
                  <span className="type-stat text-2xl">{attendancePct}%</span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Present
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-2.5 text-sm font-medium text-[var(--text-primary)]">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--chart-primary)' }}
                    />
                    Marked Present
                  </span>
                  <span className="font-mono text-base font-bold text-[var(--text-heading)] tabular-nums">
                    {stats.presentStudents}
                  </span>
                </div>
                <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="flex items-center gap-2.5 text-sm font-medium text-[var(--text-primary)]">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--chart-series-muted)' }}
                    />
                    Pending Check-in
                  </span>
                  <span className="font-mono text-base font-bold text-[var(--text-heading)] tabular-nums">
                    {stats.absentStudents}
                  </span>
                </div>
                <p className="text-sm text-[var(--text-muted)]">
                  {stats.presentStudents} of {stats.totalStudents} students checked in.
                </p>
              </div>
            </div>
          )}
        </Card>

        {/* Department Attendance Chart */}
        <Card padding="md" className="lg:col-span-7 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="type-card-title">Department-wise Attendance</h3>
              <p className="type-caption mt-0.5">
                Enrolled vs marked-present participants by department
              </p>
            </div>
            <div className="flex items-center gap-3.5 text-sm text-[var(--text-secondary)] shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] bg-[var(--chart-series-muted)]" />
                Enrolled
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[3px] bg-[var(--chart-primary)]" />
                Present
              </span>
            </div>
          </div>

          {departments.length === 0 ? (
            <p className="type-body-sm py-12 text-center">No departments registered yet.</p>
          ) : (
            <div className="h-60 w-full">
              <ErrorBoundary
                fallback={
                  <div className="h-full flex items-center justify-center text-sm text-[var(--text-muted)]">
                    Chart unavailable.
                  </div>
                }
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={departments} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="department" stroke="var(--text-secondary)" fontSize={13} tickLine={false} />
                    <YAxis stroke="var(--text-secondary)" fontSize={13} tickLine={false} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: 'var(--bg-interactive-hover)' }}
                      contentStyle={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-strong)',
                        borderRadius: '12px',
                        color: 'var(--text-primary)',
                        fontSize: '14px',
                        boxShadow: 'var(--shadow-md)',
                      }}
                      labelStyle={{ color: 'var(--text-heading)', fontWeight: 700 }}
                    />
                    <Bar
                      dataKey="students"
                      name="Enrolled"
                      fill="var(--chart-series-muted)"
                      radius={[5, 5, 0, 0]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={420}
                    />
                    <Bar
                      dataKey="present"
                      name="Present"
                      fill="var(--chart-primary)"
                      radius={[5, 5, 0, 0]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={520}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ErrorBoundary>
            </div>
          )}
        </Card>
      </div>

      {/* Academic Semester & Subject Breakdown */}
      {(semestersBreakdown.length > 0 || subjectsBreakdown.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card padding="md" className="lg:col-span-5 space-y-3 min-w-0">
            <div>
              <h3 className="type-card-title">Semester-wise Distribution</h3>
              <p className="type-caption mt-0.5">Teams and student participation by semester</p>
            </div>
            {semestersBreakdown.length === 0 ? (
              <p className="type-body-sm py-4">No semester records available.</p>
            ) : (
              <div className="space-y-2.5">
                {semestersBreakdown.map((sb) => (
                  <div
                    key={sb.semester}
                    className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        Semester {sb.semester}{' '}
                        <span className="text-xs font-normal text-[var(--text-muted)]">
                          (Year {sb.academicYear})
                        </span>
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {sb.students} seats · {sb.present} present
                      </p>
                    </div>
                    <Badge variant="accent" className="font-mono">
                      {sb.teams} teams
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card padding="md" className="lg:col-span-7 space-y-3 min-w-0">
            <div>
              <h3 className="type-card-title">Subject-wise Distribution</h3>
              <p className="type-caption mt-0.5">Teams segregated across expo subjects</p>
            </div>
            {subjectsBreakdown.length === 0 ? (
              <p className="type-body-sm py-4">No subject records available.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {subjectsBreakdown.slice(0, 12).map((sub) => (
                  <div
                    key={sub.subjectCode}
                    className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {sub.subjectCode}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] truncate">{sub.subject}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <Badge variant="neutral" className="font-mono">
                        {sub.teams} teams
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 4. Progress & Attention Center */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Room Occupancy & Operational Readiness */}
        <Card padding="md" className="lg:col-span-6 space-y-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="type-card-title">Room Allocation &amp; Expo Progress</h3>
              <p className="type-caption mt-0.5">Capacity utilization and milestone completion</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('rooms')}>
              Rooms
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)] font-medium">Evaluation Coverage</span>
                <span className="font-mono text-[var(--text-primary)] tabular-nums">
                  {stats.evaluatedTeams}/{stats.totalTeams} ({evaluationPct}%)
                </span>
              </div>
              <ProgressBar value={stats.evaluatedTeams} max={stats.totalTeams} label="Evaluation progress" />
            </div>

            <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)] font-medium">Certificates Released</span>
                <span className="font-mono text-[var(--text-primary)] tabular-nums">
                  {stats.certificatesApproved}/{stats.totalTeams} ({certPct}%)
                </span>
              </div>
              <ProgressBar value={stats.certificatesApproved} max={stats.totalTeams} label="Certificate release progress" />
            </div>
          </div>

          <div className="space-y-3 pt-1">
            {roomStats.length === 0 ? (
              <p className="type-body-sm py-4 text-center">No expo rooms configured yet.</p>
            ) : (
              roomStats.map((r) => (
                <div key={r.roomNo} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-medium text-[var(--text-primary)]">{r.roomNo}</span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {r.assigned} / {r.capacity} teams
                    </span>
                  </div>
                  <ProgressBar
                    value={r.assigned}
                    max={r.capacity}
                    label={`${r.roomNo} occupancy`}
                  />
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Administrative Attention Required */}
        <Card padding="md" className="lg:col-span-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="type-card-title">Administrative Attention</h3>
              <p className="type-caption mt-0.5">Actionable items derived from live expo records</p>
            </div>
            <Badge variant={attentionItems.length === 0 ? 'success' : 'accent'}>
              {attentionItems.length === 0 ? 'All Clear' : `${attentionItems.length} Open`}
            </Badge>
          </div>

          {attentionItems.length === 0 ? (
            <div className="py-10 px-4 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 theme-accent-text mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                All core expo milestones are complete
              </p>
              <p className="type-caption">
                Rooms assigned, participants checked in, projects evaluated, and certificates released.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {attentionItems.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        item.severity === 'warning'
                          ? 'text-[var(--status-warning-text)]'
                          : 'theme-accent-text'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-[var(--text-primary)]">{item.title}</p>
                        <Badge variant={item.severity === 'warning' ? 'warning' : 'neutral'} className="font-mono">
                          {item.count}
                        </Badge>
                      </div>
                      <p className="type-caption mt-0.5">{item.description}</p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onNavigate(item.hint.tab, item.hint)}
                    className="shrink-0 self-start sm:self-center"
                  >
                    {item.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
