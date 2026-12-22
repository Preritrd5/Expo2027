import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, GraduationCap, ScanLine, ClipboardCheck, Shield } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useTheme, ThemeSwitcher } from '../context/ThemeContext.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { HeroScene3D } from './HeroScene3D.tsx';
import type { UserRole } from '../shared/types.ts';

interface OverviewData {
  config: {
    title: string;
    clubName: string;
    tagline: string;
    coordinators: string[];
    eventDate: string;
    venue: string;
    description: string;
  };
  totals: {
    teams: number;
    students: number;
    rooms: number;
    judges: number;
    present: number;
  };
}

const ROLE_CARDS: Array<{
  role: UserRole;
  title: string;
  desc: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    role: 'student',
    title: 'Student',
    desc: 'View your team QR, teammates with individual QRs, room number, edit project title or team name, and download your certificate once released.',
    icon: GraduationCap,
  },
  {
    role: 'volunteer',
    title: 'Volunteer',
    desc: 'Scan or capture a photo of a team QR code, mark teammates present with full section and room details, and export the attendance list as PDF.',
    icon: ScanLine,
  },
  {
    role: 'judge',
    title: 'Judge',
    desc: 'Access only the teams and rooms allocated to you and submit manual project marks with feedback.',
    icon: ClipboardCheck,
  },
  {
    role: 'admin',
    title: 'Admin',
    desc: 'Manage teams, rooms, volunteers, judges, attendance, marks, and tick teams to release certificates.',
    icon: Shield,
  },
];

