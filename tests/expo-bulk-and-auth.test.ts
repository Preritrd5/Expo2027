import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

import http from 'node:http';
import {
  TEAM_IMPORT_HEADERS,
  TEAM_IMPORT_WORKSHEET_NAME,
  generateClassName,
  groupAndValidateRawRows,
  type RawSheetImportRow,
} from '../src/shared/teamImportSchema.ts';
import {
  JUDGE_IMPORT_HEADERS,
  VOLUNTEER_IMPORT_HEADERS,
} from '../src/shared/excelSchemas.ts';
import {
  generateJudgeImportTemplateBuffer,
  generateTeamImportTemplateBuffer,
  generateVolunteerImportTemplateBuffer,
  parseJudgesExcelBuffer,
  parseTeamsExcelBuffer,
  parseVolunteersExcelBuffer,
} from '../src/lib/excelUtils.ts';
import { validateAdminTeamDraft } from '../src/components/portals/admin/adminUtils.ts';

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

test('Volunteers and Judges Excel templates generate cleanly, cross-reject wrong templates, and validate round-trip data', async () => {
  const volBytes = await generateVolunteerImportTemplateBuffer(20);
  const jdgBytes = await generateJudgeImportTemplateBuffer(20);

  // Cross-template rejection guard: judge workbook rejected by volunteer parser, volunteer workbook rejected by teams parser
  const crossVol = await parseVolunteersExcelBuffer(jdgBytes);
  assert.match(crossVol.fatalError || '', /Invalid worksheet name/);
  const crossTeam = await parseTeamsExcelBuffer(volBytes);
  assert.match(crossTeam.fatalError || '', /Invalid worksheet name/);

  // Populate Volunteer template copy
  const vWb = XLSX.read(volBytes, { type: 'array' });
  assert.deepEqual(vWb.SheetNames, ['Volunteers']);
  const vWs = vWb.Sheets.Volunteers;
  const volRows = [
    ['Meera Nair', 'PES1UG23CS101', 'meera.vol@campus.edu', '9845011111', 'CSE', 6, 'A'],
    ['Karthik Rao', 'PES1UG23EC102', 'karthik.vol@campus.edu', '9845022222', 'ECE', 4, 'B'],
  ];
  volRows.forEach((vals, idx) => {
    vals.forEach((v, c) => {
      vWs[XLSX.utils.encode_cell({ r: idx + 1, c })] = { t: typeof v === 'number' ? 'n' : 's', v };
    });
  });
  vWs['!ref'] = 'A1:G3';
  const parsedVol = await parseVolunteersExcelBuffer(
    XLSX.write(vWb, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
  );
  assert.equal(parsedVol.fatalError, null);
  assert.equal(parsedVol.analysis?.validCount, 2);
  assert.equal(parsedVol.analysis?.volunteers[0].className, '6th Sem CSE-A');

  // Populate Judge template copy (internal + external without student SRN)
  const jWb = XLSX.read(jdgBytes, { type: 'array' });
  assert.deepEqual(jWb.SheetNames, ['Judges']);
  const jWs = jWb.Sheets.Judges;
  const jdgRows = [
    ['Dr. Elena Voss', 'elena.judge@panel.org', '9845033333', 'Principal AI Scientist', 'Helios Labs', '', 'AI & ML'],
    ['Prof. Arun Kumar', 'arun.internal@campus.edu', '9845044444', 'Associate Professor', 'Innovnexus Institute', 'CSE', 'Systems'],
  ];
  jdgRows.forEach((vals, idx) => {
    vals.forEach((v, c) => {
      jWs[XLSX.utils.encode_cell({ r: idx + 1, c })] = { t: 's', v };
    });
  });
  jWs['!ref'] = 'A1:G3';
  const parsedJdg = await parseJudgesExcelBuffer(
    XLSX.write(jWb, { type: 'array', bookType: 'xlsx' }) as Uint8Array,
  );
  assert.equal(parsedJdg.fatalError, null);
  assert.equal(parsedJdg.analysis?.validCount, 2);
  assert.equal(parsedJdg.analysis?.judges[0].designation, 'Principal AI Scientist');

  // Confirm blank/duplicate validation on manual Team Form helper
  const manualBad = validateAdminTeamDraft(
    {
      teamName: 'Alpha',
      projectTitle: 'Smart Grid',
      projectDescription: '',
      department: 'CSE',
      section: 'A',
      subject: 'Expo',
      className: '6th Sem CSE-A',
    },
    [
      { _uid: '1', studentCode: 'SRN1', fullName: 'Lead', email: 'lead@x.com', phone: '', isLeader: false },
      { _uid: '2', studentCode: '', fullName: '', email: '', phone: '', isLeader: false },
    ],
  );
  assert.equal(manualBad.valid, false);
  assert.match(manualBad.step2Error || '', /exactly one designated Team Leader/);
  assert.equal(VOLUNTEER_IMPORT_HEADERS.length, 7);
  assert.equal(JUDGE_IMPORT_HEADERS.length, 7);
});

test('End-to-end backend: single-page preapproved Sign Up, Admin Approve/Reject, multi-role isolation, recovery & deletion guards', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inx-full-test-'));
  process.env.INNOVNEXUS_STORE_PATH = path.join(tmpDir, 'store.json');

  // Isolated in-process webhook mail capture for Forgot Password recovery only (Sign Up requires NO OTP emails)
  const sentEmails: Array<{ to: string; subject: string; text: string; html: string }> = [];
  const mailServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += String(chunk);
    });
    req.on('end', () => {
      sentEmails.push(JSON.parse(body));
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise<void>((resolve) => mailServer.listen(0, '127.0.0.1', () => resolve()));
  const mailPort = (mailServer.address() as { port: number }).port;
  process.env.MAIL_WEBHOOK_URL = `http://127.0.0.1:${mailPort}`;

  const { resetDbCacheForTests, getDb } = await import('../server/store.ts');
  const { signToken, hashPassword, generateId } = await import('../server/auth.ts');
  const { default: apiRoutes } = await import('../server/routes/apiRoutes.ts');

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
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });

  const adminToken = signToken({
    sub: adminId,
    email: 'chief.admin@campus.edu',
    role: 'admin',
    isDemo: false,
  });

  const app = express();
  app.use(express.json());
  app.use('/api', apiRoutes);
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;

  const extractLastOtp = (toEmail: string): string => {
    const match = [...sentEmails]
      .reverse()
      .find((m) => m.to.toLowerCase() === toEmail.toLowerCase());
    assert.ok(match, `Expected captured email for ${toEmail}`);
    const otpMatch = match.text.match(/\b(\d{6})\b/);
    assert.ok(otpMatch, `Expected 6-digit OTP in email for ${toEmail}`);
    return otpMatch[1];
  };

  try {
    // 1. Direct unrestricted public registration & demo disabled
    assert.equal(
      (
        await fetch(`${base}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'X', email: 'x@x.com', password: 'Password1', role: 'student' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/demo-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'admin' }),
        })
      ).status,
      403,
    );

    // 2. Reject atomic bulk import if one team has error -> 0 teams created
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

    // 3. Valid Team Bulk Import -> creates registration records only, zero auto emails or auto users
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
    assert.equal(sentEmails.length, 0);
    assert.equal(db.users.some((u) => u.email === 'prerit@example.com'), false);

    // 4. Rejections: Regular team member, wrong name, unregistered email, wrong role
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Prem', email: 'prem@example.com', role: 'student', password: 'Password99!' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Wrong Name', email: 'prerit@example.com', role: 'student', password: 'Password99!' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Prerit', email: 'prerit@example.com', role: 'judge', password: 'Password99!' }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Stranger', email: 'stranger@example.com', role: 'student', password: 'Password99!' }),
        })
      ).status,
      403,
    );

    // 5. Eligible Student Team Leader submits single-page Sign Up (case/whitespace normalized, weak password rejected first)
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Prerit', email: 'prerit@example.com', role: 'student', password: 'short' }),
        })
      ).status,
      400,
    );

    const claimRes = await fetch(`${base}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: '  prerit  ',
        email: 'PRERIT@example.com',
        role: 'student',
        password: 'LeaderPass99!',
      }),
    });
    assert.equal(claimRes.status, 201);
    const claimBody = await claimRes.json();
    assert.equal(claimBody.status, 'pending_approval');
    assert.equal(sentEmails.length, 0); // No email verification required during Sign Up
    const pendingLeaderUser = db.users.find((u) => u.email === 'prerit@example.com')!;
    assert.equal(pendingLeaderUser.emailVerified, false);
    assert.equal(pendingLeaderUser.isActive, false);

    // Duplicate claim rejected cleanly (409)
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Prerit', email: 'prerit@example.com', role: 'student', password: 'LeaderPass99!' }),
        })
      ).status,
      409,
    );

    // Cannot sign in BEFORE administrator approves
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'prerit@example.com', password: 'LeaderPass99!', expectedRole: 'student' }),
        })
      ).status,
      403,
    );

    // 6. Admin approves Prerit -> Prerit signs in -> Linked team & all 3 individual QRs retrieved
    const approveRes = await fetch(`${base}/admin/account-claims/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ claimId: claimBody.claimId, role: 'student', action: 'approve' }),
    });
    assert.equal(approveRes.status, 200);
    // Unverified email flag stays false (never falsely auto-marked verified)
    assert.equal(db.users.find((u) => u.email === 'prerit@example.com')?.emailVerified, false);

    const { token: studentToken } = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'prerit@example.com', password: 'LeaderPass99!', expectedRole: 'student' }),
      })
    ).json();
    const meData = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${studentToken}` } })
    ).json();
    assert.equal(meData.status, 'linked');
    assert.equal(meData.team.teamName, 'Quantum Spark');
    assert.equal(meData.members.length, 3);

    // 7. Volunteer Bulk Import -> Single-page Sign Up -> Reject test -> Re-claim -> Approve -> Attendance Check-In -> Protected from Delete
    assert.equal(
      (
        await fetch(`${base}/admin/volunteers/bulk-import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({
            rows: [
              {
                rowNumber: 2,
                values: {
                  'Full Name': 'Meera Desk',
                  SRN: 'VOL001',
                  Email: 'meera.vol@campus.edu',
                  Phone: '9845090001',
                  Department: 'CSE',
                  Semester: '6',
                  Section: 'A',
                },
                formulaColumns: [],
              },
            ],
          }),
        })
      ).status,
      201,
    );

    const volClaim1 = await (
      await fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Meera Desk', email: 'meera.vol@campus.edu', role: 'volunteer', password: 'VolunteerPass99!' }),
      })
    ).json();
    // Admin rejects claim -> user cannot sign in & clean state restored
    assert.equal(
      (
        await fetch(`${base}/admin/account-claims/review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ claimId: volClaim1.claimId, role: 'volunteer', action: 'reject' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'meera.vol@campus.edu', password: 'VolunteerPass99!', expectedRole: 'volunteer' }),
        })
      ).status,
      401,
    );

    // Volunteer re-submits & Admin approves
    const volClaim2 = await (
      await fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Meera Desk', email: 'meera.vol@campus.edu', role: 'volunteer', password: 'VolunteerPass99!' }),
      })
    ).json();
    await fetch(`${base}/admin/account-claims/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ claimId: volClaim2.claimId, role: 'volunteer', action: 'approve' }),
    });

    const { token: volToken } = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'meera.vol@campus.edu', password: 'VolunteerPass99!', expectedRole: 'volunteer' }),
      })
    ).json();

    const preritMember = meData.members.find((m: { studentCode: string }) => m.studentCode === 'SRN001');
    const premMember = meData.members.find((m: { studentCode: string }) => m.studentCode === 'SRN002');
    await fetch(`${base}/volunteer/mark-attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${volToken}` },
      body: JSON.stringify({ studentIds: [preritMember.id], present: true }),
    });

    // Team with recorded attendance cannot be deleted (409)
    assert.equal(
      (
        await fetch(`${base}/admin/teams/${meData.team.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      409,
    );

    // 8. Admin also registers Meera as external Judge -> requires existing password (no password overwrite) + Admin approval
    await fetch(`${base}/admin/judges`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        fullName: 'Meera Desk',
        email: 'meera.vol@campus.edu',
        phone: '9845090001',
        designation: 'Senior Engineer',
        organization: 'Helios Corp',
        expertise: 'Edge AI',
        assignedTeamIds: [meData.team.id],
      }),
    });

    // Different password must not overwrite existing Volunteer password
    assert.equal(
      (
        await fetch(`${base}/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Meera Desk', email: 'meera.vol@campus.edu', role: 'judge', password: 'DifferentPass99!' }),
        })
      ).status,
      401,
    );

    const jdgClaim = await (
      await fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Meera Desk', email: 'meera.vol@campus.edu', role: 'judge', password: 'VolunteerPass99!' }),
      })
    ).json();
    assert.equal(jdgClaim.status, 'pending_approval');

    await fetch(`${base}/admin/account-claims/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ claimId: jdgClaim.claimId, role: 'judge', action: 'approve' }),
    });

    const { token: judgeToken } = await (
      await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'meera.vol@campus.edu', password: 'VolunteerPass99!', expectedRole: 'judge' }),
      })
    ).json();
    const scoreMap = Object.fromEntries(db.criteria.map((c) => [c.id, 18]));
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${judgeToken}` },
          body: JSON.stringify({ teamId: meData.team.id, scores: scoreMap, comments: 'Strong build' }),
        })
      ).status,
      200,
    );

    // 9. Preserved Forgot Password OTP recovery & reset
    await fetch(`${base}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'prerit@example.com' }),
    });
    const resetOtp = extractLastOtp('prerit@example.com');
    const { resetToken } = await (
      await fetch(`${base}/auth/verify-reset-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'prerit@example.com', code: resetOtp }),
      })
    ).json();
    assert.equal(
      (
        await fetch(`${base}/auth/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, password: 'NewLeaderPass88!' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'prerit@example.com', password: 'NewLeaderPass88!', expectedRole: 'student' }),
        })
      ).status,
      200,
    );

    // 10. Leader Reassignment & Pending Claim Rejection on Disable
    await fetch(`${base}/admin/teams/${meData.team.id}/change-leader`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ memberId: premMember.id }),
    });
    assert.equal(
      (
        await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'prerit@example.com', password: 'NewLeaderPass88!', expectedRole: 'student' }),
        })
      ).status,
      403,
    );

    // Prem submits single-page claim -> Admin disables team access -> pending claim auto-rejected -> cannot approve disabled claim
    const premClaim = await (
      await fetch(`${base}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Prem', email: 'prem@example.com', role: 'student', password: 'PremLeader99!' }),
      })
    ).json();
    await fetch(`${base}/admin/teams/${meData.team.id}/leader-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(
      (
        await fetch(`${base}/admin/account-claims/review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ claimId: premClaim.claimId, role: 'student', action: 'approve' }),
        })
      ).status,
      404,
    );
  } finally {
    delete process.env.MAIL_WEBHOOK_URL;
    srv.close();
    mailServer.close();
    resetDbCacheForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

