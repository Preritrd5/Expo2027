import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { User, UserRole } from '../src/shared/types.ts';
import { getTabSessionBinding } from './services/sessionService.ts';
import { verifySupabaseJwt } from './services/supabaseAuth.ts';

export function getServerSigningSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  const serverKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.ADMIN_PASSCODE?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    process.env.VERCEL_PROJECT_ID?.trim();
  if (serverKey) {
    return crypto
      .createHash('sha256')
      .update(`innovnexus-signing-key:${serverKey}`)
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

export const SESSION_COOKIE_NAME = 'inx_session';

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
  sub: string; // public.users.id (TEXT application user ID)
  authUserId: string; // Supabase auth.users.id (UUID)
  email: string;
  role: UserRole;
  isDemo?: boolean;
  sid?: string; // Supabase auth.sessions.id
  exp: number;
}

export interface AuthedRequest extends Request {
  auth?: TokenPayload;
}

/**
 * Legacy scrypt password utilities retained strictly for verifying pre-migration
 * custom password hashes during one-time transparent migration into Supabase Native Auth.
 */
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

export type AuthUserResolver = (
  authUserId: string,
) => User | null;

export type AccountActiveValidator = (
  userId: string,
  role: UserRole,
) => { ok: boolean; status?: number; error?: string };

let authUserResolver: AuthUserResolver | null = null;
let accountActiveValidator: AccountActiveValidator | null = null;

export function setAuthRuntimeHooks(hooks: {
  resolveAppUserByAuthId: AuthUserResolver;
  validateAccountRole: AccountActiveValidator;
} | null): void {
  authUserResolver = hooks?.resolveAppUserByAuthId ?? null;
  accountActiveValidator = hooks?.validateAccountRole ?? null;
}

const VALID_ROLES = new Set<UserRole>(['admin', 'student', 'volunteer', 'judge']);

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const bearerToken =
    header && header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
  if (!bearerToken) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  void (async () => {
    const claims = await verifySupabaseJwt(bearerToken);
    if (!claims) {
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    const appUser = authUserResolver ? authUserResolver(claims.authUserId) : null;
    if (!appUser || appUser.isDemo) {
      res.status(403).json({
        error: 'No authorized application registration is linked to this authentication identity.',
      });
      return;
    }

    let resolvedRole: UserRole = appUser.role;
    const requestedHeaderRole = req.headers['x-active-role'];
    const clientRequestedRole =
      typeof requestedHeaderRole === 'string' && VALID_ROLES.has(requestedHeaderRole as UserRole)
        ? (requestedHeaderRole as UserRole)
        : undefined;

    if (claims.sessionId) {
      const binding = await getTabSessionBinding(claims.sessionId);
      if (binding.found) {
        if (!binding.active) {
          res.status(401).json({ error: 'Session expired or signed out' });
          return;
        }
        if (binding.userId && binding.userId !== appUser.id) {
          res.status(401).json({ error: 'Session identity mismatch' });
          return;
        }
        if (binding.role) {
          if (clientRequestedRole && clientRequestedRole !== binding.role) {
            res.status(403).json({ error: 'Session role mismatch for this browser tab.' });
            return;
          }
          resolvedRole = binding.role;
        }
      } else if (clientRequestedRole) {
        resolvedRole = clientRequestedRole;
      }
    } else if (clientRequestedRole) {
      resolvedRole = clientRequestedRole;
    }

    if (accountActiveValidator) {
      const check = accountActiveValidator(appUser.id, resolvedRole);
      if (!check.ok) {
        res.status(check.status ?? 403).json({
          error: check.error ?? 'Portal access for this account has been disabled or revoked.',
        });
        return;
      }
    }

    req.auth = {
      sub: appUser.id,
      authUserId: claims.authUserId,
      email: appUser.email,
      role: resolvedRole,
      isDemo: false,
      sid: claims.sessionId ?? undefined,
      exp: claims.expMs,
    };
    next();
  })().catch(next);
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
