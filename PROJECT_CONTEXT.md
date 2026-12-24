# Innovnexus — Project Expo (`PROJECT_CONTEXT.md`)

> Persistent architecture, design system, data-flow, and engineering context for the **Innovnexus – Innovedge Club Project Expo** web application.
> Always verify against current source files before modifying code, and update this document whenever meaningful architectural, functional, or design changes are completed.

---

## 1. Project Overview & Objectives

**Innovnexus** is a full-stack Project Expo management web application built for **Innovedge Club** (faculty coordinators **Dr Denny Andrews** and **Dr Bhavya**). It coordinates project exhibitions across four strictly isolated user roles:

1. **Student**: View team and project metadata, assigned expo room, Team QR and individual teammate QRs (enlarge/download PNG), edit team name / project title / description, and download personal participation certificate PDFs once approved by Admin.
2. **Volunteer**: Scan team or student QR codes via live device camera (`html5-qrcode`), upload/capture a QR photo, or perform manual Team ID / code lookup; view all teammates and mark individual or bulk attendance; view, filter, and export the marked-present attendance roster as a landscape PDF.
3. **Judge**: View only teams in their assigned room(s) or explicitly assigned team IDs; enter and update marks across 5 configurable rubric criteria (`EvaluationCriterion`) with remarks.
4. **Admin**: Full control room with 7 tabs (`Overview`, `Teams & QRs`, `Rooms`, `Attendance`, `Judges & Marks`, `Certificates`, `Volunteers`) covering analytics, Team/Student CRUD, Excel template/import/export, QR generation, Room CRUD & auto-allocation, attendance correction, Judge assignment & rankings, certificate release toggles & template/signatory customization, bulk certificate ZIP export, and Volunteer account provisioning.

---

## 2. Technology Stack

| Layer | Technologies & Versions (`package.json`) |
|---|---|
| **Runtime & Server** | Node.js (v22.21.1 verified), Express `^4.21.2`, `tsx ^4.21.0`, `dotenv ^17.2.3`, `zod ^4.6.7`, Node `crypto` |
| **Frontend Framework** | React `^19.0.1`, React DOM `^19.0.1`, TypeScript `^7.0.2` |
| **Build & Styling** | Vite `^8.3.0` (`@vitejs/plugin-react ^6.1.1`), Tailwind CSS `^4.3.3` (`@tailwindcss/vite ^4.3.3`, `autoprefixer ^10.4.21`) |
| **3D & Motion** | `three ^0.188.0` (`@types/three ^0.188.0`), `framer-motion ^15.0.3` |
| **Charts & Icons** | `recharts ^3.11.3` (requires `react-is` peer dep), `lucide-react ^0.546.0` |
| **QR / PDF / Excel / Zip** | `qrcode ^1.5.4`, `html5-qrcode ^2.3.9`, `jspdf ^4.2.1`, `jspdf-autotable ^5.0.9`, `jszip ^3.10.2`, `xlsx ^0.18.5` |
| **Unused Listed Deps** | `@google/genai ^2.4.0` (present in `package.json`, unused in codebase) |

---

## 3. Complete Architecture Overview

Innovnexus runs as a **single-process Express + Vite monolith** (`server.ts`):
- **Development (`NODE_ENV !== 'production'`)**: Express initializes the JSON store (`getDb()`), mounts `/api` routes, then attaches Vite in `middlewareMode: true` (`appType: 'spa'`) to serve and transform `/src/main.tsx` on the fly.
- **Production (`NODE_ENV === 'production'`)**: Express serves static files from `dist/` and falls back to `dist/index.html` for all non-API routes.
- **API Layer (`server/routes/apiRoutes.ts`)**: REST JSON API under `/api/*`, validated with `zod`, protected with HMAC-SHA256 bearer tokens (`server/auth.ts`) and role guards (`requireAuth`, `requireRole`). Unmatched `/api/*` routes return JSON `404`.
- **Persistence (`server/store.ts`)**: In-memory singleton `dbState` synchronized to `data/innovnexus-store.json` via atomic write-and-rename (`${DATA_FILE}.tmp` -> `DATA_FILE`). Initialized on boot from `createSeedDatabase()` (`server/seed.ts`) if missing or `meta.version !== 2`.
- **Frontend SPA (`src/App.tsx`)**: Client-side conditional shell without URL routing (`window.location` routes are not used). Renders `LandingPage` + `AuthModal` (unauthenticated, immediate LCP-first render) or lazy-loaded `WorkspaceShell` (authenticated).

