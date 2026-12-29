import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  clearSessionCookie,
  generateId,
  requireAuth,
  requireRole,
  verifyAdminPasscode,
  type AuthedRequest,
} from '../auth.ts';
import {
  REFRESH_BINDING_TTL_MS,
  bindTabSession,
  getTabSessionBinding,
  revokeAllSessionsForUser,
  revokeSessionById,
  revokeUserRoleSessions,
} from '../services/sessionService.ts';
import {
  SupabaseAuthError,
  deleteSupabaseAuthUser,
  extractSessionIdFromJwt,
  provisionSupabaseAuthUser,
  refreshSupabaseSession,
  signInWithSupabasePassword,
  signOutSupabaseSession,
  updateSupabaseUserPassword,
  verifySupabaseJwt,
} from '../services/supabaseAuth.ts';
import {
  buildPublicSession,
  getDb,
  resolveAppUserByAuthId,
  runDbMutation,
  saveDb,
  userHasRole,
} from '../store.ts';
import {
  AuthWorkflowError,
  SUPABASE_AUTH_SENTINEL_HASH,
  createDirectAccount,
  migrateLegacyUserToSupabase,
  requestPasswordRecovery,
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
  addTeamMemberAtomic,
  computeRoleAccountStatus,
  createTeamsWithParticipants,
  ensureDatabaseShape,
  hashActivationToken,
  importedTeamsToDrafts,
  invalidatePendingChallengesFor,
  removeTeamMemberAtomic,
  replaceTeamLeader,
  revokeUserRoleAuthorization,
  setTeamLeaderPortalAccess,
  updateTeamMemberAtomic,
} from '../services/teamService.ts';
import {
  normalizeAssignedRooms,
  resolveCanonicalRoomNo,
} from '../../src/shared/evaluationUtils.ts';
import {
  buildAdminEvaluationsPayload,
  deleteEvaluationDraft,
  getJudgeWorkspace,
  removeCriterion,
  reopenEvaluation,
  reorderCriteria,
  saveEvaluationDraft,
  submitJudgeEvaluation,
  updateEvaluationConfig,
  upsertCriterion,
} from '../services/evaluationService.ts';
import {
  buildAcademicConfigPayload,
  createAcademicDepartment,
  createAcademicSubject,
  deleteAcademicOffering,
  toggleAcademicOffering,
  updateAcademicSubject,
  upsertAcademicOffering,
} from '../services/academicService.ts';
import {
  buildAcademicGroupKey,
  normalizeAcademicConfig,
  resolveAcademicSelection,
  semesterToAcademicYear,
} from '../../src/shared/academicConfig.ts';
import {
  commitJudgeAutoAllocation,
  planJudgeAutoAllocation,
} from '../services/judgeAllocationService.ts';
import {
  JUDGE_IMPORT_HEADERS,
  ROOM_IMPORT_HEADERS,
  VOLUNTEER_IMPORT_HEADERS,
  normalizeRoomNumber,
  validateJudgeRows,
  validateRoomRows,
  validateVolunteerRows,
  type JudgeImportHeader,
  type RawGenericSheetRow,
  type RoomImportHeader,
  type VolunteerImportHeader,
} from '../../src/shared/excelSchemas.ts';
import {
  buildAdminRoomsPayload,
  commitAutoAllocation,
  createRoomsAtomic,
  deleteRoomAtomic,
  importedRoomsToDrafts,
  planAutoAllocation,
  resolveTeamCohort,
  updateRoomAtomic,
} from '../services/roomService.ts';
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
  const activeTeams = db.teams.filter((t) => t.isActive !== false);
  const activeTeamIds = new Set(activeTeams.map((t) => t.id));
  const activeMembers = db.members.filter((m) => activeTeamIds.has(m.teamId));
  const activeRooms = db.rooms.filter((r) => r.isActive !== false);
  const activeJudges = db.judges.filter((j) => j.isActive !== false);
  res.json({
    config: db.config,
    totals: {
      teams: activeTeams.length,
      students: activeMembers.length,
      rooms: activeRooms.length,
      judges: activeJudges.length,
      present: activeMembers.filter((m) => m.present).length,
    },
  });
});

// Academic configuration (read-only master offerings for dropdowns & portals)
router.get('/academic-config', (_req, res) => {
  res.json(buildAcademicConfigPayload(getDb()));
});

router.get('/admin/academic-config', requireAuth, requireRole('admin'), (_req, res) => {
  res.json(buildAcademicConfigPayload(getDb()));
});

router.post('/admin/academic-config/departments', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      code: z.string().trim().min(2).max(16),
      name: z.string().trim().min(2).max(120),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid department code and full name.' });
    return;
  }
  try {
    const payload = await createAcademicDepartment(getDb(), parsed.data);
    res.status(201).json(payload);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not add department.' });
  }
});

router.post('/admin/academic-config/subjects', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      code: z.string().trim().min(2).max(20),
      name: z.string().trim().min(2).max(120),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid subject code and display name.' });
    return;
  }
  try {
    const payload = await createAcademicSubject(getDb(), parsed.data);
    res.status(201).json(payload);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not add subject.' });
  }
});

router.patch('/admin/academic-config/subjects/:code', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(120).optional(),
      isActive: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid subject update fields.' });
    return;
  }
  try {
    const payload = await updateAcademicSubject(getDb(), req.params.code, parsed.data);
    res.json(payload);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update subject.' });
  }
});

router.post('/admin/academic-config/offerings', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      departmentCode: z.string().trim().min(2).max(16),
      semester: z.number().int().min(1).max(10),
      subjectCode: z.string().trim().min(2).max(20),
      isActive: z.boolean().optional().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid department, semester, and subject combination.' });
    return;
  }
  try {
    const payload = await upsertAcademicOffering(getDb(), parsed.data);
    res.status(201).json(payload);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not associate academic offering.' });
  }
});

router.patch('/admin/academic-config/offerings/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify active status boolean.' });
    return;
  }
  try {
    const payload = await toggleAcademicOffering(getDb(), req.params.id, parsed.data.isActive);
    res.json(payload);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update academic offering status.' });
  }
});

router.delete('/admin/academic-config/offerings/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const payload = await deleteAcademicOffering(getDb(), req.params.id);
    res.json(payload);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not delete academic offering.' });
  }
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
    rooms: db.rooms.filter((r) => r.isActive !== false).map((r) => r.roomNo),
  });
});

function resolveActivePublicSession(
  db: ReturnType<typeof getDb>,
  userId: string,
  role: import('../../src/shared/types.ts').UserRole,
) {
  const session = buildPublicSession(userId, role);
  if (!session) return null;
  if (session.role === 'student') {
    const leaderMember = db.members.find(
      (m) =>
        m.isLeader &&
        (m.userId === session.id || m.email.toLowerCase() === session.email.toLowerCase()),
    );
    const team = leaderMember ? db.teams.find((t) => t.id === leaderMember.teamId) : undefined;
    if (!leaderMember || !team || team.isActive === false || team.studentAccessDisabled) {
      return null;
    }
  } else if (session.role === 'volunteer') {
    const vol = (db.volunteers ?? []).find(
      (v) => v.userId === session.id || v.email.toLowerCase() === session.email.toLowerCase(),
    );
    if (!vol || !vol.isActive) return null;
  } else if (session.role === 'judge') {
    const judge = db.judges.find(
      (j) => j.userId === session.id || j.email.toLowerCase() === session.email.toLowerCase(),
    );
    if (!judge || judge.isActive === false) return null;
  }
  return session;
}

router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const session = buildPublicSession(req.auth!.sub, req.auth!.role);
  if (!session) {
    res.status(401).json({ error: 'Account unavailable' });
    return;
  }
  const db = getDb();
  if (session.role === 'student') {
    const leaderMember = db.members.find(
      (m) =>
        m.isLeader &&
        (m.userId === session.id || m.email.toLowerCase() === session.email.toLowerCase()),
    );
    const team = leaderMember ? db.teams.find((t) => t.id === leaderMember.teamId) : undefined;
    if (!leaderMember || !team || team.isActive === false || team.studentAccessDisabled) {
      res.status(403).json({ error: 'Student portal access has been disabled.' });
      return;
    }
  }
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
  res.json({ user: { ...session, sid: req.auth!.sid } });
});

router.post('/auth/login', async (req, res) => {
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
  if (!user.isActive || user.accountStatus === 'disabled' || user.disabledRoles?.includes(targetRole)) {
    res.status(403).json({ error: 'Portal access for this account has been disabled.' });
    return;
  }
  if (!userHasRole(user, targetRole)) {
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
      await runDbMutation(async (mutDb) => {
        const m = mutDb.members.find((x) => x.id === leaderMember.id);
        if (m && !m.userId) {
          m.userId = user.id;
          await saveDb();
        }
      });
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
      await runDbMutation(async (mutDb) => {
        const v = (mutDb.volunteers ?? []).find((x) => x.id === vol.id);
        if (v && !v.userId) {
          v.userId = user.id;
          await saveDb();
        }
      });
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
      await runDbMutation(async (mutDb) => {
        const j = mutDb.judges.find((x) => x.id === judge.id);
        if (j && !j.userId) {
          j.userId = user.id;
          await saveDb();
        }
      });
    }
  }

  try {
    // Transparent credential migration for legacy custom-auth users on first Supabase login
    if (!user.authUserId) {
      await runDbMutation(async (mutDb) => {
        const freshUser = mutDb.users.find((u) => u.id === user.id);
        if (freshUser && !freshUser.authUserId) {
          await migrateLegacyUserToSupabase(freshUser, parsed.data.password);
        }
      });
    }
    const latestUser = getDb().users.find((u) => u.id === user.id) ?? user;
    const tokens = await signInWithSupabasePassword(email, parsed.data.password);
    if (tokens.authUserId !== latestUser.authUserId) {
      res.status(401).json({ error: 'Authentication identity mismatch.' });
      return;
    }
    await bindTabSession({
      sessionId: tokens.sessionId,
      userId: user.id,
      role: targetRole,
      expiresAtMs: Date.now() + REFRESH_BINDING_TTL_MS,
    });

    const session = buildPublicSession(user.id, targetRole)!;
    clearSessionCookie(res, req);
    res.json({
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
      sid: tokens.sessionId,
      activeRole: targetRole,
      user: { ...session, sid: tokens.sessionId },
    });
  } catch (err) {
    if (err instanceof AuthWorkflowError || err instanceof SupabaseAuthError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Invalid email or password.' });
  }
});

