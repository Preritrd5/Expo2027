import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  clearSessionCookie,
  generateId,
  hashPassword,
  requireAuth,
  requireRole,
  setSessionCookie,
  signToken,
  verifyAdminPasscode,
  verifyPassword,
  type AuthedRequest,
} from '../auth.ts';
import { buildPublicSession, getDb, saveDb, userHasRole } from '../store.ts';
import { dispatchTransactionalEmail } from '../mailer.ts';
import {
  AuthWorkflowError,
  requestPasswordRecovery,
  reviewAccountClaim,
  submitDirectSignupClaim,
  validateNewPasswordPolicy,
  verifyPasswordRecoveryOtp,
} from '../services/signupService.ts';
import {
  createJudgesAtomic,
  createVolunteersAtomic,
  importedJudgesToDrafts,
  importedVolunteersToDrafts,
  setJudgeAccess,
  setVolunteerAccess,
} from '../services/registrationService.ts';
import {
  TeamCreationError,
  computeRoleAccountStatus,
  createTeamsWithParticipants,
  dispatchLeaderInvitation,
  ensureDatabaseShape,
  hashActivationToken,
  importedTeamsToDrafts,
  replaceTeamLeader,
  setTeamLeaderPortalAccess,
} from '../services/teamService.ts';
import {
  JUDGE_IMPORT_HEADERS,
  VOLUNTEER_IMPORT_HEADERS,
  validateJudgeRows,
  validateVolunteerRows,
  type JudgeImportHeader,
  type RawGenericSheetRow,
  type VolunteerImportHeader,
} from '../../src/shared/excelSchemas.ts';
import {
  MAX_IMPORT_ROWS,
  TEAM_IMPORT_HEADERS,
  generateClassName,
  groupAndValidateRawRows,
  normalizeEmail,
  normalizePhone,
  normalizeSrn,
  normalizeText,
  type RawSheetImportRow,
  type TeamImportHeader,
} from '../../src/shared/teamImportSchema.ts';

const router = Router();

function resolveAppOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const host = req.get('host') || 'localhost:3000';
  return `${req.protocol}://${host}`;
}

// ---------------------------------------------------------------------------
// Public overview (non-PII)
// ---------------------------------------------------------------------------
router.get('/public/overview', (_req, res) => {
  const db = getDb();
  res.json({
    config: db.config,
    totals: {
      teams: db.teams.length,
      students: db.members.length,
      rooms: db.rooms.length,
      judges: db.judges.length,
      present: db.members.filter((m) => m.present).length,
    },
  });
});

// ---------------------------------------------------------------------------
// Auth (Independent roles: student, volunteer, judge, admin)
// ---------------------------------------------------------------------------
router.get('/auth/status', (_req, res) => {
  const db = getDb();
  res.json({
    demoEnabled: false,
    adminClaimed: db.meta.adminClaimed,
    passcodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    rooms: db.rooms.map((r) => r.roomNo),
  });
});

router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const session = buildPublicSession(req.auth!.sub, req.auth!.role);
  if (!session) {
    res.status(401).json({ error: 'Account unavailable' });
    return;
  }
  const db = getDb();
  if (session.role === 'volunteer') {
    const vol = (db.volunteers ?? []).find(
      (v) => v.userId === session.id || v.email.toLowerCase() === session.email.toLowerCase(),
    );
    if (!vol || !vol.isActive) {
      res.status(403).json({ error: 'Volunteer portal access has been disabled.' });
      return;
    }
  }
  if (session.role === 'judge') {
    const judge = db.judges.find(
      (j) => j.userId === session.id || j.email.toLowerCase() === session.email.toLowerCase(),
    );
    if (!judge || judge.isActive === false) {
      res.status(403).json({ error: 'Judge portal access has been disabled.' });
      return;
    }
  }
  res.json({ user: session });
});

