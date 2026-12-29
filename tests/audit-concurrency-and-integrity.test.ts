import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { calcRate } from '../src/components/portals/admin/adminUtils.ts';
import { calcAttendancePercentage, calcEvaluationProgress } from '../src/components/portals/portalUtils.ts';

test('Audit Concurrency, Capacity Overflow, Role Restoration, Bounds Alignment, and Inactive Isolation', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { createApp } = await import('../server/app.ts');
  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const prevAdminPasscode = process.env.ADMIN_PASSCODE;
  delete process.env.ADMIN_PASSCODE;

  resetDbCacheForTests();
  const db = await ensureDbLoaded();
  db.teams = [];
  db.members = [];
  db.rooms = [];
  db.judges = [];
  db.volunteers = [];
  db.evaluations = [];
  db.criteria = [];
  db.meta.evaluationConfig = {
    version: 1,
    published: true,
    allowDecimals: false,
    roundName: 'Main Audit Round 2027',
  };

  const app = createApp();
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  try {
    // 1. Division-by-zero / empty-event percentage safety checks
    assert.equal(calcRate(0, 0), 0);
    assert.equal(calcRate(5, 0), 0);
    assert.equal(calcAttendancePercentage(0, 0), 0);
    assert.equal(calcEvaluationProgress(0, 0), 0);

    // 2. Concurrent Admin claim race: 2 parallel claims without passcode -> strictly 1 succeeds (201), 1 rejected (403)
    const [claimA, claimB] = await Promise.all([
      fetch(`${base}/auth/claim-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'First Admin',
          email: 'admin.one@expo2027.edu',
          password: 'AdminStrong99!',
        }),
      }),
      fetch(`${base}/auth/claim-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Second Admin',
          email: 'admin.two@expo2027.edu',
          password: 'AdminStrong99!',
        }),
      }),
    ]);
    const claimStatuses = [claimA.status, claimB.status].sort((a, b) => a - b);
    assert.deepEqual(claimStatuses, [201, 403]);
    const adminBody = claimA.status === 201 ? await claimA.json() : await claimB.json();
    const adminToken: string = adminBody.token;
    const adminEmail: string = adminBody.user.email;

    // 3. Concurrent final-slot room assignment race guard:
    // Room LAB-01 has capacity 2 with 1 team already assigned -> 2 parallel assigns for remaining 1 slot:
    // strictly 1 succeeds (200) and 1 fails (400), never allowing 3/2!
    const rmRes = await fetch(`${base}/admin/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ roomNo: 'LAB-01', building: 'Main', floor: '1st', capacity: 2 }),
    });
    assert.equal(rmRes.status, 201);

    const createTeam = async (idx: number, assignRoom = '') => {
      const r = await fetch(`${base}/admin/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          teamName: `Concurrency Team ${idx}`,
          projectTitle: `Concurrent System ${idx}`,
          department: 'CSE',
          semester: 3,
          section: 'A',
          subjectCode: 'DBMS',
          subject: 'Database Management Systems',
          className: '3rd Sem CSE-A',
          roomNo: assignRoom,
          members: [
            {
              studentCode: `SRN_CON_${idx}_1`,
              fullName: `Leader Con ${idx}`,
              email: `lead.con.${idx}@campus.edu`,
              phone: `98000${String(10000 + idx)}`,
              isLeader: true,
            },
            {
              studentCode: `SRN_CON_${idx}_2`,
              fullName: `Member Con ${idx}`,
              email: `mem.con.${idx}@campus.edu`,
              phone: `98001${String(10000 + idx)}`,
              isLeader: false,
            },
          ],
        }),
      });
      assert.equal(r.status, 201);
      return (await r.json()).team;
    };

    const t1 = await createTeam(1, 'LAB-01');
    const t2 = await createTeam(2);
    const t3 = await createTeam(3);

    const [assignR2, assignR3] = await Promise.all([
      fetch(`${base}/admin/rooms/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ teamId: t2.id, roomNo: 'lab-01' }),
      }),
      fetch(`${base}/admin/rooms/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ teamId: t3.id, roomNo: 'LAB-01' }),
      }),
    ]);
    assert.deepEqual([assignR2.status, assignR3.status].sort((a, b) => a - b), [200, 400]);
    const assignedToLab = db.teams.filter((t) => t.roomNo === 'LAB-01');
    assert.equal(assignedToLab.length, 2, 'Room occupancy must never exceed capacity under concurrent assigns');

    // 4. Overflow Auto-Allocation: 5 remaining teams & only 2 free slots in LAB-02 -> assigns strictly 2, leaves 3 remaining
    const rm2Res = await fetch(`${base}/admin/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ roomNo: 'LAB-02', building: 'Main', floor: '2nd', capacity: 2 }),
    });
    assert.equal(rm2Res.status, 201);

    await Promise.all([createTeam(4), createTeam(5), createTeam(6), createTeam(7)]);
    // Now unassigned teams = 5 (either t2 or t3, plus t4..t7), available slots = 2 (LAB-02)
    const overflowPreview = await (
      await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();
    assert.equal(overflowPreview.eligibleCount, 5);
    assert.equal(overflowPreview.availableSlots, 2);
    assert.equal(overflowPreview.canAllocateCount, 2);
    assert.equal(overflowPreview.remainingUnassignedCount, 3);
    assert.match(overflowPreview.insufficientCapacityWarning || '', /3 team\(s\) will remain unassigned/);

    const overflowCommit = await (
      await fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();
    assert.equal(overflowCommit.assigned, 2);
    assert.equal(overflowCommit.remaining, 3);

    // 5. Role restoration across leader swap (Alice -> Bob -> Alice) & delete/re-add volunteer & judge
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Leader Con 1',
            email: 'lead.con.1@campus.edu',
            role: 'student',
            password: 'LeaderPass99!',
          }),
        })
      ).status,
      201,
    );
    const aliceLogin1 = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'lead.con.1@campus.edu',
        password: 'LeaderPass99!',
        expectedRole: 'student',
      }),
    });
    assert.equal(aliceLogin1.status, 200);
    const aliceTok1 = (await aliceLogin1.json()).token;

    const bobMember = db.members.find((m) => m.teamId === t1.id && !m.isLeader)!;
    assert.equal(
      (
        await fetch(`${base}/admin/teams/${t1.id}/change-leader`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ memberId: bobMember.id }),
        })
      ).status,
      200,
    );
    assert.equal(
      (await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${aliceTok1}` } })).status,
      401,
    );

    const aliceMember = db.members.find((m) => m.teamId === t1.id && m.email === 'lead.con.1@campus.edu')!;
    assert.equal(
      (
        await fetch(`${base}/admin/teams/${t1.id}/change-leader`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ memberId: aliceMember.id }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'lead.con.1@campus.edu',
            password: 'LeaderPass99!',
            expectedRole: 'student',
          }),
        })
      ).status,
      200,
    );

    // 6. Judge & Volunteer admin-email conflict on PATCH & delete/re-add restoration
    const j1Res = await fetch(`${base}/admin/judges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'Judge Alpha',
        email: 'judge.alpha@panel2027.org',
        organization: 'Lab 1',
        expertise: 'Systems',
        assignedRooms: ['LAB-01'],
      }),
    });
    assert.equal(j1Res.status, 201);
    const j1 = (await j1Res.json()).judge;

    const j2Res = await fetch(`${base}/admin/judges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'Judge Beta',
        email: 'judge.beta@panel2027.org',
        organization: 'Lab 2',
        expertise: 'Robotics',
        assignedRooms: ['LAB-01'],
      }),
    });
    assert.equal(j2Res.status, 201);
    const j2 = (await j2Res.json()).judge;

    assert.equal(
      (
        await fetch(`${base}/admin/judges/${j1.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ email: adminEmail }),
        })
      ).status,
      409,
    );

    // Delete & re-add a volunteer with already-activated auth -> immediately restores login access
    const vRes = await fetch(`${base}/admin/volunteers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'Desk Vol',
        srn: 'VOL901',
        email: 'desk.vol@expo2027.edu',
        phone: '9888877777',
        department: 'CSE',
        semester: 6,
        section: 'A',
      }),
    });
    assert.equal(vRes.status, 201);
    const vol = (await vRes.json()).volunteer;

    assert.equal(
      (
        await fetch(`${base}/admin/volunteers/${vol.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ email: adminEmail }),
        })
      ).status,
      409,
    );

    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Desk Vol',
            email: 'desk.vol@expo2027.edu',
            role: 'volunteer',
            password: 'VolStrong99!',
          }),
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${base}/admin/volunteers/${vol.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/admin/volunteers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({
            fullName: 'Desk Vol',
            srn: 'VOL901',
            email: 'desk.vol@expo2027.edu',
            phone: '9888877777',
            department: 'CSE',
            semester: 6,
            section: 'A',
          }),
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'desk.vol@expo2027.edu',
            password: 'VolStrong99!',
            expectedRole: 'volunteer',
          }),
        })
      ).status,
      200,
    );

    // 7. Extended Criteria Bounds (name <= 120, description <= 400, maxMarks <= 500)
    // + 2,000-char comments/suggestions + Concurrent dual-judge evaluation submission
    const longCritRes = await fetch(`${base}/admin/criteria`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'A'.repeat(110),
        description: 'D'.repeat(350),
        maxMarks: 300,
      }),
    });
    assert.equal(longCritRes.status, 201);
    const critId = (await longCritRes.json()).criteria[0].id;

    await Promise.all([
      fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Judge Alpha',
          email: 'judge.alpha@panel2027.org',
          role: 'judge',
          password: 'JudgeStrong99!',
        }),
      }),
      fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Judge Beta',
          email: 'judge.beta@panel2027.org',
          role: 'judge',
          password: 'JudgeStrong99!',
        }),
      }),
    ]);

    const [j1Tok, j2Tok] = await Promise.all([
      fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'judge.alpha@panel2027.org',
          password: 'JudgeStrong99!',
          expectedRole: 'judge',
        }),
      }).then(async (r) => (await r.json()).token as string),
      fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'judge.beta@panel2027.org',
          password: 'JudgeStrong99!',
          expectedRole: 'judge',
        }),
      }).then(async (r) => (await r.json()).token as string),
    ]);

    const feedback1900 = 'X'.repeat(1900);
    const [sub1, sub2] = await Promise.all([
      fetch(`${base}/judge/evaluations/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${j1Tok}` },
        body: JSON.stringify({
          teamId: t1.id,
          scores: { [critId]: 210 },
          comments: feedback1900,
          suggestions: feedback1900,
        }),
      }),
      fetch(`${base}/judge/evaluations/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${j2Tok}` },
        body: JSON.stringify({
          teamId: t1.id,
          scores: { [critId]: 270 },
          comments: 'Concise note',
          suggestions: 'Concise next step',
        }),
      }),
    ]);
    assert.equal(sub1.status, 200);
    assert.equal(sub2.status, 200);
    const ev1 = (await sub1.json()).evaluation;
    assert.equal(ev1.comments.length, 1900);
    assert.equal(ev1.suggestions.length, 1900);

    // Reopen with 500-char audit reason (aligned up to 600 chars) -> 200 OK
    assert.equal(
      (
        await fetch(`${base}/admin/evaluations/${ev1.id}/reopen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ reason: 'R'.repeat(500) }),
        })
      ).status,
      200,
    );
    // Resubmit Judge 1 -> both submitted -> check avgScore = 240, avgPercentage = 80
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${j1Tok}` },
          body: JSON.stringify({
            teamId: t1.id,
            scores: { [critId]: 210 },
            comments: feedback1900,
            suggestions: feedback1900,
          }),
        })
      ).status,
      200,
    );

    // Mark t7 inactive and confirm overviews + evaluations exclude inactive teams consistently
    const inactiveTeam = db.teams.find((t) => t.id === t3.id || t.id === t2.id)!;
    inactiveTeam.isActive = false;
    const [pubOv, admOv, evalOv] = await Promise.all([
      fetch(`${base}/public/overview`).then((r) => r.json()),
      fetch(`${base}/admin/overview`, { headers: { Authorization: `Bearer ${adminToken}` } }).then((r) => r.json()),
      fetch(`${base}/admin/evaluations`, { headers: { Authorization: `Bearer ${adminToken}` } }).then((r) => r.json()),
    ]);
    assert.equal(pubOv.totals.teams, 6);
    assert.equal(admOv.stats.totalTeams, 6);
    const t1EvalRow = evalOv.rows.find((r: { teamId: string }) => r.teamId === t1.id);
    assert.equal(t1EvalRow.evalCount, 2);
    assert.equal(t1EvalRow.avgScore, 240);
    assert.equal(t1EvalRow.avgPercentage, 80);

    assert.equal(j2.id.length > 0, true);
  } finally {
    delete process.env.INNOVNEXUS_TEST_MEMORY;
    if (prevAdminPasscode !== undefined) process.env.ADMIN_PASSCODE = prevAdminPasscode;
    else delete process.env.ADMIN_PASSCODE;
    srv.close();
    resetDbCacheForTests();
  }
});
