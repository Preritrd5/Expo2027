import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { hashPassword, verifyPassword } from '../auth.ts';

export class SupabaseAuthError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface SupabaseVerifiedClaims {
  authUserId: string;
  email: string;
  sessionId: string | null;
  expMs: number;
}

export interface SupabaseSessionTokens {
  authUserId: string;
  email: string;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

function isMemoryTestMode(): boolean {
  return process.env.INNOVNEXUS_TEST_MEMORY === '1';
}

export function cleanEnvValue(raw?: string): string {
  let val = (raw ?? '')
    .trim()
    .replace(/(?:\\r|\\n)+$/gi, '')
    .trim();
  while (val.length >= 2) {
    if (
      (val.startsWith('\\"') && val.endsWith('\\"')) ||
      (val.startsWith("\\'") && val.endsWith("\\'"))
    ) {
      val = val.slice(2, -2).trim();
      continue;
    }
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).trim();
      continue;
    }
    break;
  }
  val = val.replace(/^(?:Bearer|apikey)\s+/i, '').trim();
  return val;
}

function normalizeSupabaseUrl(raw: string): string {
  const cleaned = cleanEnvValue(raw)
    .replace(/\/+(auth|rest|storage|realtime)\/v1.*$/i, '')
    .replace(/\/+$/, '');
  return cleaned;
}

function isUsableSecretKey(val: string): boolean {
  return (
    Boolean(val) &&
    !val.startsWith('sb_publishable_') &&
    !val.startsWith('YOUR_') &&
    !val.includes('[') &&
    !val.includes('YOUR_')
  );
}

function classifyKeyFormat(val: string): string {
  if (!val) return 'missing';
  if (val.startsWith('sb_secret_')) return 'sb_secret';
  if (val.startsWith('sb_publishable_')) return 'sb_publishable';
  if (val.startsWith('eyJ')) return 'jwt';
  return 'other';
}

export function getCandidateSecretKeys(): string[] {
  const rawCandidates = [
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.SUPABASE_SERVICE_KEY,
    process.env.VITE_SUPABASE_SECRET_KEY,
  ];
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawCandidates) {
    const cleaned = cleanEnvValue(raw);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    if (isUsableSecretKey(cleaned)) {
      valid.push(cleaned);
    }
  }
  return valid;
}

