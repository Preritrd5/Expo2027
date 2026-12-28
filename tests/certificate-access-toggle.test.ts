import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';

test('Global Certificate Access ON/OFF toggle: backend 403 enforcement, data preservation, RBAC & UI contracts', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { createApp } = await import('../server/app.ts');
  const { resetDbCacheForTests, ensureDbLoaded, saveDb } = await import('../server/store.ts');
  const { generateId } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import(
    '../server/services/supabaseAuth.ts'
  );
  const { bindTabSession } = await import('../server/services/sessionService.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  assert.equal(db.meta.certificateAccessEnabled, true, 'Default certificateAccessEnabled must be TRUE');

  // Helper to seed active Supabase-linked user + tab-bound token
  async function seedSignedInUser(opts: {
    email: string;
    password: string;
    fullName: string;
    role: 'admin' | 'student' | 'volunteer' | 'judge';
  }) {
    const id = generateId('usr');
    const authUserId = await seedTestSupabaseUser({
      email: opts.email,
      password: opts.password,
      fullName: opts.fullName,
      appUserId: id,
    });
    db.users.push({
      id,
      authUserId,
      authProvider: 'supabase',
      migratedToSupabaseAt: new Date().toISOString(),
      email: opts.email,
      passwordHash: '__SUPABASE_AUTH__',
      role: opts.role,
      authorizedRoles: [opts.role],
      fullName: opts.fullName,
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    });
    const session = await signInWithSupabasePassword(opts.email, opts.password);
    await bindTabSession({
      sessionId: session.sessionId,
      userId: id,
      role: opts.role,
    });
    return { userId: id, token: session.accessToken, role: opts.role };
  }

  const admin = await seedSignedInUser({
    email: 'admin.cert@innovedge.org',
    password: 'AdminCertPassword1!',
    fullName: 'Expo Admin',
    role: 'admin',
  });
  db.meta.adminClaimed = true;

  const leaderReleased = await seedSignedInUser({
    email: 'lead.released@college.edu',
    password: 'StudentCertPassword1!',
    fullName: 'Asha Lead',
    role: 'student',
  });

  const leaderUnreleased = await seedSignedInUser({
    email: 'lead.unreleased@college.edu',
    password: 'StudentCertPassword2!',
    fullName: 'Rohan Pending',
    role: 'student',
  });

  const volunteer = await seedSignedInUser({
    email: 'vol.cert@college.edu',
    password: 'VolunteerPassword1!',
    fullName: 'Sam Volunteer',
    role: 'volunteer',
  });

  const approvedAt = '2026-12-28T05:00:00.000Z';
  db.teams.push(
    {
      id: 'tm_rel',
      teamCode: 'INX-101',
      teamName: 'AlphaBots',
      projectTitle: 'Autonomous Rover',
      projectDescription: 'Autonomous terrain mapping robot',
      department: 'CSE',
      semester: 5,
      section: 'A',
      subject: 'Project Expo',
      className: 'CSE 5th Sem A',
      roomNo: 'A-101',
      leaderId: 'mem_rel_1',
      qrToken: 'QR_TM_REL',
      certificateApproved: true,
      certificateApprovedAt: approvedAt,
      isActive: true,
      isSampleData: false,
      createdAt: approvedAt,
    },
    {
      id: 'tm_unrel',
      teamCode: 'INX-102',
      teamName: 'BetaWave',
      projectTitle: 'Solar Tracker',
      projectDescription: 'Dual axis solar array tracker',
      department: 'ECE',
      semester: 5,
      section: 'B',
      subject: 'Project Expo',
      className: 'ECE 5th Sem B',
      roomNo: 'A-102',
      leaderId: 'mem_unrel_1',
      qrToken: 'QR_TM_UNREL',
      certificateApproved: false,
      isActive: true,
      isSampleData: false,
      createdAt: approvedAt,
    },
  );

  db.members.push(
    {
      id: 'mem_rel_1',
      teamId: 'tm_rel',
      studentCode: 'PES1UG24CS001',
      userId: leaderReleased.userId,
      fullName: 'Asha Lead',
      email: 'lead.released@college.edu',
      phone: '9876543210',
      department: 'CSE',
      section: 'A',
      subject: 'Project Expo',
      className: 'CSE 5th Sem A',
      isLeader: true,
      qrToken: 'QR_M_REL_1',
      present: true,
    },
    {
      id: 'mem_rel_2',
      teamId: 'tm_rel',
      studentCode: 'PES1UG24CS002',
      fullName: 'Kiran Member',
      email: 'kiran.member@college.edu',
      phone: '9876543211',
      department: 'CSE',
      section: 'A',
      subject: 'Project Expo',
      className: 'CSE 5th Sem A',
      isLeader: false,
      qrToken: 'QR_M_REL_2',
      present: true,
    },
    {
      id: 'mem_unrel_1',
      teamId: 'tm_unrel',
      studentCode: 'PES1UG24EC001',
      userId: leaderUnreleased.userId,
      fullName: 'Rohan Pending',
      email: 'lead.unreleased@college.edu',
      phone: '9876543212',
      department: 'ECE',
      section: 'B',
      subject: 'Project Expo',
      className: 'ECE 5th Sem B',
      isLeader: true,
      qrToken: 'QR_M_UNREL_1',
      present: true,
    },
  );

  await saveDb();

  const app = createApp();
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  const reqApi = async (
    urlPath: string,
    opts?: { token?: string; role?: string; method?: string; body?: unknown },
  ) => {
    const headers: Record<string, string> = {};
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts?.role) headers['X-Active-Role'] = opts.role;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${urlPath}`, {
      method: opts?.method ?? 'GET',
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const json = await res.json();
    return { status: res.status, headers: res.headers, json };
  };

  try {
    // 1. Certificate Access = ON + Released team -> Allowed
    const relMeOn = await reqApi('/student/me', { token: leaderReleased.token, role: 'student' });
    assert.equal(relMeOn.status, 200);
    assert.equal(relMeOn.json.certificateAccessEnabled, true);
    assert.ok(relMeOn.json.certificateSettings, 'Released team receives certificateSettings when ON');
    assert.match(relMeOn.headers.get('cache-control') || '', /no-store/i);

    const pdfOn = await reqApi('/student/certificates/mem_rel_1/download', {
      token: leaderReleased.token,
      role: 'student',
    });
    assert.equal(pdfOn.status, 200);
    assert.equal(pdfOn.json.member.id, 'mem_rel_1');
    assert.ok(pdfOn.json.settings?.eventName);

    const zipOn = await reqApi('/student/certificates/archive/bundle', {
      token: leaderReleased.token,
      role: 'student',
    });
    assert.equal(zipOn.status, 200);
    assert.equal(zipOn.json.members.length, 2);

    // Cross-team boundary check: leaderReleased cannot download team B's member
    const crossTeam = await reqApi('/student/certificates/mem_unrel_1/download', {
      token: leaderReleased.token,
      role: 'student',
    });
    assert.equal(crossTeam.status, 403);

    // 2. Certificate Access = ON + Unreleased team -> Still blocked (403)
    const unrelMeOn = await reqApi('/student/me', { token: leaderUnreleased.token, role: 'student' });
    assert.equal(unrelMeOn.status, 200);
    assert.equal(unrelMeOn.json.certificateAccessEnabled, true);
    assert.equal(unrelMeOn.json.certificateSettings, null);

    const unrelPdfOn = await reqApi('/student/certificates/mem_unrel_1/download', {
      token: leaderUnreleased.token,
      role: 'student',
    });
    assert.equal(unrelPdfOn.status, 403);
    assert.equal(unrelPdfOn.json.code, 'CERTIFICATE_NOT_RELEASED');

    // 3. RBAC enforcement: Student / Volunteer / Unauthenticated cannot read or update admin toggle
    const studentGetToggle = await reqApi('/admin/certificate-access', {
      token: leaderReleased.token,
      role: 'student',
    });
    assert.equal(studentGetToggle.status, 403);

    const studentSetToggle = await reqApi('/admin/certificate-access', {
      method: 'POST',
      token: leaderReleased.token,
      role: 'student',
      body: { enabled: false },
    });
    assert.equal(studentSetToggle.status, 403);

    const volSetToggle = await reqApi('/admin/certificate-access', {
      method: 'POST',
      token: volunteer.token,
      role: 'volunteer',
      body: { enabled: false },
    });
    assert.equal(volSetToggle.status, 403);

    const unauthSetToggle = await reqApi('/admin/certificate-access', {
      method: 'POST',
      body: { enabled: false },
    });
    assert.equal(unauthSetToggle.status, 401);

    // Validation check: invalid payload rejected
    const badToggle = await reqApi('/admin/certificate-access', {
      method: 'POST',
      token: admin.token,
      role: 'admin',
      body: { enabled: 'off' },
    });
    assert.equal(badToggle.status, 400);

    // 4. Admin disables Certificate Access -> persists and enforces 403 everywhere for students
    const disableRes = await reqApi('/admin/certificate-access', {
      method: 'POST',
      token: admin.token,
      role: 'admin',
      body: { enabled: false },
    });
    assert.equal(disableRes.status, 200);
    assert.equal(disableRes.json.certificateAccess.enabled, false);
    assert.equal(disableRes.json.certificateAccess.updatedBy, 'admin.cert@innovedge.org');

    const adminSettingsOff = await reqApi('/admin/certificate-settings', {
      token: admin.token,
      role: 'admin',
    });
    assert.equal(adminSettingsOff.status, 200);
    assert.equal(adminSettingsOff.json.certificateAccess.enabled, false);
    assert.ok(adminSettingsOff.json.settings, 'Admin template designer remains accessible while OFF');

    // Admin team release controls still work while global student access is OFF
    const adminTeamsOff = await reqApi('/admin/teams', { token: admin.token, role: 'admin' });
    assert.equal(adminTeamsOff.status, 200);

    // Released student now receives locked state & zero certificateSettings
    const relMeOff = await reqApi('/student/me', { token: leaderReleased.token, role: 'student' });
    assert.equal(relMeOff.status, 200);
    assert.equal(relMeOff.json.certificateAccessEnabled, false);
    assert.equal(relMeOff.json.certificateSettings, null);
    assert.equal(relMeOff.json.team.certificateApproved, true, 'Existing release status preserved in DB');
    assert.equal(relMeOff.json.team.certificateApprovedAt, approvedAt);
    assert.match(relMeOff.headers.get('cache-control') || '', /no-store/i);

    // Direct PDF, archive ZIP, and download endpoints return 403
    for (const blockedPath of [
      '/student/certificates/mem_rel_1/download',
      '/student/certificates/mem_rel_2',
      '/student/certificates/archive/bundle',
      '/student/certificates/download-all',
    ]) {
      const blocked = await reqApi(blockedPath, { token: leaderReleased.token, role: 'student' });
      assert.equal(blocked.status, 403, `Expected 403 for ${blockedPath}`);
      assert.equal(blocked.json.code, 'CERTIFICATE_ACCESS_DISABLED');
      assert.match(blocked.headers.get('cache-control') || '', /no-store/i);
    }

    // 5. Data preservation verification before re-enabling
    assert.equal(db.teams.find((t) => t.id === 'tm_rel')?.certificateApproved, true);
    assert.equal(db.teams.find((t) => t.id === 'tm_rel')?.certificateApprovedAt, approvedAt);
    assert.equal(db.members.length, 3);
    assert.equal(db.teams.find((t) => t.id === 'tm_rel')?.qrToken, 'QR_TM_REL');

    // 6. Admin re-enables Certificate Access -> released certificates restore immediately without re-release
    const enableRes = await reqApi('/admin/certificate-access', {
      method: 'POST',
      token: admin.token,
      role: 'admin',
      body: { enabled: true },
    });
    assert.equal(enableRes.status, 200);
    assert.equal(enableRes.json.certificateAccess.enabled, true);

    const relMeRestored = await reqApi('/student/me', { token: leaderReleased.token, role: 'student' });
    assert.equal(relMeRestored.status, 200);
    assert.equal(relMeRestored.json.certificateAccessEnabled, true);
    assert.ok(relMeRestored.json.certificateSettings, 'Released certificates restored automatically');

    const pdfRestored = await reqApi('/student/certificates/mem_rel_1/download', {
      token: leaderReleased.token,
      role: 'student',
    });
    assert.equal(pdfRestored.status, 200);

    const zipRestored = await reqApi('/student/certificates/archive/bundle', {
      token: leaderReleased.token,
      role: 'student',
    });
    assert.equal(zipRestored.status, 200);

    // Unreleased team remains blocked even after re-enable
    const unrelStillBlocked = await reqApi('/student/certificates/mem_unrel_1/download', {
      token: leaderUnreleased.token,
      role: 'student',
    });
    assert.equal(unrelStillBlocked.status, 403);
    assert.equal(unrelStillBlocked.json.code, 'CERTIFICATE_NOT_RELEASED');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

test('AdminCertificates & StudentPortal UI enforce required copy, toggle confirmation, locked UI & backend download checks', () => {
  const adminCertSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/portals/admin/AdminCertificates.tsx'),
    'utf8',
  );
  const studentPortalSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/portals/StudentPortal.tsx'),
    'utf8',
  );
  const migrationSrc = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261228000000_certificate_access_toggle.sql'),
    'utf8',
  );

  // Admin Certificates control panel assertions
  assert.match(adminCertSrc, /Student Certificate Access/);
  assert.match(adminCertSrc, /Controls PDF and ZIP downloads for all students\./);
  assert.match(adminCertSrc, /Existing certificates, release statuses, and student records remain preserved\./);
  assert.match(adminCertSrc, /role="switch"/);
  assert.match(adminCertSrc, /Disable Student Certificate Access\?/);
  assert.match(adminCertSrc, /bg-\[#16865B\]/);
  assert.match(adminCertSrc, /bg-\[#475569\]/);

  // Student Portal locked state assertions
  assert.match(studentPortalSrc, /Locked/);
  assert.match(studentPortalSrc, /Certificate downloads are paused/);
  assert.match(
    studentPortalSrc,
    /Your administrator has temporarily disabled certificate downloads\. Please check back\s+later\./,
  );
  assert.match(studentPortalSrc, /\/api\/student\/certificates\/\$\{encodeURIComponent\(member\.id\)\}\/download/);
  assert.match(studentPortalSrc, /\/api\/student\/certificates\/archive\/bundle/);
  assert.match(studentPortalSrc, /subscribePortalSync/);

  // Safe migration defaults certificate_access_enabled to true
  assert.match(migrationSrc, /certificate_access_enabled\s+boolean\s+not\s+null\s+default\s+true/i);
});
