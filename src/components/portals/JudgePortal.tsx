import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardEdit,
  Clock,
  MapPin,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { EvaluationCriterion, Judge } from '../../shared/types.ts';
import {
  Alert,
  AnimatedNumber,
  Badge,
  Button,
  Card,
  EmptyState,
  ProgressBar,
  SearchInput,
  TabGroup,
  selectClass,
} from '../ui/Primitives.tsx';
import {
  RefreshIndicator,
  Skeleton,
  SkeletonCardGrid,
  SkeletonStatGrid,
} from '../ui/loaders/index.ts';
import { calcEvaluationProgress, usePortalFocusSync } from './portalUtils.ts';
import { EvaluationDialog, type AllocatedTeam } from './judge/EvaluationDialog.tsx';

type StatusFilter = 'all' | 'pending' | 'evaluated';
type SortOption = 'pending_first' | 'team_code' | 'project_title' | 'room_no';

export const JudgePortal: React.FC<{
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ onToast }) => {
  const [judge, setJudge] = useState<Judge | null>(null);
  const [criteria, setCriteria] = useState<EvaluationCriterion[]>([]);
  const [teams, setTeams] = useState<AllocatedTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters & sorting (preserved across evaluation saves)
  const [searchQuery, setSearchQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('pending_first');

  // Active evaluation dialog state
  const [activeTeam, setActiveTeam] = useState<AllocatedTeam | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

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
        criteria: EvaluationCriterion[];
        teams: AllocatedTeam[];
      }>('/api/judge/teams', { signal: controller.signal });
      if (controller.signal.aborted) return;
      setJudge(res.judge);
      setCriteria(res.criteria);
      setTeams(res.teams);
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
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [load]);

  usePortalFocusSync(() => void load({ silent: true }), !activeTeam && !saving);

  const handleSaveEvaluation = async (payload: {
    teamId: string;
    scores: Record<string, number>;
    comments: string;
  }) => {
    if (saving) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await apiFetch('/api/judge/evaluations', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const teamName = activeTeam?.teamName ?? 'project';
      const wasEdit = Boolean(activeTeam?.evaluation);
      onToast(
        'success',
        wasEdit ? `Updated evaluation for ${teamName}.` : `Submitted evaluation for ${teamName}.`,
      );
      setActiveTeam(null);
      await load({ background: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save evaluation.';
      setSubmitError(msg);
      onToast('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const evaluatedCount = useMemo(() => teams.filter((t) => Boolean(t.evaluation)).length, [teams]);
  const pendingCount = Math.max(0, teams.length - evaluatedCount);
  const progressPct = calcEvaluationProgress(evaluatedCount, teams.length);

  const roomSummaries = useMemo(() => {
    const roomsList = judge?.assignedRooms ?? [];
    return roomsList.map((roomNo) => {
      const inRoom = teams.filter(
        (t) => t.roomNo.trim().toUpperCase() === roomNo.trim().toUpperCase(),
      );
      const done = inRoom.filter((t) => Boolean(t.evaluation)).length;
      return {
        roomNo,
        total: inRoom.length,
        evaluated: done,
        remaining: Math.max(0, inRoom.length - done),
      };
    });
  }, [judge, teams]);

  const hasActiveFilter =
    Boolean(searchQuery.trim()) || roomFilter !== 'ALL' || statusFilter !== 'all';

  const visibleTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = teams.filter((t) => {
      if (roomFilter !== 'ALL' && t.roomNo.trim().toUpperCase() !== roomFilter.toUpperCase()) {
        return false;
      }
      if (statusFilter === 'pending' && t.evaluation) return false;
      if (statusFilter === 'evaluated' && !t.evaluation) return false;
      if (!q) return true;
      return (
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q) ||
        t.department.toLowerCase().includes(q) ||
        t.roomNo.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'pending_first') {
        const aDone = a.evaluation ? 1 : 0;
        const bDone = b.evaluation ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return a.teamCode.localeCompare(b.teamCode);
      }
      if (sortBy === 'team_code') return a.teamCode.localeCompare(b.teamCode);
      if (sortBy === 'project_title') return a.projectTitle.localeCompare(b.projectTitle);
      return (a.roomNo || '').localeCompare(b.roomNo || '');
    });
  }, [teams, roomFilter, statusFilter, searchQuery, sortBy]);

  const resetFilters = () => {
    setSearchQuery('');
    setRoomFilter('ALL');
    setStatusFilter('all');
  };

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading evaluation workspace">
        <div className="space-y-2" aria-hidden="true">
          <Skeleton className="h-7 w-56" rounded="sm" />
          <Skeleton className="h-4 w-72 max-w-full" rounded="xs" />
        </div>
        <SkeletonStatGrid count={3} columnsClass="grid-cols-1 sm:grid-cols-3" showProgress />
        <SkeletonCardGrid count={4} />
      </div>
    );
  }

  if (loadError) {
    return (
      <Card padding="lg" className="py-12 text-center space-y-4">
        <AlertCircle className="w-9 h-9 text-[var(--status-danger-text)] mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="type-section-title">Unable to load evaluation workspace</h2>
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

  return (
    <div className="space-y-7">
      {/* 01. Workspace Intro */}
      <div id="jdg-overview" className="scroll-mt-24 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="type-page-title">Evaluation Workspace</h1>
          <p className="type-body-sm mt-0.5">
            Review assigned projects and submit evaluations.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={refreshing}
          onClick={() => void load({ background: true })}
        >
          <RefreshIndicator active={refreshing} />
          {refreshing ? 'Updating...' : 'Refresh'}
        </Button>
      </div>

      {/* 02. Judge Information & Evaluation Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card padding="md" className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold theme-accent-text">Judge Panel</p>
              <h2 className="text-lg sm:text-xl font-bold text-[var(--text-primary)] mt-0.5">
                {judge?.fullName || 'Judge'}
              </h2>
              {(judge?.organization || judge?.specialization) && (
                <p className="type-caption mt-0.5">
                  {[judge.organization, judge.specialization].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            <Badge variant="neutral" className="font-mono tabular-nums">
              {judge?.assignedRooms.length ?? 0} room(s)
            </Badge>
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
            <span className="type-caption">Assigned Rooms:</span>
            {judge?.assignedRooms.length ? (
              judge.assignedRooms.map((rm) => (
                <Badge key={rm} variant="accent" className="font-mono">
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  {rm}
                </Badge>
              ))
            ) : (
              <span className="text-xs text-[var(--text-subtle)]">None assigned yet</span>
            )}
          </div>
        </Card>

        <Card padding="md" className="lg:col-span-5 flex flex-col justify-between gap-3">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="type-caption">Assigned</p>
              <p className="type-stat text-2xl mt-0.5">
                <AnimatedNumber value={teams.length} durationMs={300} />
              </p>
            </div>
            <div>
              <p className="type-caption">Evaluated</p>
              <p className="type-stat text-2xl theme-accent-text mt-0.5">
                <AnimatedNumber value={evaluatedCount} durationMs={300} />
              </p>
            </div>
            <div>
              <p className="type-caption">Pending</p>
              <p className="type-stat text-2xl mt-0.5">
                <AnimatedNumber value={pendingCount} durationMs={300} />
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)]">Evaluation Progress</span>
              <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                <AnimatedNumber value={progressPct} suffix="%" durationMs={300} />
              </span>
            </div>
            <ProgressBar
              value={evaluatedCount}
              max={teams.length}
              label="Assigned project evaluation progress"
            />
          </div>
        </Card>
      </div>

      {/* Restrained completion notice */}
      {teams.length > 0 && evaluatedCount === teams.length && (
        <Alert variant="success">
          All assigned projects have been evaluated. You can still review or edit any saved
          evaluation below.
        </Alert>
      )}

      {/* 03. Room Filters, Search, Status & Sort */}
      {teams.length > 0 && (
        <Card padding="sm" className="space-y-3">
          {roomSummaries.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <button
                type="button"
                aria-pressed={roomFilter === 'ALL'}
                onClick={() => setRoomFilter('ALL')}
                className={`min-h-[34px] px-3 py-1 rounded-[var(--radius-sm)] text-xs font-medium border transition-colors cursor-pointer ${
                  roomFilter === 'ALL'
                    ? 'theme-accent-soft border'
                    : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                All Assigned Rooms ({teams.length})
              </button>
              {roomSummaries.map((rs) => {
                const active = roomFilter.toUpperCase() === rs.roomNo.toUpperCase();
                return (
                  <button
                    key={rs.roomNo}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRoomFilter(rs.roomNo)}
                    className={`min-h-[34px] px-3 py-1 rounded-[var(--radius-sm)] text-xs font-mono border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                      active
                        ? 'theme-accent-soft border'
                        : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>Room {rs.roomNo}</span>
                    <span className="text-[11px] opacity-80 tabular-nums">
                      ({rs.evaluated}/{rs.total})
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search team, ID, or project…"
                ariaLabel="Search assigned projects"
                className="w-full sm:w-64"
              />
              <TabGroup
                ariaLabel="Filter by evaluation status"
                activeId={statusFilter}
                onChange={(id) => setStatusFilter(id as StatusFilter)}
                tabs={[
                  { id: 'all', label: `All (${teams.length})` },
                  { id: 'pending', label: `Pending (${pendingCount})` },
                  { id: 'evaluated', label: `Evaluated (${evaluatedCount})` },
                ]}
              />
            </div>

            <div className="flex items-center justify-between md:justify-end gap-2.5 shrink-0">
              <span className="type-caption tabular-nums">
                {visibleTeams.length} of {teams.length}
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort projects"
                className={`${selectClass} min-h-[38px] px-2.5`}
              >
                <option value="pending_first">Sort: Pending First</option>
                <option value="team_code">Sort: Team ID</option>
                <option value="project_title">Sort: Project Name</option>
                <option value="room_no">Sort: Room Number</option>
              </select>
              {hasActiveFilter && (
                <Button size="sm" variant="ghost" onClick={resetFilters}>
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* 04. Assigned Projects Grid */}
      <div id="jdg-projects" className="scroll-mt-24">
        {teams.length === 0 ? (
        <EmptyState
          title="No teams allocated to your panel yet"
          description={
            judge?.assignedRooms.length
              ? 'No teams are currently assigned to your allocated room(s). Check back once the Admin completes room assignments.'
              : 'No rooms or teams are assigned to your judge profile yet. Contact the Admin to assign your rooms.'
          }
        />
      ) : visibleTeams.length === 0 ? (
        <EmptyState
          title="No matching projects"
          description="No assigned projects match your active search or filters."
          actionLabel="Reset Filters"
          onAction={resetFilters}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleTeams.map((t) => {
            const isScored = Boolean(t.evaluation);
            return (
              <Card key={t.id} padding="md" interactive className="flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono theme-accent-text font-semibold">{t.teamCode}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant={isScored ? 'success' : 'warning'}>
                        {isScored ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                            Evaluated
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            Pending
                          </>
                        )}
                      </Badge>
                      <span className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)] whitespace-nowrap">
                        <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Room {t.roomNo || 'N/A'}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-base sm:text-lg font-semibold text-[var(--text-primary)] leading-snug break-words">
                      {t.projectTitle}
                    </h3>
                    <p className="text-xs font-medium text-[var(--text-secondary)] mt-0.5">
                      Team: {t.teamName}
                    </p>
                  </div>

                  {t.projectDescription && (
                    <p className="type-caption line-clamp-2">{t.projectDescription}</p>
                  )}

                  <div className="pt-1 space-y-0.5 text-xs text-[var(--text-subtle)]">
                    <p>
                      {t.department} · Sec {t.section} · {t.subject}
                    </p>
                    <p className="tabular-nums">
                      Leader: {t.leaderName || '—'} · Members: {t.memberCount} ({t.presentCount}{' '}
                      present)
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-[var(--text-subtle)]">Your Score</p>
                    <p className="type-stat text-lg">
                      {t.evaluation ? `${t.evaluation.totalScore} / ${t.evaluation.maxTotal}` : 'Not scored'}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={isScored ? 'secondary' : 'primary'}
                    onClick={() => {
                      setSubmitError(null);
                      setActiveTeam(t);
                    }}
                    className="min-h-[38px]"
                  >
                    {isScored ? (
                      <ClipboardEdit className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {isScored ? 'Edit Evaluation' : 'Evaluate Project'}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      </div>

      {/* Evaluation Scoring Dialog */}
      <EvaluationDialog
        team={activeTeam}
        criteria={criteria}
        saving={saving}
        submitError={submitError}
        onClose={() => {
          setSubmitError(null);
          setActiveTeam(null);
        }}
        onSubmit={handleSaveEvaluation}
      />
    </div>
  );
};
