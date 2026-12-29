import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

test('Complete Academic Segregation Hierarchy (Dept -> Year -> Sem -> Subject -> Sec -> Room -> Judge -> Rubric -> Cohort Rank -> Multi-Subject Sync)', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const {
    createDefaultAcademicConfig,
    resolveAcademicSelection,
    semesterToAcademicYear,
    buildAcademicGroupKey,
  } = await import('../src/shared/academicConfig.ts');
  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');
  const { parseTeamsExcelBuffer, buildTeamImportErrorReportBuffer, generateTeamImportTemplateBuffer } = await import('../src/lib/excelUtils.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  // Seed Admin
  const adminAuthId = await seedTestSupabaseUser({
    email: 'admin.seg@expo.edu',
    password: 'AdminPass99!',
    fullName: 'Segregation Admin',
    appUserId: 'usr_seg_admin',
  });
  db.users.push({
    id: 'usr_seg_admin',
    authUserId: adminAuthId,
    authProvider: 'supabase',
    email: 'admin.seg@expo.edu',
    passwordHash: hashPassword('AdminPass99!'),
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'Segregation Admin',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });

  const adminLogin = await signInWithSupabasePassword('admin.seg@expo.edu', 'AdminPass99!');
  await bindTabSession({ sessionId: adminLogin.sessionId, userId: 'usr_seg_admin', role: 'admin' });
  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminLogin.accessToken}`,
  };

  const app = createApp();
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  try {
    // 1. MASTER ACADEMIC CONFIGURATION VERIFICATION (4 Depts, 11 Unique Subjects, 18 Combinations)
    const defCfg = createDefaultAcademicConfig();
    assert.equal(defCfg.departments.length, 4);
    assert.equal(defCfg.subjects.length, 11);
    assert.equal(defCfg.offerings.length, 18);
    assert.equal(semesterToAcademicYear(1), 1);
    assert.equal(semesterToAcademicYear(3), 2);
    assert.equal(semesterToAcademicYear(5), 3);

    // DTI exists in CSE & DSA only, not AML/EC; shared subjects stay code-unique
    assert.equal(resolveAcademicSelection(defCfg, { department: 'CSE', semester: 1, subject: 'DTI' }).valid, true);
    assert.equal(resolveAcademicSelection(defCfg, { department: 'DSA', semester: 1, subject: 'DTI' }).valid, true);
    assert.equal(resolveAcademicSelection(defCfg, { department: 'AML', semester: 1, subject: 'DTI' }).valid, false);
    assert.equal(resolveAcademicSelection(defCfg, { department: 'EC', semester: 5, subject: 'ML' }).valid, false);
    assert.equal(resolveAcademicSelection(defCfg, { department: 'CSE', semester: 3, subject: 'Project Expo' }).valid, false);

    const cfgRes = await fetch(`${base}/academic-config`, { headers: adminHeaders });
    assert.equal(cfgRes.status, 200);
    const cfgBody = await cfgRes.json();
    assert.equal(cfgBody.summary.activeDepartmentsCount, 4);
    assert.equal(cfgBody.summary.uniqueSubjectsCount, 11);
    assert.equal(cfgBody.summary.activeOfferingsCount, 18);

    // 2. REJECT INVALID TEAM REGISTRATION COMBO
    const badTeamRes = await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        teamName: 'Invalid Combo',
        projectTitle: 'Invalid Subject Test',
        department: 'DSA',
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem DSA-A',
        members: [
          {
            studentCode: '1DS24CS001',
            fullName: 'Bad Student',
            email: 'bad.combo@campus.edu',
            phone: '9800000001',
            isLeader: true,
          },
        ],
      }),
    });
    assert.equal(badTeamRes.status, 400);

    // 3. CREATE ROOMS FOR SEGREGATED ALLOCATION
    for (const [roomNo, building, floor, capacity] of [
      ['A-201', 'Block A', '2nd Floor', 2],
      ['A-202', 'Block A', '2nd Floor', 2],
      ['A-203', 'Block A', '2nd Floor', 2],
      ['A-204', 'Block A', '2nd Floor', 2],
      ['B-101', 'Block B', '1st Floor', 2],
      ['B-102', 'Block B', '1st Floor', 2],
      ['C-301', 'Block C', '3rd Floor', 2], // empty room to test judge skip
    ] as const) {
      const r = await fetch(`${base}/admin/rooms`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomNo, building, floor, capacity }),
      });
      assert.equal(r.status, 201);
    }

    // 4. REGISTER TEAMS + MULTI-SUBJECT STUDENT ("Prerit" in BOTH CSE Sem 3 DBMS & CSE Sem 3 OOPS)
    const registerTeam = async (payload: Record<string, unknown>, expectedStatus = 201) => {
      const res = await fetch(`${base}/admin/teams`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      assert.equal(res.status, expectedStatus, json.error || `Expected ${expectedStatus}`);
      return json;
    };

    // Cohort 1: CSE Sem 3 DBMS (2 teams across Sec A & Sec B -> MUST share 1 room of cap 2!)
    const tDbms1 = (
      await registerTeam({
        teamName: 'DBMS Query Ninjas',
        projectTitle: 'Distributed B+Tree Index',
        department: 'CSE',
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-A',
        members: [
          { studentCode: '1VX24CS042', fullName: 'Prerit', email: 'prerit@campus.edu', phone: '9845011111', isLeader: true },
          { studentCode: '1VX24CS043', fullName: 'Aarav', email: 'aarav@campus.edu', phone: '9845011112', isLeader: false },
        ],
      })
    ).team;

    const tDbms2 = (
      await registerTeam({
        teamName: 'DBMS Storage Core',
        projectTitle: 'MVCC Transaction Monitor',
        department: 'CSE',
        semester: 3,
        section: 'B',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-B',
        members: [
          { studentCode: '1VX24CS044', fullName: 'Diya', email: 'diya@campus.edu', phone: '9845011113', isLeader: true },
        ],
      })
    ).team;

    // Duplicate registration of Prerit in the SAME subject (CSE Sem 3 DBMS) MUST fail!
    await registerTeam(
      {
        teamName: 'DBMS Duplicate Attempt',
        projectTitle: 'Duplicate Check',
        department: 'CSE',
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-A',
        members: [
          { studentCode: '1VX24CS042', fullName: 'Prerit', email: 'prerit@campus.edu', phone: '9845011111', isLeader: true },
        ],
      },
      409,
    );

    // Cohort 2: CSE Sem 3 OOPS — Prerit ALSO leads a team here! (Must succeed cleanly!)
    const tOops1 = (
      await registerTeam({
        teamName: 'OOPS Design Patterns',
        projectTitle: 'Plugin AST Refactor Engine',
        department: 'CSE',
        semester: 3,
        section: 'A',
        subjectCode: 'OOPS',
        subject: 'Object-Oriented Programming Systems',
        className: '3rd Sem CSE-A',
        members: [
          { studentCode: '1VX24CS042', fullName: 'Prerit', email: 'prerit@campus.edu', phone: '9845011111', isLeader: true },
          { studentCode: '1VX24CS045', fullName: 'Neha', email: 'neha@campus.edu', phone: '9845011114', isLeader: false },
        ],
      })
    ).team;

    // Cohort 3: AML Sem 3 DBMS (Same subject DBMS, different department AML -> MUST get separate room & ranking!)
    const tAmlDbms = (
      await registerTeam({
        teamName: 'AML Data Lake',
        projectTitle: 'Vector Column Store',
        department: 'AML',
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem AML-A',
        members: [
          { studentCode: '1VX24AL010', fullName: 'Rohan', email: 'rohan@campus.edu', phone: '9845022221', isLeader: true },
        ],
      })
    ).team;

    // Cohort 4: DSA Sem 1 DTI
    const tDsaDti = (
      await registerTeam({
        teamName: 'DSA Civic Canvas',
        projectTitle: 'Transit Accessibility Map',
        department: 'DSA',
        semester: 1,
        section: 'A',
        subjectCode: 'DTI',
        subject: 'Design Thinking and Innovation',
        className: '1st Sem DSA-A',
        members: [
          { studentCode: '1VX25DS001', fullName: 'Kabir', email: 'kabir@campus.edu', phone: '9845033331', isLeader: true },
        ],
      })
    ).team;

    // Verify Prerit's 2 registrations received distinct globally unique QR tokens
    const preritRows = db.members.filter((m) => m.email.toLowerCase() === 'prerit@campus.edu');
    assert.equal(preritRows.length, 2);
    assert.notEqual(preritRows[0].qrToken, preritRows[1].qrToken);

    // 5. EXCEL VALIDATION & ERROR REPORT CHECK
    const tplBuf = await generateTeamImportTemplateBuffer(5);
    const wb = XLSX.read(tplBuf, { type: 'array' });
    const ws = wb.Sheets.Teams;
    XLSX.utils.sheet_add_aoa(
      ws,
      [
        ['EX901', 'Bad Excel Combo', 'Invalid Test', 'EC', 5, 'A', 'ML', '1VX24EC099', 'Bad Lead', 'bad.xl@campus.edu', '9845099001', 'Leader'],
        ['EX902', 'Valid EC VLSI', 'Low Power Adder', 'EC', 5, 'A', 'VLSI', '1VX24EC010', 'Sana', 'sana@campus.edu', '9845099002', 'Leader'],
      ],
      { origin: 'A2' },
    );
    const badParsed = await parseTeamsExcelBuffer(
      XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
      undefined,
      { academicConfig: defCfg },
    );
    assert.equal(badParsed.fatalError, null);
    assert.ok(badParsed.analysis);
    assert.equal(badParsed.analysis.invalidTeamIds.has('EX901'), true);
    assert.equal(
      badParsed.analysis.issues.some((i) => i.teamId === 'EX901' && i.column === 'Subject'),
      true,
    );
    assert.equal(badParsed.analysis.validTeamsCount, 1);
    const errReportBytes = await buildTeamImportErrorReportBuffer(badParsed.analysis.issues);
    assert.ok(errReportBytes.byteLength > 100);

    // 6. AUTO ROOM ALLOCATION (CSE+3+DBMS share across Sec A & B; OOPS, AML+DBMS, DSA+DTI strictly segregated)
    const previewRes = await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ mode: 'department_wise' }),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.eligibleCount, 5);
    assert.equal(preview.canAllocateCount, 5);
    assert.ok(preview.academicGroupsCount >= 4);
    assert.ok(typeof preview.previewFingerprint === 'string' && preview.previewFingerprint.length > 0);
    assert.equal(preview.unusedSegregationCapacity >= 3, true);

    const commitRes = await fetch(`${base}/admin/rooms/auto-allocate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        mode: 'department_wise',
        previewFingerprint: preview.previewFingerprint,
      }),
    });
    assert.equal(commitRes.status, 200);
    const commitBody = await commitRes.json();
    assert.equal(commitBody.assigned, 5);

    // Confirm CSE Sem 3 DBMS Sec A & B shared A-201, while OOPS, AML DBMS, DSA DTI are in DIFFERENT rooms!
    const roomDbms1 = db.teams.find((t) => t.id === tDbms1.id)!.roomNo;
    const roomDbms2 = db.teams.find((t) => t.id === tDbms2.id)!.roomNo;
    const roomOops = db.teams.find((t) => t.id === tOops1.id)!.roomNo;
    const roomAml = db.teams.find((t) => t.id === tAmlDbms.id)!.roomNo;
    const roomDsa = db.teams.find((t) => t.id === tDsaDti.id)!.roomNo;

    assert.equal(roomDbms1, roomDbms2);
    assert.equal(new Set([roomDbms1, roomOops, roomAml, roomDsa]).size, 4);

    // Manual cross-subject move into occupied room MUST return 409 unless allowOverride: true
    const conflictMove = await fetch(`${base}/admin/rooms/assign`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ teamId: tOops1.id, roomNo: roomAml }),
    });
    assert.equal(conflictMove.status, 409);

    // 7. SUBJECT-EXPERTISE JUDGE CREATION & AUTO ASSIGN JUDGES (2 per occupied room)
    const judgePayloads = [
      { fullName: 'Dr. CSE DBMS 1', email: 'j.cse.dbms1@expo.edu', department: 'CSE', subjectExpertise: ['DBMS'], eligibleSemesters: [3], organization: 'RVCE', expertise: 'Databases' },
      { fullName: 'Dr. CSE DBMS 2', email: 'j.cse.dbms2@expo.edu', department: 'CSE', subjectExpertise: ['DBMS'], eligibleSemesters: [3], organization: 'PES', expertise: 'SQL Engines' },
      { fullName: 'Dr. CSE OOPS 1', email: 'j.cse.oops1@expo.edu', department: 'CSE', subjectExpertise: ['OOPS'], eligibleSemesters: [3], organization: 'BMS', expertise: 'Design Patterns' },
      { fullName: 'Dr. CSE OOPS 2', email: 'j.cse.oops2@expo.edu', department: 'CSE', subjectExpertise: ['OOPS'], eligibleSemesters: [3], organization: 'MSRIT', expertise: 'OOP' },
      { fullName: 'Dr. AML DBMS 1', email: 'j.aml.dbms1@expo.edu', department: 'AML', subjectExpertise: ['DBMS'], eligibleSemesters: [3], organization: 'IISc', expertise: 'Vector DB' },
      { fullName: 'Dr. AML DBMS 2', email: 'j.aml.dbms2@expo.edu', department: 'AML', subjectExpertise: ['DBMS'], eligibleSemesters: [3], organization: 'IIIT', expertise: 'Data Systems' },
      { fullName: 'Dr. DSA DTI 1', email: 'j.dsa.dti1@expo.edu', department: 'DSA', subjectExpertise: ['DTI'], eligibleSemesters: [1], organization: 'NID', expertise: 'Design Thinking' },
      { fullName: 'Dr. DSA DTI 2', email: 'j.dsa.dti2@expo.edu', department: 'DSA', subjectExpertise: ['DTI'], eligibleSemesters: [1], organization: 'IIT', expertise: 'Product UX' },
    ];
    for (const jp of judgePayloads) {
      const r = await fetch(`${base}/admin/judges`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify(jp),
      });
      assert.equal(r.status, 201);
    }

    const jPreviewRes = await fetch(`${base}/admin/judges/auto-assign/preview`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ allowCrossDepartmentFallback: false }),
    });
    assert.equal(jPreviewRes.status, 200);
    const jPreview = await jPreviewRes.json();
    assert.equal(jPreview.summary.occupiedRooms, 4);
    assert.equal(jPreview.summary.fullyCoveredRooms, 4);
    assert.equal(jPreview.summary.proposedNewAssignments, 8);

    const jCommitRes = await fetch(`${base}/admin/judges/auto-assign/commit`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ allowCrossDepartmentFallback: false }),
    });
    assert.equal(jCommitRes.status, 200);

    // Verify DBMS judges got ONLY the DBMS rooms (not OOPS/DTI) and empty room C-301 got 0 judges!
    const cseDbmsJudge1 = db.judges.find((j) => j.email === 'j.cse.dbms1@expo.edu')!;
    const amlDbmsJudge1 = db.judges.find((j) => j.email === 'j.aml.dbms1@expo.edu')!;
    assert.ok(cseDbmsJudge1.assignedRooms.includes(roomDbms1));
    assert.ok(!cseDbmsJudge1.assignedRooms.includes(roomOops));
    assert.ok(amlDbmsJudge1.assignedRooms.includes(roomAml));
    assert.equal(db.judges.some((j) => j.assignedRooms.includes('C-301')), false);

    // 8. SUBJECT-SPECIFIC WEIGHTED CRITERIA (DBMS custom weighted rubric vs OOPS Global fallback)
    const dbmsCrit1Res = await fetch(`${base}/admin/criteria`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Schema Normalization & ACID',
        description: '3NF, indexing, concurrency',
        maxMarks: 50,
        weightage: 60,
        subjectCode: 'DBMS',
      }),
    });
    assert.equal(dbmsCrit1Res.status, 201);
    const dbmsCrit2Res = await fetch(`${base}/admin/criteria`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Query Optimization & Demo',
        description: 'Explain plans & throughput',
        maxMarks: 50,
        weightage: 40,
        subjectCode: 'DBMS',
      }),
    });
    assert.equal(dbmsCrit2Res.status, 201);

    // 9. SIGN UP & LOGIN PRERIT (1 ACCOUNT -> 2 PROJECTS), 1 VOLUNTEER & 6 EVALUATING JUDGES
    const volRes = await fetch(`${base}/admin/volunteers`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fullName: 'Desk Coordinator',
        srn: 'VOL901',
        email: 'vol.seg@expo.edu',
        phone: '9845077777',
        department: 'CSE',
        semester: 3,
        section: 'A',
      }),
    });
    assert.equal(volRes.status, 201);

    for (const [fullName, email, role, pass] of [
      ['Prerit', 'prerit@campus.edu', 'student', 'StudentPass99!'],
      ['Desk Coordinator', 'vol.seg@expo.edu', 'volunteer', 'VolPass99!'],
      ['Dr. CSE DBMS 1', 'j.cse.dbms1@expo.edu', 'judge', 'JudgePass99!'],
      ['Dr. CSE DBMS 2', 'j.cse.dbms2@expo.edu', 'judge', 'JudgePass99!'],
      ['Dr. CSE OOPS 1', 'j.cse.oops1@expo.edu', 'judge', 'JudgePass99!'],
      ['Dr. CSE OOPS 2', 'j.cse.oops2@expo.edu', 'judge', 'JudgePass99!'],
      ['Dr. AML DBMS 1', 'j.aml.dbms1@expo.edu', 'judge', 'JudgePass99!'],
      ['Dr. AML DBMS 2', 'j.aml.dbms2@expo.edu', 'judge', 'JudgePass99!'],
    ] as const) {
      const sr = await fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, role, password: pass }),
      });
      assert.equal(sr.status, 201, `Signup failed for ${email}`);
    }

    const loginRole = async (email: string, password: string, expectedRole: string) => {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, expectedRole }),
      });
      assert.equal(r.status, 200);
      return (await r.json()).token as string;
    };

    const [stuTok, volTok, jCseD1Tok, jCseD2Tok, jCseO1Tok, jCseO2Tok, jAmlD1Tok, jAmlD2Tok] = await Promise.all([
      loginRole('prerit@campus.edu', 'StudentPass99!', 'student'),
      loginRole('vol.seg@expo.edu', 'VolPass99!', 'volunteer'),
      loginRole('j.cse.dbms1@expo.edu', 'JudgePass99!', 'judge'),
      loginRole('j.cse.dbms2@expo.edu', 'JudgePass99!', 'judge'),
      loginRole('j.cse.oops1@expo.edu', 'JudgePass99!', 'judge'),
      loginRole('j.cse.oops2@expo.edu', 'JudgePass99!', 'judge'),
      loginRole('j.aml.dbms1@expo.edu', 'JudgePass99!', 'judge'),
      loginRole('j.aml.dbms2@expo.edu', 'JudgePass99!', 'judge'),
    ]);

    // Verify Prerit sees BOTH subject projects in /student/me and can query each independently
    const stuMeAll = await (await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stuTok}` } })).json();
    assert.equal(stuMeAll.registrations.length, 2);
    const stuMeOops = await (
      await fetch(`${base}/student/me?teamId=${encodeURIComponent(tOops1.id)}`, {
        headers: { Authorization: `Bearer ${stuTok}` },
      })
    ).json();
    assert.equal(stuMeOops.team.id, tOops1.id);
    assert.equal(stuMeOops.team.subjectCode, 'OOPS');
    assert.equal(stuMeOops.team.roomNo, roomOops);

    // 10. VOLUNTEER CHECK-IN ISOLATION (Marking Prerit present in DBMS QR must NOT mark OOPS present!)
    const preritDbmsMember = preritRows.find((m) => m.teamId === tDbms1.id)!;
    const preritOopsMember = preritRows.find((m) => m.teamId === tOops1.id)!;
    const qrLookupDbms = await (
      await fetch(`${base}/volunteer/lookup-team`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volTok}` },
        body: JSON.stringify({ code: preritDbmsMember.qrToken }),
      })
    ).json();
    assert.equal(qrLookupDbms.team.id, tDbms1.id);
    await fetch(`${base}/volunteer/mark-attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volTok}` },
      body: JSON.stringify({ studentIds: [preritDbmsMember.id], present: true }),
    });
    assert.equal(db.members.find((m) => m.id === preritDbmsMember.id)!.present, true);
    assert.equal(db.members.find((m) => m.id === preritOopsMember.id)!.present, false);

    // 11. JUDGE WORKSPACE SUBJECT RUBRIC + DUAL-JUDGE EVALUATION + INDEPENDENT COHORT RANKING
    const jCseD1Ws = await (await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${jCseD1Tok}` } })).json();
    const jCseO1Ws = await (await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${jCseO1Tok}` } })).json();
    const jAmlD1Ws = await (await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${jAmlD1Tok}` } })).json();

    assert.equal(jCseD1Ws.teams.length, 2);
    assert.equal(jCseD1Ws.teams[0].criteria.length, 2); // DBMS custom 2 criteria!
    assert.equal(jCseO1Ws.teams[0].criteria.length, db.criteria.filter((c) => c.isActive !== false).length); // OOPS inherits Global Default!

    const [dCrit1, dCrit2] = jCseD1Ws.teams[0].criteria;
    const submitScores = async (tok: string, teamId: string, scores: Record<string, number>) => {
      const r = await fetch(`${base}/judge/evaluations/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify({ teamId, scores, comments: 'Strong demo.' }),
      });
      assert.equal(r.status, 200);
      return await r.json();
    };

    // CSE DBMS: Team 1 scores 50/50 & 25/50 (weighted: 100%*0.6 + 50%*0.4 = 80%), Team 2 scores 40/50 & 40/50 (80% -> tied #1!)
    // Actually give Team 1 80% exact and Team 2 70% exact so rank #1 & #2 cleanly verified:
    await submitScores(jCseD1Tok, tDbms1.id, { [dCrit1.id]: 50, [dCrit2.id]: 25 }); // 80%
    await submitScores(jCseD2Tok, tDbms1.id, { [dCrit1.id]: 50, [dCrit2.id]: 25 }); // 80%
    await submitScores(jCseD1Tok, tDbms2.id, { [dCrit1.id]: 40, [dCrit2.id]: 25 }); // 40/50=80%*0.6=48 + 25/50=50%*0.4=20 => 68%
    await submitScores(jCseD2Tok, tDbms2.id, { [dCrit1.id]: 40, [dCrit2.id]: 25 }); // 68%

    // AML DBMS gets 90% -> MUST still be Rank #1 in AML DBMS without displacing CSE DBMS #1!
    const amlCrits = jAmlD1Ws.teams[0].criteria;
    await submitScores(jAmlD1Tok, tAmlDbms.id, { [amlCrits[0].id]: 45, [amlCrits[1].id]: 45 }); // 90%
    await submitScores(jAmlD2Tok, tAmlDbms.id, { [amlCrits[0].id]: 45, [amlCrits[1].id]: 45 }); // 90%

    // CSE OOPS gets 70% -> MUST be Rank #1 in CSE OOPS!
    const oopsCrits = jCseO1Ws.teams[0].criteria;
    const oopsScores: Record<string, number> = {};
    for (const oc of oopsCrits) oopsScores[oc.id] = Math.round(oc.maxMarks * 0.7);
    await submitScores(jCseO1Tok, tOops1.id, oopsScores);
    await submitScores(jCseO2Tok, tOops1.id, oopsScores);

    const evalPayload = await (await fetch(`${base}/admin/evaluations`, { headers: adminHeaders })).json();
    const rowDbms1 = evalPayload.rows.find((r: { teamId: string }) => r.teamId === tDbms1.id);
    const rowDbms2 = evalPayload.rows.find((r: { teamId: string }) => r.teamId === tDbms2.id);
    const rowAml = evalPayload.rows.find((r: { teamId: string }) => r.teamId === tAmlDbms.id);
    const rowOops = evalPayload.rows.find((r: { teamId: string }) => r.teamId === tOops1.id);

    assert.equal(rowDbms1.avgPercentage, 80);
    assert.equal(rowDbms1.officialRank, 1);
    assert.equal(rowDbms2.avgPercentage, 68);
    assert.equal(rowDbms2.officialRank, 2);
    assert.equal(rowAml.officialRank, 1);
    assert.equal(rowOops.officialRank, 1);
    assert.notEqual(rowDbms1.rankingGroupKey, rowAml.rankingGroupKey);
    assert.notEqual(rowDbms1.rankingGroupKey, rowOops.rankingGroupKey);
    assert.equal(buildAcademicGroupKey('CSE', 3, 'DBMS'), 'CSE::3::DBMS');

    // 12. ADMIN OVERVIEW FILTERS + UNIQUE STUDENT DEDUPLICATION
    const overviewAll = await (await fetch(`${base}/admin/overview`, { headers: adminHeaders })).json();
    assert.equal(overviewAll.stats.totalTeams, 5);
    assert.equal(overviewAll.stats.totalStudents, 7); // 7 total registrations (Prerit x2 + Aarav + Diya + Neha + Rohan + Kabir)
    assert.equal(overviewAll.stats.uniqueStudents, 6); // 6 unique humans!
    assert.equal(overviewAll.stats.multiSubjectStudents, 1);

    const overviewFiltered = await (
      await fetch(`${base}/admin/overview?department=CSE&semester=3&subject=DBMS`, { headers: adminHeaders })
    ).json();
    assert.equal(overviewFiltered.stats.totalTeams, 2);
    assert.equal(overviewFiltered.stats.totalStudents, 3);
    assert.equal(overviewFiltered.stats.uniqueStudents, 3);

    // 13. CERTIFICATES: RELEASE ONLY DBMS TEAM -> VERIFY TEAM-SCOPED CERTIFICATE ENFORCEMENT
    await fetch(`${base}/admin/teams/${tDbms1.id}/certificate-toggle`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ approved: true }),
    });

    const certDbmsOk = await fetch(`${base}/student/certificates/archive/bundle?teamId=${tDbms1.id}`, {
      headers: { Authorization: `Bearer ${stuTok}` },
    });
    assert.equal(certDbmsOk.status, 200);

    const certOopsBlocked = await fetch(`${base}/student/certificates/archive/bundle?teamId=${tOops1.id}`, {
      headers: { Authorization: `Bearer ${stuTok}` },
    });
    assert.equal(certOopsBlocked.status, 403);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    delete process.env.INNOVNEXUS_TEST_MEMORY;
  }
});
