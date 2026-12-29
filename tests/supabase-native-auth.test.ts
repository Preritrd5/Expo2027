import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

test('Unified Supabase Native Auth: eligibility gating, atomic rollback, legacy credential migration, multi-tab RBAC & bypass prevention', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { createApp } = await import('../server/app.ts');
  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword, generateId } = await import('../server/auth.ts');
  const {
    getTestAuthUsersCount,
    hasTestAuthUserEmail,
    seedTestSupabaseUser,
    signInWithSupabasePassword,
    verifySupabaseJwt,
  } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  // Seed existing Supabase-linked Admin (mirrors existing auth.users Admin)
  const adminId = generateId('usr');
  const adminAuthId = await seedTestSupabaseUser({
    email: 'admin@innovedge.org',
    password: 'AdminSupabase99!',
    fullName: 'Chief Expo Admin',
    appUserId: adminId,
  });
  db.users.push({
    id: adminId,
    authUserId: adminAuthId,
    authProvider: 'supabase',
    migratedToSupabaseAt: new Date().toISOString(),
    email: 'admin@innovedge.org',
    passwordHash: '__SUPABASE_AUTH__',
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'Chief Expo Admin',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });
  db.meta.adminClaimed = true;

  // Seed a pre-migration legacy activated Judge (exists in public.users with scrypt passwordHash, NOT yet in Supabase Auth)
  const legacyJudgeUserId = generateId('usr');
  db.users.push({
    id: legacyJudgeUserId,
    authUserId: undefined,
    authProvider: 'legacy_pending',
    email: 'denny.legacy@panel.org',
    passwordHash: hashPassword('DennyLegacy88!'),
    role: 'judge',
    authorizedRoles: ['judge'],
    fullName: 'Denny Legacy',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });
  db.judges.push({
    id: 'jdg_legacy_1',
    userId: legacyJudgeUserId,
    fullName: 'Denny Legacy',
    email: 'denny.legacy@panel.org',
    organization: 'RVCE',
    specialization: 'AI',
    assignedRooms: ['A-101'],
    assignedTeamIds: [],
    isActive: true,
  });

  // 1 Admin only in Supabase Auth initially; 4 demo users & legacy unmigrated judge are NOT in auth.users
  assert.equal(getTestAuthUsersCount(), 1);
  assert.equal(hasTestAuthUserEmail('denny.legacy@panel.org'), false);

  const app = createApp();
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  try {
    // 1. Admin signs in natively with Supabase Auth ES256 JWT
    const adminLoginRes = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@innovedge.org',
        password: 'AdminSupabase99!',
        expectedRole: 'admin',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminSession = await adminLoginRes.json();
    const adminClaims = await verifySupabaseJwt(adminSession.token);
    assert.ok(adminClaims);
    assert.equal(adminClaims.authUserId, adminAuthId);

    // Register Room, Team (1 leader + 1 regular member), 1 Volunteer, and 1 Unactivated Judge
    await fetch(`${base}/admin/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({ roomNo: 'A-101', building: 'Block A', floor: '1st', capacity: 10 }),
    });
    await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        teamName: 'Orbit Systems',
        projectTitle: 'Edge Telemetry',
        department: 'CSE',
        semester: 3,
        section: 'A',
        subjectCode: 'DBMS',
        subject: 'Database Management Systems',
        className: '3rd Sem CSE-A',
        roomNo: 'A-101',
        members: [
          { studentCode: '1VX23CS001', fullName: 'Leader Alpha', email: 'leader.alpha@campus.edu', phone: '9845000001', isLeader: true },
          { studentCode: '1VX23CS002', fullName: 'Member Beta', email: 'member.beta@campus.edu', phone: '9845000002', isLeader: false },
        ],
      }),
    });
    await fetch(`${base}/admin/volunteers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        fullName: 'Meera Desk',
        srn: 'VOL101',
        email: 'meera.desk@campus.edu',
        phone: '9845000003',
        department: 'CSE',
        semester: 6,
        section: 'A',
      }),
    });

    // Count in Supabase Auth stays strictly 1 after admin registrations (no auto-provisioned auth accounts!)
    assert.equal(getTestAuthUsersCount(), 1);

    // 2. Unregistered & regular-member signups must NEVER create Supabase Auth identities
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Random Stranger',
            email: 'stranger@outside.org',
            role: 'judge',
            password: 'StrangerPass99!',
          }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Member Beta',
            email: 'member.beta@campus.edu',
            role: 'student',
            password: 'MemberPass99!',
          }),
        })
      ).status,
      403,
    );
    assert.equal(getTestAuthUsersCount(), 1);

    // 3. Student Leader & Volunteer complete single-page signup -> Supabase Auth users created & linked
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Leader Alpha',
            email: 'leader.alpha@campus.edu',
            role: 'student',
            password: 'LeaderPass99!',
          }),
        })
      ).status,
      201,
    );
    assert.equal(hasTestAuthUserEmail('leader.alpha@campus.edu'), true);
    assert.equal(getTestAuthUsersCount(), 2);

    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Meera Desk',
            email: 'meera.desk@campus.edu',
            role: 'volunteer',
            password: 'MeeraPass99!',
          }),
        })
      ).status,
      201,
    );
    assert.equal(hasTestAuthUserEmail('meera.desk@campus.edu'), true);
    assert.equal(getTestAuthUsersCount(), 3);

    // Password hashes are NEVER stored in plaintext or scrypt for Supabase-native users
    const leaderUser = db.users.find((u) => u.email === 'leader.alpha@campus.edu')!;
    assert.ok(leaderUser.authUserId);
    assert.equal(leaderUser.authProvider, 'supabase');
    assert.equal(leaderUser.passwordHash, '__SUPABASE_AUTH__');

    // 4. Transparent Legacy Credential Migration for Denny (wrong password fails without creating auth user; right password migrates)
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'denny.legacy@panel.org',
            password: 'WrongPassword99!',
            expectedRole: 'judge',
          }),
        })
      ).status,
      401,
    );
    assert.equal(hasTestAuthUserEmail('denny.legacy@panel.org'), false);

    const legacyLoginRes = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'denny.legacy@panel.org',
        password: 'DennyLegacy88!',
        expectedRole: 'judge',
      }),
    });
    assert.equal(legacyLoginRes.status, 200);
    const legacyLogin = await legacyLoginRes.json();
    assert.equal(hasTestAuthUserEmail('denny.legacy@panel.org'), true);
    const migratedDenny = db.users.find((u) => u.id === legacyJudgeUserId)!;
    assert.equal(migratedDenny.authProvider, 'supabase');
    assert.ok(migratedDenny.authUserId);
    assert.equal(migratedDenny.passwordHash, '__SUPABASE_AUTH__');

    // Judge workspace retrieves A-101 team automatically after migration
    const judgeTeams = await (
      await fetch(`${base}/judge/teams`, {
        headers: { Authorization: `Bearer ${legacyLogin.token}` },
      })
    ).json();
    assert.equal(judgeTeams.teams.length, 1);
    assert.equal(judgeTeams.teams[0].teamName, 'Orbit Systems');

    // 5. Multi-role single user (Meera also registered as Judge) -> 1 auth.users row, 2 independent tabs!
    await fetch(`${base}/admin/judges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({
        fullName: 'Meera Desk',
        email: 'meera.desk@campus.edu',
        organization: 'Tech Lab',
        expertise: 'Edge AI',
        assignedRooms: ['A-101'],
      }),
    });
    const authCountBeforeRoleLink = getTestAuthUsersCount();
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Meera Desk',
            email: 'meera.desk@campus.edu',
            role: 'judge',
            password: 'MeeraPass99!',
          }),
        })
      ).status,
      201,
    );
    assert.equal(getTestAuthUsersCount(), authCountBeforeRoleLink, 'Must NOT duplicate Supabase Auth identity for multi-role user');

    const tabVol = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'meera.desk@campus.edu', password: 'MeeraPass99!', expectedRole: 'volunteer' }),
      })
    ).json();
    const tabJudge = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'meera.desk@campus.edu', password: 'MeeraPass99!', expectedRole: 'judge' }),
      })
    ).json();
    assert.notEqual(tabVol.sid, tabJudge.sid);

    // Volunteer tab cannot escalate to Judge or Admin even by tampering X-Active-Role
    assert.equal(
      (
        await fetch(`${base}/judge/teams`, {
          headers: { Authorization: `Bearer ${tabVol.token}`, 'X-Active-Role': 'judge' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/admin/overview`, {
          headers: { Authorization: `Bearer ${tabVol.token}`, 'X-Active-Role': 'admin' },
        })
      ).status,
      403,
    );

    // Disabling ONLY Meera's Judge role revokes tabJudge while tabVol keeps working!
    const meeraJudgeId = db.judges.find((j) => j.email === 'meera.desk@campus.edu')!.id;
    await fetch(`${base}/admin/judges/${meeraJudgeId}/access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminSession.token}` },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(
      (await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${tabJudge.token}` } })).status,
      401,
    );
    assert.equal(
      (await fetch(`${base}/volunteer/attendance-list`, { headers: { Authorization: `Bearer ${tabVol.token}` } })).status,
      200,
    );

    // 6. Direct unlinked Supabase Auth signup bypass attempt -> rejected (403)
    const rogueAuthId = await seedTestSupabaseUser({
      email: 'bypass@evil.org',
      password: 'RoguePassword99!',
      fullName: 'Rogue Bypass',
      appUserId: 'usr_nonexistent',
    });
    const rogueLogin = await signInWithSupabasePassword('bypass@evil.org', 'RoguePassword99!');
    await bindTabSession({ sessionId: rogueLogin.sessionId, userId: 'usr_nonexistent', role: 'admin' });
    assert.ok(rogueAuthId);
    assert.equal(
      (
        await fetch(`${base}/admin/overview`, {
          headers: { Authorization: `Bearer ${rogueLogin.accessToken}` },
        })
      ).status,
      403,
    );

    // 7. Change Password works natively through Supabase Auth
    const stuLogin = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'leader.alpha@campus.edu', password: 'LeaderPass99!', expectedRole: 'student' }),
      })
    ).json();
    assert.equal(
      (
        await fetch(`${base}/auth/change-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${stuLogin.token}` },
          body: JSON.stringify({ currentPassword: 'LeaderPass99!', newPassword: 'UpdatedLeader77!' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'leader.alpha@campus.edu', password: 'UpdatedLeader77!', expectedRole: 'student' }),
        })
      ).status,
      200,
    );

    // 8. Verify no passwordHash or secret leaked in admin JSON responses
    const adminTeamsPayloadText = await (
      await fetch(`${base}/admin/teams`, { headers: { Authorization: `Bearer ${adminSession.token}` } })
    ).text();
    assert.equal(adminTeamsPayloadText.includes('passwordHash'), false);
    assert.equal(adminTeamsPayloadText.includes('password_hash'), false);
  } finally {
    delete process.env.INNOVNEXUS_TEST_MEMORY;
    srv.close();
    resetDbCacheForTests();
  }
});

test('Supabase config strips accidental quotes, Bearer prefix, and URL suffixes from deployment env vars', async () => {
  const { cleanEnvValue, getCandidateSecretKeys, getSupabaseConfig } = await import(
    '../server/services/supabaseAuth.ts'
  );
  const prevUrl = process.env.SUPABASE_URL;
  const prevPub = process.env.SUPABASE_PUBLISHABLE_KEY;
  const prevSec = process.env.SUPABASE_SECRET_KEY;
  const prevSrv = process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    assert.equal(cleanEnvValue(' "sb_secret_abc123" '), 'sb_secret_abc123');
    assert.equal(cleanEnvValue(" 'sb_publishable_xyz' "), 'sb_publishable_xyz');
    assert.equal(cleanEnvValue('\\"Bearer sb_secret_trimmed\\"\\n'), 'sb_secret_trimmed');

    process.env.SUPABASE_URL = '"https://demo.supabase.co/auth/v1/"';
    process.env.SUPABASE_PUBLISHABLE_KEY = '"sb_publishable_testkey"';
    process.env.SUPABASE_SECRET_KEY = '"sb_publishable_wrong"';
    process.env.SUPABASE_SERVICE_ROLE_KEY = "'Bearer sb_secret_fallbackkey'";

    const cfg = getSupabaseConfig();
    assert.equal(cfg.url, 'https://demo.supabase.co');
    assert.equal(cfg.publishableKey, 'sb_publishable_testkey');
    assert.equal(cfg.secretKey, 'sb_secret_fallbackkey');
    assert.equal(cfg.jwksUrl, 'https://demo.supabase.co/auth/v1/.well-known/jwks.json');
    assert.deepEqual(getCandidateSecretKeys(), ['sb_secret_fallbackkey']);
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    else delete process.env.SUPABASE_URL;
    if (prevPub !== undefined) process.env.SUPABASE_PUBLISHABLE_KEY = prevPub;
    else delete process.env.SUPABASE_PUBLISHABLE_KEY;
    if (prevSec !== undefined) process.env.SUPABASE_SECRET_KEY = prevSec;
    else delete process.env.SUPABASE_SECRET_KEY;
    if (prevSrv !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSrv;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});
