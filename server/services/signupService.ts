import crypto from 'crypto';
import type {
  ExpoDatabase,
  User,
  UserRole,
  VerificationChallenge,
} from '../../src/shared/types.ts';
import { normalizeEmail, normalizeText } from '../../src/shared/teamImportSchema.ts';
import { generateId, getServerSigningSecret, verifyPassword } from '../auth.ts';
import { dispatchTransactionalEmail, isEmailDeliveryConfigured } from '../mailer.ts';
import { ensureDbShape, runDbMutation, saveDb, userHasRole } from '../store.ts';
import {
  SupabaseAuthError,
  deleteSupabaseAuthUser,
  provisionSupabaseAuthUser,
  signInWithSupabasePassword,
  signOutSupabaseSession,
} from './supabaseAuth.ts';
import { issueTokenForUser } from './teamService.ts';

export const SUPABASE_AUTH_SENTINEL_HASH = '__SUPABASE_AUTH__';

export const OTP_TTL_MS = 1000 * 60 * 10; // 10 minutes
export const OTP_COOLDOWN_MS = 1000 * 45; // 45 seconds
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_RESENDS = 5;
export const PASSWORD_MIN_LENGTH = 8;

const OTP_SECRET = getServerSigningSecret();
const signupLocks = new Map<string, Promise<unknown>>();

function withEmailSignupLock<T>(email: string, fn: () => Promise<T>): Promise<T> {
  const key = email.trim().toLowerCase();
  const prev = signupLocks.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.then(
    () => {
      if (signupLocks.get(key) === tail) signupLocks.delete(key);
    },
    () => {
      if (signupLocks.get(key) === tail) signupLocks.delete(key);
    },
  );
  signupLocks.set(key, tail);
  return next;
}

export type PublicSignupRole = 'student' | 'volunteer' | 'judge';

export class AuthWorkflowError extends Error {
  status: number;
  deliveryFailed?: boolean;
  retryAfterSeconds?: number;
  code?: string;

  constructor(
    message: string,
    status = 400,
    opts?: { deliveryFailed?: boolean; retryAfterSeconds?: number; code?: string },
  ) {
    super(message);
    this.status = status;
    this.deliveryFailed = opts?.deliveryFailed;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
    this.code = opts?.code;
  }
}

