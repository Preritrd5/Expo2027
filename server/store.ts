import { AsyncLocalStorage } from 'node:async_hooks';
import { getPool } from './db.ts';
import {
  normalizeAcademicConfig,
  resolveAcademicSelection,
  semesterToAcademicYear,
} from '../src/shared/academicConfig.ts';
import { normalizeAssignedRooms, resolveCanonicalRoomNo } from '../src/shared/evaluationUtils.ts';
import type {
  AcademicConfigState,
  ActivationToken,
  Evaluation,
  EvaluationConfig,
  EvaluationCriterion,
  ExpoConfig,
  ExpoDatabase,
  Judge,
  PublicUserSession,
  Room,
  Team,
  TeamMember,
  User,
  UserRole,
  VerificationChallenge,
  Volunteer,
  CertificateTemplateSettings,
} from '../src/shared/types.ts';
import { createSeedDatabase } from './seed.ts';
import { generateId, hashPassword } from './auth.ts';
import { resetAuthSessionsForTests } from './services/sessionService.ts';
import { resetSupabaseAuthForTests, seedTestSupabaseUser } from './services/supabaseAuth.ts';

export function getUserRoles(user: User): UserRole[] {
  const disabled = new Set(user.disabledRoles ?? []);
  const combined = new Set<UserRole>([user.role, ...(user.authorizedRoles ?? [])]);
  const active: UserRole[] = [];
  for (const r of combined) {
    if (!disabled.has(r)) active.push(r);
  }
  return active;
}

export function userHasRole(user: User, role: UserRole): boolean {
  if (user.isDemo || !user.isActive || user.accountStatus === 'disabled') {
    return false;
  }
  if (user.disabledRoles?.includes(role)) return false;
  if (user.role === role) return true;
  return Boolean(user.authorizedRoles?.includes(role));
}

export function ensureDbShape(db: ExpoDatabase): ExpoDatabase {
  if (!Array.isArray(db.activationTokens)) {
    db.activationTokens = [];
  }
  if (!Array.isArray(db.verificationChallenges)) {
    db.verificationChallenges = [];
  }
  if (!Array.isArray(db.volunteers)) {
    db.volunteers = [];
  }
  if (!Array.isArray(db.accountClaims)) {
    db.accountClaims = [];
  }

  for (const u of db.users) {
    if (userHasRole(u, 'volunteer')) {
      const emailLower = u.email.trim().toLowerCase();
      const exists = db.volunteers.some(
        (v) => v.userId === u.id || v.email.toLowerCase() === emailLower,
      );
      if (!exists) {
        const vol: Volunteer = {
          id: generateId('vol'),
          userId: u.id,
          fullName: u.fullName,
          studentCode: `VOL-${u.id.slice(-4).toUpperCase()}`,
          email: emailLower,
          phone: u.phone ?? '',
          department: 'GEN',
          section: 'A',
          className: 'Desk Volunteer',
          isActive: u.isActive && u.accountStatus !== 'disabled',
          createdAt: u.createdAt || new Date().toISOString(),
        };
        db.volunteers.push(vol);
      }
    }
  }

  for (const r of db.rooms) {
    if (r.isActive === undefined) r.isActive = true;
    r.roomNo = normalizeAssignedRooms([r.roomNo], db.rooms)[0] || r.roomNo.trim().toUpperCase();
  }

  for (const j of db.judges) {
    if (j.isActive === undefined) {
      j.isActive = true;
    }
    j.assignedRooms = normalizeAssignedRooms(j.assignedRooms ?? [], db.rooms);
    if (!Array.isArray(j.subjectExpertise)) {
      j.subjectExpertise = [];
    }
    if (!Array.isArray(j.eligibleSemesters)) {
      j.eligibleSemesters = [];
    }
  }

  db.academicConfig = normalizeAcademicConfig(db.academicConfig);
  if (!db.subjectCriteria || typeof db.subjectCriteria !== 'object') {
    db.subjectCriteria = {};
  }

  const teamById = new Map<string, Team>();
  for (const t of db.teams) {
    if (t.roomNo) {
      t.roomNo = resolveCanonicalRoomNo(t.roomNo, db.rooms);
    }
    if (t.academicYear === undefined && typeof t.semester === 'number') {
      t.academicYear = semesterToAcademicYear(t.semester) ?? undefined;
    }
    if (t.academicConfigRequired === undefined || (!t.subjectCode && t.academicConfigRequired !== true)) {
      const resolved = resolveAcademicSelection(db.academicConfig, {
        department: t.department,
        academicYear: t.academicYear,
        semester: t.semester,
        subject: t.subject,
        subjectCode: t.subjectCode,
        requireActive: false,
      });
      if (resolved.valid) {
        t.academicYear = resolved.academicYear;
        t.subjectCode = resolved.subjectCode;
        t.academicOfferingId = resolved.offering?.id;
        t.academicConfigRequired = false;
      } else {
        t.academicConfigRequired = true;
      }
    }
    teamById.set(t.id, t);
  }

  for (const m of db.members) {
    const parentTeam = teamById.get(m.teamId);
    if (parentTeam) {
      if (m.semester === undefined && typeof parentTeam.semester === 'number') {
        m.semester = parentTeam.semester;
      }
      if (m.academicYear === undefined && typeof parentTeam.academicYear === 'number') {
        m.academicYear = parentTeam.academicYear;
      }
      if (!m.subjectCode && parentTeam.subjectCode) {
        m.subjectCode = parentTeam.subjectCode;
      }
    }
  }

  if (!db.meta.evaluationConfig) {
    db.meta.evaluationConfig = {
      version: 1,
      published: true,
      allowDecimals: false,
      roundName: 'Final Evaluation Round',
    };
  }
  if (db.meta.certificateAccessEnabled === undefined) {
    db.meta.certificateAccessEnabled = true;
  }

  const currentVersion = db.meta.evaluationConfig.version || 1;
  for (const c of db.criteria) {
    if (c.isActive === undefined) c.isActive = true;
    if (c.configVersion === undefined) c.configVersion = currentVersion;
  }

  for (const ev of db.evaluations) {
    if (!ev.status) ev.status = 'submitted';
    if (ev.percentage === undefined) {
      ev.percentage =
        ev.maxTotal > 0 ? Number(((ev.totalScore / ev.maxTotal) * 100).toFixed(2)) : 0;
    }
    if (ev.criteriaVersion === undefined) ev.criteriaVersion = 1;
    if (ev.status === 'submitted' && !ev.submittedAt) ev.submittedAt = ev.updatedAt;
    if (!ev.createdAt) ev.createdAt = ev.updatedAt;
    if (!Array.isArray(ev.history)) ev.history = [];
  }

  if (!db.config) {
    db.config = createSeedDatabase().config;
  } else {
    if (!db.config.title || db.config.title === 'Innovnexus') {
      db.config.title = 'Project Expo 2027';
    }
    if (!db.config.tagline || db.config.tagline === 'Annual Project Expo') {
      db.config.tagline = 'Organized by Innovedge Club';
    }
    if (!db.config.eventDate || db.config.eventDate === '2026-12-28') {
      db.config.eventDate = '2027-01-05';
    }
    if (!db.config.venue || db.config.venue === 'Innovation Atrium & Block C Labs') {
      db.config.venue = 'SNPSU, A Block and B Block';
    }
    if (
      !db.config.description ||
      db.config.description.includes('live engineering prototypes')
    ) {
      db.config.description =
        'Official web portal for Project Expo 2027, organized by Innovedge Club, bringing together students, volunteers, judges, and administrators from registration to evaluation and certification.';
    }
    if (
      Array.isArray(db.config.coordinators) &&
      db.config.coordinators.length === 2 &&
      db.config.coordinators.includes('Dr Denny Andrews') &&
      db.config.coordinators.includes('Dr Bhavya')
    ) {
      db.config.coordinators = [];
    }
  }

  if (db.certificateSettings) {
    if (
      !db.certificateSettings.eventName ||
      db.certificateSettings.eventName === 'Innovnexus Project Expo'
    ) {
      db.certificateSettings.eventName = 'Project Expo 2027';
    }
    if (
      !db.certificateSettings.issuerLine ||
      db.certificateSettings.issuerLine === 'Innovedge Club · Department Project Expo'
    ) {
      db.certificateSettings.issuerLine = 'Organized by Innovedge Club';
    }
    if (
      !db.certificateSettings.bodyText ||
      db.certificateSettings.bodyText.includes('Innovnexus')
    ) {
      db.certificateSettings.bodyText =
        'has successfully participated in Project Expo 2027, organized by Innovedge Club.';
    }
  }

  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ADMIN_PASSWORD;
  if (envAdminEmail && envAdminPassword && envAdminPassword.length >= 8) {
    const existingAdmin = db.users.find(
      (u) => !u.isDemo && u.role === 'admin' && u.email.toLowerCase() === envAdminEmail,
    );
    if (!existingAdmin) {
      db.users.push({
        id: generateId('usr'),
        email: envAdminEmail,
        passwordHash: hashPassword(envAdminPassword),
        role: 'admin',
        authorizedRoles: ['admin'],
        fullName: process.env.ADMIN_NAME?.trim() || 'Expo Administrator',
        isDemo: false,
        isActive: true,
        accountStatus: 'activated',
        createdAt: new Date().toISOString(),
      });
      db.meta.adminClaimed = true;
    }
  }

  return db;
}

function isMemoryTestMode(): boolean {
  return process.env.INNOVNEXUS_TEST_MEMORY === '1';
}

let dbState: ExpoDatabase | null = null;
let lastFetchedAt = 0;
let inflightFetch: Promise<ExpoDatabase> | null = null;
let saveChain: Promise<void> = Promise.resolve();
let mutationQueue: Promise<unknown> = Promise.resolve();

