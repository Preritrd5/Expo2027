import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  FileEdit,
  Lock,
  MapPin,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import type { EvaluationConfig, EvaluationCriterion, Judge } from '../../../shared/types.ts';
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
  TabGroup,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';
import { CubeLoader } from '../../ui/loaders/index.ts';
import { computeLiveEvaluationSummary, formatDateTime } from '../portalUtils.ts';
import type { AllocatedTeam } from './EvaluationDialog.tsx';

type EvaluateFilter = 'all' | 'pending' | 'draft' | 'completed';
type DraftSyncState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

function getTeamEvalState(team: AllocatedTeam): 'pending' | 'draft' | 'completed' {
  if (team.evaluation?.status === 'submitted' || (team.evaluation && !team.evaluation.status)) {
    return 'completed';
  }
  if (team.evaluation?.status === 'draft' || team.evaluation?.status === 'reopened') {
    return 'draft';
  }
  return 'pending';
}

function buildInitialScores(
  criteria: EvaluationCriterion[],
  team: AllocatedTeam | null,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const c of criteria) {
    const val = team?.evaluation?.scores?.[c.id];
    next[c.id] = val !== undefined ? String(val) : '';
  }
  return next;
}

export interface JudgeEvaluateWorkspaceProps {
  judge: Judge;
  criteria: EvaluationCriterion[];
  evaluationConfig: EvaluationConfig;
  teams: AllocatedTeam[];
  requestedTeamId: string | null;
  pendingNavigationTab: string | null;
  onClearRequestedTeam: () => void;
  onClearPendingNavigation: () => void;
  onConfirmLeaveToTab: (tab: string) => void;
  onRegisterLeaveGuard: (guard: ((targetTab: string) => boolean) | null) => void;
  onEvaluationUpdated: (teamId: string, ev: AllocatedTeam['evaluation']) => void;
  onViewCompleted: () => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export const JudgeEvaluateWorkspace: React.FC<JudgeEvaluateWorkspaceProps> = ({
  judge,
  criteria,
  evaluationConfig,
  teams,
  requestedTeamId,
  pendingNavigationTab,
  onClearRequestedTeam,
  onClearPendingNavigation,
  onConfirmLeaveToTab,
  onRegisterLeaveGuard,
  onEvaluationUpdated,
  onViewCompleted,
  onToast,
}) => {
  const sortedCriteria = useMemo(
    () =>
      [...criteria]
        .filter((c) => c.isActive !== false)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [criteria],
  );

  // Build ordered room list from judge.assignedRooms and teams' canonical roomNo
  const roomsList = useMemo(() => {
    const set = new Set<string>();
    for (const r of judge.assignedRooms) {
      const clean = r.trim().toUpperCase();
      if (clean && !/^RM_/i.test(clean)) set.add(clean);
    }
    for (const t of teams) {
      const clean = (t.roomNo || '').trim().toUpperCase();
      if (clean && !/^RM_/i.test(clean)) set.add(clean);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [judge.assignedRooms, teams]);

  const [selectedRoom, setSelectedRoom] = useState<string>('ALL');
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<EvaluateFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);

  // Selected team ID
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [justSubmittedTeamId, setJustSubmittedTeamId] = useState<string | null>(null);

  // Form state
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [comments, setComments] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [initialSnapshot, setInitialSnapshot] = useState<{
    scores: Record<string, string>;
    comments: string;
    suggestions: string;
  }>({ scores: {}, comments: '', suggestions: '' });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Save/Submit/Modal state
  const [draftSyncState, setDraftSyncState] = useState<DraftSyncState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [draftErrorMsg, setDraftErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [teamDetailsOpen, setTeamDetailsOpen] = useState(false);
  const [pendingSwitchAction, setPendingSwitchAction] = useState<
    | { type: 'team'; teamId: string }
    | { type: 'room'; room: string }
    | { type: 'tab'; tab: string }
    | null
  >(null);

  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);

  // Sync single-room auto-selection when room count is 1
  useEffect(() => {
    if (roomsList.length === 1) {
      setSelectedRoom(roomsList[0]);
    } else if (roomsList.length > 1 && selectedRoom !== 'ALL' && !roomsList.includes(selectedRoom)) {
      setSelectedRoom('ALL');
    }
  }, [roomsList, selectedRoom]);

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) {
      const code = (t.subjectCode || t.subject || '').trim();
      if (code) map.set(code, t.subject || code);
    }
    return Array.from(map.entries()).map(([code, name]) => ({ code, name }));
  }, [teams]);

  // Filter teams by room, subject, status, search
  const roomTeams = useMemo(() => {
    return teams.filter((t) => {
      if (selectedRoom !== 'ALL' && (t.roomNo || '').trim().toUpperCase() !== selectedRoom) {
        return false;
      }
      if (
        selectedSubject !== 'ALL' &&
        (t.subjectCode || t.subject || '').trim().toUpperCase() !== selectedSubject.toUpperCase()
      ) {
        return false;
      }
      return true;
    });
  }, [teams, selectedRoom, selectedSubject]);

  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roomTeams
      .filter((t) => {
        const st = getTeamEvalState(t);
        if (statusFilter !== 'all' && st !== statusFilter) return false;
        if (!q) return true;
        return (
          t.teamCode.toLowerCase().includes(q) ||
          t.teamName.toLowerCase().includes(q) ||
          t.projectTitle.toLowerCase().includes(q) ||
          t.department.toLowerCase().includes(q) ||
          (t.roomNo || '').toLowerCase().includes(q) ||
          (t.leaderName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.teamCode.localeCompare(b.teamCode));
  }, [roomTeams, statusFilter, searchQuery]);

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? null,
    [teams, selectedTeamId],
  );

  const activeTeamCriteria = useMemo(() => {
    if (selectedTeam?.criteria && selectedTeam.criteria.length > 0) {
      return [...selectedTeam.criteria]
        .filter((c) => c.isActive !== false)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return sortedCriteria;
  }, [selectedTeam, sortedCriteria]);

  const selectedEvalState = selectedTeam ? getTeamEvalState(selectedTeam) : 'pending';
  const isLockedSubmitted = selectedEvalState === 'completed';

  // Populate form ONLY when selectedTeamId switches (never on background team updates!)
  const loadedTeamKeyRef = useRef<string>('');
  useEffect(() => {
    if (!selectedTeam) {
      loadedTeamKeyRef.current = '';
      setDraftScores({});
      setComments('');
      setSuggestions('');
      setInitialSnapshot({ scores: {}, comments: '', suggestions: '' });
      setDraftSyncState('idle');
      setLastSavedAt(null);
      return;
    }
    const loadKey = `${selectedTeam.id}:${selectedTeam.evaluation?.updatedAt ?? 'none'}:${selectedTeam.evaluation?.status ?? 'none'}`;
    if (loadedTeamKeyRef.current === selectedTeam.id) {
      return;
    }
    loadedTeamKeyRef.current = loadKey ? selectedTeam.id : '';
    const initScores = buildInitialScores(activeTeamCriteria, selectedTeam);
    const initComments = selectedTeam.evaluation?.comments ?? '';
    const initSuggestions = selectedTeam.evaluation?.suggestions ?? '';
    setDraftScores(initScores);
    setComments(initComments);
    setSuggestions(initSuggestions);
    setInitialSnapshot({ scores: initScores, comments: initComments, suggestions: initSuggestions });
    setTouched({});
    setSubmittedOnce(false);
    setSubmitError(null);
    setDraftErrorMsg(null);
    setLastSavedAt(selectedTeam.evaluation?.updatedAt ?? null);
    setDraftSyncState(
      selectedTeam.evaluation?.status === 'draft' ||
        selectedTeam.evaluation?.status === 'reopened'
        ? 'saved'
        : 'idle',
    );
  }, [selectedTeam, activeTeamCriteria]);

  // Honor requestedTeamId (from Dashboard or Saved Drafts) or choose first pending/draft team
  useEffect(() => {
    if (requestedTeamId && teams.some((t) => t.id === requestedTeamId)) {
      const target = teams.find((t) => t.id === requestedTeamId)!;
      if (roomsList.length > 1 && target.roomNo) {
        setSelectedRoom('ALL');
      }
      setStatusFilter('all');
      loadedTeamKeyRef.current = '';
      setSelectedTeamId(requestedTeamId);
      setJustSubmittedTeamId(null);
      onClearRequestedTeam();
      return;
    }

    if (!selectedTeamId && filteredTeams.length > 0) {
      const firstActionable =
        filteredTeams.find((t) => getTeamEvalState(t) !== 'completed') ?? filteredTeams[0];
      loadedTeamKeyRef.current = '';
      setSelectedTeamId(firstActionable.id);
    }
  }, [requestedTeamId, teams, filteredTeams, selectedTeamId, roomsList.length, onClearRequestedTeam]);

  // Handle pending navigation from sidebar
  useEffect(() => {
    if (pendingNavigationTab) {
      setPendingSwitchAction({ type: 'tab', tab: pendingNavigationTab });
    }
  }, [pendingNavigationTab]);

  // Close searchable team dropdown on outside click
  useEffect(() => {
    if (!dropdownOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [dropdownOpen]);

  const summary = useMemo(
    () =>
      computeLiveEvaluationSummary(
        activeTeamCriteria,
        draftScores,
        evaluationConfig.allowDecimals,
      ),
    [activeTeamCriteria, draftScores, evaluationConfig.allowDecimals],
  );

  const isDirty = useMemo(() => {
    if (!selectedTeam || isLockedSubmitted) return false;
    if (comments !== initialSnapshot.comments) return true;
    if (suggestions !== initialSnapshot.suggestions) return true;
    return activeTeamCriteria.some(
      (c) => (draftScores[c.id] ?? '') !== (initialSnapshot.scores[c.id] ?? ''),
    );
  }, [selectedTeam, isLockedSubmitted, comments, suggestions, activeTeamCriteria, draftScores, initialSnapshot]);

  // Register navigation guard in WorkspaceShell
  useEffect(() => {
    onRegisterLeaveGuard((_targetTab: string) => {
      if (isDirty) return false;
      return true;
    });
    return () => onRegisterLeaveGuard(null);
  }, [isDirty, onRegisterLeaveGuard]);

  // Browser tab close guard when unsaved changes exist
  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  // Build valid partial numeric scores map for draft save
  const buildPartialDraftScores = useCallback((): {
    scores: Record<string, number>;
    invalidError: string | null;
  } => {
    const out: Record<string, number> = {};
    for (const c of activeTeamCriteria) {
      const raw = (draftScores[c.id] ?? '').trim();
      if (raw === '') continue;
      const err = summary.criterionErrors[c.id];
      if (err) {
        return { scores: out, invalidError: `${c.name}: ${err}` };
      }
      const num = Number(raw);
      if (Number.isFinite(num)) {
        out[c.id] = Math.round(num * 100) / 100;
      }
    }
    return { scores: out, invalidError: null };
  }, [activeTeamCriteria, draftScores, summary.criterionErrors]);

  const handleSaveDraft = useCallback(
    async (opts?: { silent?: boolean }): Promise<boolean> => {
      if (!selectedTeam || isLockedSubmitted || submitting) return false;
      const { scores, invalidError } = buildPartialDraftScores();
      if (invalidError) {
        if (!opts?.silent) {
          setDraftErrorMsg(invalidError);
          setDraftSyncState('error');
          onToast('error', invalidError);
        }
        return false;
      }
      const hasAnyContent =
        Object.keys(scores).length > 0 ||
        comments.trim().length > 0 ||
        suggestions.trim().length > 0;
      if (!hasAnyContent) {
        if (!opts?.silent) {
          onToast('error', 'Enter at least one criterion mark or remark before saving a draft.');
        }
        return false;
      }

      setDraftSyncState('saving');
      setDraftErrorMsg(null);
      try {
        const res = await apiFetch<{ evaluation: AllocatedTeam['evaluation'] }>(
          '/api/judge/evaluations/draft',
          {
            method: 'PUT',
            body: JSON.stringify({
              teamId: selectedTeam.id,
              scores,
              comments: comments.trim(),
              suggestions: suggestions.trim(),
            }),
          },
        );
        setInitialSnapshot({
          scores: { ...draftScores },
          comments,
          suggestions,
        });
        setDraftSyncState('saved');
        setLastSavedAt(res.evaluation?.updatedAt ?? new Date().toISOString());
        onEvaluationUpdated(selectedTeam.id, res.evaluation);
        if (!opts?.silent) {
          onToast('success', `Draft saved for ${selectedTeam.teamName}.`);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save draft.';
        setDraftSyncState('error');
        setDraftErrorMsg(msg);
        if (!opts?.silent) {
          onToast('error', msg);
        }
        return false;
      }
    },
    [
      selectedTeam,
      isLockedSubmitted,
      submitting,
      buildPartialDraftScores,
      comments,
      suggestions,
      draftScores,
      onEvaluationUpdated,
      onToast,
    ],
  );

  // Mark dirty & schedule debounced draft auto-save (1.8s)
  useEffect(() => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (!isDirty || isLockedSubmitted || submitting) {
      return;
    }
    setDraftSyncState('dirty');
    const { invalidError, scores } = buildPartialDraftScores();
    const hasAnyContent =
      Object.keys(scores).length > 0 || comments.trim().length > 0 || suggestions.trim().length > 0;
    if (invalidError || !hasAnyContent) {
      return;
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      void handleSaveDraft({ silent: true });
    }, 1800);
    return () => {
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [isDirty, isLockedSubmitted, submitting, buildPartialDraftScores, comments, suggestions, handleSaveDraft]);

  const executeTeamSwitch = (teamId: string) => {
    loadedTeamKeyRef.current = '';
    setSelectedTeamId(teamId);
    setJustSubmittedTeamId(null);
    setDropdownOpen(false);
  };

  const requestTeamSwitch = (teamId: string) => {
    if (teamId === selectedTeamId) {
      setDropdownOpen(false);
      return;
    }
    if (isDirty) {
      setPendingSwitchAction({ type: 'team', teamId });
      setDropdownOpen(false);
      return;
    }
    executeTeamSwitch(teamId);
  };

  const requestRoomSwitch = (room: string) => {
    if (room === selectedRoom) return;
    if (isDirty) {
      setPendingSwitchAction({ type: 'room', room });
      return;
    }
    setSelectedRoom(room);
    const nextInRoom = (room === 'ALL'
      ? teams
      : teams.filter((t) => (t.roomNo || '').trim().toUpperCase() === room)
    ).find((t) => getTeamEvalState(t) !== 'completed');
    if (nextInRoom) {
      executeTeamSwitch(nextInRoom.id);
    }
  };

  const resolvePendingSwitch = async (mode: 'save_and_switch' | 'discard_and_switch' | 'cancel') => {
    if (mode === 'cancel') {
      setPendingSwitchAction(null);
      onClearPendingNavigation();
      return;
    }
    if (mode === 'save_and_switch') {
      const ok = await handleSaveDraft({ silent: false });
      if (!ok) return;
    }
    const action = pendingSwitchAction;
    setPendingSwitchAction(null);
    onClearPendingNavigation();
    if (!action) return;
    if (action.type === 'team') {
      executeTeamSwitch(action.teamId);
    } else if (action.type === 'room') {
      setSelectedRoom(action.room);
    } else if (action.type === 'tab') {
      onConfirmLeaveToTab(action.tab);
    }
  };

  const handleOpenSubmitConfirmation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam || isLockedSubmitted || submitting) return;
    setSubmittedOnce(true);
    setSubmitError(null);
    if (activeTeamCriteria.length === 0) {
      setSubmitError('Evaluation criteria are not configured by the administrator yet.');
      return;
    }
    if (summary.hasErrors) {
      setSubmitError(
        `Complete all ${activeTeamCriteria.length} evaluation criteria within their allowed range before submitting.`,
      );
      return;
    }
    if (comments.length > 2000 || suggestions.length > 2000) {
      setSubmitError('Remarks and suggestions must each stay within 2,000 characters.');
      return;
    }
    setConfirmSubmitOpen(true);
  };

  const handleConfirmedSubmit = async () => {
    if (!selectedTeam || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiFetch<{ evaluation: AllocatedTeam['evaluation'] }>(
        '/api/judge/evaluations/submit',
        {
          method: 'POST',
          body: JSON.stringify({
            teamId: selectedTeam.id,
            scores: summary.cleanScores,
            comments: comments.trim(),
            suggestions: suggestions.trim(),
          }),
        },
      );
      setConfirmSubmitOpen(false);
      onEvaluationUpdated(selectedTeam.id, res.evaluation);
      setInitialSnapshot({
        scores: { ...draftScores },
        comments: comments.trim(),
        suggestions: suggestions.trim(),
      });
      setDraftSyncState('idle');
      setJustSubmittedTeamId(selectedTeam.id);
      onToast('success', `Evaluation submitted successfully for ${selectedTeam.teamName}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit evaluation.';
      setSubmitError(msg);
      onToast('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const nextActionableTeam = useMemo(() => {
    const pool = roomTeams.filter((t) => t.id !== selectedTeamId && getTeamEvalState(t) !== 'completed');
    return pool[0] ?? teams.find((t) => t.id !== selectedTeamId && getTeamEvalState(t) !== 'completed') ?? null;
  }, [roomTeams, teams, selectedTeamId]);

  const allTeamsCompleted = useMemo(
    () => teams.length > 0 && teams.every((t) => getTeamEvalState(t) === 'completed'),
    [teams],
  );

  // Room counts summary
  const roomCounts = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const t of teams) {
      const rm = (t.roomNo || '').trim().toUpperCase();
      if (!rm) continue;
      const cur = map.get(rm) ?? { total: 0, done: 0 };
      cur.total += 1;
      if (getTeamEvalState(t) === 'completed') cur.done += 1;
      map.set(rm, cur);
    }
    return map;
  }, [teams]);

  if (teams.length === 0) {
    return (
      <EmptyState
        icon={<MapPin className="w-8 h-8 theme-accent-text" />}
        title="No Teams Assigned Yet"
        description={
          roomsList.length > 0
            ? `You are assigned to Room ${roomsList.join(', ')}, and no teams have been placed into ${roomsList.length > 1 ? 'these rooms' : 'this room'} yet.`
            : 'No rooms or teams are currently assigned to your evaluation panel. Contact the Expo Administrator.'
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Room Selector Banner */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="type-overline">Room Allocation &amp; Active Round</p>
            <div className="flex flex-wrap items-center gap-2 mt-1.5">
              <h2 className="type-heading-sm">{evaluationConfig.roundName}</h2>
              <Badge variant="accent">
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                {roomsList.length === 1
                  ? `Room ${roomsList[0]}`
                  : `${roomsList.length} Assigned Rooms`}
              </Badge>
              <Badge variant="neutral">
                Max Total: {activeTeamCriteria.reduce((s, c) => s + c.maxMarks, 0)} marks
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subjectOptions.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by subject">
                <button
                  type="button"
                  onClick={() => setSelectedSubject('ALL')}
                  className={`px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold border transition-colors cursor-pointer ${
                    selectedSubject === 'ALL'
                      ? 'bg-[rgba(37,99,235,0.22)] text-[#FFFFFF] border-[rgba(165,211,255,0.5)]'
                      : 'theme-canvas-subtle text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  All Subjects
                </button>
                {subjectOptions.map((sub) => (
                  <button
                    key={sub.code}
                    type="button"
                    onClick={() => setSelectedSubject(sub.code)}
                    className={`px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-semibold border transition-colors cursor-pointer ${
                      selectedSubject === sub.code
                        ? 'bg-[rgba(37,99,235,0.22)] text-[#FFFFFF] border-[rgba(165,211,255,0.5)]'
                        : 'theme-canvas-subtle text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {sub.code}
                  </button>
                ))}
              </div>
            )}
            {roomsList.length > 1 && (
            <div className="w-full sm:w-auto">
              <div className="sm:hidden">
                <select
                  aria-label="Filter by assigned room"
                  value={selectedRoom}
                  onChange={(e) => requestRoomSwitch(e.target.value)}
                  className={selectClass}
                >
                  <option value="ALL">
                    All Rooms ({teams.filter((t) => getTeamEvalState(t) === 'completed').length}/{teams.length})
                  </option>
                  {roomsList.map((roomNo) => {
                    const counts = roomCounts.get(roomNo) ?? { total: 0, done: 0 };
                    return (
                      <option key={roomNo} value={roomNo}>
                        Room {roomNo} ({counts.done}/{counts.total})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="hidden sm:flex flex-wrap items-center gap-2" role="group" aria-label="Filter by assigned room">
                <button
                  type="button"
                  onClick={() => requestRoomSwitch('ALL')}
                  className={`px-3 py-1.5 min-h-[38px] rounded-[var(--radius-sm)] text-xs font-semibold border transition-colors cursor-pointer ${
                    selectedRoom === 'ALL'
                      ? 'bg-gradient-to-br from-[#307BFF] to-[#1854E8] text-[#FFFFFF] border-[rgba(165,211,255,0.65)] shadow-[0_4px_14px_rgba(37,99,235,0.28)]'
                      : 'theme-canvas-subtle text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  All Rooms ({teams.filter((t) => getTeamEvalState(t) === 'completed').length}/{teams.length})
                </button>
                {roomsList.map((roomNo) => {
                  const counts = roomCounts.get(roomNo) ?? { total: 0, done: 0 };
                  return (
                    <button
                      key={roomNo}
                      type="button"
                      onClick={() => requestRoomSwitch(roomNo)}
                      className={`px-3 py-1.5 min-h-[38px] rounded-[var(--radius-sm)] text-xs font-semibold border transition-colors cursor-pointer ${
                        selectedRoom === roomNo
                          ? 'bg-gradient-to-br from-[#307BFF] to-[#1854E8] text-[#FFFFFF] border-[rgba(165,211,255,0.65)] shadow-[0_4px_14px_rgba(37,99,235,0.28)]'
                          : 'theme-canvas-subtle text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      Room {roomNo} ({counts.done}/{counts.total})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          </div>
        </div>
      </Card>

      {/* Completion or Post-Submission Banner */}
      {allTeamsCompleted && (
        <Alert variant="success">
          <div className="space-y-2">
            <p className="font-semibold text-[var(--text-heading)]">
              All assigned teams have been evaluated successfully.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                You have completed evaluations for all {teams.length} assigned team{teams.length > 1 ? 's' : ''}.
              </span>
              <Button variant="secondary" size="sm" onClick={onViewCompleted}>
                View Completed Evaluations
              </Button>
            </div>
          </div>
        </Alert>
      )}

      {justSubmittedTeamId && selectedTeam?.id === justSubmittedTeamId && !allTeamsCompleted && (
        <Alert variant="success">
          <div className="space-y-2">
            <p className="font-semibold text-[var(--text-heading)]">
              Evaluation submitted successfully for {selectedTeam.teamName}.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>This evaluation is now locked in official expo records.</span>
              {nextActionableTeam && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => executeTeamSwitch(nextActionableTeam.id)}
                >
                  Next Team: {nextActionableTeam.teamCode}
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </Alert>
      )}

      {/* Searchable Select Team Bar + Status Filter */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Panel: Team Selector & Queue */}
        <div className="xl:col-span-5 2xl:col-span-4 min-w-0 space-y-4">
          <Card>
            <div className="space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="type-overline">Select Team ({filteredTeams.length})</p>
                <span className="text-xs font-mono text-[var(--text-muted)]">
                  {roomTeams.filter((t) => getTeamEvalState(t) === 'completed').length}/{roomTeams.length} Done
                </span>
              </div>

              {/* Searchable Dropdown Selector */}
              <div ref={dropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setDropdownOpen((v) => !v)}
                  aria-expanded={dropdownOpen}
                  aria-label="Select Team Dropdown"
                  className={`${inputClass} flex items-center justify-between gap-2 text-left cursor-pointer`}
                >
                  <span className="truncate text-sm">
                    {selectedTeam
                      ? `${selectedTeam.teamCode} — ${selectedTeam.teamName} — ${
                          selectedEvalState === 'completed'
                            ? 'Completed'
                            : selectedEvalState === 'draft'
                              ? 'Draft'
                              : 'Pending'
                        }`
                      : 'Choose a team to evaluate...'}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-[var(--text-muted)] transition-transform ${
                      dropdownOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 z-30 mt-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] navy-elevated shadow-xl p-2 space-y-2 max-h-80 overflow-y-auto">
                    <SearchInput
                      value={searchQuery}
                      onChange={setSearchQuery}
                      placeholder="Filter teams..."
                      ariaLabel="Filter teams in selector"
                    />
                    <div className="space-y-1">
                      {filteredTeams.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)] px-2 py-3 text-center">
                          No matching teams found.
                        </p>
                      ) : (
                        filteredTeams.map((t) => {
                          const st = getTeamEvalState(t);
                          const isCurrent = t.id === selectedTeamId;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => requestTeamSwitch(t.id)}
                              className={`w-full text-left px-2.5 py-2 rounded-[var(--radius-sm)] text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isCurrent
                                  ? 'bg-[rgba(37,99,235,0.24)] text-[var(--text-heading)] font-semibold border border-[rgba(165,211,255,0.45)]'
                                  : 'hover:bg-[var(--bg-interactive-hover)] text-[var(--text-primary)]'
                              }`}
                            >
                              <span className="truncate">
                                {t.teamCode} — {t.teamName}
                              </span>
                              <Badge
                                variant={
                                  st === 'completed'
                                    ? 'success'
                                    : st === 'draft'
                                      ? 'accent'
                                      : 'neutral'
                                }
                              >
                                {st === 'completed'
                                  ? 'Completed'
                                  : st === 'draft'
                                    ? 'Draft'
                                    : 'Pending'}
                              </Badge>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search code, team, title..."
                ariaLabel="Search assigned teams"
              />

              <TabGroup
                ariaLabel="Team evaluation filter"
                fullWidth
                compact
                activeId={statusFilter}
                onChange={(id) => setStatusFilter(id as EvaluateFilter)}
                tabs={[
                  { id: 'all', label: `All (${roomTeams.length})` },
                  {
                    id: 'pending',
                    label: `Pending (${roomTeams.filter((t) => getTeamEvalState(t) === 'pending').length})`,
                  },
                  {
                    id: 'draft',
                    label: `Draft (${roomTeams.filter((t) => getTeamEvalState(t) === 'draft').length})`,
                  },
                  {
                    id: 'completed',
                    label: `Done (${roomTeams.filter((t) => getTeamEvalState(t) === 'completed').length})`,
                  },
                ]}
              />

              {/* Mobile Toggle for Full Team Queue (collapsed by default so Marks Form appears immediately above fold) */}
              <button
                type="button"
                onClick={() => setMobileQueueOpen((prev) => !prev)}
                aria-expanded={mobileQueueOpen}
                className="xl:hidden w-full min-h-[44px] px-3.5 py-2 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] flex items-center justify-between text-xs font-semibold text-[var(--text-heading)] cursor-pointer"
              >
                <span>
                  {mobileQueueOpen
                    ? `Hide Team List (${filteredTeams.length})`
                    : `Browse All Teams (${filteredTeams.length})`}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${
                    mobileQueueOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {/* Scrollable Queue List */}
              <div className={`${mobileQueueOpen ? 'block' : 'hidden'} xl:block space-y-2 max-h-[340px] xl:max-h-[460px] overflow-y-auto pr-0.5`}>
                {filteredTeams.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                    No teams match your active filters.
                  </p>
                ) : (
                  filteredTeams.map((t) => {
                    const st = getTeamEvalState(t);
                    const active = t.id === selectedTeamId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => requestTeamSwitch(t.id)}
                        className={`w-full text-left p-3 rounded-[var(--radius-sm)] border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#60A5FA] bg-[rgba(37,99,235,0.22)] shadow-xs'
                            : 'border-[var(--border-default)] theme-canvas-subtle hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-mono text-xs font-semibold theme-accent-text">
                            {t.teamCode}
                          </span>
                          <Badge
                            variant={
                              st === 'completed'
                                ? 'success'
                                : st === 'draft'
                                  ? 'accent'
                                  : 'neutral'
                            }
                          >
                            {st === 'completed'
                              ? 'Completed'
                              : st === 'draft'
                                ? 'Draft'
                                : 'Pending'}
                          </Badge>
                        </div>
                        <p className="text-sm font-semibold text-[var(--text-heading)] truncate">
                          {t.projectTitle}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1 text-xs text-[var(--text-muted)]">
                          <span className="truncate">{t.teamName}</span>
                          <span className="shrink-0 font-mono">
                            {t.roomNo ? `Rm ${t.roomNo}` : ''}
                            {st !== 'pending' && t.evaluation
                              ? ` · ${t.evaluation.totalScore}/${t.evaluation.maxTotal}`
                              : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </Card>
        </div>

        {/* Right Panel: Selected Team Evaluation Form */}
        <div className="xl:col-span-7 2xl:col-span-8 min-w-0 space-y-5">
          {!selectedTeam ? (
            <EmptyState
              icon={<Sparkles className="w-8 h-8 theme-accent-text" />}
              title="Select a Team to Evaluate"
              description="Choose any team from the room queue on the left to review project details and record marks."
            />
          ) : (
            <>
              {/* Selected Team Details Header Card */}
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral">
                        <span className="font-mono">{selectedTeam.teamCode}</span>
                      </Badge>
                      <Badge variant="accent">
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                        Room {selectedTeam.roomNo || 'Unassigned'}
                      </Badge>
                      <Badge variant="neutral">
                        {selectedTeam.department} · Sec {selectedTeam.section}
                        {selectedTeam.semester ? ` · Sem ${selectedTeam.semester}` : ''}
                      </Badge>
                      {(selectedTeam.subjectCode || selectedTeam.subject) && (
                        <Badge variant="info">
                          {selectedTeam.subjectCode
                            ? `${selectedTeam.subjectCode} — ${selectedTeam.subject}`
                            : selectedTeam.subject}
                        </Badge>
                      )}
                      {selectedEvalState === 'completed' && (
                        <Badge variant="success">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          Submitted &amp; Locked
                        </Badge>
                      )}
                      {selectedEvalState === 'draft' && (
                        <Badge variant="accent">
                          <FileEdit className="w-3 h-3" aria-hidden="true" />
                          Draft Saved
                        </Badge>
                      )}
                    </div>
                    <h2 className="type-heading-md">{selectedTeam.projectTitle}</h2>
                    <p className="type-body-sm">
                      Team: <strong className="text-[var(--text-heading)]">{selectedTeam.teamName}</strong>
                      {' · '}Lead: {selectedTeam.leaderName || '—'}
                      {' · '}Attendance: {selectedTeam.presentCount}/{selectedTeam.memberCount} present
                    </p>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setTeamDetailsOpen(true)}
                  >
                    <Eye className="w-4 h-4" aria-hidden="true" />
                    View Team Details
                  </Button>
                </div>

                {selectedTeam.projectDescription && (
                  <p className="text-sm text-[var(--text-secondary)] mt-3 pt-3 border-t border-[var(--border-default)]">
                    {selectedTeam.projectDescription}
                  </p>
                )}

                {selectedTeam.evaluation?.reopenedReason && !isLockedSubmitted && (
                  <div className="mt-3">
                    <Alert variant="warning">
                      <strong className="font-semibold">Reopened by Administrator:</strong>{' '}
                      {selectedTeam.evaluation.reopenedReason}. Please review your scores and re-submit.
                    </Alert>
                  </div>
                )}
              </Card>

              {/* Evaluation Marks Form */}
              <form onSubmit={handleOpenSubmitConfirmation} noValidate className="space-y-5">
                {/* Live Score Banner */}
                <Card>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                    <div>
                      <p className="type-overline">Total Score</p>
                      <p className="text-2xl font-bold font-mono text-[var(--text-heading)] mt-1">
                        {isLockedSubmitted && selectedTeam.evaluation ? (
                          <>
                            {selectedTeam.evaluation.totalScore} / {selectedTeam.evaluation.maxTotal}
                          </>
                        ) : (
                          <>
                            <AnimatedNumber value={summary.totalScore} /> / {summary.maxTotal}
                          </>
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="type-overline">Percentage</p>
                      <p className="text-2xl font-bold font-mono theme-accent-text mt-1">
                        {isLockedSubmitted && selectedTeam.evaluation
                          ? `${selectedTeam.evaluation.percentage ?? Math.round((selectedTeam.evaluation.totalScore / Math.max(1, selectedTeam.evaluation.maxTotal)) * 100)}%`
                          : `${summary.percentage}%`}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                        <span>Criteria Completed</span>
                        <span className="font-mono font-semibold text-[var(--text-heading)]">
                          {isLockedSubmitted
                            ? `${activeTeamCriteria.length} of ${activeTeamCriteria.length}`
                            : `${summary.completedCount} of ${activeTeamCriteria.length}`}
                        </span>
                      </div>
                      <ProgressBar
                        value={isLockedSubmitted ? selectedTeam.evaluation?.totalScore ?? 0 : summary.totalScore}
                        max={Math.max(1, isLockedSubmitted ? selectedTeam.evaluation?.maxTotal ?? 1 : summary.maxTotal)}
                      />
                    </div>
                  </div>
                </Card>

                {/* Criteria Inputs */}
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="type-heading-sm">
                        Evaluation Criteria
                        {selectedTeam.subjectCode ? ` · ${selectedTeam.subjectCode}` : ''}
                      </h3>
                      <p className="type-body-sm">
                        {isLockedSubmitted
                          ? 'Submitted marks are locked. Only an Administrator can reopen this evaluation.'
                          : `Enter marks for all ${activeTeamCriteria.length} active criteria${evaluationConfig.allowDecimals ? ' (decimals allowed)' : ' (whole numbers only)'}.`}
                      </p>
                    </div>

                    {!isLockedSubmitted && (
                      <div className="text-xs font-medium">
                        {draftSyncState === 'saving' && (
                          <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                            <CubeLoader variant="compact" size={16} />
                            Saving draft...
                          </span>
                        )}
                        {draftSyncState === 'saved' && (
                          <span className="inline-flex items-center gap-1.5 text-[var(--status-success-text)]">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Draft saved{lastSavedAt ? ` · ${formatDateTime(lastSavedAt)}` : ''}
                          </span>
                        )}
                        {draftSyncState === 'dirty' && (
                          <span className="inline-flex items-center gap-1.5 text-[var(--status-warning-text)]">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            Unsaved changes
                          </span>
                        )}
                        {draftSyncState === 'error' && (
                          <button
                            type="button"
                            onClick={() => void handleSaveDraft({ silent: false })}
                            className="inline-flex items-center gap-1.5 text-[var(--status-danger-text)] hover:underline cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            {draftErrorMsg || 'Save failed — Retry'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {activeTeamCriteria.length === 0 ? (
                    <Alert variant="warning">
                      The Expo Administrator has not configured active evaluation criteria yet.
                    </Alert>
                  ) : (
                    <div className="space-y-3">
                      {activeTeamCriteria.map((c, index) => {
                        const rawVal = isLockedSubmitted
                          ? String(selectedTeam.evaluation?.scores?.[c.id] ?? 0)
                          : draftScores[c.id] ?? '';
                        const error = summary.criterionErrors[c.id];
                        const showError = !isLockedSubmitted && (touched[c.id] || submittedOnce) && Boolean(error);

                        return (
                          <div
                            key={c.id}
                            className={`p-4 rounded-[var(--radius-sm)] theme-canvas-subtle border transition-colors ${
                              showError ? 'border-[var(--status-danger-border)]' : 'border-[var(--border-default)]'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs text-[var(--text-muted)]">
                                    0{index + 1}
                                  </span>
                                  <label
                                    htmlFor={`crit-input-${c.id}`}
                                    className="text-sm font-semibold text-[var(--text-heading)]"
                                  >
                                    {c.name}
                                  </label>
                                  <Badge variant="neutral">Max {c.maxMarks}</Badge>
                                </div>
                                {c.description && (
                                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                                    {c.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pt-1 sm:pt-0">
                                <input
                                  id={`crit-input-${c.id}`}
                                  type="text"
                                  inputMode="decimal"
                                  disabled={isLockedSubmitted}
                                  value={rawVal}
                                  placeholder={`0–${c.maxMarks}`}
                                  onWheel={(e) => e.currentTarget.blur()}
                                  onBlur={() => setTouched((prev) => ({ ...prev, [c.id]: true }))}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setDraftScores((prev) => ({ ...prev, [c.id]: next }));
                                  }}
                                  aria-invalid={showError || undefined}
                                  className={`${inputClass} !w-32 sm:!w-28 text-right font-mono font-semibold ${
                                    showError ? '!border-[var(--auth-error)]' : ''
                                  } ${isLockedSubmitted ? 'opacity-75 cursor-not-allowed' : ''}`}
                                />
                                <span className="font-mono text-sm sm:text-xs text-[var(--text-muted)] w-12">
                                  / {c.maxMarks}
                                </span>
                              </div>
                            </div>
                            {showError && (
                              <p role="alert" className="text-xs text-[var(--status-danger-text)] mt-1.5 inline-flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                {error}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* Judge Remarks & Suggestions */}
                <Card>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="judge-remarks-input" className="label-text !mb-0">
                          Judge Feedback &amp; Remarks
                        </label>
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">
                          {comments.length}/2000
                        </span>
                      </div>
                      <textarea
                        id="judge-remarks-input"
                        rows={3}
                        maxLength={2000}
                        disabled={isLockedSubmitted}
                        value={isLockedSubmitted ? selectedTeam.evaluation?.comments ?? '' : comments}
                        onChange={(e) => setComments(e.target.value)}
                        placeholder="Highlight technical strengths, live demonstration quality, and team understanding..."
                        className={`${inputClass} ${isLockedSubmitted ? 'opacity-75 cursor-not-allowed' : ''}`}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="judge-suggestions-input" className="label-text !mb-0">
                          Improvement Suggestions (Optional)
                        </label>
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">
                          {suggestions.length}/2000
                        </span>
                      </div>
                      <textarea
                        id="judge-suggestions-input"
                        rows={3}
                        maxLength={2000}
                        disabled={isLockedSubmitted}
                        value={isLockedSubmitted ? selectedTeam.evaluation?.suggestions ?? '' : suggestions}
                        onChange={(e) => setSuggestions(e.target.value)}
                        placeholder="Actionable recommendations for scalability, UI/UX, or technical refinement..."
                        className={`${inputClass} ${isLockedSubmitted ? 'opacity-75 cursor-not-allowed' : ''}`}
                      />
                    </div>
                  </div>
                </Card>

                {submitError && <Alert variant="error">{submitError}</Alert>}

                {/* Action Footer (sticky on mobile/tablet so Save Draft & Submit remain effortless while scrolling criteria) */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 pt-1 ${
                    !isLockedSubmitted
                      ? 'sticky bottom-0 z-20 lg:static p-3 lg:p-0 rounded-[var(--radius-md)] lg:rounded-none bg-[#1B2B47] lg:bg-transparent border border-[#38517D] lg:border-0 shadow-[0_-8px_24px_rgba(10,22,44,0.42)] lg:shadow-none'
                      : ''
                  }`}
                >
                  {isLockedSubmitted ? (
                    <>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Submitted on {formatDateTime(selectedTeam.evaluation?.submittedAt || selectedTeam.evaluation?.updatedAt)}.
                        Only an administrator can reopen submitted evaluations.
                      </p>
                      {nextActionableTeam && (
                        <Button
                          variant="primary"
                          size="md"
                          className="w-full sm:w-auto"
                          onClick={() => executeTeamSwitch(nextActionableTeam.id)}
                        >
                          Evaluate Next Pending Team ({nextActionableTeam.teamCode})
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between w-full sm:w-auto gap-3">
                        <span className="lg:hidden text-xs font-mono text-[#B0BDD1]">
                          Total:{' '}
                          <strong className="text-[#FFD447] text-sm">
                            {summary.totalScore}/{summary.maxTotal}
                          </strong>
                        </span>
                        <Button
                          variant="secondary"
                          size="md"
                          disabled={submitting || draftSyncState === 'saving'}
                          onClick={() => void handleSaveDraft({ silent: false })}
                          className="flex-1 sm:flex-initial"
                        >
                          <Save className="w-4 h-4" aria-hidden="true" />
                          Save Draft
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                        {nextActionableTeam && (
                          <Button
                            variant="ghost"
                            size="md"
                            onClick={() => requestTeamSwitch(nextActionableTeam.id)}
                            className="hidden sm:inline-flex"
                          >
                            Skip to Next Team
                          </Button>
                        )}
                        <Button
                          type="submit"
                          variant="primary"
                          size="md"
                          disabled={submitting || activeTeamCriteria.length === 0}
                          className="w-full sm:w-auto"
                        >
                          <Send className="w-4 h-4" aria-hidden="true" />
                          Submit Evaluation
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      {/* Team Members (Non-PII) Modal */}
      <Modal
        open={teamDetailsOpen && Boolean(selectedTeam)}
        onClose={() => setTeamDetailsOpen(false)}
        title={selectedTeam ? `${selectedTeam.teamCode} — ${selectedTeam.teamName}` : 'Team Details'}
        subtitle={selectedTeam ? selectedTeam.projectTitle : undefined}
        maxWidth="max-w-xl"
      >
        {selectedTeam && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[var(--text-muted)]">Department</p>
                <p className="font-semibold text-[var(--text-heading)] mt-0.5">{selectedTeam.department}</p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[var(--text-muted)]">Room</p>
                <p className="font-semibold text-[var(--text-heading)] mt-0.5">
                  {selectedTeam.roomNo || 'Unassigned'}
                </p>
              </div>
              <div className="p-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)]">
                <p className="text-[var(--text-muted)]">Attendance</p>
                <p className="font-semibold text-[var(--text-heading)] mt-0.5">
                  {selectedTeam.presentCount} / {selectedTeam.memberCount} Present
                </p>
              </div>
            </div>

            <div>
              <p className="type-overline mb-2">Team Members ({selectedTeam.memberCount})</p>
              {selectedTeam.membersSummary && selectedTeam.membersSummary.length > 0 ? (
                <div className="overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-default)]">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-left text-xs text-[var(--text-muted)]">
                        <th className="py-2 px-3">SRN</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Role</th>
                        <th className="py-2 px-3 text-right">Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {selectedTeam.membersSummary.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2 px-3 font-mono text-xs text-[var(--text-secondary)]">
                            {m.studentCode}
                          </td>
                          <td className="py-2 px-3 font-medium text-[var(--text-heading)]">
                            {m.fullName}
                          </td>
                          <td className="py-2 px-3">
                            <Badge variant={m.isLeader ? 'accent' : 'neutral'}>
                              {m.isLeader ? 'Team Lead' : 'Member'}
                            </Badge>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <Badge variant={m.present ? 'success' : 'neutral'}>
                              {m.present ? 'Present' : 'Not Checked In'}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  Lead: {selectedTeam.leaderName || '—'} · {selectedTeam.memberCount} registered participants.
                </p>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-[var(--border-default)]">
              <Button variant="secondary" size="sm" onClick={() => setTeamDetailsOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Final Submit Confirmation Modal */}
      <Modal
        open={confirmSubmitOpen && Boolean(selectedTeam)}
        onClose={() => !submitting && setConfirmSubmitOpen(false)}
        title="Confirm Official Evaluation Submission"
        subtitle="Review total score and remarks before locking this evaluation."
        maxWidth="max-w-lg"
      >
        {selectedTeam && (
          <div className="space-y-4">
            <div className="p-4 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">Team</span>
                <span className="font-semibold text-[var(--text-heading)]">
                  {selectedTeam.teamCode} — {selectedTeam.teamName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">Project</span>
                <span className="font-medium text-[var(--text-heading)] text-right">
                  {selectedTeam.projectTitle}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">Assigned Room</span>
                <span className="font-mono text-[var(--text-heading)]">
                  {selectedTeam.roomNo || 'Unassigned'}
                </span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
                <span className="text-[var(--text-secondary)]">Final Score</span>
                <span className="font-mono font-bold text-[var(--text-heading)]">
                  {summary.totalScore} / {summary.maxTotal} ({summary.percentage}%)
                </span>
              </div>
            </div>

            <Alert variant="warning">
              <strong className="block font-semibold mb-0.5">Submission Locking</strong>
              Once submitted, marks are locked and counted toward official rankings unless an administrator reopens this evaluation.
            </Alert>

            <div className="flex justify-end gap-3 pt-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={() => setConfirmSubmitOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting}
                onClick={() => void handleConfirmedSubmit()}
              >
                {submitting ? (
                  <>
                    <CubeLoader variant="compact" size={16} />
                    Submitting...
                  </>
                ) : (
                  'Confirm & Submit'
                )}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Unsaved Changes Guard Modal */}
      <Modal
        open={Boolean(pendingSwitchAction)}
        onClose={() => void resolvePendingSwitch('cancel')}
        title="Unsaved Evaluation Changes"
        subtitle="You have unsaved marks or remarks for the current team."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Save your current progress as a draft before switching, or discard your unsaved changes.
          </p>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => void resolvePendingSwitch('cancel')}>
              Stay Here
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void resolvePendingSwitch('discard_and_switch')}
            >
              Discard &amp; Switch
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void resolvePendingSwitch('save_and_switch')}
            >
              Save Draft &amp; Switch
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
