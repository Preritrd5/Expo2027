/**
 * Comprehensive Team Registration, Edit Workflow, Form Alignment & Academic Eligibility Audit
 * Covers TEST 1 through TEST 13 using isolated in-memory persistence (INNOVNEXUS_TEST_MEMORY=1).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

test('TEST 1–5: UI Source Alignment, No Silent Defaults, Dependent Hierarchy, Section/Class & Searchable Room Compatibility', async () => {
  const [primitivesSrc, academicFieldsSrc, teamFormSrc, adminTeamsSrc, adminRoomsSrc] =
    await Promise.all([
      fs.readFile(path.resolve('src/components/ui/Primitives.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/AcademicFields.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/TeamFormModal.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/AdminTeams.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/AdminRooms.tsx'), 'utf8'),
    ]);

  // TEST 1: Full-width inputs & selects (w-full min-w-0 min-h-[48px]) and golden-yellow asterisks
  assert.match(primitivesSrc, /export const inputClass =[\s\S]*w-full min-w-0 min-h-\[48px\]/);
  assert.match(primitivesSrc, /export const selectClass =[\s\S]*w-full min-w-0 min-h-\[48px\]/);
  assert.match(primitivesSrc, /text-\[#FFD447\]/);
  assert.match(teamFormSrc, /AcademicSelectorFields/);
  assert.match(teamFormSrc, /SearchableRoomSelect/);
  assert.match(adminTeamsSrc, /AcademicSelectorFields/);
  assert.match(adminTeamsSrc, /SearchableRoomSelect/);
  assert.match(adminRoomsSrc, /AcademicSelectorFields/);

  // TEST 2: No silent CSE/Year 2/Sem 3/DBMS defaults in Register New Team modal
  assert.match(teamFormSrc, /\.\.\.EMPTY_ACADEMIC_FORM_VALUES/);
  assert.match(academicFieldsSrc, /<option value="">Select department<\/option>/);
  assert.match(academicFieldsSrc, /Select academic year/);
  assert.match(academicFieldsSrc, /Select semester/);
  assert.match(academicFieldsSrc, /Select subject/);
  assert.match(academicFieldsSrc, /Unassigned — Allocate Later/);
  assert.match(
    teamFormSrc,
    /Only compatible rooms with available capacity can be selected\./,
  );
  assert.doesNotMatch(adminRoomsSrc, /Auto \(Dept-wise\)/);
  assert.match(adminRoomsSrc, /Auto Allocate Rooms/);
  assert.match(adminRoomsSrc, /Update Academic Details/);

  // TEST 3 & 4: Pure dependent selection logic + section/class generation
  const { createDefaultAcademicConfig, formatAcademicYearLabel } = await import(
    '../src/shared/academicConfig.ts'
  );
  const {
    EMPTY_ACADEMIC_FORM_VALUES,
    applyDepartmentSelection,
    applyYearSelection,
    applySemesterSelection,
    applySubjectSelection,
    applySectionSelection,
    evaluateRoomChoicesForTeam,
  } = await import('../src/shared/academicFormHelpers.ts');

  const cfg = createDefaultAcademicConfig();

  // Initial state is completely unselected
  assert.equal(EMPTY_ACADEMIC_FORM_VALUES.department, '');
  assert.equal(EMPTY_ACADEMIC_FORM_VALUES.academicYear, 0);
  assert.equal(EMPTY_ACADEMIC_FORM_VALUES.semester, 0);
  assert.equal(EMPTY_ACADEMIC_FORM_VALUES.subjectCode, '');
  assert.equal(EMPTY_ACADEMIC_FORM_VALUES.section, '');
  assert.equal(EMPTY_ACADEMIC_FORM_VALUES.className, '');

  // CSE has Years 1,2,3 -> Department selection leaves year = 0
  let s = applyDepartmentSelection(cfg, EMPTY_ACADEMIC_FORM_VALUES, 'CSE');
  assert.equal(s.department, 'CSE');
  assert.equal(s.academicYear, 0);
  assert.equal(s.semester, 0);
  assert.equal(s.subjectCode, '');

  // CSE -> Year 1 auto-populates Semester 1, but 2 subjects (BEC, DTI) require explicit choice
  s = applyYearSelection(cfg, s, 1);
  assert.equal(s.semester, 1);
  assert.equal(s.subjectCode, '');

  // CSE -> Year 2 auto-populates Semester 3, 2 subjects (DBMS, OOPS) -> explicit choice
  s = applyYearSelection(cfg, s, 2);
  assert.equal(s.academicYear, 2);
  assert.equal(formatAcademicYearLabel(s.academicYear), 'Second Year');
  assert.equal(s.semester, 3);
  assert.equal(s.subjectCode, '');

  // CSE -> Year 3 auto-populates Semester 5, 2 subjects (BDT, ML) -> explicit choice
  s = applyYearSelection(cfg, s, 3);
  assert.equal(s.semester, 5);
  assert.equal(s.subjectCode, '');

  // AML -> Year 1 auto-populates Semester 1 AND single subject BEC automatically
  let aml = applyDepartmentSelection(cfg, EMPTY_ACADEMIC_FORM_VALUES, 'AML');
  aml = applyYearSelection(cfg, aml, 1);
  assert.equal(aml.semester, 1);
  assert.equal(aml.subjectCode, 'BEC');

  // DSA has only Year 1 -> Department selection cascades Year 1 -> Sem 1 -> DTI automatically!
  const dsa = applyDepartmentSelection(cfg, EMPTY_ACADEMIC_FORM_VALUES, 'DSA');
  assert.equal(dsa.academicYear, 1);
  assert.equal(dsa.semester, 1);
  assert.equal(dsa.subjectCode, 'DTI');

  // Changing Dept resets dependent fields & incompatible room cleanly
  let ec = applySubjectSelection(cfg, { ...s, semester: 3, roomNo: 'A-202' }, 'DBMS');
  ec = applyDepartmentSelection(cfg, ec, 'EC');
  assert.equal(ec.academicYear, 0);
  assert.equal(ec.semester, 0);
  assert.equal(ec.subjectCode, '');
  assert.equal(ec.roomNo, '');

  // Section + read-only auto-generated Class
  let cseDbms = applyDepartmentSelection(cfg, EMPTY_ACADEMIC_FORM_VALUES, 'CSE');
  cseDbms = applyYearSelection(cfg, cseDbms, 2);
  cseDbms = applySubjectSelection(cfg, cseDbms, 'DBMS');
  cseDbms = applySectionSelection(cseDbms, 'a');
  assert.equal(cseDbms.section, 'A');
  assert.equal(cseDbms.className, '3rd Sem CSE-A');

  const cseSem5 = applySemesterSelection(cfg, { ...cseDbms, academicYear: 3 }, 5);
  assert.equal(cseSem5.subjectCode, '');
  assert.equal(cseSem5.className, '5th Sem CSE-A');

  // TEST 5: Room compatibility dropdown formatting & filtering
  const sampleRooms = [
    {
      id: 'r_empty',
      roomNo: 'A-209',
      building: 'Block A',
      floor: '2nd Floor',
      capacity: 12,
      assignedCount: 0,
      isActive: true,
      createdAt: '2026-01-01',
      teams: [],
    },
    {
      id: 'r_partial',
      roomNo: 'A-202',
      building: 'Block A',
      floor: '2nd Floor',
      capacity: 12,
      assignedCount: 8,
      isActive: true,
      createdAt: '2026-01-01',
      teams: [
        {
          id: 't_other',
          teamCode: 'EXP-1',
          teamName: 'T1',
          projectTitle: 'P1',
          projectDescription: '',
          department: 'CSE',
          academicYear: 2,
          semester: 3,
          section: 'B',
          subjectCode: 'DBMS',
          subject: 'Database Management System',
          className: '3rd Sem CSE-B',
          roomNo: 'A-202',
          leaderId: 'm1',
          qrToken: 'QR1',
          certificateApproved: false,
          isActive: true,
          isSampleData: false,
          createdAt: '2026-01-01',
        },
      ],
    },
    {
      id: 'r_incompat',
      roomNo: 'B-101',
      building: 'Block B',
      floor: '1st Floor',
      capacity: 10,
      assignedCount: 1,
      isActive: true,
      createdAt: '2026-01-01',
      teams: [
        {
          id: 't_ec',
          teamCode: 'EXP-2',
          teamName: 'T2',
          projectTitle: 'P2',
          projectDescription: '',
          department: 'EC',
          academicYear: 2,
          semester: 3,
          section: 'A',
          subjectCode: 'AEC',
          subject: 'Analog Electronic Circuits',
          className: '3rd Sem EC-A',
          roomNo: 'B-101',
          leaderId: 'm2',
          qrToken: 'QR2',
          certificateApproved: false,
          isActive: true,
          isSampleData: false,
          createdAt: '2026-01-01',
        },
      ],
    },
  ];

  const evaluated = evaluateRoomChoicesForTeam(sampleRooms, {
    department: 'CSE',
    semester: 3,
    subjectCode: 'DBMS',
    subject: 'Database Management System',
  });
  assert.equal(evaluated[0].room.roomNo, 'A-202');
  assert.equal(evaluated[0].compatible, true);
  assert.match(evaluated[0].displayLabel, /A-202 \| CSE \| Sem 3 \| DBMS \| 8\/12 Teams/);

  assert.equal(evaluated[1].room.roomNo, 'A-209');
  assert.equal(evaluated[1].compatible, true);
  assert.equal(evaluated[1].displayLabel, 'A-209 | Empty Room | 0/12 Teams');

  assert.equal(evaluated[2].room.roomNo, 'B-101');
  assert.equal(evaluated[2].compatible, false);
  assert.match(evaluated[2].unavailableReason ?? '', /Incompatible/);
});

test('TEST 6–13: Multi-Step Creation, Edit Conflicts, Legacy Unassigned Repair, Scale & Cross-Portal Sync', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import(
    '../server/services/supabaseAuth.ts'
  );
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');
  const { groupAndValidateRawRows } = await import('../src/shared/teamImportSchema.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();
  const nowIso = new Date().toISOString();

  const [adminAuthId, judgeAuthId, volAuthId] = await Promise.all([
    seedTestSupabaseUser({
      email: 'admin.audit@expo.edu',
      password: 'AdminPass99!',
      fullName: 'Audit Admin',
      appUserId: 'usr_audit_admin',
    }),
    seedTestSupabaseUser({
      email: 'judge.audit@expo.edu',
      password: 'JudgePass99!',
      fullName: 'Prof. Audit Judge',
      appUserId: 'usr_audit_judge',
    }),
    seedTestSupabaseUser({
      email: 'vol.audit@expo.edu',
      password: 'VolPass99!',
      fullName: 'Audit Volunteer',
      appUserId: 'usr_audit_vol',
    }),
  ]);

  db.users.push(
    {
      id: 'usr_audit_admin',
      authUserId: adminAuthId,
      authProvider: 'supabase',
      fullName: 'Audit Admin',
      email: 'admin.audit@expo.edu',
      passwordHash: hashPassword('AdminPass99!'),
      role: 'admin',
      authorizedRoles: ['admin'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_audit_judge',
      authUserId: judgeAuthId,
      authProvider: 'supabase',
      fullName: 'Prof. Audit Judge',
      email: 'judge.audit@expo.edu',
      passwordHash: hashPassword('JudgePass99!'),
      role: 'judge',
      authorizedRoles: ['judge'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_audit_vol',
      authUserId: volAuthId,
      authProvider: 'supabase',
      fullName: 'Audit Volunteer',
      email: 'vol.audit@expo.edu',
      passwordHash: hashPassword('VolPass99!'),
      role: 'volunteer',
      authorizedRoles: ['volunteer'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
  );

  // Seed rooms (172 rooms total with capacity 12 = 2,064 theoretical slots!)
  const seedRooms = [];
  let rmIdx = 1;
  for (const block of ['A', 'B', 'C', 'D']) {
    for (let floor = 1; floor <= 4; floor += 1) {
      for (let num = 1; num <= 11 && rmIdx <= 172; num += 1) {
        const roomNo = `${block}-${floor}${String(num).padStart(2, '0')}`;
        seedRooms.push({
          id: `rm_scale_${rmIdx}`,
          roomNo,
          building: `Block ${block}`,
          floor: `${floor}th Floor`,
          capacity: 12,
          isActive: true,
          createdAt: nowIso,
        });
        rmIdx += 1;
      }
    }
  }
  db.rooms = seedRooms;

  db.judges = [
    {
      id: 'jdg_audit_1',
      userId: 'usr_audit_judge',
      fullName: 'Prof. Audit Judge',
      email: 'judge.audit@expo.edu',
      phone: '9876500001',
      designation: 'Associate Professor',
      organization: 'CSE Dept',
      specialization: 'Systems',
      department: 'CSE',
      expertise: 'DBMS, Cloud',
      assignedRooms: ['A-101'],
      assignedTeamIds: [],
      isActive: true,
      createdAt: nowIso,
    },
  ];
  db.volunteers = [
    {
      id: 'vol_audit_1',
      userId: 'usr_audit_vol',
      studentCode: '24VOL001',
      fullName: 'Audit Volunteer',
      email: 'vol.audit@expo.edu',
      phone: '9876500002',
      department: 'CSE',
      semester: 5,
      section: 'A',
      className: '5th Sem CSE-A',
      isActive: true,
      createdAt: nowIso,
    },
  ];

  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}/api`;

  try {
    const [adminSign, judgeSign, volSign] = await Promise.all([
      signInWithSupabasePassword('admin.audit@expo.edu', 'AdminPass99!'),
      signInWithSupabasePassword('judge.audit@expo.edu', 'JudgePass99!'),
      signInWithSupabasePassword('vol.audit@expo.edu', 'VolPass99!'),
    ]);
    await Promise.all([
      bindTabSession({ sessionId: adminSign.sessionId, userId: 'usr_audit_admin', role: 'admin' }),
      bindTabSession({ sessionId: judgeSign.sessionId, userId: 'usr_audit_judge', role: 'judge' }),
      bindTabSession({ sessionId: volSign.sessionId, userId: 'usr_audit_vol', role: 'volunteer' }),
    ]);
    const adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminSign.accessToken}`,
    };
    const judgeToken = judgeSign.accessToken;
    const volToken = volSign.accessToken;

    // TEST 11 partial check: 172 rooms, 2,064 theoretical capacity
    const initialRoomsRes = await fetch(`${base}/admin/rooms`, { headers: adminHeaders });
    assert.equal(initialRoomsRes.status, 200);
    const initialRoomsJson = await initialRoomsRes.json();
    assert.equal(initialRoomsJson.summary.totalRooms, 172);
    assert.equal(initialRoomsJson.summary.totalCapacity, 2064);

    // TEST 6: Create a team manually with CSE -> Year 2 -> Sem 3 -> DBMS -> Sec A -> A-101
    const createTeamRes = await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        teamName: 'Team Apex',
        projectTitle: 'Smart Grid Controller',
        projectDescription: 'IoT power balancing',
        department: 'CSE',
        academicYear: 2,
        semester: 3,
        section: 'A',
        subject: 'Database Management System',
        subjectCode: 'DBMS',
        className: '3rd Sem CSE-A',
        roomNo: 'A-101',
        members: [
          {
            studentCode: '24CSE101',
            fullName: 'Aarav Rao',
            email: 'aarav.apex@expo.edu',
            phone: '9876511101',
            isLeader: true,
          },
          {
            studentCode: '24CSE102',
            fullName: 'Meera Nair',
            email: 'meera.apex@expo.edu',
            phone: '9876511102',
            isLeader: false,
          },
        ],
      }),
    });
    assert.equal(createTeamRes.status, 201);
    const createdTeam = (await createTeamRes.json()).team;
    assert.equal(createdTeam.roomNo, 'A-101');
    assert.equal(createdTeam.className, '3rd Sem CSE-A');

    // Team Leader activates account & signs in -> Student portal sees Team Apex & room A-101
    const leaderSignupRes = await fetch(`${base}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'student',
        fullName: 'Aarav Rao',
        email: 'aarav.apex@expo.edu',
        password: 'LeaderPass99!',
        confirmPassword: 'LeaderPass99!',
      }),
    });
    assert.equal(leaderSignupRes.status, 201);

    const stuLoginRes = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRole: 'student',
        email: 'aarav.apex@expo.edu',
        password: 'LeaderPass99!',
        tabId: 'tab_audit_stu',
      }),
    });
    assert.equal(stuLoginRes.status, 200);
    const stuToken = (await stuLoginRes.json()).token;
    assert.ok(stuToken);

    const stuMe = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stuToken}` } })
    ).json();
    assert.equal(stuMe.team.teamName, 'Team Apex');
    assert.equal(stuMe.team.roomNo, 'A-101');
    assert.equal(stuMe.members.length, 2);

    // Volunteer & Judge portals immediately see Team Apex in room A-101
    const volLookup = await (
      await fetch(`${base}/volunteer/lookup-team`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
        body: JSON.stringify({ code: createdTeam.teamCode }),
      })
    ).json();
    assert.equal(volLookup.team.id, createdTeam.id);
    assert.equal(volLookup.members.length, 2);

    const judgeWs = await (
      await fetch(`${base}/judge/teams`, {
        headers: { Authorization: `Bearer ${judgeToken}` },
      })
    ).json();
    assert.ok(judgeWs.teams.some((t: { id: string }) => t.id === createdTeam.id));

    // Record attendance + evaluation on Team Apex so TEST 7 can verify preservation on Edit!
    const markRes = await fetch(`${base}/volunteer/mark-attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ studentIds: [stuMe.members[0].id], present: true }),
    });
    assert.equal(markRes.status, 200);
    const critScores = Object.fromEntries(
      db.criteria.filter((c) => c.isActive !== false).map((c) => [c.id, Math.min(c.maxMarks, 15)]),
    );
    const judgeEvalRes = await fetch(`${base}/judge/evaluations/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeToken}` },
      body: JSON.stringify({ teamId: createdTeam.id, scores: critScores, comments: 'Strong' }),
    });
    assert.equal(judgeEvalRes.status, 200);

    // Place a second CSE Sem 3 DBMS team inside A-101 so A-101 is locked to CSE/3/DBMS for conflict testing
    const peerTeamRes = await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        teamName: 'Team Binary',
        projectTitle: 'Edge Cache',
        projectDescription: '',
        department: 'CSE',
        academicYear: 2,
        semester: 3,
        section: 'B',
        subject: 'Database Management System',
        subjectCode: 'DBMS',
        className: '3rd Sem CSE-B',
        roomNo: 'A-101',
        members: [
          {
            studentCode: '24CSE103',
            fullName: 'Rohan Das',
            email: 'rohan.binary@expo.edu',
            phone: '9876511103',
            isLeader: true,
          },
        ],
      }),
    });
    assert.equal(peerTeamRes.status, 201);

    // TEST 7: Changing Team Apex cohort without confirming evaluation revalidation must fail with 409
    const blockedEvalChange = await fetch(`${base}/admin/teams/${createdTeam.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        department: 'EC',
        academicYear: 2,
        semester: 3,
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuits',
        section: 'A',
      }),
    });
    assert.equal(blockedEvalChange.status, 409);

    // Confirming evaluation revalidation WITHOUT clearing incompatible room A-101 (still hosts Team Binary CSE/3/DBMS) must also fail with 409!
    const blockedRoomConflict = await fetch(`${base}/admin/teams/${createdTeam.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        department: 'EC',
        academicYear: 2,
        semester: 3,
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuits',
        section: 'A',
        confirmEvaluationRevalidation: true,
      }),
    });
    assert.equal(blockedRoomConflict.status, 409);

    // With clearIncompatibleRoom: true + confirmEvaluationRevalidation: true, Team Apex updates cleanly & preserves QR/attendance/eval!
    const oldLeaderQr = stuMe.members[0].qrToken;
    const okEditRes = await fetch(`${base}/admin/teams/${createdTeam.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        teamName: 'Team Apex Pro',
        department: 'EC',
        academicYear: 2,
        semester: 3,
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuits',
        section: 'C',
        clearIncompatibleRoom: true,
        confirmEvaluationRevalidation: true,
      }),
    });
    assert.equal(okEditRes.status, 200);
    const okEditJson = await okEditRes.json();
    assert.equal(okEditJson.team.teamName, 'Team Apex Pro');
    assert.equal(okEditJson.team.className, '3rd Sem EC-C');
    assert.equal(okEditJson.team.roomNo, '');
    assert.equal(okEditJson.clearedIncompatibleRoom, 'A-101');
    assert.ok(okEditJson.evaluationWarning);

    // Verify TEST 12 Cross-Portal Sync after Edit: QR, attendance, and submitted evaluation preserved!
    const stuMeAfter = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stuToken}` } })
    ).json();
    assert.equal(stuMeAfter.team.teamName, 'Team Apex Pro');
    assert.equal(stuMeAfter.team.className, '3rd Sem EC-C');
    assert.equal(stuMeAfter.members[0].qrToken, oldLeaderQr);
    assert.equal(stuMeAfter.members[0].present, true);
    assert.equal(db.evaluations.filter((e) => e.teamId === createdTeam.id).length, 1);

    // TEST 8 & 9: Legacy invalid unassigned team coexisting with valid unassigned team
    db.teams.push({
      id: 'team_legacy_203',
      teamCode: 'EXP-203',
      teamName: 'Team Meridian',
      projectTitle: 'Legacy Scheduling Hub',
      projectDescription: '',
      department: 'ECE',
      semester: 4,
      section: 'A',
      subject: 'Mini Project',
      academicConfigRequired: true,
      className: '4th Sem ECE-A',
      roomNo: '',
      leaderId: 'mem_legacy_203',
      qrToken: 'QR_LEG_203',
      certificateApproved: false,
      isActive: true,
      isSampleData: false,
      createdAt: nowIso,
    });
    db.members.push({
      id: 'mem_legacy_203',
      teamId: 'team_legacy_203',
      studentCode: '24EC999',
      fullName: 'Preetham Legacy',
      email: 'preetham.legacy@expo.edu',
      phone: '9876599999',
      department: 'ECE',
      semester: 4,
      section: 'A',
      subject: 'Mini Project',
      className: '4th Sem ECE-A',
      isLeader: true,
      qrToken: 'QR_STU_LEG_203',
      present: false,
    });

    // At this point unassigned queue has Team Apex Pro (valid EC Sem 3 AEC) + Team Meridian (legacy invalid)!
    const mixedRoomsRes = await (
      await fetch(`${base}/admin/rooms`, { headers: adminHeaders })
    ).json();
    assert.equal(mixedRoomsRes.autoAllocationStatus.canAllocate, true);

    const legacyItem = mixedRoomsRes.unassigned.find(
      (t: { id: string }) => t.id === 'team_legacy_203',
    );
    const validItem = mixedRoomsRes.unassigned.find(
      (t: { id: string }) => t.id === createdTeam.id,
    );
    assert.equal(validItem.academicEligible, true);
    assert.equal(legacyItem.academicEligible, false);
    assert.ok(legacyItem.academicIssues.some((msg: string) => msg.includes('ECE')));
    assert.ok(legacyItem.academicIssues.some((msg: string) => msg.includes('Mini Project')));

    // Auto-allocate allocates valid Team Apex Pro cleanly while leaving legacy EXP-203 safely untouched!
    const previewRes = await (
      await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();
    assert.equal(previewRes.canAllocateCount, 1);
    assert.equal(previewRes.unallocatedTeams.length, 1);
    assert.equal(previewRes.unallocatedTeams[0].teamCode, 'EXP-203');

    const commitRes = await (
      await fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          mode: 'department_wise',
          previewFingerprint: previewRes.previewFingerprint,
        }),
      })
    ).json();
    assert.equal(commitRes.assigned, 1);

    // Now ONLY EXP-203 remains unassigned -> Auto-allocate unavailable!
    const onlyLegacyRooms = await (
      await fetch(`${base}/admin/rooms`, { headers: adminHeaders })
    ).json();
    assert.equal(onlyLegacyRooms.autoAllocationStatus.canAllocate, false);

    // TEST 9: Update Legacy Team Meridian's Academic Details -> immediately moves to Ready & canAllocate=true!
    const fixLegacyRes = await fetch(`${base}/admin/teams/team_legacy_203`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        department: 'EC',
        academicYear: 2,
        semester: 3,
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuits',
        section: 'A',
        clearIncompatibleRoom: true,
        confirmEvaluationRevalidation: true,
      }),
    });
    assert.equal(fixLegacyRes.status, 200);

    const afterFixRooms = await (
      await fetch(`${base}/admin/rooms`, { headers: adminHeaders })
    ).json();
    assert.equal(afterFixRooms.autoAllocationStatus.canAllocate, true);
    const fixedMeridian = afterFixRooms.unassigned.find(
      (t: { id: string }) => t.id === 'team_legacy_203',
    );
    assert.equal(fixedMeridian.academicEligible, true);
    assert.equal(fixedMeridian.className, '3rd Sem EC-A');

    // TEST 10: Excel Bulk Validation & Import enforces identical Academic Year / Class / Cohort consistency
    const excelRawRows = [
      {
        rowNumber: 2,
        values: {
          'Team ID': 'T_XLS_1',
          'Team Name': 'Excel Squad',
          'Project Title': 'Excel Analytics',
          Department: 'DSA',
          Semester: '1',
          Section: 'B',
          Subject: 'DTI',
          SRN: '24DSA001',
          'Full Name': 'Kiran Verma',
          Email: 'kiran.dsa@expo.edu',
          Phone: '9876544401',
          Role: 'Leader',
        },
        formulaColumns: [],
      },
    ];
    const excelCheck = groupAndValidateRawRows(excelRawRows, {
      existingTeamIds: new Set(),
      existingEmails: new Set(),
      existingSrns: new Set(),
      academicConfig: db.academicConfig,
    });
    assert.equal(excelCheck.teams.length, 1);
    assert.equal(excelCheck.teams[0].academicYear, 1);
    assert.equal(excelCheck.teams[0].subjectCode, 'DTI');
    assert.equal(excelCheck.teams[0].className, '1st Sem DSA-B');

    const bulkImportRes = await fetch(`${base}/admin/teams/bulk-import`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        rows: excelRawRows,
      }),
    });
    assert.equal(bulkImportRes.status, 201);

    // TEST 13: Dynamic Admin Academic Config updates immediately flow into team registration
    const addSubjRes = await fetch(`${base}/admin/academic-config/subjects`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ code: 'GENAI', name: 'Generative AI Systems' }),
    });
    assert.equal(addSubjRes.status, 201);

    const addOfferingRes = await fetch(`${base}/admin/academic-config/offerings`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ departmentCode: 'DSA', semester: 1, subjectCode: 'GENAI' }),
    });
    assert.equal(addOfferingRes.status, 201);

    const newCfgRes = await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        teamName: 'Team GenAI',
        projectTitle: 'Prompt Guard',
        projectDescription: '',
        department: 'DSA',
        academicYear: 1,
        semester: 1,
        section: 'A',
        subject: 'Generative AI Systems',
        subjectCode: 'GENAI',
        className: '1st Sem DSA-A',
        roomNo: '',
        members: [
          {
            studentCode: '24DSA002',
            fullName: 'Tanya Roy',
            email: 'tanya.genai@expo.edu',
            phone: '9876544402',
            isLeader: true,
          },
        ],
      }),
    });
    assert.equal(newCfgRes.status, 201);

    // Disabling GENAI offering rejects new registration cleanly
    const toggleOffRes = await fetch(
      `${base}/admin/academic-config/offerings/${encodeURIComponent('DSA-1-GENAI')}`,
      {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ isActive: false }),
      },
    );
    assert.equal(toggleOffRes.status, 200);

    const rejectedDisabled = await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        teamName: 'Team Blocked',
        projectTitle: 'Blocked App',
        projectDescription: '',
        department: 'DSA',
        academicYear: 1,
        semester: 1,
        section: 'A',
        subject: 'Generative AI Systems',
        subjectCode: 'GENAI',
        className: '1st Sem DSA-A',
        roomNo: '',
        members: [
          {
            studentCode: '24DSA003',
            fullName: 'User Three',
            email: 'user3.genai@expo.edu',
            phone: '9876544403',
            isLeader: true,
          },
        ],
      }),
    });
    assert.equal(rejectedDisabled.status, 400);
  } finally {
    server.close();
  }
});