export function getSupabaseConfig(): {
  url: string;
  publishableKey: string;
  secretKey: string;
  jwksUrl: string;
} {
  const url =
    normalizeSupabaseUrl(process.env.SUPABASE_URL ?? '') ||
    normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '') ||
    normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL ?? '');

  const publishableKey =
    cleanEnvValue(process.env.SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnvValue(process.env.SUPABASE_ANON_KEY) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    cleanEnvValue(process.env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnvValue(process.env.VITE_SUPABASE_ANON_KEY);

  const usableSecrets = getCandidateSecretKeys();
  const primaryFallback =
    cleanEnvValue(process.env.SUPABASE_SECRET_KEY) ||
    cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const secretKey = usableSecrets[0] ?? primaryFallback;

  const jwksUrl =
    cleanEnvValue(process.env.SUPABASE_JWKS_URL) ||
    (url ? `${url}/auth/v1/.well-known/jwks.json` : '');
  return { url, publishableKey, secretKey, jwksUrl };
}

function createStatelessAnonClient(): SupabaseClient {
  const { url, publishableKey } = getSupabaseConfig();
  if (!url || !publishableKey) {
    throw new SupabaseAuthError(
      'Supabase URL and publishable key must be configured.',
      503,
      'supabase_not_configured',
    );
  }
  return createClient(url, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

function createStatelessAdminClient(overrideSecretKey?: string): SupabaseClient {
  const { url, secretKey } = getSupabaseConfig();
  const chosenKey = overrideSecretKey ?? secretKey;
  if (!url || !chosenKey || chosenKey.startsWith('YOUR_')) {
    throw new SupabaseAuthError(
      'Supabase server secret key is not configured on the server.',
      503,
      'supabase_secret_missing',
    );
  }
  if (chosenKey.startsWith('sb_publishable_')) {
    throw new SupabaseAuthError(
      'SUPABASE_SECRET_KEY is configured with a publishable key instead of a secret/service_role key.',
      503,
      'supabase_secret_invalid',
    );
  }
  return createClient(url, chosenKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

// ---------------------------------------------------------------------------
// Cryptographic JWKS verification (supports ES256 & RS256 without external deps)
// ---------------------------------------------------------------------------
interface JsonWebKeyEntry {
  kid?: string;
  kty: string;
  crv?: string;
  alg?: string;
  use?: string;
  x?: string;
  y?: string;
  n?: string;
  e?: string;
}

interface JwksCacheState {
  keys: JsonWebKeyEntry[];
  fetchedAt: number;
}

let jwksCache: JwksCacheState | null = null;
const JWKS_TTL_MS = 1000 * 60 * 5;

function decodeJwtSegment<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

// ---------------------------------------------------------------------------
// Isolated Test-Mode In-Memory Supabase GoTrue Adapter (real ES256 JWKS + sessions)
// ---------------------------------------------------------------------------
interface MemoryAuthUser {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  appUserId: string;
  emailConfirmed: boolean;
  createdAt: string;
}

interface MemoryAuthSession {
  id: string;
  userId: string;
  email: string;
  refreshToken: string;
  expiresAtMs: number;
  revokedAt?: string | null;
}

const memoryAuthUsers = new Map<string, MemoryAuthUser>(); // key: authUserId
const memoryAuthUsersByEmail = new Map<string, string>(); // key: lower(email) -> authUserId
const memoryAuthSessions = new Map<string, MemoryAuthSession>(); // key: sessionId
const memoryRefreshLookup = new Map<string, string>(); // key: refreshToken -> sessionId

const TEST_EC_KEYS = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const TEST_PUBLIC_JWK = TEST_EC_KEYS.publicKey.export({ format: 'jwk' }) as JsonWebKeyEntry;
TEST_PUBLIC_JWK.kid = 'test-es256-key';
TEST_PUBLIC_JWK.alg = 'ES256';
TEST_PUBLIC_JWK.use = 'sig';

const TEST_ACCESS_TTL_SEC = 1800; // 30m
const TEST_REFRESH_TTL_MS = 1000 * 60 * 60 * 12; // 12h

export function resetSupabaseAuthForTests(): void {
  memoryAuthUsers.clear();
  memoryAuthUsersByEmail.clear();
  memoryAuthSessions.clear();
  memoryRefreshLookup.clear();
  jwksCache = null;
}

export function getTestAuthUsersCount(): number {
  return memoryAuthUsers.size;
}

export function hasTestAuthUserEmail(email: string): boolean {
  return memoryAuthUsersByEmail.has(email.trim().toLowerCase());
}

function signTestEs256Jwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: 'test-es256-key' }),
  ).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${header}.${body}`;
  const sig = crypto.sign(
    'sha256',
    Buffer.from(signingInput),
    { key: TEST_EC_KEYS.privateKey, dsaEncoding: 'ieee-p1363' },
  );
  return `${signingInput}.${sig.toString('base64url')}`;
}

async function fetchJwksKeys(forceRefresh = false): Promise<JsonWebKeyEntry[]> {
  if (isMemoryTestMode()) {
    return [TEST_PUBLIC_JWK];
  }
  const { jwksUrl } = getSupabaseConfig();
  if (!jwksUrl) {
    throw new SupabaseAuthError('Supabase JWKS URL unavailable.', 503);
  }
  if (!forceRefresh && jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(jwksUrl, { cache: 'no-store' });
  if (!res.ok) {
    throw new SupabaseAuthError('Unable to retrieve Supabase public signing keys.', 503);
  }
  const body = (await res.json()) as { keys?: JsonWebKeyEntry[] };
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  jwksCache = { keys, fetchedAt: Date.now() };
  return keys;
}

function verifySignatureWithJwk(
  alg: string,
  jwk: JsonWebKeyEntry,
  signingInput: string,
  signatureBuf: Buffer,
): boolean {
  const publicKey = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
  if (alg === 'ES256') {
    return crypto.verify(
      'sha256',
      Buffer.from(signingInput),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      signatureBuf,
    );
  }
  if (alg === 'RS256') {
    return crypto.verify('RSA-SHA256', Buffer.from(signingInput), publicKey, signatureBuf);
  }
  return false;
}

export function extractSessionIdFromJwt(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = decodeJwtSegment<{ session_id?: string }>(parts[1]);
    return typeof payload.session_id === 'string' ? payload.session_id : null;
  } catch {
    return null;
  }
}

export async function verifySupabaseJwt(token: string): Promise<SupabaseVerifiedClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    sub?: string;
    email?: string;
    session_id?: string;
    iss?: string;
    aud?: string | string[];
    exp?: number;
  };
  try {
    header = decodeJwtSegment(headerSeg);
    payload = decodeJwtSegment(payloadSeg);
  } catch {
    return null;
  }

  if (!payload.sub || typeof payload.exp !== 'number') return null;
  const expMs = payload.exp * 1000;
  if (expMs <= Date.now()) return null;

  const alg = header.alg || '';
  if (alg === 'ES256' || alg === 'RS256') {
    if (!isMemoryTestMode()) {
      const { url } = getSupabaseConfig();
      const expectedIssuer = `${url}/auth/v1`;
      if (url && payload.iss && payload.iss.replace(/\/+$/, '') !== expectedIssuer) {
        return null;
      }
    }

    let keys = await fetchJwksKeys(false);
    let matched = header.kid
      ? keys.find((k) => k.kid === header.kid)
      : keys.length === 1
        ? keys[0]
        : undefined;

    if (!matched && !isMemoryTestMode()) {
      keys = await fetchJwksKeys(true);
      matched = header.kid
        ? keys.find((k) => k.kid === header.kid)
        : keys.length === 1
          ? keys[0]
          : undefined;
    }
    if (!matched) return null;

    const sigBuf = Buffer.from(sigSeg, 'base64url');
    const valid = verifySignatureWithJwk(alg, matched, `${headerSeg}.${payloadSeg}`, sigBuf);
    if (!valid) return null;

    if (isMemoryTestMode() && payload.session_id) {
      const sess = memoryAuthSessions.get(payload.session_id);
      if (!sess || sess.revokedAt || sess.expiresAtMs <= Date.now()) {
        return null;
      }
    }

    return {
      authUserId: payload.sub,
      email: (payload.email || '').trim().toLowerCase(),
      sessionId: typeof payload.session_id === 'string' ? payload.session_id : null,
      expMs,
    };
  }

  if (alg === 'HS256' && !isMemoryTestMode()) {
    try {
      const client = createStatelessAnonClient();
      const { data, error } = await client.auth.getUser(token);
      if (error || !data?.user?.id) return null;
      return {
        authUserId: data.user.id,
        email: (data.user.email || '').trim().toLowerCase(),
        sessionId: typeof payload.session_id === 'string' ? payload.session_id : null,
        expMs,
      };
    } catch {
      return null;
    }
  }

  return null;
}

function isSecretKeyRejection(err: { message?: string; status?: number }): boolean {
  const msg = err.message || '';
  return /invalid api key|jwt|apikey|not allowed/i.test(msg) || err.status === 401;
}

function mapSupabaseAdminError(
  err: { message?: string; status?: number; code?: string },
  diag?: { host?: string; keyFormat?: string },
): SupabaseAuthError {
  const msg = err.message || 'Authentication service error.';
  if (isSecretKeyRejection(err)) {
    const hostSuffix = diag?.host ? ` for ${diag.host}` : '';
    const detailSuffix = msg ? ` (${err.status ?? 'auth'}: ${msg})` : '';
    console.error('[supabaseAuth admin auth rejection]', {
      status: err.status ?? null,
      code: err.code ?? null,
      message: msg,
      host: diag?.host ?? null,
      keyFormat: diag?.keyFormat ?? null,
    });
    return new SupabaseAuthError(
      `Supabase server secret key is missing or unauthorized${detailSuffix}. Update SUPABASE_SECRET_KEY${hostSuffix} in server configuration.`,
      503,
      'supabase_secret_invalid',
    );
  }
  if (/already.*registered|already exists|email_exists/i.test(msg) || err.code === 'email_exists') {
    return new SupabaseAuthError(
      'An authentication account already uses this email address.',
      409,
      'email_exists',
    );
  }
  return new SupabaseAuthError(msg, err.status && err.status >= 400 ? err.status : 500, err.code);
}

type AdminResult<TData> =
  | { data: TData; error: null }
  | { data: { user: null }; error: { message?: string; status?: number; code?: string } }
  | { data: null; error: { message?: string; status?: number; code?: string } };

async function withAdminClientRetry<TData>(
  fn: (admin: SupabaseClient) => Promise<AdminResult<TData>>,
): Promise<TData> {
  const { url } = getSupabaseConfig();
  let host = '';
  try {
    host = url ? new URL(url).host : '';
  } catch {
    host = url;
  }
  const candidates = getCandidateSecretKeys();
  if (candidates.length === 0) {
    // Delegate to createStatelessAdminClient to raise specific missing vs publishable key error
    createStatelessAdminClient();
  }

  let lastErr: { message?: string; status?: number; code?: string } | null = null;
  let lastFormat = 'missing';
  for (const key of candidates) {
    lastFormat = classifyKeyFormat(key);
    const admin = createStatelessAdminClient(key);
    const res = await fn(admin);
    if (!res.error) {
      return res.data;
    }
    lastErr = res.error;
    if (!isSecretKeyRejection(res.error)) {
      throw mapSupabaseAdminError(res.error, { host, keyFormat: lastFormat });
    }
  }
  throw mapSupabaseAdminError(
    lastErr ?? { message: 'Could not complete Supabase admin request.' },
    { host, keyFormat: lastFormat },
  );
}

export async function provisionSupabaseAuthUser(params: {
  email: string;
  password: string;
  fullName: string;
  appUserId: string;
}): Promise<{ authUserId: string; email: string }> {
  const email = params.email.trim().toLowerCase();

  if (isMemoryTestMode()) {
    if (memoryAuthUsersByEmail.has(email)) {
      throw new SupabaseAuthError(
        'An authentication account already uses this email address.',
        409,
        'email_exists',
      );
    }
    const authUserId = crypto.randomUUID();
    memoryAuthUsers.set(authUserId, {
      id: authUserId,
      email,
      passwordHash: hashPassword(params.password),
      fullName: params.fullName,
      appUserId: params.appUserId,
      emailConfirmed: true,
      createdAt: new Date().toISOString(),
    });
    memoryAuthUsersByEmail.set(email, authUserId);
    return { authUserId, email };
  }

  const data = await withAdminClientRetry((admin) =>
    admin.auth.admin.createUser({
      email,
      password: params.password,
      email_confirm: true,
      user_metadata: { full_name: params.fullName },
      app_metadata: { app_user_id: params.appUserId },
    }),
  );
  if (!data.user) {
    throw new SupabaseAuthError('Could not create Supabase Auth user.', 500);
  }
  return {
    authUserId: data.user.id,
    email: (data.user.email || email).trim().toLowerCase(),
  };
}

export async function deleteSupabaseAuthUser(authUserId: string): Promise<void> {
  if (!authUserId) return;
  if (isMemoryTestMode()) {
    const existing = memoryAuthUsers.get(authUserId);
    if (existing) {
      memoryAuthUsersByEmail.delete(existing.email.toLowerCase());
      memoryAuthUsers.delete(authUserId);
    }
    for (const [sid, sess] of memoryAuthSessions.entries()) {
      if (sess.userId === authUserId) {
        memoryRefreshLookup.delete(sess.refreshToken);
        memoryAuthSessions.delete(sid);
      }
    }
    return;
  }

  try {
    await withAdminClientRetry((admin) => admin.auth.admin.deleteUser(authUserId));
  } catch {
    // best-effort rollback
  }
}

export async function updateSupabaseUserPassword(
  authUserId: string,
  newPassword: string,
): Promise<void> {
  if (isMemoryTestMode()) {
    const user = memoryAuthUsers.get(authUserId);
    if (!user) {
      throw new SupabaseAuthError('Supabase Auth user not found.', 404);
    }
    user.passwordHash = hashPassword(newPassword);
    return;
  }

  await withAdminClientRetry((admin) =>
    admin.auth.admin.updateUserById(authUserId, {
      password: newPassword,
      email_confirm: true,
    }),
  );
}

export async function signInWithSupabasePassword(
  rawEmail: string,
  password: string,
): Promise<SupabaseSessionTokens> {
  const email = rawEmail.trim().toLowerCase();

  if (isMemoryTestMode()) {
    const authUserId = memoryAuthUsersByEmail.get(email);
    const user = authUserId ? memoryAuthUsers.get(authUserId) : undefined;
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new SupabaseAuthError('Invalid email or password.', 401);
    }
    if (!user.emailConfirmed) {
      throw new SupabaseAuthError('Email not confirmed.', 400);
    }
    const sessionId = crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + TEST_ACCESS_TTL_SEC;
    const refreshToken = `sb_ref_${crypto.randomBytes(24).toString('hex')}`;
    memoryAuthSessions.set(sessionId, {
      id: sessionId,
      userId: user.id,
      email: user.email,
      refreshToken,
      expiresAtMs: Date.now() + TEST_REFRESH_TTL_MS,
      revokedAt: null,
    });
    memoryRefreshLookup.set(refreshToken, sessionId);
    const accessToken = signTestEs256Jwt({
      aud: 'authenticated',
      exp: expSec,
      iat: nowSec,
      iss: 'https://test.supabase.co/auth/v1',
      sub: user.id,
      email: user.email,
      role: 'authenticated',
      session_id: sessionId,
      app_metadata: { app_user_id: user.appUserId },
    });
    return {
      authUserId: user.id,
      email: user.email,
      sessionId,
      accessToken,
      refreshToken,
      expiresAt: expSec * 1000,
    };
  }

  const client = createStatelessAnonClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) {
    const status = error?.status === 400 ? 401 : error?.status ?? 401;
    throw new SupabaseAuthError('Invalid email or password.', status);
  }
  const sessionId =
    extractSessionIdFromJwt(data.session.access_token) || crypto.randomUUID();
  const expiresAt = data.session.expires_at
    ? data.session.expires_at * 1000
    : Date.now() + 1000 * 60 * 30;
  return {
    authUserId: data.user.id,
    email: (data.user.email || email).trim().toLowerCase(),
    sessionId,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt,
  };
}

export async function refreshSupabaseSession(
  refreshToken: string,
): Promise<SupabaseSessionTokens> {
  if (isMemoryTestMode()) {
    const sid = memoryRefreshLookup.get(refreshToken);
    const sess = sid ? memoryAuthSessions.get(sid) : undefined;
    if (!sess || sess.revokedAt || sess.expiresAtMs <= Date.now()) {
      throw new SupabaseAuthError('Session expired or invalid refresh token.', 401);
    }
    const user = memoryAuthUsers.get(sess.userId);
    if (!user) {
      throw new SupabaseAuthError('Account unavailable.', 401);
    }
    // Rotate refresh token (previous token immediately invalidated)
    memoryRefreshLookup.delete(sess.refreshToken);
    const nextRefresh = `sb_ref_${crypto.randomBytes(24).toString('hex')}`;
    sess.refreshToken = nextRefresh;
    sess.expiresAtMs = Date.now() + TEST_REFRESH_TTL_MS;
    memoryRefreshLookup.set(nextRefresh, sess.id);

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + TEST_ACCESS_TTL_SEC;
    const accessToken = signTestEs256Jwt({
      aud: 'authenticated',
      exp: expSec,
      iat: nowSec,
      iss: 'https://test.supabase.co/auth/v1',
      sub: user.id,
      email: user.email,
      role: 'authenticated',
      session_id: sess.id,
      app_metadata: { app_user_id: user.appUserId },
    });
    return {
      authUserId: user.id,
      email: user.email,
      sessionId: sess.id,
      accessToken,
      refreshToken: nextRefresh,
      expiresAt: expSec * 1000,
    };
  }

  const client = createStatelessAnonClient();
  const { data, error } = await client.auth.refreshSession({
    refresh_token: refreshToken,
  });
  if (error || !data.session || !data.user) {
    throw new SupabaseAuthError(
      'Session expired or refresh token already rotated. Please sign in again.',
      401,
    );
  }
  const sessionId =
    extractSessionIdFromJwt(data.session.access_token) || crypto.randomUUID();
  const expiresAt = data.session.expires_at
    ? data.session.expires_at * 1000
    : Date.now() + 1000 * 60 * 30;
  return {
    authUserId: data.user.id,
    email: (data.user.email || '').trim().toLowerCase(),
    sessionId,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt,
  };
}

export async function signOutSupabaseSession(params: {
  accessToken?: string | null;
  authUserId?: string | null;
  scope: 'local' | 'global';
}): Promise<void> {
  if (isMemoryTestMode()) {
    const nowIso = new Date().toISOString();
    if (params.scope === 'global' && params.authUserId) {
      for (const sess of memoryAuthSessions.values()) {
        if (sess.userId === params.authUserId && !sess.revokedAt) {
          sess.revokedAt = nowIso;
          memoryRefreshLookup.delete(sess.refreshToken);
        }
      }
      return;
    }
    if (params.accessToken) {
      const sid = extractSessionIdFromJwt(params.accessToken);
      const sess = sid ? memoryAuthSessions.get(sid) : undefined;
      if (sess && !sess.revokedAt) {
        sess.revokedAt = nowIso;
        memoryRefreshLookup.delete(sess.refreshToken);
      }
    }
    return;
  }

  const { url, publishableKey } = getSupabaseConfig();
  if (params.scope === 'global' && params.authUserId) {
    try {
      const admin = createStatelessAdminClient();
      await admin.auth.admin.signOut(params.authUserId, 'global');
    } catch {
      // ignore if secret key unavailable
    }
    return;
  }

  if (params.accessToken && url && publishableKey) {
    try {
      await fetch(`${url}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: {
          apikey: publishableKey,
          Authorization: `Bearer ${params.accessToken}`,
        },
      });
    } catch {
      // non-fatal network signout failure
    }
  }
}

