import { useEffect, useRef } from 'react';
import type { EvaluationCriterion } from '../../shared/types.ts';

/**
 * Throttled visibility/focus synchronization hook.
 * Respects `enabled` so active edits, camera streams, or evaluation drafts are never overwritten.
 */
export function usePortalFocusSync(
  onRefresh: () => void,
  enabled: boolean,
  minIntervalMs = 15_000,
): void {
  const lastSyncRef = useRef(0);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const trigger = () => {
      if (document.visibilityState === 'hidden') return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      const now = Date.now();
      if (now - lastSyncRef.current < minIntervalMs) return;
      lastSyncRef.current = now;
      refreshRef.current();
    };
    window.addEventListener('focus', trigger);
    document.addEventListener('visibilitychange', trigger);
    return () => {
      window.removeEventListener('focus', trigger);
      document.removeEventListener('visibilitychange', trigger);
    };
  }, [enabled, minIntervalMs]);
}

export function getFirstName(fullName?: string): string {
  const clean = (fullName ?? '').trim();
  if (!clean) return 'there';
  return clean.split(/\s+/)[0] || clean;
}

export function getInitials(fullName?: string): string {
  const clean = (fullName ?? '').trim();
  if (!clean) return 'IN';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function calcAttendancePercentage(present: number, total: number): number {
  if (total <= 0 || present <= 0) return 0;
  return Math.min(100, Math.round((present / total) * 100));
}

export function calcEvaluationProgress(evaluated: number, total: number): number {
  if (total <= 0 || evaluated <= 0) return 0;
  return Math.min(100, Math.round((evaluated / total) * 100));
}

export interface StudentEditErrors {
  teamName?: string;
  projectTitle?: string;
  projectDescription?: string;
}

export function validateStudentProjectEdit(values: {
  teamName: string;
  projectTitle: string;
  projectDescription: string;
}): StudentEditErrors {
  const errors: StudentEditErrors = {};
  const cleanTeam = values.teamName.trim();
  const cleanTitle = values.projectTitle.trim();
  const cleanDesc = values.projectDescription.trim();

  if (!cleanTeam) {
    errors.teamName = 'Enter a team name.';
  } else if (cleanTeam.length < 2) {
    errors.teamName = 'Team name must be at least 2 characters.';
  } else if (cleanTeam.length > 100) {
    errors.teamName = 'Team name must be 100 characters or fewer.';
  }

  if (!cleanTitle) {
    errors.projectTitle = 'Enter a project title.';
  } else if (cleanTitle.length < 3) {
    errors.projectTitle = 'Project title must be at least 3 characters.';
  } else if (cleanTitle.length > 200) {
    errors.projectTitle = 'Project title must be 200 characters or fewer.';
  }

  if (cleanDesc.length > 1200) {
    errors.projectDescription = 'Description must be 1,200 characters or fewer.';
  }

  return errors;
}

export interface CriterionScoreParseResult {
  valid: boolean;
  value: number | null;
  error: string | null;
}

export function parseCriterionScoreInput(
  raw: string,
  maxMarks: number,
): CriterionScoreParseResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: false, value: null, error: `Enter marks (0–${maxMarks}).` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { valid: false, value: null, error: 'Enter a valid number.' };
  }
  if (num < 0) {
    return { valid: false, value: null, error: 'Marks cannot be negative.' };
  }
  if (num > maxMarks) {
    return { valid: false, value: null, error: `Maximum allowed is ${maxMarks}.` };
  }
  return { valid: true, value: num, error: null };
}

export interface LiveEvaluationSummary {
  totalScore: number;
  maxTotal: number;
  completedCount: number;
  remainingCount: number;
  percentage: number;
  hasErrors: boolean;
  criterionErrors: Record<string, string | null>;
  cleanScores: Record<string, number>;
}

export function computeLiveEvaluationSummary(
  criteria: EvaluationCriterion[],
  draftScores: Record<string, string>,
): LiveEvaluationSummary {
  let totalScore = 0;
  let maxTotal = 0;
  let completedCount = 0;
  let hasErrors = false;
  const criterionErrors: Record<string, string | null> = {};
  const cleanScores: Record<string, number> = {};

  for (const c of criteria) {
    maxTotal += c.maxMarks;
    const raw = draftScores[c.id] ?? '';
    const parsed = parseCriterionScoreInput(raw, c.maxMarks);
    criterionErrors[c.id] = parsed.error;
    if (parsed.valid && parsed.value !== null) {
      completedCount += 1;
      totalScore += parsed.value;
      cleanScores[c.id] = parsed.value;
    } else {
      hasErrors = true;
    }
  }

  const roundedTotal = Math.round(totalScore * 100) / 100;
  const percentage =
    maxTotal > 0 ? Math.min(100, Math.round((roundedTotal / maxTotal) * 100)) : 0;

  return {
    totalScore: roundedTotal,
    maxTotal,
    completedCount,
    remainingCount: Math.max(0, criteria.length - completedCount),
    percentage,
    hasErrors,
    criterionErrors,
    cleanScores,
  };
}