router.post('/auth/refresh', async (req, res) => {
  const parsed = z
    .object({
      refreshToken: z.string().min(10).max(4096),
      activeRole: z.enum(['student', 'volunteer', 'judge', 'admin']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Refresh token is required.' });
    return;
  }
  const db = getDb();
  try {
    const refreshed = await refreshSupabaseSession(parsed.data.refreshToken);
    const appUser = resolveAppUserByAuthId(refreshed.authUserId);
    if (!appUser || appUser.isDemo) {
      await signOutSupabaseSession({
        accessToken: refreshed.accessToken,
        authUserId: refreshed.authUserId,
        scope: 'local',
      });
      res.status(403).json({ error: 'Portal access unavailable or unregistered.' });
      return;
    }

    const binding = await getTabSessionBinding(refreshed.sessionId);
    if (binding.found && !binding.active) {
      await signOutSupabaseSession({
        accessToken: refreshed.accessToken,
        authUserId: refreshed.authUserId,
        scope: 'local',
      });
      res.status(401).json({ error: 'Session expired or signed out.' });
      return;
    }

    const headerRole = req.headers['x-active-role'];
    const requestedRole =
      parsed.data.activeRole ??
      (typeof headerRole === 'string' &&
      (headerRole === 'admin' ||
        headerRole === 'student' ||
        headerRole === 'volunteer' ||
        headerRole === 'judge')
        ? headerRole
        : undefined);
    const resolvedRole = binding.role ?? requestedRole ?? appUser.role;

    const activeSession = resolveActivePublicSession(db, appUser.id, resolvedRole);
    if (!activeSession) {
      await revokeSessionById(refreshed.sessionId);
      await signOutSupabaseSession({
        accessToken: refreshed.accessToken,
        authUserId: refreshed.authUserId,
        scope: 'local',
      });
      res.status(403).json({ error: 'Portal access unavailable or disabled.' });
      return;
    }

    await bindTabSession({
      sessionId: refreshed.sessionId,
      userId: appUser.id,
      role: resolvedRole,
      expiresAtMs: Date.now() + REFRESH_BINDING_TTL_MS,
    });

    clearSessionCookie(res, req);
    res.json({
      token: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
      expiresAt: refreshed.expiresAt,
      sid: refreshed.sessionId,
      activeRole: resolvedRole,
      user: { ...activeSession, sid: refreshed.sessionId },
    });
  } catch (err) {
    if (err instanceof AuthWorkflowError || err instanceof SupabaseAuthError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Could not refresh session. Please sign in again.' });
  }
});

router.post('/auth/logout', async (req, res) => {
  const parsed = z
    .object({
      scope: z.enum(['local', 'global']).optional().default('local'),
      refreshToken: z.string().max(4096).optional(),
    })
    .safeParse(req.body ?? {});
  const scope = parsed.success ? parsed.data.scope : 'local';

  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;

  const claims = bearerToken ? await verifySupabaseJwt(bearerToken).catch(() => null) : null;
  const sid = claims?.sessionId || (bearerToken ? extractSessionIdFromJwt(bearerToken) : null);
  const appUser = claims?.authUserId ? resolveAppUserByAuthId(claims.authUserId) : null;

  try {
    await signOutSupabaseSession({
      accessToken: bearerToken,
      authUserId: claims?.authUserId ?? appUser?.authUserId ?? null,
      scope,
    });
    if (scope === 'global' && appUser) {
      await revokeAllSessionsForUser(appUser.id);
    } else if (sid) {
      await revokeSessionById(sid);
    }
  } catch {
    // non-fatal revocation error
  }
  clearSessionCookie(res, req);
  res.json({ ok: true, scope });
});

router.post('/auth/register', (_req, res) => {
  res.status(403).json({
    error: 'Direct public registration is disabled. Use your pre-approved role Sign Up page after administrator registration.',
  });
});

// Single-page administrator-preapproved Sign Up (direct account creation)
router.post('/auth/signup', async (req, res) => {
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
    const out = await createDirectAccount(db, parsed.data);
    res.status(201).json(out);
  } catch (err) {
    if (err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not create account.' });
  }
});

router.get('/auth/reset-token-info', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token) {
    res.status(400).json({ error: 'Password reset token is required.' });
    return;
  }
  const db = ensureDatabaseShape(getDb());
  const tokenHash = hashActivationToken(token);
  const record = db.activationTokens!.find(
    (t) => t.tokenHash === tokenHash && t.kind === 'password_reset',
  );
  if (!record || record.usedAt) {
    res.status(404).json({ error: 'This password reset link is invalid or has already been used.' });
    return;
  }
  if (new Date(record.expiresAt).getTime() < Date.now()) {
    res.status(410).json({ error: 'This password reset link has expired. Request a new one.' });
    return;
  }
  const user = db.users.find((u) => u.id === record.userId);
  if (!user || user.isDemo || !user.isActive || user.accountStatus === 'disabled') {
    res.status(403).json({ error: 'Associated account is unavailable.' });
    return;
  }
  res.json({
    valid: true,
    email: user.email,
    fullName: user.fullName,
  });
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

router.post('/auth/verify-reset-otp', async (req, res) => {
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
    const result = await verifyPasswordRecoveryOtp(db, parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not verify recovery code.' });
  }
});

router.post('/auth/reset-password', async (req, res) => {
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
  const tokenHash = hashActivationToken(parsed.data.token);
  try {
    const resetResult = await runDbMutation(async (db) => {
      ensureDatabaseShape(db);
      const record = db.activationTokens!.find(
        (t) => t.tokenHash === tokenHash && t.kind === 'password_reset',
      );
      if (!record || record.usedAt) {
        throw new AuthWorkflowError('Password reset link is invalid or already used.', 404);
      }
      if (new Date(record.expiresAt).getTime() < Date.now()) {
        throw new AuthWorkflowError('Password reset link has expired. Request a new reset link.', 410);
      }
      const user = db.users.find((u) => u.id === record.userId);
      if (!user || user.isDemo || !user.isActive || user.accountStatus === 'disabled') {
        throw new AuthWorkflowError('Account unavailable or disabled.', 403);
      }

      if (user.authUserId) {
        await updateSupabaseUserPassword(user.authUserId, parsed.data.password);
      } else {
        const provisioned = await provisionSupabaseAuthUser({
          email: user.email,
          password: parsed.data.password,
          fullName: user.fullName,
          appUserId: user.id,
        });
        user.authUserId = provisioned.authUserId;
        user.authProvider = 'supabase';
        user.migratedToSupabaseAt = new Date().toISOString();
      }
      user.passwordHash = SUPABASE_AUTH_SENTINEL_HASH;
      record.usedAt = new Date().toISOString();
      await saveDb();
      return { userId: user.id, authUserId: user.authUserId! };
    });
    await signOutSupabaseSession({ authUserId: resetResult.authUserId, scope: 'global' });
    await revokeAllSessionsForUser(resetResult.userId);
    clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthWorkflowError || err instanceof SupabaseAuthError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update password.' });
  }
});

router.post('/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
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
  try {
    await runDbMutation(async (db) => {
      const user = db.users.find((u) => u.id === req.auth!.sub);
      if (!user || !user.isActive || !user.authUserId) {
        throw new AuthWorkflowError('Current password is incorrect or account unavailable.', 401);
      }
      const check = await signInWithSupabasePassword(user.email, parsed.data.currentPassword).catch(
        () => null,
      );
      if (!check || check.authUserId !== user.authUserId) {
        throw new AuthWorkflowError('Current password is incorrect.', 401);
      }
      await signOutSupabaseSession({
        accessToken: check.accessToken,
        authUserId: check.authUserId,
        scope: 'local',
      });
      await updateSupabaseUserPassword(user.authUserId, parsed.data.newPassword);
      user.passwordHash = SUPABASE_AUTH_SENTINEL_HASH;
      await saveDb();
    });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthWorkflowError || err instanceof SupabaseAuthError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update password.' });
  }
});

router.post('/auth/claim-admin', async (req, res) => {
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
  const hasPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  if (hasPasscode && (!parsed.data.passcode || !verifyAdminPasscode(parsed.data.passcode))) {
    res.status(403).json({ error: 'Invalid admin setup passcode.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const fullName = parsed.data.fullName.trim();

  try {
    const claimed = await runDbMutation(async (db) => {
      if (!hasPasscode && db.meta.adminClaimed) {
        throw new AuthWorkflowError('Admin account already claimed. Please sign in.', 403);
      }
      if (db.users.some((u) => !u.isDemo && u.email.toLowerCase() === email)) {
        throw new AuthWorkflowError('Email already registered. Please sign in.', 409);
      }

      const userId = generateId('usr');
      const nowIso = new Date().toISOString();
      let authUserId: string | null = null;

      try {
        const provisioned = await provisionSupabaseAuthUser({
          email,
          password: parsed.data.password,
          fullName,
          appUserId: userId,
        });
        authUserId = provisioned.authUserId;

        db.users.push({
          id: userId,
          authUserId,
          authProvider: 'supabase',
          migratedToSupabaseAt: nowIso,
          email,
          passwordHash: SUPABASE_AUTH_SENTINEL_HASH,
          role: 'admin',
          authorizedRoles: ['admin'],
          fullName,
          isDemo: false,
          isActive: true,
          accountStatus: 'activated',
          createdAt: nowIso,
        });
        db.meta.adminClaimed = true;
        await saveDb();

        const tokens = await signInWithSupabasePassword(email, parsed.data.password);
        await bindTabSession({
          sessionId: tokens.sessionId,
          userId,
          role: 'admin',
          expiresAtMs: Date.now() + REFRESH_BINDING_TTL_MS,
        });

        const session = buildPublicSession(userId, 'admin')!;
        return { tokens, session };
      } catch (err) {
        if (authUserId) {
          db.users = db.users.filter((u) => u.id !== userId);
          db.meta.adminClaimed = db.users.some((u) => !u.isDemo && u.role === 'admin');
          await deleteSupabaseAuthUser(authUserId);
        }
        throw err;
      }
    });

    clearSessionCookie(res, req);
    res.status(201).json({
      token: claimed.tokens.accessToken,
      refreshToken: claimed.tokens.refreshToken,
      expiresAt: claimed.tokens.expiresAt,
      sid: claimed.tokens.sessionId,
      activeRole: 'admin',
      user: { ...claimed.session, sid: claimed.tokens.sessionId },
    });
  } catch (err) {
    if (err instanceof AuthWorkflowError || err instanceof SupabaseAuthError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not complete administrator setup.' });
  }
});

router.post('/auth/demo-session', (_req, res) => {
  res.status(403).json({ error: 'Demo mode has been disabled.' });
});

// ---------------------------------------------------------------------------
// STUDENT PORTAL (Team-leader-only — sees ONLY own team)
// ---------------------------------------------------------------------------
function getCertificateAccessPayload(db: ReturnType<typeof getDb>) {
  return {
    enabled: db.meta.certificateAccessEnabled !== false,
    updatedAt: db.meta.certificateAccessUpdatedAt,
    updatedBy: db.meta.certificateAccessUpdatedBy,
  };
}

function resolveAuthorizedStudentCertificateContext(
  db: ReturnType<typeof getDb>,
  auth: NonNullable<AuthedRequest['auth']>,
  requestedTeamId?: string,
) {
  if (db.meta.certificateAccessEnabled === false) {
    return {
      ok: false as const,
      status: 403,
      code: 'CERTIFICATE_ACCESS_DISABLED',
      error: 'Certificate downloads are temporarily disabled by the administrator.',
    };
  }
  const user = db.users.find((u) => u.id === auth.sub);
  if (!user || user.accountStatus === 'disabled' || user.disabledRoles?.includes('student')) {
    return {
      ok: false as const,
      status: 403,
      code: 'STUDENT_NOT_AUTHORIZED',
      error: 'You are not authorized to download certificates.',
    };
  }
  const authEmail = auth.email.toLowerCase();
  const leaderMatches = db.members.filter(
    (m) =>
      m.isLeader &&
      (m.userId === auth.sub || m.email.toLowerCase() === authEmail),
  );
  if (leaderMatches.length === 0) {
    return {
      ok: false as const,
      status: 403,
      code: 'STUDENT_NOT_AUTHORIZED',
      error: 'Only designated team leaders can download team certificates.',
    };
  }

  let member = leaderMatches[0];
  let team = db.teams.find((t) => t.id === member.teamId);

  if (requestedTeamId) {
    const requestedMatch = leaderMatches.find((m) => m.teamId === requestedTeamId);
    if (!requestedMatch) {
      return {
        ok: false as const,
        status: 403,
        code: 'STUDENT_NOT_AUTHORIZED',
        error: 'You are not authorized to access certificates for this team.',
      };
    }
    member = requestedMatch;
    team = db.teams.find((t) => t.id === member.teamId);
  } else {
    const activeLeader = leaderMatches.find((m) => {
      const t = db.teams.find((x) => x.id === m.teamId);
      return t && t.isActive !== false && !t.studentAccessDisabled;
    });
    if (activeLeader) {
      member = activeLeader;
      team = db.teams.find((x) => x.id === activeLeader.teamId);
    }
  }

  if (!team || team.isActive === false || team.studentAccessDisabled) {
    return {
      ok: false as const,
      status: 403,
      code: 'STUDENT_NOT_AUTHORIZED',
      error: 'Team portal certificate access is unavailable.',
    };
  }
  if (!team.certificateApproved) {
    return {
      ok: false as const,
      status: 403,
      code: 'CERTIFICATE_NOT_RELEASED',
      error: 'Certificates have not been released for your team yet.',
    };
  }
  const members = db.members.filter((m) => m.teamId === team.id);
  const leader = members.find((m) => m.isLeader) ?? members[0];
  const room = db.rooms.find((r) => r.roomNo === team.roomNo) ?? null;
  return {
    ok: true as const,
    team: {
      ...team,
      leaderName: leader?.fullName ?? '',
      room,
    },
    members,
    settings: db.certificateSettings,
  };
}

router.get('/student/me', requireAuth, requireRole('student', 'admin'), async (req: AuthedRequest, res) => {
  const db = getDb();
  const certificateAccessEnabled = db.meta.certificateAccessEnabled !== false;
  const user = db.users.find((u) => u.id === req.auth!.sub);
  if (user?.accountStatus === 'disabled') {
    res.json({
      status: 'revoked',
      team: null,
      student: null,
      members: [],
      registrations: [],
      certificateAccessEnabled,
      certificateSettings: null,
    });
    return;
  }

  const authEmail = req.auth!.email.toLowerCase();
  const leaderMemberships = db.members.filter(
    (m) =>
      m.isLeader &&
      (m.userId === req.auth!.sub || m.email.toLowerCase() === authEmail),
  );
  const anyMemberships = db.members.filter(
    (m) => m.userId === req.auth!.sub || m.email.toLowerCase() === authEmail,
  );

  if (anyMemberships.length === 0) {
    res.json({
      status: 'missing_team',
      team: null,
      student: null,
      members: [],
      registrations: [],
      certificateAccessEnabled,
      certificateSettings: null,
    });
    return;
  }
  if (leaderMemberships.length === 0 && req.auth!.role === 'student') {
    res.json({
      status: 'not_leader',
      team: null,
      student: null,
      members: [],
      registrations: [],
      certificateAccessEnabled,
      certificateSettings: null,
    });
    return;
  }

  const candidateMembers = leaderMemberships.length > 0 ? leaderMemberships : anyMemberships;

  if (user?.role === 'student' && candidateMembers.some((m) => !m.userId)) {
    const candidateIds = new Set(candidateMembers.map((m) => m.id));
    await runDbMutation(async (mutDb) => {
      let updated = false;
      for (const m of mutDb.members) {
        if (candidateIds.has(m.id) && !m.userId) {
          m.userId = user.id;
          updated = true;
        }
      }
      if (updated) await saveDb();
    });
  }

  const seenTeamIds = new Set<string>();
  const activeRegistrations = candidateMembers
    .map((m) => {
      const team = db.teams.find((t) => t.id === m.teamId);
      if (!team || team.isActive === false || seenTeamIds.has(team.id)) return null;
      seenTeamIds.add(team.id);
      if (team.studentAccessDisabled || user?.disabledRoles?.includes('student')) {
        return { revoked: true as const, student: m, team };
      }
      const members = db.members.filter((x) => x.teamId === team.id);
      const leader = members.find((x) => x.isLeader) ?? members[0];
      const canonicalRoom = resolveCanonicalRoomNo(team.roomNo, db.rooms);
      const room =
        (canonicalRoom
          ? db.rooms.find((r) => r.roomNo.toUpperCase() === canonicalRoom.toUpperCase())
          : null) ?? null;
      return {
        revoked: false as const,
        student: m,
        team: {
          ...team,
          academicYear:
            team.academicYear ?? (team.semester ? semesterToAcademicYear(team.semester) : undefined),
          roomNo: canonicalRoom || team.roomNo,
          leaderName: leader?.fullName ?? '',
          room,
        },
        members,
        certificateSettings:
          certificateAccessEnabled && team.certificateApproved ? db.certificateSettings : null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const validRegs = activeRegistrations.filter(
    (r): r is Extract<(typeof activeRegistrations)[number], { revoked: false }> => !r.revoked,
  );

  if (validRegs.length === 0) {
    const anyRevoked = activeRegistrations.some((r) => r.revoked);
    res.json({
      status: anyRevoked ? 'revoked' : 'missing_team',
      team: null,
      student: null,
      members: [],
      registrations: [],
      certificateAccessEnabled,
      certificateSettings: null,
    });
    return;
  }

  validRegs.sort((a, b) => {
    const semDiff = (a.team.semester ?? 0) - (b.team.semester ?? 0);
    if (semDiff !== 0) return semDiff;
    const subjDiff = (a.team.subjectCode ?? a.team.subject).localeCompare(
      b.team.subjectCode ?? b.team.subject,
    );
    if (subjDiff !== 0) return subjDiff;
    return a.team.teamCode.localeCompare(b.team.teamCode);
  });

  const requestedTeamId =
    typeof req.query.teamId === 'string' ? req.query.teamId.trim() : '';
  const selected =
    (requestedTeamId
      ? validRegs.find((r) => r.team.id === requestedTeamId || r.team.teamCode === requestedTeamId)
      : undefined) ?? validRegs[0];

  res.json({
    status: 'linked',
    student: selected.student,
    team: selected.team,
    members: selected.members,
    selectedTeamId: selected.team.id,
    registrations: validRegs.map((r) => ({
      teamId: r.team.id,
      teamCode: r.team.teamCode,
      teamName: r.team.teamName,
      projectTitle: r.team.projectTitle,
      department: r.team.department,
      academicYear: r.team.academicYear,
      semester: r.team.semester,
      section: r.team.section,
      subjectCode: r.team.subjectCode,
      subject: r.team.subject,
      className: r.team.className,
      roomNo: r.team.roomNo,
      certificateApproved: r.team.certificateApproved,
      student: r.student,
      team: r.team,
      members: r.members,
      certificateSettings: r.certificateSettings,
    })),
    certificateAccessEnabled,
    // Strictly empty unless global Student Certificate Access is ON AND Admin released this team
    certificateSettings: selected.certificateSettings,
  });
});

// Enforced Student Certificate Download & Archive Endpoints (Certificate Access ON + Released + Authorized)
const handleStudentCertificateArchive = (req: AuthedRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  const db = getDb();
  const requestedTeamId =
    typeof req.query.teamId === 'string' ? req.query.teamId.trim() : undefined;
  const resolved = resolveAuthorizedStudentCertificateContext(db, req.auth!, requestedTeamId);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error, code: resolved.code });
    return;
  }
  res.json({
    team: resolved.team,
    members: resolved.members,
    settings: resolved.settings,
  });
};

router.get(
  '/student/certificates/archive/bundle',
  requireAuth,
  requireRole('student'),
  handleStudentCertificateArchive,
);

router.get(
  '/student/certificates/download-all',
  requireAuth,
  requireRole('student'),
  handleStudentCertificateArchive,
);

const handleStudentSingleCertificate = (req: AuthedRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  const db = getDb();
  const requestedTeamId =
    typeof req.query.teamId === 'string' ? req.query.teamId.trim() : undefined;
  const resolved = resolveAuthorizedStudentCertificateContext(db, req.auth!, requestedTeamId);
  if (!resolved.ok) {
    res.status(resolved.status).json({ error: resolved.error, code: resolved.code });
    return;
  }
  const memberId = String(req.params.memberId ?? '');
  const targetMember = resolved.members.find((m) => m.id === memberId);
  if (!targetMember) {
    res.status(403).json({
      error: 'Certificate access is restricted to registered members of your team.',
      code: 'STUDENT_NOT_AUTHORIZED',
    });
    return;
  }
  res.json({
    team: resolved.team,
    member: targetMember,
    settings: resolved.settings,
  });
};

router.get(
  '/student/certificates/:memberId/download',
  requireAuth,
  requireRole('student'),
  handleStudentSingleCertificate,
);

router.get(
  '/student/certificates/:memberId',
  requireAuth,
  requireRole('student'),
  handleStudentSingleCertificate,
);

router.patch('/student/team', requireAuth, requireRole('student'), async (req: AuthedRequest, res) => {
  const schema = z.object({
    teamId: z.string().trim().min(1).optional(),
    teamName: z.string().trim().min(2).max(100),
    projectTitle: z.string().trim().min(3).max(200),
    projectDescription: z.string().trim().max(1200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid team name and project title.' });
    return;
  }
  try {
    const team = await runDbMutation(async (db) => {
      const authEmail = req.auth!.email.toLowerCase();
      const leaderMatches = db.members.filter(
        (m) =>
          m.isLeader &&
          (m.userId === req.auth!.sub || m.email.toLowerCase() === authEmail),
      );
      if (leaderMatches.length === 0) {
        throw new TeamCreationError('No team is linked to your email yet.', 404);
      }
      const member = parsed.data.teamId
        ? leaderMatches.find((m) => m.teamId === parsed.data.teamId)
        : leaderMatches.find((m) =>
            db.teams.some((t) => t.id === m.teamId && t.isActive !== false),
          ) ?? leaderMatches[0];
      if (!member) {
        throw new TeamCreationError('You are not authorized to edit this team.', 403);
      }
      const targetTeam = db.teams.find((t) => t.id === member.teamId && t.isActive !== false);
      if (!targetTeam || targetTeam.studentAccessDisabled) {
        throw new TeamCreationError('Team editing is unavailable.', 403);
      }
      targetTeam.teamName = parsed.data.teamName.trim();
      targetTeam.projectTitle = parsed.data.projectTitle.trim();
      if (typeof parsed.data.projectDescription === 'string') {
        targetTeam.projectDescription = parsed.data.projectDescription.trim();
      }
      await saveDb();
      return targetTeam;
    });
    res.json({ team });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update team details.' });
  }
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

  let matchedStudentId: string | null = null;
  let matchingTeams: Array<{
    teamId: string;
    teamCode: string;
    teamName: string;
    department: string;
    semester?: number;
    subjectCode?: string;
    subject: string;
    roomNo: string;
  }> = [];

  let team = db.teams.find(
    (t) =>
      t.isActive !== false &&
      (t.qrToken.toUpperCase() === raw ||
        t.teamCode.toUpperCase() === raw ||
        t.teamName.toUpperCase() === raw),
  );
  if (!team) {
    const exactQrStudent = db.members.find((m) => m.qrToken.toUpperCase() === raw);
    const codeStudents = exactQrStudent
      ? [exactQrStudent]
      : db.members.filter((m) => m.studentCode.toUpperCase() === raw);

    for (const st of codeStudents) {
      const candidateTeam = db.teams.find((t) => t.id === st.teamId && t.isActive !== false);
      if (!candidateTeam) continue;
      if (!team) {
        team = candidateTeam;
        matchedStudentId = st.id;
      }
      matchingTeams.push({
        teamId: candidateTeam.id,
        teamCode: candidateTeam.teamCode,
        teamName: candidateTeam.teamName,
        department: candidateTeam.department,
        semester: candidateTeam.semester,
        subjectCode: candidateTeam.subjectCode,
        subject: candidateTeam.subject,
        roomNo: resolveCanonicalRoomNo(candidateTeam.roomNo, db.rooms) || 'Unassigned',
      });
    }
  }
  if (!team) {
    res.status(404).json({ error: 'No team matched this QR code or ID.' });
    return;
  }
  const members = db.members.filter((m) => m.teamId === team!.id);
  const leader = members.find((m) => m.isLeader) ?? members[0];
  const canonicalRoom = resolveCanonicalRoomNo(team!.roomNo, db.rooms);
  const roomObj = canonicalRoom
    ? db.rooms.find((r) => r.roomNo.toUpperCase() === canonicalRoom.toUpperCase()) ?? null
    : null;
  res.json({
    matchedBy: matchedStudentId ? 'student' : 'team',
    matchedStudentId,
    matchingTeams: matchingTeams.length > 1 ? matchingTeams : [],
    team: {
      ...team,
      academicYear:
        team.academicYear ?? (team.semester ? semesterToAcademicYear(team.semester) : undefined),
      roomNo: canonicalRoom,
      room: roomObj,
      leaderName: leader?.fullName ?? '',
    },
    members,
  });
});

router.post('/volunteer/mark-attendance', requireAuth, requireRole('volunteer', 'admin'), async (req: AuthedRequest, res) => {
  if (!ensureVolunteerOperationalAccess(req, res)) return;
  const schema = z.object({
    studentIds: z.array(z.string().min(1)).min(1).max(20),
    present: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one team member.' });
    return;
  }
  try {
    const out = await runDbMutation(async (db) => {
      const actor = db.users.find((u) => u.id === req.auth!.sub)?.fullName || req.auth!.email;
      const now = new Date().toISOString();
      const ids = new Set(parsed.data.studentIds);
      const activeTeamIds = new Set(
        db.teams.filter((t) => t.isActive !== false).map((t) => t.id),
      );
      let updated = 0;

      for (const m of db.members) {
        if (ids.has(m.id) && activeTeamIds.has(m.teamId)) {
          if (m.present !== parsed.data.present) {
            m.present = parsed.data.present;
            m.markedAt = parsed.data.present ? now : undefined;
            m.markedBy = parsed.data.present ? actor : undefined;
            updated += 1;
          }
        }
      }
      if (updated > 0) {
        await saveDb();
      }
      return {
        updated,
        members: db.members.filter((m) => ids.has(m.id) && activeTeamIds.has(m.teamId)),
      };
    });
    res.json(out);
  } catch {
    res.status(500).json({ error: 'Could not update attendance.' });
  }
});

router.get('/volunteer/attendance-list', requireAuth, requireRole('volunteer', 'admin'), (req: AuthedRequest, res) => {
  if (!ensureVolunteerOperationalAccess(req, res)) return;
  const db = getDb();
  const activeTeams = db.teams.filter((t) => t.isActive !== false);
  const activeTeamById = new Map(activeTeams.map((t) => [t.id, t]));
  const activeMembers = db.members.filter((m) => activeTeamById.has(m.teamId));
  const rows = activeMembers
    .filter((m) => m.present)
    .map((m) => {
      const team = activeTeamById.get(m.teamId);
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
        academicYear: team?.academicYear ?? m.academicYear,
        semester: team?.semester ?? m.semester,
        section: team?.section ?? m.section,
        subjectCode: team?.subjectCode ?? m.subjectCode,
        subject: team?.subject ?? m.subject,
        className: team?.className ?? m.className,
        roomNo: (team ? resolveCanonicalRoomNo(team.roomNo, db.rooms) : '') || 'Unassigned',
        markedAt: m.markedAt ?? '',
        markedBy: m.markedBy ?? '',
      };
    })
    .sort((a, b) => a.roomNo.localeCompare(b.roomNo) || a.teamName.localeCompare(b.teamName));

  const uniqueEnrolledKeys = new Set<string>();
  const uniquePresentKeys = new Set<string>();
  for (const m of activeMembers) {
    const key = m.email.trim().toLowerCase() || m.studentCode.trim().toUpperCase() || m.id;
    uniqueEnrolledKeys.add(key);
    if (m.present) uniquePresentKeys.add(key);
  }

  res.json({
    eventTitle: `${db.config.title} — ${db.config.clubName}`,
    totalEnrolled: activeMembers.length,
    totalPresent: rows.length,
    uniqueEnrolled: uniqueEnrolledKeys.size,
    uniquePresent: uniquePresentKeys.size,
    multiSubjectRegistrations: Math.max(0, activeMembers.length - uniqueEnrolledKeys.size),
    rows,
  });
});

// ---------------------------------------------------------------------------
// JUDGE PORTAL (ONLY allocated teams / room numbers for that judge)
// ---------------------------------------------------------------------------
router.get('/judge/teams', requireAuth, requireRole('judge'), (req: AuthedRequest, res) => {
  const db = getDb();
  const payload = getJudgeWorkspace(db, req.auth!);
  res.json(payload);
});

const evaluationPayloadSchema = z.object({
  teamId: z.string().trim().min(1),
  scores: z.record(z.string(), z.number().finite().min(0).max(1000)).default({}),
  comments: z.string().trim().max(2000).default(''),
  suggestions: z.string().trim().max(2000).optional().default(''),
});

router.put('/judge/evaluations/draft', requireAuth, requireRole('judge'), async (req: AuthedRequest, res) => {
  const parsed = evaluationPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid draft marks payload.' });
    return;
  }
  const db = getDb();
  try {
    const result = await saveEvaluationDraft(db, req.auth!, parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not save draft evaluation.' });
  }
});

router.delete(
  '/judge/evaluations/draft/:teamId',
  requireAuth,
  requireRole('judge'),
  async (req: AuthedRequest, res) => {
    const db = getDb();
    try {
      await deleteEvaluationDraft(db, req.auth!, req.params.teamId);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Could not delete draft evaluation.' });
    }
  },
);

async function handleJudgeSubmit(req: AuthedRequest, res: import('express').Response) {
  const parsed = evaluationPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid evaluation payload.' });
    return;
  }
  const db = getDb();
  try {
    const result = await submitJudgeEvaluation(db, req.auth!, parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not submit evaluation.' });
  }
}

router.post('/judge/evaluations/submit', requireAuth, requireRole('judge'), handleJudgeSubmit);
router.post('/judge/evaluations', requireAuth, requireRole('judge'), handleJudgeSubmit);

// ---------------------------------------------------------------------------
// ADMIN CONTROL ROOM (ONLY Admin can view/update ALL things)
// ---------------------------------------------------------------------------
router.get('/admin/overview', requireAuth, requireRole('admin'), (req, res) => {
  const db = getDb();
  const qDept = typeof req.query.department === 'string' ? req.query.department.trim().toUpperCase() : '';
  const qYear = typeof req.query.academicYear === 'string' ? Number(req.query.academicYear) : 0;
  const qSem = typeof req.query.semester === 'string' ? Number(req.query.semester) : 0;
  const qSubj = typeof req.query.subject === 'string' ? req.query.subject.trim().toUpperCase() : '';
  const qSec = typeof req.query.section === 'string' ? req.query.section.trim().toUpperCase() : '';

  const allActiveTeams = db.teams.filter((t) => t.isActive !== false);
  const filterOptions = {
    departments: Array.from(new Set(allActiveTeams.map((t) => t.department).filter(Boolean))).sort(),
    academicYears: Array.from(
      new Set(
        allActiveTeams
          .map((t) => t.academicYear ?? (t.semester ? semesterToAcademicYear(t.semester) : undefined))
          .filter((y): y is number => typeof y === 'number' && y > 0),
      ),
    ).sort((a, b) => a - b),
    semesters: Array.from(
      new Set(allActiveTeams.map((t) => t.semester).filter((s): s is number => typeof s === 'number')),
    ).sort((a, b) => a - b),
    subjects: Array.from(
      new Set(
        allActiveTeams
          .map((t) => (t.subjectCode || t.subject || '').trim())
          .filter(Boolean),
      ),
    ).sort(),
    sections: Array.from(new Set(allActiveTeams.map((t) => t.section).filter(Boolean))).sort(),
  };

  const activeTeams = allActiveTeams.filter((t) => {
    if (qDept && qDept !== 'ALL' && t.department.toUpperCase() !== qDept) return false;
    const tYear = t.academicYear ?? (t.semester ? semesterToAcademicYear(t.semester) : undefined);
    if (qYear > 0 && tYear !== qYear) return false;
    if (qSem > 0 && t.semester !== qSem) return false;
    if (
      qSubj &&
      qSubj !== 'ALL' &&
      (t.subjectCode ?? '').toUpperCase() !== qSubj &&
      t.subject.toUpperCase() !== qSubj
    ) {
      return false;
    }
    if (qSec && qSec !== 'ALL' && t.section.toUpperCase() !== qSec) return false;
    return true;
  });

  const activeTeamIds = new Set(activeTeams.map((t) => t.id));
  const activeMembers = db.members.filter((m) => activeTeamIds.has(m.teamId));
  const activeRooms = db.rooms.filter((r) => r.isActive !== false);

  const totalTeams = activeTeams.length;
  const totalStudents = activeMembers.length;
  const uniquePersonMap = new Map<string, number>();
  let presentStudents = 0;
  const memberStatsByTeam = new Map<string, { students: number; present: number }>();
  for (const m of activeMembers) {
    if (m.present) presentStudents += 1;
    const personKey = m.email.trim().toLowerCase() || m.studentCode.trim().toUpperCase() || m.id;
    uniquePersonMap.set(personKey, (uniquePersonMap.get(personKey) ?? 0) + 1);
    const stats = memberStatsByTeam.get(m.teamId) ?? { students: 0, present: 0 };
    stats.students += 1;
    if (m.present) stats.present += 1;
    memberStatsByTeam.set(m.teamId, stats);
  }
  const uniqueStudents = uniquePersonMap.size;
  let multiSubjectStudents = 0;
  for (const count of uniquePersonMap.values()) {
    if (count > 1) multiSubjectStudents += 1;
  }

  let assignedTeams = 0;
  let certificatesApproved = 0;
  const roomTeamCounts = new Map<string, number>();
  const deptMap = new Map<string, { department: string; teams: number; students: number; present: number }>();
  const semMap = new Map<number, { semester: number; academicYear: number; teams: number; students: number; present: number }>();
  const subjMap = new Map<string, { subjectCode: string; subject: string; teams: number; students: number; present: number }>();

  for (const t of activeTeams) {
    const canonicalRoom = resolveCanonicalRoomNo(t.roomNo, activeRooms);
    if (canonicalRoom) {
      assignedTeams += 1;
      roomTeamCounts.set(canonicalRoom, (roomTeamCounts.get(canonicalRoom) ?? 0) + 1);
    }
    if (t.certificateApproved) certificatesApproved += 1;
    const tStats = memberStatsByTeam.get(t.id);
    const cur = deptMap.get(t.department) ?? { department: t.department, teams: 0, students: 0, present: 0 };
    cur.teams += 1;
    cur.students += tStats?.students ?? 0;
    cur.present += tStats?.present ?? 0;
    deptMap.set(t.department, cur);

    if (typeof t.semester === 'number' && t.semester > 0) {
      const yr = t.academicYear ?? semesterToAcademicYear(t.semester) ?? Math.ceil(t.semester / 2);
      const sCur = semMap.get(t.semester) ?? {
        semester: t.semester,
        academicYear: yr,
        teams: 0,
        students: 0,
        present: 0,
      };
      sCur.teams += 1;
      sCur.students += tStats?.students ?? 0;
      sCur.present += tStats?.present ?? 0;
      semMap.set(t.semester, sCur);
    }

    const sKey = (t.subjectCode || t.subject || 'GENERAL').toUpperCase();
    const subCur = subjMap.get(sKey) ?? {
      subjectCode: t.subjectCode || sKey,
      subject: t.subject || sKey,
      teams: 0,
      students: 0,
      present: 0,
    };
    subCur.teams += 1;
    subCur.students += tStats?.students ?? 0;
    subCur.present += tStats?.present ?? 0;
    subjMap.set(sKey, subCur);
  }

  const evaluatedTeamIds = new Set(
    db.evaluations
      .filter((e) => (e.status ?? 'submitted') === 'submitted' && activeTeamIds.has(e.teamId))
      .map((e) => e.teamId),
  );
  const roomStats = activeRooms.map((r) => ({
    roomNo: r.roomNo,
    assigned: roomTeamCounts.get(resolveCanonicalRoomNo(r.roomNo, activeRooms)) ?? 0,
    capacity: r.capacity,
  }));

  const totalVolunteers = (db.volunteers ?? []).length;
  const evalPayload = buildAdminEvaluationsPayload(db);
  const filteredRows = evalPayload.rows.filter((r) => activeTeamIds.has(r.teamId));
  const occupiedRoomNos = new Set(
    activeTeams
      .map((t) => resolveCanonicalRoomNo(t.roomNo, activeRooms))
      .filter(Boolean),
  );
  const occupiedCoverage = evalPayload.roomCoverage.filter((c) => occupiedRoomNos.has(c.roomNo));
  const fullyCoveredRooms = occupiedCoverage.filter((c) => c.judgesCount === 2).length;
  const partiallyCoveredRooms = occupiedCoverage.filter((c) => c.judgesCount === 1).length;
  const uncoveredRooms = occupiedCoverage.filter((c) => c.judgesCount === 0).length;
  const expectedEvaluations = filteredRows.reduce((s, r) => s + r.expectedJudges, 0);
  const submittedEvaluations = filteredRows.reduce((s, r) => s + r.completedJudges, 0);
  const fullyEvaluatedTeams = filteredRows.filter((r) => r.status === 'COMPLETED').length;
  const partiallyEvaluatedTeams = filteredRows.filter((r) => r.status === 'PARTIALLY_EVALUATED').length;
  const pendingEvaluations = Math.max(0, expectedEvaluations - submittedEvaluations);
  const evaluationCompletionPct =
    expectedEvaluations > 0
      ? Math.min(100, Math.round((submittedEvaluations / expectedEvaluations) * 100))
      : 0;

  res.json({
    config: db.config,
    filterOptions,
    stats: {
      totalTeams,
      totalStudents,
      uniqueStudents,
      multiSubjectStudents,
      presentStudents,
      absentStudents: totalStudents - presentStudents,
      totalRooms: activeRooms.length,
      assignedTeams,
      totalJudges: db.judges.length,
      activeJudges: evalPayload.summary.activeJudges,
      totalVolunteers,
      evaluatedTeams: fullyEvaluatedTeams || evaluatedTeamIds.size,
      fullyEvaluatedTeams,
      partiallyEvaluatedTeams,
      occupiedRooms: occupiedCoverage.length,
      fullyCoveredRooms,
      partiallyCoveredRooms,
      uncoveredRooms,
      expectedEvaluations,
      submittedEvaluations,
      pendingEvaluations,
      evaluationCompletionPct,
      certificatesApproved,
    },
    departments: Array.from(deptMap.values()),
    semestersBreakdown: Array.from(semMap.values()).sort((a, b) => a.semester - b.semester),
    subjectsBreakdown: Array.from(subjMap.values()).sort((a, b) => b.teams - a.teams),
    roomStats,
  });
});

// Admin Teams CRUD
router.get('/admin/teams', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const activeTeams = db.teams.filter((t) => t.isActive !== false);
  const membersByTeam = new Map<string, typeof db.members>();
  for (const m of db.members) {
    const list = membersByTeam.get(m.teamId);
    if (list) list.push(m);
    else membersByTeam.set(m.teamId, [m]);
  }
  const evalsByTeam = new Map<string, typeof db.evaluations>();
  for (const e of db.evaluations) {
    if ((e.status ?? 'submitted') !== 'submitted') continue;
    const list = evalsByTeam.get(e.teamId);
    if (list) list.push(e);
    else evalsByTeam.set(e.teamId, [e]);
  }

  const teams = activeTeams.map((t) => {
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
      leaderInvitationStatus: invStatus,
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
  academicYear: z.number().int().min(1).max(4).optional(),
  semester: z.number().int().min(1).max(10).optional(),
  section: z.string().trim().min(1).max(20),
  subject: z.string().trim().min(2).max(100),
  subjectCode: z.string().trim().min(2).max(20).optional(),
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
  try {
    const result = await runDbMutation(async (db) => {
      const targetRoomNo = resolveCanonicalRoomNo(parsed.data.roomNo, db.rooms);
      return createTeamsWithParticipants(
        db,
        [
          {
            teamName: parsed.data.teamName,
            projectTitle: parsed.data.projectTitle,
            projectDescription: parsed.data.projectDescription,
            department: parsed.data.department,
            academicYear: parsed.data.academicYear,
            semester: parsed.data.semester,
            section: parsed.data.section,
            subject: parsed.data.subject,
            subjectCode: parsed.data.subjectCode,
            className: parsed.data.className,
            roomNo: targetRoomNo,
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
    });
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

router.patch('/admin/teams/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const schema = z.object({
    teamName: z.string().trim().min(2).max(120).optional(),
    projectTitle: z.string().trim().min(2).max(200).optional(),
    projectDescription: z.string().trim().max(1200).optional(),
    department: z.string().trim().min(2).max(40).optional(),
    academicYear: z.number().int().min(1).max(4).optional(),
    semester: z.number().int().min(1).max(10).optional(),
    section: z.string().trim().min(1).max(20).optional(),
    subject: z.string().trim().min(2).max(100).optional(),
    subjectCode: z.string().trim().min(2).max(20).optional(),
    className: z.string().trim().min(2).max(60).optional(),
    roomNo: z.string().trim().max(30).optional(),
    certificateApproved: z.boolean().optional(),
    clearIncompatibleRoom: z.boolean().optional(),
    confirmEvaluationRevalidation: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid team update payload.' });
    return;
  }
  try {
    const outcome = await runDbMutation(async (db) => {
      const targetTeam = db.teams.find((t) => t.id === req.params.id);
      if (!targetTeam) {
        throw new TeamCreationError('Team not found.', 404);
      }

      const prevGroupKey = buildAcademicGroupKey(
        targetTeam.department,
        targetTeam.semester,
        targetTeam.subjectCode || targetTeam.subject,
      );

      const academicTouched =
        parsed.data.department !== undefined ||
        parsed.data.academicYear !== undefined ||
        parsed.data.semester !== undefined ||
        parsed.data.subject !== undefined ||
        parsed.data.subjectCode !== undefined;

      const nextDeptInput = parsed.data.department ?? targetTeam.department;
      const nextYearInput = parsed.data.academicYear ?? targetTeam.academicYear;
      const nextSemInput = parsed.data.semester ?? targetTeam.semester;
      const nextSubjInput = parsed.data.subject ?? targetTeam.subject;
      const nextSubjCodeInput = parsed.data.subjectCode ?? targetTeam.subjectCode;
      const nextSection = (parsed.data.section ?? targetTeam.section).trim().toUpperCase();

      let nextDepartment = targetTeam.department;
      let nextAcademicYear = targetTeam.academicYear;
      let nextSemester = targetTeam.semester;
      let nextSubjectCode = targetTeam.subjectCode;
      let nextSubject = targetTeam.subject;
      let nextOfferingId = targetTeam.academicOfferingId;
      let nextAcademicConfigRequired = targetTeam.academicConfigRequired;
      let nextClassName =
        !academicTouched && parsed.data.className !== undefined
          ? parsed.data.className.trim()
          : targetTeam.className;

      if (academicTouched) {
        const academicConfig = normalizeAcademicConfig(db.academicConfig);
        const resolved = resolveAcademicSelection(academicConfig, {
          department: nextDeptInput,
          academicYear: nextYearInput,
          semester: nextSemInput,
          subject: nextSubjInput,
          subjectCode: nextSubjCodeInput,
          requireActive: true,
        });
        if (!resolved.valid || !resolved.semester || !resolved.subjectCode || !resolved.offering) {
          throw new TeamCreationError(
            resolved.error || 'Select a valid Department, Academic Year, Semester, and Subject.',
            400,
          );
        }
        nextDepartment = resolved.departmentCode;
        nextAcademicYear = resolved.academicYear;
        nextSemester = resolved.semester;
        nextSubjectCode = resolved.subjectCode;
        nextSubject = resolved.subjectName ?? resolved.subjectCode;
        nextOfferingId = resolved.offering.id;
        nextAcademicConfigRequired = false;
        nextClassName = generateClassName(resolved.semester, resolved.departmentCode, nextSection);
      } else if (parsed.data.section !== undefined && targetTeam.semester) {
        nextClassName = generateClassName(targetTeam.semester, targetTeam.department, nextSection);
      }

      const nextGroupKey = buildAcademicGroupKey(
        nextDepartment,
        nextSemester,
        nextSubjectCode || nextSubject,
      );
      const cohortChanged = academicTouched && prevGroupKey !== nextGroupKey;

      const existingEvaluations = db.evaluations.filter((ev) => ev.teamId === targetTeam.id);
      let evaluationWarning: string | null = null;
      if (cohortChanged && existingEvaluations.length > 0) {
        if (parsed.data.confirmEvaluationRevalidation !== true) {
          throw new TeamCreationError(
            `${existingEvaluations.length} evaluation record(s) exist for ${targetTeam.teamName}. Confirm academic revalidation before changing its Department, Semester, or Subject.`,
            409,
          );
        }
        evaluationWarning = `${existingEvaluations.length} existing evaluation record(s), attendance logs, and QR passes were preserved under the updated cohort.`;
      }

      let nextRoomNo = targetTeam.roomNo;
      let clearedIncompatibleRoom: string | null = null;
      if (parsed.data.roomNo !== undefined) {
        const candidateRoomNo = resolveCanonicalRoomNo(parsed.data.roomNo, db.rooms);
        if (candidateRoomNo) {
          const room = db.rooms.find(
            (r) => r.isActive !== false && r.roomNo.trim().toUpperCase() === candidateRoomNo,
          );
          if (!room) {
            throw new TeamCreationError(`Room ${candidateRoomNo} does not exist.`, 404);
          }
          const roomTeams = db.teams.filter(
            (t) =>
              t.isActive !== false &&
              t.id !== targetTeam.id &&
              resolveCanonicalRoomNo(t.roomNo, db.rooms) === candidateRoomNo,
          );
          if (roomTeams.length >= room.capacity) {
            throw new TeamCreationError(
              `Room ${candidateRoomNo} is at full capacity (${room.capacity}).`,
              409,
            );
          }
          const otherGroups = new Set(
            roomTeams
              .map((rt) =>
                buildAcademicGroupKey(rt.department, rt.semester, rt.subjectCode || rt.subject),
              )
              .filter(Boolean),
          );
          if (nextGroupKey && otherGroups.size > 0 && !otherGroups.has(nextGroupKey)) {
            if (parsed.data.clearIncompatibleRoom) {
              clearedIncompatibleRoom = candidateRoomNo;
              nextRoomNo = '';
            } else {
              throw new TeamCreationError(
                `Room ${candidateRoomNo} hosts another academic cohort and cannot mix ${nextDepartment} Sem ${nextSemester ?? ''} ${nextSubjectCode || nextSubject}.`,
                409,
              );
            }
          } else {
            nextRoomNo = candidateRoomNo;
          }
        } else {
          nextRoomNo = '';
        }
      } else if (cohortChanged && targetTeam.roomNo) {
        const currentRoomNo = resolveCanonicalRoomNo(targetTeam.roomNo, db.rooms);
        if (currentRoomNo) {
          const roomTeams = db.teams.filter(
            (t) =>
              t.isActive !== false &&
              t.id !== targetTeam.id &&
              resolveCanonicalRoomNo(t.roomNo, db.rooms) === currentRoomNo,
          );
          const otherGroups = new Set(
            roomTeams
              .map((rt) =>
                buildAcademicGroupKey(rt.department, rt.semester, rt.subjectCode || rt.subject),
              )
              .filter(Boolean),
          );
          if (nextGroupKey && otherGroups.size > 0 && !otherGroups.has(nextGroupKey)) {
            if (parsed.data.clearIncompatibleRoom) {
              clearedIncompatibleRoom = currentRoomNo;
              nextRoomNo = '';
            } else {
              throw new TeamCreationError(
                `Current room ${currentRoomNo} hosts another cohort and is incompatible with ${nextDepartment} Sem ${nextSemester ?? ''} ${nextSubjectCode || nextSubject}. Clear or reassign the room first.`,
                409,
              );
            }
          }
        }
      }

      // All validations passed; apply updates atomically
      targetTeam.department = nextDepartment;
      targetTeam.academicYear = nextAcademicYear;
      targetTeam.semester = nextSemester;
      targetTeam.subjectCode = nextSubjectCode;
      targetTeam.subject = nextSubject;
      targetTeam.academicOfferingId = nextOfferingId;
      targetTeam.academicConfigRequired = nextAcademicConfigRequired;
      targetTeam.section = nextSection;
      targetTeam.className = nextClassName;
      targetTeam.roomNo = nextRoomNo;

      if (parsed.data.teamName !== undefined) targetTeam.teamName = parsed.data.teamName.trim();
      if (parsed.data.projectTitle !== undefined) targetTeam.projectTitle = parsed.data.projectTitle.trim();
      if (parsed.data.projectDescription !== undefined) targetTeam.projectDescription = parsed.data.projectDescription.trim();
      if (parsed.data.certificateApproved !== undefined) {
        targetTeam.certificateApproved = parsed.data.certificateApproved;
        targetTeam.certificateApprovedAt = parsed.data.certificateApproved ? new Date().toISOString() : undefined;
      }

      // Keep member metadata synced with team section/dept/subject/class while preserving attendance & QR tokens
      for (const m of db.members.filter((x) => x.teamId === targetTeam.id)) {
        m.department = targetTeam.department;
        m.academicYear = targetTeam.academicYear;
        m.semester = targetTeam.semester;
        m.section = targetTeam.section;
        m.subject = targetTeam.subject;
        m.subjectCode = targetTeam.subjectCode;
        m.className = targetTeam.className;
      }
      await saveDb();
      return {
        team: targetTeam,
        clearedIncompatibleRoom,
        evaluationWarning,
      };
    });
    res.json(outcome);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update team.' });
  }
});

router.post('/admin/teams/:id/certificate-toggle', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z.object({ approved: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid toggle payload.' });
    return;
  }
  try {
    const team = await runDbMutation(async (db) => {
      const t = db.teams.find((x) => x.id === req.params.id && x.isActive !== false);
      if (!t) {
        throw new TeamCreationError('Team not found.', 404);
      }
      t.certificateApproved = parsed.data.approved;
      t.certificateApprovedAt = parsed.data.approved ? new Date().toISOString() : undefined;
      await saveDb();
      return t;
    });
    res.json({ team });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update certificate status.' });
  }
});

router.delete('/admin/teams/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const revokeUserIds = await runDbMutation(async (db) => {
      const idx = db.teams.findIndex((t) => t.id === req.params.id);
      if (idx === -1) {
        throw new TeamCreationError('Team not found.', 404);
      }
      const team = db.teams[idx];
      const teamMembers = db.members.filter((m) => m.teamId === team.id);
      const hasAttendance = teamMembers.some((m) => m.present);
      const hasEvaluations = db.evaluations.some((e) => e.teamId === team.id);
      if (hasAttendance || hasEvaluations || team.certificateApproved) {
        throw new TeamCreationError(
          'Cannot delete team with recorded attendance, submitted evaluations, or released certificates.',
          409,
        );
      }
      const toRevoke: string[] = [];
      for (const m of teamMembers) {
        if (m.isLeader) {
          invalidatePendingChallengesFor(db, m.email, 'student', team.id);
          const u =
            (m.userId ? db.users.find((x) => x.id === m.userId) : undefined) ??
            db.users.find((x) => !x.isDemo && x.email.toLowerCase() === m.email.toLowerCase());
          if (u) {
            const leadsOther = db.members.some(
              (other) => other.teamId !== team.id && other.isLeader && (other.userId === u.id || other.email.toLowerCase() === u.email.toLowerCase()),
            );
            if (!leadsOther) {
              revokeUserRoleAuthorization(db, u.id, 'student');
              toRevoke.push(u.id);
            }
          }
        }
      }
      db.teams.splice(idx, 1);
      db.members = db.members.filter((m) => m.teamId !== team.id);
      await saveDb();
      return toRevoke;
    });
    for (const uid of revokeUserIds) {
      await revokeUserRoleSessions(uid, 'student');
    }
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not delete team.' });
  }
});

router.post('/admin/teams/:id/members', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      studentCode: z.string().trim().min(2).max(40),
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(160),
      phone: z.string().trim().max(40).optional().default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid SRN, full name, and email address.' });
    return;
  }
  try {
    const member = await runDbMutation((db) =>
      addTeamMemberAtomic(db, req.params.id, parsed.data),
    );
    res.status(201).json({ member });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not add team participant.' });
  }
});

router.patch('/admin/teams/:id/members/:memberId', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      studentCode: z.string().trim().min(2).max(40).optional(),
      fullName: z.string().trim().min(2).max(120).optional(),
      email: z.string().trim().email().max(160).optional(),
      phone: z.string().trim().max(40).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid participant details.' });
    return;
  }
  try {
    const out = await runDbMutation((db) =>
      updateTeamMemberAtomic(db, req.params.id, req.params.memberId, parsed.data),
    );
    if (out.previousLeaderUserId) {
      await revokeUserRoleSessions(out.previousLeaderUserId, 'student');
    }
    res.json({ member: out.member });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update participant.' });
  }
});

router.delete('/admin/teams/:id/members/:memberId', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    await runDbMutation((db) =>
      removeTeamMemberAtomic(db, req.params.id, req.params.memberId),
    );
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not remove participant.' });
  }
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
    optionalValues: z.record(z.string(), z.string().max(1200)).optional(),
    formulaColumns: z.array(z.string()).optional().default([]),
  });
  const parsed = z
    .object({ rows: z.array(rowSchema).min(1).max(MAX_IMPORT_ROWS) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid standardized Excel import payload.' });
    return;
  }

  const normalizedRawRows: RawSheetImportRow[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<TeamImportHeader, string>,
    optionalValues: r.optionalValues as RawSheetImportRow['optionalValues'],
    formulaColumns: r.formulaColumns.filter((c): c is TeamImportHeader =>
      (TEAM_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));

  try {
    const result = await runDbMutation(async (db) => {
      const academicConfig = normalizeAcademicConfig(db.academicConfig);
      const teamById = new Map(db.teams.map((t) => [t.id, t]));
      const existingParticipations = new Set<string>();
      const existingEmailToSrn = new Map<string, string>();
      const existingSrnToEmail = new Map<string, string>();

      for (const m of db.members) {
        const pt = teamById.get(m.teamId);
        if (pt && pt.isActive === false) continue;
        const emailKey = normalizeEmail(m.email);
        const srnKey = normalizeSrn(m.studentCode);
        const dept = (pt?.department ?? m.department).trim().toUpperCase();
        const sem = pt?.semester ?? m.semester ?? 0;
        const subj = (pt?.subjectCode || m.subjectCode || pt?.subject || m.subject || '').trim().toUpperCase();
        const groupKey = buildAcademicGroupKey(dept, sem, subj) || `${dept}::${sem}::${subj}`;
        existingParticipations.add(`email:${emailKey}::${groupKey}`);
        existingParticipations.add(`srn:${srnKey}::${groupKey}`);
        if (emailKey && srnKey) {
          if (!existingEmailToSrn.has(emailKey)) existingEmailToSrn.set(emailKey, srnKey);
          if (!existingSrnToEmail.has(srnKey)) existingSrnToEmail.set(srnKey, emailKey);
        }
      }

      const activeRooms = db.rooms.filter((r) => r.isActive !== false);
      const existingRooms = new Map<
        string,
        { roomNo: string; capacity: number; occupied: number; academicGroupKey?: string | null; groupLabel?: string }
      >();
      for (const r of activeRooms) {
        const rNo = r.roomNo.trim().toUpperCase();
        const roomTeams = db.teams.filter(
          (t) => t.isActive !== false && resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === rNo,
        );
        const groupKeys = new Set(
          roomTeams
            .map((rt) =>
              buildAcademicGroupKey(rt.department, rt.semester, rt.subjectCode || rt.subject),
            )
            .filter(Boolean),
        );
        existingRooms.set(rNo, {
          roomNo: rNo,
          capacity: r.capacity,
          occupied: roomTeams.length,
          academicGroupKey:
            groupKeys.size === 1 ? Array.from(groupKeys)[0] : groupKeys.size > 1 ? '__MIXED__' : null,
          groupLabel:
            groupKeys.size === 1 ? Array.from(groupKeys)[0].replace(/::/g, ' Sem ') : groupKeys.size > 1 ? 'Mixed Cohort' : 'Empty',
        });
      }

      const analysis = groupAndValidateRawRows(normalizedRawRows, {
        existingTeamIds: new Set(
          db.teams
            .flatMap((t) => [t.teamCode, t.externalTeamId].filter(Boolean) as string[])
            .map((s) => s.toUpperCase()),
        ),
        existingEmails: new Set(db.members.map((m) => normalizeEmail(m.email))),
        existingSrns: new Set(db.members.map((m) => normalizeSrn(m.studentCode))),
        existingParticipations,
        existingEmailToSrn,
        existingSrnToEmail,
        academicConfig,
        existingRooms,
      });

      if (analysis.issues.length > 0 || analysis.validTeamsCount !== analysis.teams.length) {
        return { validationIssues: analysis.issues };
      }

      const committed = await createTeamsWithParticipants(
        db,
        importedTeamsToDrafts(analysis.teams),
        resolveAppOrigin(req),
      );
      return { committed };
    });

    if ('validationIssues' in result && result.validationIssues) {
      res.status(422).json({
        error: `Import validation failed with ${result.validationIssues.length} issue(s). Resolve spreadsheet errors before importing.`,
        issues: result.validationIssues,
      });
      return;
    }

    res.status(201).json({
      importedTeams: result.committed.importedTeams,
      importedStudents: result.committed.importedStudents,
      invitations: result.committed.invitations,
      teams: result.committed.teams,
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
  try {
    const out = await runDbMutation(async (db) => {
      const team = db.teams.find((t) => t.id === req.params.id);
      const prevLeader = team
        ? db.members.find((m) => m.teamId === team.id && m.isLeader)
        : undefined;
      const prevUserId = prevLeader?.userId;
      const replaced = await replaceTeamLeader(
        db,
        req.params.id,
        parsed.data.memberId,
        resolveAppOrigin(req),
      );
      const shouldRevokePrev =
        Boolean(prevUserId) && !db.members.some((m) => m.isLeader && m.userId === prevUserId);
      return { replaced, revokeUserId: shouldRevokePrev ? prevUserId : undefined };
    });
    if (out.revokeUserId) {
      await revokeUserRoleSessions(out.revokeUserId, 'student');
    }
    res.json(out.replaced);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update designated team leader.' });
  }
});

router.post('/admin/teams/:id/leader-access', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify enabled boolean.' });
    return;
  }
  try {
    const out = await runDbMutation(async (db) => {
      const status = await setTeamLeaderPortalAccess(db, req.params.id, parsed.data.enabled);
      let revokeUserId: string | undefined;
      if (!parsed.data.enabled) {
        const team = db.teams.find((t) => t.id === req.params.id);
        const leader = team
          ? db.members.find((m) => m.teamId === team.id && m.isLeader)
          : undefined;
        const leaderUser = leader
          ? db.users.find(
              (u) =>
                u.id === leader.userId || u.email.toLowerCase() === leader.email.toLowerCase(),
            )
          : undefined;
        revokeUserId = leaderUser?.id;
      }
      return { status, revokeUserId };
    });
    if (out.revokeUserId) {
      await revokeUserRoleSessions(out.revokeUserId, 'student');
    }
    res.json(out.status);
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
  res.json(buildAdminRoomsPayload(db));
});

router.post('/admin/rooms', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      roomNo: z.string().trim().min(1).max(24),
      building: z.string().trim().min(1).max(80),
      floor: z.string().trim().min(1).max(40),
      capacity: z.number().int().min(1).max(60),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room details. Capacity must be a whole number (1–60).' });
    return;
  }
  const db = getDb();
  try {
    const [room] = await createRoomsAtomic(db, [parsed.data]);
    res.status(201).json({ room });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not register room.' });
  }
});

router.post('/admin/rooms/bulk-import', requireAuth, requireRole('admin'), async (req, res) => {
  const rowSchema = z.object({
    rowNumber: z.number().int().min(2).max(MAX_IMPORT_ROWS + 5),
    values: z.object({
      'Room Number': z.string().max(60),
      Building: z.string().max(120),
      Floor: z.string().max(80),
      'Team Capacity': z.string().max(30),
    }),
    formulaColumns: z.array(z.string()).optional().default([]),
  });
  const parsed = z
    .object({ rows: z.array(rowSchema).min(1).max(MAX_IMPORT_ROWS) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid standardized Room Excel import payload.' });
    return;
  }

  const rawRows: RawGenericSheetRow<RoomImportHeader>[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<RoomImportHeader, string>,
    formulaColumns: r.formulaColumns.filter((c): c is RoomImportHeader =>
      (ROOM_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));

  try {
    const result = await runDbMutation(async (db) => {
      const analysis = validateRoomRows(rawRows, {
        existingRoomNumbers: new Set(db.rooms.map((r) => normalizeRoomNumber(r.roomNo))),
      });

      if (analysis.issues.length > 0 || analysis.validCount !== analysis.totalRows) {
        return { validationIssues: analysis.issues };
      }

      const rooms = await createRoomsAtomic(db, importedRoomsToDrafts(analysis.rooms));
      return { rooms };
    });

    if ('validationIssues' in result && result.validationIssues) {
      res.status(422).json({
        error: `Import validation failed with ${result.validationIssues.length} issue(s). Resolve spreadsheet errors before importing.`,
        issues: result.validationIssues,
      });
      return;
    }

    res.status(201).json({
      importedRooms: result.rooms.length,
      rooms: result.rooms,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to commit imported rooms.' });
  }
});

router.patch('/admin/rooms/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      roomNo: z.string().trim().min(1).max(24).optional(),
      building: z.string().trim().min(1).max(80).optional(),
      floor: z.string().trim().min(1).max(40).optional(),
      capacity: z.number().int().min(1).max(60).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room update payload.' });
    return;
  }
  const db = getDb();
  try {
    const room = await updateRoomAtomic(db, req.params.id, parsed.data);
    res.json({ room });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update room.' });
  }
});

router.delete('/admin/rooms/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const db = getDb();
  try {
    await deleteRoomAtomic(db, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not delete room.' });
  }
});

router.post('/admin/rooms/assign', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      teamId: z.string().min(1),
      roomNo: z.string().max(30),
      allowOverride: z.boolean().optional().default(false),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room assignment.' });
    return;
  }
  try {
    await runDbMutation(async (db) => {
      const team = db.teams.find((t) => t.id === parsed.data.teamId && t.isActive !== false);
      if (!team) {
        throw new TeamCreationError('Team not found.', 404);
      }
      const activeRooms = db.rooms.filter((r) => r.isActive !== false);
      const trimmedRoom = parsed.data.roomNo.trim();
      const targetNo = trimmedRoom ? resolveCanonicalRoomNo(trimmedRoom, activeRooms) : '';
      if (targetNo) {
        const room = activeRooms.find((r) => r.roomNo.toUpperCase() === targetNo.toUpperCase());
        if (!room) {
          throw new TeamCreationError('Target room not found.', 404);
        }
        const roomTeams = db.teams.filter(
          (t) =>
            t.isActive !== false &&
            t.id !== team.id &&
            resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === targetNo.toUpperCase(),
        );
        if (roomTeams.length >= room.capacity) {
          throw new TeamCreationError(
            `Room ${room.roomNo} is at full capacity (${room.capacity}).`,
            400,
          );
        }
        if (!parsed.data.allowOverride && roomTeams.length > 0) {
          const teamCohort = resolveTeamCohort(team, db);
          const roomGroups = new Set(
            roomTeams
              .map((rt) => resolveTeamCohort(rt, db))
              .filter((c) => c.valid)
              .map((c) => c.groupKey),
          );
          if (teamCohort.valid && roomGroups.size > 0 && !roomGroups.has(teamCohort.groupKey)) {
            const firstGroup = Array.from(roomGroups)[0].replace(/::/g, ' Sem ');
            throw new TeamCreationError(
              `Room ${room.roomNo} already hosts ${firstGroup} teams. Select a compatible or empty room to prevent subject/semester mixing.`,
              409,
            );
          }
        }
        team.roomNo = room.roomNo;
      } else {
        team.roomNo = '';
      }
      await saveDb();
    });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update room assignment.' });
  }
});

router.post('/admin/rooms/auto-allocate/preview', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({ mode: z.enum(['department_wise']).optional().default('department_wise') })
    .safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Only department-wise auto-allocation is supported.' });
    return;
  }
  const db = getDb();
  if (db.rooms.filter((r) => r.isActive !== false).length === 0) {
    res.status(400).json({ error: 'Add at least one room first.' });
    return;
  }
  res.json(planAutoAllocation(db));
});

router.post('/admin/rooms/auto-allocate', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      mode: z.enum(['department_wise']).optional().default('department_wise'),
      previewFingerprint: z.string().trim().max(64).optional(),
    })
    .safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Only department-wise auto-allocation is supported.' });
    return;
  }
  const db = getDb();
  try {
    const out = await commitAutoAllocation(db, parsed.data.previewFingerprint);
    res.json(out);
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Auto-allocation failed.' });
  }
});

