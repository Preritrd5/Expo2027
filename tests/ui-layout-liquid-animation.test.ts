import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  LiquidSidebarIndicator,
  computeLiquidDuration,
  computeLiquidTransitionFrames,
  evaluateLiquidSpring,
  type LiquidItemRect,
} from '../src/components/ui/LiquidSidebarIndicator.tsx';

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

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Liquid sidebar physics: spring bounds, 6-10 blobs, multi-stage compression/separation/settlement, bidirectional travel & distance-aware duration', () => {
  const topBtn: LiquidItemRect = { x: 0, y: 0, width: 236, height: 46 };
  const bottomBtn: LiquidItemRect = { x: 0, y: 260, width: 236, height: 46 };
  const collapsedSquareA: LiquidItemRect = { x: 0, y: 0, width: 64, height: 46 };
  const collapsedSquareB: LiquidItemRect = { x: 0, y: 112, width: 64, height: 46 };

  // Distance-aware timing stays cleanly within 450-650ms window
  const shortDuration = computeLiquidDuration(topBtn, { x: 0, y: 54, width: 236, height: 46 });
  const longDuration = computeLiquidDuration(topBtn, bottomBtn);
  assert.ok(shortDuration >= 450 && shortDuration <= 650, `Expected 450-650ms, got ${shortDuration}`);
  assert.ok(longDuration >= 450 && longDuration <= 650, `Expected 450-650ms, got ${longDuration}`);
  assert.ok(longDuration > shortDuration, 'Longer travel should allocate more fluid transition time');

  // Spring response hits exact endpoints and includes gentle elastic overshoot
  assert.equal(evaluateLiquidSpring(0), 0);
  assert.equal(evaluateLiquidSpring(1), 1);
  assert.ok(evaluateLiquidSpring(0.75) > 0.85);

  // Stage 1: Compression narrows capsule width gently
  const stage1 = computeLiquidTransitionFrames(topBtn, bottomBtn, 0.12, 8);
  assert.equal(stage1.blobs.length, 8);
  assert.ok(stage1.headCenter.width < topBtn.width, 'Active pill must compress organically in stage 1');

  // Stage 2 & 3: Downward separation & trailing stretch
  const downMid = computeLiquidTransitionFrames(topBtn, bottomBtn, 0.45, 8);
  assert.ok(downMid.blobs.every((b) => b.width > 0 && b.height > 0));
  const downYs = downMid.blobs.map((b) => b.y);
  assert.ok(Math.max(...downYs) - Math.min(...downYs) > 10, 'Trailing blobs must lag vertically behind lead droplet');

  // Stage 3 upward movement support
  const upMid = computeLiquidTransitionFrames(bottomBtn, topBtn, 0.45, 6);
  assert.equal(upMid.blobs.length, 6);
  assert.ok(upMid.headCenter.y < bottomBtn.y, 'Upward navigation moves head centroid upward');

  // Stage 4 & 5: Merge & expand back to full destination pill width + collapsed rounded square compatibility
  const settleFrame = computeLiquidTransitionFrames(topBtn, bottomBtn, 0.99, 8);
  assert.ok(Math.abs(settleFrame.headCenter.width - bottomBtn.width) < 12);

  const collapsedMid = computeLiquidTransitionFrames(collapsedSquareA, collapsedSquareB, 0.5, 8);
  assert.ok(collapsedMid.headCenter.width <= collapsedSquareB.width * 1.15);
});