const MICRO_CACHE_TTL_MS = 2_500;
const mutationContext = new AsyncLocalStorage<ExpoDatabase>();

export function resetDbCacheForTests(): void {
  dbState = null;
  lastFetchedAt = 0;
  inflightFetch = null;
  resetAuthSessionsForTests();
  resetSupabaseAuthForTests();
}

export function invalidateDbCache(): void {
  lastFetchedAt = 0;
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toOptIso(val: unknown): string | undefined {
  if (!val) return undefined;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PgRow = Record<string, any>;

interface PgSnapshotPayload {
  settings: {
    config: ExpoConfig;
    certificate_settings: CertificateTemplateSettings;
    admin_claimed: boolean;
    version: number;
    evaluation_config: EvaluationConfig | null;
    certificate_access_enabled: boolean | null;
    certificate_access_updated_at: string | Date | null;
    certificate_access_updated_by: string | null;
  } | null;
  users: PgRow[];
  rooms: PgRow[];
  teams: PgRow[];
  members: PgRow[];
  volunteers: PgRow[];
  judges: PgRow[];
  criteria: PgRow[];
  subject_criteria: PgRow[];
  evaluations: PgRow[];
  activation_tokens: PgRow[];
  verification_challenges: PgRow[];
  academic_departments?: PgRow[];
  academic_subjects?: PgRow[];
  academic_offerings?: PgRow[];
  has_academic_tables?: boolean;
  has_subj_criteria_table?: boolean;
}

async function fetchDatabaseFromPostgres(): Promise<ExpoDatabase> {
  const pool = getPool();
  const client = await pool.connect();
  let released = false;
  let snapshot: PgSnapshotPayload | undefined;

  try {
    // Single round-trip JSON snapshot avoids 11x serial network latency against remote Supabase.
    // Extended hierarchy tables are checked via to_regclass booleans first so pre-migration schemas never hit 42P01 at parse time.
    const snapshotRes = await client.query<{ snapshot: PgSnapshotPayload }>(
      `SELECT json_build_object(
        'settings', (
          SELECT row_to_json(s) FROM (
            SELECT config, certificate_settings, admin_claimed, version, evaluation_config,
                   certificate_access_enabled, certificate_access_updated_at, certificate_access_updated_by
            FROM public.expo_settings
            WHERE id = $1
          ) s
        ),
        'users', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.users ORDER BY created_at ASC) t), '[]'::json),
        'rooms', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.rooms ORDER BY room_no ASC) t), '[]'::json),
        'teams', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.teams ORDER BY created_at DESC) t), '[]'::json),
        'members', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.team_members ORDER BY id ASC) t), '[]'::json),
        'volunteers', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.volunteers ORDER BY created_at DESC) t), '[]'::json),
        'judges', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.judges ORDER BY created_at ASC) t), '[]'::json),
        'criteria', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.evaluation_criteria ORDER BY sort_order ASC) t), '[]'::json),
        'evaluations', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.evaluations ORDER BY updated_at DESC) t), '[]'::json),
        'activation_tokens', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.activation_tokens ORDER BY created_at ASC) t), '[]'::json),
        'verification_challenges', COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.verification_challenges ORDER BY created_at ASC) t), '[]'::json),
        'has_academic_tables', (to_regclass('public.academic_departments') IS NOT NULL AND to_regclass('public.academic_subjects') IS NOT NULL AND to_regclass('public.academic_offerings') IS NOT NULL),
        'has_subj_criteria_table', (to_regclass('public.subject_evaluation_criteria') IS NOT NULL)
      ) AS snapshot`,
      ['default'],
    );

    snapshot = snapshotRes.rows[0]?.snapshot;

    if (!snapshot?.settings) {
      released = true;
      client.release();
      const seeded = ensureDbShape(createSeedDatabase());
      await persistDatabaseToPostgres(seeded);
      return seeded;
    }

    if (snapshot.has_academic_tables) {
      const acRes = await client.query<{
        academic_departments: PgRow[];
        academic_subjects: PgRow[];
        academic_offerings: PgRow[];
      }>(
        `SELECT
           COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.academic_departments ORDER BY code ASC) t), '[]'::json) AS academic_departments,
           COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.academic_subjects ORDER BY code ASC) t), '[]'::json) AS academic_subjects,
           COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.academic_offerings ORDER BY department_code ASC, semester ASC, subject_code ASC) t), '[]'::json) AS academic_offerings`,
      );
      snapshot.academic_departments = acRes.rows[0]?.academic_departments ?? [];
      snapshot.academic_subjects = acRes.rows[0]?.academic_subjects ?? [];
      snapshot.academic_offerings = acRes.rows[0]?.academic_offerings ?? [];
    }

    if (snapshot.has_subj_criteria_table) {
      const scRes = await client.query<{ subject_criteria: PgRow[] }>(
        `SELECT COALESCE((SELECT json_agg(t) FROM (SELECT * FROM public.subject_evaluation_criteria ORDER BY subject_code ASC, sort_order ASC) t), '[]'::json) AS subject_criteria`,
      );
      snapshot.subject_criteria = scRes.rows[0]?.subject_criteria ?? [];
    }
  } finally {
    if (!released) {
      released = true;
      client.release();
    }
  }

  const settings = snapshot.settings;
  const usersRes = { rows: snapshot.users ?? [] };
  const roomsRes = { rows: snapshot.rooms ?? [] };
  const teamsRes = { rows: snapshot.teams ?? [] };
  const membersRes = { rows: snapshot.members ?? [] };
  const volunteersRes = { rows: snapshot.volunteers ?? [] };
  const judgesRes = { rows: snapshot.judges ?? [] };
  const criteriaRes = { rows: snapshot.criteria ?? [] };
  const evaluationsRes = { rows: snapshot.evaluations ?? [] };
  const tokensRes = { rows: snapshot.activation_tokens ?? [] };
  const challengesRes = { rows: snapshot.verification_challenges ?? [] };

  const users: User[] = usersRes.rows.map((r) => ({
    id: r.id,
    authUserId: r.auth_user_id ?? undefined,
    authProvider: r.auth_provider ?? undefined,
    migratedToSupabaseAt: toOptIso(r.migrated_to_supabase_at),
    email: r.email,
    passwordHash: r.password_hash,
    role: r.role,
    authorizedRoles: Array.isArray(r.authorized_roles) ? r.authorized_roles : undefined,
    disabledRoles: Array.isArray(r.disabled_roles) ? r.disabled_roles : undefined,
    fullName: r.full_name,
    phone: r.phone ?? undefined,
    emailVerified: Boolean(r.email_verified),
    isDemo: Boolean(r.is_demo),
    isActive: Boolean(r.is_active),
    accountStatus: r.account_status ?? undefined,
    invitationStatus: r.invitation_status ?? undefined,
    invitedAt: toOptIso(r.invited_at),
    invitationError: r.invitation_error ?? undefined,
    createdAt: toIso(r.created_at),
  }));

  const rooms: Room[] = roomsRes.rows.map((r) => ({
    id: r.id,
    roomNo: r.room_no,
    building: r.building,
    floor: r.floor,
    capacity: Number(r.capacity),
    isActive: r.is_active !== false,
    createdAt: toOptIso(r.created_at),
    updatedAt: toOptIso(r.updated_at),
  }));

  const teams: Team[] = teamsRes.rows.map((r) => ({
    id: r.id,
    teamCode: r.team_code,
    externalTeamId: r.external_team_id ?? undefined,
    teamName: r.team_name,
    projectTitle: r.project_title,
    projectDescription: r.project_description ?? '',
    department: r.department,
    academicYear: typeof r.academic_year === 'number' ? r.academic_year : undefined,
    semester: typeof r.semester === 'number' ? r.semester : undefined,
    section: r.section,
    subject: r.subject,
    subjectCode: r.subject_code ?? undefined,
    academicOfferingId: r.academic_offering_id ?? undefined,
    academicConfigRequired:
      typeof r.academic_config_required === 'boolean' ? r.academic_config_required : undefined,
    className: r.class_name,
    roomNo: r.room_no ?? '',
    leaderId: r.leader_id ?? '',
    qrToken: r.qr_token,
    certificateApproved: Boolean(r.certificate_approved),
    certificateApprovedAt: toOptIso(r.certificate_approved_at),
    studentAccessDisabled: Boolean(r.student_access_disabled),
    isActive: r.is_active !== false,
    isSampleData: Boolean(r.is_sample_data),
    createdAt: toIso(r.created_at),
  }));

  const members: TeamMember[] = membersRes.rows.map((r) => ({
    id: r.id,
    teamId: r.team_id,
    studentCode: r.student_code,
    userId: r.user_id ?? undefined,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone ?? '',
    department: r.department,
    academicYear: typeof r.academic_year === 'number' ? r.academic_year : undefined,
    semester: typeof r.semester === 'number' ? r.semester : undefined,
    section: r.section,
    subject: r.subject,
    subjectCode: r.subject_code ?? undefined,
    className: r.class_name,
    isLeader: Boolean(r.is_leader),
    qrToken: r.qr_token,
    present: Boolean(r.present),
    markedAt: toOptIso(r.marked_at),
    markedBy: r.marked_by ?? undefined,
  }));

  const volunteers: Volunteer[] = volunteersRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id ?? undefined,
    fullName: r.full_name,
    studentCode: r.student_code,
    email: r.email,
    phone: r.phone ?? '',
    department: r.department,
    academicYear: typeof r.academic_year === 'number' ? r.academic_year : undefined,
    semester: typeof r.semester === 'number' ? r.semester : undefined,
    section: r.section,
    className: r.class_name,
    isActive: Boolean(r.is_active),
    createdAt: toIso(r.created_at),
    updatedAt: toOptIso(r.updated_at),
  }));

  const judges: Judge[] = judgesRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id ?? undefined,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone ?? undefined,
    designation: r.designation ?? undefined,
    organization: r.organization,
    department: r.department ?? undefined,
    expertise: r.expertise ?? undefined,
    specialization: r.specialization,
    subjectExpertise: Array.isArray(r.subject_expertise) ? r.subject_expertise : [],
    eligibleSemesters: Array.isArray(r.eligible_semesters)
      ? r.eligible_semesters.map((s: unknown) => Number(s)).filter((n: number) => Number.isInteger(n))
      : [],
    assignedRooms: Array.isArray(r.assigned_rooms) ? r.assigned_rooms : [],
    assignedTeamIds: Array.isArray(r.assigned_team_ids) ? r.assigned_team_ids : [],
    isActive: r.is_active !== false,
    avatarUrl: r.avatar_url ?? undefined,
    createdAt: toOptIso(r.created_at),
    updatedAt: toOptIso(r.updated_at),
  }));

  const criteria: EvaluationCriterion[] = criteriaRes.rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    maxMarks: Number(r.max_marks),
    weightage: r.weightage !== undefined && r.weightage !== null ? Number(r.weightage) : 1,
    sortOrder: Number(r.sort_order),
    isActive: r.is_active !== false,
    configVersion: Number(r.config_version || 1),
  }));

  const subjectCriteria: Record<string, EvaluationCriterion[]> = {};
  for (const r of snapshot.subject_criteria ?? []) {
    const subj = String(r.subject_code ?? '').trim().toUpperCase();
    if (!subj) continue;
    const item: EvaluationCriterion = {
      id: r.id,
      subjectCode: subj,
      name: r.name,
      description: r.description ?? '',
      maxMarks: Number(r.max_marks),
      weightage: r.weightage !== undefined && r.weightage !== null ? Number(r.weightage) : 1,
      sortOrder: Number(r.sort_order),
      isActive: r.is_active !== false,
      configVersion: Number(r.config_version || 1),
    };
    if (!subjectCriteria[subj]) subjectCriteria[subj] = [];
    subjectCriteria[subj].push(item);
  }

  const evaluations: Evaluation[] = evaluationsRes.rows.map((r) => ({
    id: r.id,
    teamId: r.team_id,
    judgeId: r.judge_id,
    subjectCode: r.subject_code ?? undefined,
    evaluationRound: r.evaluation_round ?? 'Final Evaluation Round',
    criteriaVersion: Number(r.criteria_version || 1),
    criteriaSnapshot: Array.isArray(r.criteria_snapshot) ? r.criteria_snapshot : undefined,
    status: r.status ?? 'submitted',
    scores: r.scores && typeof r.scores === 'object' ? r.scores : {},
    totalScore: Number(r.total_score),
    maxTotal: Number(r.max_total),
    percentage:
      typeof r.percentage === 'number' || typeof r.percentage === 'string'
        ? Number(r.percentage)
        : Number(r.max_total) > 0
          ? Number(((Number(r.total_score) / Number(r.max_total)) * 100).toFixed(2))
          : 0,
    weightedUsed: Boolean(r.weighted_used),
    comments: r.comments ?? '',
    suggestions: r.suggestions ?? '',
    createdAt: toIso(r.created_at ?? r.updated_at),
    updatedAt: toIso(r.updated_at),
    submittedAt: toOptIso(r.submitted_at),
    reopenedAt: toOptIso(r.reopened_at),
    reopenedBy: r.reopened_by ?? undefined,
    reopenedReason: r.reopened_reason ?? undefined,
    revisionCount: Number(r.revision_count || 1),
    history: Array.isArray(r.history) ? r.history : [],
  }));

  const activationTokens: ActivationToken[] = tokensRes.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    email: r.email,
    teamId: r.team_id ?? undefined,
    tokenHash: r.token_hash,
    kind: r.kind,
    expiresAt: toIso(r.expires_at),
    usedAt: toOptIso(r.used_at),
    createdAt: toIso(r.created_at),
  }));

  const verificationChallenges: VerificationChallenge[] = challengesRes.rows.map((r) => ({
    id: r.id,
    email: r.email,
    role: r.role,
    purpose: r.purpose,
    registrationId: r.registration_id ?? undefined,
    teamId: r.team_id ?? undefined,
    codeHash: r.code_hash,
    verifiedTokenHash: r.verified_token_hash ?? undefined,
    attempts: Number(r.attempts),
    resendCount: Number(r.resend_count),
    lastSentAt: toIso(r.last_sent_at),
    expiresAt: toIso(r.expires_at),
    verifiedAt: toOptIso(r.verified_at),
    usedAt: toOptIso(r.used_at),
    revokedReason: r.revoked_reason ?? undefined,
    createdAt: toIso(r.created_at),
  }));

  const academicConfig: AcademicConfigState | undefined =
    (snapshot.academic_departments?.length ?? 0) > 0
      ? normalizeAcademicConfig({
          departments: (snapshot.academic_departments ?? []).map((d) => ({
            code: d.code,
            name: d.name,
            isActive: d.is_active !== false,
            createdAt: toOptIso(d.created_at),
            updatedAt: toOptIso(d.updated_at),
          })),
          subjects: (snapshot.academic_subjects ?? []).map((s) => ({
            code: s.code,
            name: s.name,
            isActive: s.is_active !== false,
            createdAt: toOptIso(s.created_at),
            updatedAt: toOptIso(s.updated_at),
          })),
          offerings: (snapshot.academic_offerings ?? []).map((o) => ({
            id: o.id,
            departmentCode: o.department_code,
            academicYear: Number(o.academic_year),
            semester: Number(o.semester),
            subjectCode: o.subject_code,
            isActive: o.is_active !== false,
            createdAt: toOptIso(o.created_at),
            updatedAt: toOptIso(o.updated_at),
          })),
        })
      : undefined;

  return ensureDbShape({
    config: settings.config,
    academicConfig,
    users,
    volunteers,
    accountClaims: [],
    activationTokens,
    verificationChallenges,
    teams,
    members,
    rooms,
    judges,
    criteria,
    subjectCriteria,
    evaluations,
    certificateSettings: settings.certificate_settings,
    meta: {
      adminClaimed: Boolean(settings.admin_claimed),
      version: Number(settings.version || 2),
      evaluationConfig: settings.evaluation_config ?? {
        version: 1,
        published: true,
        allowDecimals: false,
        roundName: 'Final Evaluation Round',
      },
      certificateAccessEnabled: settings.certificate_access_enabled !== false,
      certificateAccessUpdatedAt: toOptIso(settings.certificate_access_updated_at),
      certificateAccessUpdatedBy: settings.certificate_access_updated_by ?? undefined,
    },
  });
}

