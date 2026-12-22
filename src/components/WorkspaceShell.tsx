import React, { useState } from 'react';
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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { ThemeSwitcher } from '../context/ThemeContext.tsx';
import { ROLE_LABELS } from '../shared/types.ts';
import { AdminPortal, type AdminTab } from './portals/AdminPortal.tsx';
import { StudentPortal } from './portals/StudentPortal.tsx';
import { VolunteerPortal } from './portals/VolunteerPortal.tsx';
import { JudgePortal } from './portals/JudgePortal.tsx';
import { Toast } from './ui/Primitives.tsx';

const ADMIN_NAV: Array<{ id: AdminTab; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'teams', label: 'Teams & QRs', icon: Users },
  { id: 'rooms', label: 'Rooms', icon: MapPin },
  { id: 'attendance', label: 'Attendance', icon: ScanLine },
  { id: 'judges', label: 'Judges & Marks', icon: ClipboardCheck },
  { id: 'certificates', label: 'Certificates', icon: Award },
  { id: 'volunteers', label: 'Volunteers', icon: UserCheck },
];

export const WorkspaceShell: React.FC = () => {
  const { user, logout } = useAuth();
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  if (!user) return null;

  const notify = (type: 'success' | 'error', message: string) => setToast({ type, message });

  // -------------------------------------------------------------------------
  // INDEPENDENT PORTALS (Student, Volunteer, Judge)
  // Strictly isolated — no role switcher, no other role navigation
  // -------------------------------------------------------------------------
  if (user.role !== 'admin') {
    return (
      <div className="min-h-screen theme-canvas text-slate-100 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-white/[0.08] theme-surface px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="text-lg font-bold tracking-tight text-white whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Innovnexus
            </span>
            <span className="hidden sm:inline-block text-slate-600">/</span>
            <span className="text-xs font-semibold theme-accent-text whitespace-nowrap">
              {ROLE_LABELS[user.role]} Portal
            </span>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            <ThemeSwitcher compact />
            <div className="hidden md:block text-right leading-tight">
              <p className="text-xs font-semibold text-white">{user.fullName}</p>
              <p className="text-[11px] text-slate-400">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.12] text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-7">
          {user.isDemo && (
            <div className="mb-5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
              Preview mode — displaying sample Project Expo records for the {ROLE_LABELS[user.role]} role.
            </div>
          )}

          {user.role === 'student' && <StudentPortal onToast={notify} />}
          {user.role === 'volunteer' && <VolunteerPortal onToast={notify} />}
          {user.role === 'judge' && <JudgePortal onToast={notify} />}
        </main>

        <footer className="border-t border-white/[0.06] py-4 px-6 text-center text-[11px] text-slate-500">
          Innovnexus · Innovedge Club Project Expo · Dr Denny Andrews &amp; Dr Bhavya
        </footer>

        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // ADMIN CONTROL ROOM (Full access to manage all Project Expo data)
  // -------------------------------------------------------------------------
  const activeNav = ADMIN_NAV.find((n) => n.id === adminTab) ?? ADMIN_NAV[0];

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
        <div>
          <p className="text-lg font-bold tracking-tight text-white" style={{ fontFamily: 'var(--font-display)' }}>
            Innovnexus
          </p>
          <p className="text-[10px] uppercase tracking-[0.16em] theme-accent-text">Innovedge Club</p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {ADMIN_NAV.map((item) => {
          const Icon = item.icon;
          const active = adminTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setAdminTab(item.id);
                setDrawerOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'theme-accent-soft border text-white'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-400">Theme</span>
          <ThemeSwitcher compact />
        </div>
        <div className="pt-2 border-t border-white/[0.06]">
          <p className="text-xs font-semibold text-white truncate">{user.fullName}</p>
          <p className="text-[11px] text-slate-500 truncate">Admin · {user.email}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-medium border border-white/[0.12] text-slate-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen theme-canvas text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 theme-surface border-r border-white/[0.08] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 bg-black/70"
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.2 }}
              className="relative z-10 w-64 max-w-[82vw] theme-surface h-full shadow-2xl"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-white/[0.08] theme-surface flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:bg-white/[0.08] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base font-semibold text-white">{activeNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user.isDemo && (
              <span className="hidden sm:inline-block text-[11px] px-2.5 py-1 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-200">
                Sample Data
              </span>
            )}
            <div className="lg:hidden">
              <ThemeSwitcher compact />
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          <AdminPortal activeTab={adminTab} onNavigate={setAdminTab} onToast={notify} />
        </main>
      </div>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
