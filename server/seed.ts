import crypto from 'crypto';
import { createDefaultAcademicConfig } from '../src/shared/academicConfig.ts';
import type { ExpoDatabase } from '../src/shared/types.ts';
import { hashPassword } from './auth.ts';

function demoHash(): string {
  return hashPassword(crypto.randomBytes(24).toString('hex'));
}

export function populateDefaultExpoRoster(db: ExpoDatabase, now: string): void {
  const rooms = [
    {
      id: 'rm_c201',
      roomNo: 'C-201',
      building: 'Block C',
      floor: '2nd Floor',
      capacity: 10,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rm_c204',
      roomNo: 'C-204',
      building: 'Block C',
      floor: '2nd Floor',
      capacity: 10,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const rosterUsers = [
    {
      id: 'usr_student_purushottam',
      email: 'purushottam@campus.edu',
      passwordHash: demoHash(),
      role: 'student' as const,
      authorizedRoles: ['student' as const],
      fullName: 'Purushottam',
      phone: '+91 98451 24101',
      emailVerified: true,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated' as const,
      invitationStatus: 'activated' as const,
      authProvider: 'legacy_pending' as const,
      createdAt: now,
    },
    {
      id: 'usr_student_prerit',
      email: 'prerit@campus.edu',
      passwordHash: demoHash(),
      role: 'student' as const,
      authorizedRoles: ['student' as const],
      fullName: 'Prerit',
      phone: '+91 98451 24102',
      emailVerified: true,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated' as const,
      invitationStatus: 'activated' as const,
      authProvider: 'legacy_pending' as const,
      createdAt: now,
    },
    {
      id: 'usr_student_preetham',
      email: 'preetham@campus.edu',
      passwordHash: demoHash(),
      role: 'student' as const,
      authorizedRoles: ['student' as const],
      fullName: 'Preetham',
      phone: '+91 98451 24103',
      emailVerified: true,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated' as const,
      invitationStatus: 'activated' as const,
      authProvider: 'legacy_pending' as const,
      createdAt: now,
    },
    {
      id: 'usr_vol_preeth',
      email: 'preeth@innovedge.edu',
      passwordHash: demoHash(),
      role: 'volunteer' as const,
      authorizedRoles: ['volunteer' as const],
      fullName: 'Preeth',
      phone: '+91 98451 31004',
      emailVerified: true,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated' as const,
      invitationStatus: 'activated' as const,
      authProvider: 'legacy_pending' as const,
      createdAt: now,
    },
    {
      id: 'usr_jdg_denny',
      email: 'denny.andrews@innovedge.edu',
      passwordHash: demoHash(),
      role: 'judge' as const,
      authorizedRoles: ['judge' as const],
      fullName: 'Dr. Denny Andrews',
      phone: '+91 98450 10011',
      emailVerified: true,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated' as const,
      invitationStatus: 'activated' as const,
      authProvider: 'legacy_pending' as const,
      createdAt: now,
    },
    {
      id: 'usr_jdg_bhavya',
      email: 'bhavya@innovedge.edu',
      passwordHash: demoHash(),
      role: 'judge' as const,
      authorizedRoles: ['judge' as const],
      fullName: 'Dr. Bhavya',
      phone: '+91 98450 10012',
      emailVerified: true,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated' as const,
      invitationStatus: 'activated' as const,
      authProvider: 'legacy_pending' as const,
      createdAt: now,
    },
  ];

  const teams = [
    {
      id: 'team_exp_201',
      teamCode: 'EXP-201',
      externalTeamId: 'EXPO27-201',
      teamName: 'Team Horizon',
      projectTitle: 'Smart Campus Queue & Token Manager',
      projectDescription:
        'Digital queue management workflow for campus service desks with live status updates.',
      department: 'CSE',
      semester: 6,
      section: 'A',
      subject: 'Major Project',
      className: '6th Sem CSE-A',
      roomNo: 'C-201',
      leaderId: 'mem_purushottam',
      qrToken: 'EXPO27-TEAM-201-HRZN',
      certificateApproved: true,
      certificateApprovedAt: now,
      studentAccessDisabled: false,
      isActive: true,
      isSampleData: false,
      createdAt: now,
    },
    {
      id: 'team_exp_202',
      teamCode: 'EXP-202',
      externalTeamId: 'EXPO27-202',
      teamName: 'Team Vanguard',
      projectTitle: 'Event Check-In & Seating Assistant',
      projectDescription:
        'Streamlined visitor check-in and room guidance interface for college events.',
      department: 'ISE',
      semester: 6,
      section: 'B',
      subject: 'Major Project',
      className: '6th Sem ISE-B',
      roomNo: 'C-201',
      leaderId: 'mem_prerit',
      qrToken: 'EXPO27-TEAM-202-VNGR',
      certificateApproved: false,
      studentAccessDisabled: false,
      isActive: true,
      isSampleData: false,
      createdAt: now,
    },
    {
      id: 'team_exp_203',
      teamCode: 'EXP-203',
      externalTeamId: 'EXPO27-203',
      teamName: 'Team Meridian',
      projectTitle: 'Campus Feedback & Scheduling Portal',
      projectDescription:
        'Centralized scheduling and feedback hub connecting students with event organizers.',
      department: 'ECE',
      semester: 4,
      section: 'A',
      subject: 'Mini Project',
      className: '4th Sem ECE-A',
      roomNo: '',
      leaderId: 'mem_preetham',
      qrToken: 'EXPO27-TEAM-203-MRDN',
      certificateApproved: false,
      studentAccessDisabled: false,
      isActive: true,
      isSampleData: false,
      createdAt: now,
    },
  ];

  const members = [
    {
      id: 'mem_purushottam',
      teamId: 'team_exp_201',
      studentCode: '23CSE041',
      userId: 'usr_student_purushottam',
      fullName: 'Purushottam',
      email: 'purushottam@campus.edu',
      phone: '+91 98451 24101',
      department: 'CSE',
      section: 'A',
      subject: 'Major Project',
      className: '6th Sem CSE-A',
      isLeader: true,
      qrToken: 'EXPO27-STU-23CSE041',
      present: true,
      markedAt: '2026-12-28T04:15:00.000Z',
      markedBy: 'Preeth',
    },
    {
      id: 'mem_prerit',
      teamId: 'team_exp_202',
      studentCode: '23ISE028',
      userId: 'usr_student_prerit',
      fullName: 'Prerit',
      email: 'prerit@campus.edu',
      phone: '+91 98451 24102',
      department: 'ISE',
      section: 'B',
      subject: 'Major Project',
      className: '6th Sem ISE-B',
      isLeader: true,
      qrToken: 'EXPO27-STU-23ISE028',
      present: true,
      markedAt: '2026-12-28T04:22:00.000Z',
      markedBy: 'Preeth',
    },
    {
      id: 'mem_preetham',
      teamId: 'team_exp_203',
      studentCode: '23ECE019',
      userId: 'usr_student_preetham',
      fullName: 'Preetham',
      email: 'preetham@campus.edu',
      phone: '+91 98451 24103',
      department: 'ECE',
      section: 'A',
      subject: 'Mini Project',
      className: '4th Sem ECE-A',
      isLeader: true,
      qrToken: 'EXPO27-STU-23ECE019',
      present: false,
    },
  ];

  const volunteers = [
    {
      id: 'vol_preeth',
      userId: 'usr_vol_preeth',
      fullName: 'Preeth',
      studentCode: '23VOL007',
      email: 'preeth@innovedge.edu',
      phone: '+91 98451 31004',
      department: 'CSE',
      semester: 6,
      section: 'A',
      className: '6th Sem CSE-A',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const judges = [
    {
      id: 'jdg_denny',
      userId: 'usr_jdg_denny',
      fullName: 'Dr. Denny Andrews',
      email: 'denny.andrews@innovedge.edu',
      phone: '+91 98450 10011',
      designation: 'Faculty Coordinator',
      organization: 'Innovedge Club',
      department: 'CSE',
      expertise: 'Project Evaluation & Review',
      specialization: 'Project Evaluation & Review',
      assignedRooms: ['C-201'],
      assignedTeamIds: ['team_exp_201', 'team_exp_202'],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'jdg_bhavya',
      userId: 'usr_jdg_bhavya',
      fullName: 'Dr. Bhavya',
      email: 'bhavya@innovedge.edu',
      phone: '+91 98450 10012',
      designation: 'Faculty Coordinator',
      organization: 'Innovedge Club',
      department: 'ISE',
      expertise: 'Innovation & Presentation Review',
      specialization: 'Innovation & Presentation Review',
      assignedRooms: [],
      assignedTeamIds: [],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const r of rooms) {
    if (!db.rooms.some((x) => x.roomNo === r.roomNo)) db.rooms.push(r);
  }
  for (const u of rosterUsers) {
    if (!db.users.some((x) => x.email.toLowerCase() === u.email.toLowerCase())) db.users.push(u);
  }
  for (const t of teams) {
    if (!db.teams.some((x) => x.id === t.id)) db.teams.push(t);
  }
  for (const m of members) {
    if (!db.members.some((x) => x.id === m.id)) db.members.push(m);
  }
  if (!Array.isArray(db.volunteers)) db.volunteers = [];
  for (const v of volunteers) {
    if (!db.volunteers.some((x) => x.email.toLowerCase() === v.email.toLowerCase())) {
      db.volunteers.push(v);
    }
  }
  for (const j of judges) {
    if (!db.judges.some((x) => x.email.toLowerCase() === j.email.toLowerCase())) {
      db.judges.push(j);
    }
  }
}

export function createSeedDatabase(): ExpoDatabase {
  const now = '2026-12-20T09:00:00.000Z';

  const criteria = [
    { id: 'cr_1', name: 'Innovation', description: 'Originality and creative problem approach.', maxMarks: 20, sortOrder: 1 },
    { id: 'cr_2', name: 'Implementation', description: 'Completeness, quality, and clarity of the project.', maxMarks: 20, sortOrder: 2 },
    { id: 'cr_3', name: 'Presentation', description: 'Clarity of explanation and live demonstration.', maxMarks: 20, sortOrder: 3 },
    { id: 'cr_4', name: 'Problem Solving', description: 'Handling edge cases and real constraints.', maxMarks: 20, sortOrder: 4 },
    { id: 'cr_5', name: 'Practical Impact', description: 'Real-world usability and value.', maxMarks: 20, sortOrder: 5 },
  ];

  const db: ExpoDatabase = {
    config: {
      title: 'Project Expo 2027',
      clubName: 'Innovedge Club',
      tagline: 'Organized by Innovedge Club',
      coordinators: [],
      eventDate: '2027-01-05',
      venue: 'SNPSU, A Block and B Block',
      description:
        'Official web portal for Project Expo 2027, organized by Innovedge Club, bringing together students, volunteers, judges, and administrators from registration to evaluation and certification.',
    },
    academicConfig: createDefaultAcademicConfig(),
    users: [],
    volunteers: [],
    teams: [],
    members: [],
    rooms: [],
    judges: [],
    criteria,
    subjectCriteria: {},
    evaluations: [],
    certificateSettings: {
      eventName: 'Project Expo 2027',
      clubName: 'Innovedge Club',
      issuerLine: 'Organized by Innovedge Club',
      bodyText: 'has successfully participated in Project Expo 2027, organized by Innovedge Club.',
      primaryColor: '#0F172A',
      accentColor: '#0284C7',
      signatories: [
        {
          id: 'sig_organizer',
          name: 'Innovedge Club',
          title: 'Organizer',
          organization: 'Project Expo 2027',
        },
      ],
      updatedAt: now,
    },
    meta: {
      adminClaimed: false,
      version: 2,
      certificateAccessEnabled: true,
    },
  };

  const shouldIncludeRoster =
    process.env.INNOVNEXUS_TEST_MEMORY !== '1' || process.env.INNOVNEXUS_SEED_ROSTER === '1';
  if (shouldIncludeRoster) {
    populateDefaultExpoRoster(db, now);
  }

  return db;
}
