import crypto from 'crypto';
import {
  buildAcademicGroupKey,
  normalizeAcademicConfig,
  resolveAcademicSelection,
} from '../../src/shared/academicConfig.ts';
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
import { resolveCanonicalRoomNo } from '../../src/shared/evaluationUtils.ts';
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
  academicYear?: number;
  semester?: number;
  section: string;
  subject: string;
  subjectCode?: string;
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

    const academicConfig = normalizeAcademicConfig(db.academicConfig);
    const activeRooms = db.rooms.filter((r) => r.isActive !== false);
    const teamById = new Map(db.teams.map((t) => [t.id, t]));
    const existingMemberQrs = new Set(db.members.map((m) => m.qrToken.toUpperCase()));

    const existingExternalIds = new Set(
      db.teams
        .flatMap((t) => [t.teamCode, t.externalTeamId].filter(Boolean) as string[])
        .map((s) => s.trim().toUpperCase()),
    );

    const existingParticipations = new Set<string>();
    const existingEmailToSrn = new Map<string, string>();
    const existingSrnToEmail = new Map<string, string>();
    for (const m of db.members) {
      const parent = teamById.get(m.teamId);
      if (parent && parent.isActive === false) continue;
      const emailKey = normalizeEmail(m.email);
      const srnKey = normalizeSrn(m.studentCode);
      const dept = (parent?.department ?? m.department).trim().toUpperCase();
      const sem = parent?.semester ?? m.semester ?? 0;
      const subj = (parent?.subjectCode || m.subjectCode || parent?.subject || m.subject || '').trim().toUpperCase();
      const groupKey = buildAcademicGroupKey(dept, sem, subj) || `${dept}::${sem}::${subj}`;
      existingParticipations.add(`email:${emailKey}::${groupKey}`);
      existingParticipations.add(`srn:${srnKey}::${groupKey}`);
      if (emailKey && srnKey) {
        if (!existingEmailToSrn.has(emailKey)) existingEmailToSrn.set(emailKey, srnKey);
        if (!existingSrnToEmail.has(srnKey)) existingSrnToEmail.set(srnKey, emailKey);
      }
    }

    const batchExternalIds = new Set<string>();
    const batchParticipations = new Set<string>();
    const batchEmailToSrn = new Map<string, string>();
    const batchSrnToEmail = new Map<string, string>();
    const batchRoomOccupied = new Map<string, number>();
    const batchRoomGroup = new Map<string, string>();

    interface ResolvedDraftMeta {
      dept: string;
      academicYear: number;
      semester: number;
      subjectCode: string;
      subjectName: string;
      offeringId: string;
      section: string;
      className: string;
      roomNo: string;
    }
    const resolvedDrafts: ResolvedDraftMeta[] = [];

    for (const draft of drafts) {
      const extId = draft.externalTeamId?.trim().toUpperCase();
      if (extId) {
        if (existingExternalIds.has(extId) || batchExternalIds.has(extId)) {
          throw new TeamCreationError(`Team ID "${extId}" is already registered.`, 409);
        }
        batchExternalIds.add(extId);
      }

      const acad = resolveAcademicSelection(academicConfig, {
        department: draft.department,
        academicYear: draft.academicYear,
        semester: draft.semester,
        subject: draft.subject,
        subjectCode: draft.subjectCode,
        requireActive: true,
      });
      if (!acad.valid || !acad.semester || !acad.subjectCode || !acad.academicYear || !acad.offering) {
        throw new TeamCreationError(
          acad.error || 'Select a valid Department, Academic Year, Semester, and Subject combination.',
          400,
        );
      }

      const section = normalizeText(draft.section).toUpperCase();
      if (!section) {
        throw new TeamCreationError(`Team "${draft.teamName}" requires a section.`, 400);
      }
      const dept = acad.departmentCode;
      const sem = acad.semester;
      const subjCode = acad.subjectCode;
      const subjName = acad.subjectName ?? subjCode;
      const groupKey = buildAcademicGroupKey(dept, sem, subjCode);
      const canonicalRoom = draft.roomNo ? resolveCanonicalRoomNo(draft.roomNo, activeRooms) : '';

      if (canonicalRoom) {
        const roomObj = activeRooms.find((r) => r.roomNo.trim().toUpperCase() === canonicalRoom);
        if (!roomObj) {
          throw new TeamCreationError(`Room ${canonicalRoom} does not exist or is inactive.`, 404);
        }
        const roomTeams = db.teams.filter(
          (t) =>
            t.isActive !== false &&
            resolveCanonicalRoomNo(t.roomNo, activeRooms).toUpperCase() === canonicalRoom,
        );
        const totalAfter = roomTeams.length + (batchRoomOccupied.get(canonicalRoom) ?? 0) + 1;
        if (totalAfter > roomObj.capacity) {
          throw new TeamCreationError(
            `Room ${canonicalRoom} is at full capacity (${roomObj.capacity}).`,
            409,
          );
        }
        const existingGroup =
          batchRoomGroup.get(canonicalRoom) ??
          (() => {
            const keys = new Set(
              roomTeams
                .map((rt) =>
                  buildAcademicGroupKey(
                    rt.department,
                    rt.semester,
                    rt.subjectCode || rt.subject,
                  ),
                )
                .filter(Boolean),
            );
            return keys.size === 1 ? Array.from(keys)[0] : keys.size > 1 ? '__MIXED__' : null;
          })();

        if (existingGroup && existingGroup !== groupKey) {
          throw new TeamCreationError(
            `Room ${canonicalRoom} already hosts a different academic cohort and cannot mix ${dept} Sem ${sem} ${subjCode}.`,
            409,
          );
        }
        batchRoomOccupied.set(canonicalRoom, (batchRoomOccupied.get(canonicalRoom) ?? 0) + 1);
        batchRoomGroup.set(canonicalRoom, groupKey);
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

        const knownSrn = existingEmailToSrn.get(emailKey) ?? batchEmailToSrn.get(emailKey);
        if (knownSrn && knownSrn !== srnKey) {
          throw new TeamCreationError(
            `Email "${m.email}" is already linked to student ID "${knownSrn}".`,
            409,
          );
        }
        const knownEmail = existingSrnToEmail.get(srnKey) ?? batchSrnToEmail.get(srnKey);
        if (knownEmail && knownEmail !== emailKey) {
          throw new TeamCreationError(
            `Student ID "${m.studentCode}" is already linked to email "${knownEmail}".`,
            409,
          );
        }
        batchEmailToSrn.set(emailKey, srnKey);
        batchSrnToEmail.set(srnKey, emailKey);

        const emailPart = `email:${emailKey}::${groupKey}`;
        const srnPart = `srn:${srnKey}::${groupKey}`;

        if (existingParticipations.has(emailPart) || batchParticipations.has(emailPart)) {
          throw new TeamCreationError(
            `Duplicate participant email "${m.email}" in ${dept} Sem ${sem} (${subjCode}).`,
            409,
          );
        }
        if (existingParticipations.has(srnPart) || batchParticipations.has(srnPart)) {
          throw new TeamCreationError(
            `Duplicate participant SRN "${m.studentCode}" in ${dept} Sem ${sem} (${subjCode}).`,
            409,
          );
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

        batchParticipations.add(emailPart);
        batchParticipations.add(srnPart);
      }

      resolvedDrafts.push({
        dept,
        academicYear: acad.academicYear,
        semester: sem,
        subjectCode: subjCode,
        subjectName: subjName,
        offeringId: acad.offering.id,
        section,
        className: generateClassName(sem, dept, section),
        roomNo: canonicalRoom,
      });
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
      for (let i = drafts.length - 1; i >= 0; i -= 1) {
        const draft = drafts[i];
        const meta = resolvedDrafts[i];
        const teamId = generateId('tm');
        const teamCode = generateUniqueTeamCode(db, draft.externalTeamId);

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
          let qrToken = `INX-STU-${srnKey}`;
          if (existingMemberQrs.has(qrToken.toUpperCase())) {
            qrToken = `INX-STU-${srnKey}-${meta.subjectCode}`;
            if (existingMemberQrs.has(qrToken.toUpperCase())) {
              qrToken = generateOpaqueToken(`INX-STU-${srnKey}`);
            }
          }
          existingMemberQrs.add(qrToken.toUpperCase());

          return {
            id: generateId('st'),
            teamId,
            userId: existingUser?.id,
            studentCode: srnKey,
            fullName: normalizeText(m.fullName),
            email: emailKey,
            phone: normalizePhone(m.phone),
            department: meta.dept,
            academicYear: meta.academicYear,
            semester: meta.semester,
            section: meta.section,
            subject: meta.subjectName,
            subjectCode: meta.subjectCode,
            className: meta.className,
            isLeader: Boolean(m.isLeader),
            qrToken,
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
          department: meta.dept,
          academicYear: meta.academicYear,
          semester: meta.semester,
          section: meta.section,
          subject: meta.subjectName,
          subjectCode: meta.subjectCode,
          academicOfferingId: meta.offeringId,
          academicConfigRequired: false,
          className: meta.className,
          roomNo: meta.roomNo,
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
    academicYear: t.academicYear,
    semester: t.semester,
    section: t.section,
    subject: t.subject,
    subjectCode: t.subjectCode,
    className: t.className,
    roomNo: t.roomNo ?? '',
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

    const groupKey =
      buildAcademicGroupKey(
        team.department,
        team.semester,
        team.subjectCode || team.subject,
      ) || `${team.department}::${team.semester ?? 0}::${team.subject}`;

    const teamMap = new Map(db.teams.map((t) => [t.id, t]));
    const sameSubjectMembers = db.members.filter((m) => {
      const pt = teamMap.get(m.teamId);
      if (pt && pt.isActive === false) return false;
      const k =
        buildAcademicGroupKey(
          pt?.department ?? m.department,
          pt?.semester ?? m.semester,
          pt?.subjectCode || m.subjectCode || pt?.subject || m.subject,
        ) || `${pt?.department ?? m.department}::${pt?.semester ?? m.semester ?? 0}::${pt?.subject ?? m.subject}`;
      return k === groupKey;
    });

    if (sameSubjectMembers.some((m) => normalizeSrn(m.studentCode) === srnKey)) {
      throw new TeamCreationError(`Duplicate participant SRN in this subject: ${draft.studentCode}`, 409);
    }
    if (sameSubjectMembers.some((m) => normalizeEmail(m.email) === emailKey)) {
      throw new TeamCreationError(`Duplicate participant email in this subject: ${draft.email}`, 409);
    }

    const conflictSrn = db.members.find((m) => normalizeEmail(m.email) === emailKey && normalizeSrn(m.studentCode) !== srnKey);
    if (conflictSrn) {
      throw new TeamCreationError(`Email "${draft.email}" is linked to SRN "${conflictSrn.studentCode}".`, 409);
    }
    const conflictEmail = db.members.find((m) => normalizeSrn(m.studentCode) === srnKey && normalizeEmail(m.email) !== emailKey);
    if (conflictEmail) {
      throw new TeamCreationError(`SRN "${draft.studentCode}" is linked to email "${conflictEmail.email}".`, 409);
    }

    let qrToken = `INX-STU-${srnKey}`;
    if (db.members.some((m) => m.qrToken.toUpperCase() === qrToken.toUpperCase())) {
      qrToken = `INX-STU-${srnKey}-${team.subjectCode || team.teamCode}`;
      if (db.members.some((m) => m.qrToken.toUpperCase() === qrToken.toUpperCase())) {
        qrToken = generateOpaqueToken(`INX-STU-${srnKey}`);
      }
    }

    const member: TeamMember = {
      id: generateId('st'),
      teamId: team.id,
      studentCode: srnKey,
      fullName: cleanName,
      email: emailKey,
      phone: normalizePhone(draft.phone ?? ''),
      department: team.department,
      academicYear: team.academicYear,
      semester: team.semester,
      section: team.section,
      subject: team.subject,
      subjectCode: team.subjectCode,
      className: team.className,
      isLeader: false,
      qrToken,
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

    const teamMap = new Map(db.teams.map((t) => [t.id, t]));
    const groupKey =
      buildAcademicGroupKey(
        team.department,
        team.semester,
        team.subjectCode || team.subject,
      ) || `${team.department}::${team.semester ?? 0}::${team.subject}`;

    if (
      db.members.some((m) => {
        if (m.id === member.id || normalizeSrn(m.studentCode) !== nextSrn) return false;
        const pt = teamMap.get(m.teamId);
        const k =
          buildAcademicGroupKey(
            pt?.department ?? m.department,
            pt?.semester ?? m.semester,
            pt?.subjectCode || m.subjectCode || pt?.subject || m.subject,
          ) || `${pt?.department ?? m.department}::${pt?.semester ?? m.semester ?? 0}::${pt?.subject ?? m.subject}`;
        return k === groupKey;
      })
    ) {
      throw new TeamCreationError(`SRN "${nextSrn}" is already registered in this subject.`, 409);
    }
    if (
      db.members.some((m) => {
        if (m.id === member.id || normalizeEmail(m.email) !== nextEmail) return false;
        const pt = teamMap.get(m.teamId);
        const k =
          buildAcademicGroupKey(
            pt?.department ?? m.department,
            pt?.semester ?? m.semester,
            pt?.subjectCode || m.subjectCode || pt?.subject || m.subject,
          ) || `${pt?.department ?? m.department}::${pt?.semester ?? m.semester ?? 0}::${pt?.subject ?? m.subject}`;
        return k === groupKey;
      })
    ) {
      throw new TeamCreationError(`Email "${nextEmail}" is already registered in this subject.`, 409);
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
    if (
      !db.members.some(
        (m) => m.id !== member.id && m.qrToken.toUpperCase() === `INX-STU-${nextSrn}`,
      )
    ) {
      member.qrToken = `INX-STU-${nextSrn}`;
    } else if (
      !db.members.some(
        (m) =>
          m.id !== member.id &&
          m.qrToken.toUpperCase() === `INX-STU-${nextSrn}-${team.subjectCode || team.teamCode}`.toUpperCase(),
      )
    ) {
      member.qrToken = `INX-STU-${nextSrn}-${team.subjectCode || team.teamCode}`;
    }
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