---

## 4. Directory Structure & File Responsibilities

```text
c:\Users\Ananya\expo\
├── .env.example                    # Template env var names (GEMINI_API_KEY, APP_URL, ADMIN_PASSCODE, DEMO_MODE)
├── .gitignore                      # Ignores node_modules/, build/, dist/, coverage/, *.log, .env*
├── bun.lock                        # Bun lockfile (contains react-is@19.3.1)
├── index.html                      # HTML shell; pre-paint theme script (zero flicker), Google Fonts (Plus Jakarta Sans, DM Sans, JetBrains Mono)
├── metadata.json                   # AI Studio metadata ("VanguardExpo", camera permission, server-side Gemini capability)
├── package.json                    # Scripts (dev, start, build, preview, clean, lint) and dependencies
├── tsconfig.json                   # TypeScript config (ES2022, bundler resolution, react-jsx, noEmit, @/* alias)
├── vite.config.ts                  # Vite 8 + React + Tailwind v4 + custom `copy-unbundled-src-assets` build plugin
├── server.ts                       # Express + Vite middleware / static dist entry point (PORT || 3000)
├── server/
│   ├── auth.ts                     # scrypt password hashing, timing-safe admin passcode check, HMAC-SHA256 token sign/verify, requireAuth/requireRole
│   ├── seed.ts                     # Sample seed data (6 teams, 19 students, 4 rooms, 2 judges, 5 criteria, 3 evaluations, 4 demo users)
│   ├── store.ts                    # JSON file persistence (`data/innovnexus-store.json`) and `buildPublicSession`
│   └── routes/
│       └── apiRoutes.ts            # All REST endpoints for public, auth, student, volunteer, judge, and admin portals
└── src/
    ├── main.tsx                    # React 19 `createRoot` entry
    ├── App.tsx                     # Root `MotionConfig`, `ThemeProvider`, `AuthProvider`, `InnovnexusApp` view switcher
    ├── index.css                   # Tailwind v4 `@import`, `@theme` fonts, 4 CSS-variable themes, utility classes (`.theme-*`, `.bg-expo-grid`)
    ├── shared/
    │   └── types.ts                # Shared TS interfaces (`ExpoDatabase`, `Team`, `TeamMember`, `Room`, `Judge`, etc.), `THEME_OPTIONS`, `ROLE_LABELS`
    ├── context/
    │   ├── AuthContext.tsx         # Auth state (`user`, `status`, `loading`), `login`, `register`, `claimAdmin`, `enterDemoRole`, `logout`
    │   └── ThemeContext.tsx        # Theme state (`midnight|emerald|aurora|amber`), `localStorage` persistence (`innovnexus_theme`), `ThemeSwitcher`
    ├── lib/
    │   ├── api.ts                  # In-memory `authToken` store, `ApiError`, `apiFetch<T>` wrapper
    │   ├── excelUtils.ts           # `xlsx` export, team template generator, tolerant column-mapping Excel parser (`parseTeamsExcel`)
    │   ├── motion.ts               # Centralized Framer Motion curves, durations, and variants
    │   └── pdfUtils.ts             # `qrcode` PNG data URLs, single/ZIP certificate PDFs (`jsPDF` + `JSZip`), attendance & room PDFs (`jspdf-autotable`)
    ├── assets/
    │   └── images/                 # Expo photography (`hero_tech_expo_*`, `venue_auditorium_*` used in LandingPage About) + legacy unused assets
    └── components/
        ├── SplashLoader.tsx        # Legacy intro overlay component (unused on initial landing mount for fast LCP)
        ├── LandingPage.tsx         # 10-section public landing page (sticky nav, mobile drawer, hero, stats, about, portals, workflow, organizers, CTA, footer)
        ├── HeroScene3D.tsx         # Lazy-loaded Three.js sculpture with viewport/tab pause, dt-scaled theme lerping, & WebGL fallback trigger
        ├── AuthModal.tsx           # Modal with TabGroup (Sign In, Register, Admin Setup), Alert banner, and Quick Preview Access
        ├── WorkspaceShell.tsx      # Lazy-loaded role-isolated portal header/footer (Student/Volunteer/Judge) & sidebar/drawer shell (Admin)
        ├── landing/
        │   └── HeroFallbackVisual.tsx # Lightweight architectural SVG centerpiece for 3D loading & WebGL fallback
        ├── ui/
        │   └── Primitives.tsx      # `BrandMark`, `Button`, `Badge`, `Alert`, `Card`, `ProgressBar`, `TabGroup`, `SearchInput`, `QRImage`, `Modal`, `ConfirmDialog`, `Toast`, `SkeletonRows`, `EmptyState`, `Field`
        └── portals/
            ├── StudentPortal.tsx   # Student team view, QR viewer/downloader, edit modal, conditional certificate download
            ├── VolunteerPortal.tsx # Camera/file/manual QR lookup, member attendance checklist, searchable present table, PDF export
            ├── JudgePortal.tsx     # Assigned-room/team cards, criteria scoring modal with live total and remarks
            └── AdminPortal.tsx     # 7-tab Admin Control Room (`Overview`, `Teams & QRs`, `Rooms`, `Attendance`, `Judges & Marks`, `Certificates`, `Volunteers`)
```