router.post('/auth/login', (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email().max(160),
      password: z.string().min(6).max(128),
      expectedRole: z.enum(['student', 'volunteer', 'judge', 'admin']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const user = db.users.find((u) => !u.isDemo && u.email.toLowerCase() === email);
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const targetRole = parsed.data.expectedRole ?? user.role;
  if (user.accountStatus === 'pending_approval' && user.role === targetRole) {
    res.status(403).json({
      error: 'Your account request is awaiting administrator approval before you can sign in.',
    });
    return;
  }
  if (!user.isActive || user.accountStatus === 'disabled' || user.disabledRoles?.includes(targetRole)) {
    res.status(403).json({ error: 'Portal access for this account has been disabled.' });
    return;
  }
  if (user.accountStatus === 'pending_activation' || user.accountStatus === 'not_activated') {
    res.status(403).json({
      error: 'Your account is not yet activated. Complete Sign Up to create your password.',
    });
    return;
  }
  if (!verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const hasPendingRoleClaim = (db.accountClaims ?? []).some(
    (c) => c.role === targetRole && c.email.toLowerCase() === email && c.status === 'pending',
  );
  if (!userHasRole(user, targetRole)) {
    if (hasPendingRoleClaim) {
      res.status(403).json({
        error: 'Your access claim for this portal is awaiting administrator approval.',
      });
      return;
    }
    res.status(401).json({ error: 'Invalid credentials for this portal.' });
    return;
  }

  if (targetRole === 'student') {
    const leaderMember = db.members.find(
      (m) =>
        m.isLeader &&
        (m.userId === user.id || m.email.toLowerCase() === user.email.toLowerCase()),
    );
    const team = leaderMember ? db.teams.find((t) => t.id === leaderMember.teamId) : undefined;
    if (!leaderMember || !team || team.isActive === false) {
      res.status(403).json({
        error: 'Student portal access is restricted to active designated team leaders.',
      });
      return;
    }
    if (team.studentAccessDisabled) {
      res.status(403).json({
        error: 'Student portal access for this team has been disabled by the administrator.',
      });
      return;
    }
    if (!leaderMember.userId) {
      leaderMember.userId = user.id;
      saveDb();
    }
  } else if (targetRole === 'volunteer') {
    const vol = (db.volunteers ?? []).find(
      (v) => v.userId === user.id || v.email.toLowerCase() === email,
    );
    if (!vol || !vol.isActive) {
      res.status(403).json({ error: 'Volunteer portal access is disabled or unregistered.' });
      return;
    }
    if (!vol.userId) {
      vol.userId = user.id;
      saveDb();
    }
  } else if (targetRole === 'judge') {
    const judge = db.judges.find(
      (j) => j.userId === user.id || j.email.toLowerCase() === email,
    );
    if (!judge || judge.isActive === false) {
      res.status(403).json({ error: 'Judge portal access is disabled or unregistered.' });
      return;
    }
    if (!judge.userId) {
      judge.userId = user.id;
      saveDb();
    }
  }

  const session = buildPublicSession(user.id, targetRole)!;
  const token = signToken({ sub: user.id, email: user.email, role: targetRole, isDemo: false });
  setSessionCookie(res, token, req);
  res.json({ token, user: session });
});

router.post('/auth/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

router.post('/auth/register', (_req, res) => {
  res.status(403).json({
    error: 'Direct public registration is disabled. Use your pre-approved role Sign Up page after administrator registration.',
  });
});

// Single-page administrator-preapproved Sign Up claim
router.post('/auth/signup', (req, res) => {
  const parsed = z
    .object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(160),
      role: z.enum(['student', 'volunteer', 'judge']),
      password: z.string().min(1).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Complete all registration fields with valid details.' });
    return;
  }
  const db = getDb();
  try {
    const out = submitDirectSignupClaim(db, parsed.data);
    res.status(201).json(out);
  } catch (err) {
    if (err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not submit account registration.' });
  }
});

router.get('/auth/activation-info', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token) {
    res.status(400).json({ error: 'Activation token is required.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  const tokenHash = hashActivationToken(token);
  const record = db.activationTokens!.find((t) => t.tokenHash === tokenHash);
  if (!record || record.usedAt) {
    res.status(404).json({ error: 'This link is invalid or has already been used.' });
    return;
  }
  if (new Date(record.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: 'This activation link has expired. Ask your Admin to resend.' });
    return;
  }
  const user = db.users.find((u) => u.id === record.userId);
  if (!user) {
    res.status(404).json({ error: 'Associated account could not be found.' });
    return;
  }
  const team = record.teamId ? db.teams.find((t) => t.id === record.teamId) : undefined;
  res.json({
    valid: true,
    kind: record.kind,
    email: user.email,
    fullName: user.fullName,
    teamName: team?.teamName ?? null,
    teamCode: team?.teamCode ?? null,
  });
});

router.post('/auth/activate-account', (req, res) => {
  const parsed = z
    .object({
      token: z.string().trim().min(10).max(256),
      password: z.string().min(6).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid token and password (min 6 characters).' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  const tokenHash = hashActivationToken(parsed.data.token);
  const record = db.activationTokens!.find(
    (t) => t.tokenHash === tokenHash && t.kind === 'activation',
  );
  if (!record || record.usedAt) {
    res.status(404).json({ error: 'Activation link is invalid or already used.' });
    return;
  }
  if (new Date(record.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: 'Activation link has expired. Request a new invitation.' });
    return;
  }
  const user = db.users.find((u) => u.id === record.userId);
  if (!user || user.accountStatus === 'disabled') {
    res.status(403).json({ error: 'Account activation is disabled or unavailable.' });
    return;
  }
  if (user.role === 'student') {
    const leaderMember = db.members.find(
      (m) =>
        m.isLeader &&
        (m.userId === user.id || m.email.toLowerCase() === user.email.toLowerCase()),
    );
    if (!leaderMember) {
      res.status(403).json({ error: 'Team leader authorization is no longer active.' });
      return;
    }
    leaderMember.userId = user.id;
  }

  user.passwordHash = hashPassword(parsed.data.password);
  user.isActive = true;
  user.accountStatus = 'active';
  user.invitationStatus = 'activated';
  user.invitationError = undefined;
  record.usedAt = new Date().toISOString();
  saveDb();

  const session = buildPublicSession(user.id)!;
  const authToken = signToken({ sub: user.id, email: user.email, role: user.role, isDemo: false });
  setSessionCookie(res, authToken, req);
  res.json({ token: authToken, user: session });
});

router.post('/auth/forgot-password', async (req, res) => {
  const parsed = z.object({ email: z.string().trim().email().max(160) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  try {
    const out = await requestPasswordRecovery(db, {
      email: parsed.data.email,
      appOrigin: resolveAppOrigin(req),
    });
    res.json(out);
  } catch (err) {
    if (err instanceof AuthWorkflowError) {
      res.status(err.status).json({
        error: err.message,
        deliveryFailed: err.deliveryFailed,
        retryAfterSeconds: err.retryAfterSeconds,
      });
      return;
    }
    res.status(500).json({ error: 'Could not process password recovery request.' });
  }
});

router.post('/auth/verify-reset-otp', (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email().max(160),
      code: z.string().trim().regex(/^\d{6}$/),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and 6-digit recovery code.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  try {
    const result = verifyPasswordRecoveryOtp(db, parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not verify recovery code.' });
  }
});

router.post('/auth/reset-password', (req, res) => {
  const parsed = z
    .object({
      token: z.string().trim().min(10).max(256),
      password: z.string().min(8).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide a valid reset token and a strong password (min 8 chars, letters & numbers).',
    });
    return;
  }
  const pwErr = validateNewPasswordPolicy(parsed.data.password);
  if (pwErr) {
    res.status(400).json({ error: pwErr });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  const tokenHash = hashActivationToken(parsed.data.token);
  const record = db.activationTokens!.find(
    (t) => t.tokenHash === tokenHash && t.kind === 'password_reset',
  );
  if (!record || record.usedAt) {
    res.status(404).json({ error: 'Password reset link is invalid or already used.' });
    return;
  }
  if (new Date(record.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: 'Password reset link has expired. Request a new reset link.' });
    return;
  }
  const user = db.users.find((u) => u.id === record.userId);
  if (!user || user.isDemo || !user.isActive || user.accountStatus === 'disabled') {
    res.status(403).json({ error: 'Account unavailable or disabled.' });
    return;
  }

  user.passwordHash = hashPassword(parsed.data.password);
  record.usedAt = new Date().toISOString();
  saveDb();
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

router.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(8).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Enter your current password and a new password (min 8 chars, letters & numbers).',
    });
    return;
  }
  const pwErr = validateNewPasswordPolicy(parsed.data.newPassword);
  if (pwErr) {
    res.status(400).json({ error: pwErr });
    return;
  }
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.sub);
  if (!user || !user.isActive || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  user.passwordHash = hashPassword(parsed.data.newPassword);
  saveDb();
  res.json({ ok: true });
});

router.post('/auth/claim-admin', (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    password: z.string().min(8).max(128),
    passcode: z.string().max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter valid name, email, and password (min 8 characters).' });
    return;
  }
  const db = getDb();
  const hasPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  if (hasPasscode) {
    if (!parsed.data.passcode || !verifyAdminPasscode(parsed.data.passcode)) {
      res.status(403).json({ error: 'Invalid admin setup passcode.' });
      return;
    }
  } else if (db.meta.adminClaimed) {
    res.status(403).json({ error: 'Admin account already claimed. Please sign in.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'Email already registered. Please sign in.' });
    return;
  }
  const userId = generateId('usr');
  db.users.push({
    id: userId,
    email,
    passwordHash: hashPassword(parsed.data.password),
    role: 'admin',
    fullName: parsed.data.fullName.trim(),
    isDemo: false,
    isActive: true,
    createdAt: new Date().toISOString(),
  });
  db.meta.adminClaimed = true;
  saveDb();

  const session = buildPublicSession(userId)!;
  const token = signToken({ sub: userId, email, role: 'admin', isDemo: false });
  setSessionCookie(res, token, req);
  res.status(201).json({ token, user: session });
});

router.post('/auth/demo-session', (_req, res) => {
  res.status(403).json({ error: 'Demo mode has been disabled.' });
});

// ---------------------------------------------------------------------------
// STUDENT PORTAL (Team-leader-only — sees ONLY own team)
// ---------------------------------------------------------------------------
router.get('/student/me', requireAuth, requireRole('student', 'admin'), (req: AuthedRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.id === req.auth!.sub);
  if (user?.accountStatus === 'disabled') {
    res.json({
      status: 'revoked',
      team: null,
      student: null,
      members: [],
      certificateSettings: null,
    });
    return;
  }
  const member =
    db.members.find((m) => m.isLeader && m.userId === req.auth!.sub) ??
    db.members.find(
      (m) => m.isLeader && m.email.toLowerCase() === req.auth!.email.toLowerCase(),
    ) ??
    db.members.find(
      (m) => m.userId === req.auth!.sub || m.email.toLowerCase() === req.auth!.email.toLowerCase(),
    );

  if (!member) {
    res.json({
      status: 'missing_team',
      team: null,
      student: null,
      members: [],
      certificateSettings: null,
    });
    return;
  }
  if (!member.isLeader && req.auth!.role === 'student') {
    res.json({
      status: 'not_leader',
      team: null,
      student: null,
      members: [],
      certificateSettings: null,
    });
    return;
  }
  if (!member.userId && user?.role === 'student') {
    member.userId = user.id;
    saveDb();
  }
  const team = db.teams.find((t) => t.id === member.teamId);
  if (!team || team.isActive === false) {
    res.json({
      status: 'missing_team',
      team: null,
      student: null,
      members: [],
      certificateSettings: null,
    });
    return;
  }
  if (team.studentAccessDisabled || user?.disabledRoles?.includes('student')) {
    res.json({
      status: 'revoked',
      team: null,
      student: null,
      members: [],
      certificateSettings: null,
    });
    return;
  }
  const members = db.members.filter((m) => m.teamId === team.id);
  const leader = members.find((m) => m.isLeader) ?? members[0];
  const room = db.rooms.find((r) => r.roomNo === team.roomNo) ?? null;

  res.json({
    status: 'linked',
    student: member,
    team: {
      ...team,
      leaderName: leader?.fullName ?? '',
      room,
    },
    members,
    // Strictly empty until Admin ticks this team for certificate release
    certificateSettings: team.certificateApproved ? db.certificateSettings : null,
  });
});

router.patch('/student/team', requireAuth, requireRole('student'), (req: AuthedRequest, res) => {
  const schema = z.object({
    teamName: z.string().trim().min(2).max(100),
    projectTitle: z.string().trim().min(3).max(200),
    projectDescription: z.string().trim().max(1200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid team name and project title.' });
    return;
  }
  const db = getDb();
  const member = db.members.find(
    (m) =>
      m.isLeader &&
      (m.userId === req.auth!.sub || m.email.toLowerCase() === req.auth!.email.toLowerCase()),
  );
  if (!member) {
    res.status(404).json({ error: 'No team is linked to your email yet.' });
    return;
  }
  const team = db.teams.find((t) => t.id === member.teamId);
  if (!team || team.studentAccessDisabled) {
    res.status(403).json({ error: 'Team editing is unavailable.' });
    return;
  }
  team.teamName = parsed.data.teamName.trim();
  team.projectTitle = parsed.data.projectTitle.trim();
  if (typeof parsed.data.projectDescription === 'string') {
    team.projectDescription = parsed.data.projectDescription.trim();
  }
  saveDb();
  res.json({ team });
});

function ensureVolunteerOperationalAccess(req: AuthedRequest, res: import('express').Response): boolean {
  if (req.auth?.role === 'admin') return true;
  const db = getDb();
  const vol = (db.volunteers ?? []).find(
    (v) => v.userId === req.auth!.sub || v.email.toLowerCase() === req.auth!.email.toLowerCase(),
  );
  if (!vol || !vol.isActive) {
    res.status(403).json({ error: 'Volunteer portal access has been disabled or revoked.' });
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// VOLUNTEER PORTAL (scan/photo Team QR or Student QR -> mark teammates present)
// ---------------------------------------------------------------------------
router.post('/volunteer/lookup-team', requireAuth, requireRole('volunteer', 'admin'), (req: AuthedRequest, res) => {
  if (!ensureVolunteerOperationalAccess(req, res)) return;
  const parsed = z.object({ code: z.string().min(2).max(160) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a QR code token or Team ID.' });
    return;
  }
  const db = getDb();
  const raw = parsed.data.code.trim().toUpperCase();

  let team = db.teams.find(
    (t) =>
      t.qrToken.toUpperCase() === raw ||
      t.teamCode.toUpperCase() === raw ||
      t.teamName.toUpperCase() === raw,
  );
  if (!team) {
    const student = db.members.find(
      (m) => m.qrToken.toUpperCase() === raw || m.studentCode.toUpperCase() === raw,
    );
    if (student) {
      team = db.teams.find((t) => t.id === student.teamId);
    }
  }
  if (!team) {
    res.status(404).json({ error: 'No team matched this QR code or ID.' });
    return;
  }
  const members = db.members.filter((m) => m.teamId === team!.id);
  const leader = members.find((m) => m.isLeader) ?? members[0];
  res.json({
    team: { ...team, leaderName: leader?.fullName ?? '' },
    members,
  });
});

router.post('/volunteer/mark-attendance', requireAuth, requireRole('volunteer', 'admin'), (req: AuthedRequest, res) => {
  if (!ensureVolunteerOperationalAccess(req, res)) return;
  const schema = z.object({
    studentIds: z.array(z.string()).min(1).max(20),
    present: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one team member.' });
    return;
  }
  const db = getDb();
  const actor = db.users.find((u) => u.id === req.auth!.sub)?.fullName || req.auth!.email;
  const now = new Date().toISOString();
  const ids = new Set(parsed.data.studentIds);
  let updated = 0;

  for (const m of db.members) {
    if (ids.has(m.id)) {
      if (m.present !== parsed.data.present) {
        m.present = parsed.data.present;
        m.markedAt = parsed.data.present ? now : undefined;
        m.markedBy = parsed.data.present ? actor : undefined;
        updated += 1;
      }
    }
  }
  if (updated > 0) {
    saveDb();
  }
  res.json({ updated, members: db.members.filter((m) => ids.has(m.id)) });
});

router.get('/volunteer/attendance-list', requireAuth, requireRole('volunteer', 'admin'), (req: AuthedRequest, res) => {
  if (!ensureVolunteerOperationalAccess(req, res)) return;
  const db = getDb();
  const teamById = new Map(db.teams.map((t) => [t.id, t]));
  const rows = db.members
    .filter((m) => m.present)
    .map((m) => {
      const team = teamById.get(m.teamId);
      return {
        studentId: m.id,
        studentCode: m.studentCode,
        fullName: m.fullName,
        isLeader: m.isLeader,
        teamId: m.teamId,
        teamCode: team?.teamCode ?? '',
        teamName: team?.teamName ?? '',
        projectTitle: team?.projectTitle ?? '',
        department: team?.department ?? m.department,
        section: team?.section ?? m.section,
        subject: team?.subject ?? m.subject,
        className: team?.className ?? m.className,
        roomNo: team?.roomNo || 'Unassigned',
        markedAt: m.markedAt ?? '',
        markedBy: m.markedBy ?? '',
      };
    })
    .sort((a, b) => a.roomNo.localeCompare(b.roomNo) || a.teamName.localeCompare(b.teamName));

  res.json({
    eventTitle: `${db.config.title} — ${db.config.clubName}`,
    totalEnrolled: db.members.length,
    totalPresent: rows.length,
    rows,
  });
});

// ---------------------------------------------------------------------------
// JUDGE PORTAL (ONLY allocated teams / room numbers for that judge)
// ---------------------------------------------------------------------------
router.get('/judge/teams', requireAuth, requireRole('judge'), (req: AuthedRequest, res) => {
  const db = getDb();
  const judge = db.judges.find(
    (j) => j.userId === req.auth!.sub || j.email.toLowerCase() === req.auth!.email.toLowerCase(),
  );
  if (!judge || judge.isActive === false) {
    res.json({ judge: null, teams: [], criteria: db.criteria });
    return;
  }

  const roomSet = new Set(judge.assignedRooms.map((r) => r.trim().toUpperCase()));
  const teamIdSet = new Set(judge.assignedTeamIds);

  const allocatedTeams = db.teams
    .filter((t) => teamIdSet.has(t.id) || (t.roomNo && roomSet.has(t.roomNo.trim().toUpperCase())))
    .map((t) => {
      const members = db.members.filter((m) => m.teamId === t.id);
      const leader = members.find((m) => m.isLeader) ?? members[0];
      const evaluation = db.evaluations.find((e) => e.teamId === t.id && e.judgeId === judge.id) ?? null;
      return {
        ...t,
        leaderName: leader?.fullName ?? '',
        memberCount: members.length,
        presentCount: members.filter((m) => m.present).length,
        evaluation,
      };
    });

  res.json({
    judge,
    criteria: [...db.criteria].sort((a, b) => a.sortOrder - b.sortOrder),
    teams: allocatedTeams,
  });
});

router.post('/judge/evaluations', requireAuth, requireRole('judge'), (req: AuthedRequest, res) => {
  const schema = z.object({
    teamId: z.string().trim().min(1),
    scores: z.record(z.string(), z.number().finite().min(0).max(100)),
    comments: z.string().trim().max(1200).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid marks payload.' });
    return;
  }
  const db = getDb();
  if (db.criteria.length === 0) {
    res.status(400).json({ error: 'Evaluation criteria are not configured.' });
    return;
  }
  const judge = db.judges.find(
    (j) => j.userId === req.auth!.sub || j.email.toLowerCase() === req.auth!.email.toLowerCase(),
  );
  if (!judge || judge.isActive === false) {
    res.status(403).json({ error: 'Judge profile unavailable or access disabled.' });
    return;
  }
  const team = db.teams.find((t) => t.id === parsed.data.teamId);
  if (!team) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }

  // Enforce strict room / team ownership
  const roomSet = new Set(judge.assignedRooms.map((r) => r.trim().toUpperCase()));
  const allowed =
    judge.assignedTeamIds.includes(team.id) || (team.roomNo && roomSet.has(team.roomNo.trim().toUpperCase()));
  if (!allowed) {
    res.status(403).json({ error: 'This team is not assigned to your room or panel.' });
    return;
  }

  let totalScore = 0;
  let maxTotal = 0;
  const cleanScores: Record<string, number> = {};
  for (const c of db.criteria) {
    if (!Object.prototype.hasOwnProperty.call(parsed.data.scores, c.id)) {
      res.status(400).json({ error: `Enter marks for ${c.name} (0–${c.maxMarks}).` });
      return;
    }
    const val = parsed.data.scores[c.id];
    if (!Number.isFinite(val) || val < 0 || val > c.maxMarks) {
      res.status(400).json({ error: `${c.name} marks must be between 0 and ${c.maxMarks}.` });
      return;
    }
    const normalized = Math.round(val * 100) / 100;
    cleanScores[c.id] = normalized;
    totalScore += normalized;
    maxTotal += c.maxMarks;
  }
  totalScore = Math.round(totalScore * 100) / 100;

  const now = new Date().toISOString();
  let ev = db.evaluations.find((e) => e.teamId === team.id && e.judgeId === judge.id);
  if (ev) {
    ev.scores = cleanScores;
    ev.totalScore = totalScore;
    ev.maxTotal = maxTotal;
    ev.comments = parsed.data.comments.trim();
    ev.updatedAt = now;
  } else {
    ev = {
      id: generateId('ev'),
      teamId: team.id,
      judgeId: judge.id,
      scores: cleanScores,
      totalScore,
      maxTotal,
      comments: parsed.data.comments.trim(),
      updatedAt: now,
    };
    db.evaluations.push(ev);
  }
  saveDb();
  res.json({ evaluation: ev });
});

// ---------------------------------------------------------------------------
// ADMIN CONTROL ROOM (ONLY Admin can view/update ALL things)
// ---------------------------------------------------------------------------
router.get('/admin/overview', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const totalTeams = db.teams.length;
  const totalStudents = db.members.length;
  let presentStudents = 0;
  const memberStatsByTeam = new Map<string, { students: number; present: number }>();
  for (const m of db.members) {
    if (m.present) presentStudents += 1;
    const stats = memberStatsByTeam.get(m.teamId) ?? { students: 0, present: 0 };
    stats.students += 1;
    if (m.present) stats.present += 1;
    memberStatsByTeam.set(m.teamId, stats);
  }

  let assignedTeams = 0;
  let certificatesApproved = 0;
  const roomTeamCounts = new Map<string, number>();
  const deptMap = new Map<string, { department: string; teams: number; students: number; present: number }>();
  for (const t of db.teams) {
    if (t.roomNo) {
      assignedTeams += 1;
      roomTeamCounts.set(t.roomNo, (roomTeamCounts.get(t.roomNo) ?? 0) + 1);
    }
    if (t.certificateApproved) certificatesApproved += 1;
    const tStats = memberStatsByTeam.get(t.id);
    const cur = deptMap.get(t.department) ?? { department: t.department, teams: 0, students: 0, present: 0 };
    cur.teams += 1;
    cur.students += tStats?.students ?? 0;
    cur.present += tStats?.present ?? 0;
    deptMap.set(t.department, cur);
  }

  const evaluatedTeamIds = new Set(db.evaluations.map((e) => e.teamId));
  const roomStats = db.rooms.map((r) => ({
    roomNo: r.roomNo,
    assigned: roomTeamCounts.get(r.roomNo) ?? 0,
    capacity: r.capacity,
  }));

  const totalVolunteers = (db.volunteers ?? []).length;

  res.json({
    config: db.config,
    stats: {
      totalTeams,
      totalStudents,
      presentStudents,
      absentStudents: totalStudents - presentStudents,
      totalRooms: db.rooms.length,
      assignedTeams,
      totalJudges: db.judges.length,
      totalVolunteers,
      evaluatedTeams: evaluatedTeamIds.size,
      certificatesApproved,
    },
    departments: Array.from(deptMap.values()),
    roomStats,
  });
});

// Admin Teams CRUD
router.get('/admin/teams', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const membersByTeam = new Map<string, typeof db.members>();
  for (const m of db.members) {
    const list = membersByTeam.get(m.teamId);
    if (list) list.push(m);
    else membersByTeam.set(m.teamId, [m]);
  }
  const evalsByTeam = new Map<string, typeof db.evaluations>();
  for (const e of db.evaluations) {
    const list = evalsByTeam.get(e.teamId);
    if (list) list.push(e);
    else evalsByTeam.set(e.teamId, [e]);
  }

  const teams = db.teams.map((t) => {
    const members = membersByTeam.get(t.id) ?? [];
    const leader = members.find((m) => m.isLeader) ?? members[0];
    const teamEvals = evalsByTeam.get(t.id) ?? [];
    const avgScore =
      teamEvals.length > 0
        ? Math.round((teamEvals.reduce((s, e) => s + e.totalScore, 0) / teamEvals.length) * 10) / 10
        : null;
    let presentCount = 0;
    for (const m of members) {
      if (m.present) presentCount += 1;
    }
    const leaderStatus = leader
      ? computeRoleAccountStatus(db, 'student', leader.email, Boolean(t.studentAccessDisabled))
      : 'not_activated';
    const pendingClaim = leader
      ? (db.accountClaims ?? []).find(
          (c) =>
            c.role === 'student' &&
            c.status === 'pending' &&
            c.registrationId === leader.id,
        )
      : undefined;
    const invStatus =
      leaderStatus === 'disabled'
        ? 'disabled'
        : leaderStatus === 'activated'
          ? 'activated'
          : 'pending';
    return {
      ...t,
      leaderName: leader?.fullName ?? '',
      leaderEmail: leader?.email ?? '',
      leaderAccountStatus: leaderStatus,
      pendingClaimId: pendingClaim?.id,
      leaderInvitationStatus: invStatus,
      leaderInvitationError: undefined,
      members,
      presentCount,
      avgScore,
      evalCount: teamEvals.length,
    };
  });
  res.json({ teams });
});

const teamInputSchema = z.object({
  teamName: z.string().trim().min(2).max(120),
  projectTitle: z.string().trim().min(2).max(200),
  projectDescription: z.string().trim().max(1200).optional().default(''),
  department: z.string().trim().min(2).max(40),
  semester: z.number().int().min(1).max(10).optional(),
  section: z.string().trim().min(1).max(20),
  subject: z.string().trim().min(2).max(100),
  className: z.string().trim().min(2).max(60),
  roomNo: z.string().trim().max(30).optional().default(''),
  members: z
    .array(
      z.object({
        studentCode: z.string().trim().min(2).max(40),
        fullName: z.string().trim().min(2).max(120),
        email: z.string().trim().email().max(160),
        phone: z.string().trim().max(40).optional().default(''),
        isLeader: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(8),
});

router.post('/admin/teams', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = teamInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all team and student fields.' });
    return;
  }
  const db = getDb();
  try {
    const result = await createTeamsWithParticipants(
      db,
      [
        {
          teamName: parsed.data.teamName,
          projectTitle: parsed.data.projectTitle,
          projectDescription: parsed.data.projectDescription,
          department: parsed.data.department,
          semester: parsed.data.semester,
          section: parsed.data.section,
          subject: parsed.data.subject,
          className: parsed.data.className,
          roomNo: parsed.data.roomNo,
          members: parsed.data.members.map((m) => ({
            studentCode: m.studentCode,
            fullName: m.fullName,
            email: m.email,
            phone: m.phone,
            isLeader: m.isLeader,
          })),
        },
      ],
      resolveAppOrigin(req),
    );
    res.status(201).json({
      team: result.teams[0],
      invitation: result.invitations[0] ?? null,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not register team.' });
  }
});

router.patch('/admin/teams/:id', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    teamName: z.string().trim().min(2).max(120).optional(),
    projectTitle: z.string().trim().min(2).max(200).optional(),
    projectDescription: z.string().trim().max(1200).optional(),
    department: z.string().trim().min(2).max(40).optional(),
    section: z.string().trim().min(1).max(20).optional(),
    subject: z.string().trim().min(2).max(100).optional(),
    className: z.string().trim().min(2).max(60).optional(),
    roomNo: z.string().trim().max(30).optional(),
    certificateApproved: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid team update payload.' });
    return;
  }
  const db = getDb();
  const team = db.teams.find((t) => t.id === req.params.id);
  if (!team) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }
  if (parsed.data.teamName !== undefined) team.teamName = parsed.data.teamName.trim();
  if (parsed.data.projectTitle !== undefined) team.projectTitle = parsed.data.projectTitle.trim();
  if (parsed.data.projectDescription !== undefined) team.projectDescription = parsed.data.projectDescription.trim();
  if (parsed.data.department !== undefined) team.department = parsed.data.department.trim().toUpperCase();
  if (parsed.data.section !== undefined) team.section = parsed.data.section.trim().toUpperCase();
  if (parsed.data.subject !== undefined) team.subject = parsed.data.subject.trim();
  if (parsed.data.className !== undefined) team.className = parsed.data.className.trim();
  if (parsed.data.roomNo !== undefined) team.roomNo = parsed.data.roomNo.trim().toUpperCase();
  if (parsed.data.certificateApproved !== undefined) {
    team.certificateApproved = parsed.data.certificateApproved;
    team.certificateApprovedAt = parsed.data.certificateApproved ? new Date().toISOString() : undefined;
  }

  // Keep member metadata synced with team section/dept/subject/class
  for (const m of db.members.filter((x) => x.teamId === team.id)) {
    m.department = team.department;
    m.section = team.section;
    m.subject = team.subject;
    m.className = team.className;
  }
  saveDb();
  res.json({ team });
});

router.post('/admin/teams/:id/certificate-toggle', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z.object({ approved: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid toggle payload.' });
    return;
  }
  const db = getDb();
  const team = db.teams.find((t) => t.id === req.params.id);
  if (!team) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }
  team.certificateApproved = parsed.data.approved;
  team.certificateApprovedAt = parsed.data.approved ? new Date().toISOString() : undefined;
  saveDb();
  res.json({ team });
});

router.delete('/admin/teams/:id', requireAuth, requireRole('admin'), (req, res) => {
  const db = getDb();
  const idx = db.teams.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }
  const team = db.teams[idx];
  const teamMembers = db.members.filter((m) => m.teamId === team.id);
  const hasAttendance = teamMembers.some((m) => m.present);
  const hasEvaluations = db.evaluations.some((e) => e.teamId === team.id);
  if (hasAttendance || hasEvaluations || team.certificateApproved) {
    res.status(409).json({
      error:
        'Cannot delete team with recorded attendance, submitted evaluations, or released certificates.',
    });
    return;
  }
  db.teams.splice(idx, 1);
  db.members = db.members.filter((m) => m.teamId !== team.id);
  saveDb();
  res.json({ ok: true });
});

router.post('/admin/teams/bulk-import', requireAuth, requireRole('admin'), async (req, res) => {
  const rowSchema = z.object({
    rowNumber: z.number().int().min(2).max(MAX_IMPORT_ROWS + 5),
    values: z.object({
      'Team ID': z.string().max(40),
      'Team Name': z.string().max(160),
      'Project Title': z.string().max(240),
      Department: z.string().max(60),
      Semester: z.string().max(20),
      Section: z.string().max(30),
      Subject: z.string().max(120),
      SRN: z.string().max(60),
      'Full Name': z.string().max(160),
      Email: z.string().max(180),
      Phone: z.string().max(40),
      Role: z.string().max(20),
    }),
    formulaColumns: z.array(z.string()).optional().default([]),
  });
  const parsed = z
    .object({ rows: z.array(rowSchema).min(1).max(MAX_IMPORT_ROWS) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid standardized Excel import payload.' });
    return;
  }

  const db = getDb();
  const normalizedRawRows: RawSheetImportRow[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<TeamImportHeader, string>,
    formulaColumns: r.formulaColumns.filter((c): c is TeamImportHeader =>
      (TEAM_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));

  const analysis = groupAndValidateRawRows(normalizedRawRows, {
    existingTeamIds: new Set(
      db.teams
        .flatMap((t) => [t.teamCode, t.externalTeamId].filter(Boolean) as string[])
        .map((s) => s.toUpperCase()),
    ),
    existingEmails: new Set(db.members.map((m) => normalizeEmail(m.email))),
    existingSrns: new Set(db.members.map((m) => normalizeSrn(m.studentCode))),
  });

  if (analysis.issues.length > 0 || analysis.validTeamsCount !== analysis.teams.length) {
    res.status(422).json({
      error: `Import validation failed with ${analysis.issues.length} issue(s). Resolve spreadsheet errors before importing.`,
      issues: analysis.issues,
    });
    return;
  }

  try {
    const result = await createTeamsWithParticipants(
      db,
      importedTeamsToDrafts(analysis.teams),
      resolveAppOrigin(req),
    );
    res.status(201).json({
      importedTeams: result.importedTeams,
      importedStudents: result.importedStudents,
      invitations: result.invitations,
      teams: result.teams,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to commit imported teams.' });
  }
});

router.post('/admin/teams/:id/change-leader', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z.object({ memberId: z.string().trim().min(1) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a valid team member.' });
    return;
  }
  const db = getDb();
  try {
    const out = await replaceTeamLeader(
      db,
      req.params.id,
      parsed.data.memberId,
      resolveAppOrigin(req),
    );
    res.json(out);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update designated team leader.' });
  }
});

router.post('/admin/teams/:id/resend-invite', requireAuth, requireRole('admin'), async (req, res) => {
  const db = getDb();
  const team = db.teams.find((t) => t.id === req.params.id);
  if (!team) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }
  const leader =
    db.members.find((m) => m.id === team.leaderId && m.teamId === team.id) ??
    db.members.find((m) => m.teamId === team.id && m.isLeader);
  if (!leader) {
    res.status(404).json({ error: 'Designated leader not found.' });
    return;
  }
  const user =
    (leader.userId ? db.users.find((u) => u.id === leader.userId) : undefined) ??
    db.users.find((u) => u.role === 'student' && u.email.toLowerCase() === leader.email.toLowerCase());
  if (!user) {
    res.status(404).json({ error: 'No student portal account found for this leader.' });
    return;
  }
  const invitation = await dispatchLeaderInvitation(db, user, team, resolveAppOrigin(req));
  res.json({ invitation });
});

router.post('/admin/teams/:id/leader-access', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify enabled boolean.' });
    return;
  }
  const db = getDb();
  try {
    const status = setTeamLeaderPortalAccess(db, req.params.id, parsed.data.enabled);
    res.json(status);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update student portal access.' });
  }
});

// Admin Rooms
router.get('/admin/rooms', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const rooms = db.rooms.map((r) => {
    const teams = db.teams.filter((t) => t.roomNo === r.roomNo);
    return { ...r, assignedCount: teams.length, teams };
  });
  const unassigned = db.teams.filter((t) => !t.roomNo);
  res.json({ rooms, unassigned });
});

router.post('/admin/rooms', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({
      roomNo: z.string().trim().min(1).max(24),
      building: z.string().trim().min(1).max(80),
      floor: z.string().trim().min(1).max(40),
      capacity: z.number().int().min(1).max(60),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room details.' });
    return;
  }
  const db = getDb();
  const roomNo = parsed.data.roomNo.trim().toUpperCase();
  if (db.rooms.some((r) => r.roomNo === roomNo)) {
    res.status(409).json({ error: `Room ${roomNo} already exists.` });
    return;
  }
  const room = { id: generateId('rm'), ...parsed.data, roomNo };
  db.rooms.push(room);
  saveDb();
  res.status(201).json({ room });
});

router.delete('/admin/rooms/:id', requireAuth, requireRole('admin'), (req, res) => {
  const db = getDb();
  const idx = db.rooms.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  const [removed] = db.rooms.splice(idx, 1);
  db.teams.forEach((t) => {
    if (t.roomNo === removed.roomNo) t.roomNo = '';
  });
  saveDb();
  res.json({ ok: true });
});

router.post('/admin/rooms/assign', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z.object({ teamId: z.string().min(1), roomNo: z.string().max(30) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room assignment.' });
    return;
  }
  const db = getDb();
  const team = db.teams.find((t) => t.id === parsed.data.teamId);
  if (!team) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }
  const targetNo = parsed.data.roomNo.trim().toUpperCase();
  if (targetNo) {
    const room = db.rooms.find((r) => r.roomNo === targetNo);
    if (!room) {
      res.status(404).json({ error: 'Target room not found.' });
      return;
    }
    const occupied = db.teams.filter((t) => t.roomNo === targetNo && t.id !== team.id).length;
    if (occupied >= room.capacity) {
      res.status(400).json({ error: `Room ${targetNo} is at full capacity (${room.capacity}).` });
      return;
    }
  }
  team.roomNo = targetNo;
  saveDb();
  res.json({ ok: true });
});

router.post('/admin/rooms/auto-allocate', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z.object({ mode: z.enum(['department_wise', 'mixed']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose department-wise or mixed mode.' });
    return;
  }
  const db = getDb();
  if (db.rooms.length === 0) {
    res.status(400).json({ error: 'Add at least one room first.' });
    return;
  }
  let queue = db.teams.filter((t) => !t.roomNo);
  if (parsed.data.mode === 'department_wise') {
    queue = [...queue].sort((a, b) => a.department.localeCompare(b.department));
  } else {
    queue = [...queue].sort((a, b) => a.teamName.localeCompare(b.teamName));
  }
  const rem = new Map(
    db.rooms.map((r) => [r.roomNo, r.capacity - db.teams.filter((t) => t.roomNo === r.roomNo).length]),
  );
  let assigned = 0;
  let cursor = 0;
  for (const t of queue) {
    for (let s = 0; s < db.rooms.length; s++) {
      const r = db.rooms[(cursor + s) % db.rooms.length];
      if ((rem.get(r.roomNo) ?? 0) > 0) {
        t.roomNo = r.roomNo;
        rem.set(r.roomNo, (rem.get(r.roomNo) ?? 1) - 1);
        assigned += 1;
        cursor = (cursor + s + 1) % db.rooms.length;
        break;
      }
    }
  }
  saveDb();
  res.json({ assigned, remaining: queue.length - assigned });
});

// Admin Account Claims Review (Approve / Reject pending student leader, volunteer, or judge claims)
router.get('/admin/account-claims', requireAuth, requireRole('admin'), (req, res) => {
  const db = ensureDatabaseShape(getDb());
  const roleFilter = typeof req.query.role === 'string' ? req.query.role : '';
  const claims = (db.accountClaims ?? [])
    .filter((c) => c.status === 'pending' && (!roleFilter || c.role === roleFilter))
    .map((c) => ({
      id: c.id,
      email: c.email,
      fullName: c.fullName,
      role: c.role,
      registrationId: c.registrationId,
      teamId: c.teamId,
      status: c.status,
      submittedAt: c.submittedAt,
    }));
  res.json({ claims });
});

router.post('/admin/account-claims/review', requireAuth, requireRole('admin'), (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      claimId: z.string().trim().min(1).optional(),
      registrationId: z.string().trim().min(1).optional(),
      role: z.enum(['student', 'volunteer', 'judge']),
      action: z.enum(['approve', 'reject']),
      reason: z.string().trim().max(240).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success || (!parsed.data.claimId && !parsed.data.registrationId)) {
    res.status(400).json({ error: 'Specify claim or registration ID, role, and approve/reject action.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  try {
    const out = reviewAccountClaim(db, {
      ...parsed.data,
      reviewerEmail: req.auth!.email,
    });
    res.json({
      ok: true,
      status: out.status,
      claim: {
        id: out.claim.id,
        role: out.claim.role,
        email: out.claim.email,
        fullName: out.claim.fullName,
        status: out.claim.status,
      },
    });
  } catch (err) {
    if (err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not review account claim.' });
  }
});

// Admin Judges, Criteria, Evaluations & Volunteers
router.get('/admin/judges', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const judges = db.judges.map((j) => {
    const evals = db.evaluations.filter((e) => e.judgeId === j.id);
    const accountStatus = computeRoleAccountStatus(db, 'judge', j.email, j.isActive === false);
    const pendingClaim = (db.accountClaims ?? []).find(
      (c) => c.role === 'judge' && c.status === 'pending' && c.registrationId === j.id,
    );
    return {
      ...j,
      isActive: j.isActive !== false,
      designation: j.designation ?? '',
      phone: j.phone ?? '',
      department: j.department ?? '',
      expertise: j.expertise ?? j.specialization,
      accountStatus,
      pendingClaimId: pendingClaim?.id,
      evalCount: evals.length,
    };
  });
  res.json({ judges, criteria: [...db.criteria].sort((a, b) => a.sortOrder - b.sortOrder) });
});

router.post('/admin/judges', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().max(40).optional().default(''),
    designation: z.string().trim().max(120).optional().default(''),
    organization: z.string().trim().min(2).max(120),
    department: z.string().trim().max(80).optional().default(''),
    expertise: z.string().trim().max(120).optional(),
    specialization: z.string().trim().max(120).optional(),
    assignedRooms: z.array(z.string()).default([]),
    assignedTeamIds: z.array(z.string()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid judge details.' });
    return;
  }
  const db = getDb();
  try {
    const [judge] = createJudgesAtomic(db, [
      {
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        designation: parsed.data.designation,
        organization: parsed.data.organization,
        department: parsed.data.department,
        expertise: parsed.data.expertise || parsed.data.specialization || 'Project Evaluation',
        assignedRooms: parsed.data.assignedRooms,
        assignedTeamIds: parsed.data.assignedTeamIds,
      },
    ]);
    res.status(201).json({ judge });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not register judge.' });
  }
});

router.patch('/admin/judges/:id', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({
      fullName: z.string().trim().min(2).max(120).optional(),
      email: z.string().trim().email().max(160).optional(),
      phone: z.string().trim().max(40).optional(),
      designation: z.string().trim().max(120).optional(),
      organization: z.string().trim().min(2).max(120).optional(),
      department: z.string().trim().max(80).optional(),
      expertise: z.string().trim().max(120).optional(),
      specialization: z.string().trim().max(120).optional(),
      assignedRooms: z.array(z.string()).optional(),
      assignedTeamIds: z.array(z.string()).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid judge update.' });
    return;
  }
  const db = getDb();
  const judge = db.judges.find((j) => j.id === req.params.id);
  if (!judge) {
    res.status(404).json({ error: 'Judge not found.' });
    return;
  }
  if (parsed.data.email !== undefined) {
    const cleanEmail = normalizeEmail(parsed.data.email);
    if (db.judges.some((j) => j.id !== judge.id && normalizeEmail(j.email) === cleanEmail)) {
      res.status(409).json({ error: `Another judge already uses email "${cleanEmail}".` });
      return;
    }
    judge.email = cleanEmail;
  }
  if (parsed.data.fullName !== undefined) judge.fullName = normalizeText(parsed.data.fullName);
  if (parsed.data.phone !== undefined) judge.phone = normalizePhone(parsed.data.phone);
  if (parsed.data.designation !== undefined) judge.designation = normalizeText(parsed.data.designation);
  if (parsed.data.organization !== undefined) judge.organization = normalizeText(parsed.data.organization);
  if (parsed.data.department !== undefined) judge.department = normalizeText(parsed.data.department);
  if (parsed.data.expertise !== undefined || parsed.data.specialization !== undefined) {
    const exp = normalizeText(parsed.data.expertise ?? parsed.data.specialization ?? 'Project Evaluation');
    judge.expertise = exp;
    judge.specialization = exp;
  }
  if (parsed.data.assignedRooms) {
    judge.assignedRooms = parsed.data.assignedRooms.map((r) => r.trim().toUpperCase()).filter(Boolean);
  }
  if (parsed.data.assignedTeamIds) {
    judge.assignedTeamIds = parsed.data.assignedTeamIds;
  }
  judge.updatedAt = new Date().toISOString();
  saveDb();
  res.json({ judge });
});

router.post('/admin/judges/:id/access', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify enabled boolean.' });
    return;
  }
  const db = getDb();
  try {
    const judge = setJudgeAccess(db, req.params.id, parsed.data.enabled);
    res.json({
      judge,
      accountStatus: computeRoleAccountStatus(db, 'judge', judge.email, judge.isActive === false),
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update judge access.' });
  }
});

router.post('/admin/judges/bulk-import', requireAuth, requireRole('admin'), (req, res) => {
  const rowSchema = z.object({
    rowNumber: z.number().int().min(2).max(MAX_IMPORT_ROWS + 5),
    values: z.object({
      'Full Name': z.string().max(160),
      Email: z.string().max(180),
      Phone: z.string().max(40),
      Designation: z.string().max(160),
      Organization: z.string().max(160),
      Department: z.string().max(100),
      Expertise: z.string().max(160),
    }),
    formulaColumns: z.array(z.string()).optional().default([]),
  });
  const parsed = z
    .object({ rows: z.array(rowSchema).min(1).max(MAX_IMPORT_ROWS) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid standardized Judge Excel import payload.' });
    return;
  }
  const db = getDb();
  const rawRows: RawGenericSheetRow<JudgeImportHeader>[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<JudgeImportHeader, string>,
    formulaColumns: r.formulaColumns.filter((c): c is JudgeImportHeader =>
      (JUDGE_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));
  const analysis = validateJudgeRows(rawRows, {
    existingEmails: new Set(db.judges.map((j) => normalizeEmail(j.email))),
  });
  if (analysis.issues.length > 0 || analysis.validCount !== analysis.totalRows) {
    res.status(422).json({
      error: `Import validation failed with ${analysis.issues.length} issue(s). Resolve spreadsheet errors before importing.`,
      issues: analysis.issues,
    });
    return;
  }
  try {
    const judges = createJudgesAtomic(db, importedJudgesToDrafts(analysis.judges));
    res.status(201).json({ importedJudges: judges.length, judges });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to commit imported judges.' });
  }
});

router.delete('/admin/judges/:id', requireAuth, requireRole('admin'), (req, res) => {
  const db = getDb();
  const idx = db.judges.findIndex((j) => j.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Judge not found.' });
    return;
  }
  const judge = db.judges[idx];
  if (db.evaluations.some((e) => e.judgeId === judge.id)) {
    res.status(409).json({
      error: 'Cannot delete a judge who has submitted project evaluations. Disable judge access instead.',
    });
    return;
  }
  db.judges.splice(idx, 1);
  saveDb();
  res.json({ ok: true });
});

router.get('/admin/evaluations', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const evalsByTeam = new Map<string, typeof db.evaluations>();
  for (const e of db.evaluations) {
    const list = evalsByTeam.get(e.teamId);
    if (list) list.push(e);
    else evalsByTeam.set(e.teamId, [e]);
  }
  const judgeById = new Map(db.judges.map((j) => [j.id, j]));
  const maxTotal = db.criteria.reduce((s, c) => s + c.maxMarks, 0) || 100;

  const rows = db.teams
    .map((t) => {
      const teamEvals = evalsByTeam.get(t.id) ?? [];
      const avg =
        teamEvals.length > 0
          ? Math.round((teamEvals.reduce((s, e) => s + e.totalScore, 0) / teamEvals.length) * 10) / 10
          : 0;
      const details = teamEvals.map((e) => {
        const j = judgeById.get(e.judgeId);
        return { judgeName: j?.fullName ?? 'Judge', totalScore: e.totalScore, maxTotal: e.maxTotal, comments: e.comments };
      });
      return {
        teamId: t.id,
        teamCode: t.teamCode,
        teamName: t.teamName,
        projectTitle: t.projectTitle,
        department: t.department,
        section: t.section,
        roomNo: t.roomNo || 'Unassigned',
        evalCount: teamEvals.length,
        avgScore: avg,
        maxTotal,
        details,
      };
    })
    .sort((a, b) => b.avgScore - a.avgScore || b.evalCount - a.evalCount);

  res.json({ rows, criteria: [...db.criteria].sort((a, b) => a.sortOrder - b.sortOrder) });
});

router.get('/admin/volunteers', requireAuth, requireRole('admin'), (_req, res) => {
  const db = ensureDatabaseShape(getDb());
  const volunteers = (db.volunteers ?? []).map((v) => {
    const pendingClaim = (db.accountClaims ?? []).find(
      (c) => c.role === 'volunteer' && c.status === 'pending' && c.registrationId === v.id,
    );
    return {
      ...v,
      accountStatus: computeRoleAccountStatus(db, 'volunteer', v.email, !v.isActive),
      pendingClaimId: pendingClaim?.id,
    };
  });
  res.json({ volunteers });
});

router.post('/admin/volunteers', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({
      fullName: z.string().trim().min(2).max(120),
      srn: z.string().trim().min(2).max(40),
      email: z.string().trim().email().max(160),
      phone: z.string().trim().min(7).max(40),
      department: z.string().trim().min(2).max(40),
      semester: z.number().int().min(1).max(10).optional(),
      section: z.string().trim().min(1).max(20),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Provide full name, SRN, valid email, phone, department, and section.',
    });
    return;
  }
  const db = getDb();
  try {
    const [volunteer] = createVolunteersAtomic(db, [parsed.data]);
    res.status(201).json({
      volunteer: {
        ...volunteer,
        accountStatus: computeRoleAccountStatus(db, 'volunteer', volunteer.email, !volunteer.isActive),
      },
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not register volunteer.' });
  }
});

router.patch('/admin/volunteers/:id', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({
      fullName: z.string().trim().min(2).max(120).optional(),
      srn: z.string().trim().min(2).max(40).optional(),
      email: z.string().trim().email().max(160).optional(),
      phone: z.string().trim().min(7).max(40).optional(),
      department: z.string().trim().min(2).max(40).optional(),
      semester: z.number().int().min(1).max(10).optional(),
      section: z.string().trim().min(1).max(20).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid volunteer update payload.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  const vol = db.volunteers!.find((v) => v.id === req.params.id);
  if (!vol) {
    res.status(404).json({ error: 'Volunteer not found.' });
    return;
  }
  if (parsed.data.email !== undefined) {
    const cleanEmail = normalizeEmail(parsed.data.email);
    if (db.volunteers!.some((v) => v.id !== vol.id && normalizeEmail(v.email) === cleanEmail)) {
      res.status(409).json({ error: `Email "${cleanEmail}" is already registered.` });
      return;
    }
    vol.email = cleanEmail;
  }
  if (parsed.data.srn !== undefined) {
    const cleanSrn = normalizeSrn(parsed.data.srn);
    if (db.volunteers!.some((v) => v.id !== vol.id && normalizeSrn(v.studentCode) === cleanSrn)) {
      res.status(409).json({ error: `SRN "${cleanSrn}" is already registered.` });
      return;
    }
    vol.studentCode = cleanSrn;
  }
  if (parsed.data.fullName !== undefined) vol.fullName = normalizeText(parsed.data.fullName);
  if (parsed.data.phone !== undefined) vol.phone = normalizePhone(parsed.data.phone);
  if (parsed.data.department !== undefined) vol.department = normalizeText(parsed.data.department).toUpperCase();
  if (parsed.data.semester !== undefined) vol.semester = parsed.data.semester;
  if (parsed.data.section !== undefined) vol.section = normalizeText(parsed.data.section).toUpperCase();
  vol.className = vol.semester
    ? generateClassName(vol.semester, vol.department, vol.section)
    : `${vol.department}-${vol.section}`;
  vol.updatedAt = new Date().toISOString();
  saveDb();
  res.json({ volunteer: vol });
});

router.post('/admin/volunteers/:id/access', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify enabled boolean.' });
    return;
  }
  const db = getDb();
  try {
    const volunteer = setVolunteerAccess(db, req.params.id, parsed.data.enabled);
    res.json({
      volunteer,
      accountStatus: computeRoleAccountStatus(db, 'volunteer', volunteer.email, !volunteer.isActive),
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update volunteer access.' });
  }
});

router.post('/admin/volunteers/bulk-import', requireAuth, requireRole('admin'), (req, res) => {
  const rowSchema = z.object({
    rowNumber: z.number().int().min(2).max(MAX_IMPORT_ROWS + 5),
    values: z.object({
      'Full Name': z.string().max(160),
      SRN: z.string().max(60),
      Email: z.string().max(180),
      Phone: z.string().max(40),
      Department: z.string().max(60),
      Semester: z.string().max(20),
      Section: z.string().max(30),
    }),
    formulaColumns: z.array(z.string()).optional().default([]),
  });
  const parsed = z
    .object({ rows: z.array(rowSchema).min(1).max(MAX_IMPORT_ROWS) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid standardized Volunteer Excel import payload.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  const rawRows: RawGenericSheetRow<VolunteerImportHeader>[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<VolunteerImportHeader, string>,
    formulaColumns: r.formulaColumns.filter((c): c is VolunteerImportHeader =>
      (VOLUNTEER_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));
  const analysis = validateVolunteerRows(rawRows, {
    existingEmails: new Set(db.volunteers!.map((v) => normalizeEmail(v.email))),
    existingSrns: new Set(db.volunteers!.map((v) => normalizeSrn(v.studentCode))),
  });
  if (analysis.issues.length > 0 || analysis.validCount !== analysis.totalRows) {
    res.status(422).json({
      error: `Import validation failed with ${analysis.issues.length} issue(s). Resolve spreadsheet errors before importing.`,
      issues: analysis.issues,
    });
    return;
  }
  try {
    const volunteers = createVolunteersAtomic(db, importedVolunteersToDrafts(analysis.volunteers));
    res.status(201).json({ importedVolunteers: volunteers.length, volunteers });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to commit imported volunteers.' });
  }
});

router.delete('/admin/volunteers/:id', requireAuth, requireRole('admin'), (req, res) => {
  const db = ensureDatabaseShape(getDb());
  const idx = db.volunteers!.findIndex((v) => v.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Volunteer not found.' });
    return;
  }
  const vol = db.volunteers![idx];
  const hasHistory = db.members.some(
    (m) =>
      m.present &&
      m.markedBy &&
      (m.markedBy.trim().toLowerCase() === vol.fullName.trim().toLowerCase() ||
        m.markedBy.trim().toLowerCase() === vol.email.trim().toLowerCase()),
  );
  if (hasHistory) {
    res.status(409).json({
      error:
        'Cannot remove a volunteer with recorded attendance check-ins. Disable volunteer access instead.',
    });
    return;
  }
  db.volunteers!.splice(idx, 1);
  saveDb();
  res.json({ ok: true });
});

// Admin Certificate Settings
router.get('/admin/certificate-settings', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ settings: getDb().certificateSettings });
});

router.post('/admin/certificate-settings', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    eventName: z.string().trim().min(2).max(120),
    clubName: z.string().trim().min(2).max(100),
    issuerLine: z.string().trim().min(2).max(160),
    bodyText: z.string().trim().min(5).max(400),
    backgroundDataUrl: z.string().max(3_000_000).optional(),
    signatories: z
      .array(
        z.object({
          id: z.string().optional(),
          name: z.string().trim().min(2).max(100),
          title: z.string().trim().min(2).max(100),
          organization: z.string().trim().max(100).default(''),
          signatureDataUrl: z.string().max(800_000).optional(),
        }),
      )
      .min(1)
      .max(4),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid certificate template settings.' });
    return;
  }
  const db = getDb();
  if (parsed.data.backgroundDataUrl && !/^data:image\/(png|jpeg|jpg|webp);base64,/.test(parsed.data.backgroundDataUrl)) {
    res.status(400).json({ error: 'Background must be a PNG, JPG, or WebP image.' });
    return;
  }
  for (const s of parsed.data.signatories) {
    if (s.signatureDataUrl && !/^data:image\/(png|jpeg|jpg|webp);base64,/.test(s.signatureDataUrl)) {
      res.status(400).json({ error: 'Signature must be a PNG, JPG, or WebP image.' });
      return;
    }
  }
  db.certificateSettings = {
    ...db.certificateSettings,
    eventName: parsed.data.eventName.trim(),
    clubName: parsed.data.clubName.trim(),
    issuerLine: parsed.data.issuerLine.trim(),
    bodyText: parsed.data.bodyText.trim(),
    backgroundDataUrl: parsed.data.backgroundDataUrl ?? db.certificateSettings.backgroundDataUrl,
    signatories: parsed.data.signatories.map((s) => ({
      id: s.id || generateId('sig'),
      name: s.name.trim(),
      title: s.title.trim(),
      organization: s.organization.trim(),
      signatureDataUrl: s.signatureDataUrl,
    })),
    updatedAt: new Date().toISOString(),
  };
  saveDb();
  res.json({ settings: db.certificateSettings });
});

export default router;