async function persistDatabaseToPostgres(db: ExpoDatabase): Promise<void> {
  ensureDbShape(db);
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Settings singleton
    await client.query(
      `INSERT INTO public.expo_settings (
         id, config, certificate_settings, admin_claimed, version, evaluation_config,
         certificate_access_enabled, certificate_access_updated_at, certificate_access_updated_by, updated_at
       )
       VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6::jsonb, $7, COALESCE($8::timestamptz, now()), $9, now())
       ON CONFLICT (id) DO UPDATE SET
         config = EXCLUDED.config,
         certificate_settings = EXCLUDED.certificate_settings,
         admin_claimed = EXCLUDED.admin_claimed,
         version = EXCLUDED.version,
         evaluation_config = EXCLUDED.evaluation_config,
         certificate_access_enabled = EXCLUDED.certificate_access_enabled,
         certificate_access_updated_at = EXCLUDED.certificate_access_updated_at,
         certificate_access_updated_by = EXCLUDED.certificate_access_updated_by,
         updated_at = now()`,
      [
        'default',
        JSON.stringify(db.config),
        JSON.stringify(db.certificateSettings),
        Boolean(db.meta.adminClaimed),
        Number(db.meta.version || 2),
        JSON.stringify(
          db.meta.evaluationConfig ?? {
            version: 1,
            published: true,
            allowDecimals: false,
            roundName: 'Final Evaluation Round',
          },
        ),
        db.meta.certificateAccessEnabled !== false,
        db.meta.certificateAccessUpdatedAt ?? null,
        db.meta.certificateAccessUpdatedBy ?? null,
      ],
    );

    // 2. Prune deleted rows in child -> parent order
    const evalIds = db.evaluations.map((e) => e.id);
    const memberIds = db.members.map((m) => m.id);
    const tokenIds = (db.activationTokens ?? []).map((t) => t.id);
    const challengeIds = (db.verificationChallenges ?? []).map((c) => c.id);
    const volunteerIds = (db.volunteers ?? []).map((v) => v.id);
    const judgeIds = db.judges.map((j) => j.id);
    const teamIds = db.teams.map((t) => t.id);
    const roomIds = db.rooms.map((r) => r.id);
    const criteriaIds = db.criteria.map((c) => c.id);
    const userIds = db.users.map((u) => u.id);

    await client.query('DELETE FROM public.evaluations WHERE NOT (id = ANY($1::text[]))', [evalIds]);
    await client.query('DELETE FROM public.team_members WHERE NOT (id = ANY($1::text[]))', [memberIds]);
    await client.query('DELETE FROM public.activation_tokens WHERE NOT (id = ANY($1::text[]))', [tokenIds]);
    await client.query('DELETE FROM public.verification_challenges WHERE NOT (id = ANY($1::text[]))', [challengeIds]);
    await client.query('DELETE FROM public.volunteers WHERE NOT (id = ANY($1::text[]))', [volunteerIds]);
    await client.query('DELETE FROM public.judges WHERE NOT (id = ANY($1::text[]))', [judgeIds]);
    await client.query('DELETE FROM public.teams WHERE NOT (id = ANY($1::text[]))', [teamIds]);
    await client.query('DELETE FROM public.rooms WHERE NOT (id = ANY($1::text[]))', [roomIds]);
    await client.query('DELETE FROM public.evaluation_criteria WHERE NOT (id = ANY($1::text[]))', [criteriaIds]);
    await client.query('DELETE FROM public.users WHERE NOT (id = ANY($1::text[]))', [userIds]);

    // 3. Batch upsert in parent -> child order (single query per table via unnest)
    if (db.users.length > 0) {
      await client.query(
        `INSERT INTO public.users (
           id, auth_user_id, auth_provider, migrated_to_supabase_at,
           email, password_hash, role, authorized_roles, disabled_roles,
           full_name, phone, email_verified, is_demo, is_active,
           account_status, invitation_status, invited_at, invitation_error, created_at
         )
         SELECT * FROM unnest(
           $1::text[], $2::uuid[], $3::text[], $4::timestamptz[],
           $5::text[], $6::text[], $7::text[], $8::jsonb[], $9::jsonb[],
           $10::text[], $11::text[], $12::boolean[], $13::boolean[], $14::boolean[],
           $15::text[], $16::text[], $17::timestamptz[], $18::text[], $19::timestamptz[]
         )
         ON CONFLICT (id) DO UPDATE SET
           auth_user_id = EXCLUDED.auth_user_id,
           auth_provider = EXCLUDED.auth_provider,
           migrated_to_supabase_at = EXCLUDED.migrated_to_supabase_at,
           email = EXCLUDED.email,
           password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role,
           authorized_roles = EXCLUDED.authorized_roles,
           disabled_roles = EXCLUDED.disabled_roles,
           full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone,
           email_verified = EXCLUDED.email_verified,
           is_demo = EXCLUDED.is_demo,
           is_active = EXCLUDED.is_active,
           account_status = EXCLUDED.account_status,
           invitation_status = EXCLUDED.invitation_status,
           invited_at = EXCLUDED.invited_at,
           invitation_error = EXCLUDED.invitation_error`,
        [
          db.users.map((u) => u.id),
          db.users.map((u) => u.authUserId ?? null),
          db.users.map((u) => u.authProvider ?? (u.isDemo ? 'demo' : u.authUserId ? 'supabase' : 'legacy_pending')),
          db.users.map((u) => u.migratedToSupabaseAt ?? null),
          db.users.map((u) => u.email),
          db.users.map((u) => u.passwordHash),
          db.users.map((u) => u.role),
          db.users.map((u) => JSON.stringify(u.authorizedRoles ?? [])),
          db.users.map((u) => JSON.stringify(u.disabledRoles ?? [])),
          db.users.map((u) => u.fullName),
          db.users.map((u) => u.phone ?? null),
          db.users.map((u) => Boolean(u.emailVerified)),
          db.users.map((u) => Boolean(u.isDemo)),
          db.users.map((u) => Boolean(u.isActive)),
          db.users.map((u) => u.accountStatus ?? null),
          db.users.map((u) => u.invitationStatus ?? null),
          db.users.map((u) => u.invitedAt ?? null),
          db.users.map((u) => u.invitationError ?? null),
          db.users.map((u) => u.createdAt || new Date().toISOString()),
        ],
      );
    }

    if (db.rooms.length > 0) {
      await client.query(
        `INSERT INTO public.rooms (id, room_no, building, floor, capacity, is_active, created_at, updated_at)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::integer[], $6::boolean[], $7::timestamptz[], $8::timestamptz[])
         ON CONFLICT (id) DO UPDATE SET
           room_no = EXCLUDED.room_no,
           building = EXCLUDED.building,
           floor = EXCLUDED.floor,
           capacity = EXCLUDED.capacity,
           is_active = EXCLUDED.is_active,
           updated_at = EXCLUDED.updated_at`,
        [
          db.rooms.map((r) => r.id),
          db.rooms.map((r) => r.roomNo),
          db.rooms.map((r) => r.building),
          db.rooms.map((r) => r.floor),
          db.rooms.map((r) => r.capacity),
          db.rooms.map((r) => r.isActive !== false),
          db.rooms.map((r) => r.createdAt || new Date().toISOString()),
          db.rooms.map((r) => r.updatedAt || r.createdAt || new Date().toISOString()),
        ],
      );
    }

    const schemaCheckRes = await client.query<{
      has_academic_tables: boolean;
      has_team_academic_cols: boolean;
      has_subj_criteria_table: boolean;
    }>(
      `SELECT
         (to_regclass('public.academic_offerings') IS NOT NULL) AS has_academic_tables,
         EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'teams' AND column_name = 'academic_offering_id'
         ) AS has_team_academic_cols,
         (to_regclass('public.subject_evaluation_criteria') IS NOT NULL) AS has_subj_criteria_table`,
    );
    const hasAcademicTables = Boolean(schemaCheckRes.rows[0]?.has_academic_tables);
    const hasTeamAcademicCols = Boolean(schemaCheckRes.rows[0]?.has_team_academic_cols);
    const hasSubjCriteriaTable = Boolean(schemaCheckRes.rows[0]?.has_subj_criteria_table);

    if (hasAcademicTables && db.academicConfig) {
      const depts = db.academicConfig.departments;
      const subjs = db.academicConfig.subjects;
      const offs = db.academicConfig.offerings;
      const offIds = offs.map((o) => o.id);
      await client.query(
        'DELETE FROM public.academic_offerings WHERE NOT (id = ANY($1::text[]))',
        [offIds],
      );
      if (depts.length > 0) {
        await client.query(
          `INSERT INTO public.academic_departments (code, name, is_active, created_at, updated_at)
           SELECT * FROM unnest($1::text[], $2::text[], $3::boolean[], $4::timestamptz[], $5::timestamptz[])
           ON CONFLICT (code) DO UPDATE SET
             name = EXCLUDED.name,
             is_active = EXCLUDED.is_active,
             updated_at = now()`,
          [
            depts.map((d) => d.code),
            depts.map((d) => d.name),
            depts.map((d) => d.isActive !== false),
            depts.map((d) => d.createdAt || new Date().toISOString()),
            depts.map((d) => d.updatedAt || d.createdAt || new Date().toISOString()),
          ],
        );
      }
      if (subjs.length > 0) {
        await client.query(
          `INSERT INTO public.academic_subjects (code, name, is_active, created_at, updated_at)
           SELECT * FROM unnest($1::text[], $2::text[], $3::boolean[], $4::timestamptz[], $5::timestamptz[])
           ON CONFLICT (code) DO UPDATE SET
             name = EXCLUDED.name,
             is_active = EXCLUDED.is_active,
             updated_at = now()`,
          [
            subjs.map((s) => s.code),
            subjs.map((s) => s.name),
            subjs.map((s) => s.isActive !== false),
            subjs.map((s) => s.createdAt || new Date().toISOString()),
            subjs.map((s) => s.updatedAt || s.createdAt || new Date().toISOString()),
          ],
        );
      }
      if (offs.length > 0) {
        await client.query(
          `INSERT INTO public.academic_offerings (
             id, department_code, academic_year, semester, subject_code, is_active, created_at, updated_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::integer[], $4::integer[], $5::text[], $6::boolean[], $7::timestamptz[], $8::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             department_code = EXCLUDED.department_code,
             academic_year = EXCLUDED.academic_year,
             semester = EXCLUDED.semester,
             subject_code = EXCLUDED.subject_code,
             is_active = EXCLUDED.is_active,
             updated_at = now()`,
          [
            offs.map((o) => o.id),
            offs.map((o) => o.departmentCode),
            offs.map((o) => o.academicYear),
            offs.map((o) => o.semester),
            offs.map((o) => o.subjectCode),
            offs.map((o) => o.isActive !== false),
            offs.map((o) => o.createdAt || new Date().toISOString()),
            offs.map((o) => o.updatedAt || o.createdAt || new Date().toISOString()),
          ],
        );
      }
    }

    if (db.teams.length > 0) {
      if (hasTeamAcademicCols) {
        await client.query(
          `INSERT INTO public.teams (
             id, team_code, external_team_id, team_name, project_title, project_description,
             department, academic_year, semester, section, subject, subject_code, academic_offering_id, academic_config_required,
             class_name, room_no, leader_id, qr_token,
             certificate_approved, certificate_approved_at, student_access_disabled, is_active, is_sample_data, created_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
             $7::text[], $8::integer[], $9::integer[], $10::text[], $11::text[], $12::text[], $13::text[], $14::boolean[],
             $15::text[], $16::text[], $17::text[], $18::text[],
             $19::boolean[], $20::timestamptz[], $21::boolean[], $22::boolean[], $23::boolean[], $24::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             team_code = EXCLUDED.team_code,
             external_team_id = EXCLUDED.external_team_id,
             team_name = EXCLUDED.team_name,
             project_title = EXCLUDED.project_title,
             project_description = EXCLUDED.project_description,
             department = EXCLUDED.department,
             academic_year = EXCLUDED.academic_year,
             semester = EXCLUDED.semester,
             section = EXCLUDED.section,
             subject = EXCLUDED.subject,
             subject_code = EXCLUDED.subject_code,
             academic_offering_id = EXCLUDED.academic_offering_id,
             academic_config_required = EXCLUDED.academic_config_required,
             class_name = EXCLUDED.class_name,
             room_no = EXCLUDED.room_no,
             leader_id = EXCLUDED.leader_id,
             qr_token = EXCLUDED.qr_token,
             certificate_approved = EXCLUDED.certificate_approved,
             certificate_approved_at = EXCLUDED.certificate_approved_at,
             student_access_disabled = EXCLUDED.student_access_disabled,
             is_active = EXCLUDED.is_active,
             is_sample_data = EXCLUDED.is_sample_data`,
          [
            db.teams.map((t) => t.id),
            db.teams.map((t) => t.teamCode),
            db.teams.map((t) => t.externalTeamId ?? null),
            db.teams.map((t) => t.teamName),
            db.teams.map((t) => t.projectTitle),
            db.teams.map((t) => t.projectDescription ?? ''),
            db.teams.map((t) => t.department),
            db.teams.map((t) => (typeof t.academicYear === 'number' ? t.academicYear : null)),
            db.teams.map((t) => (typeof t.semester === 'number' ? t.semester : null)),
            db.teams.map((t) => t.section),
            db.teams.map((t) => t.subject),
            db.teams.map((t) => t.subjectCode ?? null),
            db.teams.map((t) => t.academicOfferingId ?? null),
            db.teams.map((t) => Boolean(t.academicConfigRequired)),
            db.teams.map((t) => t.className),
            db.teams.map((t) => t.roomNo ?? ''),
            db.teams.map((t) => t.leaderId ?? ''),
            db.teams.map((t) => t.qrToken),
            db.teams.map((t) => Boolean(t.certificateApproved)),
            db.teams.map((t) => t.certificateApprovedAt ?? null),
            db.teams.map((t) => Boolean(t.studentAccessDisabled)),
            db.teams.map((t) => t.isActive !== false),
            db.teams.map((t) => Boolean(t.isSampleData)),
            db.teams.map((t) => t.createdAt || new Date().toISOString()),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO public.teams (
             id, team_code, external_team_id, team_name, project_title, project_description,
             department, semester, section, subject, class_name, room_no, leader_id, qr_token,
             certificate_approved, certificate_approved_at, student_access_disabled, is_active, is_sample_data, created_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
             $7::text[], $8::integer[], $9::text[], $10::text[], $11::text[], $12::text[], $13::text[], $14::text[],
             $15::boolean[], $16::timestamptz[], $17::boolean[], $18::boolean[], $19::boolean[], $20::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             team_code = EXCLUDED.team_code,
             external_team_id = EXCLUDED.external_team_id,
             team_name = EXCLUDED.team_name,
             project_title = EXCLUDED.project_title,
             project_description = EXCLUDED.project_description,
             department = EXCLUDED.department,
             semester = EXCLUDED.semester,
             section = EXCLUDED.section,
             subject = EXCLUDED.subject,
             class_name = EXCLUDED.class_name,
             room_no = EXCLUDED.room_no,
             leader_id = EXCLUDED.leader_id,
             qr_token = EXCLUDED.qr_token,
             certificate_approved = EXCLUDED.certificate_approved,
             certificate_approved_at = EXCLUDED.certificate_approved_at,
             student_access_disabled = EXCLUDED.student_access_disabled,
             is_active = EXCLUDED.is_active,
             is_sample_data = EXCLUDED.is_sample_data`,
          [
            db.teams.map((t) => t.id),
            db.teams.map((t) => t.teamCode),
            db.teams.map((t) => t.externalTeamId ?? null),
            db.teams.map((t) => t.teamName),
            db.teams.map((t) => t.projectTitle),
            db.teams.map((t) => t.projectDescription ?? ''),
            db.teams.map((t) => t.department),
            db.teams.map((t) => (typeof t.semester === 'number' ? t.semester : null)),
            db.teams.map((t) => t.section),
            db.teams.map((t) => t.subject),
            db.teams.map((t) => t.className),
            db.teams.map((t) => t.roomNo ?? ''),
            db.teams.map((t) => t.leaderId ?? ''),
            db.teams.map((t) => t.qrToken),
            db.teams.map((t) => Boolean(t.certificateApproved)),
            db.teams.map((t) => t.certificateApprovedAt ?? null),
            db.teams.map((t) => Boolean(t.studentAccessDisabled)),
            db.teams.map((t) => t.isActive !== false),
            db.teams.map((t) => Boolean(t.isSampleData)),
            db.teams.map((t) => t.createdAt || new Date().toISOString()),
          ],
        );
      }
    }

    if (db.members.length > 0) {
      // Clear active leader flags within this transaction first so swapping leadership
      // between two existing members never hits team_members_team_leader_unique mid-upsert.
      await client.query(
        'UPDATE public.team_members SET is_leader = false WHERE is_leader = true',
      );
      if (hasTeamAcademicCols) {
        await client.query(
          `INSERT INTO public.team_members (
             id, team_id, student_code, user_id, full_name, email, phone,
             department, academic_year, semester, section, subject, subject_code, class_name, is_leader, qr_token, present, marked_at, marked_by
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
             $8::text[], $9::integer[], $10::integer[], $11::text[], $12::text[], $13::text[], $14::text[], $15::boolean[], $16::text[], $17::boolean[], $18::timestamptz[], $19::text[]
           )
           ON CONFLICT (id) DO UPDATE SET
             team_id = EXCLUDED.team_id,
             student_code = EXCLUDED.student_code,
             user_id = EXCLUDED.user_id,
             full_name = EXCLUDED.full_name,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             department = EXCLUDED.department,
             academic_year = EXCLUDED.academic_year,
             semester = EXCLUDED.semester,
             section = EXCLUDED.section,
             subject = EXCLUDED.subject,
             subject_code = EXCLUDED.subject_code,
             class_name = EXCLUDED.class_name,
             is_leader = EXCLUDED.is_leader,
             qr_token = EXCLUDED.qr_token,
             present = EXCLUDED.present,
             marked_at = EXCLUDED.marked_at,
             marked_by = EXCLUDED.marked_by`,
          [
            db.members.map((m) => m.id),
            db.members.map((m) => m.teamId),
            db.members.map((m) => m.studentCode),
            db.members.map((m) => m.userId ?? null),
            db.members.map((m) => m.fullName),
            db.members.map((m) => m.email),
            db.members.map((m) => m.phone ?? ''),
            db.members.map((m) => m.department),
            db.members.map((m) => (typeof m.academicYear === 'number' ? m.academicYear : null)),
            db.members.map((m) => (typeof m.semester === 'number' ? m.semester : null)),
            db.members.map((m) => m.section),
            db.members.map((m) => m.subject),
            db.members.map((m) => m.subjectCode ?? null),
            db.members.map((m) => m.className),
            db.members.map((m) => Boolean(m.isLeader)),
            db.members.map((m) => m.qrToken),
            db.members.map((m) => Boolean(m.present)),
            db.members.map((m) => m.markedAt ?? null),
            db.members.map((m) => m.markedBy ?? null),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO public.team_members (
             id, team_id, student_code, user_id, full_name, email, phone,
             department, section, subject, class_name, is_leader, qr_token, present, marked_at, marked_by
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
             $8::text[], $9::text[], $10::text[], $11::text[], $12::boolean[], $13::text[], $14::boolean[], $15::timestamptz[], $16::text[]
           )
           ON CONFLICT (id) DO UPDATE SET
             team_id = EXCLUDED.team_id,
             student_code = EXCLUDED.student_code,
             user_id = EXCLUDED.user_id,
             full_name = EXCLUDED.full_name,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             department = EXCLUDED.department,
             section = EXCLUDED.section,
             subject = EXCLUDED.subject,
             class_name = EXCLUDED.class_name,
             is_leader = EXCLUDED.is_leader,
             qr_token = EXCLUDED.qr_token,
             present = EXCLUDED.present,
             marked_at = EXCLUDED.marked_at,
             marked_by = EXCLUDED.marked_by`,
          [
            db.members.map((m) => m.id),
            db.members.map((m) => m.teamId),
            db.members.map((m) => m.studentCode),
            db.members.map((m) => m.userId ?? null),
            db.members.map((m) => m.fullName),
            db.members.map((m) => m.email),
            db.members.map((m) => m.phone ?? ''),
            db.members.map((m) => m.department),
            db.members.map((m) => m.section),
            db.members.map((m) => m.subject),
            db.members.map((m) => m.className),
            db.members.map((m) => Boolean(m.isLeader)),
            db.members.map((m) => m.qrToken),
            db.members.map((m) => Boolean(m.present)),
            db.members.map((m) => m.markedAt ?? null),
            db.members.map((m) => m.markedBy ?? null),
          ],
        );
      }
    }

    if ((db.volunteers ?? []).length > 0) {
      const vols = db.volunteers!;
      if (hasTeamAcademicCols) {
        await client.query(
          `INSERT INTO public.volunteers (
             id, user_id, full_name, student_code, email, phone,
             department, academic_year, semester, section, class_name, is_active, created_at, updated_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
             $7::text[], $8::integer[], $9::integer[], $10::text[], $11::text[], $12::boolean[], $13::timestamptz[], $14::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             user_id = EXCLUDED.user_id,
             full_name = EXCLUDED.full_name,
             student_code = EXCLUDED.student_code,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             department = EXCLUDED.department,
             academic_year = EXCLUDED.academic_year,
             semester = EXCLUDED.semester,
             section = EXCLUDED.section,
             class_name = EXCLUDED.class_name,
             is_active = EXCLUDED.is_active,
             updated_at = EXCLUDED.updated_at`,
          [
            vols.map((v) => v.id),
            vols.map((v) => v.userId ?? null),
            vols.map((v) => v.fullName),
            vols.map((v) => v.studentCode),
            vols.map((v) => v.email),
            vols.map((v) => v.phone ?? ''),
            vols.map((v) => v.department),
            vols.map((v) => (typeof v.academicYear === 'number' ? v.academicYear : null)),
            vols.map((v) => (typeof v.semester === 'number' ? v.semester : null)),
            vols.map((v) => v.section),
            vols.map((v) => v.className),
            vols.map((v) => Boolean(v.isActive)),
            vols.map((v) => v.createdAt || new Date().toISOString()),
            vols.map((v) => v.updatedAt ?? null),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO public.volunteers (
             id, user_id, full_name, student_code, email, phone,
             department, semester, section, class_name, is_active, created_at, updated_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
             $7::text[], $8::integer[], $9::text[], $10::text[], $11::boolean[], $12::timestamptz[], $13::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             user_id = EXCLUDED.user_id,
             full_name = EXCLUDED.full_name,
             student_code = EXCLUDED.student_code,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             department = EXCLUDED.department,
             semester = EXCLUDED.semester,
             section = EXCLUDED.section,
             class_name = EXCLUDED.class_name,
             is_active = EXCLUDED.is_active,
             updated_at = EXCLUDED.updated_at`,
          [
            vols.map((v) => v.id),
            vols.map((v) => v.userId ?? null),
            vols.map((v) => v.fullName),
            vols.map((v) => v.studentCode),
            vols.map((v) => v.email),
            vols.map((v) => v.phone ?? ''),
            vols.map((v) => v.department),
            vols.map((v) => (typeof v.semester === 'number' ? v.semester : null)),
            vols.map((v) => v.section),
            vols.map((v) => v.className),
            vols.map((v) => Boolean(v.isActive)),
            vols.map((v) => v.createdAt || new Date().toISOString()),
            vols.map((v) => v.updatedAt ?? null),
          ],
        );
      }
    }

    if (db.judges.length > 0) {
      if (hasTeamAcademicCols) {
        await client.query(
          `INSERT INTO public.judges (
             id, user_id, full_name, email, phone, designation, organization,
             department, expertise, specialization, subject_expertise, eligible_semesters,
             assigned_rooms, assigned_team_ids, is_active, avatar_url, created_at, updated_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
             $8::text[], $9::text[], $10::text[], $11::jsonb[], $12::jsonb[],
             $13::jsonb[], $14::jsonb[], $15::boolean[], $16::text[], $17::timestamptz[], $18::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             user_id = EXCLUDED.user_id,
             full_name = EXCLUDED.full_name,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             designation = EXCLUDED.designation,
             organization = EXCLUDED.organization,
             department = EXCLUDED.department,
             expertise = EXCLUDED.expertise,
             specialization = EXCLUDED.specialization,
             subject_expertise = EXCLUDED.subject_expertise,
             eligible_semesters = EXCLUDED.eligible_semesters,
             assigned_rooms = EXCLUDED.assigned_rooms,
             assigned_team_ids = EXCLUDED.assigned_team_ids,
             is_active = EXCLUDED.is_active,
             avatar_url = EXCLUDED.avatar_url,
             updated_at = EXCLUDED.updated_at`,
          [
            db.judges.map((j) => j.id),
            db.judges.map((j) => j.userId ?? null),
            db.judges.map((j) => j.fullName),
            db.judges.map((j) => j.email),
            db.judges.map((j) => j.phone ?? null),
            db.judges.map((j) => j.designation ?? null),
            db.judges.map((j) => j.organization),
            db.judges.map((j) => j.department ?? null),
            db.judges.map((j) => j.expertise ?? null),
            db.judges.map((j) => j.specialization),
            db.judges.map((j) => JSON.stringify(j.subjectExpertise ?? [])),
            db.judges.map((j) => JSON.stringify(j.eligibleSemesters ?? [])),
            db.judges.map((j) => JSON.stringify(j.assignedRooms ?? [])),
            db.judges.map((j) => JSON.stringify(j.assignedTeamIds ?? [])),
            db.judges.map((j) => j.isActive !== false),
            db.judges.map((j) => j.avatarUrl ?? null),
            db.judges.map((j) => j.createdAt || new Date().toISOString()),
            db.judges.map((j) => j.updatedAt ?? null),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO public.judges (
             id, user_id, full_name, email, phone, designation, organization,
             department, expertise, specialization, assigned_rooms, assigned_team_ids,
             is_active, avatar_url, created_at, updated_at
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
             $8::text[], $9::text[], $10::text[], $11::jsonb[], $12::jsonb[],
             $13::boolean[], $14::text[], $15::timestamptz[], $16::timestamptz[]
           )
           ON CONFLICT (id) DO UPDATE SET
             user_id = EXCLUDED.user_id,
             full_name = EXCLUDED.full_name,
             email = EXCLUDED.email,
             phone = EXCLUDED.phone,
             designation = EXCLUDED.designation,
             organization = EXCLUDED.organization,
             department = EXCLUDED.department,
             expertise = EXCLUDED.expertise,
             specialization = EXCLUDED.specialization,
             assigned_rooms = EXCLUDED.assigned_rooms,
             assigned_team_ids = EXCLUDED.assigned_team_ids,
             is_active = EXCLUDED.is_active,
             avatar_url = EXCLUDED.avatar_url,
             updated_at = EXCLUDED.updated_at`,
          [
            db.judges.map((j) => j.id),
            db.judges.map((j) => j.userId ?? null),
            db.judges.map((j) => j.fullName),
            db.judges.map((j) => j.email),
            db.judges.map((j) => j.phone ?? null),
            db.judges.map((j) => j.designation ?? null),
            db.judges.map((j) => j.organization),
            db.judges.map((j) => j.department ?? null),
            db.judges.map((j) => j.expertise ?? null),
            db.judges.map((j) => j.specialization),
            db.judges.map((j) => JSON.stringify(j.assignedRooms ?? [])),
            db.judges.map((j) => JSON.stringify(j.assignedTeamIds ?? [])),
            db.judges.map((j) => j.isActive !== false),
            db.judges.map((j) => j.avatarUrl ?? null),
            db.judges.map((j) => j.createdAt || new Date().toISOString()),
            db.judges.map((j) => j.updatedAt ?? null),
          ],
        );
      }
    }

    if (hasSubjCriteriaTable) {
      const flatSubjCriteria = Object.entries(db.subjectCriteria ?? {}).flatMap(
        ([subjectCode, list]) =>
          list.map((c) => ({ ...c, subjectCode: subjectCode.trim().toUpperCase() })),
      );
      const validIds = flatSubjCriteria.map((c) => c.id);
      await client.query(
        'DELETE FROM public.subject_evaluation_criteria WHERE NOT (id = ANY($1::text[]))',
        [validIds],
      );
      if (flatSubjCriteria.length > 0) {
        await client.query(
          `INSERT INTO public.subject_evaluation_criteria (
             id, subject_code, name, description, max_marks, weightage, sort_order, is_active, config_version
           )
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::integer[], $6::numeric[], $7::integer[], $8::boolean[], $9::integer[])
           ON CONFLICT (id) DO UPDATE SET
             subject_code = EXCLUDED.subject_code,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             max_marks = EXCLUDED.max_marks,
             weightage = EXCLUDED.weightage,
             sort_order = EXCLUDED.sort_order,
             is_active = EXCLUDED.is_active,
             config_version = EXCLUDED.config_version,
             updated_at = now()`,
          [
            flatSubjCriteria.map((c) => c.id),
            flatSubjCriteria.map((c) => c.subjectCode!),
            flatSubjCriteria.map((c) => c.name),
            flatSubjCriteria.map((c) => c.description ?? ''),
            flatSubjCriteria.map((c) => c.maxMarks),
            flatSubjCriteria.map((c) => Number(c.weightage ?? 1)),
            flatSubjCriteria.map((c) => c.sortOrder),
            flatSubjCriteria.map((c) => c.isActive !== false),
            flatSubjCriteria.map((c) => Number(c.configVersion || 1)),
          ],
        );
      }
    }

    if (db.criteria.length > 0) {
      if (hasTeamAcademicCols) {
        await client.query(
          `INSERT INTO public.evaluation_criteria (id, name, description, max_marks, weightage, sort_order, is_active, config_version)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::integer[], $5::numeric[], $6::integer[], $7::boolean[], $8::integer[])
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             max_marks = EXCLUDED.max_marks,
             weightage = EXCLUDED.weightage,
             sort_order = EXCLUDED.sort_order,
             is_active = EXCLUDED.is_active,
             config_version = EXCLUDED.config_version`,
          [
            db.criteria.map((c) => c.id),
            db.criteria.map((c) => c.name),
            db.criteria.map((c) => c.description),
            db.criteria.map((c) => c.maxMarks),
            db.criteria.map((c) => Number(c.weightage ?? 1)),
            db.criteria.map((c) => c.sortOrder),
            db.criteria.map((c) => c.isActive !== false),
            db.criteria.map((c) => Number(c.configVersion || 1)),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO public.evaluation_criteria (id, name, description, max_marks, sort_order, is_active, config_version)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::integer[], $5::integer[], $6::boolean[], $7::integer[])
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             max_marks = EXCLUDED.max_marks,
             sort_order = EXCLUDED.sort_order,
             is_active = EXCLUDED.is_active,
             config_version = EXCLUDED.config_version`,
          [
            db.criteria.map((c) => c.id),
            db.criteria.map((c) => c.name),
            db.criteria.map((c) => c.description),
            db.criteria.map((c) => c.maxMarks),
            db.criteria.map((c) => c.sortOrder),
            db.criteria.map((c) => c.isActive !== false),
            db.criteria.map((c) => Number(c.configVersion || 1)),
          ],
        );
      }
    }

    if (db.evaluations.length > 0) {
      if (hasTeamAcademicCols) {
        await client.query(
          `INSERT INTO public.evaluations (
             id, team_id, judge_id, subject_code, evaluation_round, criteria_version, criteria_snapshot,
             status, scores, total_score, max_total, percentage, weighted_used, comments, suggestions,
             created_at, updated_at, submitted_at, reopened_at, reopened_by, reopened_reason,
             revision_count, history
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::integer[], $7::jsonb[],
             $8::text[], $9::jsonb[], $10::numeric[], $11::numeric[], $12::numeric[], $13::boolean[], $14::text[], $15::text[],
             $16::timestamptz[], $17::timestamptz[], $18::timestamptz[], $19::timestamptz[], $20::text[], $21::text[],
             $22::integer[], $23::jsonb[]
           )
           ON CONFLICT (id) DO UPDATE SET
             team_id = EXCLUDED.team_id,
             judge_id = EXCLUDED.judge_id,
             subject_code = EXCLUDED.subject_code,
             evaluation_round = EXCLUDED.evaluation_round,
             criteria_version = EXCLUDED.criteria_version,
             criteria_snapshot = EXCLUDED.criteria_snapshot,
             status = EXCLUDED.status,
             scores = EXCLUDED.scores,
             total_score = EXCLUDED.total_score,
             max_total = EXCLUDED.max_total,
             percentage = EXCLUDED.percentage,
             weighted_used = EXCLUDED.weighted_used,
             comments = EXCLUDED.comments,
             suggestions = EXCLUDED.suggestions,
             updated_at = EXCLUDED.updated_at,
             submitted_at = EXCLUDED.submitted_at,
             reopened_at = EXCLUDED.reopened_at,
             reopened_by = EXCLUDED.reopened_by,
             reopened_reason = EXCLUDED.reopened_reason,
             revision_count = EXCLUDED.revision_count,
             history = EXCLUDED.history`,
          [
            db.evaluations.map((e) => e.id),
            db.evaluations.map((e) => e.teamId),
            db.evaluations.map((e) => e.judgeId),
            db.evaluations.map((e) => e.subjectCode ?? null),
            db.evaluations.map((e) => e.evaluationRound ?? 'Final Evaluation Round'),
            db.evaluations.map((e) => Number(e.criteriaVersion || 1)),
            db.evaluations.map((e) => JSON.stringify(e.criteriaSnapshot ?? [])),
            db.evaluations.map((e) => e.status ?? 'submitted'),
            db.evaluations.map((e) => JSON.stringify(e.scores ?? {})),
            db.evaluations.map((e) => e.totalScore),
            db.evaluations.map((e) => e.maxTotal),
            db.evaluations.map((e) =>
              typeof e.percentage === 'number'
                ? e.percentage
                : e.maxTotal > 0
                  ? Number(((e.totalScore / e.maxTotal) * 100).toFixed(2))
                  : 0,
            ),
            db.evaluations.map((e) => Boolean(e.weightedUsed)),
            db.evaluations.map((e) => e.comments ?? ''),
            db.evaluations.map((e) => e.suggestions ?? ''),
            db.evaluations.map((e) => e.createdAt || e.updatedAt || new Date().toISOString()),
            db.evaluations.map((e) => e.updatedAt || new Date().toISOString()),
            db.evaluations.map((e) => e.submittedAt ?? null),
            db.evaluations.map((e) => e.reopenedAt ?? null),
            db.evaluations.map((e) => e.reopenedBy ?? null),
            db.evaluations.map((e) => e.reopenedReason ?? null),
            db.evaluations.map((e) => Number(e.revisionCount || 1)),
            db.evaluations.map((e) => JSON.stringify(e.history ?? [])),
          ],
        );
      } else {
        await client.query(
          `INSERT INTO public.evaluations (
             id, team_id, judge_id, evaluation_round, criteria_version, criteria_snapshot,
             status, scores, total_score, max_total, percentage, comments, suggestions,
             created_at, updated_at, submitted_at, reopened_at, reopened_by, reopened_reason,
             revision_count, history
           )
           SELECT * FROM unnest(
             $1::text[], $2::text[], $3::text[], $4::text[], $5::integer[], $6::jsonb[],
             $7::text[], $8::jsonb[], $9::numeric[], $10::numeric[], $11::numeric[], $12::text[], $13::text[],
             $14::timestamptz[], $15::timestamptz[], $16::timestamptz[], $17::timestamptz[], $18::text[], $19::text[],
             $20::integer[], $21::jsonb[]
           )
           ON CONFLICT (id) DO UPDATE SET
             team_id = EXCLUDED.team_id,
             judge_id = EXCLUDED.judge_id,
             evaluation_round = EXCLUDED.evaluation_round,
             criteria_version = EXCLUDED.criteria_version,
             criteria_snapshot = EXCLUDED.criteria_snapshot,
             status = EXCLUDED.status,
             scores = EXCLUDED.scores,
             total_score = EXCLUDED.total_score,
             max_total = EXCLUDED.max_total,
             percentage = EXCLUDED.percentage,
             comments = EXCLUDED.comments,
             suggestions = EXCLUDED.suggestions,
             updated_at = EXCLUDED.updated_at,
             submitted_at = EXCLUDED.submitted_at,
             reopened_at = EXCLUDED.reopened_at,
             reopened_by = EXCLUDED.reopened_by,
             reopened_reason = EXCLUDED.reopened_reason,
             revision_count = EXCLUDED.revision_count,
             history = EXCLUDED.history`,
          [
            db.evaluations.map((e) => e.id),
            db.evaluations.map((e) => e.teamId),
            db.evaluations.map((e) => e.judgeId),
            db.evaluations.map((e) => e.evaluationRound ?? 'Final Evaluation Round'),
            db.evaluations.map((e) => Number(e.criteriaVersion || 1)),
            db.evaluations.map((e) => JSON.stringify(e.criteriaSnapshot ?? [])),
            db.evaluations.map((e) => e.status ?? 'submitted'),
            db.evaluations.map((e) => JSON.stringify(e.scores ?? {})),
            db.evaluations.map((e) => e.totalScore),
            db.evaluations.map((e) => e.maxTotal),
            db.evaluations.map((e) =>
              typeof e.percentage === 'number'
                ? e.percentage
                : e.maxTotal > 0
                  ? Number(((e.totalScore / e.maxTotal) * 100).toFixed(2))
                  : 0,
            ),
            db.evaluations.map((e) => e.comments ?? ''),
            db.evaluations.map((e) => e.suggestions ?? ''),
            db.evaluations.map((e) => e.createdAt || e.updatedAt || new Date().toISOString()),
            db.evaluations.map((e) => e.updatedAt || new Date().toISOString()),
            db.evaluations.map((e) => e.submittedAt ?? null),
            db.evaluations.map((e) => e.reopenedAt ?? null),
            db.evaluations.map((e) => e.reopenedBy ?? null),
            db.evaluations.map((e) => e.reopenedReason ?? null),
            db.evaluations.map((e) => Number(e.revisionCount || 1)),
            db.evaluations.map((e) => JSON.stringify(e.history ?? [])),
          ],
        );
      }
    }

    if ((db.activationTokens ?? []).length > 0) {
      const toks = db.activationTokens!;
      await client.query(
        `INSERT INTO public.activation_tokens (id, user_id, email, team_id, token_hash, kind, expires_at, used_at, created_at)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::timestamptz[], $8::timestamptz[], $9::timestamptz[])
         ON CONFLICT (id) DO UPDATE SET
           user_id = EXCLUDED.user_id,
           email = EXCLUDED.email,
           team_id = EXCLUDED.team_id,
           token_hash = EXCLUDED.token_hash,
           kind = EXCLUDED.kind,
           expires_at = EXCLUDED.expires_at,
           used_at = EXCLUDED.used_at`,
        [
          toks.map((t) => t.id),
          toks.map((t) => t.userId),
          toks.map((t) => t.email),
          toks.map((t) => t.teamId ?? null),
          toks.map((t) => t.tokenHash),
          toks.map((t) => t.kind),
          toks.map((t) => t.expiresAt),
          toks.map((t) => t.usedAt ?? null),
          toks.map((t) => t.createdAt || new Date().toISOString()),
        ],
      );
    }

    if ((db.verificationChallenges ?? []).length > 0) {
      const chs = db.verificationChallenges!;
      await client.query(
        `INSERT INTO public.verification_challenges (
           id, email, role, purpose, registration_id, team_id,
           code_hash, verified_token_hash, attempts, resend_count,
           last_sent_at, expires_at, verified_at, used_at, revoked_reason, created_at
         )
         SELECT * FROM unnest(
           $1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[],
           $7::text[], $8::text[], $9::integer[], $10::integer[],
           $11::timestamptz[], $12::timestamptz[], $13::timestamptz[], $14::timestamptz[], $15::text[], $16::timestamptz[]
         )
         ON CONFLICT (id) DO UPDATE SET
           email = EXCLUDED.email,
           role = EXCLUDED.role,
           purpose = EXCLUDED.purpose,
           registration_id = EXCLUDED.registration_id,
           team_id = EXCLUDED.team_id,
           code_hash = EXCLUDED.code_hash,
           verified_token_hash = EXCLUDED.verified_token_hash,
           attempts = EXCLUDED.attempts,
           resend_count = EXCLUDED.resend_count,
           last_sent_at = EXCLUDED.last_sent_at,
           expires_at = EXCLUDED.expires_at,
           verified_at = EXCLUDED.verified_at,
           used_at = EXCLUDED.used_at,
           revoked_reason = EXCLUDED.revoked_reason`,
        [
          chs.map((c) => c.id),
          chs.map((c) => c.email),
          chs.map((c) => c.role),
          chs.map((c) => c.purpose),
          chs.map((c) => c.registrationId ?? null),
          chs.map((c) => c.teamId ?? null),
          chs.map((c) => c.codeHash),
          chs.map((c) => c.verifiedTokenHash ?? null),
          chs.map((c) => c.attempts),
          chs.map((c) => c.resendCount),
          chs.map((c) => c.lastSentAt),
          chs.map((c) => c.expiresAt),
          chs.map((c) => c.verifiedAt ?? null),
          chs.map((c) => c.usedAt ?? null),
          chs.map((c) => c.revokedReason ?? null),
          chs.map((c) => c.createdAt || new Date().toISOString()),
        ],
      );
    }

    // Sync normalized public.room_judge_assignments table if migration has been applied
    const rjaExistsRes = await client.query<{ exists: boolean }>(
      `SELECT to_regclass('public.room_judge_assignments') IS NOT NULL AS exists`,
    );
    if (rjaExistsRes.rows[0]?.exists) {
      const assignmentRows: Array<{
        id: string;
        roomId: string | null;
        roomNo: string;
        judgeId: string;
        assignedAt: string;
      }> = [];
      const seenPairs = new Set<string>();
      const roomByUpperNo = new Map(
        db.rooms.map((r) => [resolveCanonicalRoomNo(r.roomNo, db.rooms).toUpperCase(), r]),
      );
      for (const j of db.judges) {
        const canonicalRooms = normalizeAssignedRooms(j.assignedRooms ?? [], db.rooms);
        for (const rNo of canonicalRooms) {
          const upperNo = rNo.toUpperCase();
          const key = `${upperNo}:${j.id}`;
          if (seenPairs.has(key)) continue;
          seenPairs.add(key);
          const roomObj = roomByUpperNo.get(upperNo);
          assignmentRows.push({
            id: `rja_${upperNo}_${j.id}`,
            roomId: roomObj?.id ?? null,
            roomNo: upperNo,
            judgeId: j.id,
            assignedAt: j.updatedAt || j.createdAt || new Date().toISOString(),
          });
        }
      }

      const validAssignmentIds = assignmentRows.map((a) => a.id);
      await client.query(
        'DELETE FROM public.room_judge_assignments WHERE NOT (id = ANY($1::text[]))',
        [validAssignmentIds],
      );
      if (assignmentRows.length > 0) {
        await client.query(
          `INSERT INTO public.room_judge_assignments (id, room_id, room_no, judge_id, source, assigned_at)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::timestamptz[])
           ON CONFLICT (upper(room_no), judge_id) DO UPDATE SET
             room_id = EXCLUDED.room_id,
             room_no = EXCLUDED.room_no,
             assigned_at = EXCLUDED.assigned_at`,
          [
            assignmentRows.map((a) => a.id),
            assignmentRows.map((a) => a.roomId),
            assignmentRows.map((a) => a.roomNo),
            assignmentRows.map((a) => a.judgeId),
            assignmentRows.map(() => 'manual'),
            assignmentRows.map((a) => a.assignedAt),
          ],
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function ensureDbLoaded(forceRefresh = false): Promise<ExpoDatabase> {
  if (isMemoryTestMode()) {
    if (!dbState) {
      dbState = ensureDbShape(createSeedDatabase());
      const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      const envAdminPassword = process.env.ADMIN_PASSWORD;
      if (envAdminEmail && envAdminPassword && envAdminPassword.length >= 8) {
        const adminUser = dbState.users.find(
          (u) => !u.isDemo && u.role === 'admin' && u.email.toLowerCase() === envAdminEmail,
        );
        if (adminUser && !adminUser.authUserId) {
          adminUser.authUserId = await seedTestSupabaseUser({
            email: adminUser.email,
            password: envAdminPassword,
            fullName: adminUser.fullName,
            appUserId: adminUser.id,
          });
          adminUser.authProvider = 'supabase';
          adminUser.passwordHash = '__SUPABASE_AUTH__';
        }
      }
      const previewRosterPassword = process.env.INNOVNEXUS_PREVIEW_PASSWORD;
      if (
        process.env.INNOVNEXUS_SEED_ROSTER === '1' &&
        previewRosterPassword &&
        previewRosterPassword.length >= 6
      ) {
        for (const u of dbState.users) {
          if (!u.isDemo && u.role !== 'admin' && !u.authUserId) {
            u.authUserId = await seedTestSupabaseUser({
              email: u.email,
              password: previewRosterPassword,
              fullName: u.fullName,
              appUserId: u.id,
            });
            u.authProvider = 'supabase';
            u.passwordHash = '__SUPABASE_AUTH__';
          }
        }
      }
    }
    return dbState;
  }

  // Wait for any in-flight save before loading fresh Postgres state
  await saveChain;

  const isFresh = dbState !== null && Date.now() - lastFetchedAt < MICRO_CACHE_TTL_MS;
  if (dbState && (!forceRefresh || isFresh)) {
    return dbState;
  }

  if (inflightFetch) {
    return inflightFetch;
  }

  inflightFetch = fetchDatabaseFromPostgres()
    .then((loaded) => {
      dbState = loaded;
      lastFetchedAt = Date.now();
      return loaded;
    })
    .finally(() => {
      inflightFetch = null;
    });

  return inflightFetch;
}

export async function runDbMutation<T>(fn: (db: ExpoDatabase) => Promise<T> | T): Promise<T> {
  const activeDb = mutationContext.getStore();
  if (activeDb) {
    return fn(activeDb);
  }
  const run = mutationQueue.then(async () => {
    if (!isMemoryTestMode()) {
      lastFetchedAt = 0;
    }
    const db = await ensureDbLoaded(true);
    return mutationContext.run(db, () => fn(db));
  });
  mutationQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function getDb(): ExpoDatabase {
  const activeDb = mutationContext.getStore();
  if (activeDb) {
    return activeDb;
  }
  if (!dbState) {
    if (isMemoryTestMode()) {
      dbState = ensureDbShape(createSeedDatabase());
      return dbState;
    }
    throw new Error('Database has not been initialized. Ensure ensureDbLoaded() middleware runs first.');
  }
  return dbState;
}

export function saveDb(): Promise<void> {
  const activeDb = mutationContext.getStore() ?? dbState;
  if (!activeDb) return Promise.resolve();
  if (isMemoryTestMode()) return Promise.resolve();

  const snapshot = activeDb;
  const run = saveChain
    .then(() => persistDatabaseToPostgres(snapshot))
    .then(() => {
      lastFetchedAt = Date.now();
    })
    .catch((err) => {
      lastFetchedAt = 0;
      throw err;
    });
  saveChain = run.catch(() => {});
  return run;
}

export function resolveAppUserByAuthId(authUserId: string): User | null {
  if (!dbState || !authUserId) return null;
  return (
    dbState.users.find(
      (u) => !u.isDemo && u.authUserId === authUserId,
    ) ?? null
  );
}

export function isAccountRoleOperational(
  userId: string,
  role: UserRole,
): { ok: boolean; status?: number; error?: string } {
  if (!dbState) {
    return { ok: true };
  }
  const db = dbState;
  const user = db.users.find((u) => u.id === userId);
  if (!user || user.isDemo) {
    return { ok: false, status: 401, error: 'Account unavailable or removed.' };
  }
  if (!user.isActive || user.accountStatus === 'disabled' || user.disabledRoles?.includes(role)) {
    return { ok: false, status: 403, error: 'Portal access for this account has been disabled.' };
  }
  if (!userHasRole(user, role)) {
    return { ok: false, status: 403, error: 'Access denied for this role.' };
  }
  const emailLower = user.email.trim().toLowerCase();
  if (role === 'student') {
    const member = db.members.find(
      (m) => m.isLeader && (m.userId === user.id || m.email.toLowerCase() === emailLower),
    );
    const team = member ? db.teams.find((t) => t.id === member.teamId) : undefined;
    if (!member || !team || team.isActive === false) {
      return { ok: false, status: 403, error: 'Assigned student team record is unavailable.' };
    }
    if (team.studentAccessDisabled) {
      return { ok: false, status: 403, error: 'Student portal access has been disabled.' };
    }
  } else if (role === 'volunteer') {
    const vol = (db.volunteers ?? []).find(
      (v) => v.userId === user.id || v.email.toLowerCase() === emailLower,
    );
    if (!vol || !vol.isActive) {
      return { ok: false, status: 403, error: 'Volunteer portal access has been disabled or removed.' };
    }
  } else if (role === 'judge') {
    const judge = db.judges.find(
      (j) => j.userId === user.id || j.email.toLowerCase() === emailLower,
    );
    if (!judge || judge.isActive === false) {
      return { ok: false, status: 403, error: 'Judge portal access has been disabled or removed.' };
    }
  }
  return { ok: true };
}

export function buildPublicSession(
  userId: string,
  preferredRole?: UserRole,
): PublicUserSession | null {
  const db = getDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user || user.isDemo || !user.isActive || user.accountStatus === 'disabled') return null;

  const activeRoles = getUserRoles(user);
  const role: UserRole =
    preferredRole && activeRoles.includes(preferredRole)
      ? preferredRole
      : activeRoles.includes(user.role)
        ? user.role
        : activeRoles[0] ?? user.role;

  if (!userHasRole(user, role)) return null;

  const emailLower = user.email.toLowerCase();
  const member = db.members.find(
    (m) => m.isLeader && (m.userId === user.id || m.email.toLowerCase() === emailLower),
  );
  const volunteer = (db.volunteers ?? []).find(
    (v) => v.userId === user.id || v.email.toLowerCase() === emailLower,
  );
  const judge = db.judges.find(
    (j) => j.userId === user.id || j.email.toLowerCase() === emailLower,
  );

  return {
    id: user.id,
    email: user.email,
    role,
    authorizedRoles: activeRoles,
    fullName: user.fullName,
    phone: user.phone,
    isDemo: false,
    teamId: member?.teamId,
    studentId: member?.id,
    volunteerId: volunteer?.id,
    judgeId: judge?.id,
    assignedRooms: judge?.assignedRooms,
  };
}