---

## 5. Component Hierarchy

```text
App (MotionConfig[reducedMotion="user"])
└── ThemeProvider
    └── AuthProvider
        └── InnovnexusApp
            ├── [Unauthenticated]
            │   ├── LandingPage
            │   │   ├── Sticky Nav + Mobile Nav Drawer + ThemeSwitcher
            │   │   ├── Hero + Suspense(HeroScene3D | HeroFallbackVisual)
            │   │   ├── Dynamic Statistics + About (Expo Photography)
            │   │   └── Choose Your Portal + How It Works + Organizers + CTA + Footer
            │   └── AuthModal -> Modal (focus-trapped, role="dialog")
            └── [Authenticated]
                └── Suspense -> WorkspaceShell (lazy-loaded)
                    ├── [role !== 'admin']
                    │   ├── Header + ThemeSwitcher + Sign Out
                    │   ├── StudentPortal (Modal, QRImage, SkeletonRows)
                    │   ├── VolunteerPortal (Html5Qrcode, SkeletonRows)
                    │   └── JudgePortal (Modal, SkeletonRows)
                    └── [role === 'admin']
                        ├── Desktop Sidebar + Mobile Motion Drawer (ThemeSwitcher)
                        └── AdminPortal (activeTab)
                            ├── AdminOverviewTab (Recharts BarChart)
                            ├── AdminTeamsTab (Modal, QRImage, EmptyState)
                            ├── AdminRoomsTab (Modal)
                            ├── AdminAttendanceTab
                            ├── AdminJudgesTab (Modal)
                            ├── AdminCertificatesTab
                            └── AdminVolunteersTab (Modal)
                    └── Toast
```

---

## 6. Page & Portal Structure (No URL Router)

View state is purely React state:
- **`LandingPage` (`!user`)**: Immediate LCP-first render (no blocking splash screen). Single scrollable page with sticky 3-zone header, active section scroll-spy (`#top`, `#about`, `#portals`, `#how-it-works`), slide-out mobile nav drawer, integrated event info, 5-metric expo statistics with count-up and API error/retry state, editorial About section with lazy-loaded expo photography, 4-role Portal selection with preview duplicate-click guards, 5-step How It Works timeline, Organizers & Faculty Coordinators, Final CTA, and multi-column Footer.
- **`WorkspaceShell` (`user !== null`, lazy-loaded via `React.lazy`)**:
  - **Student / Volunteer / Judge**: Single-page portal inside a top-bar + footer shell. No sidebar, no cross-role switcher.
  - **Admin**: 256px sticky desktop sidebar (`lg:block`) / slide-over drawer (`lg:hidden`) switching `AdminTab` state (`overview`, `teams`, `rooms`, `attendance`, `judges`, `certificates`, `volunteers`).

---

## 7. Feature Inventory

