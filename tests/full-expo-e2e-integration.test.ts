import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { computeAttentionItems } from '../src/components/portals/admin/adminUtils.ts';
import {
  buildEvaluationResultsWorkbook,
  buildRoomAllocationWorkbook,
  generateJudgeImportTemplateBuffer,
  generateRoomImportTemplateBuffer,
  generateTeamImportTemplateBuffer,
  generateVolunteerImportTemplateBuffer,
  parseJudgesExcelBuffer,
  parseRoomsExcelBuffer,
  parseTeamsExcelBuffer,
  parseVolunteersExcelBuffer,
} from '../src/lib/excelUtils.ts';
import { buildStudentCertificatePdf } from '../src/lib/pdfUtils.ts';
import { generateQrDataUrl } from '../src/lib/qrUtils.ts';
import type { EvaluationCriterion } from '../src/shared/types.ts';

function populateSheetAndWrite<T extends string>(
  templateBytes: Uint8Array,
  sheetName: string,
  headers: readonly T[],
  rows: Array<Record<T, string | number>>,
): Uint8Array {
  const wb = XLSX.read(templateBytes, { type: 'array' });
  const ws = wb.Sheets[sheetName];
  assert.ok(ws, `Expected worksheet "${sheetName}"`);
  const matrix = rows.map((row) => headers.map((h) => row[h] ?? ''));
  XLSX.utils.sheet_add_aoa(ws, matrix, { origin: 'A2' });
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

test('Full 30-Step Realistic Expo E2E Integration: 10 Rooms, 100 Teams, 400 Participants, 20 Judges, 10 Volunteers, 5 Criteria (200 Evaluations)', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { createApp } = await import('../server/app.ts');
  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const prevAdminPasscode = process.env.ADMIN_PASSCODE;
  delete process.env.ADMIN_PASSCODE;

  resetDbCacheForTests();
  const db = await ensureDbLoaded();
  // Ensure clean isolated event state (0 teams, 0 rooms, 0 judges, 0 volunteers)
  db.teams = [];
  db.members = [];
  db.rooms = [];
  db.judges = [];
  db.volunteers = [];
  db.evaluations = [];
  db.criteria = [
    { id: 'cr_1', name: 'Innovation & Creativity', description: 'Originality', maxMarks: 10, sortOrder: 1, isActive: true, configVersion: 1 },
    { id: 'cr_2', name: 'Technical Implementation', description: 'Engineering', maxMarks: 10, sortOrder: 2, isActive: true, configVersion: 1 },
    { id: 'cr_3', name: 'Problem Relevance', description: 'Real-world fit', maxMarks: 10, sortOrder: 3, isActive: true, configVersion: 1 },
    { id: 'cr_4', name: 'Working Prototype', description: 'Live build', maxMarks: 10, sortOrder: 4, isActive: true, configVersion: 1 },
    { id: 'cr_5', name: 'Presentation', description: 'Demo clarity', maxMarks: 10, sortOrder: 5, isActive: true, configVersion: 1 },
  ];
  db.meta.evaluationConfig = {
    version: 1,
    published: true,
    allowDecimals: false,
    roundName: 'Main Project Evaluation',
  };

  const app = createApp();
  const srv = http.createServer(app);
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}/api`;

  try {
    // STEP 1: Isolated Admin claim & verify empty-event attention items never show "All Clear"
    const claimRes = await fetch(`${base}/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Chief Expo Admin',
        email: 'chief.admin@expo2027.edu',
        password: 'AdminStrong99!',
      }),
    });
    assert.equal(claimRes.status, 201);
    const { token: adminToken, user: adminUser } = await claimRes.json();
    assert.equal(adminUser.role, 'admin');

    const emptyOverview = await (
      await fetch(`${base}/admin/overview`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(emptyOverview.stats.totalTeams, 0);
    const emptyAttention = computeAttentionItems(emptyOverview);
    assert.equal(
      emptyAttention.length >= 4,
      true,
      'Empty event must show setup attention items and never claim All Clear',
    );

    // Public admin registration must stay blocked once claimed (when no passcode configured)
    assert.equal(
      (
        await fetch(`${base}/auth/claim-admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Rogue Admin',
            email: 'rogue@expo2027.edu',
            password: 'AdminStrong99!',
          }),
        })
      ).status,
      403,
    );

    // STEP 2–3: Generate all 4 official Excel templates & populate synthetic test records
    const [roomTpl, teamTpl, volTpl, judgeTpl] = await Promise.all([
      generateRoomImportTemplateBuffer(20),
      generateTeamImportTemplateBuffer(450),
      generateVolunteerImportTemplateBuffer(30),
      generateJudgeImportTemplateBuffer(40),
    ]);

    const roomRows = Array.from({ length: 10 }, (_, idx) => ({
      'Room Number': `R-${101 + idx}`,
      Building: idx < 5 ? 'Block A' : 'Block B',
      Floor: `${(idx % 3) + 1}th Floor`,
      'Team Capacity': 10,
    }));
    const populatedRoomsXlsx = populateSheetAndWrite(
      roomTpl,
      'Rooms',
      ['Room Number', 'Building', 'Floor', 'Team Capacity'] as const,
      roomRows,
    );

    const DEPTS = ['CSE', 'AML', 'EC', 'DSA'] as const;
    const teamSheetRows: Array<Record<string, string | number>> = [];
    for (let tIdx = 1; tIdx <= 100; tIdx += 1) {
      const teamId = `T${String(tIdx).padStart(3, '0')}`;
      const dept =
        tIdx <= 30 ? 'CSE' : tIdx <= 50 ? 'AML' : tIdx <= 80 ? 'EC' : 'DSA';
      const sem = dept === 'DSA' ? 1 : 3;
      const subjCode =
        dept === 'CSE' ? 'DBMS' : dept === 'AML' ? 'OOPS' : dept === 'EC' ? 'AEC' : 'DTI';
      const section = tIdx % 2 === 1 ? 'A' : 'B';
      for (let mIdx = 1; mIdx <= 4; mIdx += 1) {
        const stuNum = (tIdx - 1) * 4 + mIdx;
        teamSheetRows.push({
          'Team ID': teamId,
          'Team Name': `Team ${teamId}`,
          'Project Title': `Engineering System ${teamId}`,
          Department: dept,
          Semester: sem,
          Section: section,
          Subject: subjCode,
          SRN: `1VX23CS${String(stuNum).padStart(3, '0')}`,
          'Full Name': `Student ${teamId} M${mIdx}`,
          Email: `stu_${teamId.toLowerCase()}_${mIdx}@expo2027.edu`,
          Phone: `98450${String(10000 + stuNum)}`,
          Role: mIdx === 1 ? 'Leader' : 'Member',
        });
      }
    }
    const populatedTeamsXlsx = populateSheetAndWrite(
      teamTpl,
      'Teams',
      [
        'Team ID',
        'Team Name',
        'Project Title',
        'Department',
        'Semester',
        'Section',
        'Subject',
        'SRN',
        'Full Name',
        'Email',
        'Phone',
        'Role',
      ] as const,
      teamSheetRows,
    );

    const volunteerRows = Array.from({ length: 10 }, (_, idx) => ({
      'Full Name': `Volunteer Desk ${idx + 1}`,
      SRN: `VOL${String(idx + 1).padStart(3, '0')}`,
      Email: `vol${idx + 1}@expo2027.edu`,
      Phone: `98800${String(10000 + idx)}`,
      Department: DEPTS[idx % DEPTS.length],
      Semester: 6,
      Section: 'A',
    }));
    const populatedVolsXlsx = populateSheetAndWrite(
      volTpl,
      'Volunteers',
      ['Full Name', 'SRN', 'Email', 'Phone', 'Department', 'Semester', 'Section'] as const,
      volunteerRows,
    );

    const judgeRows = Array.from({ length: 20 }, (_, idx) => ({
      'Full Name': `Judge Panel ${idx + 1}`,
      Email: `judge${idx + 1}@panel2027.org`,
      Phone: `99000${String(10000 + idx)}`,
      Designation: 'Principal Engineer',
      Organization: 'Nexus Research',
      Department: DEPTS[idx % DEPTS.length],
      Expertise: 'Systems & AI',
    }));
    const populatedJudgesXlsx = populateSheetAndWrite(
      judgeTpl,
      'Judges',
      ['Full Name', 'Email', 'Phone', 'Designation', 'Organization', 'Department', 'Expertise'] as const,
      judgeRows,
    );

    // Parse & validate all 4 templates using the exact frontend parsers (no DB writes yet)
    const parsedRooms = await parseRoomsExcelBuffer(populatedRoomsXlsx);
    assert.equal(parsedRooms.fatalError, null);
    assert.equal(parsedRooms.analysis?.validCount, 10);

    const parsedTeams = await parseTeamsExcelBuffer(populatedTeamsXlsx);
    assert.equal(parsedTeams.fatalError, null);
    assert.equal(parsedTeams.analysis?.validTeamsCount, 100);
    assert.equal(parsedTeams.analysis?.totalParticipants, 400);
    assert.equal(parsedTeams.analysis?.totalLeaders, 100);
    assert.equal(parsedTeams.analysis?.totalMembers, 300);

    const parsedVols = await parseVolunteersExcelBuffer(populatedVolsXlsx);
    assert.equal(parsedVols.fatalError, null);
    assert.equal(parsedVols.analysis?.validCount, 10);

    const parsedJudges = await parseJudgesExcelBuffer(populatedJudgesXlsx);
    assert.equal(parsedJudges.fatalError, null);
    assert.equal(parsedJudges.analysis?.validCount, 20);

    // Verify preview produces ZERO DB writes
    assert.equal(db.rooms.length, 0);
    assert.equal(db.teams.length, 0);

    // STEP 4–7: Commit all 4 bulk imports via Admin API endpoints
    const rmImportRes = await fetch(`${base}/admin/rooms/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ rows: parsedRooms.rawRows }),
    });
    assert.equal(rmImportRes.status, 201);
    assert.equal((await rmImportRes.json()).importedRooms, 10);

    const tmImportRes = await fetch(`${base}/admin/teams/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ rows: parsedTeams.rawRows }),
    });
    assert.equal(tmImportRes.status, 201);
    const tmImportJson = await tmImportRes.json();
    assert.equal(tmImportJson.importedTeams, 100);
    assert.equal(tmImportJson.importedStudents, 400);

    // Duplicate team Excel upload must reject cleanly with 422 and leave DB count unchanged
    const dupTeamImportRes = await fetch(`${base}/admin/teams/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ rows: parsedTeams.rawRows }),
    });
    assert.equal(dupTeamImportRes.status, 422);
    assert.equal(db.teams.length, 100);

    const volImportRes = await fetch(`${base}/admin/volunteers/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ rows: parsedVols.rawRows }),
    });
    assert.equal(volImportRes.status, 201);
    assert.equal((await volImportRes.json()).importedVolunteers, 10);

    const jdgImportRes = await fetch(`${base}/admin/judges/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ rows: parsedJudges.rawRows }),
    });
    assert.equal(jdgImportRes.status, 201);
    const jdgImportJson = await jdgImportRes.json();
    assert.equal(jdgImportJson.importedJudges, 20);

    // STEP 8: Verify exact administrative overview counts (before any user signs up!)
    const overviewAfterImports = await (
      await fetch(`${base}/admin/overview`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.deepEqual(
      {
        totalRooms: overviewAfterImports.stats.totalRooms,
        totalTeams: overviewAfterImports.stats.totalTeams,
        totalStudents: overviewAfterImports.stats.totalStudents,
        totalJudges: overviewAfterImports.stats.totalJudges,
        totalVolunteers: overviewAfterImports.stats.totalVolunteers,
      },
      {
        totalRooms: 10,
        totalTeams: 100,
        totalStudents: 400,
        totalJudges: 20,
        totalVolunteers: 10,
      },
    );

    // Verify 400 unique individual student QR passes
    const uniqueStudentQrs = new Set(db.members.map((m) => m.qrToken));
    assert.equal(uniqueStudentQrs.size, 400);

    // STEP 9–10: Account eligibility + Concurrent signup guard + Independent multi-tab sessions
    // Regular member cannot create Student Portal account (403)
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Student T001 M2',
            email: 'stu_t001_2@expo2027.edu',
            role: 'student',
            password: 'MemberPass99!',
          }),
        })
      ).status,
      403,
    );

    // Concurrent signup race test for Leader T001: only ONE succeeds (201), second gets 409!
    const [s1, s2] = await Promise.all([
      fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Student T001 M1',
          email: 'stu_t001_1@expo2027.edu',
          role: 'student',
          password: 'LeaderPass99!',
        }),
      }),
      fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Student T001 M1',
          email: 'stu_t001_1@expo2027.edu',
          role: 'student',
          password: 'LeaderPass99!',
        }),
      }),
    ]);
    assert.deepEqual([s1.status, s2.status].sort(), [201, 409]);

    // Leader T002 + Volunteer 1 + All 20 Judges sign up cleanly
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Student T002 M1',
            email: 'stu_t002_1@expo2027.edu',
            role: 'student',
            password: 'LeaderPass99!',
          }),
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Volunteer Desk 1',
            email: 'vol1@expo2027.edu',
            role: 'volunteer',
            password: 'VolPass99!',
          }),
        })
      ).status,
      201,
    );

    const judgeSignups = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: `Judge Panel ${i + 1}`,
            email: `judge${i + 1}@panel2027.org`,
            role: 'judge',
            password: 'JudgePass99!',
          }),
        }),
      ),
    );
    assert.equal(judgeSignups.every((r) => r.status === 201), true);

    // Concurrent independent logins: Student T001, Student T002, Volunteer 1, Judges 1..20
    const [{ token: stu1Token }, { token: stu2Token }, { token: vol1Token }] = await Promise.all([
      fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'stu_t001_1@expo2027.edu',
          password: 'LeaderPass99!',
          expectedRole: 'student',
        }),
      }).then((r) => r.json()),
      fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'stu_t002_1@expo2027.edu',
          password: 'LeaderPass99!',
          expectedRole: 'student',
        }),
      }).then((r) => r.json()),
      fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'vol1@expo2027.edu',
          password: 'VolPass99!',
          expectedRole: 'volunteer',
        }),
      }).then((r) => r.json()),
    ]);

    const judgeTokens = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: `judge${i + 1}@panel2027.org`,
            password: 'JudgePass99!',
            expectedRole: 'judge',
          }),
        }).then((r) => r.json().then((d) => d.token as string)),
      ),
    );

    // Student T001 only sees Team T001; Student T002 only sees Team T002
    const stu1Me = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stu1Token}` } })
    ).json();
    const stu2Me = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stu2Token}` } })
    ).json();
    assert.equal(stu1Me.team.teamCode, 'T001');
    assert.equal(stu2Me.team.teamCode, 'T002');
    // Unreleased certificate must stay null
    assert.equal(stu1Me.certificateSettings, null);

    // Participant CRUD verification on Team T003: Add member #5, edit, then remove #5 (leader/present protected)
    const team003 = db.teams.find((t) => t.teamCode === 'T003')!;
    const addMemRes = await fetch(`${base}/admin/teams/${team003.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        studentCode: '1VX23CS999',
        fullName: 'Extra Member T003',
        email: 'extra_t003@expo2027.edu',
        phone: '9845099999',
      }),
    });
    assert.equal(addMemRes.status, 201);
    const addedMem = (await addMemRes.json()).member;
    assert.equal(addedMem.qrToken, 'INX-STU-1VX23CS999');

    const editMemRes = await fetch(`${base}/admin/teams/${team003.id}/members/${addedMem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ fullName: 'Extra Member T003 Edited' }),
    });
    assert.equal(editMemRes.status, 200);
    assert.equal((await editMemRes.json()).member.fullName, 'Extra Member T003 Edited');

    // Leader deletion guard (409)
    const t003Leader = db.members.find((m) => m.teamId === team003.id && m.isLeader)!;
    assert.equal(
      (
        await fetch(`${base}/admin/teams/${team003.id}/members/${t003Leader.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      409,
    );

    // Cleanly remove the extra member #5 to restore exact 400 participants
    assert.equal(
      (
        await fetch(`${base}/admin/teams/${team003.id}/members/${addedMem.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      200,
    );
    assert.equal(db.members.length, 400);

    // STEP 11: Preview & Commit Auto-Allocation -> 100 teams across 10 rooms (10 each)
    const allocPreview = await (
      await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();
    assert.equal(allocPreview.eligibleCount, 100);
    assert.equal(allocPreview.availableSlots, 100);
    assert.equal(allocPreview.canAllocateCount, 100);
    assert.equal(allocPreview.insufficientCapacityWarning, null);

    const allocCommit = await (
      await fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();
    assert.equal(allocCommit.assigned, 100);
    assert.equal(allocCommit.remaining, 0);

    const roomsPayload = await (
      await fetch(`${base}/admin/rooms`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    assert.equal(roomsPayload.summary.totalCapacity, 100);
    assert.equal(roomsPayload.summary.assignedTeams, 100);
    assert.equal(roomsPayload.summary.remainingSlots, 0);
    assert.equal(
      roomsPayload.rooms.every((r: { assignedCount: number }) => r.assignedCount === 10),
      true,
    );

    // STEP 12–13: Assign 2 judges per room across the 10 rooms (20 judges total) -> 200 expected evaluations
    const sortedJudges = [...db.judges].sort((a, b) => a.email.localeCompare(b.email));
    for (let rIdx = 0; rIdx < 10; rIdx += 1) {
      const roomNo = `R-${101 + rIdx}`;
      const jA = db.judges.find((j) => j.email === `judge${rIdx * 2 + 1}@panel2027.org`)!;
      const jB = db.judges.find((j) => j.email === `judge${rIdx * 2 + 2}@panel2027.org`)!;
      await Promise.all([
        fetch(`${base}/admin/judges/${jA.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ assignedRooms: [roomNo] }),
        }),
        fetch(`${base}/admin/judges/${jB.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ assignedRooms: [roomNo] }),
        }),
      ]);
    }
    assert.equal(sortedJudges.length, 20);

    // Every single one of the 20 judges must automatically receive all 10 teams in their assigned room
    const judgeWorkspaces = await Promise.all(
      judgeTokens.map((tok) =>
        fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${tok}` } }).then((r) =>
          r.json(),
        ),
      ),
    );
    for (const ws of judgeWorkspaces) {
      assert.equal(ws.teams.length, 10);
      assert.equal(ws.stats.assignedTeams, 10);
      assert.equal(ws.stats.pendingEvaluations, 10);
    }

    // Check unassigned room authorization guard: Judge 1 cannot evaluate a team in Judge 3's room (403)
    const judge3Team = judgeWorkspaces[2].teams[0];
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeTokens[0]}` },
          body: JSON.stringify({
            teamId: judge3Team.id,
            scores: Object.fromEntries(db.criteria.map((c) => [c.id, 8])),
            comments: 'Cross-room attempt',
          }),
        })
      ).status,
      403,
    );

    // STEP 14–17: QR generation + individual QR verification + single-participant check-in (no team-wide auto mark!)
    const sampleQrDataUrl = await generateQrDataUrl(stu1Me.members[0].qrToken, 256);
    assert.equal(sampleQrDataUrl.startsWith('data:image/png;base64,'), true);

    const lookupLeaderQr = await (
      await fetch(`${base}/volunteer/lookup-team`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vol1Token}` },
        body: JSON.stringify({ code: stu1Me.members[0].qrToken }),
      })
    ).json();
    assert.equal(lookupLeaderQr.matchedBy, 'student');
    assert.equal(lookupLeaderQr.matchedStudentId, stu1Me.members[0].id);

    // Check in ONLY Team T001 leader + 249 other participants (= 250 present, 150 pending)
    const first250Ids = db.members.slice(0, 250).map((m) => m.id);
    for (let i = 0; i < first250Ids.length; i += 20) {
      const batch = first250Ids.slice(i, i + 20);
      const markRes = await fetch(`${base}/volunteer/mark-attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vol1Token}` },
        body: JSON.stringify({ studentIds: batch, present: true }),
      });
      assert.equal(markRes.status, 200);
    }

    // Duplicate scan of same student is idempotent (updated: 0, no duplicate record)
    const dupScan = await (
      await fetch(`${base}/volunteer/mark-attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${vol1Token}` },
        body: JSON.stringify({ studentIds: [first250Ids[0]], present: true }),
      })
    ).json();
    assert.equal(dupScan.updated, 0);

    const syncedOverview = await (
      await fetch(`${base}/admin/overview`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    assert.equal(syncedOverview.stats.presentStudents, 250);
    assert.equal(syncedOverview.stats.absentStudents, 150);

    // STEP 18–23: Evaluation criteria, drafts, all 200 official submissions, reopen & resubmit, rankings
    // Negative score & > maxMarks validation guard (400)
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeTokens[0]}` },
          body: JSON.stringify({
            teamId: judgeWorkspaces[0].teams[0].id,
            scores: { cr_1: 11, cr_2: 8, cr_3: 8, cr_4: 8, cr_5: 8 },
          }),
        })
      ).status,
      400,
    );

    // Draft save on first team
    const draftRes = await fetch(`${base}/judge/evaluations/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeTokens[0]}` },
      body: JSON.stringify({
        teamId: judgeWorkspaces[0].teams[0].id,
        scores: { cr_1: 9, cr_2: 8 },
        comments: 'Initial prototype check',
      }),
    });
    assert.equal(draftRes.status, 200);

    // Draft must NOT count toward official completion counts
    const evalsBeforeSubmit = await (
      await fetch(`${base}/admin/evaluations`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    assert.equal(evalsBeforeSubmit.summary.submittedEvaluations, 0);
    assert.equal(evalsBeforeSubmit.summary.savedDrafts, 1);

    // Submit all 200 evaluations (20 judges × 10 assigned teams each) sequentially per room/judge cleanly
    for (let jIdx = 0; jIdx < 20; jIdx += 1) {
      const tok = judgeTokens[jIdx];
      const assigned = judgeWorkspaces[jIdx].teams;
      const roomRankInPair = jIdx % 2; // Judge A gives 9/criterion (45), Judge B gives 7 or exact 0..10 pattern
      for (let tPos = 0; tPos < assigned.length; tPos += 1) {
        const tm = assigned[tPos];
        // Give Room 1 Team 0 a known tie/distinct score and test exact 0 acceptance on Team 9!
        const perCrit =
          tPos === 9 && roomRankInPair === 1
            ? 0
            : Math.max(1, 10 - tPos - roomRankInPair);
        const scores = Object.fromEntries(
          (db.criteria as EvaluationCriterion[]).map((c) => [c.id, perCrit]),
        );
        const subRes = await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
          body: JSON.stringify({
            teamId: tm.id,
            scores,
            comments: `Feedback from judge ${jIdx + 1} for ${tm.teamCode}`,
            suggestions: 'Scale pilot testing',
          }),
        });
        assert.equal(subRes.status, 200, `Failed judge ${jIdx + 1} team ${tm.teamCode}`);
      }
    }

    // Duplicate resubmission without reopen must return 409
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeTokens[0]}` },
          body: JSON.stringify({
            teamId: judgeWorkspaces[0].teams[0].id,
            scores: Object.fromEntries(db.criteria.map((c) => [c.id, 10])),
          }),
        })
      ).status,
      409,
    );

    const fullEvals = await (
      await fetch(`${base}/admin/evaluations`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    assert.equal(fullEvals.summary.expectedEvaluations, 200);
    assert.equal(fullEvals.summary.submittedEvaluations, 200);
    assert.equal(fullEvals.summary.fullyEvaluatedTeams, 100);
    assert.equal(fullEvals.summary.overallProgressPct, 100);

    // Reopen 1 evaluation -> excluded temporarily -> resubmit -> back to 200 & history preserved!
    const targetSub = fullEvals.submissions[0];
    const reopenRes = await fetch(`${base}/admin/evaluations/${targetSub.evaluationId}/reopen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ reason: 'Audit score verification' }),
    });
    assert.equal(reopenRes.status, 200);

    const afterReopen = await (
      await fetch(`${base}/admin/evaluations`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    assert.equal(afterReopen.summary.submittedEvaluations, 199);

    const reopenedJudgeIdx = db.judges.findIndex((j) => j.id === targetSub.judgeId);
    // Notice judge order aligns if fetched by judge email:
    const jNum = Number(db.judges[reopenedJudgeIdx].email.match(/^judge(\d+)@/)![1]) - 1;
    const resubmitRes = await fetch(`${base}/judge/evaluations/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeTokens[jNum]}` },
      body: JSON.stringify({
        teamId: targetSub.teamId,
        scores: Object.fromEntries(db.criteria.map((c) => [c.id, 10])),
        comments: 'Verified and updated',
      }),
    });
    assert.equal(resubmitRes.status, 200);
    const resubmittedJson = await resubmitRes.json();
    assert.equal(resubmittedJson.evaluation.revisionCount, 3);
    assert.equal(resubmittedJson.evaluation.history.length, 3);

    // STEP 24–26: Release certificates for Team T001 -> Student T001 sees certificates, Student T002 does NOT -> build real PDF!
    const releaseRes = await fetch(`${base}/admin/teams/${stu1Me.team.id}/certificate-toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ approved: true }),
    });
    assert.equal(releaseRes.status, 200);

    const stu1AfterCert = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stu1Token}` } })
    ).json();
    const stu2AfterCert = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stu2Token}` } })
    ).json();
    assert.ok(stu1AfterCert.certificateSettings);
    assert.equal(stu2AfterCert.certificateSettings, null);

    // Verify individual certificate PDF builds cleanly with jsPDF & embeds participant & event name
    const pdfDoc = await buildStudentCertificatePdf(
      stu1AfterCert.members[0],
      stu1AfterCert.team,
      stu1AfterCert.certificateSettings,
    );
    const pdfBytes = pdfDoc.output('arraybuffer');
    assert.equal(pdfBytes.byteLength > 1000, true);

    // STEP 27–28: Verify Excel exports (Room Allocation 3-sheet + Evaluation Results 4-sheet)
    const roomsLatest = await (
      await fetch(`${base}/admin/rooms`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    const roomAllocWbBytes = await buildRoomAllocationWorkbook({
      rooms: roomsLatest.rooms,
      unassigned: roomsLatest.unassigned,
    });
    const parsedAllocExport = XLSX.read(roomAllocWbBytes, { type: 'array' });
    assert.deepEqual(parsedAllocExport.SheetNames, ['Rooms', 'Team Allocation', 'Unassigned Teams']);
    assert.equal(
      XLSX.utils.sheet_to_json(parsedAllocExport.Sheets['Team Allocation']).length,
      100,
    );

    const finalEvals = await (
      await fetch(`${base}/admin/evaluations`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    const evalWbBytes = await buildEvaluationResultsWorkbook({
      rows: finalEvals.rows,
      submissions: finalEvals.submissions,
      judgeProgress: finalEvals.judgeProgress,
      criteria: finalEvals.criteria,
      roundName: finalEvals.evaluationConfig.roundName,
    });
    const parsedEvalExport = XLSX.read(evalWbBytes, { type: 'array' });
    assert.deepEqual(parsedEvalExport.SheetNames, [
      'Team Rankings',
      'Judge-Wise Marks',
      'Evaluation Progress',
      'Detailed Criteria',
    ]);
    assert.equal(
      XLSX.utils.sheet_to_json(parsedEvalExport.Sheets['Team Rankings']).length,
      100,
    );
    assert.equal(
      XLSX.utils.sheet_to_json(parsedEvalExport.Sheets['Judge-Wise Marks']).length,
      200,
    );

    // STEP 30: Security / Disabled account guard — disabling Student T001 revokes their active session (401) and blocks re-login (403)!
    await fetch(`${base}/admin/teams/${stu1Me.team.id}/leader-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(
      (
        await fetch(`${base}/student/me`, {
          headers: { Authorization: `Bearer ${stu1Token}` },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'stu_t001_1@expo2027.edu',
            password: 'LeaderPass99!',
            expectedRole: 'student',
          }),
        })
      ).status,
      403,
    );
  } finally {
    delete process.env.INNOVNEXUS_TEST_MEMORY;
    if (prevAdminPasscode !== undefined) process.env.ADMIN_PASSCODE = prevAdminPasscode;
    else delete process.env.ADMIN_PASSCODE;
    srv.close();
    resetDbCacheForTests();
  }
});