function enrichAdminJudge(
  db: ReturnType<typeof getDb>,
  j: ReturnType<typeof getDb>['judges'][number],
) {
  const activeTeams = db.teams.filter((t) => t.isActive !== false);
  const activeTeamIds = new Set(activeTeams.map((t) => t.id));
  const evals = db.evaluations.filter(
    (e) => e.judgeId === j.id && activeTeamIds.has(e.teamId) && (e.status ?? 'submitted') === 'submitted',
  );
  const draftCount = db.evaluations.filter(
    (e) => e.judgeId === j.id && activeTeamIds.has(e.teamId) && e.status === 'draft',
  ).length;
  const accountStatus = computeRoleAccountStatus(db, 'judge', j.email, j.isActive === false);
  const assignedRooms = normalizeAssignedRooms(j.assignedRooms ?? [], db.rooms);
  const roomSet = new Set(assignedRooms.map((r) => r.toUpperCase()));
  const teamIdSet = new Set(j.assignedTeamIds ?? []);
  const assignedTeamCount = activeTeams.filter(
    (t) =>
      teamIdSet.has(t.id) ||
      (t.roomNo && roomSet.has(resolveCanonicalRoomNo(t.roomNo, db.rooms).toUpperCase())),
  ).length;
  return {
    ...j,
    assignedRooms,
    isActive: j.isActive !== false,
    designation: j.designation ?? '',
    phone: j.phone ?? '',
    department: j.department ?? '',
    expertise: j.expertise ?? j.specialization,
    accountStatus,
    evalCount: evals.length,
    draftCount,
    assignedTeamCount,
  };
}

