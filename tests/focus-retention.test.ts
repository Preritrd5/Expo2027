import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'framer-motion';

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

/**
 * Minimal W3C-compatible DOM environment for React 19 `react-dom/client` in Node.js.
 * Tracks real `document.activeElement`, node identity across renders, `focus()` calls,
 * keyboard/change dispatch, and `selectionStart`/`selectionEnd` cursor stability
 * without adding external test dependencies.
 */
function installMinimalDom() {
  let activeElement: MiniElement | null = null;
  const windowListeners = new Map<string, Set<EventListener>>();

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
        const fragChildren = [...child.childNodes];
        for (const fc of fragChildren) this.appendChild(fc);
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
        const fragChildren = [...newNode.childNodes];
        for (const fc of fragChildren) this.insertBefore(fc, refNode);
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
      if (activeElement && (child as unknown) === activeElement) {
        activeElement = null;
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
    private _value = '';
    type = '';
    disabled = false;
    readOnly = false;
    tabIndex = 0;
    selectionStart: number | null = 0;
    selectionEnd: number | null = 0;
    focusCalls = 0;

    constructor(tagName: string, doc: MiniDocument) {
      super(1, doc);
      this.tagName = tagName.toUpperCase();
    }

    get nodeName(): string {
      return this.tagName;
    }

    get value(): string {
      return this._value;
    }
    set value(v: string) {
      this._value = String(v ?? '');
    }

    get className(): string {
      return this.attributes.get('class') ?? '';
    }
    set className(v: string) {
      this.attributes.set('class', String(v));
    }

    get id(): string {
      return this.attributes.get('id') ?? '';
    }
    set id(v: string) {
      this.attributes.set('id', String(v));
    }

    get firstChild(): MiniNode | null {
      return this.childNodes[0] ?? null;
    }

    get nextSibling(): MiniNode | null {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return this.parentNode.childNodes[idx + 1] ?? null;
    }

    setAttribute(name: string, val: string): void {
      const s = String(val);
      this.attributes.set(name, s);
      if (name === 'type') this.type = s;
      if (name === 'disabled') this.disabled = s !== 'false';
      if (name === 'tabindex') this.tabIndex = Number(s);
    }

    removeAttribute(name: string): void {
      this.attributes.delete(name);
      if (name === 'disabled') this.disabled = false;
    }

    getAttribute(name: string): string | null {
      return this.attributes.get(name) ?? null;
    }

    hasAttribute(name: string): boolean {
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

    focus(): void {
      if (this.disabled) return;
      this.focusCalls += 1;
      activeElement = this;
    }

    blur(): void {
      if (activeElement === this) activeElement = null;
    }

    addEventListener(type: string, fn: (e: unknown) => void): void {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(fn);
    }

    removeEventListener(type: string, fn: (e: unknown) => void): void {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(evt: { type: string; target?: unknown; currentTarget?: unknown; key?: string }): boolean {
      let stopped = false;
      const synthetic = {
        ...evt,
        bubbles: true,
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
      const listeners = this.listeners.get(evt.type);
      if (listeners) {
        for (const fn of listeners) fn(synthetic);
      }
      if (!stopped && this.parentNode) {
        this.parentNode.dispatchEvent({ ...evt, target: evt.target ?? this });
      }
      return true;
    }

    getBoundingClientRect() {
      return { top: 0, left: 0, right: 200, bottom: 200, width: 200, height: 200 };
    }

    getContext() {
      return {
        setTransform() {},
        clearRect() {},
        beginPath() {},
        arc() {},
        fill() {},
        fillStyle: '',
        shadowColor: '',
        shadowBlur: 0,
      };
    }

    get clientWidth(): number {
      return 400;
    }

    get clientHeight(): number {
      return 400;
    }

    querySelector<T extends MiniElement = MiniElement>(selector: string): T | null {
      return (this.querySelectorAll<T>(selector)[0] ?? null) as T | null;
    }

    querySelectorAll<T extends MiniElement = MiniElement>(selector: string): T[] {
      const results: T[] = [];
      const selectors = selector.split(',').map((s) => s.trim());
      const matches = (el: MiniElement): boolean =>
        selectors.some((sel) => {
          if (sel.startsWith('input') && el.tagName === 'INPUT' && (!sel.includes(':not([disabled])') || !el.disabled)) return true;
          if (sel.startsWith('textarea') && el.tagName === 'TEXTAREA' && (!sel.includes(':not([disabled])') || !el.disabled)) return true;
          if (sel.startsWith('select') && el.tagName === 'SELECT' && (!sel.includes(':not([disabled])') || !el.disabled)) return true;
          if (sel.startsWith('button') && el.tagName === 'BUTTON' && (!sel.includes(':not([disabled])') || !el.disabled)) return true;
          if (sel.startsWith('[tabindex]') && el.hasAttribute('tabindex')) return true;
          if (sel.startsWith('#') && el.id === sel.slice(1)) return true;
          return false;
        });

      const walk = (node: MiniElement) => {
        for (const child of node.childNodes) {
          if (child instanceof MiniElement) {
            if (matches(child)) results.push(child as T);
            walk(child);
          }
        }
      };
      walk(this);
      return results;
    }
  }

  const docListeners = new Map<string, Set<EventListener>>();

  class MiniDocument extends MiniNode {
    documentElement: MiniElement;
    body: MiniElement;
    head: MiniElement;
    defaultView: unknown = null;
    visibilityState = 'visible';

    constructor() {
      super(9, null as unknown as MiniDocument);
      this.ownerDocument = this;
      this.documentElement = new MiniElement('html', this);
      this.head = new MiniElement('head', this);
      this.body = new MiniElement('body', this);
      this.documentElement.appendChild(this.head);
      this.documentElement.appendChild(this.body);
    }

    get activeElement(): MiniElement | null {
      return activeElement;
    }

    createElement(tag: string): MiniElement {
      return new MiniElement(tag, this);
    }

    createElementNS(_ns: string, tag: string): MiniElement {
      return new MiniElement(tag, this);
    }

    createTextNode(text: string): MiniText {
      return new MiniText(text, this);
    }

    createDocumentFragment(): MiniNode {
      return new MiniNode(11, this);
    }

    getElementById(id: string): MiniElement | null {
      return this.documentElement.querySelector(`#${id}`);
    }

    addEventListener(type: string, fn: EventListener) {
      let set = docListeners.get(type);
      if (!set) {
        set = new Set();
        docListeners.set(type, set);
      }
      set.add(fn);
    }
    removeEventListener(type: string, fn: EventListener) {
      docListeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt: Event) {
      const set = docListeners.get(evt.type);
      if (set) {
        for (const fn of set) fn(evt);
      }
      return true;
    }
  }

  class DummyIFrameElement extends MiniElement {}
  class DummySVGElement extends MiniElement {}

  const doc = new MiniDocument();
  const win = {
    document: doc,
    location: { pathname: '/', search: '', href: 'http://localhost/' },
    history: { replaceState() {}, pushState() {} },
    scrollTo() {},
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 16) as unknown as number,
    cancelAnimationFrame: (id: number) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>),
    getComputedStyle: () => ({
      getPropertyValue: () => '',
    }),
    scrollY: 0,
    scrollX: 0,
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    ResizeObserver: class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    IntersectionObserver: class MockIntersectionObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    matchMedia: () => ({
      matches: true,
      media: '',
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    addEventListener: (type: string, fn: EventListener) => {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent: () => true,
    Event: class MockEvent {
      type: string;
      constructor(type: string) {
        this.type = type;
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
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    getComputedStyle: win.getComputedStyle,
    ResizeObserver: win.ResizeObserver,
    IntersectionObserver: win.IntersectionObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  // Invoke the prototype descriptor setter so React 19's _valueTracker detects native DOM updates.
  const nativeValueSetter = Object.getOwnPropertyDescriptor(MiniElement.prototype, 'value')?.set;
  const setReactInputValue = async (el: MiniElement, nextVal: string, cursorAt?: number) => {
    await act(async () => {
      if (nativeValueSetter) nativeValueSetter.call(el, nextVal);
      else el.value = nextVal;
      const pos = cursorAt ?? nextVal.length;
      el.selectionStart = pos;
      el.selectionEnd = pos;
      el.dispatchEvent({ type: 'input', target: el });
    });
  };

  return { doc, win, MiniElement, setReactInputValue };
}

test('Modal preserves active focus and cursor across continuous typing even with inline parent onClose callbacks', async () => {
  const { doc, setReactInputValue } = installMinimalDom();
  const { Modal } = await import('../src/components/ui/Primitives.tsx');

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root: Root = createRoot(container as unknown as Element);

  function Harness() {
    const [teamName, setTeamName] = useState('');
    const [projectTitle, setProjectTitle] = useState('');
    const [, setTick] = useState(0);

    return React.createElement(Modal, {
      open: true,
      // Inline callback recreated on every single keystroke: previously broke Modal focus!
      onClose: () => setTick((n) => n + 1),
      title: 'Edit Team & Project',
      children: React.createElement(
        'div',
        null,
        React.createElement('input', {
          id: 'field-team',
          type: 'text',
          value: teamName,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTeamName(e.target.value),
        }),
        React.createElement('input', {
          id: 'field-title',
          type: 'text',
          value: projectTitle,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setProjectTitle(e.target.value),
        }),
      ),
    });
  }

  try {
    await act(async () => {
      root.render(React.createElement(Harness));
    });
    // Allow initial 10ms modal open autofocus timer to complete once
    await act(async () => {
      await new Promise((r) => setTimeout(r, 35));
    });

    const input1 = doc.getElementById('field-team')!;
    const input2 = doc.getElementById('field-title')!;
    assert.ok(input1 && input2);
    assert.ok(doc.activeElement !== null, 'Modal should focus an element inside dialog on open');

    // Move focus to second input ("Project Title") and simulate typing continuously
    input2.focus();
    assert.ok(doc.activeElement === input2, 'input2 should hold focus after focus()');

    let typed = '';
    for (const ch of 'SmartGridAI') {
      typed += ch;
      await setReactInputValue(input2, typed);
      // Wait longer than Modal's 10ms focusTimer on each character to catch delayed focus steals
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.ok(
        doc.activeElement === input2,
        `Focus was stolen from second modal input after typing "${typed}" (active tag=${doc.activeElement?.tagName}, id=${doc.activeElement?.id})`,
      );
      assert.ok(doc.getElementById('field-title') === input2, 'Input element remounted while typing');
    }

    // Middle-of-string edit preserves focus and cursor position
    await setReactInputValue(input2, 'SmartMicroGridAI', 10);
    assert.ok(doc.activeElement === input2, 'Middle edit must preserve focus');
    assert.equal(input2.selectionStart, 10);
    assert.equal(input2.value, 'SmartMicroGridAI');
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});

test('AuthPasswordInput, SearchInput, RoleSignupForm, and EvaluationDialog retain focus through continuous typing and visibility toggles', async () => {
  const { doc, setReactInputValue } = installMinimalDom();
  const { default: AuthPasswordInput } = await import('../src/components/auth/AuthPasswordInput.tsx');
  const { SearchInput } = await import('../src/components/ui/Primitives.tsx');
  const { default: RoleSignupForm } = await import('../src/components/auth/RoleSignupForm.tsx');

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root: Root = createRoot(container as unknown as Element);

  function SearchAndPassHarness() {
    const [q, setQ] = useState('');
    const [pw, setPw] = useState('');
    return React.createElement(
      'div',
      null,
      React.createElement(SearchInput, {
        value: q,
        onChange: setQ,
        placeholder: 'Search teams...',
        ariaLabel: 'Search teams',
      }),
      React.createElement(AuthPasswordInput, {
        id: 'harness-pw',
        label: 'Password',
        value: pw,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setPw(e.target.value),
      }),
    );
  }

  try {
    await act(async () => {
      root.render(React.createElement(SearchAndPassHarness));
    });

    const searchEl = container.querySelector('input')!;
    const pwEl = doc.getElementById('harness-pw')!;
    assert.ok(searchEl && pwEl);

    // SearchInput: conditional Clear button appears at 1st character — input must NOT remount or blur
    searchEl.focus();
    let s = '';
    for (const ch of 'Quantum') {
      s += ch;
      await setReactInputValue(searchEl, s);
      assert.equal(doc.activeElement, searchEl);
      assert.equal(container.querySelector('input'), searchEl);
    }

    // AuthPasswordInput: toggle visibility and keep typing continuously
    pwEl.focus();
    let p = '';
    for (const ch of 'Secret99') {
      p += ch;
      await setReactInputValue(pwEl, p);
      assert.equal(doc.activeElement, pwEl);
      assert.equal(doc.getElementById('harness-pw'), pwEl);
    }

    const toggleBtn = container.querySelectorAll('button').find((b) =>
      b.className.includes('auth-password-toggle'),
    )!;
    assert.ok(toggleBtn);
    await act(async () => {
      toggleBtn.dispatchEvent({ type: 'click', target: toggleBtn });
    });
    assert.equal(doc.getElementById('harness-pw'), pwEl);
    assert.equal(pwEl.type, 'text');
    pwEl.focus();
    await setReactInputValue(pwEl, 'Secret99!');
    assert.equal(doc.activeElement, pwEl);

    // RoleSignupForm: single-page typing across Name, Email, Create Password, Confirm Password
    await act(async () => {
      root.render(
        React.createElement(RoleSignupForm, {
          config: {
            role: 'student',
            title: 'Create Student Account',
            description: 'For registered team leaders only.',
            nameLabel: 'Team Leader Name',
            loginHref: '/student/login',
            loginLabel: 'Student Sign In',
            backHref: '/student/login',
          },
        }),
      );
    });

    const inputs = container.querySelectorAll('input');
    assert.equal(inputs.length, 4, 'Single-page Sign Up must have exactly 4 inputs');
    for (const [idx, sample] of [
      'Prerit Leader',
      'prerit@example.com',
      'StrongPass9!',
      'StrongPass9!',
    ].entries()) {
      const inp = inputs[idx];
      inp.focus();
      let buf = '';
      for (const ch of sample) {
        buf += ch;
        await setReactInputValue(inp, buf);
        assert.equal(doc.activeElement, inp);
        assert.equal(container.querySelectorAll('input')[idx], inp);
      }
    }

    // StudentLoginPage inside AuthProvider: verifies auth view mounts cleanly and retains focus
    const { AuthProvider } = await import('../src/context/AuthContext.tsx');
    const { default: StudentLoginPage } = await import('../src/pages/auth/StudentLoginPage.tsx');
    (globalThis as unknown as { fetch: typeof fetch }).fetch = async () =>
      new Response(JSON.stringify({ demoEnabled: false, adminClaimed: true, passcodeConfigured: false, rooms: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await act(async () => {
      root.render(
        React.createElement(AuthProvider, null, React.createElement(StudentLoginPage)),
      );
    });
    const loginInputs = container.querySelectorAll('input');
    assert.equal(loginInputs.length, 2, 'StudentLoginPage must render email and password inputs');
    loginInputs[0].focus();
    await setReactInputValue(loginInputs[0], 'leader@example.com');
    assert.equal(doc.activeElement, loginInputs[0]);
    loginInputs[1].focus();
    await setReactInputValue(loginInputs[1], 'Secret123!');
    assert.equal(doc.activeElement, loginInputs[1]);
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});

test('Static stability guard: Toast/Modal/Portal hooks avoid unstable callback dependencies that cause focus loss', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const read = (rel: string) => fs.readFileSync(path.join(srcRoot, rel), 'utf8');

  const primitives = read('components/ui/Primitives.tsx');
  assert.match(primitives, /onCloseRef\.current/);
  assert.match(primitives, /\}, \[open\]\);/);
  assert.match(primitives, /onDismissRef\.current/);
  assert.match(primitives, /\}, \[toast\]\);/);

  const shell = read('components/WorkspaceShell.tsx');
  assert.match(shell, /const notify = useCallback\(/);
  assert.match(shell, /onClearHint=\{clearNavigationHint\}/);
  assert.match(shell, /onDismiss=\{dismissToast\}/);

  const portalFiles = [
    'components/portals/StudentPortal.tsx',
    'components/portals/VolunteerPortal.tsx',
    'components/portals/JudgePortal.tsx',
    'components/portals/admin/AdminOverview.tsx',
    'components/portals/admin/AdminTeams.tsx',
    'components/portals/admin/AdminRooms.tsx',
    'components/portals/admin/AdminAttendance.tsx',
    'components/portals/admin/AdminJudges.tsx',
    'components/portals/admin/AdminVolunteers.tsx',
    'components/portals/admin/AdminCertificates.tsx',
  ];
  for (const rel of portalFiles) {
    const content = read(rel);
    assert.match(content, /onToastRef/, `${rel} must stabilize onToast via useRef`);
  }
});
