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
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-A',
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
        semester: 3,
        section: 'A',
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuit',
        className: '3rd Sem EC-A',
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
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-A',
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
        semester: 3,
        section: 'A',
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuit',
        className: '3rd Sem ECE-A',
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
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-A',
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
        semester: 3,
        section: 'A',
        subjectCode: 'THERMO',
        subject: 'Thermodynamics',
        className: '3rd Sem ME-A',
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
    assert.match(meReason || '', /No (compatible )?empty or ME.*room slots remaining/);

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

test('172 Rooms (2,064 Slots) + 1 Team Alpha (INX-101, CSE-A) + AdminRooms React ErrorBoundary & State Lifecycle', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (/\.(css|webp|png|jpe?g|svg)(\?.*)?$/i.test(specifier)) {
        return {
          url: 'data:text/javascript,export%20default%20%22asset-stub%22%3B',
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  const [adminAuthId, stuAuthId, judgeAuthId, volAuthId] = await Promise.all([
    seedTestSupabaseUser({
      email: 'admin.172@expo.edu',
      password: 'AdminPass99!',
      fullName: 'Chief Admin',
      appUserId: 'usr_172_admin',
    }),
    seedTestSupabaseUser({
      email: 'alpha101@expo.edu',
      password: 'StuPass99!',
      fullName: 'Alpha Leader',
      appUserId: 'usr_172_stu',
    }),
    seedTestSupabaseUser({
      email: 'judge172@expo.edu',
      password: 'JudgePass99!',
      fullName: 'Judge Denny',
      appUserId: 'usr_172_judge',
    }),
    seedTestSupabaseUser({
      email: 'vol172@expo.edu',
      password: 'VolPass99!',
      fullName: 'Vol Desk',
      appUserId: 'usr_172_vol',
    }),
  ]);

  const nowIso = new Date().toISOString();
  db.users.push(
    {
      id: 'usr_172_admin',
      authUserId: adminAuthId,
      authProvider: 'supabase',
      fullName: 'Chief Admin',
      email: 'admin.172@expo.edu',
      passwordHash: hashPassword('AdminPass99!'),
      role: 'admin',
      authorizedRoles: ['admin'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_172_stu',
      authUserId: stuAuthId,
      authProvider: 'supabase',
      fullName: 'Alpha Leader',
      email: 'alpha101@expo.edu',
      passwordHash: hashPassword('StuPass99!'),
      role: 'student',
      authorizedRoles: ['student'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_172_judge',
      authUserId: judgeAuthId,
      authProvider: 'supabase',
      fullName: 'Judge Denny',
      email: 'judge172@expo.edu',
      passwordHash: hashPassword('JudgePass99!'),
      role: 'judge',
      authorizedRoles: ['judge'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
    {
      id: 'usr_172_vol',
      authUserId: volAuthId,
      authProvider: 'supabase',
      fullName: 'Vol Desk',
      email: 'vol172@expo.edu',
      passwordHash: hashPassword('VolPass99!'),
      role: 'volunteer',
      authorizedRoles: ['volunteer'],
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: nowIso,
    },
  );

  // Seed 172 active rooms with capacity 12 each = 2,064 total capacity
  for (let i = 0; i < 172; i += 1) {
    db.rooms.push({
      id: `rm_172_${i}`,
      roomNo: `A-${202 + i}`,
      building: 'Block A',
      floor: '2nd Floor',
      capacity: 12,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  db.teams.push({
    id: 'tm_alpha_101',
    teamCode: 'INX-101',
    teamName: 'Alpha',
    projectTitle: 'Alpha System',
    projectDescription: '',
    department: 'CSE',
    semester: 3,
    section: 'A',
    subjectCode: 'DBMS',
    subject: 'Database Management Systems',
    className: '3rd Sem CSE-A',
    roomNo: '',
    leaderId: 'mem_alpha_101',
    qrToken: 'QR-INX-101',
    certificateApproved: false,
    isSampleData: false,
    createdAt: nowIso,
  });
  db.members.push({
    id: 'mem_alpha_101',
    teamId: 'tm_alpha_101',
    studentCode: 'SRN_ALPHA_1',
    userId: 'usr_172_stu',
    fullName: 'Alpha Leader',
    email: 'alpha101@expo.edu',
    phone: '9000010101',
    department: 'CSE',
    semester: 3,
    section: 'A',
    subjectCode: 'DBMS',
    subject: 'Database Management Systems',
    className: '3rd Sem CSE-A',
    isLeader: true,
    qrToken: 'QR-MEM-ALPHA-1',
    present: false,
  });
  db.judges.push({
    id: 'jdg_172_1',
    userId: 'usr_172_judge',
    fullName: 'Judge Denny',
    email: 'judge172@expo.edu',
    organization: 'Innovedge',
    specialization: 'AI',
    assignedRooms: ['A-202'],
    assignedTeamIds: [],
    isActive: true,
  });
  db.volunteers!.push({
    id: 'vol_172_1',
    userId: 'usr_172_vol',
    fullName: 'Vol Desk',
    studentCode: 'VOL172',
    email: 'vol172@expo.edu',
    phone: '9000010102',
    department: 'CSE',
    section: 'A',
    className: '6th Sem CSE-A',
    isActive: true,
    createdAt: nowIso,
  });

  const [adminLogin, stuLogin, judgeLogin, volLogin] = await Promise.all([
    signInWithSupabasePassword('admin.172@expo.edu', 'AdminPass99!'),
    signInWithSupabasePassword('alpha101@expo.edu', 'StuPass99!'),
    signInWithSupabasePassword('judge172@expo.edu', 'JudgePass99!'),
    signInWithSupabasePassword('vol172@expo.edu', 'VolPass99!'),
  ]);
  await Promise.all([
    bindTabSession({ sessionId: adminLogin.sessionId, userId: 'usr_172_admin', role: 'admin' }),
    bindTabSession({ sessionId: stuLogin.sessionId, userId: 'usr_172_stu', role: 'student' }),
    bindTabSession({ sessionId: judgeLogin.sessionId, userId: 'usr_172_judge', role: 'judge' }),
    bindTabSession({ sessionId: volLogin.sessionId, userId: 'usr_172_vol', role: 'volunteer' }),
  ]);

  const app = createApp();
  const srv = app.listen(0);
  const origin = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

  // Install lightweight DOM for React 19 UI lifecycle check
  const prevWin = (globalThis as { window?: unknown }).window;
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevFetch = globalThis.fetch;

  class MiniNode {
    nodeType: number;
    parentNode: MiniElement | null = null;
    childNodes: MiniNode[] = [];
    ownerDocument: MiniDocument;
    constructor(nodeType: number, ownerDocument: MiniDocument) {
      this.nodeType = nodeType;
      this.ownerDocument = ownerDocument;
    }
    appendChild<T extends MiniNode>(child: T): T {
      if (child.nodeType === 11) {
        for (const fc of [...child.childNodes]) this.appendChild(fc);
        child.childNodes = [];
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this as unknown as MiniElement;
      this.childNodes.push(child);
      return child;
    }
    insertBefore<T extends MiniNode>(newNode: T, refNode: MiniNode | null): T {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.nodeType === 11) {
        for (const fc of [...newNode.childNodes]) this.insertBefore(fc, refNode);
        newNode.childNodes = [];
        return newNode;
      }
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      newNode.parentNode = this as unknown as MiniElement;
      if (idx === -1) this.childNodes.push(newNode);
      else this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild<T extends MiniNode>(child: T): T {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    contains(other: MiniNode | null): boolean {
      let cur: MiniNode | null = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
  }
  class MiniText extends MiniNode {
    nodeValue: string;
    constructor(text: string, doc: MiniDocument) {
      super(3, doc);
      this.nodeValue = text;
    }
    set textContent(v: string) {
      this.nodeValue = v;
    }
    get textContent(): string {
      return this.nodeValue;
    }
  }
  class MiniElement extends MiniNode {
    tagName: string;
    namespaceURI = 'http://www.w3.org/1999/xhtml';
    attributes = new Map<string, string>();
    style: Record<string, string> = {};
    listeners = new Map<string, Set<(e: unknown) => void>>();
    disabled = false;
    type = '';
    value = '';
    tabIndex = 0;
    constructor(tagName: string, doc: MiniDocument) {
      super(1, doc);
      this.tagName = tagName.toUpperCase();
    }
    get nodeName() {
      return this.tagName;
    }
    get className() {
      return this.attributes.get('class') ?? '';
    }
    set className(v: string) {
      this.attributes.set('class', String(v));
    }
    get id() {
      return this.attributes.get('id') ?? '';
    }
    set id(v: string) {
      this.attributes.set('id', String(v));
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    get options() {
      return this.childNodes.filter(
        (c): c is MiniElement => c instanceof MiniElement && c.tagName === 'OPTION',
      );
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return this.parentNode.childNodes[idx + 1] ?? null;
    }
    setAttribute(name: string, val: string) {
      const s = String(val);
      this.attributes.set(name, s);
      if (name === 'disabled') this.disabled = s !== 'false';
      if (name === 'type') this.type = s;
    }
    removeAttribute(name: string) {
      this.attributes.delete(name);
      if (name === 'disabled') this.disabled = false;
    }
    getAttribute(name: string) {
      return this.attributes.get(name) ?? null;
    }
    hasAttribute(name: string) {
      return this.attributes.has(name);
    }
    set textContent(v: string) {
      this.childNodes = v ? [new MiniText(String(v), this.ownerDocument)] : [];
    }
    get textContent(): string {
      return this.childNodes
        .map((c) => (c instanceof MiniText ? c.nodeValue : (c as MiniElement).textContent))
        .join('');
    }
    focus() {}
    blur() {}
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 200, bottom: 40, width: 200, height: 40 };
    }
    addEventListener(type: string, fn: (e: unknown) => void) {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(fn);
    }
    removeEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt: { type: string; target?: unknown; currentTarget?: unknown; key?: string }) {
      const synthetic = {
        ...evt,
        bubbles: true,
        cancelable: true,
        target: evt.target ?? this,
        currentTarget: this,
        stopPropagation() {},
        preventDefault() {},
      };
      const set = this.listeners.get(evt.type);
      if (set) for (const fn of set) fn(synthetic);
      if (this.parentNode) this.parentNode.dispatchEvent({ ...evt, target: evt.target ?? this });
      return true;
    }
    querySelectorAll<T extends MiniElement = MiniElement>(selector: string): T[] {
      const res: T[] = [];
      const sels = selector.split(',').map((s) => s.trim());
      const match = (el: MiniElement) =>
        sels.some((sel) => {
          if (sel.startsWith('button') && el.tagName === 'BUTTON' && (!sel.includes(':not([disabled])') || !el.disabled)) return true;
          if (sel.startsWith('input') && el.tagName === 'INPUT') return true;
          if (sel.startsWith('#') && el.id === sel.slice(1)) return true;
          return false;
        });
      const walk = (n: MiniElement) => {
        for (const c of n.childNodes) {
          if (c instanceof MiniElement) {
            if (match(c)) res.push(c as T);
            walk(c);
          }
        }
      };
      walk(this);
      return res;
    }
    querySelector<T extends MiniElement = MiniElement>(selector: string): T | null {
      return this.querySelectorAll<T>(selector)[0] ?? null;
    }
  }
  class MiniDocument extends MiniNode {
    documentElement: MiniElement;
    body: MiniElement;
    head: MiniElement;
    defaultView: unknown = null;
    visibilityState = 'visible';
    activeElement: MiniElement | null = null;
    constructor() {
      super(9, null as unknown as MiniDocument);
      this.ownerDocument = this;
      this.documentElement = new MiniElement('html', this);
      this.head = new MiniElement('head', this);
      this.body = new MiniElement('body', this);
      this.documentElement.appendChild(this.head);
      this.documentElement.appendChild(this.body);
    }
    createElement(tag: string) {
      return new MiniElement(tag, this);
    }
    createElementNS(_ns: string, tag: string) {
      return new MiniElement(tag, this);
    }
    createTextNode(text: string) {
      return new MiniText(text, this);
    }
    createDocumentFragment() {
      return new MiniNode(11, this);
    }
    getElementById(id: string) {
      return this.documentElement.querySelector(`#${id}`);
    }
    addEventListener() {}
    removeEventListener() {}
  }

  class DummyIFrameElement extends MiniElement {}
  class DummySVGElement extends MiniElement {}

  const prevHtmlIFrame = (globalThis as { HTMLIFrameElement?: unknown }).HTMLIFrameElement;
  const prevSvg = (globalThis as { SVGElement?: unknown }).SVGElement;
  const prevActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT;

  const doc = new MiniDocument();
  const win = {
    document: doc,
    location: { pathname: '/', search: '', href: 'http://localhost/' },
    history: { replaceState() {}, pushState() {} },
    scrollTo() {},
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 16) as unknown as number,
    cancelAnimationFrame: (id: number) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    Event: class {
      type: string;
      constructor(t: string) {
        this.type = t;
      }
    },
    Element: MiniElement,
    HTMLElement: MiniElement,
    HTMLInputElement: MiniElement,
    HTMLTextAreaElement: MiniElement,
    HTMLSelectElement: MiniElement,
    HTMLIFrameElement: DummyIFrameElement,
    SVGElement: DummySVGElement,
    Node: MiniNode,
  };
  doc.defaultView = win;
  Object.assign(globalThis, {
    window: win,
    document: doc,
    Element: MiniElement,
    HTMLElement: MiniElement,
    HTMLInputElement: MiniElement,
    HTMLTextAreaElement: MiniElement,
    HTMLSelectElement: MiniElement,
    HTMLIFrameElement: DummyIFrameElement,
    SVGElement: DummySVGElement,
    Node: MiniNode,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  let simulatePreviewError = false;
  let simulateMalformedPreview = false;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const urlPath = rawUrl.startsWith('http') ? new URL(rawUrl).pathname : rawUrl;
    if (simulatePreviewError && urlPath.endsWith('/auto-allocate/preview')) {
      return new Response(JSON.stringify({ error: 'Temporary server preview failure' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (simulateMalformedPreview && urlPath.endsWith('/auto-allocate/preview')) {
      // Simulate legacy/partial preview payload omitting departmentSummary, roomsRequiredCount & unallocatedTeams
      return new Response(
        JSON.stringify({
          mode: 'department_wise',
          eligibleCount: 1,
          availableRoomsCount: 172,
          availableSlots: 2064,
          canAllocateCount: 1,
          remainingUnassignedCount: 0,
          insufficientCapacityWarning: null,
          plan: [
            {
              roomId: 'rm_172_0',
              roomNo: 'A-202',
              building: 'Block A',
              floor: '2nd Floor',
              capacity: 12,
              currentAssigned: 0,
              addingTeams: 1,
              projectedAssigned: 1,
              remainingAfter: 11,
              teamCodes: ['INX-101'],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    const targetUrl = rawUrl.startsWith('/') ? `${origin}${rawUrl}` : rawUrl;
    return prevFetch(targetUrl, init);
  }) as typeof fetch;

  const React = await import('react');
  const { act } = React;
  const { createRoot } = await import('react-dom/client');
  const { MotionGlobalConfig } = await import('framer-motion');
  MotionGlobalConfig.skipAnimations = true;
  const { setAuthToken } = await import('../src/lib/api.ts');
  const { ErrorBoundary } = await import('../src/components/ui/ErrorBoundary.tsx');
  const { AdminRooms } = await import('../src/components/portals/admin/AdminRooms.tsx');

  setAuthToken(adminLogin.accessToken, 'admin');

  const mountNode = doc.createElement('div');
  doc.body.appendChild(mountNode);
  const root = createRoot(mountNode as unknown as Element);
  const toasts: Array<{ type: string; message: string }> = [];

  try {
    await act(async () => {
      root.render(
        React.createElement(
          ErrorBoundary,
          null,
          React.createElement(AdminRooms, {
            onToast: (type: 'success' | 'error', message: string) => {
              toasts.push({ type, message });
            },
          }),
        ),
      );
    });

    // Wait briefly for initial GET /api/admin/rooms + /api/admin/judges to settle
    for (let tick = 0; tick < 25; tick += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });
      if (doc.body.textContent.includes('Unassigned Teams Queue')) break;
    }

    assert.equal(doc.body.textContent.includes('Unable to load this view'), false);
    assert.equal(doc.body.textContent.includes('Allocation already in progress'), false);
    assert.equal(doc.body.textContent.includes('Alpha'), true);
    assert.equal(doc.body.textContent.includes('INX-101'), true);

    const findBtn = (labelPart: string) =>
      doc.body
        .querySelectorAll('button')
        .find((b) => b.textContent.includes(labelPart));

    const autoBtn = findBtn('Auto Allocate Rooms');
    assert.ok(autoBtn, 'Auto Allocate Rooms button should render');
    assert.equal(autoBtn.disabled, false, 'Auto Allocate Rooms button must be enabled with 172 rooms & Alpha');

    const waitForText = async (needle: string, present = true) => {
      for (let tick = 0; tick < 30; tick += 1) {
        if (doc.body.textContent.includes(needle) === present) return;
        await act(async () => {
          await new Promise((r) => setTimeout(r, 30));
        });
      }
    };

    // 1. Simulate failed preview -> must reset loading state and allow retry without ErrorBoundary crash
    simulatePreviewError = true;
    await act(async () => {
      autoBtn.dispatchEvent({ type: 'click' });
    });
    await waitForText('Auto-allocate unavailable', false);
    assert.equal(doc.body.textContent.includes('Unable to load this view'), false);
    assert.equal(doc.body.textContent.includes('Allocation already in progress'), false);
    assert.equal(findBtn('Auto Allocate Rooms')?.disabled, false);
    assert.ok(toasts.some((t) => t.type === 'error' && t.message.includes('Temporary server preview failure')));

    // 2. Simulate partial/legacy preview payload -> normalizer prevents crash!
    simulatePreviewError = false;
    simulateMalformedPreview = true;
    await act(async () => {
      findBtn('Auto Allocate Rooms')?.dispatchEvent({ type: 'click' });
    });
    await waitForText('Automatic Room Allocation', true);
    assert.equal(doc.body.textContent.includes('Unable to load this view'), false);
    assert.equal(doc.body.textContent.includes('Automatic Room Allocation'), true);

    // Click Cancel -> closes modal without mutating DB
    await act(async () => {
      findBtn('Cancel')?.dispatchEvent({ type: 'click' });
    });
    await waitForText('Automatic Room Allocation', false);
    assert.equal(db.teams[0]?.roomNo, '');

    // 3. Real backend preview + confirm allocation -> assigns Alpha (INX-101) to A-202 (1/12)
    simulateMalformedPreview = false;
    await act(async () => {
      findBtn('Auto Allocate Rooms')?.dispatchEvent({ type: 'click' });
    });
    await waitForText('Automatic Room Allocation', true);
    assert.equal(doc.body.textContent.includes('Unable to load this view'), false);
    assert.equal(doc.body.textContent.includes('Automatic Room Allocation'), true);
    assert.equal(doc.body.textContent.includes('A-202'), true);

    await act(async () => {
      findBtn('Confirm Allocation')?.dispatchEvent({ type: 'click' });
    });
    await waitForText('Automatic Room Allocation', false);
    for (let tick = 0; tick < 30 && String(db.teams[0]?.roomNo ?? '') !== 'A-202'; tick += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    }

    assert.equal(doc.body.textContent.includes('Unable to load this view'), false);
    assert.equal(doc.body.textContent.includes('Allocation already in progress'), false);
    assert.equal(db.teams[0]?.roomNo, 'A-202');

    // Verify Student, Judge, Volunteer portals reflect A-202 immediately
    const [stuMe, judgeData, volData, roomsAfter] = await Promise.all([
      (await prevFetch(`${origin}/api/student/me`, { headers: { Authorization: `Bearer ${stuLogin.accessToken}` } })).json(),
      (await prevFetch(`${origin}/api/judge/teams`, { headers: { Authorization: `Bearer ${judgeLogin.accessToken}` } })).json(),
      (
        await prevFetch(`${origin}/api/volunteer/lookup-team`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volLogin.accessToken}` },
          body: JSON.stringify({ code: 'INX-101' }),
        })
      ).json(),
      (await prevFetch(`${origin}/api/admin/rooms`, { headers: { Authorization: `Bearer ${adminLogin.accessToken}` } })).json(),
    ]);

    assert.equal(roomsAfter.summary.totalRooms, 172);
    assert.equal(roomsAfter.summary.assignedTeams, 1);
    assert.equal(roomsAfter.summary.unassignedTeams, 0);
    assert.equal(roomsAfter.summary.remainingSlots, 2063);
    assert.equal(roomsAfter.autoAllocationStatus.canAllocate, false);
    assert.equal(roomsAfter.autoAllocationStatus.disabledReason, 'No unassigned teams');

    assert.equal(stuMe.team.roomNo, 'A-202');
    assert.equal(judgeData.teams.length, 1);
    assert.equal(judgeData.teams[0].teamCode, 'INX-101');
    assert.equal(volData.team.roomNo, 'A-202');
  } finally {
    try {
      await act(async () => {
        root.unmount();
      });
    } finally {
      setAuthToken(null, null);
      globalThis.fetch = prevFetch;
      if (prevWin !== undefined) (globalThis as { window?: unknown }).window = prevWin;
      if (prevDoc !== undefined) (globalThis as { document?: unknown }).document = prevDoc;
      if (prevHtmlIFrame !== undefined) (globalThis as { HTMLIFrameElement?: unknown }).HTMLIFrameElement = prevHtmlIFrame;
      if (prevSvg !== undefined) (globalThis as { SVGElement?: unknown }).SVGElement = prevSvg;
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown }).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      delete process.env.INNOVNEXUS_TEST_MEMORY;
    }
  }
});