// Admin Judges, Criteria, Evaluations & Volunteers
router.get('/admin/judges', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const judges = db.judges.map((j) => enrichAdminJudge(db, j));
  res.json({
    judges,
    criteria: [...db.criteria].sort((a, b) => a.sortOrder - b.sortOrder),
    evaluationConfig: db.meta?.evaluationConfig,
  });
});

router.post('/admin/judges', requireAuth, requireRole('admin'), async (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().max(40).optional().default(''),
    designation: z.string().trim().max(120).optional().default(''),
    organization: z.string().trim().min(2).max(120),
    department: z.string().trim().max(80).optional().default(''),
    expertise: z.string().trim().max(120).optional(),
    specialization: z.string().trim().max(120).optional(),
    subjectExpertise: z.array(z.string().trim().min(1).max(20)).optional(),
    eligibleSemesters: z.array(z.number().int().min(1).max(10)).optional(),
    assignedRooms: z.array(z.string()).default([]),
    assignedTeamIds: z.array(z.string()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid judge details.' });
    return;
  }
  try {
    const out = await runDbMutation(async (db) => {
      const [judge] = await createJudgesAtomic(db, [
        {
          fullName: parsed.data.fullName,
          email: parsed.data.email,
          phone: parsed.data.phone,
          designation: parsed.data.designation,
          organization: parsed.data.organization,
          department: parsed.data.department,
          expertise: parsed.data.expertise || parsed.data.specialization || 'Project Evaluation',
          subjectExpertise: parsed.data.subjectExpertise,
          eligibleSemesters: parsed.data.eligibleSemesters,
          assignedRooms: parsed.data.assignedRooms,
          assignedTeamIds: parsed.data.assignedTeamIds,
        },
      ]);
      return enrichAdminJudge(db, judge);
    });
    res.status(201).json({ judge: out });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not register judge.' });
  }
});