export async function seedTestSupabaseUser(params: {
  email: string;
  password: string;
  fullName: string;
  appUserId: string;
  emailConfirmed?: boolean;
}): Promise<string> {
  if (!isMemoryTestMode()) {
    throw new Error('seedTestSupabaseUser may only be called in INNOVNEXUS_TEST_MEMORY=1 mode.');
  }
  const email = params.email.trim().toLowerCase();
  const existing = memoryAuthUsersByEmail.get(email);
  if (existing) return existing;
  const authUserId = crypto.randomUUID();
  memoryAuthUsers.set(authUserId, {
    id: authUserId,
    email,
    passwordHash: hashPassword(params.password),
    fullName: params.fullName,
    appUserId: params.appUserId,
    emailConfirmed: params.emailConfirmed ?? true,
    createdAt: new Date().toISOString(),
  });
  memoryAuthUsersByEmail.set(email, authUserId);
  return authUserId;
}

export function issueExpiredTestTokens(params: {
  authUserId: string;
  email: string;
}): { token: string; refreshToken: string } {
  if (!isMemoryTestMode()) {
    throw new Error('issueExpiredTestTokens may only be called in INNOVNEXUS_TEST_MEMORY=1 mode.');
  }
  const sessionId = crypto.randomUUID();
  const pastSec = Math.floor(Date.now() / 1000) - 60;
  const refreshToken = `sb_ref_expired_${crypto.randomBytes(16).toString('hex')}`;
  memoryAuthSessions.set(sessionId, {
    id: sessionId,
    userId: params.authUserId,
    email: params.email.trim().toLowerCase(),
    refreshToken,
    expiresAtMs: Date.now() - 5000,
    revokedAt: null,
  });
  memoryRefreshLookup.set(refreshToken, sessionId);
  const token = signTestEs256Jwt({
    aud: 'authenticated',
    exp: pastSec,
    iat: pastSec - 1800,
    iss: 'https://test.supabase.co/auth/v1',
    sub: params.authUserId,
    email: params.email.trim().toLowerCase(),
    role: 'authenticated',
    session_id: sessionId,
  });
  return { token, refreshToken };
}