export const LandingPage: React.FC<{
  onOpenAuth: (defaultRole?: UserRole) => void;
  onQuickRole: (role: UserRole) => void;
}> = ({ onOpenAuth, onQuickRole }) => {
  const { option } = useTheme();
  const { status } = useAuth();
  const [overview, setOverview] = useState<OverviewData | null>(null);

  useEffect(() => {
    void apiFetch<OverviewData>('/api/public/overview')
      .then(setOverview)
      .catch(() => setOverview(null));
  }, []);

  return (
    <div className="min-h-screen theme-canvas text-slate-100">
      {/* Clean 3-zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08]" style={{ backgroundColor: 'rgba(6, 11, 22, 0.88)' }}>
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Innovnexus
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#roles" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Roles
            </a>
            <a href="#about" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              About
            </a>
            <ThemeSwitcher compact />
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth()}
            className="px-4 py-2 text-xs font-semibold rounded-lg theme-accent-btn transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </header>

      {/* Hero with interactive 3D sculpture */}
      <section id="top" className="relative overflow-hidden border-b border-white/[0.08]">
        <div className="absolute inset-0 bg-expo-grid opacity-50 pointer-events-none" />
        <div className="max-w-7xl mx-auto px-6 py-14 lg:py-20 relative">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 space-y-5"
            >
              <p className="text-xs font-semibold tracking-wider uppercase theme-accent-text">
                {overview?.config.clubName || 'Innovedge Club'} · Project Expo
              </p>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.75rem] font-bold tracking-tight text-white leading-[1.06]">
                Innovnexus Project Expo
              </h1>

              <p className="text-base text-slate-300 leading-relaxed max-w-xl">
                Simple, real-time expo workspace for students, volunteers, judges, and administrators.
                Manage teams, QR check-in, room allocations, marks, and certificates in one place.
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenAuth('student')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg theme-accent-btn transition-colors cursor-pointer"
                >
                  Open Portal
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#roles"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg border border-white/[0.15] text-slate-100 hover:bg-white/[0.06] transition-colors"
                >
                  Choose Your Role
                </a>
              </div>

              <div className="pt-4 md:hidden flex items-center gap-3">
                <span className="text-xs text-slate-400">Theme:</span>
                <ThemeSwitcher />
              </div>
            </motion.div>

            {/* 3D Animated Viewport */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 relative rounded-2xl overflow-hidden theme-surface"
              style={{
                background: 'radial-gradient(circle at 50% 48%, var(--accent-soft), rgba(6,11,22,0.92) 72%)',
              }}
            >
              <HeroScene3D accentHex={option.accentHex} secondaryHex={option.secondaryHex} />
            </motion.div>
          </div>

          {/* Real-time snapshot stats */}
          <div className="mt-12 pt-8 border-t border-white/[0.08] grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <p className="text-3xl font-mono font-semibold text-white tabular-nums">
                {overview?.totals.teams ?? 6}
              </p>
              <p className="text-xs text-slate-400 mt-1">Registered teams</p>
            </div>
            <div>
              <p className="text-3xl font-mono font-semibold text-white tabular-nums">
                {overview?.totals.students ?? 19}
              </p>
              <p className="text-xs text-slate-400 mt-1">Students enrolled</p>
            </div>
            <div>
              <p className="text-3xl font-mono font-semibold theme-accent-text tabular-nums">
                {overview?.totals.present ?? 11}
              </p>
              <p className="text-xs text-slate-400 mt-1">Marked present</p>
            </div>
            <div>
              <p className="text-3xl font-mono font-semibold text-white tabular-nums">
                {overview?.totals.rooms ?? 4}
              </p>
              <p className="text-xs text-slate-400 mt-1">Expo rooms ready</p>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Independent Role Cards */}
      <section id="roles" className="max-w-7xl mx-auto px-6 py-20">
        <div className="max-w-2xl mb-12">
          <p className="text-xs font-medium theme-accent-text mb-2">Independent Role Portals</p>
          <h2 className="text-3xl font-bold tracking-tight text-white">
            Select your role to enter
          </h2>
          <p className="text-sm text-slate-400 mt-2">
            Each role operates independently. Only the Admin has full access to manage and view every team, room, judge, and certificate.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {ROLE_CARDS.map((card, idx) => {
            const Icon = card.icon;
            return (
              <motion.div
                key={card.role}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ delay: idx * 0.06, duration: 0.35 }}
                whileHover={{ y: -4 }}
                className="rounded-xl theme-surface p-6 flex flex-col justify-between gap-6 transition-colors hover:border-white/[0.22]"
              >
                <div>
                  <div className="w-10 h-10 rounded-lg theme-accent-soft border flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-semibold text-white">{card.title}</h3>
                  <p className="text-sm text-slate-400 mt-2 leading-relaxed">{card.desc}</p>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth(card.role)}
                    className="w-full py-2 px-3 rounded-lg text-xs font-semibold theme-accent-btn transition-colors cursor-pointer"
                  >
                    Sign In as {card.title}
                  </button>
                  {status.demoEnabled && (
                    <button
                      type="button"
                      onClick={() => onQuickRole(card.role)}
                      className="w-full py-1.5 px-3 rounded-lg text-xs font-medium text-slate-300 border border-white/[0.1] hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      Try {card.title} Preview
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* About & Coordinators */}
      <section id="about" className="border-t border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-6 py-16 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="max-w-xl">
            <p className="text-xs font-medium theme-accent-text mb-1.5">Organized By</p>
            <h2 className="text-2xl font-bold text-white">Innovedge Club</h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              {overview?.config.description ||
                'Official project exhibition where student teams showcase live engineering prototypes before industry judges.'}
            </p>
            <p className="text-xs text-slate-500 mt-3">
              {overview?.config.eventDate || '2026-12-28'} · {overview?.config.venue || 'Innovation Atrium & Block C Labs'}
            </p>
          </div>

          <div className="rounded-xl theme-surface px-7 py-6 shrink-0 min-w-[260px]">
            <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 mb-3">
              Faculty Coordinators
            </p>
            <div className="space-y-2">
              <p className="text-base font-semibold text-white">Dr Denny Andrews</p>
              <p className="text-base font-semibold text-white">Dr Bhavya</p>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/[0.08] py-7">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>Innovnexus · Innovedge Club Project Expo</span>
          <div className="flex items-center gap-3">
            <span>Theme</span>
            <ThemeSwitcher compact />
          </div>
        </div>
      </footer>
    </div>
  );
};