router.patch('/admin/judges/:id', requireAuth, requireRole('admin'), async (req, res) => {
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
      subjectExpertise: z.array(z.string().trim().min(1).max(20)).optional(),
      eligibleSemesters: z.array(z.number().int().min(1).max(10)).optional(),
      assignedRooms: z.array(z.string()).optional(),
      assignedTeamIds: z.array(z.string()).optional(),
      enforceTwoJudgeLimit: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid judge update.' });
    return;
  }
  try {
    const out = await runDbMutation(async (db) => {
      const judge = db.judges.find((j) => j.id === req.params.id);
      if (!judge) {
        throw new TeamCreationError('Judge not found.', 404);
      }
      let revokeUserId: string | undefined;
      if (parsed.data.email !== undefined) {
        const cleanEmail = normalizeEmail(parsed.data.email);
        if (db.judges.some((j) => j.id !== judge.id && normalizeEmail(j.email) === cleanEmail)) {
          throw new TeamCreationError(`Another judge already uses email "${cleanEmail}".`, 409);
        }
        if (db.users.some((u) => !u.isDemo && u.email.toLowerCase() === cleanEmail && u.role === 'admin')) {
          throw new TeamCreationError(`Email "${cleanEmail}" belongs to an administrator account.`, 409);
        }
        if (cleanEmail !== judge.email.toLowerCase()) {
          if (judge.userId) {
            revokeUserId = judge.userId;
            revokeUserRoleAuthorization(db, judge.userId, 'judge');
            judge.userId = undefined;
          }
          invalidatePendingChallengesFor(db, judge.email, 'judge');
          const matchedUser = db.users.find(
            (u) => !u.isDemo && u.email.toLowerCase() === cleanEmail && userHasRole(u, 'judge'),
          );
          if (matchedUser) judge.userId = matchedUser.id;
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
      if (parsed.data.subjectExpertise !== undefined) {
        judge.subjectExpertise = Array.from(
          new Set(parsed.data.subjectExpertise.map((s) => s.trim().toUpperCase()).filter(Boolean)),
        );
      }
      if (parsed.data.eligibleSemesters !== undefined) {
        judge.eligibleSemesters = Array.from(
          new Set(parsed.data.eligibleSemesters.map((n) => Math.trunc(n))),
        ).sort((a, b) => a - b);
      }
      if (parsed.data.assignedRooms) {
        const nextRooms = normalizeAssignedRooms(parsed.data.assignedRooms, db.rooms);
        if (parsed.data.enforceTwoJudgeLimit && judge.isActive !== false) {
          const prevSet = new Set(normalizeAssignedRooms(judge.assignedRooms ?? [], db.rooms));
          for (const addedRoom of nextRooms) {
            if (prevSet.has(addedRoom)) continue;
            const otherActiveCount = db.judges.filter(
              (other) =>
                other.id !== judge.id &&
                other.isActive !== false &&
                normalizeAssignedRooms(other.assignedRooms ?? [], db.rooms).includes(addedRoom),
            ).length;
            if (otherActiveCount >= 2) {
              throw new TeamCreationError(
                `Room ${addedRoom} already has two active judges assigned. Maximum 2 active judges per room.`,
                409,
              );
            }
          }
        }
        judge.assignedRooms = nextRooms;
      }
      if (parsed.data.assignedTeamIds) {
        judge.assignedTeamIds = parsed.data.assignedTeamIds;
      }
      judge.updatedAt = new Date().toISOString();
      await saveDb();
      return { judge: enrichAdminJudge(db, judge), revokeUserId };
    });
    if (out.revokeUserId) {
      await revokeUserRoleSessions(out.revokeUserId, 'judge');
    }
    res.json({ judge: out.judge });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update judge.' });
  }
});

const judgeAutoAssignSchema = z.object({
  allowCrossDepartment: z.boolean().optional().default(false),
  overrides: z
    .array(
      z.object({
        roomNo: z.string().trim().min(1).max(30),
        judgeIds: z.array(z.string().trim().min(1)).max(2),
      }),
    )
    .optional(),
});

router.post(
  '/admin/judges/auto-assign/preview',
  requireAuth,
  requireRole('admin'),
  (req, res) => {
    const parsed = judgeAutoAssignSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid auto-assign preview request payload.' });
      return;
    }
    const db = getDb();
    try {
      const preview = planJudgeAutoAllocation(db, parsed.data);
      res.json(preview);
    } catch (err) {
      if (err instanceof TeamCreationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Could not generate judge auto-assignment preview.' });
    }
  },
);

router.post(
  '/admin/judges/auto-assign/commit',
  requireAuth,
  requireRole('admin'),
  async (req, res) => {
    const parsed = judgeAutoAssignSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid judge assignment confirmation payload.' });
      return;
    }
    const db = getDb();
    try {
      const result = await commitJudgeAutoAllocation(db, parsed.data);
      res.json(result);
    } catch (err) {
      if (err instanceof TeamCreationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Could not commit automatic judge assignments.' });
    }
  },
);

router.post('/admin/judges/:id/access', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify enabled boolean.' });
    return;
  }
  try {
    const out = await runDbMutation(async (db) => {
      const judge = await setJudgeAccess(db, req.params.id, parsed.data.enabled);
      let revokeUserId: string | undefined;
      if (!parsed.data.enabled) {
        const judgeUser = db.users.find(
          (u) => u.id === judge.userId || u.email.toLowerCase() === judge.email.toLowerCase(),
        );
        revokeUserId = judgeUser?.id;
      }
      return {
        judge,
        accountStatus: computeRoleAccountStatus(db, 'judge', judge.email, judge.isActive === false),
        revokeUserId,
      };
    });
    if (out.revokeUserId) {
      await revokeUserRoleSessions(out.revokeUserId, 'judge');
    }
    res.json({
      judge: out.judge,
      accountStatus: out.accountStatus,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update judge access.' });
  }
});

router.post('/admin/judges/bulk-import', requireAuth, requireRole('admin'), async (req, res) => {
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
  const rawRows: RawGenericSheetRow<JudgeImportHeader>[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<JudgeImportHeader, string>,
    formulaColumns: r.formulaColumns.filter((c): c is JudgeImportHeader =>
      (JUDGE_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));
  try {
    const result = await runDbMutation(async (db) => {
      const analysis = validateJudgeRows(rawRows, {
        existingEmails: new Set(db.judges.map((j) => normalizeEmail(j.email))),
      });
      if (analysis.issues.length > 0 || analysis.validCount !== analysis.totalRows) {
        return { validationIssues: analysis.issues };
      }
      const judges = await createJudgesAtomic(db, importedJudgesToDrafts(analysis.judges));
      return { judges: judges.map((j) => enrichAdminJudge(db, j)) };
    });
    if ('validationIssues' in result && result.validationIssues) {
      res.status(422).json({
        error: `Import validation failed with ${result.validationIssues.length} issue(s). Resolve spreadsheet errors before importing.`,
        issues: result.validationIssues,
      });
      return;
    }
    res.status(201).json({
      importedJudges: result.judges.length,
      judges: result.judges,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to commit imported judges.' });
  }
});

router.delete('/admin/judges/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const revokeUserId = await runDbMutation(async (db) => {
      const idx = db.judges.findIndex((j) => j.id === req.params.id);
      if (idx === -1) {
        throw new TeamCreationError('Judge not found.', 404);
      }
      const judge = db.judges[idx];
      if (db.evaluations.some((e) => e.judgeId === judge.id)) {
        throw new TeamCreationError(
          'Cannot delete a judge who has submitted project evaluations. Disable judge access instead.',
          409,
        );
      }
      invalidatePendingChallengesFor(db, judge.email, 'judge');
      const judgeUser =
        (judge.userId ? db.users.find((u) => u.id === judge.userId) : undefined) ??
        db.users.find((u) => !u.isDemo && u.email.toLowerCase() === judge.email.toLowerCase());
      if (judgeUser) {
        revokeUserRoleAuthorization(db, judgeUser.id, 'judge');
      }
      db.judges.splice(idx, 1);
      await saveDb();
      return judgeUser?.id;
    });
    if (revokeUserId) {
      await revokeUserRoleSessions(revokeUserId, 'judge');
    }
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not remove judge.' });
  }
});

