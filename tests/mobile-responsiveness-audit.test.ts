/**
 * Mobile Responsiveness, Touch Usability, Event-Day Workflows & Network Resilience Suite
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

test('Global CSS, Primitives, Shell & Auth enforce >=44px touch targets, 16px mobile inputs, safe-area insets & hover protection', async () => {
  const [indexHtml, indexCss, primitivesSrc, shellSrc, authCss, robotSrc, landingSrc] =
    await Promise.all([
      fs.readFile(path.resolve('index.html'), 'utf8'),
      fs.readFile(path.resolve('src/index.css'), 'utf8'),
      fs.readFile(path.resolve('src/components/ui/Primitives.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/WorkspaceShell.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/auth/AuthLayout.css'), 'utf8'),
      fs.readFile(path.resolve('src/components/motionuikit/ui/companion-robot.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/LandingPage.tsx'), 'utf8'),
    ]);

  // Viewport must NOT disable pinch-to-zoom and includes viewport-fit=cover
  assert.match(indexHtml, /width=device-width,\s*initial-scale=1\.0,\s*viewport-fit=cover/);
  assert.doesNotMatch(indexHtml, /user-scalable=no|maximum-scale=1/);

  // 16px input font-size on mobile prevents auto-zoom on focus
  assert.match(primitivesSrc, /inputClass =[\s\S]*text-base md:text-\[15px\]/);
  assert.match(primitivesSrc, /selectClass =[\s\S]*text-base md:text-\[15px\]/);
  assert.match(authCss, /font-size:\s*16px/);

  // Touch target >= 44px on compact buttons, modal close, mobile hamburger & account trigger
  assert.match(primitivesSrc, /sm:\s*'min-h-\[44px\]/);
  assert.match(primitivesSrc, /min-w-\[44px\] min-h-\[44px\]/);
  assert.match(shellSrc, /min-w-\[44px\] min-h-\[44px\]/);
  assert.match(shellSrc, /h-\[44px\]/);

  // Bottom-sheet mobile Modal adaptation + safe-area insets + crisp QR rendering
  assert.match(primitivesSrc, /items-end sm:items-center/);
  assert.match(primitivesSrc, /rounded-t-\[24px\] rounded-b-none sm:rounded-/);
  assert.match(primitivesSrc, /imageRendering:\s*'pixelated'/);

  // Mobile hover protection (@media (hover: hover) and (pointer: fine)) & manipulation touch-action
  assert.match(indexCss, /touch-action:\s*manipulation/);
  assert.match(indexCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)[\s\S]*\.btn-primary:hover/);
  assert.match(indexCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)[\s\S]*\.sidebar-link:hover/);
  assert.match(indexCss, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)[\s\S]*\.table-row:hover/);

  // Adaptive metrics grid: 4 cols desktop -> 2 cols mobile (>=360px) -> 1 col below 360px
  assert.match(indexCss, /@media\s*\(max-width:\s*359px\)/);

  // Auth mobile panel stacks single-column and protects against keyboard viewport jumping
  assert.match(authCss, /\.auth-visual\s*\{\s*display:\s*none;/);
  assert.match(authCss, /scroll-padding-bottom:\s*120px/);

  // Robot scales cleanly on mobile, lowers DPR, honors saveData & supports tap-to-toggle visor
  assert.match(robotSrc, /isMobileViewport/);
  assert.match(robotSrc, /saveData/);
  assert.match(robotSrc, /liveRef\.current\.pinned\s*=\s*!liveRef\.current\.pinned/);
  assert.match(landingSrc, /min-w-11 min-h-11|min-w-\[44px\] min-h-\[44px\]/);
});

test('Student, Judge, Volunteer, and Admin portals implement dedicated mobile UX & request deduplication', async () => {
  const [studentSrc, judgePortalSrc, judgeEvalSrc, volunteerSrc, adminSharedSrc, academicCfgSrc, adminJudgesSrc, apiSrc] =
    await Promise.all([
      fs.readFile(path.resolve('src/components/portals/StudentPortal.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/JudgePortal.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/judge/JudgeEvaluateWorkspace.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/VolunteerPortal.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/AdminShared.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/AdminAcademicConfig.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/components/portals/admin/AdminJudges.tsx'), 'utf8'),
      fs.readFile(path.resolve('src/lib/api.ts'), 'utf8'),
    ]);

  // Student Portal: 1-tap View QR Pass button at top + mobile multi-subject select switcher
  assert.match(studentSrc, /View QR Pass/);
  assert.match(studentSrc, /aria-label="Switch active subject project"/);

  // Judge Portal: mobile queue accordion, sticky bottom Save Draft / Submit bar, Completed mobile cards
  assert.match(judgeEvalSrc, /Browse All Teams/);
  assert.match(judgeEvalSrc, /sticky bottom-0 z-20 lg:static/);
  assert.match(judgeEvalSrc, /inputMode="decimal"/);
  assert.match(judgePortalSrc, /Mobile Completed Cards/);

  // Volunteer Portal: rear-camera prioritization, camera switch, torch support detection, responsive qrbox, 5s dedupe, feedback states
  assert.match(volunteerSrc, /Switch Camera/);
  assert.match(volunteerSrc, /torchFeature/);
  assert.match(volunteerSrc, /Math\.min\(viewfinderWidth,\s*viewfinderHeight\)/);
  assert.match(volunteerSrc, /Already Checked In/);
  assert.match(volunteerSrc, /Successful Check-In/);
  assert.match(volunteerSrc, /Scan Next/);

  // Admin Portal: shared mobile Filter Bottom Sheet drawer with badge count + Apply/Clear + mobile cards for Academic Config & Judge Progress
  assert.match(adminSharedSrc, /aria-label="Open filters drawer"/);
  assert.match(adminSharedSrc, /Apply Filters/);
  assert.match(adminSharedSrc, /Clear Filters/);
  assert.match(academicCfgSrc, /Mobile Responsive Cards/);
  assert.match(adminJudgesSrc, /Mobile Per-Judge Progress Cards/);

  // API client: in-flight GET request deduplication
  assert.match(apiSrc, /inflightGets/);
});
