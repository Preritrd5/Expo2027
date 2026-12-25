import type { UserRole } from '../../src/shared/types.ts';
import { getPool } from '../db.ts';

export const REFRESH_BINDING_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface StoredTabSessionBinding {
  id: string;
  userId: string;
  role: UserRole;
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

const memorySessions = new Map<string, StoredTabSessionBinding>();

function isMemoryTestMode(): boolean {
  return process.env.INNOVNEXUS_TEST_MEMORY === '1';
}

export function resetAuthSessionsForTests(): void {
  memorySessions.clear();
}

export async function bindTabSession(params: {
  sessionId: string;
  userId: string;
  role: UserRole;
  expiresAtMs?: number;
}): Promise<void> {
  const now = Date.now();
  const expiresAtIso = new Date(
    params.expiresAtMs && params.expiresAtMs > now
      ? params.expiresAtMs
      : now + REFRESH_BINDING_TTL_MS,
  ).toISOString();
  const nowIso = new Date(now).toISOString();

  if (isMemoryTestMode()) {
    const existing = memorySessions.get(params.sessionId);
    memorySessions.set(params.sessionId, {
      id: params.sessionId,
      userId: params.userId,
      role: params.role,
      expiresAt: expiresAtIso,
      revokedAt: existing?.revokedAt ?? null,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    });
    return;
  }

  const pool = getPool();
  await pool.query(
    `INSERT INTO public.auth_sessions (
       id, user_id, role, refresh_token_hash, refresh_generation, expires_at, revoked_at, created_at, updated_at
     ) VALUES ($1, $2, $3, NULL, 1, $4, NULL, $5, $5)
     ON CONFLICT (id) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       role = EXCLUDED.role,
       expires_at = EXCLUDED.expires_at,
       updated_at = EXCLUDED.updated_at`,
    [params.sessionId, params.userId, params.role, expiresAtIso, nowIso],
  );
}

export interface TabSessionBindingLookup {
  found: boolean;
  active: boolean;
  userId?: string;
  role?: UserRole;
}

export async function getTabSessionBinding(sid: string): Promise<TabSessionBindingLookup> {
  if (!sid) return { found: false, active: false };
  const nowMs = Date.now();

  if (isMemoryTestMode()) {
    const row = memorySessions.get(sid);
    if (!row) return { found: false, active: false };
    const active = !row.revokedAt && new Date(row.expiresAt).getTime() > nowMs;
    return { found: true, active, userId: row.userId, role: row.role };
  }

  const pool = getPool();
  const res = await pool.query<{
    user_id: string;
    role: UserRole;
    revoked_at: Date | string | null;
    expires_at: Date | string;
  }>(
    `SELECT user_id, role, revoked_at, expires_at FROM public.auth_sessions WHERE id = $1 LIMIT 1`,
    [sid],
  );
  const row = res.rows[0];
  if (!row) return { found: false, active: false };
  const active = !row.revoked_at && new Date(row.expires_at).getTime() > nowMs;
  return { found: true, active, userId: row.user_id, role: row.role };
}

export async function isSessionActive(sid: string): Promise<boolean> {
  const lookup = await getTabSessionBinding(sid);
  if (!lookup.found) return true; // If session_id isn't tracked in auth_sessions, rely on Supabase JWT check
  return lookup.active;
}

export async function revokeSessionById(sid: string): Promise<void> {
  if (!sid) return;
  const nowIso = new Date().toISOString();

  if (isMemoryTestMode()) {
    const row = memorySessions.get(sid);
    if (row && !row.revokedAt) {
      row.revokedAt = nowIso;
      row.updatedAt = nowIso;
    }
    return;
  }

  const pool = getPool();
  await pool.query(
    `UPDATE public.auth_sessions SET revoked_at = $2, updated_at = $2 WHERE id = $1 AND revoked_at IS NULL`,
    [sid, nowIso],
  );
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  if (!userId) return;
  const nowIso = new Date().toISOString();

  if (isMemoryTestMode()) {
    for (const row of memorySessions.values()) {
      if (row.userId === userId && !row.revokedAt) {
        row.revokedAt = nowIso;
        row.updatedAt = nowIso;
      }
    }
    return;
  }

  const pool = getPool();
  await pool.query(
    `UPDATE public.auth_sessions SET revoked_at = $2, updated_at = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, nowIso],
  );
}

export async function revokeUserRoleSessions(userId: string, role: UserRole): Promise<void> {
  if (!userId) return;
  const nowIso = new Date().toISOString();

  if (isMemoryTestMode()) {
    for (const row of memorySessions.values()) {
      if (row.userId === userId && row.role === role && !row.revokedAt) {
        row.revokedAt = nowIso;
        row.updatedAt = nowIso;
      }
    }
    return;
  }

  const pool = getPool();
  await pool.query(
    `UPDATE public.auth_sessions SET revoked_at = $3, updated_at = $3 WHERE user_id = $1 AND role = $2 AND revoked_at IS NULL`,
    [userId, role, nowIso],
  );
}
