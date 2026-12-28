/**
 * Strict Department-Wise Automatic Room Allocation & Cross-Portal Sync Suite
 * Verifies:
 *  - Auto (Mixed) removal in UI & backend HTTP 400 rejection
 *  - Natural room ordering (A-202 < A-203 < A-209 < A-210 < A-212 < A-1001)
 *  - Exact scenario: CSE=25, ECE=15, capacity=12 -> A-202(12 CSE), A-203(12 CSE), A-209(1 CSE), A-210(12 ECE), A-212(3 ECE)
 *  - Partially occupied same-department rooms filled first; existing mixed manual rooms preserved & locked
 *  - Missing department teams skipped with clear reasons & department summary breakdown
 *  - AutoAllocationStatus (canAllocate / disabledReason) & no mutation on preview
 *  - Concurrent allocation idempotency & cross-portal sync (Admin, Student, Judge, Volunteer)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Strict Dept-Wise Auto-Allocation E2E (Natural Order, Non-Mixing, Partial Priority, Disabled States & Sync)', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  const [adminAuthId, stuAuthId, judgeAuthId, volAuthId] = await Promise.all([
    seedTestSupabaseUser({
      email: 'admin.da@expo.edu',
      password: 'AdminPass99!',
      fullName: 'Expo Admin',
      appUserId: 'usr_da_admin',
    }),
    seedTestSupabaseUser({
      email: 'cse1@expo.edu',
      password: 'StuPass99!',
      fullName: 'CSE Leader 1',
      appUserId: 'usr_da_stu',
    }),
    seedTestSupabaseUser({
      email: 'judge.da@expo.edu',
      password: 'JudgePass99!',
      fullName: 'Dr. Denny',
      appUserId: 'usr_da_judge',
    }),
    seedTestSupabaseUser({
      email: 'vol.da@expo.edu',
      password: 'VolPass99!',
      fullName: 'Volunteer One',
      appUserId: 'usr_da_vol',
    }),
  ]);

  const nowIso = new Date().toISOString();
  db.users.push(
    {
      id: 'usr_da_admin',
      authUserId: adminAuthId,
      authProvider: 'supabase',
      fullName: 'Expo Admin',
      email: 'admin.da@expo.edu',
      passwordHash: hashPassword('AdminPass99!'),
      role: 'admin',
      authorizedRoles: ['admin'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_da_stu',
      authUserId: stuAuthId,
      authProvider: 'supabase',
      fullName: 'CSE Leader 1',
      email: 'cse1@expo.edu',
      passwordHash: hashPassword('StuPass99!'),
      role: 'student',
      authorizedRoles: ['student'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_da_judge',
      authUserId: judgeAuthId,
      authProvider: 'supabase',
      fullName: 'Dr. Denny',
      email: 'judge.da@expo.edu',
      passwordHash: hashPassword('JudgePass99!'),
      role: 'judge',
      authorizedRoles: ['judge'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_da_vol',
      authUserId: volAuthId,
      authProvider: 'supabase',
      fullName: 'Volunteer One',
      email: 'vol.da@expo.edu',
      passwordHash: hashPassword('VolPass99!'),
      role: 'volunteer',
      authorizedRoles: ['volunteer'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
  );

  db.judges.push({
    id: 'jdg_da_1',
    userId: 'usr_da_judge',
    fullName: 'Dr. Denny',
    email: 'judge.da@expo.edu',
    organization: 'Innovedge',
    specialization: 'Systems',
    assignedRooms: ['A-202', 'A-210'],
    assignedTeamIds: [],
    isActive: true,
  });

  db.volunteers!.push({
    id: 'vol_da_1',
    userId: 'usr_da_vol',
    fullName: 'Volunteer One',
    studentCode: 'VOL_DA_1',
    email: 'vol.da@expo.edu',
    phone: '9000000001',
    department: 'CSE',
    section: 'A',
    className: '6th Sem CSE-A',
    isActive: true,
    createdAt: nowIso,
  });

  const [adminLogin, stuLogin, judgeLogin, volLogin] = await Promise.all([
    signInWithSupabasePassword('admin.da@expo.edu', 'AdminPass99!'),
    signInWithSupabasePassword('cse1@expo.edu', 'StuPass99!'),
    signInWithSupabasePassword('judge.da@expo.edu', 'JudgePass99!'),
    signInWithSupabasePassword('vol.da@expo.edu', 'VolPass99!'),
  ]);

  await Promise.all([
    bindTabSession({ sessionId: adminLogin.sessionId, userId: 'usr_da_admin', role: 'admin' }),
    bindTabSession({ sessionId: stuLogin.sessionId, userId: 'usr_da_stu', role: 'student' }),
    bindTabSession({ sessionId: judgeLogin.sessionId, userId: 'usr_da_judge', role: 'judge' }),
    bindTabSession({ sessionId: volLogin.sessionId, userId: 'usr_da_vol', role: 'volunteer' }),
  ]);

  const auth = (token: string) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  });

  const app = createApp();
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  try {
    // 1. UI & backend code check: no Auto (Mixed) button remains
    const uiSrc = await fs.readFile(
      path.resolve(process.cwd(), 'src/components/portals/admin/AdminRooms.tsx'),
      'utf8',
    );
    assert.equal(uiSrc.includes('Auto (Mixed)'), false);

    // 2. Empty DB state: No rooms available
    const emptyStatusRes = await (
      await fetch(`${base}/admin/rooms`, {
        headers: { Authorization: `Bearer ${adminLogin.accessToken}` },
      })
    ).json();
    assert.equal(emptyStatusRes.autoAllocationStatus.canAllocate, false);
    assert.equal(emptyStatusRes.autoAllocationStatus.disabledReason, 'No rooms available');

    // 3. Create rooms in intentionally unsorted order (including A-1001 to verify natural numeric sort)
    const roomSpecs = [
      { roomNo: 'A-1001', building: 'Block A', floor: '10th Floor', capacity: 12 },
      { roomNo: 'A-212', building: 'Block A', floor: '2nd Floor', capacity: 12 },
      { roomNo: 'A-209', building: 'Block A', floor: '2nd Floor', capacity: 12 },
      { roomNo: 'A-203', building: 'Block A', floor: '2nd Floor', capacity: 12 },
      { roomNo: 'A-210', building: 'Block A', floor: '2nd Floor', capacity: 12 },
      { roomNo: 'A-202', building: 'Block A', floor: '2nd Floor', capacity: 12 },
    ];
    for (const spec of roomSpecs) {
      const res = await fetch(`${base}/admin/rooms`, {
        method: 'POST',
        headers: auth(adminLogin.accessToken),
        body: JSON.stringify(spec),
      });
      assert.equal(res.status, 201);
    }

    // With rooms but 0 teams -> No unassigned teams
    const noTeamsStatusRes = await (
      await fetch(`${base}/admin/rooms`, {
        headers: { Authorization: `Bearer ${adminLogin.accessToken}` },
      })
    ).json();
    assert.deepEqual(
      noTeamsStatusRes.rooms.map((r: { roomNo: string }) => r.roomNo),
      ['A-202', 'A-203', 'A-209', 'A-210', 'A-212', 'A-1001'],
    );
    assert.equal(noTeamsStatusRes.autoAllocationStatus.canAllocate, false);
    assert.equal(noTeamsStatusRes.autoAllocationStatus.disabledReason, 'No unassigned teams');

    // 4. Add CSE (25) and ECE (15) teams
    for (let i = 1; i <= 25; i += 1) {
      const teamId = `tm_da_cse_${i}`;
      const leaderId = `mem_da_cse_${i}`;
      db.teams.push({
        id: teamId,
        teamCode: `CSE${String(i).padStart(3, '0')}`,
        teamName: `CSE Squad ${i}`,
        projectTitle: `CSE Project ${i}`,
        projectDescription: '',
        department: i % 2 === 0 ? 'cse' : 'CSE',
        semester: 6,
        section: 'A',
        subject: 'Expo',
        className: '6th Sem CSE-A',
        roomNo: '',
        leaderId,
        qrToken: `QR-DA-CSE-${i}`,
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      });
      db.members.push({
        id: leaderId,
        teamId,
        studentCode: `SRN_DA_CSE_${i}`,
        userId: i === 1 ? 'usr_da_stu' : undefined,
        fullName: `CSE Leader ${i}`,
        email: i === 1 ? 'cse1@expo.edu' : `cse${i}@expo.edu`,
        phone: `9100000${String(i).padStart(3, '0')}`,
        department: 'CSE',
        section: 'A',
        subject: 'Expo',
        className: '6th Sem CSE-A',
        isLeader: true,
        qrToken: `QR-MEM-DA-CSE-${i}`,
        present: false,
      });
    }

    for (let i = 1; i <= 15; i += 1) {
      const teamId = `tm_da_ece_${i}`;
      db.teams.push({
        id: teamId,
        teamCode: `ECE${String(i).padStart(3, '0')}`,
        teamName: `ECE Squad ${i}`,
        projectTitle: `ECE Project ${i}`,
        projectDescription: '',
        department: 'ECE',
        semester: 6,
        section: 'A',
        subject: 'Expo',
        className: '6th Sem ECE-A',
        roomNo: '',
        leaderId: `mem_da_ece_${i}`,
        qrToken: `QR-DA-ECE-${i}`,
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      });
    }

    // Reject 'mixed' mode strictly
    const mixedRejectRes = await fetch(`${base}/admin/rooms/auto-allocate`, {
      method: 'POST',
      headers: auth(adminLogin.accessToken),
      body: JSON.stringify({ mode: 'mixed' }),
    });
    assert.equal(mixedRejectRes.status, 400);

    // 5. Preview exact CSE=25, ECE=15 across A-202..A-1001
    const previewRes = await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
      method: 'POST',
      headers: auth(adminLogin.accessToken),
      body: JSON.stringify({ mode: 'department_wise' }),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();

    assert.equal(preview.mode, 'department_wise');
    assert.equal(preview.eligibleCount, 40);
    assert.equal(preview.canAllocateCount, 40);
    assert.equal(preview.remainingUnassignedCount, 0);
    assert.equal(preview.roomsRequiredCount, 5);
    assert.equal(preview.unallocatedTeams.length, 0);

    type PlanEntry = {
      roomNo: string;
      assignedDepartment: string | null;
      addingTeams: number;
      teamCodes: string[];
      isMixedExisting: boolean;
    };
    const byRoom = new Map<string, PlanEntry>(
      (preview.plan as PlanEntry[]).map((p) => [p.roomNo, p]),
    );
    assert.deepEqual(
      {
        dept: byRoom.get('A-202')?.assignedDepartment,
        add: byRoom.get('A-202')?.addingTeams,
      },
      { dept: 'CSE', add: 12 },
    );
    assert.deepEqual(
      {
        dept: byRoom.get('A-203')?.assignedDepartment,
        add: byRoom.get('A-203')?.addingTeams,
      },
      { dept: 'CSE', add: 12 },
    );
    assert.deepEqual(
      {
        dept: byRoom.get('A-209')?.assignedDepartment,
        add: byRoom.get('A-209')?.addingTeams,
      },
      { dept: 'CSE', add: 1 },
    );
    assert.deepEqual(
      {
        dept: byRoom.get('A-210')?.assignedDepartment,
        add: byRoom.get('A-210')?.addingTeams,
      },
      { dept: 'ECE', add: 12 },
    );
    assert.deepEqual(
      {
        dept: byRoom.get('A-212')?.assignedDepartment,
        add: byRoom.get('A-212')?.addingTeams,
      },
      { dept: 'ECE', add: 3 },
    );
    assert.equal(byRoom.get('A-1001')?.addingTeams, 0);

    // Confirm preview did NOT mutate DB
    assert.equal(db.teams.filter((t) => Boolean(t.roomNo)).length, 0);

    // 6. Commit via concurrent requests -> idempotent, total assigned = 40
    const [commit1, commit2] = await Promise.all([
      fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: auth(adminLogin.accessToken),
        body: JSON.stringify({ mode: 'department_wise' }),
      }),
      fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: auth(adminLogin.accessToken),
        body: JSON.stringify({ mode: 'department_wise' }),
      }),
    ]);
    assert.equal(commit1.status, 200);
    assert.equal(commit2.status, 200);
    const [c1Body, c2Body] = await Promise.all([commit1.json(), commit2.json()]);
    assert.equal(c1Body.assigned + c2Body.assigned, 40);

    // 7. Cross-portal synchronization verification:
    // Student CSE001 sees A-202, Judge Dr. Denny sees A-202 (12) + A-210 (12) = 24 teams, Volunteer lookup sees A-202
    const [stuMe, judgeData, volData] = await Promise.all([
      (
        await fetch(`${base}/student/me`, {
          headers: { Authorization: `Bearer ${stuLogin.accessToken}` },
        })
      ).json(),
      (
        await fetch(`${base}/judge/teams`, {
          headers: { Authorization: `Bearer ${judgeLogin.accessToken}` },
        })
      ).json(),
      (
        await fetch(`${base}/volunteer/lookup-team`, {
          method: 'POST',
          headers: auth(volLogin.accessToken),
          body: JSON.stringify({ code: 'CSE001' }),
        })
      ).json(),
    ]);
    assert.equal(stuMe.team.roomNo, 'A-202');
    assert.equal(stuMe.team.room?.building, 'Block A');
    assert.equal(judgeData.teams.length, 24);
    assert.equal(volData.team.roomNo, 'A-202');

    // 8. Partial same-dept priority + manual mixed room lock + missing dept skip
    db.teams.push(
      {
        id: 'tm_da_mix_1',
        teamCode: 'MIX001',
        teamName: 'Manual Mix CSE',
        projectTitle: 'Mix 1',
        projectDescription: '',
        department: 'CSE',
        section: 'A',
        subject: 'Expo',
        className: '6th Sem CSE-A',
        roomNo: 'A-1001',
        leaderId: '',
        qrToken: 'QR-MIX-1',
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tm_da_mix_2',
        teamCode: 'MIX002',
        teamName: 'Manual Mix ECE',
        projectTitle: 'Mix 2',
        projectDescription: '',
        department: 'ECE',
        section: 'A',
        subject: 'Expo',
        className: '6th Sem ECE-A',
        roomNo: 'A-1001',
        leaderId: '',
        qrToken: 'QR-MIX-2',
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tm_da_new_cse',
        teamCode: 'CSE026',
        teamName: 'CSE Extra',
        projectTitle: 'CSE Extra',
        projectDescription: '',
        department: 'CSE',
        section: 'A',
        subject: 'Expo',
        className: '6th Sem CSE-A',
        roomNo: '',
        leaderId: '',
        qrToken: 'QR-CSE-26',
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tm_da_nodept',
        teamCode: 'NOD001',
        teamName: 'Missing Dept Team',
        projectTitle: 'No Dept',
        projectDescription: '',
        department: '',
        section: 'A',
        subject: 'Expo',
        className: 'Unknown',
        roomNo: '',
        leaderId: '',
        qrToken: 'QR-NOD-1',
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'tm_da_me1',
        teamCode: 'ME001',
        teamName: 'ME Overflow',
        projectTitle: 'ME Project',
        projectDescription: '',
        department: 'ME',
        section: 'A',
        subject: 'Expo',
        className: '6th Sem ME-A',
        roomNo: '',
        leaderId: '',
        qrToken: 'QR-ME-1',
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      },
    );

    const partialPreview = await (
      await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
        method: 'POST',
        headers: auth(adminLogin.accessToken),
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();

    const a209 = partialPreview.plan.find((p: PlanEntry) => p.roomNo === 'A-209');
    const a1001 = partialPreview.plan.find((p: PlanEntry) => p.roomNo === 'A-1001');
    assert.equal(a209.addingTeams, 1);
    assert.deepEqual(a209.teamCodes, ['CSE026']);
    assert.equal(a1001.isMixedExisting, true);
    assert.equal(a1001.assignedDepartment, 'Mixed (Locked)');
    assert.equal(a1001.addingTeams, 0);

    assert.equal(partialPreview.canAllocateCount, 1);
    assert.equal(partialPreview.remainingUnassignedCount, 2);
    const nodReason = partialPreview.unallocatedTeams.find(
      (u: { teamCode: string }) => u.teamCode === 'NOD001',
    )?.reason;
    const meReason = partialPreview.unallocatedTeams.find(
      (u: { teamCode: string }) => u.teamCode === 'ME001',
    )?.reason;
    assert.equal(nodReason, 'Missing department information.');
    assert.match(meReason || '', /No compatible empty or ME-only room slots remaining/);

    await fetch(`${base}/admin/rooms/auto-allocate`, {
      method: 'POST',
      headers: auth(adminLogin.accessToken),
      body: JSON.stringify({ mode: 'department_wise' }),
    });

    // Now only NOD001 and ME001 remain unassigned -> autoAllocationStatus should be disabled!
    const disabledStatusRes = await (
      await fetch(`${base}/admin/rooms`, {
        headers: { Authorization: `Bearer ${adminLogin.accessToken}` },
      })
    ).json();
    assert.equal(disabledStatusRes.autoAllocationStatus.canAllocate, false);
    assert.ok(disabledStatusRes.autoAllocationStatus.disabledReason);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    delete process.env.INNOVNEXUS_TEST_MEMORY;
  }
});
