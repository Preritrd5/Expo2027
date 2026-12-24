import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

import {
  TEAM_IMPORT_HEADERS,
  TEAM_IMPORT_WORKSHEET_NAME,
  generateClassName,
  groupAndValidateRawRows,
  type RawSheetImportRow,
} from '../src/shared/teamImportSchema.ts';
import {
  generateTeamImportTemplateBuffer,
  parseTeamsExcelBuffer,
} from '../src/lib/excelUtils.ts';

function buildSheetFromAoA(
  aoa: unknown[][],
  sheetName = TEAM_IMPORT_WORKSHEET_NAME,
  extra?: { merges?: XLSX.Range[]; formulaCell?: { r: number; c: number; f: string } },
): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (extra?.merges) ws['!merges'] = extra.merges;
  if (extra?.formulaCell) {
    const addr = XLSX.utils.encode_cell({ r: extra.formulaCell.r, c: extra.formulaCell.c });
    ws[addr] = { t: 'n', f: extra.formulaCell.f, v: 2 };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

function makeRawRow(
  rowNumber: number,
  overrides: Partial<Record<(typeof TEAM_IMPORT_HEADERS)[number], string>>,
): RawSheetImportRow {
  return {
    rowNumber,
    values: {
      'Team ID': 'T001',
      'Team Name': 'Quantum Spark',
      'Project Title': 'Smart Energy Grid',
      Department: 'CSE',
      Semester: '6',
      Section: 'A',
      Subject: 'Project Expo',
      SRN: `SRN00${rowNumber}`,
      'Full Name': `Student ${rowNumber}`,
      Email: `student${rowNumber}@example.com`,
      Phone: `900000000${rowNumber}`,
      Role: 'Member',
      ...overrides,
    },
    formulaColumns: [],
  };
}

test('Class generation formats ordinal semester strings consistently', () => {
  assert.equal(generateClassName(1, 'cse', 'a'), '1st Sem CSE-A');
  assert.equal(generateClassName(2, 'ise', 'b'), '2nd Sem ISE-B');
  assert.equal(generateClassName(3, 'ece', 'b'), '3rd Sem ECE-B');
  assert.equal(generateClassName(6, 'cse', 'a'), '6th Sem CSE-A');
  assert.equal(generateClassName(11, 'me', 'a'), '11th Sem ME-A');
});

test('Official Excel template structure, formatting, validations, and parser compatibility', async () => {
  const bytes = await generateTeamImportTemplateBuffer(40);
  const zip = await JSZip.loadAsync(bytes);

  const sheetXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  const stylesXml = await zip.file('xl/styles.xml')?.async('string');
  const workbookXml = await zip.file('xl/workbook.xml')?.async('string');

  assert.ok(sheetXml && stylesXml && workbookXml);
  assert.match(workbookXml, /name="Teams"/);
  assert.match(stylesXml, /FF201F1D/);
  assert.match(stylesXml, /FFE9C77C/);
  assert.match(sheetXml, /ySplit="1"/);
  assert.match(sheetXml, /autoFilter ref="A1:L1"/);
  assert.match(sheetXml, /&quot;Leader,Member&quot;/);
  assert.match(stylesXml, /numFmtId="49"/);
  assert.match(sheetXml, /style="4"/);

  // Template itself must have zero sample participant rows
  const blankRes = await parseTeamsExcelBuffer(bytes);
  assert.match(blankRes.fatalError || '', /No participant rows/);

  // Populate a copy of the generated template workbook and verify roundtrip parsing
  const wb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Teams']);
  const ws = wb.Sheets.Teams;
  const sampleRows = [
    ['T001', 'Quantum Spark', 'Smart Energy Grid', 'CSE', 6, 'A', 'Project Expo', '001SRN', 'Prerit', 'prerit@example.com', '0900000001', 'Leader'],
    ['T002', 'Tech Titans', 'AI Assistant', 'ECE', 4, 'B', 'Project Expo', 'SRN005', 'Rahul', 'rahul@example.com', '+91 9000000005', 'Leader'],
    ['T001', 'Quantum Spark', 'Smart Energy Grid', 'CSE', 6, 'A', 'Project Expo', 'SRN002', 'Prem', 'prem@example.com', '9000000002', 'Member'],
    ['T002', 'Tech Titans', 'AI Assistant', 'ECE', 4, 'B', 'Project Expo', 'SRN006', 'Ravi', 'ravi@example.com', '9000000006', 'Member'],
  ];
  sampleRows.forEach((rowVals, i) => {
    rowVals.forEach((v, colIdx) => {
      const addr = XLSX.utils.encode_cell({ r: i + 1, c: colIdx });
      ws[addr] = { t: typeof v === 'number' ? 'n' : 's', v };
    });
  });
  ws['!ref'] = 'A1:L5';

  const populatedBytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
  const parsed = await parseTeamsExcelBuffer(populatedBytes);

  assert.equal(parsed.fatalError, null);
  assert.ok(parsed.analysis);
  assert.equal(parsed.analysis.totalTeams, 2);
  assert.equal(parsed.analysis.totalParticipants, 4);
  assert.equal(parsed.analysis.validTeamsCount, 2);
  assert.equal(parsed.analysis.issues.length, 0);

  const t1 = parsed.analysis.teams.find((t) => t.externalTeamId === 'T001')!;
  assert.equal(t1.className, '6th Sem CSE-A');
  assert.equal(t1.members.length, 2);
  assert.equal(t1.members[0].srn, '001SRN');
  assert.equal(t1.members[0].phone, '0900000001');
  assert.equal(t1.members[0].isLeader, true);
});

test('Excel parser rejects corrupted, empty, legacy header, multi-sheet, merged, and formula workbooks', async () => {
  const emptyRes = await parseTeamsExcelBuffer(new Uint8Array());
  assert.match(emptyRes.fatalError || '', /empty/);

  const corruptRes = await parseTeamsExcelBuffer(new Uint8Array([1, 2, 3, 4, 5]));
  assert.match(corruptRes.fatalError || '', /Could not read workbook/);

  const legacyBuf = buildSheetFromAoA([
    ['TeamName', 'StudentCode', 'FullName', 'Email', 'IsLeader'],
    ['Nova', '1VE23CS001', 'Aarav', 'a@campus.edu', 'yes'],
  ]);
  const legacyRes = await parseTeamsExcelBuffer(legacyBuf);
  assert.match(legacyRes.fatalError || '', /Outdated spreadsheet template/);

  const wrongNameBuf = buildSheetFromAoA([Array.from(TEAM_IMPORT_HEADERS)], 'Sheet1');
  const wrongNameRes = await parseTeamsExcelBuffer(wrongNameBuf);
  assert.match(wrongNameRes.fatalError || '', /Invalid worksheet name/);

  const mergedBuf = buildSheetFromAoA(
    [
      Array.from(TEAM_IMPORT_HEADERS),
      ['T001', 'Quantum', 'Grid', 'CSE', 6, 'A', 'Expo', 'S1', 'One', 'one@x.com', '9000000001', 'Leader'],
    ],
    TEAM_IMPORT_WORKSHEET_NAME,
    { merges: [{ s: { r: 1, c: 0 }, e: { r: 2, c: 0 } }] },
  );
  const mergedRes = await parseTeamsExcelBuffer(mergedBuf);
  assert.match(mergedRes.fatalError || '', /Merged cells/);

  const formulaBuf = buildSheetFromAoA(
    [
      Array.from(TEAM_IMPORT_HEADERS),
      ['T001', 'Quantum', 'Grid', 'CSE', 6, 'A', 'Expo', 'S1', 'One', 'one@x.com', '9000000001', 'Leader'],
    ],
    TEAM_IMPORT_WORKSHEET_NAME,
    { formulaCell: { r: 1, c: 1, f: '1+1' } },
  );
  const formulaRes = await parseTeamsExcelBuffer(formulaBuf);
  assert.equal(formulaRes.fatalError, null);
  assert.ok(formulaRes.analysis && formulaRes.analysis.issues.length > 0);
  assert.match(formulaRes.analysis.issues[0].message, /Formula expressions/);
});

test('Validation detects duplicate SRN, duplicate Email, invalid phone/semester, multiple/missing leaders, >8 members, and mismatched metadata', () => {
  const analysis = groupAndValidateRawRows(
    [
      makeRawRow(2, { 'Team ID': 'T001', SRN: 'SRN1', Email: 'l1@x.com', Role: 'Leader' }),
      makeRawRow(3, { 'Team ID': 'T001', SRN: 'SRN1', Email: 'm2@x.com', Role: 'Member' }), // dup SRN
      makeRawRow(4, { 'Team ID': 'T001', SRN: 'SRN3', Email: 'l1@x.com', Role: 'Leader' }), // dup email + 2nd leader
      makeRawRow(5, {
        'Team ID': 'T001',
        'Project Title': 'Different Title',
        SRN: 'SRN4',
        Email: 'm4@x.com',
        Phone: '123',
        Semester: '99',
        Role: 'Member',
      }),
      // Team T002 with 0 leaders
      makeRawRow(6, { 'Team ID': 'T002', SRN: 'SRN5', Email: 'm5@x.com', Role: 'Member' }),
      // Team T003 with 9 members
      ...Array.from({ length: 9 }).map((_, idx) =>
        makeRawRow(7 + idx, {
          'Team ID': 'T003',
          SRN: `S3_${idx}`,
          Email: `s3_${idx}@x.com`,
          Role: idx === 0 ? 'Leader' : 'Member',
        }),
      ),
    ],
    {
      existingTeamIds: new Set(['T_EXIST']),
      existingSrns: new Set(['EXISTING_SRN']),
      existingEmails: new Set(['existing@x.com']),
    },
  );

  const msgs = analysis.issues.map((i) => `${i.column}:${i.message}`).join(' | ');
  assert.match(msgs, /Duplicate SRN/);
  assert.match(msgs, /Duplicate email/);
  assert.match(msgs, /multiple leaders/);
  assert.match(msgs, /Invalid phone/);
  assert.match(msgs, /Semester must be/);
  assert.match(msgs, /must contain exactly one Leader/);
  assert.match(msgs, /exceeds eight participants/);
});

test('End-to-end backend: bulk import, leader-only activation, member denial, leader change, attendance sync, and security boundaries', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inx-full-test-'));
  process.env.INNOVNEXUS_STORE_PATH = path.join(tmpDir, 'store.json');

  const { resetDbCacheForTests, getDb } = await import('../server/store.ts');
  const { signToken, hashPassword } = await import('../server/auth.ts');
  const { default: apiRoutes } = await import('../server/routes/apiRoutes.ts');
  const { generateId } = await import('../server/auth.ts');

  resetDbCacheForTests();
  const db = getDb();
  const adminId = generateId('usr');
  db.users.push({
    id: adminId,
    email: 'chief.admin@campus.edu',
    passwordHash: hashPassword('AdminSecure99!'),
    role: 'admin',
    fullName: 'Chief Admin',
    isActive: true,
    accountStatus: 'active',
    createdAt: new Date().toISOString(),
  });
  const volId = generateId('usr');
  db.users.push({
    id: volId,
    email: 'vol.desk@campus.edu',
    passwordHash: hashPassword('VolPass99!'),
    role: 'volunteer',
    fullName: 'Desk Volunteer',
    isActive: true,
    accountStatus: 'active',
    createdAt: new Date().toISOString(),
  });

  const adminToken = signToken({
    sub: adminId,
    email: 'chief.admin@campus.edu',
    role: 'admin',
    isDemo: false,
  });
  const volToken = signToken({
    sub: volId,
    email: 'vol.desk@campus.edu',
    role: 'volunteer',
    isDemo: false,
  });

  const app = express();
  app.use(express.json());
  app.use('/api', apiRoutes);
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  try {
    // Public registration & demo disabled
    const regRes = await fetch(`${base}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'X', email: 'x@x.com', password: 'Password1', role: 'student' }),
    });
    assert.equal(regRes.status, 403);

    const demoRes = await fetch(`${base}/auth/demo-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(demoRes.status, 403);

    // Reject atomic bulk import if one team has error -> 0 teams created
    const badImport = await fetch(`${base}/admin/teams/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        rows: [
          makeRawRow(2, { 'Team ID': 'T100', SRN: 'S100', Email: 's100@campus.edu', Role: 'Leader' }),
          makeRawRow(3, { 'Team ID': 'T101', SRN: 'S101', Email: 'bad-email', Role: 'Member' }),
        ],
      }),
    });
    assert.equal(badImport.status, 422);
    assert.equal(db.teams.length, 0);

    // Valid bulk import: 1 team with 1 leader + 2 regular members
    const goodImport = await fetch(`${base}/admin/teams/bulk-import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        rows: [
          makeRawRow(2, { 'Team ID': 'T001', 'Team Name': 'Quantum Spark', SRN: 'SRN001', 'Full Name': 'Prerit', Email: 'prerit@example.com', Role: 'Leader' }),
          makeRawRow(3, { 'Team ID': 'T001', 'Team Name': 'Quantum Spark', SRN: 'SRN002', 'Full Name': 'Prem', Email: 'prem@example.com', Role: 'Member' }),
          makeRawRow(4, { 'Team ID': 'T001', 'Team Name': 'Quantum Spark', SRN: 'SRN003', 'Full Name': 'Prasad', Email: 'prasad@example.com', Role: 'Member' }),
        ],
      }),
    });
    assert.equal(goodImport.status, 201);
    const importBody = await goodImport.json();
    assert.equal(importBody.importedTeams, 1);
    assert.equal(importBody.importedStudents, 3);
    // Only leader receives a student user account, NOT members
    assert.ok(db.users.some((u) => u.email === 'prerit@example.com'));
    assert.equal(db.users.some((u) => u.email === 'prem@example.com'), false);
    assert.equal(db.users.some((u) => u.email === 'prasad@example.com'), false);
    // Every member has a unique individual QR token
    assert.equal(new Set(db.members.map((m) => m.qrToken)).size, 3);

    // Pending activation cannot sign in yet
    const preLogin = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'prerit@example.com', password: 'LeaderPass99!', expectedRole: 'student' }),
    });
    assert.equal(preLogin.status, 403);

    // Issue raw token via service for test activation (simulating clicking email link)
    const { issueTokenForUser } = await import('../server/services/teamService.ts');
    const leaderUser = db.users.find((u) => u.email === 'prerit@example.com')!;
    const rawActToken = issueTokenForUser(db, leaderUser, 'activation', db.teams[0].id);

    const actInfo = await fetch(`${base}/auth/activation-info?token=${encodeURIComponent(rawActToken)}`);
    assert.equal(actInfo.status, 200);
    const actBody = await fetch(`${base}/auth/activate-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawActToken, password: 'LeaderPass99!' }),
    });
    assert.equal(actBody.status, 200);
    const { token: studentToken } = await actBody.json();

    // Single-use token cannot be reused
    const reuseRes = await fetch(`${base}/auth/activate-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: rawActToken, password: 'LeaderPass99!' }),
    });
    assert.equal(reuseRes.status, 404);

    // Student leader automatically gets linked team & all 3 individual QRs
    const meRes = await fetch(`${base}/student/me`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.status, 'linked');
    assert.equal(meData.team.teamName, 'Quantum Spark');
    assert.equal(meData.members.length, 3);
    assert.equal(meData.team.className, '6th Sem CSE-A');

    // Individual attendance check-in by Volunteer marks ONLY Prerit, never absent members
    const preritMember = meData.members.find((m: { studentCode: string }) => m.studentCode === 'SRN001');
    const premMember = meData.members.find((m: { studentCode: string }) => m.studentCode === 'SRN002');
    const markRes = await fetch(`${base}/volunteer/mark-attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ studentIds: [preritMember.id], present: true }),
    });
    assert.equal(markRes.status, 200);
    const meAfterAtt = await (await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${studentToken}` } })).json();
    assert.equal(meAfterAtt.members.filter((m: { present: boolean }) => m.present).length, 1);

    // Change Team Leader to Prem -> Prerit stays present member with QR; Prem gets activation
    const changeRes = await fetch(`${base}/admin/teams/${meData.team.id}/change-leader`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ memberId: premMember.id }),
    });
    assert.equal(changeRes.status, 200);
    assert.equal(db.members.find((m) => m.id === preritMember.id)?.present, true);
    assert.equal(db.members.find((m) => m.id === preritMember.id)?.isLeader, false);
    assert.equal(db.members.find((m) => m.id === premMember.id)?.isLeader, true);
    // Prerit's old login is revoked/denied
    const revokedLogin = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'prerit@example.com', password: 'LeaderPass99!', expectedRole: 'student' }),
    });
    assert.equal(revokedLogin.status, 403);
  } finally {
    srv.close();
    resetDbCacheForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
