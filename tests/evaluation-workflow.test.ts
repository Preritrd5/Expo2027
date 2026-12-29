import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'framer-motion';
import * as XLSX from 'xlsx';
import {
  attachOfficialRanks,
  type AdminEvaluationsSummary,
  type AdminEvaluationSubmission,
  type AdminJudgeProgressItem,
  type EvalRow,
} from '../src/components/portals/admin/adminUtils.ts';
import { buildEvaluationResultsWorkbook } from '../src/lib/excelUtils.ts';
import { calculateEvaluation, normalizeAssignedRooms, resolveCanonicalRoomNo } from '../src/shared/evaluationUtils.ts';
import type { EvaluationConfig, EvaluationCriterion, Judge } from '../src/shared/types.ts';

MotionGlobalConfig.skipAnimations = true;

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

function installTestDom() {
  let activeEl: MockElement | null = null;
  const winListeners = new Map<string, Set<EventListener>>();

  class MockNode {
    nodeType: number;
    parentNode: MockElement | null = null;
    childNodes: MockNode[] = [];
    ownerDocument: MockDocument;
    constructor(nodeType: number, doc: MockDocument) {
      this.nodeType = nodeType;
      this.ownerDocument = doc;
    }
    appendChild<T extends MockNode>(child: T): T {
      if (child.nodeType === 11) {
        for (const fc of [...child.childNodes]) this.appendChild(fc);
        child.childNodes = [];
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this as unknown as MockElement;
      this.childNodes.push(child);
      return child;
    }
    insertBefore<T extends MockNode>(newNode: T, refNode: MockNode | null): T {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.nodeType === 11) {
        for (const fc of [...newNode.childNodes]) this.insertBefore(fc, refNode);
        newNode.childNodes = [];
        return newNode;
      }
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      newNode.parentNode = this as unknown as MockElement;
      const idx = this.childNodes.indexOf(refNode);
      if (idx === -1) this.childNodes.push(newNode);
      else this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild<T extends MockNode>(child: T): T {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) this.childNodes.splice(idx, 1);
      child.parentNode = null;
      if (activeEl === (child as unknown as MockElement)) activeEl = null;
      return child;
    }
    contains(target: MockNode | null): boolean {
      let cur: MockNode | null = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get firstChild(): MockNode | null {
      return this.childNodes[0] ?? null;
    }
    get nextSibling(): MockNode | null {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 ? this.parentNode.childNodes[idx + 1] ?? null : null;
    }
    set textContent(val: string) {
      this.childNodes = [];
      if (val) this.childNodes.push(new MockText(val, this.ownerDocument));
    }
    get textContent(): string {
      return this.childNodes.map((c) => c.textContent).join('');
    }
  }

  class MockText extends MockNode {
    nodeValue: string;
    constructor(val: string, doc: MockDocument) {
      super(3, doc);
      this.nodeValue = val;
    }
    override get textContent() {
      return this.nodeValue;
    }
    override set textContent(val: string) {
      this.nodeValue = val;
    }
  }

  class MockElement extends MockNode {
    tagName: string;
    namespaceURI = 'http://www.w3.org/1999/xhtml';
    style: Record<string, string> = {};
    attributes = new Map<string, string>();
    listeners = new Map<string, Set<EventListener>>();
    _value = '';
    _checked = false;
    disabled = false;
    readOnly = false;
    tabIndex = 0;
    selectionStart: number | null = 0;
    selectionEnd: number | null = 0;
    type = '';

    constructor(tagName: string, doc: MockDocument) {
      super(1, doc);
      this.tagName = tagName.toUpperCase();
    }
    get nodeName() {
      return this.tagName;
    }
    get className(): string {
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
    get value() {
      return this._value;
    }
    set value(v: string) {
      this._value = String(v ?? '');
    }
    get checked() {
      return this._checked;
    }
    set checked(v: boolean) {
      this._checked = Boolean(v);
    }
    setAttribute(name: string, val: string) {
      const s = String(val);
      this.attributes.set(name, s);
      if (name === 'disabled') this.disabled = s !== 'false';
      if (name === 'type') this.type = s;
      if (name === 'tabindex') this.tabIndex = Number(s);
    }
    getAttribute(name: string) {
      return this.attributes.get(name) ?? null;
    }
    removeAttribute(name: string) {
      this.attributes.delete(name);
      if (name === 'disabled') this.disabled = false;
    }
    hasAttribute(name: string) {
      return this.attributes.has(name);
    }
    addEventListener(type: string, fn: EventListener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(fn);
    }
    removeEventListener(type: string, fn: EventListener) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt: { type: string; target?: unknown; currentTarget?: unknown; bubbles?: boolean }): boolean {
      let stopped = false;
      const synthetic = {
        ...evt,
        bubbles: evt.bubbles ?? true,
        cancelable: true,
        defaultPrevented: false,
        target: evt.target ?? this,
        currentTarget: this,
        stopPropagation() {
          stopped = true;
        },
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      for (const fn of this.listeners.get(evt.type) ?? []) {
        fn(synthetic as unknown as Event);
      }
      if (!stopped && synthetic.bubbles) {
        if (this.parentNode) {
          (this.parentNode as unknown as MockElement).dispatchEvent({
            ...evt,
            target: evt.target ?? this,
          });
        } else if (this.ownerDocument) {
          this.ownerDocument.dispatchEvent(synthetic as unknown as Event);
        }
      }
      return true;
    }
    focus() {
      activeEl = this;
    }
    blur() {
      if (activeEl === this) activeEl = null;
    }
    scrollTo() {}
    scrollLeft = 0;
    scrollTop = 0;
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 200, bottom: 200, width: 200, height: 200 };
    }
    querySelectorAll(selector: string): MockElement[] {
      const results: MockElement[] = [];
      const walk = (node: MockElement) => {
        for (const ch of node.childNodes) {
          if (ch.nodeType === 1) {
            const el = ch as MockElement;
            if (matchesSimpleSelector(el, selector)) results.push(el);
            walk(el);
          }
        }
      };
      walk(this);
      return results;
    }
    querySelector(selector: string): MockElement | null {
      return this.querySelectorAll(selector)[0] ?? null;
    }
  }

  function matchesSimpleSelector(el: MockElement, selector: string): boolean {
    if (selector.startsWith('#')) return el.id === selector.slice(1);
    const parts = selector.split(',').map((s) => s.trim().toLowerCase());
    return parts.some((p) => el.tagName.toLowerCase() === p);
  }

  const docListeners = new Map<string, Set<EventListener>>();

  class MockDocument extends MockNode {
    body: MockElement;
    documentElement: MockElement;
    visibilityState = 'visible';
    oninput = null;
    onchange = null;
    constructor() {
      super(9, null as unknown as MockDocument);
      this.ownerDocument = this;
      this.body = new MockElement('body', this);
      this.documentElement = new MockElement('html', this);
      this.documentElement.appendChild(this.body);
    }
    get activeElement() {
      return activeEl;
    }
    createElement(tag: string) {
      return new MockElement(tag, this);
    }
    createElementNS(_ns: string, tag: string) {
      return new MockElement(tag, this);
    }
    createTextNode(text: string) {
      return new MockText(text, this);
    }
    createDocumentFragment() {
      return new MockNode(11, this);
    }
    getElementById(id: string): MockElement | null {
      return this.body.querySelector(`#${id}`);
    }
    addEventListener(type: string, fn: EventListener) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    }
    removeEventListener(type: string, fn: EventListener) {
      docListeners.get(type)?.delete(fn);
    }
    dispatchEvent(event: Event): boolean {
      for (const fn of docListeners.get(event.type) ?? []) {
        fn.call(this, event);
      }
      return true;
    }
  }

  class DummyIFrameElement extends MockElement {}
  class DummySVGElement extends MockElement {}

  const doc = new MockDocument();
  class MockEvent {
    type: string;
    constructor(type: string) {
      this.type = type;
    }
  }
  const win = {
    document: doc,
    location: { pathname: '/judge/evaluate', search: '', href: 'http://localhost/judge/evaluate' },
    history: { replaceState() {}, pushState() {} },
    addEventListener(t: string, fn: EventListener) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t)!.add(fn);
    },
    removeEventListener(t: string, fn: EventListener) {
      winListeners.get(t)?.delete(fn);
    },
    dispatchEvent(e: Event) {
      for (const fn of winListeners.get(e.type) ?? []) fn(e);
      return true;
    },
    Event: MockEvent,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 16),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    getComputedStyle: () => ({
      getPropertyValue: () => '',
    }),
    scrollY: 0,
    scrollX: 0,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({
      matches: true,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    HTMLElement: MockElement,
    HTMLInputElement: MockElement,
    HTMLTextAreaElement: MockElement,
    HTMLSelectElement: MockElement,
    HTMLIFrameElement: DummyIFrameElement,
    SVGElement: DummySVGElement,
    Element: MockElement,
    Node: MockNode,
    IS_REACT_ACT_ENVIRONMENT: true,
    performance,
  } as Record<string, unknown>;
  (doc as unknown as { defaultView: unknown }).defaultView = win;
  win.window = win;

  Object.assign(globalThis, win);

  const nativeValueSetter = Object.getOwnPropertyDescriptor(MockElement.prototype, 'value')?.set;
  const setInputValue = async (el: MockElement, value: string) => {
    await act(async () => {
      if (nativeValueSetter) nativeValueSetter.call(el, value);
      else el.value = value;
      el.selectionStart = value.length;
      el.selectionEnd = value.length;
      el.dispatchEvent({ type: 'input', target: el });
    });
  };

  return { doc, setInputValue };
}

