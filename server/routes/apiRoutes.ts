import { Router } from 'express';
import { z } from 'zod';
import {
  generateId,
  generateOpaqueToken,
  hashPassword,
  requireAuth,
  requireRole,
  signToken,
  verifyAdminPasscode,
  verifyPassword,
  type AuthedRequest,
} from '../auth.ts';
import { buildPublicSession, getDb, saveDb } from '../store.ts';
import type { UserRole } from '../../src/shared/types.ts';

const router = Router();
const DEMO_ENABLED = process.env.DEMO_MODE !== 'false';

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
    demoEnabled: DEMO_ENABLED,
    adminClaimed: db.meta.adminClaimed,
    passcodeConfigured: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    rooms: db.rooms.map((r) => r.roomNo),
  });
});

router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const session = buildPublicSession(req.auth!.sub);
  if (!session) {
    res.status(401).json({ error: 'Account unavailable' });
    return;
  }
  res.json({ user: session });
});

router.post('/auth/login', (req, res) => {
  const parsed = z
    .object({ email: z.string().email().max(160), password: z.string().min(6).max(128) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === email);
  if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const session = buildPublicSession(user.id)!;
  const token = signToken({ sub: user.id, email: user.email, role: user.role, isDemo: Boolean(user.isDemo) });
  res.json({ token, user: session });
});

router.post('/auth/register', (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120),
    email: z.string().email().max(160),
    password: z.string().min(6).max(128),
    phone: z.string().max(40).optional().default(''),
    role: z.enum(['student', 'volunteer', 'judge']).default('student'),
    roomNo: z.string().max(40).optional().default(''),
    organization: z.string().max(120).optional().default(''),
    specialization: z.string().max(120).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields.' });
    return;
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'This email is already registered.' });
    return;
  }

  const userId = generateId('usr');
  const now = new Date().toISOString();
  db.users.push({
    id: userId,
    email,
    passwordHash: hashPassword(parsed.data.password),
    role: parsed.data.role,
    fullName: parsed.data.fullName.trim(),
    phone: parsed.data.phone.trim(),
    isDemo: false,
    isActive: true,
    createdAt: now,
  });

  if (parsed.data.role === 'student') {
    const match = db.members.find((m) => m.email.toLowerCase() === email && !m.userId);
    if (match) match.userId = userId;
  }

  if (parsed.data.role === 'judge') {
    const cleanRoom = parsed.data.roomNo.trim().toUpperCase();
    const existingJudge = db.judges.find((j) => j.email.toLowerCase() === email);
    if (existingJudge) {
      existingJudge.userId = userId;
      if (cleanRoom && !existingJudge.assignedRooms.includes(cleanRoom)) {
        existingJudge.assignedRooms.push(cleanRoom);
      }
    } else {
      db.judges.push({
        id: generateId('jdg'),
        userId,
        fullName: parsed.data.fullName.trim(),
        email,
        organization: parsed.data.organization.trim() || 'Guest Panel',
        specialization: parsed.data.specialization.trim() || 'Project Evaluation',
        assignedRooms: cleanRoom ? [cleanRoom] : [],
        assignedTeamIds: [],
      });
    }
  }

  saveDb();
  const session = buildPublicSession(userId)!;
  const token = signToken({ sub: userId, email, role: parsed.data.role, isDemo: false });
  res.status(201).json({ token, user: session });
});

router.post('/auth/claim-admin', (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120),
    email: z.string().email().max(160),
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
  res.status(201).json({ token, user: session });
});