- **Public / Landing**: Live non-PII totals (`teams`, `students`, `rooms`, `judges`, `present`), 3D WebGL interactive sculpture, role showcase, faculty coordinator & event metadata, 4-theme switcher.
- **Authentication**: Email/password login, self-registration (`student`, `volunteer`, `judge` with room & organization), first-time/passcode-gated Admin Claim, optional `DEMO_MODE` one-click preview sessions for all 4 roles, in-memory token management, logout.
- **Student Portal**: Team summary & room location, Team QR display/PNG download, Individual member QR display/enlarge modal/PNG download, edit Team Name / Project Title / Description, gated Participation Certificate PDF download.
- **Volunteer Portal**: Live camera QR scan (`Html5Qrcode`), photo file QR scan (`scanFile`), manual Team Code / QR Token / Team Name / Student Code / Student QR lookup, per-member attendance toggle & bulk mark-present, searchable Marked Present table, landscape Attendance PDF export.
- **Judge Portal**: Scoped view of teams matching `assignedTeamIds` or `assignedRooms`, live score input per `EvaluationCriterion` with client + server validation, feedback remarks, create/update evaluation.
- **Admin Portal**:
  - *Overview*: 8 clickable KPIs, Recharts `BarChart` of department enrolled vs present students, room occupancy progress bars.
  - *Teams & QRs*: Searchable teams table, Add Team (1–8 members, leader radio), Edit Team (syncs dept/sec/subject/class to members), Delete Team (cascades members & evaluations), QR modal for team + all members, Excel template download, Excel bulk import, Excel full export, inline Certificate approval toggle.
  - *Rooms*: Create/delete rooms (deleting unassigns teams), assign/unassign teams with capacity check, auto-allocate (`department_wise` or `mixed` round-robin), Room Allocation PDF export.
  - *Attendance*: Toggle `Present Only` vs `All Students`, filter, manual present/absent toggle, Attendance PDF export.
  - *Judges & Marks*: Add Judge (with optional user password), assign rooms & specific team overrides, delete judge (profile only), Admin-only ranked scoreboard table, Marks Summary Excel export.
  - *Certificates*: Team release checklist cards, sample PDF download, bulk ZIP of all approved team/student PDFs, template customization (club, event, issuer, body text, base64 background image, up to 3–4 signatories with signature image uploads).
  - *Volunteers*: List volunteer user accounts and create new volunteer accounts.

---

## 8. Design System & Theme System

- **Typography (`index.html`, `src/index.css`)**:
  - Display (`h1..h5`): `Plus Jakarta Sans` (`--font-display`)
  - Body: `DM Sans` (`--font-sans`)
  - Monospace / KPIs / Codes: `JetBrains Mono` (`--font-mono`, `.tabular-nums`)
- **CSS Variables (`src/index.css`)**:
  - Full semantic palettes per theme: `--bg-canvas`, `--bg-canvas-subtle`, `--bg-surface`, `--bg-elevated`, `--bg-interactive`, `--bg-interactive-hover`, `--bg-interactive-active`, `--bg-input`, `--bg-header`, `--bg-hero-radial`, `--bg-backdrop`, `--bg-disabled`
  - Text & Border tokens: `--text-primary`, `--text-secondary`, `--text-muted`, `--text-subtle`, `--border-subtle`, `--border-default`, `--border-strong`, `--focus-ring`, `--ring-offset`
  - Semantic status tokens (`--status-success-*`, `--status-warning-*`, `--status-danger-*`, `--status-info-*`, `--status-neutral-*`)
  - Typography classes (`.type-hero`, `.type-page-title`, `.type-section-title`, `.type-card-title`, `.type-body`, `.type-body-sm`, `.type-caption`, `.type-label`, `.type-mono-id`, `.type-stat`), radius/shadow/z-index/motion tokens, and `.table-shell`/`.table-head`/`.table-row`.
- **Available Themes (`THEME_OPTIONS` in `src/shared/types.ts`)**:
  1. `midnight` (**Midnight Sky**): Swatch `#38BDF8`, Canvas `#070B14`, Secondary `#2563EB` (Default)
  2. `emerald` (**Obsidian Emerald**): Swatch `#34D399`, Canvas `#050F0D`, Secondary `#0D9488`
  3. `aurora` (**Indigo Aurora**): Swatch `#A78BFA`, Canvas `#080714`, Secondary `#6366F1`
  4. `amber` (**Solar Graphite**): Swatch `#FBBF24`, Canvas `#0F0B07`, Secondary `#EA580C`
- **Zero-Flicker Persistence**: `index.html` runs a synchronous pre-paint inline script to read `localStorage` (`innovnexus_theme`) and set `data-theme`, synchronized by `ThemeContext` via `useLayoutEffect`.
- **Theme Consistency**: Hardcoded Midnight colors removed across `LandingPage`, `ThemeContext`, `WorkspaceShell`, `VolunteerPortal`, `AdminPortal` (Recharts tooltip/grid/bars), and `pdfUtils.ts` (`parseHexRgb`).

