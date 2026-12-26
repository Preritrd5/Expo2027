import crypto from 'crypto';
import type {
  ActivationToken,
  ExpoDatabase,
  InvitationDeliveryStatus,
  Team,
  TeamMember,
  User,
  UserAccountStatus,
  UserRole,
} from '../../src/shared/types.ts';
import {
  MAX_TEAM_SIZE,
  generateClassName,
  normalizeEmail,
  normalizePhone,
  normalizeSrn,
  normalizeText,
  type ImportedTeam,
} from '../../src/shared/teamImportSchema.ts';
import { generateId, generateOpaqueToken, hashPassword } from '../auth.ts';
import { ensureDbShape, runDbMutation, saveDb, userHasRole } from '../store.ts';

export const ACTIVATION_TTL_MS = 1000 * 60 * 60 * 48; // 48 hours
export const PASSWORD_RESET_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours

export function ensureDatabaseShape(db: ExpoDatabase): ExpoDatabase {
  return ensureDbShape(db);
}

export function hashActivationToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateUniqueTeamCode(db: ExpoDatabase, preferredExternalId?: string): string {
  const existingCodes = new Set(db.teams.map((t) => t.teamCode.toUpperCase()));
  if (preferredExternalId) {
    const clean = preferredExternalId.trim().toUpperCase();
    if (clean && !existingCodes.has(clean)) {
      return clean;
    }
  }
  let seq = 101 + db.teams.length;
  while (existingCodes.has(`INX-${seq}`)) {
    seq += 1;
  }
  return `INX-${seq}`;
}

export interface UnifiedTeamDraft {
  externalTeamId?: string;
  teamName: string;
  projectTitle: string;
  projectDescription: string;
  department: string;
  semester?: number;
  section: string;
  subject: string;
  className: string;
  roomNo: string;
  members: Array<{
    studentCode: string;
    fullName: string;
    email: string;
    phone: string;
    isLeader: boolean;
  }>;
}

export interface InvitationSummary {
  teamId: string;
  teamName: string;
  leaderEmail: string;
  status: InvitationDeliveryStatus;
  error?: string;
}

export interface CreateTeamsResult {
  teams: Array<Team & { members: TeamMember[] }>;
  invitations: InvitationSummary[];
  importedTeams: number;
  importedStudents: number;
}

export class TeamCreationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function computeRoleAccountStatus(
  db: ExpoDatabase,
  role: 'student' | 'volunteer' | 'judge',
  email: string,
  disabledByRegistration: boolean,
): UserAccountStatus {
  if (disabledByRegistration) return 'disabled';
  const cleanEmail = normalizeEmail(email);

  const user = db.users.find((u) => !u.isDemo && u.email.toLowerCase() === cleanEmail);
  if (user) {
    if (user.accountStatus === 'disabled' || user.disabledRoles?.includes(role)) {
      return 'disabled';
    }
    if (userHasRole(user, role)) {
      return 'activated';
    }
  }
  return 'not_activated';
}

export function revokeUserRoleAuthorization(db: ExpoDatabase, userId: string, role: UserRole): void {
  const user = db.users.find((u) => u.id === userId);
  if (!user) return;
  const disabled = new Set(user.disabledRoles ?? []);
  disabled.add(role);
  user.disabledRoles = Array.from(disabled);

  if (Array.isArray(user.authorizedRoles)) {
    user.authorizedRoles = user.authorizedRoles.filter((r) => r !== role);
  }

  const remaining = new Set<UserRole>(user.authorizedRoles ?? []);
  if (user.role !== role) {
    remaining.add(user.role);
  }
  for (const d of user.disabledRoles) remaining.delete(d);

  if (remaining.size === 0) {
    user.isActive = false;
    user.accountStatus = 'disabled';
    user.invitationStatus = 'disabled';
  }
}

export function restoreUserRoleAuthorization(db: ExpoDatabase, userId: string, role: UserRole): void {
  const user = db.users.find((u) => u.id === userId);
  if (!user) return;
  user.disabledRoles = (user.disabledRoles ?? []).filter((r) => r !== role);
  const roles = new Set(user.authorizedRoles ?? [user.role]);
  roles.add(role);
  user.authorizedRoles = Array.from(roles);
  user.isActive = true;
  user.accountStatus = 'activated';
  user.invitationStatus = 'activated';
}

