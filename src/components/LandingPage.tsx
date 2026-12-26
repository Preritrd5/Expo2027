import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUp,
  Award,
  Calendar,
  Check,
  Compass,
  Layers,
  MapPin,
  Menu,
  Presentation,
  RefreshCw,
  ScanLine,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { RouterLink, navigate } from '../lib/router.tsx';
import { AnimatedNumber, BrandLogo, Button } from './ui/Primitives.tsx';
import { ErrorBoundary } from './ui/ErrorBoundary.tsx';
import { ImagePlaceholder, Skeleton } from './ui/loaders/index.ts';
import {
  EASE_REFINED,
  EASE_STANDARD,
  VIEWPORT_ONCE,
  drawerPanelRight,
  imageReveal,
  modalBackdrop,
  scaleIn,
  sectionReveal,
  staggerContainer,
  staggerItem,
  usePrefersReducedMotion,
} from '../lib/motion.ts';
import expoHallImg from '../assets/images/hero_tech_expo_1797915112185.jpg';
import expoLabImg from '../assets/images/venue_auditorium_1797915111151.jpg';

const CompanionRobot = lazy(() => import('./motionuikit/ui/companion-robot.tsx'));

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

const NAV_LINKS = [
  { id: 'top', label: 'Home' },
  { id: 'about', label: 'About' },
  { id: 'how-it-works', label: 'How It Works' },
] as const;

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Join the Expo',
    desc: 'Access the platform using your assigned role or registered account.',
    icon: Compass,
  },
  {
    step: '02',
    title: 'Prepare Your Project',
    desc: 'Review team information, project details, QR codes, and assigned rooms.',
    icon: Layers,
  },
  {
    step: '03',
    title: 'Check In',
    desc: 'Volunteers verify participation through QR codes and attendance management.',
    icon: ScanLine,
  },
  {
    step: '04',
    title: 'Present and Evaluate',
    desc: 'Teams demonstrate their projects while judges evaluate and submit feedback.',
    icon: Presentation,
  },
  {
    step: '05',
    title: 'Receive Certificates',
    desc: 'Eligible participants access certificates after administrative release.',
    icon: Award,
  },
];