test('Evaluation utilities: 0 accepted, empty never 0, decimals toggle, and room normalization', () => {
  const criteria: EvaluationCriterion[] = [
    { id: 'c1', name: 'Innovation', description: '', maxMarks: 10, sortOrder: 1, isActive: true },
    { id: 'c2', name: 'Implementation', description: '', maxMarks: 10, sortOrder: 2, isActive: true },
    { id: 'c3', name: 'Presentation', description: '', maxMarks: 10, sortOrder: 3, isActive: true },
    { id: 'c4', name: 'Impact', description: '', maxMarks: 10, sortOrder: 4, isActive: true },
    { id: 'c5', name: 'Teamwork', description: '', maxMarks: 10, sortOrder: 5, isActive: true },
  ];

  // Example scenario: 8 + 9 + 8 + 8 + 8 = 41 / 50 = 82%
  const valid = calculateEvaluation(
    criteria,
    { c1: 8, c2: 9, c3: 8, c4: 8, c5: 8 },
    { allowDecimals: false, requireComplete: true },
  );
  assert.equal(valid.totalAwarded, 41);
  assert.equal(valid.totalMaximum, 50);
  assert.equal(valid.percentage, 82);
  assert.equal(valid.hasErrors, false);
  assert.equal(valid.isComplete, true);

  // Zero accepted explicitly; empty fails completeness without turning into 0
  const zeroAndEmpty = calculateEvaluation(
    criteria,
    { c1: 0, c2: 5, c3: '', c4: 8, c5: 7 },
    { allowDecimals: false, requireComplete: true },
  );
  assert.equal(zeroAndEmpty.cleanScores.c1, 0);
  assert.equal(zeroAndEmpty.completedCriteria, 4);
  assert.equal(zeroAndEmpty.isComplete, false);
  assert.equal(zeroAndEmpty.hasErrors, true);
  assert.ok(zeroAndEmpty.criterionErrors.c3);

  // Over-max, negative, and disallowed decimals flagged
  const bad = calculateEvaluation(
    criteria,
    { c1: 11, c2: -1, c3: 8.5, c4: 8, c5: 8 },
    { allowDecimals: false, requireComplete: true },
  );
  assert.equal(bad.hasErrors, true);
  assert.ok(bad.criterionErrors.c1);
  assert.ok(bad.criterionErrors.c2);
  assert.ok(bad.criterionErrors.c3);

  // Room ID -> canonical roomNo resolution
  const rooms = [
    { id: 'rm_412', roomNo: 'A-412', building: 'A', floor: '4', capacity: 12 },
    { id: 'rm_210', roomNo: 'B-210', building: 'B', floor: '2', capacity: 8 },
  ];
  assert.equal(resolveCanonicalRoomNo('rm_412', rooms), 'A-412');
  assert.deepEqual(normalizeAssignedRooms(['rm_412', 'a-412', 'rm_210'], rooms), ['A-412', 'B-210']);
});