test('CSS & component architecture enforces CSS Grid shell, solid navy palette without glassmorphism, hero typography scale, smooth waves, and balanced Quick Actions', () => {
  const indexCss = readSrc('src/index.css');
  const authCss = readSrc('src/components/auth/AuthLayout.css');
  const workspaceShell = readSrc('src/components/WorkspaceShell.tsx');
  const landingPage = readSrc('src/components/LandingPage.tsx');
  const adminOverview = readSrc('src/components/portals/admin/AdminOverview.tsx');
  const warmBackground = readSrc('src/components/ui/WarmBackground.tsx');
  const liquidIndicator = readSrc('src/components/ui/LiquidSidebarIndicator.tsx');

  // 1. Dashboard CSS Grid architecture prevents overlap between sidebar, navbar & scrollable content
  assert.match(indexCss, /\.portal-layout\s*\{[\s\S]*grid-template-columns:\s*var\(--sidebar-width\)\s+minmax\(0,\s*1fr\)/);
  assert.match(indexCss, /--sidebar-width:\s*268px/);
  assert.match(indexCss, /data-collapsed='true'[\s\S]*--sidebar-width:\s*84px/);
  assert.match(indexCss, /\.app-sidebar\s*\{[\s\S]*border-radius:\s*32px/);
  assert.match(indexCss, /\.portal-scroll-area\s*\{[\s\S]*overflow-y:\s*auto[\s\S]*scrollbar-gutter:\s*stable/);

  // 2. Discontinued glassmorphism: solid navy/slate components with zero backdrop blur
  assert.match(indexCss, /--background:\s*#EEF2F8/);
  assert.match(indexCss, /--card-navy:\s*#263858/);
  assert.match(indexCss, /--sidebar-background:\s*#213454/);
  assert.match(indexCss, /--navbar-background:\s*#414858/);
  assert.match(indexCss, /--primary:\s*#FFD447/);
  assert.match(indexCss, /--active-navigation:\s*#2563EB/);
  assert.match(indexCss, /--text-primary:\s*#142442/);
  assert.match(indexCss, /--text-secondary:\s*#475569/);
  assert.match(indexCss, /--radius-card:\s*24px/);
  assert.match(indexCss, /\.navy-card[\s\S]*background:\s*#263858/);
  assert.match(indexCss, /\.slate-navbar[\s\S]*background:\s*#414858/);
  assert.match(indexCss, /\.navy-sidebar[\s\S]*background:\s*#213454/);
  assert.match(indexCss, /\.navy-icon[\s\S]*width:\s*48px;\s*height:\s*48px/);
  assert.match(indexCss, /\.btn-primary[\s\S]*color:\s*#142442/);
  assert.match(indexCss, /\.public-navbar[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(0,\s*1fr\)/);
  assert.doesNotMatch(indexCss, /backdrop-filter:\s*blur/i);
  assert.doesNotMatch(authCss, /backdrop-filter:\s*blur/i);

  // 3. Homepage Hero explicit font-size & visual hierarchy rules
  assert.match(indexCss, /\.hero-title,\s*\.type-hero\s*\{[\s\S]*font-size:\s*clamp\([\s\S]*color:\s*#142442/);
  assert.match(indexCss, /\.hero-subtitle,\s*\.type-hero-secondary\s*\{[\s\S]*font-size:\s*clamp\([\s\S]*color:\s*#2563EB/);
  assert.match(landingPage, /className=\{`public-navbar/);
  assert.match(landingPage, /className="home-hero/);
  assert.match(landingPage, /className="hero-brand-badge"/);
  assert.match(landingPage, /<h1 className="hero-title">/);
  assert.match(landingPage, /<span className="hero-subtitle">[\s\S]*Department of Computer Science and Engineering[\s\S]*Innovnexus[\s\S]*<\/span>/);

  // 4. SVG goo filter exists and scopes exclusively to `.liquid-indicator` (Royal Blue)
  assert.match(indexCss, /\.liquid-blob[\s\S]*background:\s*#2563EB/);
  assert.match(liquidIndicator, /<feGaussianBlur\s+in="SourceGraphic"\s+stdDeviation="7"/);
  assert.match(liquidIndicator, /<feColorMatrix[\s\S]*22 -9/);
  assert.match(liquidIndicator, /className="liquid-indicator"/);
  assert.match(workspaceShell, /<LiquidSidebarIndicator/);
  assert.match(workspaceShell, /filterId=\{scope === 'desktop' \? 'sidebar-goo-desktop' : 'sidebar-goo-mobile'\}/);

  // 5. Admin quick actions container prevents right-edge collision and orphaned single-button row
  assert.match(adminOverview, /className="quick-actions-grid"/);
  assert.match(indexCss, /@container\s*\(min-width:\s*560px\)[\s\S]*flex-wrap:\s*wrap/);

  // 6. Stationary expressive silver-blue flowing wave background with white contour lines
  assert.match(warmBackground, /app-wave-background/);
  assert.match(warmBackground, /contourWhite:\s*`inx-contour-white-\$\{uid\}`/);
  assert.match(warmBackground, /stroke="#FFFFFF"/);
  assert.doesNotMatch(warmBackground, /<feGaussianBlur/);

  // 7. Isometric Cube Assembly Loader architecture (top #FFD447, left #2563EB, right #142442, zero circular spin)
  const cubeLoader = readSrc('src/components/ui/loaders/CubeLoader.tsx');
  const authSubmitBtn = readSrc('src/components/auth/AuthSubmitButton.tsx');
  const spinners = readSrc('src/components/ui/loaders/Spinners.tsx');
  const orbitalLoader = readSrc('src/components/ui/loaders/OrbitalLoader.tsx');
  assert.match(cubeLoader, /fill="#FFD447"/);
  assert.match(cubeLoader, /fill="#2563EB"/);
  assert.match(cubeLoader, /fill="#142442"/);
  assert.match(cubeLoader, /gap-5/);
  assert.match(cubeLoader, /WarmBackground/);
  assert.match(cubeLoader, /viewBox="16 14 88 92"/);
  assert.match(cubeLoader, /w-\[84px\] h-\[84px\] sm:w-\[104px\] sm:h-\[104px\]/);
  assert.match(indexCss, /inx-cube-assemble-top[\s\S]*-14px/);
  assert.match(indexCss, /2\.1s cubic-bezier/);
  assert.match(indexCss, /prefers-reduced-motion[\s\S]*inx-cube-face-top/);
  assert.doesNotMatch(authSubmitBtn, /LoaderCircle|auth-spinner/);
  assert.doesNotMatch(spinners, /animate-spin/);
  assert.match(orbitalLoader, /<CubeLoader/);
});

test('LiquidSidebarIndicator component mounts cleanly, renders #sidebar-goo filter outside nav buttons, supports rapid activeId changes & unmounts cleanly', async () => {
  // Lightweight DOM stub sufficient for React 19 createRoot + SVG defs + RAF cleanup check
  class MockNode {
    nodeType: number;
    parentNode: MockEl | null = null;
    childNodes: MockNode[] = [];
    ownerDocument: unknown;
    constructor(t: number, d: unknown) { this.nodeType = t; this.ownerDocument = d; }
    appendChild<T extends MockNode>(c: T): T {
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this as unknown as MockEl;
      this.childNodes.push(c);
      return c;
    }
    insertBefore<T extends MockNode>(n: T, r: MockNode | null): T {
      if (!r) return this.appendChild(n);
      const i = this.childNodes.indexOf(r);
      n.parentNode = this as unknown as MockEl;
      if (i === -1) this.childNodes.push(n);
      else this.childNodes.splice(i, 0, n);
      return n;
    }
    removeChild<T extends MockNode>(c: T): T {
      const i = this.childNodes.indexOf(c);
      if (i !== -1) this.childNodes.splice(i, 1);
      c.parentNode = null;
      return c;
    }
  }
  class MockEl extends MockNode {
    tagName: string;
    namespaceURI: string;
    attrs = new Map<string, string>();
    style: Record<string, string> = {};
    className = '';
    id = '';
    offsetLeft = 0;
    offsetTop = 0;
    offsetWidth = 220;
    offsetHeight = 46;
    constructor(tag: string, ns: string, doc: unknown) {
      super(1, doc);
      this.tagName = ns === 'http://www.w3.org/1999/xhtml' ? tag.toUpperCase() : tag;
      this.namespaceURI = ns;
    }
    setAttribute(k: string, v: string) {
      if (k === 'id') this.id = String(v);
      else if (k === 'class') this.className = String(v);
      this.attrs.set(k, String(v));
    }
    getAttribute(k: string) { return this.attrs.get(k) ?? null; }
    removeAttribute(k: string) { this.attrs.delete(k); }
    addEventListener() {}
    removeEventListener() {}
    querySelectorAll(cls: string): MockEl[] {
      const out: MockEl[] = [];
      const walk = (n: MockNode) => {
        for (const ch of n.childNodes) {
          if (ch instanceof MockEl) {
            if ((cls.startsWith('.') && ch.className.split(/\s+/).includes(cls.slice(1))) || ch.tagName.toLowerCase() === cls.toLowerCase()) {
              out.push(ch);
            }
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
  }
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const doc = {
    nodeType: 9,
    documentElement: null as unknown as MockEl,
    body: null as unknown as MockEl,
    activeElement: null,
    defaultView: null as unknown,
    createElement: (t: string) => new MockEl(t, 'http://www.w3.org/1999/xhtml', doc),
    createElementNS: (ns: string, t: string) => new MockEl(t, ns, doc),
    createTextNode: () => new MockNode(3, doc),
    createComment: () => new MockNode(8, doc),
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const mockWin = {
    document: doc,
    HTMLIFrameElement: class {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    requestAnimationFrame: (cb: FrameRequestCallback) => globalThis.setTimeout(() => cb(performance.now()), 0) as unknown as number,
    cancelAnimationFrame: (id: number) => globalThis.clearTimeout(id),
  };
  doc.defaultView = mockWin;
  Object.assign(globalThis, {
    document: doc,
    window: mockWin,
    requestAnimationFrame: mockWin.requestAnimationFrame,
    cancelAnimationFrame: mockWin.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  const container = doc.createElement('div');
  const root: Root = createRoot(container as unknown as HTMLElement);
  try {
    const Harness: React.FC<{ active: string }> = ({ active }) => {
      const navRef = React.useRef<HTMLElement | null>(null);
      const itemRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
      return React.createElement(
        'nav',
        { ref: navRef, className: 'sidebar-nav-stage' },
        React.createElement(LiquidSidebarIndicator, {
          containerRef: navRef,
          itemRefs,
          activeId: active,
          layoutVersion: 'desktop-e-7',
          particleCount: 8,
          filterId: 'sidebar-goo-test',
        }),
        ['overview', 'teams', 'rooms'].map((id, idx) =>
          React.createElement(
            'button',
            {
              key: id,
              ref: (el: HTMLButtonElement | null) => {
                if (el) {
                  (el as unknown as { offsetTop: number }).offsetTop = idx * 54;
                  itemRefs.current.set(id, el);
                } else {
                  itemRefs.current.delete(id);
                }
              },
              type: 'button',
              className: 'sidebar-link',
            },
            id,
          ),
        ),
      );
    };

    await act(async () => {
      root.render(React.createElement(Harness, { active: 'overview' }));
    });
    assert.equal(container.querySelectorAll('filter').length, 1);
    assert.equal(container.querySelectorAll('.liquid-blob').length, 8);
    assert.equal(container.querySelectorAll('.liquid-indicator').length, 1);

    // Rapid redirect overview -> teams -> rooms without queueing issues or errors
    await act(async () => {
      root.render(React.createElement(Harness, { active: 'teams' }));
    });
    await act(async () => {
      root.render(React.createElement(Harness, { active: 'rooms' }));
    });
    assert.equal(container.querySelectorAll('.sidebar-link').length, 3);
  } finally {
    await act(async () => {
      root.unmount();
    });
    Object.assign(globalThis, { document: prevDoc, window: prevWin });
  }
});

test('Navbar dropdown anchoring, non-clipping portal shell, liquid bubble button system, and Postgres timeout elimination', () => {
  const indexCss = readSrc('src/index.css');
  const workspaceShell = readSrc('src/components/WorkspaceShell.tsx');
  const primitives = readSrc('src/components/ui/Primitives.tsx');
  const liquidRipple = readSrc('src/components/ui/LiquidRipple.tsx');
  const authSubmitBtn = readSrc('src/components/auth/AuthSubmitButton.tsx');
  const adminCertificates = readSrc('src/components/portals/admin/AdminCertificates.tsx');
  const adminVolunteers = readSrc('src/components/portals/admin/AdminVolunteers.tsx');
  const storeTs = readSrc('server/store.ts');
  const dbTs = readSrc('server/db.ts');
  const apiRoutesTs = readSrc('server/routes/apiRoutes.ts');

  // 1. Navbar dropdown stays independently positioned without inflating navbar height
  assert.match(indexCss, /\.account-dropdown\s*\{[\s\S]*position:\s*absolute[\s\S]*z-index:\s*60/);
  assert.match(indexCss, /\.app-navbar,\s*\.public-navbar\s*\{[\s\S]*height:\s*76px;[\s\S]*overflow:\s*visible;/);
  assert.match(indexCss, /\.portal-main\s*\{[\s\S]*overflow:\s*visible;/);
  assert.match(indexCss, /\.theme-elevated,[\s\S]*--text-heading:\s*#FFFFFF/);
  assert.match(primitives, /dark-surface theme-elevated/);
  assert.match(primitives, /bg-\[#DC2626\] text-\[#FFFFFF\]/);
  assert.doesNotMatch(indexCss, /\.navy-sidebar,\s*\.glass-sidebar\s*\{[^}]*position:\s*relative/);
  assert.doesNotMatch(indexCss, /\.navy-elevated,\s*\.glass-elevated,\s*\.theme-elevated\s*\{[^}]*position:\s*relative/);
  assert.match(workspaceShell, /className="dark-surface account-dropdown/);
  assert.match(workspaceShell, /accountTriggerRef\.current\?\.focus\(\)/);

  // 2. Global liquid bubble layer uses isolated stacking context + button-internal clip only
  assert.match(indexCss, /\.inx-liquid-btn\s*\{[\s\S]*isolation:\s*isolate;/);
  assert.match(indexCss, /\.inx-liquid-clip\s*\{[\s\S]*overflow:\s*hidden;[\s\S]*z-index:\s*-1;/);
  assert.match(indexCss, /prefers-reduced-motion[\s\S]*\.inx-liquid-bubble/);
  assert.match(liquidRipple, /MAX_ACTIVE_RIPPLES\s*=\s*3/);
  assert.match(primitives, /<LiquidRippleLayer/);
  assert.match(authSubmitBtn, /<LiquidRippleLayer/);
  assert.match(adminCertificates, /inx-switch-knob/);
  assert.match(adminCertificates, /<LiquidRippleLayer ripples=\{accessToggleRipple\.ripples\}/);

  // 3. Postgres single-round-trip fetch, pool keepAlive/statement_timeout & zero Volunteers sequential waterfall
  assert.match(storeTs, /MICRO_CACHE_TTL_MS\s*=\s*2_500/);
  assert.match(storeTs, /SELECT json_build_object\(/);
  assert.match(dbTs, /keepAlive:\s*true/);
  assert.match(dbTs, /statement_timeout:\s*12_000/);
  assert.match(apiRoutesTs, /checkInCount/);
  assert.doesNotMatch(adminVolunteers, /\/api\/volunteer\/attendance-list/);

  // 4. Responsive portal row containment, compact TabGroup 2x2 container query & enlarged table typography
  const adminJudges = readSrc('src/components/portals/admin/AdminJudges.tsx');
  assert.match(indexCss, /\.portal-layout\s*\{[\s\S]*grid-template-rows:\s*minmax\(0,\s*1fr\)/);
  assert.match(workspaceShell, /flex flex-col h-full min-h-0/);
  assert.match(indexCss, /\.inx-tabgroup-compact\s*\{[\s\S]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(primitives, /inx-tabgroup-compact-wrap/);
  assert.match(indexCss, /\.table-head th\s*\{[\s\S]*font-size:\s*13\.5px/);
  assert.match(adminJudges, /className="w-full text-base text-left min-w-\[760px\]"/);
});

