import type { EvaluationCriterion } from './types.ts';

export interface EvaluationCalculationResult {
  totalAwarded: number;
  totalMaximum: number;
  percentage: number;
  weightedUsed: boolean;
  completedCriteria: number;
  remainingCriteria: number;
  isComplete: boolean;
  hasErrors: boolean;
  criterionErrors: Record<string, string | null>;
  cleanScores: Record<string, number>;
}

/**
 * Authoritative criterion-wise evaluation calculator shared across Judge Portal,
 * Admin Portal, and backend API validation.
 * - Accepts 0 as a valid awarded mark.
 * - Never converts empty inputs to 0.
 * - Rejects negative values, values > maxMarks, non-finite inputs, and decimals unless allowDecimals is true.
 * - Applies criterion weightage automatically when custom weights (> 0, != 1) are configured.
 */
export function calculateEvaluation(
  criteria: EvaluationCriterion[],
  scores: Record<string, unknown>,
  options?: { allowDecimals?: boolean; requireComplete?: boolean },
): EvaluationCalculationResult {
  const allowDecimals = options?.allowDecimals ?? false;
  const requireComplete = options?.requireComplete ?? false;

  const activeCriteria = criteria.filter((c) => c.isActive !== false);
  const totalMaximum = activeCriteria.reduce((sum, c) => sum + Number(c.maxMarks), 0);
  const weightedUsed = activeCriteria.some(
    (c) => typeof c.weightage === 'number' && Number.isFinite(c.weightage) && c.weightage > 0 && c.weightage !== 1,
  );

  let totalAwarded = 0;
  let weightedPctNumer = 0;
  let totalWeight = 0;
  let completedCriteria = 0;
  let hasErrors = false;
  const criterionErrors: Record<string, string | null> = {};
  const cleanScores: Record<string, number> = {};

  for (const criterion of activeCriteria) {
    const raw = scores[criterion.id];
    const str = raw === undefined || raw === null ? '' : String(raw).trim();
    const w =
      typeof criterion.weightage === 'number' && Number.isFinite(criterion.weightage) && criterion.weightage > 0
        ? criterion.weightage
        : 1;
    totalWeight += w;

    if (str === '') {
      criterionErrors[criterion.id] = requireComplete
        ? `Enter marks for ${criterion.name} (0–${criterion.maxMarks}).`
        : null;
      if (requireComplete) hasErrors = true;
      continue;
    }

    const marks = Number(str);
    if (!Number.isFinite(marks)) {
      criterionErrors[criterion.id] = 'Enter a valid numeric score.';
      hasErrors = true;
      continue;
    }
    if (marks < 0) {
      criterionErrors[criterion.id] = 'Marks cannot be negative.';
      hasErrors = true;
      continue;
    }
    if (marks > criterion.maxMarks) {
      criterionErrors[criterion.id] = `Marks cannot exceed ${criterion.maxMarks}.`;
      hasErrors = true;
      continue;
    }
    if (!allowDecimals && !Number.isInteger(marks)) {
      criterionErrors[criterion.id] = 'Enter a whole number.';
      hasErrors = true;
      continue;
    }

    const normalized = Math.round(marks * 100) / 100;
    cleanScores[criterion.id] = normalized;
    totalAwarded += normalized;
    if (criterion.maxMarks > 0) {
      weightedPctNumer += (normalized / criterion.maxMarks) * w;
    }
    completedCriteria += 1;
    criterionErrors[criterion.id] = null;
  }

  totalAwarded = Math.round(totalAwarded * 100) / 100;
  const percentage = weightedUsed
    ? totalWeight > 0
      ? Number(((weightedPctNumer / totalWeight) * 100).toFixed(2))
      : 0
    : totalMaximum > 0
      ? Number(((totalAwarded / totalMaximum) * 100).toFixed(2))
      : 0;

  return {
    totalAwarded,
    totalMaximum,
    percentage,
    weightedUsed,
    completedCriteria,
    remainingCriteria: Math.max(0, activeCriteria.length - completedCriteria),
    isComplete: activeCriteria.length > 0 && completedCriteria === activeCriteria.length,
    hasErrors,
    criterionErrors,
    cleanScores,
  };
}

/**
 * Resolves either a human-readable room number (e.g. "A-412") or an internal room ID ("rm_...")
 * into a canonical uppercase room number, ensuring internal DB IDs are never leaked in UI displays.
 */
export function resolveCanonicalRoomNo(
  rawRoom: string,
  rooms: Array<{ id: string; roomNo: string }>,
): string {
  const trimmed = (rawRoom ?? '').trim();
  if (!trimmed) return '';
  const byId = rooms.find((r) => r.id === trimmed);
  if (byId) return byId.roomNo.trim().toUpperCase();
  const upper = trimmed.toUpperCase().replace(/^ROOM\s+/i, '');
  const byNo = rooms.find((r) => r.roomNo.trim().toUpperCase() === upper);
  return byNo ? byNo.roomNo.trim().toUpperCase() : upper;
}

export function normalizeAssignedRooms(
  rawRooms: string[],
  rooms: Array<{ id: string; roomNo: string }>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rawRooms) {
    const resolved = resolveCanonicalRoomNo(r, rooms);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}

/**
 * Normalizes a department string and separates optional trailing section tokens
 * (e.g. "CSE-A", "CSE B", "CSE (A)") into canonical department code ("CSE").
 */
export function normalizeDepartmentName(
  rawDepartment?: string,
  rawSection?: string,
): string {
  let clean = (rawDepartment ?? '').trim().toUpperCase();
  if (!clean) return '';

  // Remove parenthetical trailing single-char section: "CSE (A)" -> "CSE"
  clean = clean.replace(/\s*\(([A-Z0-9])\)\s*$/i, '').trim();

  const sec = (rawSection ?? '').trim().toUpperCase();
  if (sec) {
    const escapedSec = sec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const explicitSecRegex = new RegExp(`(?:\\s*[-_/\\s]\\s*)${escapedSec}$`);
    const stripped = clean.replace(explicitSecRegex, '').trim();
    if (stripped.length >= 2) {
      clean = stripped;
    }
  }

  // Also strip generic single-letter section suffix like "CSE-A", "ECE B", "AIML-C"
  // while preserving multi-letter compound names like "AI-ML" or "CS-DS".
  const genericSuffixMatch = clean.match(/^([A-Z0-9&-]{2,}?)\s*[-\s]\s*([A-Z])$/);
  if (genericSuffixMatch && genericSuffixMatch[1].length >= 2) {
    clean = genericSuffixMatch[1].trim();
  }

  return clean.replace(/\s+/g, ' ').trim();
}
