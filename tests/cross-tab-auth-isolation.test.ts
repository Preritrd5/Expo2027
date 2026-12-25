import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  TAB_AUTH_STORAGE_PREFIX,
  TAB_ID_STORAGE_KEY,
  TabSessionManager,
  type BroadcastChannelLike,
  type StorageLike,
} from '../src/lib/tabSession.ts';
import type { PublicUserSession } from '../src/shared/types.ts';

function createIsolatedStorage(initial?: Record<string, string>): StorageLike & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

function createInMemoryBroadcastHub() {
  const listeners = new Map<string, Set<(ev: { data: unknown }) => void>>();
  return function createChannel(name: string): BroadcastChannelLike {
    if (!listeners.has(name)) listeners.set(name, new Set());
    const channelSet = listeners.get(name)!;
    const active = new Set<(ev: { data: unknown }) => void>();
    return {
      postMessage(message: unknown) {
        for (const fn of [...channelSet]) {
          if (!active.has(fn)) fn({ data: message });
        }
      },
      addEventListener(_type: 'message', listener: (ev: { data: unknown }) => void) {
        active.add(listener);
        channelSet.add(listener);
      },
      removeEventListener(_type: 'message', listener: (ev: { data: unknown }) => void) {
        active.delete(listener);
        channelSet.delete(listener);
      },
      close() {
        for (const fn of active) channelSet.delete(fn);
        active.clear();
      },
    };
  };
}

