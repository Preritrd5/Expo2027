import crypto from 'crypto';
import type {
  AccountClaim,
  ExpoDatabase,
  User,
  UserRole,
  VerificationChallenge,
} from '../../src/shared/types.ts';
import { normalizeEmail, normalizeText } from '../../src/shared/teamImportSchema.ts';
import { generateId, hashPassword, verifyPassword } from '../auth.ts';
import { dispatchTransactionalEmail, isEmailDeliveryConfigured } from '../mailer.ts';
import { ensureDbShape, saveDb, userHasRole } from '../store.ts';
import {
  hashActivationToken,
  issueTokenForUser,
} from './teamService.ts';

export const OTP_TTL_MS = 1000 * 60 * 10; // 10 minutes
export const OTP_COOLDOWN_MS = 1000 * 45; // 45 seconds
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_RESENDS = 5;
export const PASSWORD_MIN_LENGTH = 8;

const OTP_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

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
    | 'pending_approval'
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

  const pendingClaim = (db.accountClaims ?? []).find(
    (c) => c.role === role && c.email.toLowerCase() === email && c.status === 'pending',
  );
  if (pendingClaim) {
    return { eligible: false, reason: 'pending_approval' };
  }

  if (existingUser) {
    if (existingUser.accountStatus === 'disabled' || existingUser.disabledRoles?.includes(role)) {
      return { eligible: false, reason: 'disabled' };
    }
    if (existingUser.accountStatus === 'pending_approval' && existingUser.role === role) {
      return { eligible: false, reason: 'pending_approval' };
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
    const leaderRecord = nameMatched.find((m) => m.isLeader);
    if (!leaderRecord) {
      return { eligible: false, reason: 'regular_member' };
    }
    const team = db.teams.find((t) => t.id === leaderRecord.teamId);
    if (!team || team.isActive === false) {
      return { eligible: false, reason: 'not_found' };
    }
    if (team.studentAccessDisabled) {
      return { eligible: false, reason: 'disabled' };
    }
    return {
      eligible: true,
      registrationId: leaderRecord.id,
      teamId: team.id,
      fullName: leaderRecord.fullName,
      phone: leaderRecord.phone,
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
 * Single-page administrator-preapproved Sign Up handler.
 * Validates matching registered name + email + active role eligibility,
 * prevents duplicates/password overwrites, and registers a pending account claim
 * awaiting administrator approval before Sign In access is enabled.
 */
export function submitDirectSignupClaim(
  db: ExpoDatabase,
  params: {
    fullName: string;
    email: string;
    role: PublicSignupRole;
    password: string;
  },
): {
  claimId: string;
  status: 'pending_approval';
  fullName: string;
  email: string;
  role: PublicSignupRole;
  message: string;
} {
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
      case 'pending_approval':
        throw new AuthWorkflowError(
          'An account claim for this registration has already been submitted and is awaiting administrator approval.',
          409,
        );
      case 'already_activated':
        throw new AuthWorkflowError(
          'This account is already activated for this role. Sign in or use Forgot Password.',
          409,
        );
      case 'admin_conflict':
        throw new AuthWorkflowError(
          'This email belongs to an administrator account.',
          403,
        );
      default:
        throw new AuthWorkflowError(
          'No matching active registration was found for the entered name, email, and role. Verify your details or contact your event administrator.',
          403,
        );
    }
  }

  const nowIso = new Date().toISOString();
  const claimId = generateId('clm');

  if (eligibility.existingUser) {
    const existing = eligibility.existingUser;
    if (!verifyPassword(params.password, existing.passwordHash)) {
      throw new AuthWorkflowError(
        'An active Innovnexus account already uses this email. Enter your existing account password to link this newly registered role.',
        401,
      );
    }
    const claim: AccountClaim = {
      id: claimId,
      email,
      fullName: eligibility.fullName || cleanName,
      role: params.role,
      registrationId: eligibility.registrationId!,
      ...(eligibility.teamId ? { teamId: eligibility.teamId } : {}),
      userId: existing.id,
      passwordHash: '',
      usesExistingAccount: true,
      status: 'pending',
      submittedAt: nowIso,
    };
    db.accountClaims!.push(claim);
    saveDb();
  } else {
    const passwordHash = hashPassword(params.password);
    const pendingUser: User = {
      id: generateId('usr'),
      email,
      passwordHash,
      role: params.role,
      authorizedRoles: [params.role],
      fullName: eligibility.fullName || cleanName,
      phone: eligibility.phone,
      emailVerified: false,
      isDemo: false,
      isActive: false,
      accountStatus: 'pending_approval',
      invitationStatus: 'pending',
      createdAt: nowIso,
    };
    const claim: AccountClaim = {
      id: claimId,
      email,
      fullName: pendingUser.fullName,
      role: params.role,
      registrationId: eligibility.registrationId!,
      ...(eligibility.teamId ? { teamId: eligibility.teamId } : {}),
      userId: pendingUser.id,
      passwordHash,
      usesExistingAccount: false,
      status: 'pending',
      submittedAt: nowIso,
    };
    db.users.push(pendingUser);
    db.accountClaims!.push(claim);
    saveDb();
  }

  return {
    claimId,
    status: 'pending_approval',
    fullName: eligibility.fullName || cleanName,
    email,
    role: params.role,
    message:
      'Account request submitted. Once approved by the event administrator, you can sign in directly with your created password.',
  };
}

export function reviewAccountClaim(
  db: ExpoDatabase,
  params: {
    claimId?: string;
    registrationId?: string;
    role: PublicSignupRole;
    action: 'approve' | 'reject';
    reviewerEmail: string;
    reason?: string;
  },
): { claim: AccountClaim; status: 'approved' | 'rejected' } {
  ensureDbShape(db);
  const claim = [...(db.accountClaims ?? [])]
    .reverse()
    .find((c) => {
      if (c.status !== 'pending' || c.role !== params.role) return false;
      if (params.claimId) return c.id === params.claimId;
      if (params.registrationId) return c.registrationId === params.registrationId;
      return false;
    });

  if (!claim) {
    throw new AuthWorkflowError('No pending account claim found for this registration.', 404);
  }

  const nowIso = new Date().toISOString();

  if (params.action === 'reject') {
    claim.status = 'rejected';
    claim.reviewedAt = nowIso;
    claim.reviewedBy = params.reviewerEmail;
    claim.rejectionReason = params.reason || 'Rejected by administrator.';
    if (!claim.usesExistingAccount && claim.userId) {
      // Remove unactivated pending user record cleanly while preserving claim log
      db.users = db.users.filter((u) => u.id !== claim.userId || u.isActive);
    }
    saveDb();
    return { claim, status: 'rejected' };
  }

  // Revalidate active registration record before approving portal access
  let regValid = false;
  if (claim.role === 'student') {
    const member = db.members.find(
      (m) =>
        m.id === claim.registrationId &&
        m.isLeader &&
        m.email.toLowerCase() === claim.email.toLowerCase(),
    );
    const team = member ? db.teams.find((t) => t.id === member.teamId) : undefined;
    regValid = Boolean(member && team && team.isActive !== false && !team.studentAccessDisabled);
  } else if (claim.role === 'volunteer') {
    const vol = (db.volunteers ?? []).find(
      (v) => v.id === claim.registrationId && v.email.toLowerCase() === claim.email.toLowerCase(),
    );
    regValid = Boolean(vol && vol.isActive);
  } else {
    const judge = db.judges.find(
      (j) => j.id === claim.registrationId && j.email.toLowerCase() === claim.email.toLowerCase(),
    );
    regValid = Boolean(judge && judge.isActive !== false);
  }

  if (!regValid) {
    claim.status = 'rejected';
    claim.reviewedAt = nowIso;
    claim.reviewedBy = params.reviewerEmail;
    claim.rejectionReason = 'Registration record is no longer active or eligible.';
    if (!claim.usesExistingAccount && claim.userId) {
      db.users = db.users.filter((u) => u.id !== claim.userId || u.isActive);
    }
    saveDb();
    throw new AuthWorkflowError(
      'Cannot approve: registration record was changed, removed, or disabled.',
      409,
    );
  }

  let user = claim.userId ? db.users.find((u) => u.id === claim.userId) : undefined;
  if (!user && !claim.usesExistingAccount) {
    user = {
      id: generateId('usr'),
      email: claim.email,
      passwordHash: claim.passwordHash,
      role: claim.role,
      authorizedRoles: [claim.role],
      fullName: claim.fullName,
      emailVerified: false,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      invitationStatus: 'activated',
      createdAt: nowIso,
    };
    db.users.push(user);
    claim.userId = user.id;
  } else if (user) {
    const roles = new Set<UserRole>([user.role, ...(user.authorizedRoles ?? [])]);
    roles.add(claim.role);
    user.authorizedRoles = Array.from(roles);
    user.disabledRoles = (user.disabledRoles ?? []).filter((r) => r !== claim.role);
    user.isActive = true;
    user.accountStatus = 'activated';
    user.invitationStatus = 'activated';
  }

  if (claim.role === 'student') {
    const member = db.members.find((m) => m.id === claim.registrationId && m.isLeader);
    if (member && user) member.userId = user.id;
  } else if (claim.role === 'volunteer') {
    const vol = (db.volunteers ?? []).find((v) => v.id === claim.registrationId);
    if (vol && user) vol.userId = user.id;
  } else {
    const judge = db.judges.find((j) => j.id === claim.registrationId);
    if (judge && user) judge.userId = user.id;
  }

  claim.status = 'approved';
  claim.reviewedAt = nowIso;
  claim.reviewedBy = params.reviewerEmail;
  saveDb();

  return { claim, status: 'approved' };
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
  db: ExpoDatabase,
  params: { email: string; appOrigin: string },
): Promise<{ ok: true; delivered: boolean; configured: boolean; message: string }> {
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
    subject: 'Innovnexus Password Recovery',
    text: `Hello ${user.fullName},\n\nYour Innovnexus password recovery verification code is: ${otp}\n\nOr use this single-use link (expires in 10 minutes / 2 hours):\n${resetUrl}`,
    html: `<p>Hello ${user.fullName},</p><p>Your Innovnexus password recovery verification code is:</p><p style="font-size:24px;font-weight:700;letter-spacing:4px;">${otp}</p><p>Or reset your password using this single-use link:</p><p><a href="${resetUrl}">Reset Password</a></p>`,
  });

  if (!mailRes.sent) {
    for (const tok of db.activationTokens!) {
      if (tok.userId === user.id && tok.kind === 'password_reset' && !tok.usedAt) {
        tok.usedAt = new Date(now).toISOString();
      }
    }
    saveDb();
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
  saveDb();

  return {
    ok: true,
    delivered: true,
    configured: true,
    message: neutralMessage,
  };
}