router.post('/auth/demo-session', (req, res) => {
  if (!DEMO_ENABLED) {
    res.status(403).json({ error: 'Demo mode disabled.' });
    return;
  }
  const parsed = z.object({ role: z.enum(['admin', 'student', 'volunteer', 'judge']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  const map: Record<UserRole, string> = {
    admin: 'usr_admin',
    student: 'usr_student',
    volunteer: 'usr_volunteer',
    judge: 'usr_judge',
  };
  const db = getDb();
  const user = db.users.find((u) => u.id === map[parsed.data.role]);
  if (!user) {
    res.status(404).json({ error: 'Preview profile not found.' });
    return;
  }
  const session = buildPublicSession(user.id)!;
  const token = signToken({ sub: user.id, email: user.email, role: user.role, isDemo: true });
  res.json({ token, user: session });
});

// ---------------------------------------------------------------------------
// STUDENT PORTAL (independent — sees ONLY own team, edits title/team name)
// ---------------------------------------------------------------------------
router.get('/student/me', requireAuth, requireRole('student', 'admin'), (req: AuthedRequest, res) => {
  const db = getDb();
  const member = db.members.find(
    (m) => m.userId === req.auth!.sub || m.email.toLowerCase() === req.auth!.email.toLowerCase(),
  );
  if (!member) {
    res.json({ team: null, student: null, members: [], certificateSettings: null });
    return;
  }
  const team = db.teams.find((t) => t.id === member.teamId);
  if (!team) {
    res.json({ team: null, student: null, members: [], certificateSettings: null });
    return;
  }
  const members = db.members.filter((m) => m.teamId === team.id);
  const leader = members.find((m) => m.isLeader) ?? members[0];
  const room = db.rooms.find((r) => r.roomNo === team.roomNo) ?? null;

  res.json({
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
    teamName: z.string().min(2).max(100),
    projectTitle: z.string().min(3).max(200),
    projectDescription: z.string().max(1200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid team name and project title.' });
    return;
  }
  const db = getDb();
  const member = db.members.find(
    (m) => m.userId === req.auth!.sub || m.email.toLowerCase() === req.auth!.email.toLowerCase(),
  );
  if (!member) {
    res.status(404).json({ error: 'No team is linked to your email yet.' });
    return;
  }
  const team = db.teams.find((t) => t.id === member.teamId);
  if (!team) {
    res.status(404).json({ error: 'Team not found.' });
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

// ---------------------------------------------------------------------------
// VOLUNTEER PORTAL (scan/photo Team QR or Student QR -> mark teammates present)
// ---------------------------------------------------------------------------
router.post('/volunteer/lookup-team', requireAuth, requireRole('volunteer', 'admin'), (req, res) => {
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
      m.present = parsed.data.present;
      m.markedAt = parsed.data.present ? now : undefined;
      m.markedBy = parsed.data.present ? actor : undefined;
      updated += 1;
    }
  }
  saveDb();
  res.json({ updated, members: db.members.filter((m) => ids.has(m.id)) });
});

router.get('/volunteer/attendance-list', requireAuth, requireRole('volunteer', 'admin'), (_req, res) => {
  const db = getDb();
  const rows = db.members
    .filter((m) => m.present)
    .map((m) => {
      const team = db.teams.find((t) => t.id === m.teamId);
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
  if (!judge) {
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
    teamId: z.string().min(1),
    scores: z.record(z.string(), z.number().min(0).max(100)),
    comments: z.string().max(1200).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid marks payload.' });
    return;
  }
  const db = getDb();
  const judge = db.judges.find(
    (j) => j.userId === req.auth!.sub || j.email.toLowerCase() === req.auth!.email.toLowerCase(),
  );
  if (!judge) {
    res.status(403).json({ error: 'Judge profile not configured.' });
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
    const val = Number(parsed.data.scores[c.id] ?? 0);
    if (Number.isNaN(val) || val < 0 || val > c.maxMarks) {
      res.status(400).json({ error: `${c.name} marks must be between 0 and ${c.maxMarks}.` });
      return;
    }
    cleanScores[c.id] = val;
    totalScore += val;
    maxTotal += c.maxMarks;
  }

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
  const presentStudents = db.members.filter((m) => m.present).length;
  const assignedTeams = db.teams.filter((t) => Boolean(t.roomNo)).length;
  const evaluatedTeamIds = new Set(db.evaluations.map((e) => e.teamId));
  const certificatesApproved = db.teams.filter((t) => t.certificateApproved).length;

  const deptMap = new Map<string, { department: string; teams: number; students: number; present: number }>();
  for (const t of db.teams) {
    const cur = deptMap.get(t.department) ?? { department: t.department, teams: 0, students: 0, present: 0 };
    const tMembers = db.members.filter((m) => m.teamId === t.id);
    cur.teams += 1;
    cur.students += tMembers.length;
    cur.present += tMembers.filter((m) => m.present).length;
    deptMap.set(t.department, cur);
  }

  const roomStats = db.rooms.map((r) => ({
    roomNo: r.roomNo,
    assigned: db.teams.filter((t) => t.roomNo === r.roomNo).length,
    capacity: r.capacity,
  }));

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
      totalVolunteers: db.users.filter((u) => u.role === 'volunteer').length,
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
  const teams = db.teams.map((t) => {
    const members = db.members.filter((m) => m.teamId === t.id);
    const leader = members.find((m) => m.isLeader) ?? members[0];
    const teamEvals = db.evaluations.filter((e) => e.teamId === t.id);
    const avgScore =
      teamEvals.length > 0
        ? Math.round((teamEvals.reduce((s, e) => s + e.totalScore, 0) / teamEvals.length) * 10) / 10
        : null;
    return {
      ...t,
      leaderName: leader?.fullName ?? '',
      members,
      presentCount: members.filter((m) => m.present).length,
      avgScore,
      evalCount: teamEvals.length,
    };
  });
  res.json({ teams });
});

const teamInputSchema = z.object({
  teamName: z.string().min(2).max(120),
  projectTitle: z.string().min(2).max(200),
  projectDescription: z.string().max(1200).optional().default(''),
  department: z.string().min(2).max(40),
  section: z.string().min(1).max(20),
  subject: z.string().min(2).max(100),
  className: z.string().min(2).max(60),
  roomNo: z.string().max(30).optional().default(''),
  members: z
    .array(
      z.object({
        studentCode: z.string().min(2).max(40),
        fullName: z.string().min(2).max(120),
        email: z.string().email().max(160),
        phone: z.string().max(40).optional().default(''),
        isLeader: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(8),
});

router.post('/admin/teams', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = teamInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all team and student fields.' });
    return;
  }
  const db = getDb();
  const teamId = generateId('tm');
  const code = `INX-${101 + db.teams.length + Math.floor(Math.random() * 80)}`;
  const now = new Date().toISOString();

  const existingEmails = new Set(db.members.map((m) => m.email.toLowerCase()));
  const existingCodes = new Set(db.members.map((m) => m.studentCode.toUpperCase()));
  for (const m of parsed.data.members) {
    if (existingEmails.has(m.email.trim().toLowerCase())) {
      res.status(409).json({ error: `Duplicate student email: ${m.email}` });
      return;
    }
    if (existingCodes.has(m.studentCode.trim().toUpperCase())) {
      res.status(409).json({ error: `Duplicate student ID: ${m.studentCode}` });
      return;
    }
  }

  const hasLeader = parsed.data.members.some((m) => m.isLeader);
  const newMembers = parsed.data.members.map((m, idx) => ({
    id: generateId('st'),
    teamId,
    studentCode: m.studentCode.trim().toUpperCase(),
    fullName: m.fullName.trim(),
    email: m.email.trim().toLowerCase(),
    phone: m.phone.trim(),
    department: parsed.data.department.trim().toUpperCase(),
    section: parsed.data.section.trim().toUpperCase(),
    subject: parsed.data.subject.trim(),
    className: parsed.data.className.trim(),
    isLeader: hasLeader ? m.isLeader : idx === 0,
    qrToken: `INX-STU-${m.studentCode.trim().toUpperCase()}`,
    present: false,
  }));
  const leader = newMembers.find((m) => m.isLeader) ?? newMembers[0];
  newMembers.forEach((m) => {
    m.isLeader = m.id === leader.id;
  });

  const team = {
    id: teamId,
    teamCode: code,
    teamName: parsed.data.teamName.trim(),
    projectTitle: parsed.data.projectTitle.trim(),
    projectDescription: parsed.data.projectDescription.trim(),
    department: parsed.data.department.trim().toUpperCase(),
    section: parsed.data.section.trim().toUpperCase(),
    subject: parsed.data.subject.trim(),
    className: parsed.data.className.trim(),
    roomNo: parsed.data.roomNo.trim().toUpperCase(),
    leaderId: leader.id,
    qrToken: generateOpaqueToken(`INX-TEAM-${code}`),
    certificateApproved: false,
    isSampleData: false,
    createdAt: now,
  };
  db.teams.unshift(team);
  db.members.push(...newMembers);
  saveDb();
  res.status(201).json({ team: { ...team, members: newMembers } });
});

router.patch('/admin/teams/:id', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    teamName: z.string().min(2).max(120).optional(),
    projectTitle: z.string().min(2).max(200).optional(),
    projectDescription: z.string().max(1200).optional(),
    department: z.string().min(2).max(40).optional(),
    section: z.string().min(1).max(20).optional(),
    subject: z.string().min(2).max(100).optional(),
    className: z.string().min(2).max(60).optional(),
    roomNo: z.string().max(30).optional(),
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
  const [removed] = db.teams.splice(idx, 1);
  db.members = db.members.filter((m) => m.teamId !== removed.id);
  db.evaluations = db.evaluations.filter((e) => e.teamId !== removed.id);
  saveDb();
  res.json({ ok: true });
});

router.post('/admin/teams/bulk-import', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    rows: z.array(
      z.object({
        teamName: z.string().min(2),
        projectTitle: z.string().min(2),
        department: z.string().min(1),
        section: z.string().default('A'),
        subject: z.string().default('Project Expo'),
        className: z.string().default('Final Year'),
        roomNo: z.string().default(''),
        studentCode: z.string().min(2),
        fullName: z.string().min(2),
        email: z.string().email(),
        phone: z.string().default(''),
        isLeader: z.boolean().default(false),
      }),
    ).min(1).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid Excel rows format.' });
    return;
  }
  const db = getDb();
  const groups = new Map<string, typeof parsed.data.rows>();
  for (const r of parsed.data.rows) {
    const key = r.teamName.trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const existingEmails = new Set(db.members.map((m) => m.email.toLowerCase()));
  const existingCodes = new Set(db.members.map((m) => m.studentCode.toUpperCase()));
  let importedTeams = 0;
  let importedStudents = 0;
  const skipped: string[] = [];
  const now = new Date().toISOString();

  for (const [teamName, rows] of groups.entries()) {
    const dup = rows.find(
      (r) => existingEmails.has(r.email.toLowerCase()) || existingCodes.has(r.studentCode.toUpperCase()),
    );
    if (dup) {
      skipped.push(`${teamName} (duplicate ${dup.studentCode})`);
      continue;
    }
    const teamId = generateId('tm');
    const code = `INX-${Math.floor(200 + Math.random() * 799)}`;
    const first = rows[0];
    const hasLeader = rows.some((r) => r.isLeader);
    const members = rows.map((r, i) => {
      existingEmails.add(r.email.toLowerCase());
      existingCodes.add(r.studentCode.toUpperCase());
      return {
        id: generateId('st'),
        teamId,
        studentCode: r.studentCode.trim().toUpperCase(),
        fullName: r.fullName.trim(),
        email: r.email.trim().toLowerCase(),
        phone: r.phone.trim(),
        department: first.department.trim().toUpperCase(),
        section: first.section.trim().toUpperCase(),
        subject: first.subject.trim(),
        className: first.className.trim(),
        isLeader: hasLeader ? r.isLeader : i === 0,
        qrToken: `INX-STU-${r.studentCode.trim().toUpperCase()}`,
        present: false,
      };
    });
    const leader = members.find((m) => m.isLeader) ?? members[0];
    db.teams.unshift({
      id: teamId,
      teamCode: code,
      teamName,
      projectTitle: first.projectTitle.trim(),
      projectDescription: '',
      department: first.department.trim().toUpperCase(),
      section: first.section.trim().toUpperCase(),
      subject: first.subject.trim(),
      className: first.className.trim(),
      roomNo: first.roomNo.trim().toUpperCase(),
      leaderId: leader.id,
      qrToken: `INX-TEAM-${code}`,
      certificateApproved: false,
      isSampleData: false,
      createdAt: now,
    });
    db.members.push(...members);
    importedTeams += 1;
    importedStudents += members.length;
  }
  saveDb();
  res.status(201).json({ importedTeams, importedStudents, skipped });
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
      roomNo: z.string().min(1).max(24),
      building: z.string().min(1).max(80),
      floor: z.string().min(1).max(40),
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

// Admin Judges, Criteria, Evaluations & Volunteers
router.get('/admin/judges', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const judges = db.judges.map((j) => {
    const evals = db.evaluations.filter((e) => e.judgeId === j.id);
    return { ...j, evalCount: evals.length };
  });
  res.json({ judges, criteria: [...db.criteria].sort((a, b) => a.sortOrder - b.sortOrder) });
});

router.post('/admin/judges', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120),
    email: z.string().email().max(160),
    organization: z.string().min(2).max(120),
    specialization: z.string().max(120).default('Project Evaluation'),
    assignedRooms: z.array(z.string()).default([]),
    assignedTeamIds: z.array(z.string()).default([]),
    password: z.string().min(6).max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid judge details.' });
    return;
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  if (db.judges.some((j) => j.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'Judge already exists.' });
    return;
  }
  let user = db.users.find((u) => u.email.toLowerCase() === email);
  if (!user && parsed.data.password) {
    user = {
      id: generateId('usr'),
      email,
      passwordHash: hashPassword(parsed.data.password),
      role: 'judge',
      fullName: parsed.data.fullName.trim(),
      isDemo: false,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
  }
  const judge = {
    id: generateId('jdg'),
    userId: user?.id,
    fullName: parsed.data.fullName.trim(),
    email,
    organization: parsed.data.organization.trim(),
    specialization: parsed.data.specialization.trim(),
    assignedRooms: parsed.data.assignedRooms.map((r) => r.trim().toUpperCase()).filter(Boolean),
    assignedTeamIds: parsed.data.assignedTeamIds,
  };
  db.judges.push(judge);
  saveDb();
  res.status(201).json({ judge });
});

router.patch('/admin/judges/:id', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({
      assignedRooms: z.array(z.string()).optional(),
      assignedTeamIds: z.array(z.string()).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid assignment update.' });
    return;
  }
  const db = getDb();
  const judge = db.judges.find((j) => j.id === req.params.id);
  if (!judge) {
    res.status(404).json({ error: 'Judge not found.' });
    return;
  }
  if (parsed.data.assignedRooms) {
    judge.assignedRooms = parsed.data.assignedRooms.map((r) => r.trim().toUpperCase()).filter(Boolean);
  }
  if (parsed.data.assignedTeamIds) {
    judge.assignedTeamIds = parsed.data.assignedTeamIds;
  }
  saveDb();
  res.json({ judge });
});

router.delete('/admin/judges/:id', requireAuth, requireRole('admin'), (req, res) => {
  const db = getDb();
  db.judges = db.judges.filter((j) => j.id !== req.params.id);
  saveDb();
  res.json({ ok: true });
});

router.get('/admin/evaluations', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const rows = db.teams
    .map((t) => {
      const teamEvals = db.evaluations.filter((e) => e.teamId === t.id);
      const avg =
        teamEvals.length > 0
          ? Math.round((teamEvals.reduce((s, e) => s + e.totalScore, 0) / teamEvals.length) * 10) / 10
          : 0;
      const details = teamEvals.map((e) => {
        const j = db.judges.find((x) => x.id === e.judgeId);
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
        maxTotal: db.criteria.reduce((s, c) => s + c.maxMarks, 0) || 100,
        details,
      };
    })
    .sort((a, b) => b.avgScore - a.avgScore || b.evalCount - a.evalCount);

  res.json({ rows, criteria: db.criteria });
});

router.get('/admin/volunteers', requireAuth, requireRole('admin'), (_req, res) => {
  const db = getDb();
  const volunteers = db.users
    .filter((u) => u.role === 'volunteer')
    .map((u) => ({ id: u.id, fullName: u.fullName, email: u.email, phone: u.phone ?? '', isDemo: Boolean(u.isDemo) }));
  res.json({ volunteers });
});

router.post('/admin/volunteers', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = z
    .object({
      fullName: z.string().min(2).max(120),
      email: z.string().email().max(160),
      phone: z.string().max(40).optional().default(''),
      password: z.string().min(6).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide name, email, and password (min 6 chars).' });
    return;
  }
  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'Email already exists.' });
    return;
  }
  const user = {
    id: generateId('usr'),
    email,
    passwordHash: hashPassword(parsed.data.password),
    role: 'volunteer' as const,
    fullName: parsed.data.fullName.trim(),
    phone: parsed.data.phone.trim(),
    isDemo: false,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  saveDb();
  res.status(201).json({ volunteer: { id: user.id, fullName: user.fullName, email: user.email, phone: user.phone } });
});

// Admin Certificate Settings
router.get('/admin/certificate-settings', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ settings: getDb().certificateSettings });
});

router.post('/admin/certificate-settings', requireAuth, requireRole('admin'), (req, res) => {
  const schema = z.object({
    eventName: z.string().min(2).max(120),
    clubName: z.string().min(2).max(100),
    issuerLine: z.string().min(2).max(160),
    bodyText: z.string().min(5).max(400),
    backgroundDataUrl: z.string().max(3_000_000).optional(),
    signatories: z
      .array(
        z.object({
          id: z.string().optional(),
          name: z.string().min(2).max(100),
          title: z.string().min(2).max(100),
          organization: z.string().max(100).default(''),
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