export function invalidatePendingChallengesFor(
  db: ExpoDatabase,
  email: string,
  role?: UserRole,
  teamId?: string,
  revokedReason = 'Registration eligibility changed during verification. Contact your event administrator.',
): void {
  ensureDatabaseShape(db);
  const cleanEmail = normalizeEmail(email);
  const nowIso = new Date().toISOString();
  for (const c of db.verificationChallenges!) {
    if (c.usedAt) continue;
    const matchEmail = c.email.toLowerCase() === cleanEmail && (!role || c.role === role);
    const matchTeam = teamId && c.teamId === teamId;
    if (matchEmail || matchTeam) {
      c.usedAt = nowIso;
      c.revokedReason = revokedReason;
    }
  }
  for (const claim of db.accountClaims ?? []) {
    if (claim.status !== 'pending') continue;
    const matchEmail = claim.email.toLowerCase() === cleanEmail && (!role || claim.role === role);
    const matchTeam = teamId && claim.teamId === teamId;
    if (matchEmail || matchTeam) {
      claim.status = 'rejected';
      claim.rejectionReason = revokedReason;
      claim.reviewedAt = nowIso;
      if (!claim.usesExistingAccount && claim.userId) {
        db.users = db.users.filter((u) => u.id !== claim.userId || u.isActive);
      }
    }
  }
}

