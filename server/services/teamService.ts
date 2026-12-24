import crypto from 'crypto';
import type {
  ActivationToken,
  ExpoDatabase,
  InvitationDeliveryStatus,
  Team,
  TeamMember,
  User,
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
import { dispatchTransactionalEmail } from '../mailer.ts';
import { saveDb } from '../store.ts';

export const ACTIVATION_TTL_MS = 1000 * 60 * 60 * 48; // 48 hours
export const PASSWORD_RESET_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours

export function ensureDatabaseShape(db: ExpoDatabase): ExpoDatabase {
  if (!Array.isArray(db.activationTokens)) {
    db.activationTokens = [];
  }
  return db;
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

export function issueTokenForUser(
  db: ExpoDatabase,
  user: User,
  kind: 'activation' | 'password_reset',
  teamId?: string,
): string {
  ensureDatabaseShape(db);
  const now = Date.now();

  // Invalidate prior unused tokens of the same kind for this user (prevents duplicate valid invites)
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

export async function dispatchLeaderInvitation(
  db: ExpoDatabase,
  user: User,
  team: Team,
  appOrigin: string,
): Promise<InvitationSummary> {
  if (user.accountStatus === 'active' && user.isActive) {
    user.invitationStatus = 'activated';
    user.invitationError = undefined;
    saveDb();
    return {
      teamId: team.id,
      teamName: team.teamName,
      leaderEmail: user.email,
      status: 'activated',
    };
  }

  const rawToken = issueTokenForUser(db, user, 'activation', team.id);
  const baseOrigin = appOrigin.replace(/\/+$/, '');
  const activationUrl = `${baseOrigin}/activate-account?token=${encodeURIComponent(rawToken)}`;

  const mailRes = await dispatchTransactionalEmail({
    to: user.email,
    subject: `Activate your Innovnexus Student Leader account — ${team.teamName}`,
    text: `Hello ${user.fullName},\n\nYour team "${team.teamName}" (${team.teamCode}) has been registered for the Innovnexus Project Expo.\nAs designated Team Leader, activate your student portal account here:\n${activationUrl}\n\nThis link expires in 48 hours and can only be used once.`,
    html: `<p>Hello ${user.fullName},</p><p>Your team <strong>${team.teamName}</strong> (${team.teamCode}) has been registered for the Innovnexus Project Expo.</p><p>As designated Team Leader, open your secure activation link below to set your password and access the Student Portal:</p><p><a href="${activationUrl}">Activate Student Portal Account</a></p><p>This link expires in 48 hours and is single-use.</p>`,
  });

  if (mailRes.sent) {
    user.invitationStatus = 'sent';
    user.invitedAt = new Date().toISOString();
    user.invitationError = undefined;
  } else if (!mailRes.configured) {
    user.invitationStatus = 'pending';
    user.invitationError = mailRes.error;
  } else {
    user.invitationStatus = 'failed';
    user.invitationError = mailRes.error;
  }

  saveDb();
  return {
    teamId: team.id,
    teamName: team.teamName,
    leaderEmail: user.email,
    status: user.invitationStatus,
    error: user.invitationError,
  };
}

function unassignLeaderRoleOnUserIfOrphaned(db: ExpoDatabase, prevUserId: string, excludingMemberId: string): void {
  const stillLeadsAnotherTeam = db.members.some(
    (m) => m.id !== excludingMemberId && m.isLeader && m.userId === prevUserId,
  );
  if (stillLeadsAnotherTeam) return;

  const user = db.users.find((u) => u.id === prevUserId);
  if (!user || user.role !== 'student') return;

  user.isActive = false;
  user.accountStatus = 'disabled';
  user.invitationStatus = 'disabled';

  ensureDatabaseShape(db);
  const nowIso = new Date().toISOString();
  for (const tok of db.activationTokens!) {
    if (tok.userId === user.id && !tok.usedAt) {
      tok.usedAt = nowIso;
    }
  }
}

export function provisionOrAssociateLeaderUser(
  db: ExpoDatabase,
  leaderMember: TeamMember,
  nowIso: string,
): { user: User; needsInvitation: boolean } {
  const cleanEmail = normalizeEmail(leaderMember.email);
  const existing = db.users.find((u) => u.email.toLowerCase() === cleanEmail);

  if (existing) {
    if (existing.role !== 'student') {
      throw new TeamCreationError(
        `Email "${leaderMember.email}" already belongs to a ${existing.role} account.`,
        409,
      );
    }
    leaderMember.userId = existing.id;
    // If previously disabled by an old team swap, restore to active if already has password or pending
    if (existing.accountStatus === 'disabled') {
      existing.accountStatus = 'pending_activation';
      existing.isActive = false;
      existing.invitationStatus = 'pending';
    }
    const alreadyActive = existing.isActive && existing.accountStatus !== 'pending_activation';
    return { user: existing, needsInvitation: !alreadyActive };
  }

  // Create unactivated account with an unguessable random hash (no shared/default password)
  const userId = generateId('usr');
  const created: User = {
    id: userId,
    email: cleanEmail,
    passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
    role: 'student',
    fullName: leaderMember.fullName,
    phone: leaderMember.phone,
    isDemo: false,
    isActive: false,
    accountStatus: 'pending_activation',
    invitationStatus: 'pending',
    createdAt: nowIso,
  };
  db.users.push(created);
  leaderMember.userId = userId;
  return { user: created, needsInvitation: true };
}

/**
 * Atomic transactional team + participant + leader-only auth provisioning.
 * Validates EVERY team and participant before mutating database collections.
 */
export async function createTeamsWithParticipants(
  db: ExpoDatabase,
  drafts: UnifiedTeamDraft[],
  appOrigin: string,
): Promise<CreateTeamsResult> {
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

  // Phase 1: Complete upfront atomic validation (zero partial writes)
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
        const conflictingNonStudent = db.users.find(
          (u) => u.email.toLowerCase() === emailKey && u.role !== 'student',
        );
        if (conflictingNonStudent) {
          throw new TeamCreationError(
            `Leader email "${m.email}" belongs to an existing ${conflictingNonStudent.role} account.`,
            409,
          );
        }
      }

      batchEmails.add(emailKey);
      batchSrns.add(srnKey);
    }
  }

  // Phase 2: Snapshot rollback copy before in-memory mutation
  const snapshotTeams = [...db.teams];
  const snapshotMembers = [...db.members];
  const snapshotUsers = [...db.users];
  const snapshotTokens = [...db.activationTokens!];

  const createdTeams: Array<Team & { members: TeamMember[] }> = [];
  const leadersToInvite: Array<{ user: User; team: Team; needsInvitation: boolean }> = [];
  const nowIso = new Date().toISOString();

  try {
    // Preserve upload/draft order cleanly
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
        return {
          id: generateId('st'),
          teamId,
          userId: undefined, // Regular members NEVER receive a student portal User link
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
        isSampleData: false,
        createdAt: nowIso,
      };

      const { user, needsInvitation } = provisionOrAssociateLeaderUser(db, leader, nowIso);
      db.teams.unshift(team);
      db.members.push(...newMembers);
      createdTeams.unshift({ ...team, members: newMembers });
      leadersToInvite.unshift({ user, team, needsInvitation });
    }

    saveDb();
  } catch (err) {
    db.teams = snapshotTeams;
    db.members = snapshotMembers;
    db.users = snapshotUsers;
    db.activationTokens = snapshotTokens;
    throw err;
  }

  // Phase 3: Dispatch invitations after atomic persistence (never duplicates teams on mail failure)
  const invitations: InvitationSummary[] = [];
  for (const item of leadersToInvite) {
    if (!item.needsInvitation) {
      invitations.push({
        teamId: item.team.id,
        teamName: item.team.teamName,
        leaderEmail: item.user.email,
        status: 'activated',
      });
    } else {
      const summary = await dispatchLeaderInvitation(db, item.user, item.team, appOrigin);
      invitations.push(summary);
    }
  }

  return {
    teams: createdTeams,
    invitations,
    importedTeams: createdTeams.length,
    importedStudents: createdTeams.reduce((s, t) => s + t.members.length, 0),
  };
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
  db: ExpoDatabase,
  teamId: string,
  newLeaderMemberId: string,
  appOrigin: string,
): Promise<{ team: Team; newLeader: TeamMember; invitation: InvitationSummary }> {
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

  // Check conflicting non-student user before modifying state
  const cleanEmail = normalizeEmail(newLeader.email);
  const existingTargetUser = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
  if (existingTargetUser && existingTargetUser.role !== 'student') {
    throw new TeamCreationError(
      `Cannot assign leader: email "${newLeader.email}" belongs to a ${existingTargetUser.role} account.`,
      409,
    );
  }

  if (prevLeader) {
    const prevUserId = prevLeader.userId;
    prevLeader.isLeader = false;
    prevLeader.userId = undefined;
    if (prevUserId) {
      unassignLeaderRoleOnUserIfOrphaned(db, prevUserId, prevLeader.id);
    }
  }

  newLeader.isLeader = true;
  team.leaderId = newLeader.id;

  const { user } = provisionOrAssociateLeaderUser(db, newLeader, new Date().toISOString());
  saveDb();

  const invitation = await dispatchLeaderInvitation(db, user, team, appOrigin);
  return { team, newLeader, invitation };
}