router.get('/admin/evaluations', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  res.json(buildAdminEvaluationsPayload(db));
});

router.post(
  '/admin/evaluations/:id/reopen',
  requireAuth,
  requireRole('admin'),
  async (req: AuthedRequest, res) => {
    const parsed = z
      .object({
        reason: z.string().trim().min(3, 'Enter a reason for reopening (at least 3 characters).').max(600),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reopen reason.' });
      return;
    }
    const db = getDb();
    try {
      const result = await reopenEvaluation(db, {
        evaluationId: req.params.id,
        adminEmail: req.auth!.email,
        reason: parsed.data.reason,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Could not reopen evaluation.' });
    }
  },
);

router.post('/admin/criteria', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(400).optional().default(''),
      maxMarks: z.number().finite().min(1).max(500),
      weightage: z.number().finite().gt(0).max(100).optional(),
      subjectCode: z.string().trim().max(24).optional(),
      sortOrder: z.number().int().min(1).max(100).optional(),
      isActive: z.boolean().optional().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide criterion name and valid maximum marks (1–500).' });
    return;
  }
  const db = getDb();
  try {
    const result = await upsertCriterion(db, parsed.data);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not add criterion.' });
  }
});

router.patch('/admin/criteria/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(400).optional().default(''),
      maxMarks: z.number().finite().min(1).max(500),
      weightage: z.number().finite().gt(0).max(100).optional(),
      subjectCode: z.string().trim().max(24).optional(),
      sortOrder: z.number().int().min(1).max(100).optional(),
      isActive: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid criterion details.' });
    return;
  }
  const db = getDb();
  try {
    const result = await upsertCriterion(db, { id: req.params.id, ...parsed.data });
    res.json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update criterion.' });
  }
});