export function issueTokenForUser(
  db: ExpoDatabase,
  user: User,
  kind: 'activation' | 'password_reset',
  teamId?: string,
): string {
  ensureDatabaseShape(db);
  const now = Date.now();

  for (const tok of db.activationTokens!) {
    if (tok.userId === user.id && tok.kind === kind && !tok.usedAt) {
      tok.usedAt = new Date(now).toISOString();
    }
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const ttl = kind === 'activation' ? ACTIVATION_TTL_MS : PASSWORD_RESET_TTL_MS;
  const record: ActivationToken = {
    id: generateId('tok'),
    userId: user.id,
    email: user.email,
    teamId,
    tokenHash: hashActivationToken(rawToken),
    kind,
    expiresAt: new Date(now + ttl).toISOString(),
    createdAt: new Date(now).toISOString(),
  };
  db.activationTokens!.push(record);
  return rawToken;
}

/**
 * Atomic transactional team + participant registration.
 * Creates registration records without dummy passwords or automatic invitation dispatch;
 * the designated team leader completes self-service Sign Up via /student/signup.
 */
export async function createTeamsWithParticipants(
  _db: ExpoDatabase,
  drafts: UnifiedTeamDraft[],
  _appOrigin?: string,
): Promise<CreateTeamsResult> {
  return runDbMutation(async (db) => {
    ensureDatabaseShape(db);
    if (drafts.length === 0) {
      throw new TeamCreationError('No teams provided for registration.', 400);
    }

    const existingExternalIds = new Set(
      db.teams
        .flatMap((t) => [t.teamCode, t.externalTeamId].filter(Boolean) as string[])
        .map((s) => s.trim().toUpperCase()),
    );
    const existingEmails = new Set(db.members.map((m) => normalizeEmail(m.email)));
    const existingSrns = new Set(db.members.map((m) => normalizeSrn(m.studentCode)));

    const batchExternalIds = new Set<string>();
    const batchEmails = new Set<string>();
    const batchSrns = new Set<string>();

    for (const draft of drafts) {
      const extId = draft.externalTeamId?.trim().toUpperCase();
      if (extId) {
        if (existingExternalIds.has(extId) || batchExternalIds.has(extId)) {
          throw new TeamCreationError(`Team ID "${extId}" is already registered.`, 409);
        }
        batchExternalIds.add(extId);
      }

      if (draft.members.length < 1 || draft.members.length > MAX_TEAM_SIZE) {
        throw new TeamCreationError(
          `Team "${draft.teamName}" must have between 1 and ${MAX_TEAM_SIZE} participants.`,
          400,
        );
      }

      const leaders = draft.members.filter((m) => m.isLeader);
      if (leaders.length !== 1) {
        throw new TeamCreationError(
          `Team "${draft.teamName}" must have exactly one designated Leader.`,
          400,
        );
      }

      for (const m of draft.members) {
        const emailKey = normalizeEmail(m.email);
        const srnKey = normalizeSrn(m.studentCode);

        if (existingEmails.has(emailKey) || batchEmails.has(emailKey)) {
          throw new TeamCreationError(`Duplicate participant email: ${m.email}`, 409);
        }
        if (existingSrns.has(srnKey) || batchSrns.has(srnKey)) {
          throw new TeamCreationError(`Duplicate participant SRN: ${m.studentCode}`, 409);
        }

        if (m.isLeader) {
          const conflictingDemoOrAdmin = db.users.find(
            (u) => !u.isDemo && u.email.toLowerCase() === emailKey && u.role === 'admin',
          );
          if (conflictingDemoOrAdmin) {
            throw new TeamCreationError(
              `Leader email "${m.email}" belongs to an administrator account.`,
              409,
            );
          }
        }

        batchEmails.add(emailKey);
        batchSrns.add(srnKey);
      }
    }

    const snapshotTeams = [...db.teams];
    const snapshotMembers = [...db.members];
    const snapshotUsers = db.users.map((u) => ({
      ...u,
      authorizedRoles: u.authorizedRoles ? [...u.authorizedRoles] : undefined,
      disabledRoles: u.disabledRoles ? [...u.disabledRoles] : undefined,
    }));

    const createdTeams: Array<Team & { members: TeamMember[] }> = [];
    const invitations: InvitationSummary[] = [];
    const nowIso = new Date().toISOString();

    try {
      for (const draft of [...drafts].reverse()) {
        const teamId = generateId('tm');
        const teamCode = generateUniqueTeamCode(db, draft.externalTeamId);
        const dept = normalizeText(draft.department).toUpperCase();
        const section = normalizeText(draft.section).toUpperCase();
        const subject = normalizeText(draft.subject) || 'Project Expo';
        const className =
          normalizeText(draft.className) ||
          (draft.semester ? generateClassName(draft.semester, dept, section) : 'Final Year');

        const newMembers: TeamMember[] = draft.members.map((m) => {
          const srnKey = normalizeSrn(m.studentCode);
          const emailKey = normalizeEmail(m.email);
          const existingUser = m.isLeader
            ? db.users.find(
                (u) =>
                  !u.isDemo &&
                  u.email.toLowerCase() === emailKey &&
                  u.role !== 'admin' &&
                  (userHasRole(u, 'student') || Boolean(u.disabledRoles?.includes('student'))),
              )
            : undefined;
          if (existingUser) {
            restoreUserRoleAuthorization(db, existingUser.id, 'student');
          }
          return {
            id: generateId('st'),
            teamId,
            userId: existingUser?.id,
            studentCode: srnKey,
            fullName: normalizeText(m.fullName),
            email: emailKey,
            phone: normalizePhone(m.phone),
            department: dept,
            section,
            subject,
            className,
            isLeader: Boolean(m.isLeader),
            qrToken: `INX-STU-${srnKey}`,
            present: false,
          };
        });

        const leader = newMembers.find((m) => m.isLeader)!;
        const team: Team = {
          id: teamId,
          teamCode,
          ...(draft.externalTeamId
            ? { externalTeamId: draft.externalTeamId.trim().toUpperCase() }
            : {}),
          teamName: normalizeText(draft.teamName),
          projectTitle: normalizeText(draft.projectTitle),
          projectDescription: normalizeText(draft.projectDescription),
          department: dept,
          ...(typeof draft.semester === 'number' ? { semester: draft.semester } : {}),
          section,
          subject,
          className,
          roomNo: normalizeText(draft.roomNo).toUpperCase(),
          leaderId: leader.id,
          qrToken: generateOpaqueToken(`INX-TEAM-${teamCode}`),
          certificateApproved: false,
          studentAccessDisabled: false,
          isActive: true,
          isSampleData: false,
          createdAt: nowIso,
        };

        db.teams.unshift(team);
        db.members.push(...newMembers);
        createdTeams.unshift({ ...team, members: newMembers });
        invitations.unshift({
          teamId: team.id,
          teamName: team.teamName,
          leaderEmail: leader.email,
          status: leader.userId ? 'activated' : 'pending',
        });
      }

      await saveDb();
    } catch (err) {
      db.teams = snapshotTeams;
      db.members = snapshotMembers;
      db.users = snapshotUsers;
      throw err;
    }

    return {
      teams: createdTeams,
      invitations,
      importedTeams: createdTeams.length,
      importedStudents: createdTeams.reduce((s, t) => s + t.members.length, 0),
    };
  });
}

export function importedTeamsToDrafts(teams: ImportedTeam[]): UnifiedTeamDraft[] {
  return teams.map((t) => ({
    externalTeamId: t.externalTeamId,
    teamName: t.teamName,
    projectTitle: t.projectTitle,
    projectDescription: t.projectSummary ?? '',
    department: t.department,
    semester: t.semester,
    section: t.section,
    subject: t.subject,
    className: t.className,
    roomNo: '',
    members: t.members.map((m) => ({
      studentCode: m.srn,
      fullName: m.fullName,
      email: m.email,
      phone: m.phone,
      isLeader: m.isLeader,
    })),
  }));
}

export async function replaceTeamLeader(
  _db: ExpoDatabase,
  teamId: string,
  newLeaderMemberId: string,
  _appOrigin?: string,
): Promise<{ team: Team; newLeader: TeamMember; invitation: InvitationSummary }> {
  return runDbMutation(async (db) => {
    ensureDatabaseShape(db);
    const team = db.teams.find((t) => t.id === teamId);
    if (!team) {
      throw new TeamCreationError('Team not found.', 404);
    }
    const teamMembers = db.members.filter((m) => m.teamId === team.id);
    const newLeader = teamMembers.find((m) => m.id === newLeaderMemberId);
    if (!newLeader) {
      throw new TeamCreationError('Selected participant does not belong to this team.', 400);
    }
    if (newLeader.isLeader && team.leaderId === newLeader.id) {
      throw new TeamCreationError(`${newLeader.fullName} is already the designated team leader.`, 400);
    }

    const prevLeader = teamMembers.find((m) => m.isLeader);
    const cleanEmail = normalizeEmail(newLeader.email);
    const adminConflict = db.users.find(
      (u) => !u.isDemo && u.email.toLowerCase() === cleanEmail && u.role === 'admin',
    );
    if (adminConflict) {
      throw new TeamCreationError(
        `Cannot assign leader: email "${newLeader.email}" belongs to an administrator account.`,
        409,
      );
    }

    if (prevLeader) {
      const prevUserId = prevLeader.userId;
      prevLeader.isLeader = false;
      prevLeader.userId = undefined;
      invalidatePendingChallengesFor(db, prevLeader.email, 'student', team.id);
      if (prevUserId) {
        const stillLeadsAnotherTeam = db.members.some(
          (m) => m.id !== prevLeader.id && m.isLeader && m.userId === prevUserId,
        );
        if (!stillLeadsAnotherTeam) {
          revokeUserRoleAuthorization(db, prevUserId, 'student');
        }
      }
    }

    newLeader.isLeader = true;
    team.leaderId = newLeader.id;

    const existingStudentUser = db.users.find(
      (u) =>
        !u.isDemo &&
        u.email.toLowerCase() === cleanEmail &&
        u.role !== 'admin' &&
        (userHasRole(u, 'student') || Boolean(u.disabledRoles?.includes('student'))),
    );
    if (existingStudentUser) {
      if (!team.studentAccessDisabled) {
        restoreUserRoleAuthorization(db, existingStudentUser.id, 'student');
      }
      newLeader.userId = existingStudentUser.id;
    }

    await saveDb();

    return {
      team,
      newLeader,
      invitation: {
        teamId: team.id,
        teamName: team.teamName,
        leaderEmail: newLeader.email,
        status: existingStudentUser ? 'activated' : 'pending',
      },
    };
  });
}

export async function setTeamLeaderPortalAccess(
  _db: ExpoDatabase,
  teamId: string,
  enabled: boolean,
): Promise<{ accountStatus: UserAccountStatus; invitationStatus: InvitationDeliveryStatus }> {
  return runDbMutation(async (db) => {
    ensureDatabaseShape(db);
    const team = db.teams.find((t) => t.id === teamId);
    if (!team) throw new TeamCreationError('Team not found.', 404);

    const leader =
      db.members.find((m) => m.id === team.leaderId && m.teamId === team.id) ??
      db.members.find((m) => m.teamId === team.id && m.isLeader);
    if (!leader) throw new TeamCreationError('Team leader record not found.', 404);

    team.studentAccessDisabled = !enabled;

    const user =
      (leader.userId ? db.users.find((u) => u.id === leader.userId) : undefined) ??
      db.users.find((u) => !u.isDemo && u.email.toLowerCase() === leader.email.toLowerCase());

    if (user) {
      if (enabled) {
        restoreUserRoleAuthorization(db, user.id, 'student');
        leader.userId = user.id;
      } else {
        revokeUserRoleAuthorization(db, user.id, 'student');
        invalidatePendingChallengesFor(db, leader.email, 'student', team.id);
      }
    } else if (!enabled) {
      invalidatePendingChallengesFor(db, leader.email, 'student', team.id);
    }

    await saveDb();
    const status = computeRoleAccountStatus(db, 'student', leader.email, Boolean(team.studentAccessDisabled));
    return {
      accountStatus: status,
      invitationStatus: status === 'disabled' ? 'disabled' : status === 'activated' ? 'activated' : 'pending',
    };
  });
}

export async function addTeamMemberAtomic(
  _db: ExpoDatabase,
  teamId: string,
  draft: {
    studentCode: string;
    fullName: string;
    email: string;
    phone?: string;
  },
): Promise<TeamMember> {
  return runDbMutation(async (db) => {
    ensureDatabaseShape(db);
    const team = db.teams.find((t) => t.id === teamId && t.isActive !== false);
    if (!team) {
      throw new TeamCreationError('Team not found.', 404);
    }
    const currentMembers = db.members.filter((m) => m.teamId === team.id);
    if (currentMembers.length >= MAX_TEAM_SIZE) {
      throw new TeamCreationError(
        `Team "${team.teamName}" already has the maximum of ${MAX_TEAM_SIZE} participants.`,
        400,
      );
    }

    const srnKey = normalizeSrn(draft.studentCode);
    const emailKey = normalizeEmail(draft.email);
    const cleanName = normalizeText(draft.fullName);
    if (srnKey.length < 2) {
      throw new TeamCreationError('Provide a valid SRN / Student ID.', 400);
    }
    if (cleanName.length < 2) {
      throw new TeamCreationError('Provide participant full name (min 2 characters).', 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailKey)) {
      throw new TeamCreationError('Provide a valid participant email address.', 400);
    }

    if (db.members.some((m) => normalizeSrn(m.studentCode) === srnKey)) {
      throw new TeamCreationError(`Duplicate participant SRN: ${draft.studentCode}`, 409);
    }
    if (db.members.some((m) => normalizeEmail(m.email) === emailKey)) {
      throw new TeamCreationError(`Duplicate participant email: ${draft.email}`, 409);
    }

    const member: TeamMember = {
      id: generateId('st'),
      teamId: team.id,
      studentCode: srnKey,
      fullName: cleanName,
      email: emailKey,
      phone: normalizePhone(draft.phone ?? ''),
      department: team.department,
      section: team.section,
      subject: team.subject,
      className: team.className,
      isLeader: false,
      qrToken: `INX-STU-${srnKey}`,
      present: false,
    };

    db.members.push(member);
    await saveDb();
    return member;
  });
}

export async function updateTeamMemberAtomic(
  _db: ExpoDatabase,
  teamId: string,
  memberId: string,
  patch: {
    studentCode?: string;
    fullName?: string;
    email?: string;
    phone?: string;
  },
): Promise<{ member: TeamMember; previousLeaderUserId?: string }> {
  return runDbMutation(async (db) => {
    ensureDatabaseShape(db);
    const team = db.teams.find((t) => t.id === teamId && t.isActive !== false);
    if (!team) {
      throw new TeamCreationError('Team not found.', 404);
    }
    const member = db.members.find((m) => m.id === memberId && m.teamId === team.id);
    if (!member) {
      throw new TeamCreationError('Participant not found in this team.', 404);
    }

    const nextSrn =
      patch.studentCode !== undefined ? normalizeSrn(patch.studentCode) : member.studentCode;
    const nextEmail =
      patch.email !== undefined ? normalizeEmail(patch.email) : member.email.toLowerCase();
    const nextName =
      patch.fullName !== undefined ? normalizeText(patch.fullName) : member.fullName;
    const nextPhone =
      patch.phone !== undefined ? normalizePhone(patch.phone) : member.phone;

    if (nextSrn.length < 2) {
      throw new TeamCreationError('Provide a valid SRN / Student ID.', 400);
    }
    if (nextName.length < 2) {
      throw new TeamCreationError('Participant full name must be at least 2 characters.', 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(nextEmail)) {
      throw new TeamCreationError('Provide a valid email address.', 400);
    }

    if (
      db.members.some((m) => m.id !== member.id && normalizeSrn(m.studentCode) === nextSrn)
    ) {
      throw new TeamCreationError(`SRN "${nextSrn}" is already registered to another participant.`, 409);
    }
    if (
      db.members.some((m) => m.id !== member.id && normalizeEmail(m.email) === nextEmail)
    ) {
      throw new TeamCreationError(`Email "${nextEmail}" is already registered to another participant.`, 409);
    }

    let previousLeaderUserId: string | undefined;
    const emailChanged = nextEmail !== member.email.toLowerCase();
    if (emailChanged && member.isLeader) {
      const adminConflict = db.users.find(
        (u) => !u.isDemo && u.email.toLowerCase() === nextEmail && u.role === 'admin',
      );
      if (adminConflict) {
        throw new TeamCreationError(
          `Leader email "${nextEmail}" belongs to an administrator account.`,
          409,
        );
      }
      if (member.userId) {
        previousLeaderUserId = member.userId;
        const stillLeadsAnother = db.members.some(
          (m) => m.id !== member.id && m.isLeader && m.userId === previousLeaderUserId,
        );
        if (!stillLeadsAnother) {
          revokeUserRoleAuthorization(db, previousLeaderUserId, 'student');
        }
        member.userId = undefined;
      }
      invalidatePendingChallengesFor(db, member.email, 'student', team.id);
      const matchingStudentUser = db.users.find(
        (u) =>
          !u.isDemo &&
          u.email.toLowerCase() === nextEmail &&
          u.role !== 'admin' &&
          (userHasRole(u, 'student') || Boolean(u.disabledRoles?.includes('student'))),
      );
      if (matchingStudentUser) {
        if (!team.studentAccessDisabled) {
          restoreUserRoleAuthorization(db, matchingStudentUser.id, 'student');
        }
        member.userId = matchingStudentUser.id;
      }
    }

    member.studentCode = nextSrn;
    member.qrToken = `INX-STU-${nextSrn}`;
    member.fullName = nextName;
    member.email = nextEmail;
    member.phone = nextPhone;

    await saveDb();
    return { member, previousLeaderUserId };
  });
}

export async function removeTeamMemberAtomic(
  _db: ExpoDatabase,
  teamId: string,
  memberId: string,
): Promise<void> {
  return runDbMutation(async (db) => {
    ensureDatabaseShape(db);
    const team = db.teams.find((t) => t.id === teamId && t.isActive !== false);
    if (!team) {
      throw new TeamCreationError('Team not found.', 404);
    }
    const teamMembers = db.members.filter((m) => m.teamId === team.id);
    const target = teamMembers.find((m) => m.id === memberId);
    if (!target) {
      throw new TeamCreationError('Participant not found in this team.', 404);
    }
    if (target.isLeader) {
      throw new TeamCreationError(
        'Cannot remove the designated Team Leader. Assign a replacement leader first.',
        409,
      );
    }
    if (teamMembers.length <= 1) {
      throw new TeamCreationError('A team must retain at least one registered participant.', 409);
    }
    if (target.present) {
      throw new TeamCreationError(
        'Cannot remove a participant whose attendance has already been recorded.',
        409,
      );
    }

    db.members = db.members.filter((m) => m.id !== target.id);
    await saveDb();
  });
}

export function legacyProvisionUnusedStub(): string {
  return hashPassword(crypto.randomBytes(16).toString('hex'));
}