export function validateNewPasswordPolicy(password: string): string | null {
  if (!password || password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

function hashOtpCode(challengeId: string, email: string, role: string, code: string): string {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${challengeId}|${email.toLowerCase()}|${role}|${code}`)
    .digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface DirectEligibilityResult {
  eligible: boolean;
  reason?:
    | 'not_found'
    | 'regular_member'
    | 'disabled'
    | 'already_activated'
    | 'admin_conflict';
  registrationId?: string;
  teamId?: string;
  fullName?: string;
  phone?: string;
  existingUser?: User;
}

export function checkDirectSignupEligibility(
  db: ExpoDatabase,
  role: PublicSignupRole,
  rawName: string,
  rawEmail: string,
): DirectEligibilityResult {
  ensureDbShape(db);
  const email = normalizeEmail(rawEmail);
  const cleanName = normalizeText(rawName).toLowerCase();

  const existingUser = db.users.find((u) => !u.isDemo && u.email.toLowerCase() === email);
  if (existingUser?.role === 'admin') {
    return { eligible: false, reason: 'admin_conflict' };
  }

  if (existingUser) {
    if (existingUser.accountStatus === 'disabled' || existingUser.disabledRoles?.includes(role)) {
      return { eligible: false, reason: 'disabled' };
    }
    if (userHasRole(existingUser, role)) {
      return { eligible: false, reason: 'already_activated', existingUser };
    }
  }

  if (role === 'student') {
    const matches = db.members.filter((m) => m.email.toLowerCase() === email);
    const nameMatched = matches.filter(
      (m) => normalizeText(m.fullName).toLowerCase() === cleanName,
    );
    if (nameMatched.length === 0) {
      return { eligible: false, reason: 'not_found' };
    }
    const leaderMatches = nameMatched.filter((m) => m.isLeader);
    if (leaderMatches.length === 0) {
      return { eligible: false, reason: 'regular_member' };
    }
    const activeEnabledLeader = leaderMatches.find((m) => {
      const t = db.teams.find((x) => x.id === m.teamId);
      return t && t.isActive !== false && !t.studentAccessDisabled;
    });
    if (!activeEnabledLeader) {
      const anyActiveDisabled = leaderMatches.some((m) => {
        const t = db.teams.find((x) => x.id === m.teamId);
        return t && t.isActive !== false && Boolean(t.studentAccessDisabled);
      });
      return {
        eligible: false,
        reason: anyActiveDisabled ? 'disabled' : 'not_found',
      };
    }
    const team = db.teams.find((t) => t.id === activeEnabledLeader.teamId)!;
    return {
      eligible: true,
      registrationId: activeEnabledLeader.id,
      teamId: team.id,
      fullName: activeEnabledLeader.fullName,
      phone: activeEnabledLeader.phone,
      existingUser,
    };
  }

  if (role === 'volunteer') {
    const vol = (db.volunteers ?? []).find(
      (v) =>
        v.email.toLowerCase() === email &&
        normalizeText(v.fullName).toLowerCase() === cleanName,
    );
    if (!vol) {
      return { eligible: false, reason: 'not_found' };
    }
    if (!vol.isActive) {
      return { eligible: false, reason: 'disabled' };
    }
    return {
      eligible: true,
      registrationId: vol.id,
      fullName: vol.fullName,
      phone: vol.phone,
      existingUser,
    };
  }

  const judge = db.judges.find(
    (j) =>
      j.email.toLowerCase() === email &&
      normalizeText(j.fullName).toLowerCase() === cleanName,
  );
  if (!judge) {
    return { eligible: false, reason: 'not_found' };
  }
  if (judge.isActive === false) {
    return { eligible: false, reason: 'disabled' };
  }
  return {
    eligible: true,
    registrationId: judge.id,
    fullName: judge.fullName,
    phone: judge.phone,
    existingUser,
  };
}

/**
 * Migrates a pre-existing `legacy_pending` custom-auth user into Supabase Native Auth
 * using their verified working password (never decrypting hashes or using shared defaults).
 */
export async function migrateLegacyUserToSupabase(
  user: User,
  plainPassword: string,
): Promise<void> {
  if (user.authUserId) return;
  if (!verifyPassword(plainPassword, user.passwordHash)) {
    throw new AuthWorkflowError('Invalid email or password.', 401);
  }
  try {
    const provisioned = await provisionSupabaseAuthUser({
      email: user.email,
      password: plainPassword,
      fullName: user.fullName,
      appUserId: user.id,
    });
    user.authUserId = provisioned.authUserId;
    user.authProvider = 'supabase';
    user.migratedToSupabaseAt = new Date().toISOString();
    user.passwordHash = SUPABASE_AUTH_SENTINEL_HASH;
    await saveDb();
  } catch (err) {
    if (
      err instanceof SupabaseAuthError &&
      (err.status === 409 ||
        err.code === 'supabase_secret_invalid' ||
        err.code === 'supabase_secret_missing')
    ) {
      const verified = await signInWithSupabasePassword(user.email, plainPassword).catch(() => null);
      if (verified) {
        await signOutSupabaseSession({
          accessToken: verified.accessToken,
          authUserId: verified.authUserId,
          scope: 'local',
        });
        user.authUserId = verified.authUserId;
        user.authProvider = 'supabase';
        user.migratedToSupabaseAt = new Date().toISOString();
        user.passwordHash = SUPABASE_AUTH_SENTINEL_HASH;
        await saveDb();
        return;
      }
      if (err.status === 409) {
        throw new AuthWorkflowError('Invalid email or password.', 401);
      }
    }
    if (err instanceof SupabaseAuthError) {
      throw new AuthWorkflowError(err.message, err.status);
    }
    throw err;
  }
}

/**
 * Single-page administrator-preapproved Sign Up handler.
 * Validates matching registered name + email + active role eligibility,
 * prevents duplicates/password overwrites, provisions a confirmed identity in
 * Supabase Native Auth, and atomically links it to the pre-registered profile.
 */
export async function createDirectAccount(
  _db: ExpoDatabase,
  params: {
    fullName: string;
    email: string;
    role: PublicSignupRole;
    password: string;
  },
): Promise<{
  ok: true;
  status: 'activated';
  fullName: string;
  email: string;
  role: PublicSignupRole;
  message: string;
}> {
  return withEmailSignupLock(normalizeEmail(params.email), () =>
    runDbMutation(async (db) => {
      ensureDbShape(db);
      const email = normalizeEmail(params.email);
      const cleanName = normalizeText(params.fullName);

    if (cleanName.length < 2 || cleanName.length > 120) {
      throw new AuthWorkflowError('Enter your registered full name (2–120 characters).', 400);
    }
    const pwErr = validateNewPasswordPolicy(params.password);
    if (pwErr) {
      throw new AuthWorkflowError(pwErr, 400);
    }

    const eligibility = checkDirectSignupEligibility(db, params.role, cleanName, email);
    if (!eligibility.eligible) {
      switch (eligibility.reason) {
        case 'regular_member':
          throw new AuthWorkflowError(
            'Student Portal access is restricted to designated team leaders. Regular team members keep individual QR passes and certificates without separate portal logins.',
            403,
          );
        case 'disabled':
          throw new AuthWorkflowError(
            'Registration access for this role has been disabled. Contact your event administrator.',
            403,
          );
        case 'already_activated':
          throw new AuthWorkflowError(
            'An account has already been created for this registration. Please sign in or use Forgot Password.',
            409,
          );
        case 'admin_conflict':
          throw new AuthWorkflowError(
            'This email belongs to an administrator account.',
            403,
          );
        default:
          throw new AuthWorkflowError(
            'You are Not a Registered Judge Or Voluneeter for this event!!!!',
            403,
          );
      }
    }

    const nowIso = new Date().toISOString();
    let targetUser: User;
    let newlyProvisionedAuthId: string | null = null;

    if (eligibility.existingUser) {
      const existing = eligibility.existingUser;
      if (existing.authUserId) {
        const verified = await signInWithSupabasePassword(email, params.password).catch(() => null);
        if (!verified || verified.authUserId !== existing.authUserId) {
          throw new AuthWorkflowError(
            'An account already uses this email. Enter your existing account password to link this newly registered role.',
            401,
          );
        }
        await signOutSupabaseSession({
          accessToken: verified.accessToken,
          authUserId: verified.authUserId,
          scope: 'local',
        });
      } else {
        try {
          await migrateLegacyUserToSupabase(existing, params.password);
        } catch (err) {
          if (err instanceof AuthWorkflowError && err.status === 401) {
            throw new AuthWorkflowError(
              'An account already uses this email. Enter your existing account password to link this newly registered role.',
              401,
            );
          }
          throw err;
        }
      }

      const roles = new Set<UserRole>([existing.role, ...(existing.authorizedRoles ?? [])]);
      roles.add(params.role);
      existing.authorizedRoles = Array.from(roles);
      existing.disabledRoles = (existing.disabledRoles ?? []).filter((r) => r !== params.role);
      existing.isActive = true;
      existing.accountStatus = 'activated';
      existing.invitationStatus = 'activated';
      targetUser = existing;
    } else {
      const appUserId = generateId('usr');
      let provisioned: { authUserId: string; email: string };
      try {
        provisioned = await provisionSupabaseAuthUser({
          email,
          password: params.password,
          fullName: eligibility.fullName || cleanName,
          appUserId,
        });
      } catch (err) {
        if (err instanceof SupabaseAuthError) {
          throw new AuthWorkflowError(err.message, err.status);
        }
        throw err;
      }

      newlyProvisionedAuthId = provisioned.authUserId;
      targetUser = {
        id: appUserId,
        authUserId: provisioned.authUserId,
        authProvider: 'supabase',
        migratedToSupabaseAt: nowIso,
        email,
        passwordHash: SUPABASE_AUTH_SENTINEL_HASH,
        role: params.role,
        authorizedRoles: [params.role],
        fullName: eligibility.fullName || cleanName,
        phone: eligibility.phone,
        emailVerified: false,
        isDemo: false,
        isActive: true,
        accountStatus: 'activated',
        invitationStatus: 'activated',
        createdAt: nowIso,
      };
      db.users.push(targetUser);
    }

    if (params.role === 'student') {
      for (const m of db.members) {
        if (
          m.isLeader &&
          (m.id === eligibility.registrationId || m.email.toLowerCase() === email)
        ) {
          const team = db.teams.find((t) => t.id === m.teamId);
          if (team && team.isActive !== false && !team.studentAccessDisabled) {
            m.userId = targetUser.id;
          }
        }
      }
    } else if (params.role === 'volunteer') {
      const vol = (db.volunteers ?? []).find((v) => v.id === eligibility.registrationId);
      if (vol) vol.userId = targetUser.id;
    } else {
      const judge = db.judges.find((j) => j.id === eligibility.registrationId);
      if (judge) judge.userId = targetUser.id;
    }

    try {
      await saveDb();
    } catch (err) {
      if (newlyProvisionedAuthId) {
        db.users = db.users.filter((u) => u.id !== targetUser.id);
        await deleteSupabaseAuthUser(newlyProvisionedAuthId);
      }
      throw err;
    }

    return {
      ok: true,
      status: 'activated',
      fullName: targetUser.fullName,
      email,
      role: params.role,
      message: 'Account created successfully. Please sign in.',
    };
    }),
  );
}

function getLatestActiveChallenge(
  db: ExpoDatabase,
  email: string,
  role: UserRole | 'password_reset',
  purpose: 'signup' | 'password_reset',
): VerificationChallenge | undefined {
  const cleanEmail = normalizeEmail(email);
  return [...(db.verificationChallenges ?? [])]
    .reverse()
    .find(
      (c) =>
        c.purpose === purpose &&
        c.role === role &&
        c.email.toLowerCase() === cleanEmail &&
        !c.usedAt,
    );
}

export async function requestPasswordRecovery(
  _db: ExpoDatabase,
  params: { email: string; appOrigin: string },
): Promise<{ ok: true; delivered: boolean; configured: boolean; message: string }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const email = normalizeEmail(params.email);

    if (!isEmailDeliveryConfigured()) {
      throw new AuthWorkflowError(
        'Password recovery email delivery is unavailable because no server email provider is configured.',
        503,
        { deliveryFailed: true },
      );
    }

    const now = Date.now();
    const existingChallenge = getLatestActiveChallenge(db, email, 'password_reset', 'password_reset');
    if (existingChallenge) {
      const elapsed = now - new Date(existingChallenge.lastSentAt).getTime();
      if (elapsed < OTP_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_COOLDOWN_MS - elapsed) / 1000);
        throw new AuthWorkflowError(
          `Please wait ${waitSec} second(s) before requesting another recovery email.`,
          429,
          { retryAfterSeconds: waitSec },
        );
      }
    }

    const neutralMessage =
      'If an active account matches that email address, recovery instructions and a verification code have been sent.';

    const user = db.users.find(
      (u) =>
        !u.isDemo &&
        u.email.toLowerCase() === email &&
        u.isActive &&
        u.accountStatus !== 'disabled' &&
        u.accountStatus !== 'pending_approval' &&
        u.accountStatus !== 'pending_activation',
    );

    if (!user) {
      return {
        ok: true,
        delivered: true,
        configured: true,
        message: neutralMessage,
      };
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const challengeId = generateId('otp');
    const rawToken = issueTokenForUser(db, user, 'password_reset');
    const resetUrl = `${params.appOrigin.replace(/\/+$/, '')}/reset-password?token=${encodeURIComponent(rawToken)}`;

    const mailRes = await dispatchTransactionalEmail({
      to: user.email,
      subject: 'Project Expo 2027 Password Recovery',
      text: `Hello ${user.fullName},\n\nYour Project Expo 2027 password recovery verification code is: ${otp}\n\nOr use this single-use link (expires in 10 minutes / 2 hours):\n${resetUrl}`,
      html: `<p>Hello ${user.fullName},</p><p>Your Project Expo 2027 password recovery verification code is:</p><p style="font-size:24px;font-weight:700;letter-spacing:4px;">${otp}</p><p>Or reset your password using this single-use link:</p><p><a href="${resetUrl}">Reset Password</a></p>`,
    });

    if (!mailRes.sent) {
      for (const tok of db.activationTokens!) {
        if (tok.userId === user.id && tok.kind === 'password_reset' && !tok.usedAt) {
          tok.usedAt = new Date(now).toISOString();
        }
      }
      await saveDb();
      throw new AuthWorkflowError(
        mailRes.error || 'Could not deliver password recovery email. Please retry shortly.',
        503,
        { deliveryFailed: true },
      );
    }

    if (existingChallenge && !existingChallenge.usedAt) {
      existingChallenge.usedAt = new Date(now).toISOString();
    }

    db.verificationChallenges!.push({
      id: challengeId,
      email,
      role: 'password_reset',
      purpose: 'password_reset',
      registrationId: user.id,
      codeHash: hashOtpCode(challengeId, email, 'password_reset', otp),
      attempts: 0,
      resendCount: existingChallenge ? existingChallenge.resendCount + 1 : 0,
      lastSentAt: new Date(now).toISOString(),
      expiresAt: new Date(now + OTP_TTL_MS).toISOString(),
      createdAt: new Date(now).toISOString(),
    });
    await saveDb();

    return {
      ok: true,
      delivered: true,
      configured: true,
      message: neutralMessage,
    };
  });
}

export async function verifyPasswordRecoveryOtp(
  _db: ExpoDatabase,
  params: { email: string; code: string },
): Promise<{ resetToken: string }> {
  return runDbMutation(async (db) => {
    ensureDbShape(db);
    const email = normalizeEmail(params.email);
    const challenge = getLatestActiveChallenge(db, email, 'password_reset', 'password_reset');

    if (!challenge || challenge.usedAt) {
      throw new AuthWorkflowError('Recovery code is invalid or expired.', 400);
    }
    if (new Date(challenge.expiresAt).getTime() < Date.now()) {
      challenge.usedAt = new Date().toISOString();
      await saveDb();
      throw new AuthWorkflowError('Recovery code has expired. Request a new code.', 410);
    }
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      challenge.usedAt = new Date().toISOString();
      await saveDb();
      throw new AuthWorkflowError('Too many invalid recovery attempts. Request a new code.', 429);
    }

    const submittedHash = hashOtpCode(challenge.id, email, 'password_reset', params.code.trim());
    if (!timingSafeHexEqual(submittedHash, challenge.codeHash)) {
      challenge.attempts += 1;
      if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
        challenge.usedAt = new Date().toISOString();
      }
      await saveDb();
      throw new AuthWorkflowError('Invalid verification code.', 400);
    }

    const user = db.users.find(
      (u) =>
        u.id === challenge.registrationId &&
        !u.isDemo &&
        u.isActive &&
        u.accountStatus !== 'disabled',
    );
    if (!user) {
      challenge.usedAt = new Date().toISOString();
      await saveDb();
      throw new AuthWorkflowError('Account unavailable for password recovery.', 403);
    }

    const rawResetToken = issueTokenForUser(db, user, 'password_reset');
    challenge.usedAt = new Date().toISOString();
    await saveDb();
    return { resetToken: rawResetToken };
  });
}