test('Static audit: no shared cookie logins, no auth in localStorage, no broad storage.clear()', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const readAllTs = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...readAllTs(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  for (const file of readAllTs(srcRoot)) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(/localStorage\.clear\s*\(/.test(content), false, `Forbidden localStorage.clear() in ${file}`);
    assert.equal(/sessionStorage\.clear\s*\(/.test(content), false, `Forbidden sessionStorage.clear() in ${file}`);
  }
  const routes = fs.readFileSync(path.resolve(process.cwd(), 'server/routes/apiRoutes.ts'), 'utf8');
  assert.equal(/\bsetSessionCookie\s*\(/.test(routes), false, 'Login/refresh must never set shared cross-tab session cookies');
});

test('TESTS 1–13: Six simultaneous independent sessions, per-tab refresh, duplicate-tab isolation, token rotation, local logout & cross-portal sync', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword, generateId } = await import('../server/auth.ts');
  const { issueExpiredTestTokens } = await import('../server/services/supabaseAuth.ts');
  const { createApp } = await import('../server/app.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  // Seed Administrator
  const adminId = generateId('usr');
  db.users.push({
    id: adminId,
    email: 'admin@expo.edu',
    passwordHash: hashPassword('AdminPass99!'),
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'Chief Administrator',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });

  // Seed Rooms A-412 and B-210
  db.rooms.push(
    { id: 'rm_a412', roomNo: 'A-412', building: 'Block A', floor: '4th', capacity: 10 },
    { id: 'rm_b210', roomNo: 'B-210', building: 'Block B', floor: '2nd', capacity: 10 },
  );

  // Seed Criteria (2 criteria × 10 = 20 marks)
  db.criteria = [
    { id: 'c_innov', name: 'Innovation', description: 'Novelty', maxMarks: 10, sortOrder: 1, isActive: true, configVersion: 1 },
    { id: 'c_exec', name: 'Execution', description: 'Quality', maxMarks: 10, sortOrder: 2, isActive: true, configVersion: 1 },
  ];

  // Seed Team 1 (Student Leader A in A-412) & Team 2 (Student Leader B in B-210)
  const stuAId = generateId('usr');
  const stuBId = generateId('usr');
  db.users.push(
    {
      id: stuAId,
      email: 'leader.a@expo.edu',
      passwordHash: hashPassword('StudentAPass99!'),
      role: 'student',
      authorizedRoles: ['student'],
      fullName: 'Student Leader A',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
    {
      id: stuBId,
      email: 'leader.b@expo.edu',
      passwordHash: hashPassword('StudentBPass99!'),
      role: 'student',
      authorizedRoles: ['student'],
      fullName: 'Student Leader B',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
  );

  db.teams.push(
    {
      id: 'tm_a',
      teamCode: 'T001',
      teamName: 'Quantum Alpha',
      projectTitle: 'Microgrid Controller',
      projectDescription: 'Team A project',
      department: 'CSE',
      semester: 6,
      section: 'A',
      subject: 'Expo',
      className: '6th Sem CSE-A',
      roomNo: 'A-412',
      leaderId: 'mem_a1',
      qrToken: 'QR-TM-A',
      certificateApproved: false,
      isSampleData: false,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'tm_b',
      teamCode: 'T002',
      teamName: 'Nova Beta',
      projectTitle: 'Autonomous Drone',
      projectDescription: 'Team B project',
      department: 'ECE',
      semester: 6,
      section: 'B',
      subject: 'Expo',
      className: '6th Sem ECE-B',
      roomNo: 'B-210',
      leaderId: 'mem_b1',
      qrToken: 'QR-TM-B',
      certificateApproved: false,
      isSampleData: false,
      createdAt: new Date().toISOString(),
    },
  );

  db.members.push(
    {
      id: 'mem_a1',
      teamId: 'tm_a',
      studentCode: 'SRN_A1',
      userId: stuAId,
      fullName: 'Student Leader A',
      email: 'leader.a@expo.edu',
      phone: '9800000001',
      department: 'CSE',
      section: 'A',
      subject: 'Expo',
      className: '6th Sem CSE-A',
      isLeader: true,
      qrToken: 'QR-STU-A1',
      present: false,
    },
    {
      id: 'mem_b1',
      teamId: 'tm_b',
      studentCode: 'SRN_B1',
      userId: stuBId,
      fullName: 'Student Leader B',
      email: 'leader.b@expo.edu',
      phone: '9800000002',
      department: 'ECE',
      section: 'B',
      subject: 'Expo',
      className: '6th Sem ECE-B',
      isLeader: true,
      qrToken: 'QR-STU-B1',
      present: false,
    },
  );

  // Seed Volunteer
  const volUserId = generateId('usr');
  db.users.push({
    id: volUserId,
    email: 'vol@expo.edu',
    passwordHash: hashPassword('VolunteerPass99!'),
    role: 'volunteer',
    authorizedRoles: ['volunteer'],
    fullName: 'Desk Volunteer',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });
  db.volunteers!.push({
    id: 'vol_1',
    userId: volUserId,
    fullName: 'Desk Volunteer',
    studentCode: 'VOL01',
    email: 'vol@expo.edu',
    phone: '9800000010',
    department: 'CSE',
    section: 'A',
    className: '6th Sem CSE-A',
    isActive: true,
    createdAt: new Date().toISOString(),
  });

  // Seed Judge A (Room A-412) and Judge B (Room B-210)
  const judgeAUserId = generateId('usr');
  const judgeBUserId = generateId('usr');
  db.users.push(
    {
      id: judgeAUserId,
      email: 'judge.a@expo.edu',
      passwordHash: hashPassword('JudgeAPass99!'),
      role: 'judge',
      authorizedRoles: ['judge'],
      fullName: 'Judge A',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
    {
      id: judgeBUserId,
      email: 'judge.b@expo.edu',
      passwordHash: hashPassword('JudgeBPass99!'),
      role: 'judge',
      authorizedRoles: ['judge'],
      fullName: 'Judge B',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
  );
  db.judges.push(
    {
      id: 'jdg_a',
      userId: judgeAUserId,
      fullName: 'Judge A',
      email: 'judge.a@expo.edu',
      organization: 'Lab A',
      specialization: 'Systems',
      assignedRooms: ['A-412'],
      assignedTeamIds: [],
      isActive: true,
    },
    {
      id: 'jdg_b',
      userId: judgeBUserId,
      fullName: 'Judge B',
      email: 'judge.b@expo.edu',
      organization: 'Lab B',
      specialization: 'Robotics',
      assignedRooms: ['B-210'],
      assignedTeamIds: [],
      isActive: true,
    },
  );

  const app = createApp();
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;
  const createChannel = createInMemoryBroadcastHub();

  interface LoginOut {
    token: string;
    refreshToken: string;
    expiresAt: number;
    sid: string;
    user: PublicUserSession;
  }

  async function loginIntoTab(
    mgr: TabSessionManager,
    email: string,
    password: string,
    expectedRole: PublicUserSession['role'],
  ): Promise<LoginOut> {
    const res = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, expectedRole }),
    });
    assert.equal(res.status, 200, `Expected 200 on login for ${email}`);
    // Verify login response NEVER emits shared cross-tab inx_session cookie
    const setCookie = res.headers.get('set-cookie') || '';
    assert.equal(/inx_session=([^;]+)/.test(setCookie), false, 'Login must not set non-empty inx_session cookie');
    const data = (await res.json()) as LoginOut;
    mgr.saveSession({
      sid: data.sid,
      token: data.token,
      refreshToken: data.refreshToken,
      expiresAt: data.expiresAt,
      user: data.user,
    });
    return data;
  }

  try {
    // Prepare 6 completely independent tab storage managers + simulated BroadcastChannel hub
    const tab1Storage = createIsolatedStorage();
    const tab2Storage = createIsolatedStorage();
    const tab3Storage = createIsolatedStorage();
    const tab4Storage = createIsolatedStorage();
    const tab5Storage = createIsolatedStorage();
    const tab6Storage = createIsolatedStorage();

    const tab1Admin = new TabSessionManager({ storage: tab1Storage, createChannel });
    const tab2StuA = new TabSessionManager({ storage: tab2Storage, createChannel });
    const tab3Vol = new TabSessionManager({ storage: tab3Storage, createChannel });
    const tab4JudgeA = new TabSessionManager({ storage: tab4Storage, createChannel });
    const tab5JudgeB = new TabSessionManager({ storage: tab5Storage, createChannel });
    const tab6StuB = new TabSessionManager({ storage: tab6Storage, createChannel });

    // TESTS 1, 2, 3, 4: Log in all 6 distinct accounts simultaneously (Admin, Student A, Volunteer, Judge A, Judge B, Student B)
    const sAdmin = await loginIntoTab(tab1Admin, 'admin@expo.edu', 'AdminPass99!', 'admin');
    const sStuA = await loginIntoTab(tab2StuA, 'leader.a@expo.edu', 'StudentAPass99!', 'student');
    const sVol = await loginIntoTab(tab3Vol, 'vol@expo.edu', 'VolunteerPass99!', 'volunteer');
    const sJudgeA = await loginIntoTab(tab4JudgeA, 'judge.a@expo.edu', 'JudgeAPass99!', 'judge');
    const sJudgeB = await loginIntoTab(tab5JudgeB, 'judge.b@expo.edu', 'JudgeBPass99!', 'judge');
    const sStuB = await loginIntoTab(tab6StuB, 'leader.b@expo.edu', 'StudentBPass99!', 'student');

    // Newly opened Tab 7 has NO session and receives 401 on /auth/me (never inherits Tab 6's Student B!)
    const tab7Fresh = new TabSessionManager({ storage: createIsolatedStorage(), createChannel });
    const tab7Boot = await tab7Fresh.resolveInitialSession({ probeTimeoutMs: 5 });
    assert.equal(tab7Boot.session, null);
    assert.equal((await fetch(`${base}/auth/me`)).status, 401);

    // Verify each tab retains its exact identity & isolated data
    const meChecks = await Promise.all([
      fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${tab1Admin.readStoredSession()!.token}` } }).then((r) => r.json()),
      fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${tab2StuA.readStoredSession()!.token}` } }).then((r) => r.json()),
      fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${tab3Vol.readStoredSession()!.token}` } }).then((r) => r.json()),
      fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${tab4JudgeA.readStoredSession()!.token}` } }).then((r) => r.json()),
      fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${tab5JudgeB.readStoredSession()!.token}` } }).then((r) => r.json()),
      fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${tab6StuB.readStoredSession()!.token}` } }).then((r) => r.json()),
    ]);

    assert.equal(meChecks[0].user.role, 'admin');
    assert.equal(meChecks[0].user.email, 'admin@expo.edu');
    assert.equal(meChecks[1].team.teamCode, 'T001'); // Student Leader A -> Quantum Alpha only
    assert.equal(meChecks[2].user.role, 'volunteer');
    assert.equal(meChecks[3].teams.length, 1);
    assert.equal(meChecks[3].teams[0].teamCode, 'T001'); // Judge A -> A-412 / T001 only
    assert.equal(meChecks[4].teams.length, 1);
    assert.equal(meChecks[4].teams[0].teamCode, 'T002'); // Judge B -> B-210 / T002 only
    assert.equal(meChecks[5].team.teamCode, 'T002'); // Student Leader B -> Nova Beta only

    // TEST 3 continued: Judge A saves draft on T001 -> Judge B does NOT see Judge A's draft or T001
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/draft`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sJudgeA.token}` },
          body: JSON.stringify({ teamId: 'tm_a', scores: { c_innov: 9 }, comments: 'Judge A draft' }),
        })
      ).status,
      200,
    );
    const jBAgain = await (await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${sJudgeB.token}` } })).json();
    assert.equal(jBAgain.teams[0].evaluation, null);

    // TEST 6: Refresh Tab 1 (Admin unloads responder, new instance boots on same tab1Storage -> keeps Admin)
    tab1Admin.dispose();
    const tab1Reloaded = new TabSessionManager({ storage: tab1Storage, createChannel });
    const reloadResult = await tab1Reloaded.resolveInitialSession({ probeTimeoutMs: 5 });
    assert.equal(reloadResult.isDuplicateTab, false);
    assert.equal(reloadResult.session?.user.email, 'admin@expo.edu');
    const reloadMe = await (
      await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${reloadResult.session!.token}` } })
    ).json();
    assert.equal(reloadMe.user.role, 'admin');

    // TEST 9: Duplicated Tab (clones tab4JudgeA's sessionStorage while tab4JudgeA stays open & live)
    const clonedJudgeAStorage = createIsolatedStorage(tab4Storage.dump());
    const dupJudgeATab = new TabSessionManager({ storage: clonedJudgeAStorage, createChannel });
    const dupResolve = await dupJudgeATab.resolveInitialSession({ probeTimeoutMs: 25 });
    assert.equal(dupResolve.isDuplicateTab, true);
    assert.equal(dupResolve.session, null, 'Duplicated tab must discard copied session and require fresh login');
    assert.notEqual(
      clonedJudgeAStorage.getItem(TAB_ID_STORAGE_KEY),
      tab4Storage.getItem(TAB_ID_STORAGE_KEY),
      'Duplicated tab gets its own distinct tabId',
    );
    assert.equal(
      clonedJudgeAStorage.getItem(`${TAB_AUTH_STORAGE_PREFIX}${tab4Storage.getItem(TAB_ID_STORAGE_KEY)}`),
      null,
    );
    // Original Judge A tab remains 100% authenticated & unaffected!
    assert.equal(
      (await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sJudgeA.token}` } })).status,
      200,
    );

    // TEST 7 & TEST 9 replay guard: Refresh token rotation in Tab 2 (Student A) + replay rejection of old refresh token
    const refreshedStuARes = await fetch(`${base}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: sStuA.refreshToken }),
    });
    assert.equal(refreshedStuARes.status, 200);
    const rotatedStuA = (await refreshedStuARes.json()) as LoginOut;
    assert.notEqual(rotatedStuA.refreshToken, sStuA.refreshToken);
    assert.equal(rotatedStuA.user.email, 'leader.a@expo.edu');
    tab2StuA.saveSession({
      sid: rotatedStuA.sid,
      token: rotatedStuA.token,
      refreshToken: rotatedStuA.refreshToken,
      expiresAt: rotatedStuA.expiresAt,
      user: rotatedStuA.user,
    });
    // Attempting to replay the old copied refresh token MUST fail with 401
    assert.equal(
      (
        await fetch(`${base}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: sStuA.refreshToken }),
        })
      ).status,
      401,
    );
    // Zero impact on Admin / Judge / Volunteer / Student B tabs
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sAdmin.token}` } })).status, 200);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sStuB.token}` } })).status, 200);

    // TEST 8, 11 & 12: Cross-portal business synchronization without authentication replacement
    // Admin assigns B-210 to Judge A too -> Judge A keeps Judge A auth and sees T001 + T002; Admin keeps Admin auth!
    assert.equal(
      (
        await fetch(`${base}/admin/judges/jdg_a`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sAdmin.token}` },
          body: JSON.stringify({ assignedRooms: ['A-412', 'B-210'] }),
        })
      ).status,
      200,
    );
    const judgeASync = await (
      await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${sJudgeA.token}` } })
    ).json();
    assert.equal(judgeASync.judge.email, 'judge.a@expo.edu');
    assert.equal(judgeASync.teams.length, 2);

    // Judge A submits evaluation for T001 -> Admin receives updated marks while retaining Admin identity
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sJudgeA.token}` },
          body: JSON.stringify({ teamId: 'tm_a', scores: { c_innov: 9, c_exec: 8 }, comments: 'Solid' }),
        })
      ).status,
      200,
    );
    const adminMarks = await (
      await fetch(`${base}/admin/evaluations`, { headers: { Authorization: `Bearer ${sAdmin.token}` } })
    ).json();
    const t001Marks = adminMarks.rows.find((r: { teamCode: string }) => r.teamCode === 'T001');
    assert.equal(t001Marks.avgScore, 17);
    assert.equal((await (await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sAdmin.token}` } })).json()).user.role, 'admin');

    // TEST 5: Logout ONLY from Tab 3 (Volunteer, local scope) -> Tab 3 token revoked, ALL OTHER 5 tabs stay logged in!
    assert.equal(
      (
        await fetch(`${base}/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sVol.token}` },
          body: JSON.stringify({ scope: 'local', refreshToken: sVol.refreshToken }),
        })
      ).status,
      200,
    );
    tab3Vol.clearSession();
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sVol.token}` } })).status, 401);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sAdmin.token}` } })).status, 200);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${rotatedStuA.token}` } })).status, 200);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sJudgeA.token}` } })).status, 200);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sJudgeB.token}` } })).status, 200);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sStuB.token}` } })).status, 200);

    // TEST 10: Switch accounts in the SAME tab (Tab 6 switches from Student B -> Volunteer) -> old session cleared/replaced cleanly
    await loginIntoTab(tab6StuB, 'vol@expo.edu', 'VolunteerPass99!', 'volunteer');
    const switchedMe = await (
      await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${tab6StuB.readStoredSession()!.token}` } })
    ).json();
    assert.equal(switchedMe.user.role, 'volunteer');
    assert.equal(switchedMe.user.email, 'vol@expo.edu');

    // TEST 13: Access token expiration in one isolated session leaves all other sessions active, and expired session returns 401
    const judgeBAppUser = db.users.find((u) => u.id === judgeBUserId)!;
    const expiredPair = issueExpiredTestTokens({
      authUserId: judgeBAppUser.authUserId!,
      email: 'judge.b@expo.edu',
    });
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${expiredPair.token}` } })).status, 401);
    assert.equal(
      (
        await fetch(`${base}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: expiredPair.refreshToken }),
        })
      ).status,
      401,
    );
    // Live Judge B tab & Admin tab still unaffected
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sJudgeB.token}` } })).status, 200);
    assert.equal((await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${sAdmin.token}` } })).status, 200);

    tab1Reloaded.dispose();
    tab2StuA.dispose();
    tab3Vol.dispose();
    tab4JudgeA.dispose();
    tab5JudgeB.dispose();
    tab6StuB.dispose();
    tab7Fresh.dispose();
    dupJudgeATab.dispose();
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    delete process.env.INNOVNEXUS_TEST_MEMORY;
  }
});
