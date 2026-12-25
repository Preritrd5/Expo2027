import crypto from 'crypto';
import type { PublicUserSession, UserRole } from '../../src/shared/types.ts';
import { getPool } from '../db.ts';
import { generateId, signToken, verifyToken } from '../auth.ts';
import { AuthWorkflowError } from './signupService.ts';

export const ACCESS_TOKEN_TTL_MS = 1000 * 60 * 30; // 30 minutes per independent tab access token
export const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours per independent tab refresh lifecycle

interface StoredAuthSession {
  id: string;
  userId: string;
  role: UserRole;
  refreshTokenHash: string;
  refreshGeneration: number;
  expiresAt: string;
  revokedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

const memorySessions = new Map<string, StoredAuthSession>();

function isMemoryTestMode(): boolean {
  return process.env.INNOVNEXUS_TEST_MEMORY === '1';
}

export function resetAuthSessionsForTests(): void {
  memorySessions.clear();
}

function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface IssuedSessionPair {
  sid: string;
  token: string;
  refreshToken: string;
  expiresAt: number;
}

export async function issueSessionPair(
  params: {
    userId: string;
    email: string;
    role: UserRole;
  },
  options?: {
    accessTtlMs?: number;
    refreshTtlMs?: number;
  },
): Promise<IssuedSessionPair> {
  const sid = generateId('ses');
  const accessTtl = options?.accessTtlMs ?? ACCESS_TOKEN_TTL_MS;
  const refreshTtl = options?.refreshTtlMs ?? REFRESH_TOKEN_TTL_MS;
  const now = Date.now();
  const accessExpiresAt = now + accessTtl;
  const refreshExpiresAtIso = new Date(now + refreshTtl).toISOString();
  const nowIso = new Date(now).toISOString();

  const token = signToken(
    {
      sub: params.userId,
      email: params.email,
      role: params.role,
      isDemo: false,
      sid,
      tokenType: 'access',
    },
    { expiresInMs: accessTtl },
  );

  const refreshToken = signToken(
    {
      sub: params.userId,
      email: params.email,
      role: params.role,
      isDemo: false,
      sid,
      tokenType: 'refresh',
      gen: 1,
    },
    { expiresInMs: refreshTtl },
  );

  const refreshTokenHash = hashRefreshToken(refreshToken);

  if (isMemoryTestMode()) {
    memorySessions.set(sid, {
      id: sid,
      userId: params.userId,
      role: params.role,
      refreshTokenHash,
      refreshGeneration: 1,
      expiresAt: refreshExpiresAtIso,
      revokedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  } else {
    const pool = getPool();
    await pool.query(
      `INSERT INTO public.auth_sessions (
         id, user_id, role, refresh_token_hash, refresh_generation, expires_at, revoked_at, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, 1, $5, NULL, $6, $6)`,
      [sid, params.userId, params.role, refreshTokenHash, refreshExpiresAtIso, nowIso],
    );
  }

  return { sid, token, refreshToken, expiresAt: accessExpiresAt };
}

export async function isSessionActive(sid: string): Promise<boolean> {
  if (!sid) return false;
  const nowMs = Date.now();

  if (isMemoryTestMode()) {
    const row = memorySessions.get(sid);
    if (!row || row.revokedAt) return false;
    return new Date(row.expiresAt).getTime() > nowMs;
  }

  const pool = getPool();
  const res = await pool.query<{ revoked_at: Date | string | null; expires_at: Date | string }>(
    `SELECT revoked_at, expires_at FROM public.auth_sessions WHERE id = $1 LIMIT 1`,
    [sid],
  );
  const row = res.rows[0];
  if (!row || row.revoked_at) return false;
  return new Date(row.expires_at).getTime() > nowMs;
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

export async function rotateRefreshSession(
  rawRefreshToken: string,
  validateActiveUser: (
    userId: string,
    role: UserRole,
  ) => PublicUserSession | null,
  options?: { accessTtlMs?: number; refreshTtlMs?: number },
): Promise<IssuedSessionPair & { user: PublicUserSession }> {
  const payload = verifyToken(rawRefreshToken);
  if (!payload || payload.tokenType !== 'refresh' || !payload.sid || !payload.gen || payload.isDemo) {
    throw new AuthWorkflowError('Refresh token is invalid or expired. Please sign in again.', 401);
  }

  const incomingHash = hashRefreshToken(rawRefreshToken);
  const accessTtl = options?.accessTtlMs ?? ACCESS_TOKEN_TTL_MS;
  const refreshTtl = options?.refreshTtlMs ?? REFRESH_TOKEN_TTL_MS;
  const now = Date.now();
  const nextGen = payload.gen + 1;
  const accessExpiresAt = now + accessTtl;
  const nextRefreshExpiresIso = new Date(now + refreshTtl).toISOString();
  const nowIso = new Date(now).toISOString();

  const nextAccessToken = signToken(
    {
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
      isDemo: false,
      sid: payload.sid,
      tokenType: 'access',
    },
    { expiresInMs: accessTtl },
  );

  const nextRefreshToken = signToken(
    {
      sub: payload.sub,
      email: payload.email,
      role: payload.role,
      isDemo: false,
      sid: payload.sid,
      tokenType: 'refresh',
      gen: nextGen,
    },
    { expiresInMs: refreshTtl },
  );
  const nextRefreshHash = hashRefreshToken(nextRefreshToken);

  if (isMemoryTestMode()) {
    const row = memorySessions.get(payload.sid);
    if (
      !row ||
      row.revokedAt ||
      new Date(row.expiresAt).getTime() <= now ||
      row.refreshGeneration !== payload.gen ||
      row.refreshTokenHash !== incomingHash
    ) {
      throw new AuthWorkflowError(
        'Session expired or refresh token already rotated in another instance. Please sign in again.',
        401,
      );
    }

    const session = validateActiveUser(payload.sub, payload.role);
    if (!session) {
      row.revokedAt = nowIso;
      row.updatedAt = nowIso;
      throw new AuthWorkflowError('Portal access unavailable or disabled.', 403);
    }

    row.refreshGeneration = nextGen;
    row.refreshTokenHash = nextRefreshHash;
    row.expiresAt = nextRefreshExpiresIso;
    row.updatedAt = nowIso;

    return {
      sid: payload.sid,
      token: nextAccessToken,
      refreshToken: nextRefreshToken,
      expiresAt: accessExpiresAt,
      user: { ...session, sid: payload.sid },
    };
  }

  const session = validateActiveUser(payload.sub, payload.role);
  if (!session) {
    await revokeSessionById(payload.sid);
    throw new AuthWorkflowError('Portal access unavailable or disabled.', 403);
  }

  const pool = getPool();
  const updateRes = await pool.query<{ id: string }>(
    `UPDATE public.auth_sessions
     SET refresh_token_hash = $3,
         refresh_generation = $4,
         expires_at = $5,
         updated_at = $6
     WHERE id = $1
       AND revoked_at IS NULL
       AND expires_at > $6
       AND refresh_generation = $2
       AND refresh_token_hash = $7
     RETURNING id`,
    [
      payload.sid,
      payload.gen,
      nextRefreshHash,
      nextGen,
      nextRefreshExpiresIso,
      nowIso,
      incomingHash,
    ],
  );

  if (updateRes.rowCount !== 1) {
    throw new AuthWorkflowError(
      'Session expired or refresh token already rotated in another instance. Please sign in again.',
      401,
    );
  }

  return {
    sid: payload.sid,
    token: nextAccessToken,
    refreshToken: nextRefreshToken,
    expiresAt: accessExpiresAt,
    user: { ...session, sid: payload.sid },
  };
}
