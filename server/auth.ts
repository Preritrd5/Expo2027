import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { UserRole } from '../src/shared/types.ts';
import { isSessionActive } from './services/sessionService.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : process.env.VERCEL
      ? crypto
          .createHash('sha256')
          .update(
            process.env.VERCEL_PROJECT_ID ||
              process.env.ADMIN_PASSCODE ||
              process.env.ADMIN_PASSWORD ||
              'innovnexus-vercel-session-secret',
          )
          .digest('hex')
      : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12;
export const SESSION_COOKIE_NAME = 'inx_session';

export function parseSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name === SESSION_COOKIE_NAME) {
      const val = part.slice(eq + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, req: Request): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isSecure),
    path: '/',
    maxAge: TOKEN_TTL_MS,
  });
}

export function clearSessionCookie(res: Response, req: Request): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isSecure),
    path: '/',
  });
}

export interface TokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  isDemo?: boolean;
  sid?: string;
  tokenType?: 'access' | 'refresh';
  gen?: number;
  exp: number;
}

export interface AuthedRequest extends Request {
  auth?: TokenPayload;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function verifyAdminPasscode(input: string): boolean {
  const configured = process.env.ADMIN_PASSCODE?.trim();
  if (!configured) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signToken(
  payload: Omit<TokenPayload, 'exp'>,
  options?: { expiresInMs?: number },
): string {
  const ttl = options?.expiresInMs ?? TOKEN_TTL_MS;
  const fullPayload: TokenPayload = { ...payload, exp: Date.now() + ttl };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.sub || !parsed.role || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const bearerToken =
    header && header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
  if (!bearerToken) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyToken(bearerToken);
  if (!payload || payload.tokenType === 'refresh') {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  if (payload.isDemo) {
    res.status(403).json({ error: 'Demo sessions are disabled.' });
    return;
  }

  if (payload.sid) {
    void isSessionActive(payload.sid)
      .then((active) => {
        if (!active) {
          res.status(401).json({ error: 'Session expired or signed out' });
          return;
        }
        req.auth = payload;
        next();
      })
      .catch(next);
    return;
  }

  req.auth = payload;
  next();
}

export function requireRole(...allowed: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.auth.isDemo) {
      res.status(403).json({ error: 'Demo sessions are disabled.' });
      return;
    }
    if (!allowed.includes(req.auth.role)) {
      res.status(403).json({ error: 'Access denied for your role' });
      return;
    }
    next();
  };
}

export function generateOpaqueToken(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}
