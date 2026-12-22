import crypto from 'crypto';
import type { ExpoDatabase } from '../src/shared/types.ts';
import { hashPassword } from './auth.ts';

function demoHash(): string {
  return hashPassword(crypto.randomBytes(24).toString('hex'));
}

export function createSeedDatabase(): ExpoDatabase {
  const now = '2026-12-20T09:00:00.000Z';

  const users = [
    {
      id: 'usr_admin',
      email: 'admin@innovedge.edu',
      passwordHash: demoHash(),
      role: 'admin' as const,
      fullName: 'Dr Denny Andrews',
      phone: '+91 98450 10001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
    {
      id: 'usr_student',
      email: 'ananya.rao@campus.edu',
      passwordHash: demoHash(),
      role: 'student' as const,
      fullName: 'Ananya Rao',
      phone: '+91 98450 60001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
    {
      id: 'usr_volunteer',
      email: 'volunteer@innovedge.edu',
      passwordHash: demoHash(),
      role: 'volunteer' as const,
      fullName: 'Meera Nair',
      phone: '+91 98450 50001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
    {
      id: 'usr_judge',
      email: 'elena.voss@panel.org',
      passwordHash: demoHash(),
      role: 'judge' as const,
      fullName: 'Elena Voss',
      phone: '+91 98450 30001',
      isDemo: true,
      isActive: true,
      createdAt: now,
    },
  ];

  const teamSeeds = [
    {
      id: 'tm_01',
      code: 'INX-101',
      name: 'Aegis Vision',
      title: 'Edge Thermal Defect Inspection for Solar Arrays',
      desc: 'Low-power drone vision pipeline identifying hotspot solar cells and micro-cracks in real time.',
      dept: 'AIML',
      sec: 'A',
      subj: 'Computer Vision',
      cls: '6th Sem AIML-A',
      roomNo: 'C-101',
      certApproved: true,
      members: [
        { id: 'st_01', code: '1VE23AI001', name: 'Ananya Rao', email: 'ananya.rao@campus.edu', phone: '+91 98450 60001', leader: true, userId: 'usr_student', present: true },
        { id: 'st_02', code: '1VE23AI002', name: 'Vikram Shetty', email: 'vikram.s@campus.edu', phone: '+91 98450 60002', leader: false, present: true },
        { id: 'st_03', code: '1VE23AI003', name: 'Priya Menon', email: 'priya.m@campus.edu', phone: '+91 98450 60003', leader: false, present: true },
        { id: 'st_04', code: '1VE23AI004', name: 'Karthik Hegde', email: 'karthik.h@campus.edu', phone: '+91 98450 60004', leader: false, present: false },
      ],
    },
    {
      id: 'tm_02',
      code: 'INX-102',
      name: 'QuorumPay',
      title: 'Offline Mesh Ledger for Campus Micro-Payments',
      desc: 'Bluetooth mesh reconciliation protocol for secure voucher transfers during low-connectivity relief ops.',
      dept: 'CSE',
      sec: 'B',
      subj: 'Distributed Systems',
      cls: '6th Sem CSE-B',
      roomNo: 'C-101',
      certApproved: false,
      members: [
        { id: 'st_05', code: '1VE23CS014', name: 'Siddharth Verma', email: 'siddharth.v@campus.edu', phone: '+91 98450 60101', leader: true, present: true },
        { id: 'st_06', code: '1VE23CS015', name: 'Neha Bhat', email: 'neha.b@campus.edu', phone: '+91 98450 60102', leader: false, present: true },
        { id: 'st_07', code: '1VE23CS016', name: 'Arjun Krishnan', email: 'arjun.k@campus.edu', phone: '+91 98450 60103', leader: false, present: false },
      ],
    },
    {
      id: 'tm_03',
      code: 'INX-103',
      name: 'Helios Grid',
      title: 'LoRaWAN Acoustic Water Leak Sensor Network',
      desc: 'Battery-powered acoustic nodes locating underground pipe leaks across campus facilities.',
      dept: 'ECE',
      sec: 'A',
      subj: 'Embedded IoT',
      cls: '6th Sem ECE-A',
      roomNo: 'C-102',
      certApproved: false,
      members: [
        { id: 'st_08', code: '1VE23EC008', name: 'Raghavendra Pai', email: 'raghav.p@campus.edu', phone: '+91 98450 60201', leader: true, present: true },
        { id: 'st_09', code: '1VE23EC009', name: 'Shruti Kulkarni', email: 'shruti.k@campus.edu', phone: '+91 98450 60202', leader: false, present: true },
        { id: 'st_10', code: '1VE23EC010', name: 'Tanmay Gupta', email: 'tanmay.g@campus.edu', phone: '+91 98450 60203', leader: false, present: true },
      ],
    },
    {
      id: 'tm_04',
      code: 'INX-104',
      name: 'Meridian Flow',
      title: 'City Bus Corridor Congestion Predictor',
      desc: 'Spatio-temporal graph model forecasting transit delays 90 minutes ahead with live GPS telemetry.',
      dept: 'DSA',
      sec: 'A',
      subj: 'Data Mining',
      cls: '4th Sem DSA-A',
      roomNo: 'C-102',
      certApproved: false,
      members: [
        { id: 'st_11', code: '1VE24DS011', name: 'Ishaan Chatterjee', email: 'ishaan.c@campus.edu', phone: '+91 98450 60301', leader: true, present: false },
        { id: 'st_12', code: '1VE24DS012', name: 'Riya Sharma', email: 'riya.s@campus.edu', phone: '+91 98450 60302', leader: false, present: false },
        { id: 'st_13', code: '1VE24DS013', name: 'Varun Reddy', email: 'varun.r@campus.edu', phone: '+91 98450 60303', leader: false, present: false },
      ],
    },
    {
      id: 'tm_05',
      code: 'INX-105',
      name: 'Sentinel Docs',
      title: 'Structured Clinical Triage Summary Pipeline',
      desc: 'Converts multi-lingual voice intake notes into clear physician handoff briefs.',
      dept: 'ISE',
      sec: 'C',
      subj: 'Software Engineering',
      cls: '6th Sem ISE-C',
      roomNo: 'C-204',
      certApproved: true,
      members: [
        { id: 'st_14', code: '1VE23IS021', name: 'Nandini Kamath', email: 'nandini.k@campus.edu', phone: '+91 98450 60401', leader: true, present: true },
        { id: 'st_15', code: '1VE23IS022', name: 'Harshvardhan Desai', email: 'harsh.d@campus.edu', phone: '+91 98450 60402', leader: false, present: true },
        { id: 'st_16', code: '1VE23IS023', name: 'Pooja Nambiar', email: 'pooja.n@campus.edu', phone: '+91 98450 60403', leader: false, present: true },
      ],
    },
    {
      id: 'tm_06',
      code: 'INX-106',
      name: 'PulseBridge',
      title: 'Wearable Tremor-Suppression Wrist Orthosis',
      desc: 'Closed-loop active gyroscope damper stabilizing fine motor control in lightweight 3D housing.',
      dept: 'ECE',
      sec: 'B',
      subj: 'Biomedical Systems',
      cls: '6th Sem ECE-B',
      roomNo: 'C-204',
      certApproved: false,
      members: [
        { id: 'st_17', code: '1VE23EC041', name: 'Aryan Sen', email: 'aryan.s@campus.edu', phone: '+91 98450 60501', leader: true, present: false },
        { id: 'st_18', code: '1VE23EC042', name: 'Bhavna Tiwari', email: 'bhavna.t@campus.edu', phone: '+91 98450 60502', leader: false, present: false },
        { id: 'st_19', code: '1VE23EC043', name: 'Chetan Murthy', email: 'chetan.m@campus.edu', phone: '+91 98450 60503', leader: false, present: false },
      ],
    },
  ];

  const teams = teamSeeds.map((t) => ({
    id: t.id,
    teamCode: t.code,
    teamName: t.name,
    projectTitle: t.title,
    projectDescription: t.desc,
    department: t.dept,
    section: t.sec,
    subject: t.subj,
    className: t.cls,
    roomNo: t.roomNo,
    leaderId: t.members.find((m) => m.leader)!.id,
    qrToken: `INX-TEAM-${t.code}`,
    certificateApproved: t.certApproved,
    certificateApprovedAt: t.certApproved ? now : undefined,
    isSampleData: true,
    createdAt: now,
  }));

  const members = teamSeeds.flatMap((t) =>
    t.members.map((m, i) => ({
      id: m.id,
      teamId: t.id,
      studentCode: m.code,
      userId: m.userId,
      fullName: m.name,
      email: m.email,
      phone: m.phone,
      department: t.dept,
      section: t.sec,
      subject: t.subj,
      className: t.cls,
      isLeader: m.leader,
      qrToken: `INX-STU-${m.code}`,
      present: m.present,
      markedAt: m.present ? `2026-12-28T09:${String(10 + i * 4).padStart(2, '0')}:00.000Z` : undefined,
      markedBy: m.present ? 'Meera Nair' : undefined,
    })),
  );

  const rooms = [
    { id: 'rm_c101', roomNo: 'C-101', building: 'Block C', floor: 'Ground', capacity: 3 },
    { id: 'rm_c102', roomNo: 'C-102', building: 'Block C', floor: 'Ground', capacity: 3 },
    { id: 'rm_c204', roomNo: 'C-204', building: 'Block C', floor: '2nd Floor', capacity: 3 },
    { id: 'rm_b108', roomNo: 'B-108', building: 'Block B', floor: '1st Floor', capacity: 3 },
  ];

  const judges = [
    {
      id: 'jdg_1',
      userId: 'usr_judge',
      fullName: 'Elena Voss',
      email: 'elena.voss@panel.org',
      organization: 'Kestrel Systems',
      specialization: 'AI & Distributed Systems',
      assignedRooms: ['C-101', 'C-102'],
      assignedTeamIds: [],
      avatarUrl: '/src/assets/images/avatar_judge_1797915113380.jpg',
    },
    {
      id: 'jdg_2',
      fullName: 'Arvind Menon',
      email: 'arvind.menon@cloudlabs.io',
      organization: 'Northstar Cloud Labs',
      specialization: 'Embedded & Healthcare Tech',
      assignedRooms: ['C-204'],
      assignedTeamIds: [],
    },
  ];

  const criteria = [
    { id: 'cr_1', name: 'Innovation', description: 'Originality and creative problem approach.', maxMarks: 20, sortOrder: 1 },
    { id: 'cr_2', name: 'Technical Depth', description: 'Implementation quality and working prototype.', maxMarks: 20, sortOrder: 2 },
    { id: 'cr_3', name: 'Presentation', description: 'Clarity of explanation and live demo.', maxMarks: 20, sortOrder: 3 },
    { id: 'cr_4', name: 'Problem Solving', description: 'Handling edge cases and real constraints.', maxMarks: 20, sortOrder: 4 },
    { id: 'cr_5', name: 'Practical Impact', description: 'Real-world usability and scalability.', maxMarks: 20, sortOrder: 5 },
  ];

  const evaluations = [
    {
      id: 'ev_1',
      teamId: 'tm_01',
      judgeId: 'jdg_1',
      scores: { cr_1: 19, cr_2: 18, cr_3: 19, cr_4: 18, cr_5: 19 },
      totalScore: 93,
      maxTotal: 100,
      comments: 'Polished live thermal inference with clear drone payload metrics.',
      updatedAt: now,
    },
    {
      id: 'ev_2',
      teamId: 'tm_02',
      judgeId: 'jdg_1',
      scores: { cr_1: 17, cr_2: 18, cr_3: 17, cr_4: 18, cr_5: 16 },
      totalScore: 86,
      maxTotal: 100,
      comments: 'Strong offline reconciliation protocol; test denser packet drops.',
      updatedAt: now,
    },
    {
      id: 'ev_3',
      teamId: 'tm_05',
      judgeId: 'jdg_2',
      scores: { cr_1: 18, cr_2: 17, cr_3: 18, cr_4: 17, cr_5: 18 },
      totalScore: 88,
      maxTotal: 100,
      comments: 'Very practical clinical intake UX.',
      updatedAt: now,
    },
  ];

  return {
    config: {
      title: 'Innovnexus',
      clubName: 'Innovedge Club',
      tagline: 'Annual Project Expo',
      coordinators: ['Dr Denny Andrews', 'Dr Bhavya'],
      eventDate: '2026-12-28',
      venue: 'Innovation Atrium & Block C Labs',
      description: 'Official project exhibition hosted by Innovedge Club where student teams present live engineering prototypes to industry judges.',
    },
    users,
    teams,
    members,
    rooms,
    judges,
    criteria,
    evaluations,
    certificateSettings: {
      eventName: 'Innovnexus Project Expo',
      clubName: 'Innovedge Club',
      issuerLine: 'Innovedge Club · Department Project Expo',
      bodyText: 'has successfully presented their engineering project at Innovnexus Project Expo organized by Innovedge Club.',
      primaryColor: '#0F172A',
      accentColor: '#0284C7',
      signatories: [
        {
          id: 'sig_denny',
          name: 'Dr Denny Andrews',
          title: 'Faculty Coordinator',
          organization: 'Innovedge Club',
        },
        {
          id: 'sig_bhavya',
          name: 'Dr Bhavya',
          title: 'Faculty Coordinator',
          organization: 'Innovedge Club',
        },
      ],
      updatedAt: now,
    },
    meta: {
      adminClaimed: false,
      version: 2,
    },
  };
}