export function verifyPasswordRecoveryOtp(
  db: ExpoDatabase,
  params: { email: string; code: string },
): { resetToken: string } {
  ensureDbShape(db);
  const email = normalizeEmail(params.email);
  const challenge = getLatestActiveChallenge(db, email, 'password_reset', 'password_reset');

  if (!challenge || challenge.usedAt) {
    throw new AuthWorkflowError('Recovery code is invalid or expired.', 400);
  }
  if (new Date(challenge.expiresAt).getTime() < Date.now()) {
    challenge.usedAt = new Date().toISOString();
    saveDb();
    throw new AuthWorkflowError('Recovery code has expired. Request a new code.', 410);
  }
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    challenge.usedAt = new Date().toISOString();
    saveDb();
    throw new AuthWorkflowError('Too many invalid recovery attempts. Request a new code.', 429);
  }

  const submittedHash = hashOtpCode(challenge.id, email, 'password_reset', params.code.trim());
  if (!timingSafeHexEqual(submittedHash, challenge.codeHash)) {
    challenge.attempts += 1;
    if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
      challenge.usedAt = new Date().toISOString();
    }
    saveDb();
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
    saveDb();
    throw new AuthWorkflowError('Account unavailable for password recovery.', 403);
  }

  const rawResetToken = issueTokenForUser(db, user, 'password_reset');
  challenge.usedAt = new Date().toISOString();
  saveDb();
  return { resetToken: rawResetToken };
}
