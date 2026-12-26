import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutDashboard,
  Users,
  MapPin,
  ScanLine,
  ClipboardCheck,
  Award,
  UserCheck,
  LogOut,
  Menu,
  X,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Command,
  Plus,
  Upload,
  UserPlus,
  ArrowRight,
  FolderKanban,
  QrCode,
  ClipboardList,
  FileEdit,
  CheckCircle2,
  UserCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { navigate, useNoIndexMeta, usePathname } from '../lib/router.tsx';
import { ROLE_LABELS, type UserRole } from '../shared/types.ts';
import type { AdminNavigationHint, AdminTab } from './portals/AdminPortal.tsx';
import type { JudgeTab } from './portals/JudgePortal.tsx';
import { getInitials } from './portals/portalUtils.ts';
import { ErrorBoundary } from './ui/ErrorBoundary.tsx';
import {
  Alert,
  Badge,
  BrandLogo,
  Button,
  Modal,
  SearchInput,
  Toast,
} from './ui/Primitives.tsx';
import {
  SuspenseProgressBridge,
  WorkspaceInitFallback,
} from './ui/loaders/index.ts';
import {
  DURATION,
  EASE_STANDARD,
  drawerPanel,
  modalBackdrop,
  usePrefersReducedMotion,
} from '../lib/motion.ts';

const AdminPortal = lazy(() =>
  import('./portals/AdminPortal.tsx').then((m) => ({ default: m.AdminPortal })),
);
const StudentPortal = lazy(() =>
  import('./portals/StudentPortal.tsx').then((m) => ({ default: m.StudentPortal })),
);
const VolunteerPortal = lazy(() =>
  import('./portals/VolunteerPortal.tsx').then((m) => ({ default: m.VolunteerPortal })),
);
const JudgePortal = lazy(() =>
  import('./portals/JudgePortal.tsx').then((m) => ({ default: m.JudgePortal })),
);

const ADMIN_NAV: Array<{
  id: AdminTab;
  label: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', description: 'Expo KPIs, attendance & readiness', icon: LayoutDashboard },
  { id: 'teams', label: 'Teams & QRs', description: 'Teams, students, Excel & passes', icon: Users },
  { id: 'rooms', label: 'Rooms', description: 'Expo halls & room placement', icon: MapPin },
  { id: 'attendance', label: 'Attendance', description: 'Desk logs & manual corrections', icon: ScanLine },
  { id: 'judges', label: 'Judges & Marks', description: 'Evaluators, coverage & rankings', icon: ClipboardCheck },
  { id: 'certificates', label: 'Certificates', description: 'Template designer & releases', icon: Award },
  { id: 'volunteers', label: 'Volunteers', description: 'Check-in desk accounts', icon: UserCheck },
];

const ROLE_SECTION_NAV: Record<
  Exclude<UserRole, 'admin'>,
  Array<{ id: string; label: string; icon: React.FC<{ className?: string }> }>