function formatEventDate(raw?: string): string {
  if (!raw) return 'Date to be announced';
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

const StatCell: React.FC<{
  label: string;
  target: number | null;
  loading: boolean;
  active: boolean;
  accent?: boolean;
}> = ({ label, target, loading, active, accent = false }) => (
  <div className="py-1 sm:py-0">
    {loading ? (
      <Skeleton className="h-10 w-20" rounded="xs" />
    ) : (
      <p
        className={`type-stat text-[34px] sm:text-[42px] leading-none ${
          accent ? 'text-[#FAD038]' : 'text-white'
        }`}
        aria-label={`${target ?? 0} ${label}`}
      >
        <AnimatedNumber value={target ?? 0} active={active} durationMs={650} />
      </p>
    )}
    <p className="text-[15px] font-medium text-[#CBD5E1] mt-2.5">{label}</p>
  </div>
);

export const LandingPage: React.FC = () => {
  const reducedMotion = usePrefersReducedMotion();

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState(false);

  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('top');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const statsRef = useRef<HTMLDivElement | null>(null);
  const [statsInView, setStatsInView] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(false);
    try {
      const data = await apiFetch<OverviewData>('/api/public/overview');
      setOverview(data);
    } catch {
      setOverview(null);
      setOverviewError(true);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 14);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const sectionIds = NAV_LINKS.map((l) => l.id);
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = statsRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setStatsInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setStatsInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => {
      mobileMenuRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const clubName = overview?.config.clubName || 'Innovedge Club';
  const coordinators =
    overview?.config.coordinators && overview.config.coordinators.length > 0
      ? overview.config.coordinators
      : ['Dr Denny Andrews', 'Dr Bhavya'];

  return (
    <div className="min-h-screen theme-canvas flex flex-col">
      {/* =====================================================================
          01. FLOATING CAPSULE NAVIGATION BAR (DARK CHARCOAL × GOLD)
         ===================================================================== */}
      <header
        className="sticky top-0 pt-2.5 sm:pt-5 lg:pt-6 px-2.5 sm:px-6 lg:px-8 pointer-events-none"
        style={{ zIndex: 'var(--z-header)' }}
      >
        <div
          className={`app-navbar dark-surface max-w-[1480px] mx-auto pointer-events-auto transition-shadow duration-200 ${
            scrolled ? 'shadow-[0_16px_44px_rgba(7,22,51,0.34)]' : ''
          }`}
        >
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              scrollToTop();
            }}
            aria-label="Innovnexus — Organized by INNOVEDGE Club, scroll to top"
            className="min-w-0 shrink rounded-[var(--radius-sm)]"
          >
            <BrandLogo size="nav" priority alt="INNOVEDGE Club Logo" />
          </a>

          {/* Center Capsule Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-5 lg:gap-9"
          >
            {NAV_LINKS.map((link) => {
              const active = activeSection === link.id;
              return (
                <a
                  key={link.id}
                  href={`#${link.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection(link.id);
                  }}
                  aria-current={active ? 'location' : undefined}
                  className="app-navbar-link"
                >
                  <span>{link.label}</span>
                </a>
              );
            })}
          </nav>

          {/* Right Single Primary Gold Sign In + Mobile Hamburger */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <Button
              size="md"
              variant="primary"
              onClick={() => navigate('/auth')}
              className="min-h-[40px] sm:min-h-[46px] lg:min-h-[48px] px-3 sm:px-5 lg:px-6 text-[13.5px] sm:text-[15.5px] lg:text-[16px] rounded-[12px] sm:rounded-[14px]"
            >
              <span>Sign In</span>
              <ArrowRight className="hidden sm:inline-block w-4 h-4" aria-hidden="true" />
            </Button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="fixed inset-0 md:hidden flex justify-end"
            style={{ zIndex: 'var(--z-modal)' }}
          >
            <motion.div
              variants={modalBackdrop}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 backdrop-blur-xs"
              style={{ backgroundColor: 'var(--bg-backdrop)' }}
            />
            <motion.div
              ref={mobileMenuRef}
              variants={drawerPanelRight}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="relative z-10 w-80 max-w-[86vw] h-[100dvh] dark-surface bg-[rgba(12,20,38,0.92)] backdrop-blur-xl rounded-l-[28px] border-l border-white/15 flex flex-col justify-between p-6 overflow-y-auto"
              style={{
                boxShadow: 'var(--shadow-lg)',
                paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
              }}
            >
              <div className="space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-white/15">
                  <BrandLogo size="portal" priority alt="INNOVEDGE Club Logo" />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-[var(--radius-sm)] text-[#CBD5E1] hover:text-white hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <nav aria-label="Mobile sections" className="space-y-2">
                  {NAV_LINKS.map((link) => {
                    const active = activeSection === link.id;
                    return (
                      <a
                        key={link.id}
                        href={`#${link.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          scrollToSection(link.id);
                        }}
                        className={`flex items-center justify-between min-h-[50px] px-4 rounded-[14px] text-base transition-colors ${
                          active
                            ? 'bg-blue-600/90 text-white font-bold border border-blue-400/40 shadow-[0_0_15px_rgba(37,99,235,0.4)]'
                            : 'text-[#F1F5F9] font-medium hover:bg-white/10 hover:text-[#FAD038]'
                        }`}
                      >
                        <span>{link.label}</span>
                        <ArrowRight className="w-4 h-4 opacity-80" aria-hidden="true" />
                      </a>
                    );
                  })}
                </nav>
              </div>

              <div className="pt-5 border-t border-white/15 text-xs text-[#94A3B8]">
                {clubName} · Project Expo
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <main className="flex-1">
        {/* ===================================================================
            02. TWO-COLUMN CHAMPAGNE HERO + METALLIC GOLD 3D GYROSCOPE
           =================================================================== */}
        <section
          id="top"
          className="relative overflow-hidden border-b border-[var(--border-subtle)] scroll-mt-24"
        >
          <div aria-hidden="true" className="absolute inset-0 bg-expo-grid opacity-55 pointer-events-none" />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse 62% 58% at 74% 46%, rgba(37, 99, 235, 0.14), transparent 72%), radial-gradient(ellipse 40% 40% at 15% 20%, rgba(250, 208, 56, 0.1), transparent 70%)',
            }}
          />

          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 py-10 sm:py-14 lg:py-20 min-h-[calc(100svh-5.5rem)] flex items-center relative">
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left Content */}
              <motion.div
                variants={staggerContainer}
                initial={reducedMotion ? false : 'hidden'}
                animate="visible"
                className="lg:col-span-6 space-y-6"
              >
                <motion.div variants={staggerItem} className="inline-flex items-center gap-3">
                  <BrandLogo size="heroBadge" variant="mark" priority alt="" />
                  <span className="w-7 h-[2px] rounded-full bg-[var(--accent-metallic)]" aria-hidden="true" />
                  <span className="text-sm font-bold tracking-[0.12em] uppercase text-[var(--accent-deep)]">
                    {clubName} Presents
                  </span>
                </motion.div>

                <motion.div variants={staggerItem} className="space-y-1">
                  <h1 className="type-hero">
                    Innovnexus
                    <span className="block type-hero-secondary mt-1">
                      Project Expo
                    </span>
                  </h1>
                </motion.div>

                <motion.p
                  variants={staggerItem}
                  className="text-lg sm:text-xl font-semibold text-[var(--text-heading)] leading-snug max-w-xl"
                >
                  Where engineering ideas become working prototypes.
                </motion.p>

                <motion.p variants={staggerItem} className="type-body max-w-xl">
                  Discover student innovations, explore emerging technologies, and experience
                  engineering projects brought to life—from QR check-in to live evaluation and
                  verified certification.
                </motion.p>

                {/* Primary Gold & Secondary Charcoal CTAs */}
                <motion.div variants={staggerItem} className="pt-2 flex flex-wrap items-center gap-3.5">
                  <RouterLink
                    to="/auth"
                    className="inline-flex items-center justify-center gap-2.5 min-h-[54px] px-7 py-3 text-base sm:text-[17px] font-bold rounded-[var(--radius-button)] theme-accent-btn"
                  >
                    <span>Get Started</span>
                    <ArrowRight className="w-5 h-5" aria-hidden="true" />
                  </RouterLink>
                  <a
                    href="#about"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('about');
                    }}
                    className="inline-flex items-center justify-center gap-2 min-h-[54px] px-7 py-3 text-base sm:text-[17px] font-semibold rounded-[var(--radius-button)] bg-[var(--btn-secondary-bg)] border border-[var(--border-dark)] text-[var(--btn-secondary-text)] hover:bg-[var(--btn-secondary-hover)] active:scale-[0.985] transition-[background-color,transform] duration-150"
                  >
                    About the Expo
                  </a>
                </motion.div>
              </motion.div>

              {/* Right 3D Companion Robot */}
              <motion.div
                variants={scaleIn}
                initial={reducedMotion ? false : 'hidden'}
                animate="visible"
                className="lg:col-span-6 relative flex items-center justify-center min-h-[340px] sm:min-h-[440px] lg:min-h-[520px]"
              >
                <div className="w-full max-w-[440px] h-[340px] sm:h-[440px] lg:h-[520px] flex items-center justify-center">
                  <ErrorBoundary>
                    <Suspense fallback={<div className="w-full h-full" aria-hidden="true" />}>
                      <CompanionRobot screenTitle="NEXUS" />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            03. HORIZONTAL EVENT INFORMATION BAR & 04. DYNAMIC STATS (DARK CARDS)
           =================================================================== */}
        <section
          aria-label="Event details and live expo statistics"
          className="border-b border-[var(--border-default)] theme-canvas-secondary"
        >
          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 py-8 sm:py-12 space-y-6">
            {/* Frosted Deep-Navy Glass Event Info Bar */}
            <dl className="dark-surface dark-card px-6 py-6 sm:px-8 sm:py-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x lg:divide-white/15">
              <div className="flex items-start gap-4 lg:pr-6">
                <span
                  aria-hidden="true"
                  className="w-11 h-11 rounded-[var(--radius-sm)] bg-[rgba(250,208,56,0.14)] border border-[rgba(250,208,56,0.34)] text-[#FAD038] flex items-center justify-center shrink-0"
                >
                  <Calendar className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
                    Event Date
                  </dt>
                  <dd className="text-[17px] font-semibold text-white mt-0.5 break-words">
                    {overviewLoading
                      ? 'Loading schedule…'
                      : overview?.config.eventDate
                        ? formatEventDate(overview.config.eventDate)
                        : 'Schedule unavailable'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-4 lg:px-6">
                <span
                  aria-hidden="true"
                  className="w-11 h-11 rounded-[var(--radius-sm)] bg-[rgba(250,208,56,0.14)] border border-[rgba(250,208,56,0.34)] text-[#FAD038] flex items-center justify-center shrink-0"
                >
                  <MapPin className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
                    Venue
                  </dt>
                  <dd className="text-[17px] font-semibold text-white mt-0.5 break-words">
                    {overview?.config.venue || (overviewLoading ? 'Loading venue…' : 'Campus Expo Venue')}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-4 lg:px-6">
                <span
                  aria-hidden="true"
                  className="w-11 h-11 rounded-[var(--radius-sm)] bg-[rgba(250,208,56,0.14)] border border-[rgba(250,208,56,0.34)] text-[#FAD038] flex items-center justify-center shrink-0"
                >
                  <Compass className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
                    Organizer
                  </dt>
                  <dd className="text-[17px] font-semibold text-white mt-0.5 break-words">
                    {clubName}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-4 lg:pl-6">
                <span
                  aria-hidden="true"
                  className="w-11 h-11 rounded-[var(--radius-sm)] bg-[rgba(250,208,56,0.14)] border border-[rgba(250,208,56,0.34)] text-[#FAD038] flex items-center justify-center shrink-0"
                >
                  <Award className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
                    Faculty Coordinators
                  </dt>
                  <dd className="text-[17px] font-semibold text-white mt-0.5 break-words">
                    {coordinators.join(' & ')}
                  </dd>
                </div>
              </div>
            </dl>

            {/* Frosted Deep-Navy Live Metrics Container */}
            <div ref={statsRef} className="dark-surface dark-card px-6 py-6 sm:px-8 sm:py-7">
              {overviewError ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
                  <div>
                    <p className="text-base font-semibold text-white">
                      Expo metrics are temporarily unavailable.
                    </p>
                    <p className="text-sm text-[#94A3B8] mt-0.5">
                      Could not retrieve current registration and room totals from the server.
                    </p>
                  </div>
                  <Button size="sm" variant="primary" onClick={() => void loadOverview()}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Retry
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6 sm:gap-8 lg:divide-x lg:divide-white/15">
                  <div className="lg:pr-6">
                    <StatCell
                      label="Registered Teams"
                      target={overview?.totals.teams ?? null}
                      loading={overviewLoading}
                      active={statsInView}
                    />
                  </div>
                  <div className="lg:px-6">
                    <StatCell
                      label="Participating Students"
                      target={overview?.totals.students ?? null}
                      loading={overviewLoading}
                      active={statsInView}
                    />
                  </div>
                  <div className="lg:px-6">
                    <StatCell
                      label="Students Checked In"
                      target={overview?.totals.present ?? null}
                      loading={overviewLoading}
                      active={statsInView}
                      accent
                    />
                  </div>
                  <div className="lg:px-6">
                    <StatCell
                      label="Expo Rooms"
                      target={overview?.totals.rooms ?? null}
                      loading={overviewLoading}
                      active={statsInView}
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 lg:pl-6">
                    <StatCell
                      label="Panel Judges"
                      target={overview?.totals.judges ?? null}
                      loading={overviewLoading}
                      active={statsInView}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ===================================================================
            05. ABOUT INNOVNEXUS (EDITORIAL SHOWCASE)
           =================================================================== */}
        <section
          id="about"
          className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 py-16 sm:py-24 lg:py-28 scroll-mt-24"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <motion.div
              variants={sectionReveal}
              initial={reducedMotion ? false : 'hidden'}
              whileInView="visible"
              viewport={VIEWPORT_ONCE}
              className="lg:col-span-5 space-y-6"
            >
              <p className="text-sm font-bold tracking-[0.1em] uppercase theme-accent-text">
                About Innovnexus
              </p>
              <h2 className="type-section-display">
                Engineering Ideas.
                <span className="block font-editorial italic font-semibold text-[var(--accent)] mt-1">
                  Real-World Impact.
                </span>
              </h2>
              <p className="type-body">
                {overview?.config.description ||
                  'Official project exhibition hosted by Innovedge Club where student teams present live engineering prototypes to industry judges.'}
              </p>

              <div className="pt-4 space-y-4 border-t border-[var(--border-divider)]">
                {[
                  {
                    title: 'Working Prototypes',
                    detail: 'Teams present practical software, embedded, and hardware solutions in live lab rooms.',
                  },
                  {
                    title: 'Structured Technical Evaluation',
                    detail: 'Judges review each allocated project across clear scoring criteria and written feedback.',
                  },
                  {
                    title: 'Verified Participation',
                    detail: 'QR-backed attendance and admin-approved certificates keep records accurate end to end.',
                  },
                ].map((item) => (
                  <div key={item.title} className="flex items-start gap-3.5 pt-1">
                    <span
                      className="w-6 h-6 rounded-[var(--radius-xs)] theme-accent-soft border flex items-center justify-center shrink-0 mt-0.5"
                      aria-hidden="true"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div>
                      <p className="text-base font-semibold text-[var(--text-heading)]">{item.title}</p>
                      <p className="type-caption mt-0.5">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Editorial Photography Showcase + Dark Charcoal Venue Card */}
            <motion.div
              variants={imageReveal}
              initial={reducedMotion ? false : 'hidden'}
              whileInView="visible"
              viewport={VIEWPORT_ONCE}
              className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-12 gap-5 items-stretch"
            >
              <div className="sm:col-span-7 rounded-[var(--radius-card)] overflow-hidden border border-[rgba(0,48,128,0.16)] bg-[#0F1930] shadow-[var(--shadow-card)]">
                <div className="aspect-[16/11] sm:h-full w-full overflow-hidden">
                  <ImagePlaceholder
                    src={expoHallImg}
                    alt="Student engineering teams presenting prototypes at exhibition booths inside the main atrium"
                  />
                </div>
              </div>
              <div className="sm:col-span-5 flex flex-col gap-5">
                <div className="rounded-[var(--radius-card)] overflow-hidden border border-[rgba(0,48,128,0.16)] bg-[#0F1930] shadow-[var(--shadow-card)] flex-1">
                  <div className="aspect-[16/10] sm:h-full w-full overflow-hidden">
                    <ImagePlaceholder
                      src={expoLabImg}
                      alt="Engineering project workstations and collaborative lab space prepared for demonstrations"
                    />
                  </div>
                </div>
                <div className="dark-surface dark-card p-5 sm:p-6 space-y-1.5">
                  <p className="text-[13px] uppercase tracking-[0.08em] text-[#FAD038] font-bold">
                    Exhibition Venue
                  </p>
                  <p className="text-lg font-bold text-white">
                    {overview?.config.venue || 'Innovation Atrium & Block C Labs'}
                  </p>
                  <p className="text-sm text-[#CBD5E1]">Hosted by {clubName}</p>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* ===================================================================
            06. HOW IT WORKS
           =================================================================== */}
        <section
          id="how-it-works"
          className="border-t border-[var(--border-default)] theme-canvas-secondary scroll-mt-24"
        >
          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 py-16 sm:py-24 lg:py-28">
            <div className="max-w-2xl mb-14 space-y-2">
              <p className="text-sm font-bold tracking-[0.1em] uppercase theme-accent-text">
                Expo Workflow
              </p>
              <h2 className="type-section-display">How It Works</h2>
              <p className="type-body mt-2">
                One connected process from registration and QR check-in to evaluation and verified
                certificates.
              </p>
            </div>

            <div className="relative">
              <motion.div
                aria-hidden="true"
                initial={reducedMotion ? false : { scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={VIEWPORT_ONCE}
                transition={{ duration: 0.6, ease: EASE_REFINED }}
                className="hidden lg:block absolute top-6 left-6 right-6 h-px bg-[var(--border-strong)] origin-left"
              />
              <motion.div
                aria-hidden="true"
                initial={reducedMotion ? false : { scaleY: 0 }}
                whileInView={{ scaleY: 1 }}
                viewport={VIEWPORT_ONCE}
                transition={{ duration: 0.6, ease: EASE_REFINED }}
                className="lg:hidden absolute top-5 bottom-5 left-6 w-px bg-[var(--border-strong)] origin-top"
              />

              <ol className="grid grid-cols-1 lg:grid-cols-5 gap-8 lg:gap-7 relative">
                {WORKFLOW_STEPS.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <motion.li
                      key={item.step}
                      initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.1 }}
                      transition={{ delay: idx * 0.06, duration: 0.32, ease: EASE_STANDARD }}
                      className="relative pl-16 lg:pl-0 lg:pt-16"
                    >
                      <div
                        className="absolute left-0 top-0 w-12 h-12 rounded-[var(--radius-md)] bg-gradient-to-br from-[#003080] to-[#0044B3] border border-blue-400/35 text-[#FAD038] flex items-center justify-center z-10 shadow-[0_6px_18px_rgba(0,48,128,0.28)]"
                        aria-hidden="true"
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <p className="type-mono-id theme-accent-text font-bold mb-1.5">{item.step}</p>
                      <h3 className="type-card-title">{item.title}</h3>
                      <p className="type-body-sm mt-2 leading-relaxed">{item.desc}</p>
                    </motion.li>
                  );
                })}
              </ol>
            </div>
          </div>
        </section>

        {/* ===================================================================
            07. ORGANIZERS AND FACULTY COORDINATORS
           =================================================================== */}
        <section className="border-t border-[var(--border-default)]">
          <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 py-16 sm:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-5 flex flex-col sm:flex-row items-start sm:items-center gap-6">
                <BrandLogo
                  size="emblem"
                  variant="mark"
                  alt="INNOVEDGE — Innovation and Entrepreneurship Development Club Logo"
                />
                <div className="space-y-2 min-w-0">
                  <p className="text-sm font-bold tracking-[0.1em] uppercase theme-accent-text">
                    Organized By
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-heading)]">
                    INNOVEDGE
                  </h2>
                  <p className="text-base font-semibold text-[var(--text-primary)]">
                    Innovation and Entrepreneurship Development Club
                  </p>
                  <p className="type-body-sm max-w-sm">
                    Academic and technical coordination for the {overview?.config.title || 'Innovnexus'}{' '}
                    Project Expo.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
                {coordinators.map((name) => {
                  const initials = name
                    .replace(/^Dr\.?\s+/i, '')
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase() ?? '')
                    .join('');
                  return (
                    <div
                      key={name}
                      className="dark-surface dark-card p-6 flex items-center gap-4"
                    >
                      <div
                        aria-hidden="true"
                        className="w-12 h-12 rounded-[var(--radius-md)] bg-[rgba(250,208,56,0.14)] border border-[rgba(250,208,56,0.34)] text-[#FAD038] flex items-center justify-center font-mono text-base font-bold shrink-0"
                      >
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-lg font-bold text-white truncate">
                          {name}
                        </p>
                        <p className="text-sm text-[#CBD5E1] mt-0.5">Faculty Coordinator · {clubName}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            08. FINAL CALL TO ACTION
           =================================================================== */}
        <section className="border-t border-[var(--border-default)] theme-canvas-secondary relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse 65% 80% at 50% 100%, rgba(37, 99, 235, 0.14), transparent 72%)',
            }}
          />
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 sm:py-22 text-center relative space-y-5">
            <h2 className="type-section-display">
              Ready for <span className="font-editorial italic text-[var(--accent)]">Innovnexus</span>?
            </h2>
            <p className="type-body max-w-lg mx-auto">
              Sign in with your participant, volunteer, or judge role to begin.
            </p>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3.5">
              <RouterLink
                to="/auth"
                className="inline-flex items-center justify-center gap-2.5 min-h-[54px] px-8 py-3 text-base sm:text-[17px] font-bold rounded-[var(--radius-button)] theme-accent-btn"
              >
                <span>Get Started</span>
                <ArrowRight className="w-5 h-5" aria-hidden="true" />
              </RouterLink>
            </div>
          </div>
        </section>
      </main>

      {/* =====================================================================
          09. DARK CHARCOAL CURVED FOOTER
         ===================================================================== */}
      <footer className="app-footer dark-surface mt-0">
        <div className="footer-container">
          <div className="footer-grid">
            <div className="footer-brand-column">
              <div className="footer-brand">
                <BrandLogo size="footer" variant="mark" alt="INNOVEDGE Club Logo" />
                <div className="min-w-0">
                  <p className="footer-brand-title">Innovnexus</p>
                  <p className="footer-organizer">Organized by INNOVEDGE Club</p>
                  <p className="text-sm text-[#94A3B8] mt-0.5">
                    Innovation and Entrepreneurship Development Club
                  </p>
                </div>
              </div>
              <p className="footer-description">
                {overview?.config.description ||
                  'Official engineering project exhibition where student teams demonstrate working prototypes and compete for recognition.'}
              </p>
            </div>

            <div>
              <p className="footer-heading">Quick Links</p>
              <ul className="footer-links">
                {NAV_LINKS.map((l) => (
                  <li key={l.id}>
                    <a
                      href={`#${l.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        scrollToSection(l.id);
                      }}
                      className="footer-link"
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="footer-heading">Event Information</p>
              <div className="space-y-3.5 text-[15.5px] text-[#CBD5E1]">
                <p className="flex items-start gap-2.5 m-0">
                  <Calendar className="w-4 h-4 text-[#FAD038] shrink-0 mt-1" aria-hidden="true" />
                  <span>{formatEventDate(overview?.config.eventDate)}</span>
                </p>
                {overview?.config.venue && (
                  <p className="flex items-start gap-2.5 m-0">
                    <MapPin className="w-4 h-4 text-[#FAD038] shrink-0 mt-1" aria-hidden="true" />
                    <span>{overview.config.venue}</span>
                  </p>
                )}
              </div>
              <button type="button" onClick={scrollToTop} className="footer-back-to-top">
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
                <span>Back to top</span>
              </button>
            </div>
          </div>

          <div className="footer-bottom">
            <p className="m-0">
              © {new Date().getFullYear()} Innovnexus · Organized by {clubName}
            </p>
            <p className="m-0">Faculty Coordinators: {coordinators.join(' & ')}</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
