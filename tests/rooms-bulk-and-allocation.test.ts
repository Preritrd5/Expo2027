import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  ROOM_IMPORT_HEADERS,
  ROOM_IMPORT_WORKSHEET_NAME,
  normalizeRoomNumber,
  parseRoomCapacity,
  validateRoomRows,
} from '../src/shared/excelSchemas.ts';
import {
  buildRoomAllocationWorkbook,
  generateRoomImportTemplateBuffer,
  parseRoomsExcelBuffer,
} from '../src/lib/excelUtils.ts';

function populateRoomWorkbook(
  rows: Array<[unknown, unknown, unknown, unknown]>,
  sheetName = ROOM_IMPORT_WORKSHEET_NAME,
  headers: readonly string[] = ROOM_IMPORT_HEADERS,
): Uint8Array {
  const aoa: unknown[][] = [[...headers], ...rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // Format Room Number column as explicit text to test leading-zero preservation
  for (let r = 1; r < aoa.length; r += 1) {
    const addr = XLSX.utils.encode_cell({ r, c: 0 });
    if (ws[addr]) {
      ws[addr].t = 's';
      ws[addr].v = String(aoa[r][0] ?? '');
      ws[addr].z = '@';
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}

test('Official Room Excel template structure, text formatting, integer capacity validation (1–60), and blank check', async () => {
  const bytes = await generateRoomImportTemplateBuffer(40);
  const zip = await JSZip.loadAsync(bytes);
  const sheetXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  const workbookXml = await zip.file('xl/workbook.xml')?.async('string');
  const stylesXml = await zip.file('xl/styles.xml')?.async('string');

  assert.ok(sheetXml && workbookXml && stylesXml);
  assert.match(workbookXml, /name="Rooms"/);
  assert.match(sheetXml, /ySplit="1"/);
  assert.match(sheetXml, /autoFilter ref="A1:D1"/);
  assert.match(sheetXml, /<formula1>1<\/formula1><formula2>60<\/formula2>/);
  assert.match(sheetXml, /style="4"/);

  // Blank template has zero populated rows -> parser reports empty rows clearly
  const parsed = await parseRoomsExcelBuffer(bytes);
  assert.ok(parsed.fatalError);
});

test('Room import validation rules: leading zeros, 1..60 bounds, decimals/0/negative/duplicates/missing fields/bad workbooks', async () => {
  assert.equal(normalizeRoomNumber(' 007 '), '007');
  assert.equal(normalizeRoomNumber(' a-412 '), 'A-412');
  assert.equal(parseRoomCapacity('1'), 1);
  assert.equal(parseRoomCapacity('60'), 60);
  assert.equal(parseRoomCapacity('0'), null);
  assert.equal(parseRoomCapacity('-5'), null);
  assert.equal(parseRoomCapacity('61'), null);
  assert.equal(parseRoomCapacity('10.5'), null);
  assert.equal(parseRoomCapacity('ten'), null);

  // Valid edge cases: numeric 241, leading zero 007, alphanumeric A-412, capacities 1 and 60
  const validBuf = populateRoomWorkbook([
    ['007', 'Block A', 'Ground Floor', 1],
    ['241', 'Block B', '2nd Floor', 60],
    ['A-412', 'Block A', '4th Floor', 10],
  ]);
  const validParsed = await parseRoomsExcelBuffer(validBuf);
  assert.equal(validParsed.fatalError, null);
  assert.equal(validParsed.analysis?.validCount, 3);
  assert.equal(validParsed.analysis?.rooms[0].roomNo, '007');
  assert.equal(validParsed.analysis?.rooms[1].roomNo, '241');
  assert.equal(validParsed.analysis?.totalCapacity, 71);

  // Invalid rows: duplicate in file, DB conflict, missing building, out-of-range capacity, decimal
  const badBuf = populateRoomWorkbook([
    ['A-412', 'Block A', '4th Floor', 10], // existing DB conflict
    ['B-101', 'Block B', '1st Floor', 0], // capacity 0
    ['B-102', '', '1st Floor', 12], // missing building
    ['B-103', 'Block B', '1st Floor', 61], // > 60
    ['B-104', 'Block B', '1st Floor', 8.5], // decimal
    ['B-105', 'Block B', '1st Floor', 10],
    ['b-105', 'Block B', '1st Floor', 10], // duplicate in file
  ]);
  const badParsed = await parseRoomsExcelBuffer(badBuf, undefined, {
    existingRoomNumbers: new Set(['A-412']),
  });
  assert.equal(badParsed.fatalError, null);
  assert.equal(badParsed.analysis?.validCount, 1);
  assert.equal(badParsed.analysis?.invalidCount, 6);
  assert.equal(badParsed.analysis?.duplicateCount, 2);

  // Corrupted file & wrong sheet rejected
  const corrupt = await parseRoomsExcelBuffer(new Uint8Array([1, 2, 3, 4]));
  assert.ok(corrupt.fatalError);
  const wrongSheet = populateRoomWorkbook([['A-1', 'Block A', '1st', 10]], 'WrongSheet');
  assert.ok((await parseRoomsExcelBuffer(wrongSheet)).fatalError);
  const wrongHeaders = populateRoomWorkbook([['A-1', 'Block A', '1st', 10]], 'Rooms', [
    'Room',
    'Building',
    'Floor',
    'Capacity',
  ]);
  assert.ok((await parseRoomsExcelBuffer(wrongHeaders)).fatalError);

  // Empty analysis helper directly
  const emptyAnalysis = validateRoomRows([]);
  assert.equal(emptyAnalysis.totalRows, 0);
});

test('Mandatory Room Integration: Template import 5 rooms (10,10,8,12,15 = 55), allocate 35 teams cleanly, CRUD & 3-sheet export', async () => {
  process.env.INNOVNEXUS_TEST_MEMORY = '1';

  const { resetDbCacheForTests, ensureDbLoaded } = await import('../server/store.ts');
  const { hashPassword, generateId } = await import('../server/auth.ts');
  const { seedTestSupabaseUser, signInWithSupabasePassword } = await import('../server/services/supabaseAuth.ts');
  const { bindTabSession } = await import('../server/services/sessionService.ts');
  const { createApp } = await import('../server/app.ts');

  resetDbCacheForTests();
  const db = await ensureDbLoaded();

  const adminId = generateId('usr');
  const adminAuthId = await seedTestSupabaseUser({
    email: 'admin@expo.edu',
    password: 'AdminPass99!',
    fullName: 'Chief Admin',
    appUserId: adminId,
  });
  db.users.push({
    id: adminId,
    authUserId: adminAuthId,
    authProvider: 'supabase',
    email: 'admin@expo.edu',
    passwordHash: hashPassword('AdminPass99!'),
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'Chief Admin',
    isDemo: false,
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });
  const adminLogin = await signInWithSupabasePassword('admin@expo.edu', 'AdminPass99!');
  await bindTabSession({ sessionId: adminLogin.sessionId, userId: adminId, role: 'admin' });
  const adminToken = adminLogin.accessToken;

  // Register Student Leader (Team 1), Volunteer, and Judge for cross-portal sync verification
  const stuUserId = generateId('usr');
  const volUserId = generateId('usr');
  const judgeUserId = generateId('usr');
  const [stuAuthId, volAuthId, judgeAuthId] = await Promise.all([
    seedTestSupabaseUser({ email: 'lead1@expo.edu', password: 'StudentPass99!', fullName: 'Leader 1', appUserId: stuUserId }),
    seedTestSupabaseUser({ email: 'vol@expo.edu', password: 'VolPass99!', fullName: 'Desk Vol', appUserId: volUserId }),
    seedTestSupabaseUser({ email: 'judge.room@expo.edu', password: 'JudgePass99!', fullName: 'Panel Judge', appUserId: judgeUserId }),
  ]);
  db.users.push(
    {
      id: stuUserId,
      authUserId: stuAuthId,
      authProvider: 'supabase',
      email: 'lead1@expo.edu',
      passwordHash: hashPassword('StudentPass99!'),
      role: 'student',
      authorizedRoles: ['student'],
      fullName: 'Leader 1',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
    {
      id: volUserId,
      authUserId: volAuthId,
      authProvider: 'supabase',
      email: 'vol@expo.edu',
      passwordHash: hashPassword('VolPass99!'),
      role: 'volunteer',
      authorizedRoles: ['volunteer'],
      fullName: 'Desk Vol',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
    {
      id: judgeUserId,
      authUserId: judgeAuthId,
      authProvider: 'supabase',
      email: 'judge.room@expo.edu',
      passwordHash: hashPassword('JudgePass99!'),
      role: 'judge',
      authorizedRoles: ['judge'],
      fullName: 'Panel Judge',
      isDemo: false,
      isActive: true,
      accountStatus: 'activated',
      createdAt: new Date().toISOString(),
    },
  );
  db.volunteers!.push({
    id: 'vol_sync',
    userId: volUserId,
    fullName: 'Desk Vol',
    studentCode: 'VOL100',
    email: 'vol@expo.edu',
    phone: '9800001111',
    department: 'CSE',
    section: 'A',
    className: '6th Sem CSE-A',
    isActive: true,
    createdAt: new Date().toISOString(),
  });
  db.judges.push({
    id: 'jdg_sync',
    userId: judgeUserId,
    fullName: 'Panel Judge',
    email: 'judge.room@expo.edu',
    organization: 'RVCE',
    specialization: 'AI',
    assignedRooms: ['A-412'],
    assignedTeamIds: [],
    isActive: true,
  });

  // Create 35 eligible unassigned teams across CSE (15, DBMS), EC (12, AEC), AML (8, ML)
  const cohorts = [
    ...Array.from({ length: 15 }, () => ({ dept: 'CSE', sem: 3, subjCode: 'DBMS', subj: 'Database Management Systems' })),
    ...Array.from({ length: 12 }, () => ({ dept: 'EC', sem: 3, subjCode: 'AEC', subj: 'Analog Electronic Circuit' })),
    ...Array.from({ length: 8 }, () => ({ dept: 'AML', sem: 5, subjCode: 'ML', subj: 'Machine Learning' })),
  ];
  for (let i = 0; i < 35; i += 1) {
    const teamId = `tm_alloc_${i + 1}`;
    const leaderId = `mem_alloc_${i + 1}`;
    const co = cohorts[i];
    const dept = co.dept;
    db.teams.push({
      id: teamId,
      teamCode: `T${String(i + 1).padStart(3, '0')}`,
      teamName: `Team ${i + 1}`,
      projectTitle: `Expo Project ${i + 1}`,
      projectDescription: 'Hardware/Software project',
      department: dept,
      academicYear: co.sem === 5 ? 3 : 2,
      semester: co.sem,
      section: 'A',
      subjectCode: co.subjCode,
      subject: co.subj,
      className: `${co.sem === 5 ? '5th' : '3rd'} Sem ${dept}-A`,
      roomNo: '',
      leaderId,
      qrToken: `QR-TEAM-${i + 1}`,
      certificateApproved: false,
      isSampleData: false,
      createdAt: new Date().toISOString(),
    });
    db.members.push({
      id: leaderId,
      teamId,
      studentCode: `SRN${String(i + 1).padStart(3, '0')}`,
      userId: i === 0 ? stuUserId : undefined,
      fullName: `Leader ${i + 1}`,
      email: i === 0 ? 'lead1@expo.edu' : `lead${i + 1}@expo.edu`,
      phone: `98111100${String(i + 1).padStart(2, '0')}`,
      department: dept,
      section: 'A',
      subject: co.subj,
      className: `${co.sem === 5 ? '5th' : '3rd'} Sem ${dept}-A`,
      isLeader: true,
      qrToken: `QR-MEM-${i + 1}`,
      present: false,
    });
  }

  const [stuLogin, volLogin, judgeLogin] = await Promise.all([
    signInWithSupabasePassword('lead1@expo.edu', 'StudentPass99!'),
    signInWithSupabasePassword('vol@expo.edu', 'VolPass99!'),
    signInWithSupabasePassword('judge.room@expo.edu', 'JudgePass99!'),
  ]);
  await Promise.all([
    bindTabSession({ sessionId: stuLogin.sessionId, userId: stuUserId, role: 'student' }),
    bindTabSession({ sessionId: volLogin.sessionId, userId: volUserId, role: 'volunteer' }),
    bindTabSession({ sessionId: judgeLogin.sessionId, userId: judgeUserId, role: 'judge' }),
  ]);
  const stuToken = stuLogin.accessToken;
  const volToken = volLogin.accessToken;
  const judgeToken = judgeLogin.accessToken;

  const app = createApp();
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;
  const auth = (token: string) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  });

  try {
    // 1. Generate official template, populate 5 rooms (10, 10, 8, 12, 15 = 55 capacity), parse & bulk import
    const templateBytes = await generateRoomImportTemplateBuffer(20);
    const tplWb = XLSX.read(templateBytes, { type: 'array' });
    const tplWs = tplWb.Sheets[ROOM_IMPORT_WORKSHEET_NAME];
    const sampleData = [
      ['A-412', 'Block A', '4th Floor', 10],
      ['A-413', 'Block A', '4th Floor', 10],
      ['B-201', 'Block B', '2nd Floor', 8],
      ['C-301', 'Block C', '3rd Floor', 12],
      ['C-302', 'Block C', '3rd Floor', 15],
    ];
    sampleData.forEach((row, idx) => {
      XLSX.utils.sheet_add_aoa(tplWs, [row], { origin: `A${idx + 2}` });
    });
    const filledBytes = XLSX.write(tplWb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
    const parsed = await parseRoomsExcelBuffer(filledBytes);
    assert.equal(parsed.fatalError, null);
    assert.equal(parsed.analysis?.totalRows, 5);
    assert.equal(parsed.analysis?.validCount, 5);
    assert.equal(parsed.analysis?.totalCapacity, 55);

    const bulkRes = await fetch(`${base}/admin/rooms/bulk-import`, {
      method: 'POST',
      headers: auth(adminToken),
      body: JSON.stringify({ rows: parsed.rawRows }),
    });
    assert.equal(bulkRes.status, 201);
    const bulkBody = await bulkRes.json();
    assert.equal(bulkBody.importedRooms, 5);

    // Duplicate re-submission MUST fail with 422 without modifying DB
    assert.equal(
      (
        await fetch(`${base}/admin/rooms/bulk-import`, {
          method: 'POST',
          headers: auth(adminToken),
          body: JSON.stringify({ rows: parsed.rawRows }),
        })
      ).status,
      422,
    );

    // 2. Preview & commit Department-wise allocation for 35 eligible teams
    const previewRes = await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
      method: 'POST',
      headers: auth(adminToken),
      body: JSON.stringify({ mode: 'department_wise' }),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.eligibleCount, 35);
    assert.equal(preview.availableSlots, 55);
    assert.equal(preview.canAllocateCount, 35);
    assert.equal(preview.remainingUnassignedCount, 0);
    assert.equal(preview.insufficientCapacityWarning, null);

    // Legacy mixed mode MUST be rejected with 400
    assert.equal(
      (
        await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
          method: 'POST',
          headers: auth(adminToken),
          body: JSON.stringify({ mode: 'mixed' }),
        })
      ).status,
      400,
    );

    // Concurrent allocation protection: trigger 2 concurrent auto-allocate requests
    const [alloc1Res, alloc2Res] = await Promise.all([
      fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: auth(adminToken),
        body: JSON.stringify({ mode: 'department_wise' }),
      }),
      fetch(`${base}/admin/rooms/auto-allocate`, {
        method: 'POST',
        headers: auth(adminToken),
        body: JSON.stringify({ mode: 'department_wise' }),
      }),
    ]);
    assert.equal(alloc1Res.status, 200);
    assert.equal(alloc2Res.status, 200);
    const alloc1 = await alloc1Res.json();
    const alloc2 = await alloc2Res.json();
    assert.equal(alloc1.assigned + alloc2.assigned, 35);

    // Verify dashboard summary matches: 5 rooms, 55 capacity, 35 assigned, 20 remaining, 0 unassigned, no room > capacity
    const roomsPayload = await (
      await fetch(`${base}/admin/rooms`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    assert.equal(roomsPayload.summary.totalRooms, 5);
    assert.equal(roomsPayload.summary.totalCapacity, 55);
    assert.equal(roomsPayload.summary.assignedTeams, 35);
    assert.equal(roomsPayload.summary.unassignedTeams, 0);
    assert.equal(roomsPayload.summary.remainingSlots, 20);
    for (const r of roomsPayload.rooms) {
      assert.ok(r.assignedCount <= r.capacity, `Room ${r.roomNo} exceeded capacity!`);
    }

    // 3. Test Room Editing & Restriction guards
    const a412 = roomsPayload.rooms.find((r: { roomNo: string }) => r.roomNo === 'A-412');
    assert.ok(a412);
    if (a412.assignedCount > 1) {
      // Reducing capacity below assignedCount MUST return 409
      assert.equal(
        (
          await fetch(`${base}/admin/rooms/${a412.id}`, {
            method: 'PATCH',
            headers: auth(adminToken),
            body: JSON.stringify({ capacity: a412.assignedCount - 1 }),
          })
        ).status,
        409,
      );
    }

    // Deleting occupied / judge-assigned room MUST return 409
    assert.equal(
      (
        await fetch(`${base}/admin/rooms/${a412.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      409,
    );

    // Renaming room updates teams & judges automatically without breaking cross-portal sync
    assert.equal(
      (
        await fetch(`${base}/admin/rooms/${a412.id}`, {
          method: 'PATCH',
          headers: auth(adminToken),
          body: JSON.stringify({ roomNo: 'A-412R', floor: '4th Floor East' }),
        })
      ).status,
      200,
    );
    const judgeWorkspace = await (
      await fetch(`${base}/judge/teams`, { headers: { Authorization: `Bearer ${judgeToken}` } })
    ).json();
    assert.deepEqual(judgeWorkspace.judge.assignedRooms, ['A-412R']);
    assert.equal(judgeWorkspace.teams.length, a412.assignedCount);

    // Student Leader T001 sees assigned room number, building & floor
    const stuMe = await (
      await fetch(`${base}/student/me`, { headers: { Authorization: `Bearer ${stuToken}` } })
    ).json();
    assert.ok(stuMe.team.roomNo);
    assert.ok(stuMe.team.room?.building);
    assert.ok(stuMe.team.room?.floor);

    // Volunteer lookup includes canonical roomNo + building + floor
    const volLookup = await (
      await fetch(`${base}/volunteer/lookup-team`, {
        method: 'POST',
        headers: auth(volToken),
        body: JSON.stringify({ code: 'T001' }),
      })
    ).json();
    assert.equal(volLookup.team.roomNo, stuMe.team.roomNo);
    assert.equal(volLookup.team.room.building, stuMe.team.room.building);

    // 4. Test Insufficient capacity warning cleanly when more teams than open slots exist
    for (let k = 1; k <= 25; k += 1) {
      db.teams.push({
        id: `tm_extra_${k}`,
        teamCode: `E${String(k).padStart(3, '0')}`,
        teamName: `Overflow ${k}`,
        projectTitle: `Extra ${k}`,
        projectDescription: '',
        department: 'ME',
        semester: 3,
        section: 'A',
        subjectCode: 'THERMO',
        subject: 'Thermodynamics',
        className: '3rd Sem ME-A',
        roomNo: '',
        leaderId: '',
        qrToken: `QR-EX-${k}`,
        certificateApproved: false,
        isSampleData: false,
        createdAt: new Date().toISOString(),
      });
    }
    const overflowPreview = await (
      await fetch(`${base}/admin/rooms/auto-allocate/preview`, {
        method: 'POST',
        headers: auth(adminToken),
        body: JSON.stringify({ mode: 'department_wise' }),
      })
    ).json();
    // Strict department isolation: ME teams cannot mix into CSE/ECE/ISE rooms
    assert.equal(overflowPreview.eligibleCount, 25);
    assert.equal(overflowPreview.availableSlots, 20);
    assert.equal(overflowPreview.canAllocateCount, 0);
    assert.equal(overflowPreview.remainingUnassignedCount, 25);
    assert.equal(overflowPreview.unallocatedTeams.length, 25);
    assert.match(overflowPreview.insufficientCapacityWarning, /No compatible|remain unassigned/);

    // Manual Add Room + Delete empty room works cleanly
    const manualRes = await fetch(`${base}/admin/rooms`, {
      method: 'POST',
      headers: auth(adminToken),
      body: JSON.stringify({ roomNo: 'D-101', building: 'Block D', floor: '1st Floor', capacity: 6 }),
    });
    assert.equal(manualRes.status, 201);
    const { room: d101 } = await manualRes.json();
    assert.equal(
      (
        await fetch(`${base}/admin/rooms/${d101.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
      200,
    );

    // 5. Verify 3-worksheet Export (Innovnexus_Room_Allocation.xlsx structure)
    const afterRenameRooms = await (
      await fetch(`${base}/admin/rooms`, { headers: { Authorization: `Bearer ${adminToken}` } })
    ).json();
    const exportBytes = await buildRoomAllocationWorkbook({
      rooms: afterRenameRooms.rooms.map((r: {
        roomNo: string;
        building: string;
        floor: string;
        capacity: number;
        assignedCount: number;
        assignedJudges?: Array<{ fullName: string }>;
        teams: Array<{
          teamCode: string;
          teamName: string;
          projectTitle: string;
          department: string;
          semester?: number;
          section: string;
        }>;
      }) => ({
        roomNo: r.roomNo,
        building: r.building,
        floor: r.floor,
        capacity: r.capacity,
        assignedCount: r.assignedCount,
        assignedJudges: (r.assignedJudges ?? []).map((j) => j.fullName),
        teams: r.teams,
      })),
      unassigned: afterRenameRooms.unassigned,
    });
    const wbOut = XLSX.read(exportBytes, { type: 'array' });
    assert.deepEqual(wbOut.SheetNames, ['Rooms', 'Team Allocation', 'Unassigned Teams']);
    const sheetRooms = XLSX.utils.sheet_to_json<Record<string, unknown>>(wbOut.Sheets['Rooms']);
    const sheetAlloc = XLSX.utils.sheet_to_json<Record<string, unknown>>(wbOut.Sheets['Team Allocation']);
    const sheetUnassigned = XLSX.utils.sheet_to_json<Record<string, unknown>>(wbOut.Sheets['Unassigned Teams']);
    assert.equal(sheetRooms.length, 5);
    assert.equal(sheetAlloc.length, 35);
    assert.equal(sheetUnassigned.length, 25);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    delete process.env.INNOVNEXUS_TEST_MEMORY;
  }
});