---

## 9. Animation Architecture

- **Centralized Motion (`src/lib/motion.ts`)**: `EASE_STANDARD`, `EASE_EXIT`, `EASE_IN_OUT`, `EASE_REFINED`, `SPRING_SNAPPY`, `SPRING_SOFT`, `DURATION`, `STAGGER`, `VIEWPORT_ONCE`, `usePrefersReducedMotion()`, and reusable variants (`fadeIn`, `fadeInUp`, `fadeInDown`, `slideInRight`, `scaleIn`, `staggerContainer`, `staggerItem`, `sectionReveal`, `imageReveal`, `modalBackdrop`, `modalPanel`, `drawerPanel`, `drawerPanelRight`, `pageTransition`, `toastSlide`).
- **Global Accessibility**: `<MotionConfig reducedMotion="user">` wraps `App.tsx` + `@media (prefers-reduced-motion: reduce)` in `src/index.css` + dynamic `usePrefersReducedMotion()` in components and `HeroScene3D.tsx`.
- **Framer Motion & Micro-Interactions**:
  - `App.tsx`: `AnimatePresence` (`mode="wait"`) `pageTransition` between Landing and authenticated Workspace (`key="landing"` vs `key="workspace-${user.id}"`).
  - `LandingPage`: Coordinated hero stagger entrance (`staggerContainer` + `staggerItem` + `scaleIn`), active nav `layoutId` spring pill, scroll-triggered section & image reveals (`once: true`), progressive workflow connecting line (`scaleX`/`scaleY`), pointer-only CSS-var radial highlight on Portal cards (zero React state updates, disabled on touch/reduced-motion), and `AnimatedNumber` statistics.
  - `Primitives.tsx`: Tactile `Button` press feedback, spring `TabGroup` pill (`useId()`-scoped), `AnimatedNumber` delta interpolation, crisp `QRImage` fade-in, focus-trapped `Modal`, `ConfirmDialog`, and deduplicated `Toast` (`z-[60]`).
  - `WorkspaceShell` & Portals: Scoped sidebar active indicator (`admin-nav-active-${scope}`), smooth Admin tab transitions, `AnimatedNumber` KPIs/scores/attendance counts, Recharts `<Bar isAnimationActive={!reducedMotion}>`, Volunteer scanner live indicator outside viewfinder, duplicate-submission locks, and `AuthModal` password visibility toggle.
- **Theme Transitions**: Scoped CSS `background-color`/`border-color`/`color` transitions on `.theme-canvas`, `.theme-canvas-subtle`, `.theme-surface`, `.theme-header`, and `.theme-accent-btn` (avoiding `startViewTransition` frame-capture click drops during rapid switching).
- **Three.js (`HeroScene3D.tsx`)**:
  - Lazy-loaded via `React.lazy` with `HeroFallbackVisual.tsx` SVG fallback during load or when WebGL fails (`onUnsupported`).
  - Pauses render loop automatically when scrolled out of viewport (`IntersectionObserver`) or when tab is hidden (`visibilitychange`), listens dynamically to `prefers-reduced-motion` changes, caps DPR & particle count on mobile (`<= 1.5` DPR, `28` stars), disables pointer parallax on coarse touch pointers, resets pointer on `mouseleave`/`blur`, uses `dt`-scaled theme color lerping, and disposes all GPU resources on unmount.

---

## 10. Responsive Design Conventions

- **Tailwind Breakpoints**: `sm` (640px), `md` (768px), `lg` (1024px).
- **Container Max-Width**: `max-w-7xl mx-auto` (`1280px`) across LandingPage, non-admin WorkspaceShell, and Admin main content.
- **Tables**: Wrapped in `overflow-x-auto` with `min-w-[920px]` (Teams), `min-w-[820px]` (Admin Attendance), `min-w-[760px]` (Judges & Marks) so narrow viewports scroll horizontally inside the card without breaking page width.
- **Phase 1 & 2 Fixes Applied**:
  - `overflow-x: clip` on `body` (preserving `position: sticky` on `LandingPage` header) and `scroll-mt-20` on anchor sections.
  - Fixed `375px` non-admin portal header truncation in `WorkspaceShell.tsx`, `whitespace-nowrap` room badges in `AdminPortal.tsx`, and aligned Judge registration fields in `AuthModal.tsx`.
  - Code-split `WorkspaceShell`, `HeroScene3D`, and `pdfUtils` (`QRImage` dynamic import), reducing initial JS bundle from ~2.83 MB to ~432 kB (`137 kB` gzipped).