> = {
  student: [
    { id: 'stu-overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'stu-project', label: 'Project Details', icon: FolderKanban },
    { id: 'stu-members', label: 'Team Members', icon: Users },
    { id: 'stu-qr', label: 'Digital QR Passes', icon: QrCode },
    { id: 'stu-attendance', label: 'Attendance', icon: ScanLine },
    { id: 'stu-certificate', label: 'Certificates', icon: Award },
    { id: 'stu-profile', label: 'Profile', icon: UserCheck },
  ],
  volunteer: [
    { id: 'vol-overview', label: 'Attendance Overview', icon: LayoutDashboard },
    { id: 'vol-scanner', label: 'QR Scanner & Lookup', icon: ScanLine },
    { id: 'vol-records', label: 'Attendance Records', icon: ClipboardList },
  ],
  judge: [
    { id: 'jdg-overview', label: 'Judge Overview', icon: LayoutDashboard },
    { id: 'jdg-evaluate', label: 'Evaluate Teams', icon: ClipboardCheck },
    { id: 'jdg-drafts', label: 'Saved Drafts', icon: FileEdit },
    { id: 'jdg-completed', label: 'Completed Evaluations', icon: CheckCircle2 },
    { id: 'jdg-profile', label: 'Profile', icon: UserCircle },
  ],
};

const JUDGE_NAV_TO_TAB: Record<string, JudgeTab> = {
  'jdg-overview': 'overview',
  'jdg-evaluate': 'evaluate',
  'jdg-drafts': 'drafts',
  'jdg-completed': 'completed',
  'jdg-profile': 'profile',
};

const JUDGE_TAB_TO_PATH: Record<JudgeTab, string> = {
  overview: '/judge/dashboard',
  evaluate: '/judge/evaluate',
  drafts: '/judge/drafts',
  completed: '/judge/completed',
  profile: '/judge/profile',
};

function resolveJudgeTabFromPath(pathname: string): JudgeTab {
  if (pathname === '/judge/evaluate') return 'evaluate';
  if (pathname === '/judge/drafts') return 'drafts';
  if (pathname === '/judge/completed') return 'completed';
  if (pathname === '/judge/profile') return 'profile';
  return 'overview';
}

const SIDEBAR_STORAGE_KEY = 'innovnexus-sidebar-collapsed';

interface QuickJumpItem {
  id: string;
  label: string;
  group: 'Module' | 'Action';
  hint: AdminNavigationHint;
  icon: React.FC<{ className?: string }>;
}

const QUICK_JUMP_ITEMS: QuickJumpItem[] = [
  ...ADMIN_NAV.map((n) => ({
    id: `nav-${n.id}`,
    label: `Go to ${n.label}`,
    group: 'Module' as const,
    hint: { tab: n.id },
    icon: n.icon,
  })),
  {
    id: 'act-add-team',
    label: 'Register New Team',
    group: 'Action',
    hint: { tab: 'teams', openModal: 'add-team' },
    icon: Plus,
  },
  {
    id: 'act-import-excel',
    label: 'Import Teams from Excel',
    group: 'Action',
    hint: { tab: 'teams', openModal: 'import-excel' },
    icon: Upload,
  },
  {
    id: 'act-add-room',
    label: 'Add Expo Room',
    group: 'Action',
    hint: { tab: 'rooms', openModal: 'add-room' },
    icon: MapPin,
  },
  {
    id: 'act-add-judge',
    label: 'Add Judge Account',
    group: 'Action',
    hint: { tab: 'judges', openModal: 'add-judge' },
    icon: UserPlus,
  },
  {
    id: 'act-add-volunteer',
    label: 'Add Volunteer Account',
    group: 'Action',
    hint: { tab: 'volunteers', openModal: 'add-volunteer' },
    icon: UserPlus,
  },
];

let toastSeq = 1;

export const WorkspaceShell: React.FC = () => {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const reducedMotion = usePrefersReducedMotion();

  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [navigationHint, setNavigationHint] = useState<AdminNavigationHint | null>(null);
  const [judgeSelectedTeamId, setJudgeSelectedTeamId] = useState<string | null>(null);
  const [pendingJudgeTab, setPendingJudgeTab] = useState<JudgeTab | null>(null);
  const judgeLeaveGuardRef = useRef<((targetTab: JudgeTab) => boolean) | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useNoIndexMeta(user?.role === 'admin');

  const handleSignOut = () => {
    const exitTarget = user?.role ? `/${user.role}/login` : '/';
    void logout('local');
    navigate(exitTarget, { replace: true });
  };

  useEffect(() => {
    if (user && user.role !== 'admin') {
      setActiveSectionId(ROLE_SECTION_NAV[user.role][0]?.id ?? '');
    }
  }, [user?.role]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // ignore storage failure
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      drawerCloseRef.current?.focus();
    }, 10);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      drawerTriggerRef.current?.focus?.();
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (user?.role !== 'admin') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandQuery('');
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user?.role]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  const roleNavItems = useMemo(() => {
    if (!user) return [];
    if (user.role === 'admin') {
      return ADMIN_NAV.map((n) => ({ id: n.id, label: n.label, icon: n.icon }));
    }
    return ROLE_SECTION_NAV[user.role];
  }, [user]);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ id: toastSeq++, type, message });
  }, []);
  const clearNavigationHint = useCallback(() => setNavigationHint(null), []);
  const dismissToast = useCallback(() => setToast(null), []);
  const navigateAdmin = useCallback((tab: AdminTab, hint?: AdminNavigationHint) => {
    setAdminTab(tab);
    setNavigationHint(hint ?? null);
    setDrawerOpen(false);
    setCommandOpen(false);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const judgeTab = useMemo(() => resolveJudgeTabFromPath(pathname), [pathname]);

  const navigateJudge = useCallback((tab: JudgeTab, teamId?: string | null) => {
    if (judgeTab !== tab && judgeLeaveGuardRef.current && !judgeLeaveGuardRef.current(tab)) {
      setDrawerOpen(false);
      return;
    }
    if (teamId !== undefined) {
      setJudgeSelectedTeamId(teamId);
    }
    setPendingJudgeTab(null);
    setDrawerOpen(false);
    const targetPath = JUDGE_TAB_TO_PATH[tab];
    if (window.location.pathname !== targetPath) {
      navigate(targetPath);
    }
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [judgeTab]);

  const forceNavigateJudge = useCallback((tab: JudgeTab, teamId?: string | null) => {
    if (teamId !== undefined) {
      setJudgeSelectedTeamId(teamId);
    }
    setPendingJudgeTab(null);
    setDrawerOpen(false);
    const targetPath = JUDGE_TAB_TO_PATH[tab];
    if (window.location.pathname !== targetPath) {
      navigate(targetPath);
    }
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const registerJudgeLeaveGuard = useCallback(
    (guard: ((targetTab: JudgeTab) => boolean) | null) => {
      judgeLeaveGuardRef.current = guard;
    },
    [],
  );

  if (!user) return null;

  const userInitials = getInitials(user.fullName);
  const portalLabel =
    user.role === 'admin' ? 'Admin Workspace' : `${ROLE_LABELS[user.role]} Portal`;
  const activeNavId =
    user.role === 'admin'
      ? adminTab
      : user.role === 'judge'
        ? `jdg-${judgeTab}`
        : activeSectionId;
  const activeNavLabel =
    roleNavItems.find((n) => n.id === activeNavId)?.label ?? portalLabel;

  const handleNavSelect = (id: string) => {
    if (user.role === 'admin') {
      navigateAdmin(id as AdminTab);
      return;
    }
    if (user.role === 'judge') {
      const targetTab = JUDGE_NAV_TO_TAB[id];
      if (targetTab) {
        if (judgeTab !== targetTab && judgeLeaveGuardRef.current && !judgeLeaveGuardRef.current(targetTab)) {
          setPendingJudgeTab(targetTab);
          setDrawerOpen(false);
          return;
        }
        navigateJudge(targetTab);
      }
      return;
    }
    setActiveSectionId(id);
    setDrawerOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    } else {
      scrollContainerRef.current?.scrollTo({
        top: 0,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  };

  const filteredQuickJump = QUICK_JUMP_ITEMS.filter((item) => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return true;
    return item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q);
  });

  const renderSidebarContent = (scope: 'desktop' | 'mobile', collapsed: boolean) => (
    <div className="flex flex-col h-full">
      {/* Brand Block */}
      <div
        className={`h-[84px] flex items-center border-b border-white/15 shrink-0 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-5'
        }`}
      >
        <BrandLogo
          size={collapsed ? 'sidebarCollapsed' : 'sidebar'}
          variant={collapsed ? 'mark' : 'lockup'}
          showWordmark={!collapsed}
          subtitle={collapsed ? undefined : portalLabel}
          priority
          alt="INNOVEDGE Club Logo"
        />
        {scope === 'mobile' && (
          <button
            ref={drawerCloseRef}
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-[var(--radius-sm)] text-[#CBD5E1] hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Navigation Group */}
      <div className={`flex-1 min-h-0 overflow-y-auto py-4 ${collapsed ? 'px-3' : 'px-3.5 sm:px-4'}`}>
        {!collapsed && (
          <p className="px-3 mb-2.5 text-[12px] font-bold uppercase tracking-[0.12em] text-[#94A3B8]">
            Navigation
          </p>
        )}
        <nav aria-label={`${portalLabel} navigation`} className="space-y-2">
          {roleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                aria-label={collapsed ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                onClick={() => handleNavSelect(item.id)}
                className={`sidebar-link ${
                  collapsed ? 'justify-center px-2' : ''
                }`}
              >
                <Icon
                  className={`w-[22px] h-[22px] shrink-0 transition-colors ${
                    active ? 'text-white' : 'text-[#CBD5E1]'
                  }`}
                  aria-hidden="true"
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Account & Outlined Gold Sign Out Footer */}
      <div className="p-4 border-t border-white/15 space-y-3 shrink-0">
        <div
          className={`sidebar-profile flex items-center ${
            collapsed ? 'justify-center p-2' : 'gap-3'
          }`}
        >
          <span
            aria-hidden="true"
            title={`${user.fullName} (${user.email})`}
            className="w-10 h-10 rounded-[10px] bg-[#FAD038] text-[#001D4D] flex items-center justify-center font-mono text-xs font-extrabold shrink-0"
          >
            {userInitials}
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-white truncate">
                {user.fullName}
              </p>
              <p className="text-[13px] text-[#94A3B8] truncate">
                {ROLE_LABELS[user.role]} · {user.email}
              </p>
            </div>
          )}
        </div>

        <Button
          variant="outline"
          size="md"
          onClick={handleSignOut}
          title={collapsed ? 'Sign Out' : undefined}
          aria-label="Sign Out"
          className="w-full min-h-[46px]"
        >
          <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          {!collapsed && <span>Sign Out</span>}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="portal-layout" data-collapsed={sidebarCollapsed ? 'true' : 'false'}>
      {/* Desktop Floating Curved Charcoal Sidebar (Stationary inside 100dvh shell) */}
      <div className="hidden lg:block min-w-0 h-full min-h-0">
        <aside className="app-sidebar dark-surface">
          {renderSidebarContent('desktop', sidebarCollapsed)}
        </aside>
      </div>

      {/* Mobile Navigation Drawer (Rounded exposed corners) */}
      <AnimatePresence>
        {drawerOpen && (
          <div
            className="fixed inset-0 lg:hidden flex"
            style={{ zIndex: 'var(--z-modal)' }}
            role="dialog"
            aria-modal="true"
            aria-label={`${portalLabel} navigation drawer`}
          >
            <motion.div
              variants={modalBackdrop}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 backdrop-blur-xs"
              style={{ backgroundColor: 'var(--bg-backdrop)' }}
            />
            <motion.aside
              variants={drawerPanel}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="relative z-10 w-[288px] max-w-[86vw] dark-surface bg-gradient-to-b from-[rgba(15,23,42,0.94)] to-[rgba(7,38,99,0.94)] backdrop-blur-xl border-r border-white/15 rounded-r-[32px] h-[100dvh] overflow-y-auto shadow-[var(--shadow-floating)]"
              style={{
                paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
              }}
            >
              {renderSidebarContent('mobile', false)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Column */}
      <div className="portal-main">
        {/* Floating Horizontal Capsule Portal Navbar (Stationary top flex-shrink: 0) */}
        <header
          className="shrink-0 relative"
          style={{ zIndex: 'var(--z-sticky)' }}
        >
          <div className="app-navbar dark-surface">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                ref={drawerTriggerRef}
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-white/10 border border-white/15 text-white hover:bg-white/20 cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="hidden lg:inline-flex min-w-[44px] min-h-[44px] items-center justify-center rounded-full bg-white/10 border border-white/15 text-[#CBD5E1] hover:text-[#FAD038] hover:bg-white/20 transition-colors cursor-pointer shrink-0"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="w-5 h-5" aria-hidden="true" />
                )}
              </button>

              <div className="min-w-0 flex items-center gap-2">
                <span className="hidden sm:inline text-sm font-semibold text-[#FAD038] shrink-0">
                  {portalLabel}
                </span>
                <span
                  className="hidden sm:inline text-sm text-[#94A3B8] shrink-0"
                  aria-hidden="true"
                >
                  /
                </span>
                <h1 className="text-[15px] sm:text-xl font-bold text-white truncate">
                  {activeNavLabel}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">

              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountOpen((v) => !v)}
                  aria-expanded={accountOpen}
                  aria-haspopup="menu"
                  aria-label={`Account menu for ${user.fullName}`}
                  className="min-h-[40px] sm:min-h-[44px] inline-flex items-center gap-2 pl-1.5 pr-2.5 sm:pr-3 py-1 rounded-full border border-white/15 bg-white/10 hover:bg-white/18 hover:border-[#FAD038]/60 transition-colors cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-full bg-[#FAD038] text-[#001D4D] flex items-center justify-center font-mono text-xs font-extrabold shrink-0"
                  >
                    {userInitials}
                  </span>
                  <span className="hidden xl:block text-[15px] font-semibold text-white max-w-[150px] truncate">
                    {user.fullName}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#CBD5E1] transition-transform duration-150 ${
                      accountOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                <AnimatePresence>
                  {accountOpen && (
                    <motion.div
                      role="menu"
                      aria-label="Account options"
                      initial={reducedMotion ? false : { opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={reducedMotion ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: DURATION.instant, ease: EASE_STANDARD }}
                      className="dark-surface absolute right-0 mt-3 w-72 rounded-[20px] bg-[rgba(12,20,38,0.95)] backdrop-blur-xl border border-white/15 p-4 space-y-3.5 z-50"
                      style={{ boxShadow: 'var(--shadow-floating)' }}
                    >
                      <div className="pb-3 border-b border-white/15 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[15px] font-semibold text-white truncate">
                            {user.fullName}
                          </p>
                          <Badge variant="accent">{ROLE_LABELS[user.role]}</Badge>
                        </div>
                        <p className="text-sm text-[#94A3B8] truncate">{user.email}</p>
                      </div>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAccountOpen(false);
                          handleSignOut();
                        }}
                        className="w-full justify-start"
                      >
                        <LogOut className="w-4 h-4" aria-hidden="true" />
                        Sign Out
                      </Button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>

        <div ref={scrollContainerRef} className="portal-scroll-area">
          <main className="portal-content max-w-[1600px] w-full mx-auto admin-container px-1 sm:px-2 lg:px-4 pt-1 pb-2">
            {user.isDemo && user.role !== 'admin' && (
              <Alert variant="warning">
                Demo session active ({ROLE_LABELS[user.role]}) — showing shared workspace preview.
              </Alert>
            )}

            {user.role === 'admin' ? (
              <motion.div
                key={adminTab}
                initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: DURATION.button, ease: EASE_STANDARD }}
              >
                <ErrorBoundary>
                  <Suspense
                    fallback={
                      <SuspenseProgressBridge
                        fallback={<WorkspaceInitFallback label="Loading admin module..." />}
                      />
                    }
                  >
                    <AdminPortal
                      activeTab={adminTab}
                      navigationHint={navigationHint}
                      onClearHint={clearNavigationHint}
                      onNavigate={navigateAdmin}
                      onToast={notify}
                    />
                  </Suspense>
                </ErrorBoundary>
              </motion.div>
            ) : (
              <ErrorBoundary>
                <Suspense
                  fallback={
                    <SuspenseProgressBridge
                      fallback={<WorkspaceInitFallback label="Loading your workspace..." />}
                    />
                  }
                >
                  {user.role === 'student' && <StudentPortal onToast={notify} />}
                  {user.role === 'volunteer' && <VolunteerPortal onToast={notify} />}
                  {user.role === 'judge' && (
                    <JudgePortal
                      activeTab={judgeTab}
                      requestedTeamId={judgeSelectedTeamId}
                      pendingNavigationTab={pendingJudgeTab}
                      onClearRequestedTeam={() => setJudgeSelectedTeamId(null)}
                      onClearPendingNavigation={() => setPendingJudgeTab(null)}
                      onNavigate={navigateJudge}
                      onForceNavigate={forceNavigateJudge}
                      onRegisterLeaveGuard={registerJudgeLeaveGuard}
                      onToast={notify}
                    />
                  )}
                </Suspense>
              </ErrorBoundary>
            )}
          </main>

          {/* Dark Charcoal Curved Portal Footer (scrolls cleanly with main content) */}
          <footer className="portal-footer dark-surface shrink-0">
            <span>
              Innovnexus · Innovedge Club Project Expo · Dr Denny Andrews &amp; Dr Bhavya
            </span>
          </footer>
        </div>
      </div>

      {/* Admin Quick Jump Command Palette */}
      {user.role === 'admin' && (
        <Modal
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          title="Admin Quick Jump"
          subtitle="Jump directly to any module or administrative workflow."
          maxWidth="max-w-lg"
        >
          <div className="space-y-4">
            <SearchInput
              value={commandQuery}
              onChange={setCommandQuery}
              placeholder="Filter modules or actions (e.g. teams, excel, room, judge)..."
              ariaLabel="Filter quick navigation actions"
            />
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {filteredQuickJump.length === 0 ? (
                <p className="type-body-sm py-6 text-center">No matching commands.</p>
              ) : (
                filteredQuickJump.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateAdmin(item.hint.tab, item.hint)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-default)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-interactive-hover)] text-left transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon className="w-[18px] h-[18px] theme-accent-text shrink-0" aria-hidden="true" />
                        <span className="text-[15px] font-medium text-[var(--text-heading)] truncate">
                          {item.label}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <Badge variant={item.group === 'Action' ? 'accent' : 'neutral'}>
                          {item.group}
                        </Badge>
                        <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </Modal>
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
};