router.delete('/admin/criteria/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const db = getDb();
  try {
    const result = await removeCriterion(db, req.params.id);
    res.json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not delete criterion.' });
  }
});

router.post('/admin/criteria/reorder', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      orderedIds: z.array(z.string().min(1)).min(1),
      subjectCode: z.string().trim().max(24).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid criterion order payload.' });
    return;
  }
  const db = getDb();
  try {
    const result = await reorderCriteria(db, parsed.data.orderedIds, parsed.data.subjectCode);
    res.json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not reorder criteria.' });
  }
});

router.patch('/admin/evaluation-config', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z
    .object({
      roundName: z.string().trim().min(2).max(120).optional(),
      allowDecimalScores: z.boolean().optional(),
      isPublished: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid evaluation configuration.' });
    return;
  }
  const db = getDb();
  try {
    const result = await updateEvaluationConfig(db, parsed.data);
    res.json(result);
  } catch (err) {
    if (err instanceof TeamCreationError || err instanceof AuthWorkflowError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update evaluation settings.' });
  }
});

router.get('/admin/volunteers', requireAuth, requireRole('admin'), (_req, res) => {
  const db = ensureDatabaseShape(getDb());
  const actorCounts = new Map<string, number>();
  let totalCheckIns = 0;
  for (const m of db.members ?? []) {
    if (!m.present) continue;
    totalCheckIns += 1;
    const actor = (m.markedBy ?? '').trim().toLowerCase();
    if (!actor) continue;
    actorCounts.set(actor, (actorCounts.get(actor) ?? 0) + 1);
  }
  const volunteers = (db.volunteers ?? []).map((v) => {
    const nameKey = v.fullName.trim().toLowerCase();
    const emailKey = v.email.trim().toLowerCase();
    const checkInCount =
      (actorCounts.get(nameKey) ?? 0) +
      (nameKey !== emailKey ? (actorCounts.get(emailKey) ?? 0) : 0);
    return {
      ...v,
      checkInCount,
      accountStatus: computeRoleAccountStatus(db, 'volunteer', v.email, !v.isActive),
    };
  });
  res.json({ volunteers, totalCheckIns });
});

router.post('/admin/volunteers', requireAuth, requireRole('admin'), async (req, res) => {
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
  try {
    const out = await runDbMutation(async (db) => {
      const [volunteer] = await createVolunteersAtomic(db, [parsed.data]);
      return {
        ...volunteer,
        accountStatus: computeRoleAccountStatus(db, 'volunteer', volunteer.email, !volunteer.isActive),
      };
    });
    res.status(201).json({ volunteer: out });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not register volunteer.' });
  }
});

router.patch('/admin/volunteers/:id', requireAuth, requireRole('admin'), async (req, res) => {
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
  try {
    const out = await runDbMutation(async (db) => {
      ensureDatabaseShape(db);
      const vol = db.volunteers!.find((v) => v.id === req.params.id);
      if (!vol) {
        throw new TeamCreationError('Volunteer not found.', 404);
      }
      let revokeUserId: string | undefined;
      if (parsed.data.email !== undefined) {
        const cleanEmail = normalizeEmail(parsed.data.email);
        if (db.volunteers!.some((v) => v.id !== vol.id && normalizeEmail(v.email) === cleanEmail)) {
          throw new TeamCreationError(`Email "${cleanEmail}" is already registered.`, 409);
        }
        if (db.users.some((u) => !u.isDemo && u.email.toLowerCase() === cleanEmail && u.role === 'admin')) {
          throw new TeamCreationError(`Email "${cleanEmail}" belongs to an administrator account.`, 409);
        }
        if (cleanEmail !== vol.email.toLowerCase()) {
          if (vol.userId) {
            revokeUserId = vol.userId;
            revokeUserRoleAuthorization(db, vol.userId, 'volunteer');
            vol.userId = undefined;
          }
          invalidatePendingChallengesFor(db, vol.email, 'volunteer');
          const matchedUser = db.users.find(
            (u) => !u.isDemo && u.email.toLowerCase() === cleanEmail && userHasRole(u, 'volunteer'),
          );
          if (matchedUser) vol.userId = matchedUser.id;
        }
        vol.email = cleanEmail;
      }
      if (parsed.data.srn !== undefined) {
        const cleanSrn = normalizeSrn(parsed.data.srn);
        if (db.volunteers!.some((v) => v.id !== vol.id && normalizeSrn(v.studentCode) === cleanSrn)) {
          throw new TeamCreationError(`SRN "${cleanSrn}" is already registered.`, 409);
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
      await saveDb();
      return { volunteer: vol, revokeUserId };
    });
    if (out.revokeUserId) {
      await revokeUserRoleSessions(out.revokeUserId, 'volunteer');
    }
    res.json({ volunteer: out.volunteer });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update volunteer.' });
  }
});

router.post('/admin/volunteers/:id/access', requireAuth, requireRole('admin'), async (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Specify enabled boolean.' });
    return;
  }
  try {
    const out = await runDbMutation(async (db) => {
      const volunteer = await setVolunteerAccess(db, req.params.id, parsed.data.enabled);
      let revokeUserId: string | undefined;
      if (!parsed.data.enabled) {
        const volUser = db.users.find(
          (u) =>
            u.id === volunteer.userId || u.email.toLowerCase() === volunteer.email.toLowerCase(),
        );
        revokeUserId = volUser?.id;
      }
      return {
        volunteer,
        accountStatus: computeRoleAccountStatus(db, 'volunteer', volunteer.email, !volunteer.isActive),
        revokeUserId,
      };
    });
    if (out.revokeUserId) {
      await revokeUserRoleSessions(out.revokeUserId, 'volunteer');
    }
    res.json({
      volunteer: out.volunteer,
      accountStatus: out.accountStatus,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not update volunteer access.' });
  }
});

router.post('/admin/volunteers/bulk-import', requireAuth, requireRole('admin'), async (req, res) => {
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
  const rawRows: RawGenericSheetRow<VolunteerImportHeader>[] = parsed.data.rows.map((r) => ({
    rowNumber: r.rowNumber,
    values: r.values as Record<VolunteerImportHeader, string>,
    formulaColumns: r.formulaColumns.filter((c): c is VolunteerImportHeader =>
      (VOLUNTEER_IMPORT_HEADERS as readonly string[]).includes(c),
    ),
  }));
  try {
    const result = await runDbMutation(async (db) => {
      ensureDatabaseShape(db);
      const analysis = validateVolunteerRows(rawRows, {
        existingEmails: new Set(db.volunteers!.map((v) => normalizeEmail(v.email))),
        existingSrns: new Set(db.volunteers!.map((v) => normalizeSrn(v.studentCode))),
      });
      if (analysis.issues.length > 0 || analysis.validCount !== analysis.totalRows) {
        return { validationIssues: analysis.issues };
      }
      const volunteers = await createVolunteersAtomic(db, importedVolunteersToDrafts(analysis.volunteers));
      return {
        volunteers: volunteers.map((v) => ({
          ...v,
          accountStatus: computeRoleAccountStatus(db, 'volunteer', v.email, !v.isActive),
        })),
      };
    });
    if ('validationIssues' in result && result.validationIssues) {
      res.status(422).json({
        error: `Import validation failed with ${result.validationIssues.length} issue(s). Resolve spreadsheet errors before importing.`,
        issues: result.validationIssues,
      });
      return;
    }
    res.status(201).json({
      importedVolunteers: result.volunteers.length,
      volunteers: result.volunteers,
    });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Failed to commit imported volunteers.' });
  }
});

router.delete('/admin/volunteers/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const revokeUserId = await runDbMutation(async (db) => {
      ensureDatabaseShape(db);
      const idx = db.volunteers!.findIndex((v) => v.id === req.params.id);
      if (idx === -1) {
        throw new TeamCreationError('Volunteer not found.', 404);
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
        throw new TeamCreationError(
          'Cannot remove a volunteer with recorded attendance check-ins. Disable volunteer access instead.',
          409,
        );
      }
      invalidatePendingChallengesFor(db, vol.email, 'volunteer');
      const volUser =
        (vol.userId ? db.users.find((u) => u.id === vol.userId) : undefined) ??
        db.users.find((u) => !u.isDemo && u.email.toLowerCase() === vol.email.toLowerCase());
      if (volUser) {
        revokeUserRoleAuthorization(db, volUser.id, 'volunteer');
      }
      db.volunteers!.splice(idx, 1);
      await saveDb();
      return volUser?.id;
    });
    if (revokeUserId) {
      await revokeUserRoleSessions(revokeUserId, 'volunteer');
    }
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof TeamCreationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Could not remove volunteer.' });
  }
});