---

## 11. Authentication Flow & Security Model

- **Session Storage**: Token stored strictly in module-level memory (`src/lib/api.ts`: `let authToken: string | null = null`). **No persistence across page reload** (`F5` logs user out).
- **Token Format (`server/auth.ts`)**: Custom HMAC-SHA256 signed `base64url(payload).base64url(sig)` with 12-hour TTL (`TOKEN_TTL_MS`).
- **Ephemeral Secret Warning**: If `SESSION_SECRET` env var is absent or `< 16` chars, `server/auth.ts` generates `crypto.randomBytes(32)` per server boot (restarting server invalidates tokens).
- **Password Hashing**: `crypto.scryptSync` with 16-byte random salt (`salt:hash`), verified via `crypto.timingSafeEqual`.
- **Admin Claim**:
  - If `ADMIN_PASSCODE` env var is set, `/api/auth/claim-admin` validates passcode with `timingSafeEqual` (allows creating admin accounts anytime with passcode).
  - If `ADMIN_PASSCODE` is unset, `/api/auth/claim-admin` works once until `db.meta.adminClaimed` becomes `true`.
- **Demo Mode**: Controlled by `DEMO_MODE !== 'false'`. `/api/auth/demo-session` issues real signed tokens for `usr_admin`, `usr_student`, `usr_volunteer`, `usr_judge`.

---

## 12. API Endpoint Reference (`server/routes/apiRoutes.ts`)

| Method & Path | Auth / Role | Purpose |
|---|---|---|
| `GET /api/public/overview` | Public | Non-PII event config and totals (`teams`, `students`, `rooms`, `judges`, `present`) |
| `GET /api/auth/status` | Public | `demoEnabled`, `adminClaimed`, `passcodeConfigured`, `rooms[]` |
| `GET /api/auth/me` | `requireAuth` | Returns `PublicUserSession` (note: unused by frontend on boot because token is in-memory) |
| `POST /api/auth/login` | Public | Email + password login -> `{ token, user }` |
| `POST /api/auth/register` | Public | Self-register `student`, `volunteer`, or `judge` -> `{ token, user }` |
| `POST /api/auth/claim-admin` | Public | Claim/create `admin` account -> `{ token, user }` |
| `POST /api/auth/demo-session` | Public (`DEMO_MODE`) | Instant preview login for `admin`/`student`/`volunteer`/`judge` -> `{ token, user }` |
| `GET /api/student/me` | `student`, `admin` | Own team, room, teammates, and `certificateSettings` (null unless `team.certificateApproved`) |
| `PATCH /api/student/team` | `student` | Update own `teamName`, `projectTitle`, `projectDescription` |
| `POST /api/volunteer/lookup-team` | `volunteer`, `admin` | Match by `team.qrToken`, `teamCode`, `teamName`, `member.qrToken`, or `studentCode` |
| `POST /api/volunteer/mark-attendance` | `volunteer`, `admin` | Set `present`, `markedAt`, `markedBy` for `studentIds[]` |
| `GET /api/volunteer/attendance-list` | `volunteer`, `admin` | Sorted list of present students with team & room metadata |
| `GET /api/judge/teams` | `judge` | Teams matching judge's `assignedTeamIds` or `assignedRooms`, criteria, and judge's own evaluations |
| `POST /api/judge/evaluations` | `judge` | Create/update evaluation for an assigned team; validates scores against `criteria` |
| `GET /api/admin/overview` | `admin` | Config, 10 KPI stats, department rollups, room occupancy stats |
| `GET /api/admin/teams` | `admin` | All teams with members, `presentCount`, `avgScore`, `evalCount` |
| `POST /api/admin/teams` | `admin` | Create team + 1–8 members (enforces unique student email & `studentCode`) |
| `PATCH /api/admin/teams/:id` | `admin` | Update team fields & sync `department`, `section`, `subject`, `className` to members |
| `POST /api/admin/teams/:id/certificate-toggle` | `admin` | Toggle `certificateApproved` & `certificateApprovedAt` |
| `DELETE /api/admin/teams/:id` | `admin` | Delete team + cascade-delete its `members` and `evaluations` |
| `POST /api/admin/teams/bulk-import` | `admin` | Group Excel rows by `teamName`, skip duplicate emails/USNs, create teams & members |
| `GET /api/admin/rooms` | `admin` | Rooms with assigned teams + `unassigned` teams |
| `POST /api/admin/rooms` | `admin` | Create room (`roomNo` unique uppercase) |
| `DELETE /api/admin/rooms/:id` | `admin` | Delete room & clear `roomNo` on its teams |
| `POST /api/admin/rooms/assign` | `admin` | Assign/unassign team to room (enforces `room.capacity`) |
| `POST /api/admin/rooms/auto-allocate` | `admin` | Auto-assign unassigned teams (`department_wise` or `mixed` round-robin) |
| `GET /api/admin/judges` | `admin` | All judges with `evalCount` + sorted `criteria` |
| `POST /api/admin/judges` | `admin` | Create judge profile + optional `users` login account |
| `PATCH /api/admin/judges/:id` | `admin` | Update `assignedRooms` & `assignedTeamIds` |
| `DELETE /api/admin/judges/:id` | `admin` | Delete judge profile (leaves `users` and `evaluations` intact) |
| `GET /api/admin/evaluations` | `admin` | All teams ranked by `avgScore`, with judge evaluation breakdowns |
| `GET /api/admin/volunteers` | `admin` | List volunteer user accounts |
| `POST /api/admin/volunteers` | `admin` | Create volunteer user account |
| `GET /api/admin/certificate-settings` | `admin` | Get `certificateSettings` |
| `POST /api/admin/certificate-settings` | `admin` | Update template text, base64 image background, and 1–4 signatories |