test('Competition ranking tie-handling places tied scores on equal rank and skips correctly (1, 1, 3)', () => {
  const mkRow = (code: string, avg: number, count: number): EvalRow => ({
    teamId: code,
    teamCode: code,
    teamName: `Team ${code}`,
    projectTitle: `Project ${code}`,
    department: 'CSE',
    section: 'A',
    roomNo: 'A-412',
    evalCount: count,
    avgScore: avg,
    maxTotal: 50,
    avgPercentage: Math.round((avg / 50) * 10000) / 100,
    details: [],
  });
  const ranked = attachOfficialRanks([
    mkRow('T001', 45, 2),
    mkRow('T002', 45, 2),
    mkRow('T003', 42, 2),
    mkRow('T004', 0, 0),
  ]);
  assert.equal(ranked[0].officialRank, 1);
  assert.equal(ranked[1].officialRank, 1);
  assert.equal(ranked[2].officialRank, 3);
  assert.equal(ranked[3].officialRank, null);
});

test('End-to-end Room-Based Evaluation Integration: A-412 (10 teams × 3 judges × 5 criteria = 50 marks), Drafts, Reopen, Excel Export', async () => {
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
    password: 'AdminExpo99!',
    fullName: 'Expo Admin',
    appUserId: adminId,
  });
  db.users.push({
    id: adminId,
    authUserId: adminAuthId,
    authProvider: 'supabase',
    email: 'admin@expo.edu',
    passwordHash: hashPassword('AdminExpo99!'),
    role: 'admin',
    authorizedRoles: ['admin'],
    fullName: 'Expo Admin',
    isActive: true,
    accountStatus: 'activated',
    createdAt: new Date().toISOString(),
  });
  const adminLogin = await signInWithSupabasePassword('admin@expo.edu', 'AdminExpo99!');
  await bindTabSession({ sessionId: adminLogin.sessionId, userId: adminId, role: 'admin' });
  const adminToken = adminLogin.accessToken;

  // Reset default criteria to clean 5 × 10 = 50 marks rubric
  db.criteria = [
    { id: 'crit1', name: 'Innovation', description: 'Novelty', maxMarks: 10, sortOrder: 1, isActive: true, configVersion: 1 },
    { id: 'crit2', name: 'Implementation', description: 'Engineering', maxMarks: 10, sortOrder: 2, isActive: true, configVersion: 1 },
    { id: 'crit3', name: 'Presentation', description: 'Demo clarity', maxMarks: 10, sortOrder: 3, isActive: true, configVersion: 1 },
    { id: 'crit4', name: 'Real-World Impact', description: 'Usefulness', maxMarks: 10, sortOrder: 4, isActive: true, configVersion: 1 },
    { id: 'crit5', name: 'Teamwork', description: 'Q&A depth', maxMarks: 10, sortOrder: 5, isActive: true, configVersion: 1 },
  ];

  const app = createApp();
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api`;
  const authHeaders = (token: string) => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  });

  try {
    // 1. Create rooms A-412, B-210, and empty C-301
    const rmARes = await fetch(`${base}/admin/rooms`, {
      method: 'POST',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ roomNo: 'A-412', building: 'Block A', floor: '4th Floor', capacity: 15 }),
    });
    assert.equal(rmARes.status, 201);
    const { room: roomA412 } = await rmARes.json();

    assert.equal(
      (
        await fetch(`${base}/admin/rooms`, {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({ roomNo: 'B-210', building: 'Block B', floor: '2nd Floor', capacity: 10 }),
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${base}/admin/rooms`, {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({ roomNo: 'C-301', building: 'Block C', floor: '3rd Floor', capacity: 10 }),
        })
      ).status,
      201,
    );

    // 2. Register 10 teams in A-412 and 1 team in B-210
    const createdTeamIds: string[] = [];
    for (let i = 1; i <= 10; i += 1) {
      const res = await fetch(`${base}/admin/teams`, {
        method: 'POST',
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          teamName: `Team Alpha ${i}`,
          projectTitle: `Smart Project ${i}`,
          projectDescription: `Engineering prototype #${i} in A-412`,
          department: 'CSE',
          semester: 3,
          section: 'A',
          subjectCode: 'DBMS',
          subject: 'Database Management Systems',
          className: '3rd Sem CSE-A',
          roomNo: 'A-412',
          members: [
            {
              studentCode: `USN412_${i}_1`,
              fullName: `Leader ${i}`,
              email: `leader412_${i}@expo.edu`,
              phone: `98000001${String(i).padStart(2, '0')}`,
              isLeader: true,
            },
            {
              studentCode: `USN412_${i}_2`,
              fullName: `Member ${i}`,
              email: `member412_${i}@expo.edu`,
              phone: `98000002${String(i).padStart(2, '0')}`,
              isLeader: false,
            },
          ],
        }),
      });
      assert.equal(res.status, 201);
      const body = await res.json();
      createdTeamIds.push(body.team.id);
    }

    // Team in B-210
    const bTeamRes = await fetch(`${base}/admin/teams`, {
      method: 'POST',
      headers: authHeaders(adminToken),
      body: JSON.stringify({
        teamName: 'Team Beta B210',
        projectTitle: 'Edge Vision B210',
        department: 'EC',
        semester: 3,
        section: 'A',
        subjectCode: 'AEC',
        subject: 'Analog Electronic Circuit',
        className: '3rd Sem EC-A',
        roomNo: 'B-210',
        members: [
          {
            studentCode: 'USN210_1',
            fullName: 'Beta Lead',
            email: 'betalead@expo.edu',
            phone: '9800000999',
            isLeader: true,
          },
        ],
      }),
    });
    assert.equal(bTeamRes.status, 201);
    const { team: b210Team } = await bTeamRes.json();

    // 3. Register 3 judges (testing internal room ID normalization on Denny!) + 1 unassigned judge + 1 multi-room judge
    const judgeSpecs = [
      { fullName: 'Denny', email: 'denny@expo.edu', org: 'RVCE', rooms: [roomA412.id] }, // internal rm_... ID normalized to A-412
      { fullName: 'Judge Two', email: 'judge2@expo.edu', org: 'PES', rooms: ['A-412'] },
      { fullName: 'Judge Three', email: 'judge3@expo.edu', org: 'IISc', rooms: ['A-412'] },
      { fullName: 'Multi Room Judge', email: 'multi@expo.edu', org: 'Industry', rooms: ['A-412', 'B-210'] },
      { fullName: 'Empty Room Judge', email: 'empty@expo.edu', org: 'Industry', rooms: ['C-301'] },
    ];
    const judgeTokens: Record<string, string> = {};
    const judgeIds: Record<string, string> = {};

    for (const js of judgeSpecs) {
      const regRes = await fetch(`${base}/admin/judges`, {
        method: 'POST',
        headers: authHeaders(adminToken),
        body: JSON.stringify({
          fullName: js.fullName,
          email: js.email,
          organization: js.org,
          expertise: 'Systems',
          assignedRooms: js.rooms,
          assignedTeamIds: [],
        }),
      });
      assert.equal(regRes.status, 201);
      const { judge } = await regRes.json();
      assert.equal(
        judge.assignedRooms.some((r: string) => /^RM_/i.test(r)),
        false,
        'Internal room ID must never be stored/exposed instead of roomNo',
      );
      judgeIds[js.email] = judge.id;

      // Single-page Judge signup -> login
      assert.equal(
        (
          await fetch(`${base}/auth/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fullName: js.fullName,
              email: js.email,
              role: 'judge',
              password: 'JudgePass99!',
            }),
          })
        ).status,
        201,
      );
      const loginRes = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: js.email, password: 'JudgePass99!', expectedRole: 'judge' }),
      });
      assert.equal(loginRes.status, 200);
      judgeTokens[js.email] = (await loginRes.json()).token;
    }

    // 4. Verify Denny automatically receives ALL 10 teams in A-412 (and NOT B-210 team!)
    const dennyTeamsRes = await fetch(`${base}/judge/teams`, {
      headers: { Authorization: `Bearer ${judgeTokens['denny@expo.edu']}` },
    });
    assert.equal(dennyTeamsRes.status, 200);
    const dennyWorkspace = await dennyTeamsRes.json();
    assert.deepEqual(dennyWorkspace.judge.assignedRooms, ['A-412']);
    assert.equal(dennyWorkspace.teams.length, 10);
    assert.equal(dennyWorkspace.stats.assignedRooms, 1);
    assert.equal(dennyWorkspace.stats.assignedTeams, 10);
    assert.equal(dennyWorkspace.stats.completedEvaluations, 0);
    assert.equal(dennyWorkspace.stats.pendingEvaluations, 10);
    assert.equal(
      dennyWorkspace.teams.some((t: { id: string }) => t.id === b210Team.id),
      false,
    );

    // Multi-room judge gets 11 unique teams (10 in A-412 + 1 in B-210)
    const multiWorkspace = await (
      await fetch(`${base}/judge/teams`, {
        headers: { Authorization: `Bearer ${judgeTokens['multi@expo.edu']}` },
      })
    ).json();
    assert.equal(multiWorkspace.teams.length, 11);

    // Empty room judge C-301 gets 0 teams safely
    const emptyWorkspace = await (
      await fetch(`${base}/judge/teams`, {
        headers: { Authorization: `Bearer ${judgeTokens['empty@expo.edu']}` },
      })
    ).json();
    assert.equal(emptyWorkspace.teams.length, 0);

    // 5. Draft lifecycle: save partial draft on Team 2, ensure excluded from Admin official counts & rankings, then delete draft
    const team1Id = createdTeamIds[0];
    const team2Id = createdTeamIds[1];
    const draftSaveRes = await fetch(`${base}/judge/evaluations/draft`, {
      method: 'PUT',
      headers: authHeaders(judgeTokens['denny@expo.edu']),
      body: JSON.stringify({
        teamId: team2Id,
        scores: { crit1: 7, crit2: 0 }, // 0 must persist cleanly!
        comments: 'Draft work in progress',
        suggestions: 'Add benchmark numbers',
      }),
    });
    assert.equal(draftSaveRes.status, 200);
    const { evaluation: savedDraft } = await draftSaveRes.json();
    assert.equal(savedDraft.status, 'draft');
    assert.equal(savedDraft.scores.crit2, 0);

    // Admin overview & evaluations must count 0 official submissions while draft exists
    const adminEvalWithDraft = await (
      await fetch(`${base}/admin/evaluations`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(adminEvalWithDraft.summary.submittedEvaluations, 0);
    assert.equal(adminEvalWithDraft.summary.savedDrafts, 1);

    // Delete draft
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/draft/${team2Id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${judgeTokens['denny@expo.edu']}` },
        })
      ).status,
      200,
    );

    // 6. Unauthorized team, invalid score, empty criterion rejected on submit
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: authHeaders(judgeTokens['denny@expo.edu']),
          body: JSON.stringify({
            teamId: b210Team.id,
            scores: { crit1: 8, crit2: 8, crit3: 8, crit4: 8, crit5: 8 },
            comments: 'Should fail',
          }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: authHeaders(judgeTokens['denny@expo.edu']),
          body: JSON.stringify({
            teamId: team1Id,
            scores: { crit1: 8, crit2: 12, crit3: 8, crit4: 8, crit5: 8 },
            comments: 'Over max',
          }),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: authHeaders(judgeTokens['denny@expo.edu']),
          body: JSON.stringify({
            teamId: team1Id,
            scores: { crit1: 8, crit2: 9, crit3: 8, crit4: 8 }, // missing crit5
            comments: 'Incomplete',
          }),
        })
      ).status,
      400,
    );

    // 7. Denny submits 41/50 (82%) for Team 1; Judge 2 submits 45/50; Judge 3 submits 43/50 -> Average = 43 / 50 = 86%
    const dennySubmit = await fetch(`${base}/judge/evaluations/submit`, {
      method: 'POST',
      headers: authHeaders(judgeTokens['denny@expo.edu']),
      body: JSON.stringify({
        teamId: team1Id,
        scores: { crit1: 8, crit2: 9, crit3: 8, crit4: 8, crit5: 8 },
        comments: 'Clear architecture & demo',
        suggestions: 'Improve battery backup',
      }),
    });
    assert.equal(dennySubmit.status, 200);
    const { evaluation: dennyEv } = await dennySubmit.json();
    assert.equal(dennyEv.totalScore, 41);
    assert.equal(dennyEv.maxTotal, 50);
    assert.equal(dennyEv.percentage, 82);
    assert.equal(dennyEv.status, 'submitted');

    // Duplicate submit or draft overwrite against locked submission MUST return 409
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: authHeaders(judgeTokens['denny@expo.edu']),
          body: JSON.stringify({
            teamId: team1Id,
            scores: { crit1: 10, crit2: 10, crit3: 10, crit4: 10, crit5: 10 },
            comments: 'Attempt overwrite',
          }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/draft`, {
          method: 'PUT',
          headers: authHeaders(judgeTokens['denny@expo.edu']),
          body: JSON.stringify({
            teamId: team1Id,
            scores: { crit1: 1 },
            comments: 'Attempt draft overwrite',
          }),
        })
      ).status,
      409,
    );

    // Judge 2 = 45/50; Judge 3 = 43/50
    const j2Submit = await fetch(`${base}/judge/evaluations/submit`, {
      method: 'POST',
      headers: authHeaders(judgeTokens['judge2@expo.edu']),
      body: JSON.stringify({
        teamId: team1Id,
        scores: { crit1: 9, crit2: 9, crit3: 9, crit4: 9, crit5: 9 },
        comments: 'Very strong execution',
      }),
    });
    assert.equal(j2Submit.status, 200);
    const { evaluation: j2Ev } = await j2Submit.json();

    assert.equal(
      (
        await fetch(`${base}/judge/evaluations/submit`, {
          method: 'POST',
          headers: authHeaders(judgeTokens['judge3@expo.edu']),
          body: JSON.stringify({
            teamId: team1Id,
            scores: { crit1: 9, crit2: 8, crit3: 9, crit4: 8, crit5: 9 },
            comments: 'Well articulated',
          }),
        })
      ).status,
      200,
    );

    // Check Admin Evaluations summary: Team 1 avgScore = 43, averagePercentage = 86
    const adminEvalBeforeReopen = await (
      await fetch(`${base}/admin/evaluations`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    const team1Row = adminEvalBeforeReopen.rows.find((r: EvalRow) => r.teamId === team1Id);
    assert.ok(team1Row);
    assert.equal(team1Row.evalCount, 3);
    assert.equal(team1Row.avgScore, 43);
    assert.equal(team1Row.avgPercentage, 86);

    // Room Coverage check: A-412 has 10 teams and 4 judges (Denny, Judge 2, Judge 3, Multi Room Judge) -> 40 expected evaluations
    const roomACov = adminEvalBeforeReopen.roomCoverage.find(
      (c: { roomNo: string }) => c.roomNo === 'A-412',
    );
    assert.ok(roomACov);
    assert.equal(roomACov.teamsCount, 10);
    assert.equal(roomACov.assignedJudges.length, 4);
    assert.equal(roomACov.expectedEvaluations, 40);
    assert.equal(roomACov.submittedEvaluations, 3);

    // 8. Admin Reopen Judge 2's evaluation -> moves to reopened, excluded from official avg, history preserved!
    const reopenRes = await fetch(`${base}/admin/evaluations/${j2Ev.id}/reopen`, {
      method: 'POST',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ reason: 'Correct criterion 2 demo score after re-check' }),
    });
    assert.equal(reopenRes.status, 200);
    const { evaluation: reopenedEv } = await reopenRes.json();
    assert.equal(reopenedEv.status, 'reopened');
    assert.equal(reopenedEv.history.length, 2); // initial submit + reopen event

    const adminAfterReopen = await (
      await fetch(`${base}/admin/evaluations`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    const team1AfterReopen = adminAfterReopen.rows.find((r: EvalRow) => r.teamId === team1Id);
    assert.equal(team1AfterReopen.evalCount, 2);
    assert.equal(team1AfterReopen.avgScore, 42); // (41 + 43) / 2 = 42!

    // Judge 2 re-submits corrected score 45 -> revisionCount = 3, history length = 3 (submitted -> reopened -> resubmitted)
    const j2Resubmit = await fetch(`${base}/judge/evaluations/submit`, {
      method: 'POST',
      headers: authHeaders(judgeTokens['judge2@expo.edu']),
      body: JSON.stringify({
        teamId: team1Id,
        scores: { crit1: 9, crit2: 9, crit3: 9, crit4: 9, crit5: 9 },
        comments: 'Verified and updated',
      }),
    });
    assert.equal(j2Resubmit.status, 200);
    const { evaluation: j2Final } = await j2Resubmit.json();
    assert.equal(j2Final.status, 'submitted');
    assert.equal(j2Final.revisionCount, 3);
    assert.equal(j2Final.history.length, 3);

    // 9. Dynamic Room Reassignment: Move Team B-210 into A-412 -> Denny automatically sees 11 teams!
    assert.equal(
      (
        await fetch(`${base}/admin/rooms/assign`, {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({ teamId: b210Team.id, roomNo: 'A-412', allowOverride: true }),
        })
      ).status,
      200,
    );
    const dennyAfterMove = await (
      await fetch(`${base}/judge/teams`, {
        headers: { Authorization: `Bearer ${judgeTokens['denny@expo.edu']}` },
      })
    ).json();
    assert.equal(dennyAfterMove.teams.length, 11);

    // 10. 4-Worksheet Excel Export verification
    const finalPayload: {
      rows: EvalRow[];
      submissions: AdminEvaluationSubmission[];
      judgeProgress: AdminJudgeProgressItem[];
      criteria: EvaluationCriterion[];
      evaluationConfig: EvaluationConfig;
      summary: AdminEvaluationsSummary;
    } = await (
      await fetch(`${base}/admin/evaluations`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();

    const wbBytes = await buildEvaluationResultsWorkbook({
      rows: attachOfficialRanks(finalPayload.rows),
      submissions: finalPayload.submissions,
      judgeProgress: finalPayload.judgeProgress,
      criteria: finalPayload.criteria,
      roundName: finalPayload.evaluationConfig.roundName,
    });
    const parsedWb = XLSX.read(wbBytes, { type: 'array' });
    assert.deepEqual(parsedWb.SheetNames, [
      'Team Rankings',
      'Judge-Wise Marks',
      'Evaluation Progress',
      'Detailed Criteria',
    ]);
    const rankingSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      parsedWb.Sheets['Team Rankings'],
    );
    const alpha1Row = rankingSheet.find((r) => r['Team Name'] === 'Team Alpha 1');
    assert.ok(alpha1Row);
    assert.equal(alpha1Row['Evaluation Status'], 'Partially Evaluated');
    assert.equal(alpha1Row['Final Average'], 'Pending');
    assert.ok(alpha1Row['Judge 1 Marks'] && alpha1Row['Judge 2 Marks']);
    const judgeMarksSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      parsedWb.Sheets['Judge-Wise Marks'],
    );
    assert.equal(judgeMarksSheet.length, 3); // Strictly the 3 official submitted evaluations
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    delete process.env.INNOVNEXUS_TEST_MEMORY;
  }
});

test('JudgeEvaluateWorkspace UI retains focus during continuous typing in criteria inputs & remarks and computes live total', async () => {
  const { doc, setInputValue } = installTestDom();
  const { createRoot } = await import('react-dom/client');
  const { JudgeEvaluateWorkspace } = await import(
    '../src/components/portals/judge/JudgeEvaluateWorkspace.tsx'
  );

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root: Root = createRoot(container as unknown as Element);

  const judge: Judge = {
    id: 'jdg_1',
    fullName: 'Dr. Denny Andrews',
    email: 'denny@expo.edu',
    organization: 'RVCE',
    specialization: 'Systems',
    assignedRooms: ['A-412'],
    assignedTeamIds: [],
    isActive: true,
  };
  const criteria: EvaluationCriterion[] = [
    { id: 'c1', name: 'Innovation', description: 'Novelty', maxMarks: 10, sortOrder: 1, isActive: true },
    { id: 'c2', name: 'Execution', description: 'Build quality', maxMarks: 10, sortOrder: 2, isActive: true },
  ];
  const evaluationConfig: EvaluationConfig = {
    version: 1,
    published: true,
    allowDecimals: false,
    roundName: 'Main Project Evaluation',
  };
  const teams = [
    {
      id: 'tm_1',
      teamCode: 'T001',
      teamName: 'Quantum Spark',
      projectTitle: 'Smart Microgrid',
      projectDescription: 'Autonomous inverter',
      department: 'CSE',
      section: 'A',
      subject: 'Project Expo',
      className: '6th Sem CSE-A',
      roomNo: 'A-412',
      leaderId: 'm1',
      qrToken: 'qr1',
      certificateApproved: false,
      isSampleData: false,
      createdAt: new Date().toISOString(),
      leaderName: 'Prerit',
      memberCount: 3,
      presentCount: 3,
      evaluation: null,
    },
  ];

  try {
    await act(async () => {
      root.render(
        React.createElement(JudgeEvaluateWorkspace, {
          judge,
          criteria,
          evaluationConfig,
          teams,
          requestedTeamId: null,
          pendingNavigationTab: null,
          onClearRequestedTeam: () => {},
          onClearPendingNavigation: () => {},
          onConfirmLeaveToTab: () => {},
          onRegisterLeaveGuard: () => {},
          onEvaluationUpdated: () => {},
          onViewCompleted: () => {},
          onToast: () => {},
        }),
      );
    });

    const critInput1 = doc.getElementById('crit-input-c1');
    const remarksInput = doc.getElementById('judge-remarks-input');
    assert.ok(critInput1 && remarksInput, 'Expected criterion input and remarks textarea');

    // Focus criterion input & type continuously without blur/remount
    critInput1.focus();
    await setInputValue(critInput1, '8');
    assert.equal(doc.activeElement, critInput1);
    assert.equal(doc.getElementById('crit-input-c1'), critInput1);

    // Focus remarks textarea & type multi-word feedback character-by-character
    remarksInput.focus();
    let msg = '';
    for (const ch of 'Strong architecture') {
      msg += ch;
      await setInputValue(remarksInput, msg);
      assert.equal(doc.activeElement, remarksInput);
      assert.equal(doc.getElementById('judge-remarks-input'), remarksInput);
    }

    assert.match(container.textContent, /8/);
    assert.match(container.textContent, /19\/2000/);
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
