import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';

test('Section 16 Simulated End-to-End Exhibition Audit: 62 Teams (25 DBMS, 15 OOPS, 12 AML DBMS, 10 EC VLSI), 7 Rooms, 14 Judge Assignments, 124 Evals, Scoring, 4 Independent Rankings, Toggle & Reports', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');
  const {
    buildEvaluationResultsWorkbook,
    buildRoomAllocationWorkbook,
  } = await import('../src/lib/excelUtils.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  const adminAuthId = await seedTestSupabaseUser({
    email: 'admin.sim@expo.edu',
    password: 'AdminPass99!',
    fullName: 'Audit Admin',
    appUserId: 'usr_sim_admin',
  });
  db.users.push({
    id: 'usr_sim_admin',
    authUserId: adminAuthId,
    authProvider: 'supabase',
    email: 'admin.sim@expo.edu',
    passwordHash: hashPassword('AdminPass99!'),
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'Audit Admin',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });

  const adminLogin = await signInWithSupabasePassword('admin.sim@expo.edu', 'AdminPass99!');
  await bindTabSession({ sessionId: adminLogin.sessionId, userId: 'usr_sim_admin', role: 'admin' });
  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminLogin.accessToken}`,
  };

  const app = createApp();
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  try {
    // 1. Verify all 18 confirmed academic combinations are active on /api/academic-config
    const acCfg = await (await fetch(`${base}/academic-config`)).json();
    assert.equal(acCfg.summary.activeDepartmentsCount, 4);
    assert.equal(acCfg.summary.uniqueSubjectsCount, 11);
    assert.equal(acCfg.summary.activeOfferingsCount, 18);

    // 2. Register 10 rooms of capacity 12 across Block A & B (7 will be occupied by 62 teams, 3 remain empty)
    for (let i = 1; i <= 10; i += 1) {
      const roomNo = i <= 5 ? `A-${200 + i}` : `B-${200 + (i - 5)}`;
      const building = i <= 5 ? 'Block A' : 'Block B';
      const r = await fetch(`${base}/admin/rooms`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ roomNo, building, floor: '2nd Floor', capacity: 12 }),
      });
      assert.equal(r.status, 201);
    }

    // 3. Register exact 62 teams across the 4 cohorts (+ 2 shared multi-subject student leaders in CSE DBMS & OOPS)
    const registerCohortTeams = async (
      prefix: string,
      count: number,
      dept: string,
      sem: number,
      subjCode: string,
      subjName: string,
      sharedLeaders?: Array<{ idx: number; code: string; name: string; email: string; phone: string }>,
    ) => {
      const out: Array<{ id: string; teamCode: string; roomNo: string }> = [];
      for (let i = 1; i <= count; i += 1) {
        const shared = sharedLeaders?.find((s) => s.idx === i);
        const res = await fetch(`${base}/admin/teams`, {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({
            teamName: `${prefix} Team ${i}`,
            projectTitle: `${prefix} Project ${i}`,
            department: dept,
            semester: sem,
            section: i % 2 === 0 ? 'B' : 'A',
            subjectCode: subjCode,
            subject: subjName,
            className: `${sem === 5 ? '5th' : '3rd'} Sem ${dept}-${i % 2 === 0 ? 'B' : 'A'}`,
            members: [
              shared
                ? {
                    studentCode: shared.code,
                    fullName: shared.name,
                    email: shared.email,
                    phone: shared.phone,
                    isLeader: true,
                  }
                : {
                    studentCode: `SRN_${prefix}_${i}_1`,
                    fullName: `${prefix} Lead ${i}`,
                    email: `lead.${prefix.toLowerCase()}.${i}@campus.edu`,
                    phone: `98100${String(10000 + out.length + i)}`,
                    isLeader: true,
                  },
              {
                studentCode: `SRN_${prefix}_${i}_2`,
                fullName: `${prefix} Mem ${i}`,
                email: `mem.${prefix.toLowerCase()}.${i}@campus.edu`,
                phone: `98200${String(10000 + out.length + i)}`,
                isLeader: false,
              },
            ],
          }),
        });
        const body = await res.json();
        assert.equal(res.status, 201, body.error);
        out.push(body.team);
      }
      return out;
    };

    const sharedMulti = [
      { idx: 1, code: '1VX24CS901', name: 'Ananya Shared', email: 'ananya.shared@campus.edu', phone: '9845090101' },
      { idx: 2, code: '1VX24CS902', name: 'Vikram Shared', email: 'vikram.shared@campus.edu', phone: '9845090102' },
    ];

    const cseDbmsTeams = await registerCohortTeams('CSE_DBMS', 25, 'CSE', 3, 'DBMS', 'Database Management Systems', sharedMulti);
    const cseOopsTeams = await registerCohortTeams('CSE_OOPS', 15, 'CSE', 3, 'OOPS', 'Object-Oriented Programming Systems', sharedMulti);
    const amlDbmsTeams = await registerCohortTeams('AML_DBMS', 12, 'AML', 3, 'DBMS', 'Database Management Systems');
    const ecVlsiTeams = await registerCohortTeams('EC_VLSI', 10, 'EC', 5, 'VLSI', 'Very Large Scale Integration');

    assert.equal(cseDbmsTeams.length + cseOopsTeams.length + amlDbmsTeams.length + ecVlsiTeams.length, 62);

    // 4. Auto Allocate Rooms -> strictly 7 occupied rooms across the 4 cohorts, 0 mixing!
    const roomPreviewRes = await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ mode: 'department_wise' }),
    });
    assert.equal(roomPreviewRes.status, 200);
    const roomPreview = await roomPreviewRes.json();
    assert.equal(roomPreview.eligibleCount, 62);
    assert.equal(roomPreview.canAllocateCount, 62);
    assert.equal(roomPreview.roomsRequiredCount, 7);
    assert.equal(roomPreview.academicGroupsCount, 4);

    const roomCommitRes = await fetch(`${base}/admin/rooms/auto-allocate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        mode: 'department_wise',
        previewFingerprint: roomPreview.previewFingerprint,
      }),
    });
    assert.equal(roomCommitRes.status, 200);
    assert.equal((await roomCommitRes.json()).assigned, 62);

    const roomsState = await (await fetch(`${base}/admin/rooms`, { headers: adminHeaders })).json();
    const occupiedRooms = roomsState.rooms.filter((r: { assignedCount: number }) => r.assignedCount > 0);
    assert.equal(occupiedRooms.length, 7);
    assert.equal(occupiedRooms.every((r: { isMixedExisting: boolean }) => !r.isMixedExisting), true);

    // 5. Register sufficient eligible active judges (6 CSE DBMS + 4 CSE OOPS + 2 AML DBMS + 2 EC VLSI = 14) + 1 disabled judge
    const judgeDefs = [
      ...Array.from({ length: 6 }, (_, i) => ({
        fullName: `Judge CSE DBMS ${i + 1}`,
        email: `j.cse.dbms.${i + 1}@panel.org`,
        department: 'CSE',
        subjectExpertise: ['DBMS'],
        eligibleSemesters: [3],
        organization: 'TechUniv',
        expertise: 'Databases',
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        fullName: `Judge CSE OOPS ${i + 1}`,
        email: `j.cse.oops.${i + 1}@panel.org`,
        department: 'CSE',
        subjectExpertise: ['OOPS'],
        eligibleSemesters: [3],
        organization: 'TechUniv',
        expertise: 'OOP Architecture',
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        fullName: `Judge AML DBMS ${i + 1}`,
        email: `j.aml.dbms.${i + 1}@panel.org`,
        department: 'AML',
        subjectExpertise: ['DBMS'],
        eligibleSemesters: [3],
        organization: 'AI Labs',
        expertise: 'Data Engineering',
      })),
      ...Array.from({ length: 2 }, (_, i) => ({
        fullName: `Judge EC VLSI ${i + 1}`,
        email: `j.ec.vlsi.${i + 1}@panel.org`,
        department: 'EC',
        subjectExpertise: ['VLSI'],
        eligibleSemesters: [5],
        organization: 'SiliconCorp',
        expertise: 'RTL & VLSI',
      })),
    ];
    for (const jd of judgeDefs) {
      const r = await fetch(`${base}/admin/judges`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify(jd),
      });
      assert.equal(r.status, 201);
    }

    // Add 1 disabled judge to confirm Auto Assign ignores inactive judges
    const disabledJRes = await fetch(`${base}/admin/judges`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fullName: 'Disabled Judge',
        email: 'disabled.j@panel.org',
        department: 'CSE',
        subjectExpertise: ['DBMS'],
        eligibleSemesters: [3],
        organization: 'Inactive',
        expertise: 'Disabled',
      }),
    });
    const disabledJudgeId = (await disabledJRes.json()).judge.id;
    await fetch(`${base}/admin/judges/${disabledJudgeId}/access`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ enabled: false }),
    });

    // Auto Assign Judges -> 7 occupied rooms * 2 = 14 assignments, 0 on empty rooms
    const jPreview = await (
      await fetch(`${base}/admin/judges/auto-assign/preview`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ allowCrossDepartmentFallback: false }),
      })
    ).json();
    assert.equal(jPreview.summary.occupiedRooms, 7);
    assert.equal(jPreview.summary.emptyRooms, 3);
    assert.equal(jPreview.summary.requiredJudgeAssignments, 14);
    assert.equal(jPreview.summary.proposedNewAssignments, 14);
    assert.equal(jPreview.summary.fullyCoveredRooms, 7);

    const jCommit = await (
      await fetch(`${base}/admin/judges/auto-assign/commit`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ allowCrossDepartmentFallback: false }),
      })
    ).json();
    assert.equal(jCommit.addedAssignments, 14);
    assert.equal(db.judges.find((j) => j.id === disabledJudgeId)!.assignedRooms.length, 0);

    // Check expected evaluations === 124
    const initialEvalPayload = await (await fetch(`${base}/admin/evaluations`, { headers: adminHeaders })).json();
    assert.equal(initialEvalPayload.summary.totalTeams, 62);
    assert.equal(initialEvalPayload.summary.expectedEvaluations, 124);

    // 6. Configure Global 100-pt rubric (2 criteria of max 50 each = 100) + DBMS subject weighted criteria (max 50 w=60, max 50 w=40)
    // Disable default seed criteria first cleanly and use 2 exact criteria summing to 100 for exact 85/91 -> 88 test case
    for (const c of [...db.criteria]) {
      c.isActive = false;
    }
    const cGlobal1 = (
      await (
        await fetch(`${base}/admin/criteria`, {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ name: 'Architecture', description: 'Core design', maxMarks: 50 }),
        })
      ).json()
    ).criteria.find((c: { name: string; isActive?: boolean }) => c.isActive !== false && c.name === 'Architecture')!;
    const cGlobal2 = (
      await (
        await fetch(`${base}/admin/criteria`, {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ name: 'Implementation', description: 'Prototype quality', maxMarks: 50 }),
        })
      ).json()
    ).criteria.find((c: { name: string; isActive?: boolean }) => c.isActive !== false && c.name === 'Implementation')!;

    await fetch(`${base}/admin/criteria`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'DBMS Schema', description: 'Normalization', maxMarks: 50, weightage: 60, subjectCode: 'DBMS' }),
    });
    await fetch(`${base}/admin/criteria`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'DBMS Queries', description: 'Indexing', maxMarks: 50, weightage: 40, subjectCode: 'DBMS' }),
    });

    // Sign up & log in all 14 active judges + volunteer + multi-subject student leader Ananya Shared
    const volRes = await fetch(`${base}/admin/volunteers`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        fullName: 'Audit Volunteer',
        srn: 'VOL_SIM_1',
        email: 'vol.sim@expo.edu',
        phone: '9845088888',
        department: 'CSE',
        semester: 3,
        section: 'A',
      }),
    });
    assert.equal(volRes.status, 201);

    const signupAndLogin = async (fullName: string, email: string, role: string, pass: string) => {
      const s = await fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, role, password: pass }),
      });
      assert.equal(s.status, 201, `Signup failed for ${email}`);
      const l = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: pass, expectedRole: role }),
      });
      assert.equal(l.status, 200);
      return (await l.json()).token as string;
    };

    const stuToken = await signupAndLogin('Ananya Shared', 'ananya.shared@campus.edu', 'student', 'StudentPass99!');
    const volToken = await signupAndLogin('Audit Volunteer', 'vol.sim@expo.edu', 'volunteer', 'VolPass99!');

    const judgeTokens = new Map<string, string>();
    for (const jd of judgeDefs) {
      const tok = await signupAndLogin(jd.fullName, jd.email, 'judge', 'JudgePass99!');
      const judgeObj = db.judges.find((j) => j.email === jd.email)!;
      judgeTokens.set(judgeObj.id, tok);
    }

    // 7. Helper to get room's two judge IDs
    const getRoomJudges = (roomNo: string) =>
      db.judges.filter((j) => j.isActive !== false && j.assignedRooms.includes(roomNo));

    // Score EC_VLSI teams using Global 100-pt rubric to test EXACT Section 08 cases:
    // - Team 0: Judge1=85/100, Judge2=91/100 => Final 88/100 (Rank #1)
    // - Team 1: Judge1=100/100, Judge2=100/100 => Final 100/100 (Wait: let's test Team 1=100, Team 2=0, Team 3=partial 1/2, Team 4=0/2)
    const ecRoomNo = db.teams.find((t) => t.id === ecVlsiTeams[0].id)!.roomNo;
    const [ecJ1, ecJ2] = getRoomJudges(ecRoomNo);
    const ecJ1Tok = judgeTokens.get(ecJ1.id)!;
    const ecJ2Tok = judgeTokens.get(ecJ2.id)!;

    const postSubmit = async (tok: string, teamId: string, scores: Record<string, number>, expectStatus = 200) => {
      const r = await fetch(`${base}/judge/evaluations/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
        body: JSON.stringify({ teamId, scores, comments: 'Evaluated' }),
      });
      assert.equal(r.status, expectStatus, await r.clone().text());
      return await r.json();
    };

    // Validation guards: negative marks, over-max marks, and unauthorized team rejected!
    await postSubmit(ecJ1Tok, ecVlsiTeams[0].id, { [cGlobal1.id]: -5, [cGlobal2.id]: 40 }, 400);
    await postSubmit(ecJ1Tok, ecVlsiTeams[0].id, { [cGlobal1.id]: 55, [cGlobal2.id]: 40 }, 400);
    await postSubmit(ecJ1Tok, cseDbmsTeams[0].id, { [cGlobal1.id]: 40, [cGlobal2.id]: 40 }, 403);

    // Team 0: 85 & 91 -> 88
    await postSubmit(ecJ1Tok, ecVlsiTeams[0].id, { [cGlobal1.id]: 45, [cGlobal2.id]: 40 }); // 85
    await postSubmit(ecJ2Tok, ecVlsiTeams[0].id, { [cGlobal1.id]: 46, [cGlobal2.id]: 45 }); // 91
    // Duplicate submission rejected
    await postSubmit(ecJ1Tok, ecVlsiTeams[0].id, { [cGlobal1.id]: 50, [cGlobal2.id]: 50 }, 409);

    // Team 1: both 100
    await postSubmit(ecJ1Tok, ecVlsiTeams[1].id, { [cGlobal1.id]: 50, [cGlobal2.id]: 50 });
    await postSubmit(ecJ2Tok, ecVlsiTeams[1].id, { [cGlobal1.id]: 50, [cGlobal2.id]: 50 });

    // Team 2: both 0
    await postSubmit(ecJ1Tok, ecVlsiTeams[2].id, { [cGlobal1.id]: 0, [cGlobal2.id]: 0 });
    await postSubmit(ecJ2Tok, ecVlsiTeams[2].id, { [cGlobal1.id]: 0, [cGlobal2.id]: 0 });

    // Team 3: only 1 of 2 judges submits (PARTIALLY_EVALUATED) + Team 4 has Draft only
    await postSubmit(ecJ1Tok, ecVlsiTeams[3].id, { [cGlobal1.id]: 49, [cGlobal2.id]: 49 });
    const draftRes = await fetch(`${base}/judge/evaluations/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ecJ1Tok}` },
      body: JSON.stringify({ teamId: ecVlsiTeams[4].id, scores: { [cGlobal1.id]: 30 }, comments: 'Draft' }),
    });
    assert.equal(draftRes.status, 200);

    // Evaluate top teams in the other 3 cohorts so all 4 cohorts produce independent #1 rankings!
    const evalCohortTop2 = async (tAId: string, tBId: string, pA: number, pB: number) => {
      const rA = db.teams.find((t) => t.id === tAId)!.roomNo;
      const rB = db.teams.find((t) => t.id === tBId)!.roomNo;
      for (const [tid, rm, pct] of [[tAId, rA, pA], [tBId, rB, pB]] as const) {
        const [j1, j2] = getRoomJudges(rm);
        const tok1 = judgeTokens.get(j1.id)!;
        const tok2 = judgeTokens.get(j2.id)!;
        const ws = await (await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${tok1}` } })).json();
        const crits = ws.teams.find((x: { id: string }) => x.id === tid).criteria;
        const scores: Record<string, number> = {};
        for (const c of crits) scores[c.id] = Math.round((c.maxMarks * pct) / 100);
        await postSubmit(tok1, tid, scores);
        await postSubmit(tok2, tid, scores);
      }
    };

    await evalCohortTop2(cseDbmsTeams[0].id, cseDbmsTeams[1].id, 90, 76);
    await evalCohortTop2(cseOopsTeams[0].id, cseOopsTeams[1].id, 94, 82);
    await evalCohortTop2(amlDbmsTeams[0].id, amlDbmsTeams[1].id, 84, 70);

    const adminEval = await (await fetch(`${base}/admin/evaluations`, { headers: adminHeaders })).json();
    const rowEc88 = adminEval.rows.find((r: { teamId: string }) => r.teamId === ecVlsiTeams[0].id);
    const rowEc100 = adminEval.rows.find((r: { teamId: string }) => r.teamId === ecVlsiTeams[1].id);
    const rowEcZero = adminEval.rows.find((r: { teamId: string }) => r.teamId === ecVlsiTeams[2].id);
    const rowEcPartial = adminEval.rows.find((r: { teamId: string }) => r.teamId === ecVlsiTeams[3].id);
    const rowEcDraftOnly = adminEval.rows.find((r: { teamId: string }) => r.teamId === ecVlsiTeams[4].id);

    // Exact Section 08 checks
    assert.equal(rowEc88.finalScore, 88);
    assert.equal(rowEc88.status, 'COMPLETED');
    assert.equal(rowEc88.officialRank, 2); // behind 100
    assert.equal(rowEc100.finalScore, 100);
    assert.equal(rowEc100.officialRank, 1);
    assert.equal(rowEcZero.finalScore, 0);
    assert.equal(rowEcZero.isFinalPublished, true);
    assert.equal(rowEcZero.officialRank, 3);
    assert.equal(rowEcPartial.status, 'PARTIALLY_EVALUATED');
    assert.equal(rowEcPartial.isFinalPublished, false);
    assert.equal(rowEcPartial.finalScore, null);
    assert.equal(rowEcPartial.officialRank, null);
    assert.equal(rowEcDraftOnly.status, 'NOT_STARTED');
    assert.equal(rowEcDraftOnly.submittedCount, 0);

    // All 4 cohorts have independent #1 winners!
    assert.equal(adminEval.rows.find((r: { teamId: string }) => r.teamId === cseDbmsTeams[0].id).officialRank, 1);
    assert.equal(adminEval.rows.find((r: { teamId: string }) => r.teamId === cseOopsTeams[0].id).officialRank, 1);
    assert.equal(adminEval.rows.find((r: { teamId: string }) => r.teamId === amlDbmsTeams[0].id).officialRank, 1);
    assert.equal(rowEc100.officialRank, 1);

    // 8. Volunteer Attendance + Multi-Subject Unique Distinction + Invalid QR Rejection
    const badQrRes = await fetch(`${base}/volunteer/lookup-team`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ code: 'NON_EXISTENT_QR_999' }),
    });
    assert.equal(badQrRes.status, 404);

    const ananyaDbmsMember = db.members.find((m) => m.teamId === cseDbmsTeams[0].id && m.email === 'ananya.shared@campus.edu')!;
    const ananyaOopsMember = db.members.find((m) => m.teamId === cseOopsTeams[0].id && m.email === 'ananya.shared@campus.edu')!;
    await fetch(`${base}/volunteer/mark-attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ studentIds: [ananyaDbmsMember.id], present: true }),
    });
    assert.equal(db.members.find((m) => m.id === ananyaDbmsMember.id)!.present, true);
    assert.equal(db.members.find((m) => m.id === ananyaOopsMember.id)!.present, false);

    const attList = await (await fetch(`${base}/volunteer/attendance-list`, { headers: { Authorization: `Bearer ${volToken}` } })).json();
    assert.equal(attList.totalEnrolled, 124); // 62 teams * 2 members
    assert.equal(attList.uniqueEnrolled, 122); // 2 shared multi-subject students!
    assert.equal(attList.multiSubjectRegistrations, 2);
    assert.equal(attList.totalPresent, 1);
    assert.equal(attList.uniquePresent, 1);

    // 9. Certificate ON/OFF Preservation & Team-Scoped Check
    await fetch(`${base}/admin/teams/${cseDbmsTeams[0].id}/certificate-toggle`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ approved: true }),
    });
    assert.equal((await fetch(`${base}/student/certificates/archive/bundle?teamId=${cseDbmsTeams[0].id}`, { headers: { Authorization: `Bearer ${stuToken}` } })).status, 200);
    assert.equal((await fetch(`${base}/student/certificates/archive/bundle?teamId=${cseOopsTeams[0].id}`, { headers: { Authorization: `Bearer ${stuToken}` } })).status, 403);

    // Turn OFF global toggle -> blocked 403, then back ON -> restored 200 cleanly
    await fetch(`${base}/admin/certificate-access`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal((await fetch(`${base}/student/certificates/archive/bundle?teamId=${cseDbmsTeams[0].id}`, { headers: { Authorization: `Bearer ${stuToken}` } })).status, 403);
    await fetch(`${base}/admin/certificate-access`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal((await fetch(`${base}/student/certificates/archive/bundle?teamId=${cseDbmsTeams[0].id}`, { headers: { Authorization: `Bearer ${stuToken}` } })).status, 200);

    // 10. Section 11 Reports & Excel Workbook Generation (Including Subject Criteria & Empty-Data handling)
    const evalWbBytes = await buildEvaluationResultsWorkbook({
      rows: adminEval.rows,
      submissions: adminEval.submissions,
      judgeProgress: adminEval.judgeProgress,
      criteria: adminEval.criteria,
      subjectCriteria: adminEval.subjectCriteria,
      roundName: adminEval.evaluationConfig.roundName,
    });
    const evalWb = XLSX.read(evalWbBytes, { type: 'array' });
    assert.deepEqual(evalWb.SheetNames, ['Team Rankings', 'Judge-Wise Marks', 'Evaluation Progress', 'Detailed Criteria']);
    const judgeMarksSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(evalWb.Sheets['Judge-Wise Marks']);
    assert.equal(judgeMarksSheet.length, adminEval.submissions.filter((s: { status: string }) => s.status === 'submitted').length);
    // Verify custom DBMS subject criterion column populated cleanly!
    const dbmsRow = judgeMarksSheet.find((r) => r['Subject'] && String(r['Subject']).includes('DBMS'))!;
    assert.ok(dbmsRow);
    assert.equal(typeof dbmsRow['[DBMS] DBMS Schema (50)'], 'number');

    // Verify empty workbook generation doesn't throw
    const emptyEvalBytes = await buildEvaluationResultsWorkbook({
      rows: [],
      submissions: [],
      judgeProgress: [],
      criteria: [],
      subjectCriteria: {},
    });
    assert.ok(emptyEvalBytes.byteLength > 100);
    const emptyRoomBytes = await buildRoomAllocationWorkbook({ rooms: [], unassigned: [] });
    assert.ok(emptyRoomBytes.byteLength > 100);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    delete process.env.INNOVNEXUS_TEST_MEMORY;
  }
});