// Admin Certificate Access Toggle (controls global student PDF/ZIP download availability)
router.get('/admin/certificate-access', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ certificateAccess: getCertificateAccessPayload(getDb()) });
});

const handleUpdateCertificateAccess = async (req: AuthedRequest, res: Response) => {
  const schema = z.object({
    enabled: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid boolean certificate access state.' });
    return;
  }
  try {
    const certificateAccess = await runDbMutation(async (db) => {
      db.meta.certificateAccessEnabled = parsed.data.enabled;
      db.meta.certificateAccessUpdatedAt = new Date().toISOString();
      db.meta.certificateAccessUpdatedBy = req.auth!.email;
      await saveDb();
      return getCertificateAccessPayload(db);
    });
    res.json({ certificateAccess });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not update certificate access setting.';
    res.status(500).json({ error: msg });
  }
};

router.post('/admin/certificate-access', requireAuth, requireRole('admin'), handleUpdateCertificateAccess);
router.put('/admin/certificate-access', requireAuth, requireRole('admin'), handleUpdateCertificateAccess);
router.patch('/admin/certificate-access', requireAuth, requireRole('admin'), handleUpdateCertificateAccess);

// Admin Certificate Settings
router.get('/admin/certificate-settings', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  res.json({
    settings: db.certificateSettings,
    certificateAccess: getCertificateAccessPayload(db),
  });
});

router.post('/admin/certificate-settings', requireAuth, requireRole('admin'), async (req, res) => {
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
  const settings = await runDbMutation(async (db) => {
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
    await saveDb();
    return db.certificateSettings;
  });
  res.json({ settings });
});

export default router;
