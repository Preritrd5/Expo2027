import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  classifyFacultyDepartment,
  isExplicitDataScienceDepartment,
} from '../src/shared/evaluationUtils.ts';
import {
  generateJudgeImportTemplateBuffer,
  generateRoomImportTemplateBuffer,
  generateVolunteerImportTemplateBuffer,
  parseJudgesExcelBuffer,
} from '../src/lib/excelUtils.ts';

function buildWorkbookBuffer(sheetName: string, rows: string[][]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

test('Faculty department classifier distinguishes CSE vs Data Science labels (including CSE-DS)', () => {
  assert.equal(classifyFacultyDepartment('CSE'), 'CSE');
  assert.equal(classifyFacultyDepartment('CSE-A'), 'CSE');
  assert.equal(classifyFacultyDepartment('Computer Science and Engineering'), 'CSE');
  assert.equal(classifyFacultyDepartment('CS'), 'CSE');

  assert.equal(classifyFacultyDepartment('DS'), 'DS');
  assert.equal(classifyFacultyDepartment('CSE-DS'), 'DS');
  assert.equal(classifyFacultyDepartment('CSE (DS)'), 'DS');
  assert.equal(classifyFacultyDepartment('CSE DS'), 'DS');
  assert.equal(classifyFacultyDepartment('CS-DS'), 'DS');
  assert.equal(classifyFacultyDepartment('CSDS'), 'DS');
  assert.equal(classifyFacultyDepartment('Data Science'), 'DS');
  assert.equal(classifyFacultyDepartment('Data Science & Analytics'), 'DS');
  assert.equal(classifyFacultyDepartment('DSA'), 'DS');

  assert.equal(isExplicitDataScienceDepartment('DS'), true);
  assert.equal(isExplicitDataScienceDepartment('CSE-DS'), true);
  assert.equal(isExplicitDataScienceDepartment('Data Science'), true);
  assert.equal(isExplicitDataScienceDepartment('DSA'), false);

  assert.equal(classifyFacultyDepartment('ECE'), '');
  assert.equal(classifyFacultyDepartment('AIML'), '');
  assert.equal(classifyFacultyDepartment(''), '');
});

test('parseJudgesExcelBuffer imports mixed CSE & DS faculty via official template and flexible faculty sheet', async () => {
  // 1. Official Judges template with mixed CSE, DS, CSE-DS, Data Science, DSA labels
  const templateBytes = await generateJudgeImportTemplateBuffer(10);
  const wb = XLSX.read(templateBytes, { type: 'array' });
  const ws = wb.Sheets.Judges;
  const rows = [
    ['Dr. Aarav CSE', 'aarav.cse@snpsu.edu', '9845010001', 'Professor', 'SNPSU', 'CSE', 'Systems'],
    ['Dr. Bhavna DS', 'bhavna.ds@snpsu.edu', '9845010002', 'Assoc. Prof', 'SNPSU', 'DS', 'Analytics'],
    ['Dr. Chetan CSEDS', 'chetan.cseds@snpsu.edu', '9845010003', 'Asst. Prof', 'SNPSU', 'CSE-DS', 'Data Mining'],
    ['Dr. Divya DataSci', 'divya.ds@snpsu.edu', '9845010004', 'Professor', 'SNPSU', 'Data Science', 'Big Data'],
    ['Dr. Esha CS', 'esha.cse@snpsu.edu', '9845010005', 'Asst. Prof', 'SNPSU', 'Computer Science', 'DBMS'],
  ];
  rows.forEach((vals, idx) => {
    vals.forEach((v, c) => {
      ws[XLSX.utils.encode_cell({ r: idx + 1, c })] = { t: 's', v };
    });
  });
  ws['!ref'] = 'A1:G6';

  const parsedOfficial = await parseJudgesExcelBuffer(
    XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
  );
  assert.equal(parsedOfficial.fatalError, null);
  assert.equal(parsedOfficial.analysis?.issues.length, 0);
  assert.equal(parsedOfficial.analysis?.validCount, 5);
  assert.deepEqual(
    parsedOfficial.analysis?.judges.map((j) => j.department),
    ['CSE', 'DS', 'DS', 'DS', 'CSE'],
  );

  // 2. Flexible mixed faculty sheet (alternate sheet name & header aliases, no Phone/Designation/Organization)
  const flexBytes = buildWorkbookBuffer('Faculty List', [
    ['Faculty Name', 'Email ID', 'Dept'],
    ['Prof. Kiran Rao', 'kiran.cse@snpsu.edu', 'CSE'],
    ['Prof. Lata Shetty', 'lata.ds@snpsu.edu', 'CSE-DS'],
    ['Prof. Mohan Das', 'mohan.ds@snpsu.edu', 'Data Science'],
    ['Prof. Neha Verma', 'neha.cse@snpsu.edu', 'CSE-A'],
  ]);
  const parsedFlex = await parseJudgesExcelBuffer(flexBytes);
  assert.equal(parsedFlex.fatalError, null);
  assert.equal(parsedFlex.analysis?.issues.length, 0);
  assert.equal(parsedFlex.analysis?.validCount, 4);
  assert.deepEqual(
    parsedFlex.analysis?.judges.map((j) => j.department),
    ['CSE', 'DS', 'DS', 'CSE'],
  );

  // 3. Cross-template rejection guard remains intact
  const volBytes = await generateVolunteerImportTemplateBuffer(5);
  const roomBytes = await generateRoomImportTemplateBuffer(5);
  const badVol = await parseJudgesExcelBuffer(volBytes);
  const badRoom = await parseJudgesExcelBuffer(roomBytes);
  assert.match(badVol.fatalError || '', /Invalid worksheet name/);
  assert.match(badRoom.fatalError || '', /Invalid worksheet name/);
});

test('E2E: Import Excel mixed CSE+DS faculty -> Auto Assign Judges assigns strictly 1 CSE + 1 DS to every occupied class', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  const adminAuthId = await seedTestSupabaseUser({
    email: 'admin.cseds@expo.edu',
    password: 'AdminPass99!',
    fullName: 'CSE-DS Admin',
    appUserId: 'usr_cseds_admin',
  });
  const nowIso = new Date().toISOString();
  db.users.push({
    id: 'usr_cseds_admin',
    authUserId: adminAuthId,
    authProvider: 'supabase',
    email: 'admin.cseds@expo.edu',
    passwordHash: hashPassword('AdminPass99!'),
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'CSE-DS Admin',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: nowIso,
  });

  // Set up 4 occupied classes (CSE, DS, mixed CSE+DS, and CSE-DS) + 1 empty room
  db.rooms = [
    { id: 'rm_1', roomNo: 'A-101', building: 'Block A', floor: '1st', capacity: 10, isActive: true },
    { id: 'rm_2', roomNo: 'A-102', building: 'Block A', floor: '1st', capacity: 10, isActive: true },
    { id: 'rm_3', roomNo: 'A-103', building: 'Block A', floor: '1st', capacity: 10, isActive: true },
    { id: 'rm_4', roomNo: 'A-104', building: 'Block A', floor: '1st', capacity: 10, isActive: true },
    { id: 'rm_empty', roomNo: 'C-999', building: 'Block C', floor: '2nd', capacity: 10, isActive: true },
  ];
  db.teams = [
    { id: 't1', teamCode: 'T-01', teamName: 'Team CSE 1', projectTitle: 'P1', projectDescription: '', department: 'CSE', semester: 5, section: 'A', className: '5th Sem CSE-A', subject: 'DBMS', subjectCode: 'DBMS', roomNo: 'A-101', leaderId: 'm1', qrToken: 'qr_t1', isSampleData: false, isActive: true, certificateApproved: false, createdAt: nowIso },
    { id: 't2', teamCode: 'T-02', teamName: 'Team DS 1', projectTitle: 'P2', projectDescription: '', department: 'DS', semester: 5, section: 'A', className: '5th Sem DS-A', subject: 'ML', subjectCode: 'ML', roomNo: 'A-102', leaderId: 'm2', qrToken: 'qr_t2', isSampleData: false, isActive: true, certificateApproved: false, createdAt: nowIso },
    { id: 't3', teamCode: 'T-03', teamName: 'Team Mix CSE', projectTitle: 'P3', projectDescription: '', department: 'CSE', semester: 3, section: 'A', className: '3rd Sem CSE-A', subject: 'OOPS', subjectCode: 'OOPS', roomNo: 'A-103', leaderId: 'm3', qrToken: 'qr_t3', isSampleData: false, isActive: true, certificateApproved: false, createdAt: nowIso },
    { id: 't4', teamCode: 'T-04', teamName: 'Team Mix DS', projectTitle: 'P4', projectDescription: '', department: 'CSE-DS', semester: 3, section: 'B', className: '3rd Sem CSE-DS-B', subject: 'BDT', subjectCode: 'BDT', roomNo: 'A-103', leaderId: 'm4', qrToken: 'qr_t4', isSampleData: false, isActive: true, certificateApproved: false, createdAt: nowIso },
    { id: 't5', teamCode: 'T-05', teamName: 'Team CSE-DS', projectTitle: 'P5', projectDescription: '', department: 'CSE-DS', semester: 5, section: 'A', className: '5th Sem CSE-DS-A', subject: 'ML', subjectCode: 'ML', roomNo: 'A-104', leaderId: 'm5', qrToken: 'qr_t5', isSampleData: false, isActive: true, certificateApproved: false, createdAt: nowIso },
  ];
  db.judges = [];

  const adminLogin = await signInWithSupabasePassword('admin.cseds@expo.edu', 'AdminPass99!');
  await bindTabSession({ sessionId: adminLogin.sessionId, userId: 'usr_cseds_admin', role: 'admin' });
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminLogin.accessToken}`,
  };

  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  const base = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Parse and bulk-import mixed CSE + DS faculty spreadsheet
    const mixedBytes = buildWorkbookBuffer('CSE and DS Faculty', [
      ['Full Name', 'Email', 'Department', 'Designation', 'Organization'],
      ['Dr. CSE One', 'cse1@snpsu.edu', 'CSE', 'Professor', 'SNPSU'],
      ['Dr. CSE Two', 'cse2@snpsu.edu', 'Computer Science', 'Assoc. Prof', 'SNPSU'],
      ['Dr. DS One', 'ds1@snpsu.edu', 'DS', 'Professor', 'SNPSU'],
      ['Dr. DS Two', 'ds2@snpsu.edu', 'CSE-DS', 'Asst. Prof', 'SNPSU'],
    ]);
    const parsed = await parseJudgesExcelBuffer(mixedBytes);
    assert.equal(parsed.fatalError, null);
    assert.equal(parsed.analysis?.validCount, 4);

    const importRes = await fetch(`${base}/admin/judges/bulk-import`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ rows: parsed.rawRows }),
    });
    assert.equal(importRes.status, 201, await importRes.clone().text());
    assert.equal((await importRes.json()).importedJudges, 4);

    // 2. Preview Auto Assign Judges
    const previewRes = await fetch(`${base}/admin/judges/auto-assign/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ allowCrossDepartment: false }),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.summary.occupiedRooms, 4);
    assert.equal(preview.summary.emptyRooms, 1);
    assert.equal(preview.summary.fullyCoveredRooms, 4);
    assert.equal(preview.summary.proposedNewAssignments, 8);

    for (const row of preview.rows) {
      if (row.roomNo === 'C-999') {
        assert.equal(row.coverageStatus, 'EMPTY_ROOM');
        assert.equal(row.proposedJudgeIds.length, 0);
      } else {
        assert.equal(row.coverageStatus, 'FULLY_COVERED');
        assert.equal(row.proposedJudgeIds.length, 2);
        const depts = [row.judge1.department, row.judge2.department].sort();
        assert.deepEqual(depts, ['CSE', 'DS']);
      }
    }

    // 3. Commit Auto Assign Judges
    const commitRes = await fetch(`${base}/admin/judges/auto-assign/commit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ allowCrossDepartment: false }),
    });
    assert.equal(commitRes.status, 200);
    const committed = await commitRes.json();
    assert.equal(committed.addedAssignments, 8);

    for (const roomNo of ['A-101', 'A-102', 'A-103', 'A-104']) {
      const assigned = db.judges.filter((j) => j.assignedRooms.includes(roomNo));
      assert.equal(assigned.length, 2, `Room ${roomNo} must have exactly 2 judges`);
      assert.deepEqual(
        assigned.map((j) => classifyFacultyDepartment(j.department)).sort(),
        ['CSE', 'DS'],
        `Room ${roomNo} must have 1 CSE + 1 DS judge`,
      );
    }
    assert.equal(db.judges.some((j) => j.assignedRooms.includes('C-999')), false);

    // 4. Verify idempotency (second run adds 0 assignments)
    const secondCommit = await (
      await fetch(`${base}/admin/judges/auto-assign/commit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ allowCrossDepartment: false }),
      })
    ).json();
    assert.equal(secondCommit.addedAssignments, 0);
  } finally {
    server.close();
  }
});