export function setTeamLeaderPortalAccess(
  db: ExpoDatabase,
  teamId: string,
  enabled: boolean,
): { accountStatus: User['accountStatus']; invitationStatus: User['invitationStatus'] } {
  const team = db.teams.find((t) => t.id === teamId);
  if (!team) throw new TeamCreationError('Team not found.', 404);

  const leader =
    db.members.find((m) => m.id === team.leaderId && m.teamId === team.id) ??
    db.members.find((m) => m.teamId === team.id && m.isLeader);
  if (!leader) throw new TeamCreationError('Team leader record not found.', 404);

  const user =
    (leader.userId ? db.users.find((u) => u.id === leader.userId) : undefined) ??
    db.users.find((u) => u.role === 'student' && u.email.toLowerCase() === leader.email.toLowerCase());
  if (!user) throw new TeamCreationError('No portal account is associated with this leader.', 404);

  if (enabled) {
    // Only restore to active if they already activated previously; otherwise pending activation
    const hasActivatedBefore = user.invitationStatus === 'activated' || (user.isActive && user.accountStatus === 'active');
    user.isActive = hasActivatedBefore;
    user.accountStatus = hasActivatedBefore ? 'active' : 'pending_activation';
    user.invitationStatus = hasActivatedBefore ? 'activated' : 'pending';
  } else {
    user.isActive = false;
    user.accountStatus = 'disabled';
    user.invitationStatus = 'disabled';
  }

  saveDb();
  return {
    accountStatus: user.accountStatus,
    invitationStatus: user.invitationStatus,
  };
}
