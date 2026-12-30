import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FileEdit,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { EvaluationConfig, EvaluationCriterion, Judge } from '../../shared/types.ts';
import {
  Alert,
  AnimatedNumber,
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  ProgressBar,
  SearchInput,
  selectClass,
} from '../ui/Primitives.tsx';
import {
  RefreshIndicator,
  Skeleton,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../ui/loaders/index.ts';
import { subscribePortalSync } from '../../lib/portalSync.ts';
import { calcEvaluationProgress, formatDateTime, usePortalFocusSync } from './portalUtils.ts';
import type { AllocatedTeam } from './judge/EvaluationDialog.tsx';
import { EvaluationDetailModal } from './judge/EvaluationDetailModal.tsx';
import { JudgeEvaluateWorkspace } from './judge/JudgeEvaluateWorkspace.tsx';

export type JudgeTab = 'overview' | 'evaluate' | 'drafts' | 'completed' | 'profile';

type CompletedSort = 'newest' | 'highest' | 'lowest' | 'team_code';

export const JudgePortal: React.FC<{
  activeTab?: JudgeTab;
  requestedTeamId?: string | null;
  pendingNavigationTab?: JudgeTab | null;
  onClearRequestedTeam?: () => void;
  onClearPendingNavigation?: () => void;
  onNavigate?: (tab: JudgeTab, teamId?: string | null) => void;
  onForceNavigate?: (tab: JudgeTab, teamId?: string | null) => void;
  onRegisterLeaveGuard?: (guard: ((targetTab: JudgeTab) => boolean) | null) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({
  activeTab = 'overview',
  requestedTeamId = null,
  pendingNavigationTab = null,
  onClearRequestedTeam = () => {},
  onClearPendingNavigation = () => {},
  onNavigate,
  onForceNavigate,
  onRegisterLeaveGuard,
  onToast,
}) => {
  const [judge, setJudge] = useState<Judge | null>(null);
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>([]);
  const [evaluationConfig, setEvaluationConfig] = useState<EvaluationConfig>({
    version: 1,
    published: true,
    allowDecimals: true,
    roundName: 'Main Project Evaluation',
  });
  const [teams, setTeams] = useState<AllocatedTeam[]>([]);
  const [roomSummary, setRoomSummary] = useState<
    Array<{
      roomNo: string;
      building?: string;
      floor?: string;
      department?: string;
      semester?: number;
      subjectCode?: string;
      subject?: string;
      totalTeams: number;
      evaluatedTeams: number;
      pendingTeams: number;
      draftTeams: number;
    }>
  >([]);
  const [assignedSubjects, setAssignedSubjects] = useState<
    Array<{
      subjectCode: string;
      subject: string;
      department: string;
      semester?: number;
      count: number;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Completed & Drafts view state
  const [completedSearch, setCompletedSearch] = useState('');
  const [completedRoom, setCompletedRoom] = useState('ALL');
  const [completedSort, setCompletedSort] = useState<CompletedSort>('newest');
  const [completedPage, setCompletedPage] = useState(1);
  const [viewingTeam, setViewingTeam] = useState<AllocatedTeam | null>(null);
  const [deleteDraftTeam, setDeleteDraftTeam] = useState<AllocatedTeam | null>(null);
  const [deletingDraft, setDeletingDraft] = useState(false);

  const loadControllerRef = useRef<AbortController | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const load = useCallback(async (opts?: { silent?: boolean; background?: boolean }) => {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;

    if (!opts?.silent) {
      if (opts?.background) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setLoadError(null);
      }
    }
    try {
      const res = await apiFetch<{
        judge: Judge | null;
        evaluationConfig?: EvaluationConfig;
        criteria: EvaluationCriterion[];
        roomSummary?: typeof roomSummary;
        assignedSubjects?: typeof assignedSubjects;
        teams: AllocatedTeam[];
      }>('/api/judge/teams', { signal: controller.signal });
      if (controller.signal.aborted) return;
      setJudge(res.judge);
      if (res.evaluationConfig) setEvaluationConfig(res.evaluationConfig);
      setCriteria(res.criteria ?? []);
      setRoomSummary(res.roomSummary ?? []);
      setAssignedSubjects(res.assignedSubjects ?? []);
      setTeams(res.teams ?? []);
      setLoadError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Failed to load assigned teams.';
      if (!opts?.silent) {
        if (!opts?.background) setLoadError(msg);
        onToastRef.current('error', msg);
      }
    } finally {
      if (!controller.signal.aborted && !opts?.silent) {
        if (opts?.background) setRefreshing(false);
        else setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => loadControllerRef.current?.abort();
  }, [load]);

  // Do NOT refresh silently while on the active evaluation form so drafts/inputs are never disrupted
  usePortalFocusSync(
    () => {
      void load({ silent: true });
    },
    activeTab !== 'evaluate' && !viewingTeam && !deleteDraftTeam,
  );

  useEffect(() => {
    return subscribePortalSync((ev) => {
      if (
        (ev.type === 'rooms_updated' || ev.type === 'judges_updated') &&
        activeTab !== 'evaluate' &&
        !viewingTeam &&
        !deleteDraftTeam
      ) {
        void load({ silent: true });
      }
    });
  }, [activeTab, deleteDraftTeam, load, viewingTeam]);

  const navigateTab = useCallback(
    (tab: JudgeTab, teamId?: string | null) => {
      if (onNavigate) {
        onNavigate(tab, teamId);
      }
    },
    [onNavigate],
  );

  const handleEvaluationUpdated = useCallback(
    (teamId: string, ev: AllocatedTeam['evaluation']) => {
      setTeams((prev) =>
        prev.map((t) =>
          t.id === teamId
            ? {
                ...t,
                evaluation: ev,
                evaluationStatus: ev
                  ? ev.status === 'draft'
                    ? 'draft'
                    : 'submitted'
                  : 'pending',
              }
            : t,
        ),
      );
    },
    [],
  );

  const handleDeleteDraft = async () => {
    if (!deleteDraftTeam || deletingDraft) return;
    setDeletingDraft(true);
    try {
      await apiFetch(`/api/judge/evaluations/draft/${deleteDraftTeam.id}`, {
        method: 'DELETE',
      });
      handleEvaluationUpdated(deleteDraftTeam.id, null);
      onToastRef.current('success', `Draft deleted for ${deleteDraftTeam.teamName}.`);
      setDeleteDraftTeam(null);
    } catch (err) {
      onToastRef.current(
        'error',
        err instanceof Error ? err.message : 'Failed to delete draft evaluation.',
      );
    } finally {
      setDeletingDraft(false);
    }
  };

  // Canonical rooms list (never raw rm_... IDs)
  const roomOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of judge?.assignedRooms ?? []) {
      const clean = r.trim().toUpperCase();
      if (clean && !/^RM_/i.test(clean)) set.add(clean);
    }
    for (const t of teams) {
      const clean = (t.roomNo || '').trim().toUpperCase();
      if (clean && !/^RM_/i.test(clean)) set.add(clean);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [judge, teams]);

  const draftTeams = useMemo(
    () =>
      teams.filter(
        (t) => t.evaluation?.status === 'draft' || t.evaluation?.status === 'reopened',
      ),
    [teams],
  );

  const completedTeams = useMemo(
    () =>
      teams.filter(
        (t) =>
          t.evaluation !== null &&
          (t.evaluation.status === 'submitted' || !t.evaluation.status),
      ),
    [teams],
  );

  const pendingTeams = useMemo(
    () =>
      teams.filter(
        (t) =>
          !t.evaluation ||
          t.evaluation.status === 'draft' ||
          t.evaluation.status === 'reopened',
      ),
    [teams],
  );

  const progressPct = useMemo(
    () => calcEvaluationProgress(completedTeams.length, teams.length),
    [teams.length, completedTeams.length],
  );

  const nextToEvaluate = useMemo(
    () => draftTeams[0] ?? pendingTeams[0] ?? null,
    [draftTeams, pendingTeams],
  );

  // Completed page filtering, sorting, and pagination
  const PAGE_SIZE = 10;
  const filteredCompleted = useMemo(() => {
    const q = completedSearch.trim().toLowerCase();
    return completedTeams
      .filter((t) => {
        if (
          completedRoom !== 'ALL' &&
          (t.roomNo || '').trim().toUpperCase() !== completedRoom
        ) {
          return false;
        }
        if (!q) return true;
        return (
          t.teamCode.toLowerCase().includes(q) ||
          t.teamName.toLowerCase().includes(q) ||
          t.projectTitle.toLowerCase().includes(q) ||
          (t.roomNo || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (completedSort === 'highest') {
          return (b.evaluation?.totalScore ?? 0) - (a.evaluation?.totalScore ?? 0);
        }
        if (completedSort === 'lowest') {
          return (a.evaluation?.totalScore ?? 0) - (b.evaluation?.totalScore ?? 0);
        }
        if (completedSort === 'team_code') {
          return a.teamCode.localeCompare(b.teamCode);
        }
        return (b.evaluation?.submittedAt ?? b.evaluation?.updatedAt ?? '').localeCompare(
          a.evaluation?.submittedAt ?? a.evaluation?.updatedAt ?? '',
        );
      });
  }, [completedTeams, completedSearch, completedRoom, completedSort]);

  const totalCompletedPages = Math.max(1, Math.ceil(filteredCompleted.length / PAGE_SIZE));
  const pagedCompleted = useMemo(
    () =>
      filteredCompleted.slice(
        (completedPage - 1) * PAGE_SIZE,
        completedPage * PAGE_SIZE,
      ),
    [filteredCompleted, completedPage],
  );

  useEffect(() => {
    setCompletedPage(1);
  }, [completedSearch, completedRoom, completedSort]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading assigned projects">
        <div className="navy-card rounded-[var(--radius-card)] p-5 sm:p-6 space-y-3">
          <Skeleton className="h-6 w-64 max-w-full" rounded="sm" />
          <Skeleton className="h-4 w-96 max-w-full" rounded="xs" />
        </div>
        <SkeletonStatGrid count={4} />
        <SkeletonCardGrid count={4} columnsClass="grid-cols-1 md:grid-cols-2" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-xl mx-auto py-8 space-y-4">
        <Alert variant="error">
          <strong className="block font-semibold">Unable to Load Evaluation Workspace</strong>
          {loadError}
        </Alert>
        <Button variant="primary" size="md" onClick={() => void load()}>
          Retry Loading
        </Button>
      </div>
    );
  }

  if (!judge || judge.isActive === false) {
    return (
      <EmptyState
        icon={<AlertCircle className="w-8 h-8 theme-accent-text" />}
        title="Judge Profile Unavailable"
        description="Your judge profile is disabled or has not been configured by the administrator yet."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div id="jdg-overview" className="space-y-6">
          {/* Header Banner */}
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="type-overline">Judging Panel · {evaluationConfig.roundName}</p>
                <div className="flex flex-wrap items-center gap-2.5 mt-1">
                  <h1 className="type-heading-lg">{judge.fullName}</h1>
                  <Badge variant="accent">{judge.expertise || judge.specialization}</Badge>
                  {(judge.subjectExpertise ?? []).slice(0, 6).map((sc) => (
                    <Badge key={sc} variant="info" className="font-mono">
                      {sc}
                    </Badge>
                  ))}
                </div>
                <p className="type-body-sm mt-1">
                  {[judge.designation, judge.organization, judge.department]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RefreshIndicator active={refreshing} label="Syncing" />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={refreshing}
                  onClick={() => void load({ background: true })}
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  Refresh
                </Button>
                {teams.length > 0 && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      navigateTab(
                        'evaluate',
                        nextToEvaluate ? nextToEvaluate.id : teams[0]?.id ?? null,
                      )
                    }
                  >
                    {draftTeams.length > 0
                      ? 'Resume Draft'
                      : completedTeams.length > 0 && pendingTeams.length > 0
                        ? 'Continue Evaluation'
                        : pendingTeams.length > 0
                          ? 'Start Evaluation'
                          : 'Open Evaluate Workspace'}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>

            {/* Assigned Rooms Display (Room numbers & academic cohorts) */}
            <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-[var(--border-default)]">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Assigned Rooms:
              </span>
              {roomOptions.length === 0 ? (
                <Badge variant="neutral">No room assigned</Badge>
              ) : (
                roomOptions.map((r) => {
                  const rmMeta = roomSummary.find((x) => x.roomNo === r);
                  const cohortHint = [
                    rmMeta?.department,
                    rmMeta?.semester ? `Sem ${rmMeta.semester}` : '',
                    rmMeta?.subjectCode,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <Badge key={r} variant="accent">
                      <MapPin className="w-3 h-3" aria-hidden="true" />
                      Room {r}
                      {cohortHint ? ` (${cohortHint})` : ''}
                    </Badge>
                  );
                })
              )}
              {assignedSubjects.length > 0 && (
                <>
                  <span className="text-xs font-semibold text-[var(--text-secondary)] ml-2">
                    Subjects:
                  </span>
                  {assignedSubjects.map((s) => (
                    <Badge key={s.subjectCode} variant="neutral">
                      {s.subjectCode} ({s.count})
                    </Badge>
                  ))}
                </>
              )}
            </div>
          </Card>

          {/* 5 Operational KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            <Card padding="none" className="metric-card !min-h-[146px]">
              <p className="type-overline">Assigned Rooms</p>
              <div className="mt-auto pt-3 space-y-1">
                <p className="text-3xl font-extrabold font-mono text-[#FFFFFF] tabular-nums">
                  <AnimatedNumber value={roomOptions.length} />
                </p>
                <p className="text-sm text-[#B0BDD1] truncate">
                  {roomOptions.length > 0 ? roomOptions.join(', ') : 'None assigned'}
                </p>
              </div>
            </Card>
            <Card padding="none" className="metric-card !min-h-[146px]">
              <p className="type-overline">Assigned Teams</p>
              <div className="mt-auto pt-3 space-y-1">
                <p className="text-3xl font-extrabold font-mono text-[#FFFFFF] tabular-nums">
                  <AnimatedNumber value={teams.length} />
                </p>
                <p className="text-sm text-[#B0BDD1]">
                  Auto-synced from room allocation
                </p>
              </div>
            </Card>
            <Card padding="none" className="metric-card !min-h-[146px]">
              <p className="type-overline">Completed Evaluations</p>
              <div className="mt-auto pt-3 space-y-1">
                <p className="text-3xl font-extrabold font-mono text-[var(--status-success-text)] tabular-nums">
                  <AnimatedNumber value={completedTeams.length} />
                </p>
                <p className="text-sm text-[#B0BDD1]">
                  Official locked submissions
                </p>
              </div>
            </Card>
            <Card padding="none" className="metric-card !min-h-[146px]">
              <p className="type-overline">Pending Evaluations</p>
              <div className="mt-auto pt-3 space-y-1">
                <p className="text-3xl font-extrabold font-mono text-[var(--status-warning-text)] tabular-nums">
                  <AnimatedNumber value={pendingTeams.length} />
                </p>
                <p className="text-sm text-[#B0BDD1]">
                  {draftTeams.length} saved as draft
                </p>
              </div>
            </Card>
            <Card padding="none" className="sm:col-span-2 lg:col-span-1 metric-card !min-h-[146px]">
              <p className="type-overline">Progress</p>
              <div className="mt-auto pt-3 space-y-2">
                <p className="text-3xl font-extrabold font-mono text-[#FFD447] tabular-nums">
                  {progressPct}%
                </p>
                <ProgressBar value={completedTeams.length} max={Math.max(1, teams.length)} />
              </div>
            </Card>
          </div>

          {/* Quick Actions & Room Snapshot */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="type-heading-sm">Assigned Rooms &amp; Team Queue</h2>
                  <p className="type-body-sm">
                    Teams placed into your assigned rooms appear automatically below.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigateTab('evaluate')}
                >
                  Open Evaluate
                </Button>
              </div>

              {teams.length === 0 ? (
                <EmptyState
                  icon={<Users className="w-7 h-7 theme-accent-text" />}
                  title="No Teams in Assigned Rooms Yet"
                  description="Once the administrator places teams into your assigned room(s), they will appear here automatically."
                />
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {teams.slice(0, 12).map((t) => {
                    const isDone =
                      t.evaluation !== null &&
                      (t.evaluation.status === 'submitted' || !t.evaluation.status);
                    const isDraft = t.evaluation?.status === 'draft';
                    return (
                      <div
                        key={t.id}
                        className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold theme-accent-text">
                              {t.teamCode}
                            </span>
                            <span className="text-xs text-[var(--text-muted)]">
                              · Room {t.roomNo || 'Unassigned'}
                              {t.semester ? ` · Sem ${t.semester}` : ''}
                              {t.subjectCode || t.subject ? ` · ${t.subjectCode || t.subject}` : ''}
                            </span>
                            <Badge
                              variant={
                                isDone ? 'success' : isDraft ? 'accent' : 'neutral'
                              }
                            >
                              {isDone ? 'Completed' : isDraft ? 'Draft' : 'Pending'}
                            </Badge>
                          </div>
                          <p className="text-sm font-semibold text-[var(--text-heading)] truncate mt-0.5">
                            {t.projectTitle}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] truncate">
                            {t.teamName} · Lead: {t.leaderName || '—'}
                          </p>
                        </div>
                        <Button
                          variant={isDone ? 'secondary' : 'primary'}
                          size="sm"
                          onClick={() => navigateTab('evaluate', t.id)}
                        >
                          {isDone ? 'View' : isDraft ? 'Resume' : 'Evaluate'}
                        </Button>
                      </div>
                    );
                  })}
                  {teams.length > 12 && (
                    <div className="pt-2 text-center">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigateTab('evaluate')}
                      >
                        View all {teams.length} teams in Evaluate Workspace
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5">
              <h2 className="type-heading-sm mb-3">Quick Workflow Actions</h2>
              <div className="space-y-2.5">
                {nextToEvaluate && (
                  <button
                    type="button"
                    onClick={() => navigateTab('evaluate', nextToEvaluate.id)}
                    className="solid-button w-full p-3.5 rounded-[var(--radius-sm)] text-left flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-heading)]">
                        {nextToEvaluate.evaluation?.status === 'draft'
                          ? `Resume Draft: ${nextToEvaluate.teamCode}`
                          : `Evaluate Next Team: ${nextToEvaluate.teamCode}`}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                        {nextToEvaluate.projectTitle}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 theme-accent-text shrink-0" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigateTab('drafts')}
                  className="glass-button w-full p-3.5 rounded-[var(--radius-sm)] text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-heading)]">
                      Saved Drafts ({draftTeams.length})
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Continue unfinished team scores
                    </p>
                  </div>
                  <FileEdit className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => navigateTab('completed')}
                  className="glass-button w-full p-3.5 rounded-[var(--radius-sm)] text-left flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-heading)]">
                      Completed Evaluations ({completedTeams.length})
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Inspect locked marks and submission timestamps
                    </p>
                  </div>
                  <CheckCircle2 className="w-4 h-4 text-[var(--status-success-text)] shrink-0" aria-hidden="true" />
                </button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* EVALUATE TEAMS TAB */}
      {activeTab === 'evaluate' && (
        <JudgeEvaluateWorkspace
          judge={judge}
          criteria={criteria}
          evaluationConfig={evaluationConfig}
          teams={teams}
          requestedTeamId={requestedTeamId}
          pendingNavigationTab={pendingNavigationTab}
          onClearRequestedTeam={onClearRequestedTeam}
          onClearPendingNavigation={onClearPendingNavigation}
          onConfirmLeaveToTab={(tab) => onForceNavigate?.(tab as JudgeTab)}
          onRegisterLeaveGuard={(guard) =>
            onRegisterLeaveGuard?.(guard as ((targetTab: JudgeTab) => boolean) | null)
          }
          onEvaluationUpdated={handleEvaluationUpdated}
          onViewCompleted={() => navigateTab('completed')}
          onToast={onToastRef.current}
        />
      )}

      {/* SAVED DRAFTS TAB */}
      {activeTab === 'drafts' && (
        <div id="jdg-drafts" className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="type-heading-md">Saved Evaluation Drafts</h1>
                <p className="type-body-sm">
                  Drafts are excluded from official Admin rankings until finalized and submitted.
                </p>
              </div>
              <Badge variant="accent">
                {draftTeams.length} Draft{draftTeams.length === 1 ? '' : 's'}
              </Badge>
            </div>
          </Card>

          {draftTeams.length === 0 ? (
            <EmptyState
              icon={<FileEdit className="w-8 h-8 theme-accent-text" />}
              title="No Saved Drafts"
              description="When you save partial scores in Evaluate Teams, your drafts appear here so you can resume anytime."
              actionLabel={teams.length > 0 ? 'Go to Evaluate Teams' : undefined}
              onAction={teams.length > 0 ? () => navigateTab('evaluate') : undefined}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {draftTeams.map((t) => {
                const filledCount = Object.keys(t.evaluation?.scores ?? {}).length;
                return (
                  <Card key={t.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="neutral">
                          <span className="font-mono">{t.teamCode}</span>
                        </Badge>
                        {t.roomNo && (
                          <Badge variant="accent">
                            <MapPin className="w-3 h-3" aria-hidden="true" />
                            Room {t.roomNo}
                          </Badge>
                        )}
                      </div>
                      <Badge variant="accent">Draft</Badge>
                    </div>
                    <h2 className="type-heading-sm">{t.projectTitle}</h2>
                    <p className="type-body-sm mt-0.5">
                      {t.teamName} · Lead: {t.leaderName || '—'}
                    </p>
                    <div className="mt-3 p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="text-[var(--text-secondary)]">
                          Partial Score:{' '}
                          <strong className="font-mono text-[var(--text-heading)]">
                            {t.evaluation?.totalScore ?? 0} / {t.evaluation?.maxTotal ?? 0}
                          </strong>
                        </p>
                        <p className="text-[var(--text-muted)] mt-0.5">
                          {filledCount} of {criteria.filter((c) => c.isActive !== false).length} criteria entered · Updated{' '}
                          {formatDateTime(t.evaluation?.updatedAt)}
                        </p>
                      </div>
                    </div>
                    {t.evaluation?.reopenedReason && (
                      <p className="text-xs text-[var(--status-warning-text)] mt-2">
                        Reopened by Admin: {t.evaluation.reopenedReason}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-[var(--border-default)]">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteDraftTeam(t)}
                      >
                        <Trash2 className="w-4 h-4 text-[var(--status-danger-text)]" aria-hidden="true" />
                        Delete Draft
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => navigateTab('evaluate', t.id)}
                      >
                        Resume Draft
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* COMPLETED EVALUATIONS TAB */}
      {activeTab === 'completed' && (
        <div id="jdg-completed" className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h1 className="type-heading-md">Completed Evaluations</h1>
                <p className="type-body-sm">
                  Official locked evaluations submitted for your assigned rooms.
                </p>
              </div>
              <Badge variant="success">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                {completedTeams.length} Submitted
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <SearchInput
                  value={completedSearch}
                  onChange={setCompletedSearch}
                  placeholder="Search completed team, code, project..."
                  ariaLabel="Search completed evaluations"
                />
              </div>
              <div>
                <select
                  aria-label="Filter completed evaluations by room"
                  value={completedRoom}
                  onChange={(e) => setCompletedRoom(e.target.value)}
                  className={`${selectClass} w-full`}
                >
                  <option value="ALL">All Rooms</option>
                  {roomOptions.map((r) => (
                    <option key={r} value={r}>
                      Room {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <select
                  aria-label="Sort completed evaluations"
                  value={completedSort}
                  onChange={(e) => setCompletedSort(e.target.value as CompletedSort)}
                  className={`${selectClass} w-full`}
                >
                  <option value="newest">Newest Submitted</option>
                  <option value="highest">Highest Score</option>
                  <option value="lowest">Lowest Score</option>
                  <option value="team_code">Team Code (A–Z)</option>
                </select>
              </div>
            </div>
          </Card>

          {filteredCompleted.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="w-8 h-8 theme-accent-text" />}
              title={
                completedTeams.length === 0
                  ? 'No Completed Evaluations Yet'
                  : 'No Matching Completed Evaluations'
              }
              description={
                completedTeams.length === 0
                  ? 'Submit evaluations in Evaluate Teams to view your official records here.'
                  : 'Try adjusting your search query or room filter.'
              }
            />
          ) : (
            <Card padding="none">
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-base min-w-[780px]">
                  <thead className="table-head">
                    <tr className="text-left">
                      <th className="py-4 px-5 font-semibold">Team</th>
                      <th className="py-4 px-5 font-semibold">Project Title</th>
                      <th className="py-4 px-5 font-semibold">Room</th>
                      <th className="py-4 px-5 font-semibold text-right">Score</th>
                      <th className="py-4 px-5 font-semibold">Submitted</th>
                      <th className="py-4 px-5 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedCompleted.map((t) => {
                      const ev = t.evaluation!;
                      const pct =
                        ev.maxTotal > 0
                          ? Math.round((ev.totalScore / ev.maxTotal) * 100)
                          : 0;
                      return (
                        <tr key={t.id} className="table-row">
                          <td className="py-4 px-5 whitespace-nowrap">
                            <p className="font-mono text-xs font-semibold theme-accent-text">
                              {t.teamCode}
                            </p>
                            <p className="font-medium text-[var(--text-heading)]">{t.teamName}</p>
                          </td>
                          <td className="py-4 px-5 text-[var(--text-primary)] max-w-xs truncate">
                            {t.projectTitle}
                          </td>
                          <td className="py-4 px-5 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap">
                            {t.roomNo || 'Unassigned'}
                          </td>
                          <td className="py-4 px-5 text-right font-mono font-semibold text-[var(--text-heading)] tabular-nums whitespace-nowrap">
                            {ev.totalScore} / {ev.maxTotal}
                            <span className="text-xs text-[var(--text-muted)] ml-1.5">({pct}%)</span>
                          </td>
                          <td className="py-4 px-5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                              {formatDateTime(ev.submittedAt || ev.updatedAt)}
                            </span>
                          </td>
                          <td className="py-4 px-5 text-right whitespace-nowrap">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setViewingTeam(t)}
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              View Evaluation
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Completed Cards */}
              <div className="md:hidden divide-y divide-[var(--border-subtle)]">
                {pagedCompleted.map((t) => {
                  const ev = t.evaluation!;
                  const pct =
                    ev.maxTotal > 0 ? Math.round((ev.totalScore / ev.maxTotal) * 100) : 0;
                  return (
                    <div key={t.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold theme-accent-text">
                              {t.teamCode}
                            </span>
                            <Badge variant="neutral" className="font-mono">
                              Room {t.roomNo || 'Unassigned'}
                            </Badge>
                          </div>
                          <p className="text-sm font-semibold text-[var(--text-heading)] mt-1 break-words">
                            {t.teamName}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] break-words">
                            {t.projectTitle}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-base font-bold text-[#FFD447] tabular-nums">
                            {ev.totalScore}/{ev.maxTotal}
                          </p>
                          <p className="text-xs font-mono text-[var(--text-muted)]">{pct}%</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {formatDateTime(ev.submittedAt || ev.updatedAt)}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setViewingTeam(t)}
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          View Evaluation
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {totalCompletedPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--border-default)] text-xs text-[var(--text-secondary)]">
                  <span>
                    Page {completedPage} of {totalCompletedPages} ({filteredCompleted.length} results)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={completedPage <= 1}
                      onClick={() => setCompletedPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={completedPage >= totalCompletedPages}
                      onClick={() => setCompletedPage((p) => Math.min(totalCompletedPages, p + 1))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* PROFILE TAB */}
      {activeTab === 'profile' && (
        <div id="jdg-profile" className="space-y-5 max-w-3xl">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-default)]">
              <div>
                <p className="type-overline">Registered Judge Account</p>
                <h1 className="type-heading-md mt-1">{judge.fullName}</h1>
                <p className="type-body-sm mt-0.5">
                  {judge.designation ? `${judge.designation} · ` : ''}
                  {judge.organization}
                </p>
              </div>
              <Badge variant="success">
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Active Evaluator
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 text-sm">
              <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                  Registered Email
                </p>
                <p className="font-medium text-[var(--text-heading)] mt-1">{judge.email}</p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                  Phone
                </p>
                <p className="font-medium text-[var(--text-heading)] mt-1">
                  {judge.phone || 'Not provided'}
                </p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                  Department
                </p>
                <p className="font-medium text-[var(--text-heading)] mt-1">
                  {judge.department || 'General'}
                </p>
              </div>
              <div className="p-3.5 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 theme-accent-text" aria-hidden="true" />
                  Expertise
                </p>
                <p className="font-medium text-[var(--text-heading)] mt-1">
                  {judge.expertise || judge.specialization}
                </p>
                {(judge.subjectExpertise?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {judge.subjectExpertise?.map((sc) => (
                      <Badge key={sc} variant="info" className="font-mono">
                        {sc}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 mt-4 border-t border-[var(--border-default)]">
              <p className="type-overline mb-2">Assigned Expo Rooms ({roomOptions.length})</p>
              <div className="flex flex-wrap gap-2">
                {roomOptions.length === 0 ? (
                  <Badge variant="neutral">No rooms assigned</Badge>
                ) : (
                  roomOptions.map((r) => (
                    <Badge key={r} variant="accent">
                      <MapPin className="w-3 h-3" aria-hidden="true" />
                      Room {r}
                    </Badge>
                  ))
                )}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Read-Only Submitted Evaluation Detail Modal */}
      <EvaluationDetailModal
        team={viewingTeam}
        criteria={criteria}
        onClose={() => setViewingTeam(null)}
      />

      {/* Delete Draft Confirmation Modal */}
      <Modal
        open={Boolean(deleteDraftTeam)}
        onClose={() => !deletingDraft && setDeleteDraftTeam(null)}
        title="Delete Saved Draft?"
        subtitle={
          deleteDraftTeam
            ? `${deleteDraftTeam.teamCode} — ${deleteDraftTeam.teamName}`
            : undefined
        }
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            This permanently discards your saved draft marks and remarks for{' '}
            <strong className="text-[var(--text-heading)]">
              {deleteDraftTeam?.projectTitle}
            </strong>
            . You can still start a fresh evaluation afterward.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={deletingDraft}
              onClick={() => setDeleteDraftTeam(null)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={deletingDraft}
              onClick={() => void handleDeleteDraft()}
            >
              {deletingDraft ? 'Deleting...' : 'Delete Draft'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