---

## 13. Database Structure & Data Flow (`ExpoDatabase` in `src/shared/types.ts`)

Stored in `data/innovnexus-store.json`:
- `config`: `ExpoConfig` (event metadata & coordinators)
- `users[]`: `User` (`id`, `email`, `passwordHash`, `role`, `fullName`, `phone`, `isDemo`, `isActive`, `createdAt`)
- `teams[]`: `Team` (`id`, `teamCode`, `teamName`, `projectTitle`, `projectDescription`, `department`, `section`, `subject`, `className`, `roomNo`, `leaderId`, `qrToken`, `certificateApproved`, `certificateApprovedAt`, `isSampleData`, `createdAt`)
- `members[]`: `TeamMember` (`id`, `teamId`, `studentCode`, `userId?`, `fullName`, `email`, `phone`, `department`, `section`, `subject`, `className`, `isLeader`, `qrToken`, `present`, `markedAt?`, `markedBy?`)
- `rooms[]`: `Room` (`id`, `roomNo`, `building`, `floor`, `capacity`)
- `judges[]`: `Judge` (`id`, `userId?`, `fullName`, `email`, `organization`, `specialization`, `assignedRooms[]`, `assignedTeamIds[]`, `avatarUrl?`)
- `criteria[]`: `EvaluationCriterion` (seeded with 5 × 20 marks = 100 total; **note: no admin CRUD UI/API exists to edit criteria yet**)
- `evaluations[]`: `Evaluation` (`id`, `teamId`, `judgeId`, `scores`, `totalScore`, `maxTotal`, `comments`, `updatedAt`)
- `certificateSettings`: `CertificateTemplateSettings`
- `meta`: `{ adminClaimed: boolean, version: 2 }`

### Cross-Portal Data Relationships & Business Rules
1. **Student <-> Team**: Linked via `TeamMember.userId` or email match (`buildPublicSession` & `/student/me`). Registering as student auto-links unlinked member by email.
2. **Student Edit -> All Portals**: Student's `PATCH /api/student/team` updates `team.teamName`, `projectTitle`, `projectDescription`, immediately visible to Volunteer, Judge, and Admin.
3. **Volunteer Attendance -> Student & Admin**: `mark-attendance` updates `TeamMember.present`, updating Student's `X/Y present` badge, Judge's `presentCount/memberCount`, LandingPage stats, and Admin Overview/Teams/Attendance.
4. **Admin Room Assignment -> Judge & Student**: Updating `team.roomNo` immediately changes Student's displayed room and determines which Judges see the team (via `judge.assignedRooms`).
5. **Admin Certificate Tick -> Student**: `StudentPortal` only receives `certificateSettings` and displays the download CTA when `team.certificateApproved === true`.

---

## 14. Environment Variables (Names Only — Never Expose Values)

From `.env.example` and server references:
- `PORT` (optional, defaults to `3000` in `server.ts`)
- `NODE_ENV` (`production` serves `dist/`; otherwise Vite middleware mode)
- `SESSION_SECRET` (optional in `server/auth.ts`; >= 16 chars recommended, else ephemeral random per restart)
- `ADMIN_PASSCODE` (optional server-side passcode for `/api/auth/claim-admin`)
- `DEMO_MODE` (`"false"` disables `/api/auth/demo-session` and preview UI; defaults enabled)
- `DISABLE_HMR` (used in `vite.config.ts`)
- `GEMINI_API_KEY`, `APP_URL` (listed in `.env.example`, currently unused in codebase)

---

## 15. Development, Build & Testing Procedures

- **Package Manager Note**: Repo contains `bun.lock`. With `npm`, `npm install` fails (`ERESOLVE` on `esbuild@^0.25.0` vs `vite@8.4.5`), and `--legacy-peer-deps` skips `react-is` (which `recharts` requires as a peer dependency).
- **Commands (`package.json`)**:
  - `npm run dev` / `npm start`: Starts Express + Vite dev server via `tsx server.ts`
  - `npm run lint`: Runs `tsc --noEmit`
  - `npm run build`: Runs `vite build` (outputs to `dist/` and copies `src/assets` to `dist/src/assets`)
  - `npm run preview`: Runs `vite preview`
  - `npm run clean`: `rm -rf dist server.js` (note: `rm -rf` is POSIX, fails in PowerShell 5.1)
- **Automated Tests**: None exist in the repository.

---

## 16. Known Issues, Limitations & Regression Risks

1. **Missing `react-is` in `package.json` & `esbuild` peer conflict**: Breaks `npm install`, `vite build`, and Vite dev boot under npm unless `react-is` is present.
2. **Large monolithic `AdminPortal.tsx` (~2,400 lines)**: All 7 Admin tabs live in one file (now lazy-loaded via `WorkspaceShell`, though still large internally).
3. **In-memory auth token & ephemeral `SESSION_SECRET`**: Refreshing the browser logs out every user; restarting the server invalidates tokens if `SESSION_SECRET` is unset.
4. **No file-level concurrency lock / scalability limit**: `data/innovnexus-store.json` uses synchronous `readFileSync`/`writeFileSync` and `Array.find`/`filter` O(N) scans.
5. **Backend Security & Data Integrity Gaps (Out of Scope of Phase 1–2)**:
   - Deleting a Judge leaves `user` account (`role: 'judge'`) and `evaluations` intact; deleting a Team does not unlink/deactivate `users`.
   - `POST /api/admin/teams/bulk-import` generates non-opaque `INX-TEAM-${code}` tokens with random 3-digit `code` collisions possible (`Math.floor(200 + Math.random() * 799)`), whereas `POST /api/admin/teams` uses `generateOpaqueToken`.
   - Self-registration allows any user to register as `'judge'` with arbitrary `roomNo` (immediately granting score access to any team in that room without admin approval).
6. **Resolved in Phase 1–2**:
   - Fixed `overflow-x: hidden` breaking `sticky top-0`, mobile `375px` header overlap, hardcoded Midnight colors across themes, missing `ConfirmDialog` on Room/Judge deletes, raw HTML error forwarding in `apiFetch`, missing `Modal` focus-trap/ARIA, array-index member keys in `AdminTeamsTab`, and eager 2.83 MB root bundle.

---

## 17. Guidelines for Future Modifications

1. Before editing any module, inspect `src/shared/types.ts` and `server/routes/apiRoutes.ts` to preserve exact API contracts across all 4 portals.
2. Never add cross-role navigation to `Student`, `Volunteer`, or `Judge` portals — strict role isolation is a core requirement.
3. Never expose `certificateSettings` or download actions to Students when `team.certificateApproved` is `false`.
4. Test every UI change across all 4 themes (`midnight`, `emerald`, `aurora`, `amber`) using CSS variables (`var(--bg-canvas)`, `var(--bg-surface)`, `var(--accent)`, etc.) instead of hex/rgba literals.
5. Verify both `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`), plus live browser checks at mobile (`320px–414px`), tablet (`768px`), and desktop (`1024px–2560px`).
6. Keep `PROJECT_CONTEXT.md` updated when routes, types, components, or dependencies change.
