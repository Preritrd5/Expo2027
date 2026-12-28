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
  UserRound,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { RouterLink, navigate } from '../lib/router.tsx';
import { AnimatedNumber, BrandLogo, Button, Card } from './ui/Primitives.tsx';
import { LiquidRippleLayer, useLiquidRipple } from './ui/LiquidRipple.tsx';
import { WarmBackground } from './ui/WarmBackground.tsx';
import { ErrorBoundary } from './ui/ErrorBoundary.tsx';
import { ImagePlaceholder, Skeleton } from './ui/loaders/index.ts';
import {
  EASE_REFINED,
  EASE_STANDARD,
  SPRING_LIQUID,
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
import dennyPhoto from '../assets/images/faculty-denny-andrews.jpg';
// TODO: Replace null below once Dr. Bhavya's portrait photograph is added to src/assets/images/faculty-bhavya.jpg
const BHAVYA_PHOTO: string | null = null;

interface FacultyCoordinatorProfile {
  id: string;
  name: string;
  initials: string;
  designation: string;
  photo: string | null;
  objectPosition?: string;
}

const FACULTY_COORDINATORS: FacultyCoordinatorProfile[] = [
  {
    id: 'denny-andrews',
    name: 'Dr. Denny Andrews',
    initials: 'DA',
    designation: 'Faculty Coordinator',
    photo: dennyPhoto,
    objectPosition: '52% 15%',
  },
  {
    id: 'bhavya',
    name: 'Dr. Bhavya',
    initials: 'DB',
    designation: 'Faculty Coordinator',
    photo: BHAVYA_PHOTO,
  },
];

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
        className={`type-stat text-[34px] sm:text-[42px] leading-none ${accent ? 'text-[#FFD447]' : 'text-[#FFFFFF]'
          }`}
        aria-label={`${target ?? 0} ${label}`}
      >
        <AnimatedNumber value={target ?? 0} active={active} durationMs={650} />
      </p>
    )}
    <p className="text-[15px] font-medium text-[#B0BDD1] mt-2.5">{label}</p>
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
  const mobileToggleRipple = useLiquidRipple();
  const heroPrimaryRipple = useLiquidRipple();
  const heroSecondaryRipple = useLiquidRipple();
  const backToTopRipple = useLiquidRipple();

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
    setActiveSection(id);
    setMobileMenuOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const scrollToTop = () => {
    setActiveSection('top');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const clubName = overview?.config.clubName || 'Innovedge Club';
  const coordinators =
    overview?.config.coordinators && overview.config.coordinators.length > 0
      ? overview.config.coordinators
      : ['Dr Denny Andrews', 'Dr Bhavya'];

  return (
    <div className="min-h-screen theme-canvas flex flex-col relative">
      <WarmBackground variant="public" />
      {/* =====================================================================
          01. FLOATING CAPSULE NAVIGATION BAR (SOLID GRAPHITE SLATE)
         ===================================================================== */}
      <header
        className="sticky top-0 pt-3 sm:pt-4 lg:pt-5 px-3 sm:px-6 lg:px-10 pointer-events-none"
        style={{ zIndex: 'var(--z-header)' }}
      >
        <div
          className={`public-navbar slate-navbar dark-surface max-w-380 mx-auto pointer-events-auto transition-shadow duration-200 ${scrolled ? 'shadow-[0_14px_34px_rgba(20,36,66,0.22)]' : ''
            }`}
        >
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              scrollToTop();
            }}
            aria-label="Innovnexus — Organized by INNOVEDGE Club, scroll to top"
            className="min-w-0 justify-self-start rounded-xl"
          >
            <BrandLogo size="nav" priority alt="INNOVEDGE Club Logo" />
          </a>

          {/* Center Geometrically Centered Capsule Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-1.5 lg:gap-2.5 justify-self-center"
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
                  {active && (
                    <motion.span
                      layoutId="public-nav-pill"
                      transition={reducedMotion ? { duration: 0 } : SPRING_LIQUID}
                      className="absolute inset-0 rounded-full bg-[#2563EB] border border-[#4F83F0]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{link.label}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-4 h-0.5 rounded-full bg-[#FFD447] z-10"
                    />
                  )}
                </a>
              );
            })}
          </nav>

          {/* Right Single Primary Terracotta Sign In + Mobile Hamburger */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 justify-self-end">
            <Button
              size="md"
              variant="primary"
              onClick={() => navigate('/auth')}
              className="min-h-10! sm:min-h-12! px-3! min-[375px]:px-4! sm:px-6! text-[13.5px] min-[375px]:text-[14.5px] sm:text-[16px] font-semibold rounded-[14px]"
            >
              <span>Sign In</span>
              <ArrowRight className="hidden sm:inline-block w-4 h-4" aria-hidden="true" />
            </Button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              onPointerDown={mobileToggleRipple.onPointerDown}
              onKeyDown={mobileToggleRipple.onKeyDown}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              className="inx-liquid-btn lg:hidden min-w-10 min-h-10 flex items-center justify-center rounded-full border border-[#5E677C] bg-[#4E5668] text-white hover:bg-[#5A6378] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
            >
              <LiquidRippleLayer ripples={mobileToggleRipple.ripples} variant="icon" />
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
            className="fixed inset-0 lg:hidden flex justify-end"
            style={{ zIndex: 'var(--z-modal)' }}
          >
            <motion.div
              variants={modalBackdrop}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0"
              style={{ backgroundColor: 'var(--bg-backdrop)' }}
            />
            <motion.div
              ref={mobileMenuRef}
              variants={drawerPanelRight}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="relative z-10 w-80 max-w-[86vw] h-dvh navy-sidebar dark-surface rounded-l-4xl flex flex-col justify-between p-6 overflow-y-auto"
              style={{
                boxShadow: 'var(--shadow-lg)',
                paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
              }}
            >
              <div className="space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-[#32466A]">
                  <BrandLogo size="portal" priority alt="INNOVEDGE Club Logo" />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation menu"
                    className="min-w-10.5 min-h-10.5 flex items-center justify-center rounded-xl text-[#B0BDD1] hover:text-[#FFFFFF] hover:bg-[#2F466E] cursor-pointer"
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
                        className={`flex items-center justify-between min-h-12.5 px-4 rounded-[14px] text-base transition-colors ${active
                          ? 'bg-[#2563EB] text-[#FFFFFF] font-bold border border-[#4F83F0]'
                          : 'text-[#B0BDD1] font-medium hover:bg-[#2F466E] hover:text-[#FFD447]'
                          }`}
                      >
                        <span>{link.label}</span>
                        <ArrowRight className="w-4 h-4 opacity-80" aria-hidden="true" />
                      </a>
                    );
                  })}
                </nav>
              </div>

              <div className="pt-5 border-t border-white/15 text-xs text-[#B0BDD1]">
                {clubName} · Project Expo
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <main className="flex-1 relative z-10">
        {/* ===================================================================
            02. TWO-COLUMN WARM IVORY HERO + METALLIC TERRACOTTA INTERACTIVE SCENE
           =================================================================== */}
        <section
          id="top"
          className="relative overflow-hidden border-b border-(--border-subtle) scroll-mt-24"
        >
          <div aria-hidden="true" className="absolute inset-0 bg-expo-grid opacity-45 pointer-events-none" />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse 58% 54% at 74% 48%, rgba(133, 174, 219, 0.24), transparent 72%), radial-gradient(ellipse 38% 38% at 14% 22%, rgba(255, 255, 255, 0.45), transparent 70%)',
            }}
          />

          <div className="home-hero relative">
            {/* Left Content */}
            <motion.div
              variants={staggerContainer}
              initial={reducedMotion ? false : 'hidden'}
              animate="visible"
              className="hero-content space-y-5"
            >
              <motion.div variants={staggerItem} className="hero-brand-badge">
                <BrandLogo size="heroBadge" variant="mark" priority alt="" />
                <span className="text-[13px] sm:text-[14px] font-bold tracking-[0.09em] uppercase leading-none">
                  {clubName} Presents
                </span>
              </motion.div>

              <motion.div variants={staggerItem}>


                <h1 className="hero-title">
                  <span
                    className="
      relative inline-flex items-center
      rounded-full
      px-5 py-2 -ml-5
      border-2 border-[#A8BEDB]
      bg-linear-to-br from-white/50 via-white/15 to-blue-300/20
      text-[#2563EB]!
      backdrop-blur-2xl backdrop-saturate-150
      before:absolute before:inset-0.75
      before:rounded-full
      before:border before:border-white/80
      before:pointer-events-none
    "
                    style={{
                      fontSize: "inherit",
                      WebkitTextFillColor: "#2563EB",
                      boxShadow: `
        inset 0 2px 4px rgba(255,255,255,0.85),
        inset 0 -3px 6px rgba(37,99,235,0.12),
        0 6px 18px rgba(30,64,175,0.12),
        0 0 0 1px rgba(255,255,255,0.6)
      `,
                    }}
                  >
                    Innovnexus
                  </span>

                  <span className="hero-subtitle">
                    Project Expo
                  </span>
                </h1>

              </motion.div>

              <motion.p variants={staggerItem} className="hero-tagline">
                Where engineering ideas become working prototypes.
              </motion.p>

              <motion.p variants={staggerItem} className="hero-description">
                Discover student innovations, explore emerging technologies, and experience
                engineering projects brought to life—from QR check-in to live evaluation and
                verified certification.
              </motion.p>

              {/* Primary Terracotta & Frosted Ivory Glass CTAs */}
              <motion.div variants={staggerItem} className="pt-2 flex flex-wrap items-center gap-3.5">
                <RouterLink
                  to="/auth"
                  onPointerDown={heroPrimaryRipple.onPointerDown}
                  onKeyDown={heroPrimaryRipple.onKeyDown}
                  className="inx-liquid-btn group inline-flex items-center justify-center gap-2.5 min-h-12 sm:min-h-14 px-7 sm:px-8 py-3 text-base sm:text-[17px] font-bold rounded-(--radius-button) theme-accent-btn"
                >
                  <LiquidRippleLayer ripples={heroPrimaryRipple.ripples} variant="primary" />
                  <span>Get Started</span>
                  <ArrowRight
                    className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </RouterLink>
                <a
                  href="#about"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('about');
                  }}
                  onPointerDown={heroSecondaryRipple.onPointerDown}
                  onKeyDown={heroSecondaryRipple.onKeyDown}
                  className="inx-liquid-btn solid-button inline-flex items-center justify-center gap-2 min-h-12 sm:min-h-14 px-7 sm:px-8 py-3 text-base sm:text-[17px] font-semibold rounded-(--radius-button)"
                >
                  <LiquidRippleLayer ripples={heroSecondaryRipple.ripples} variant="secondary" />
                  About the Expo
                </a>
              </motion.div>
            </motion.div>

            {/* Right 3D Companion Robot with soft terracotta ambient aura & ground shadow */}
            <motion.div
              variants={scaleIn}
              initial={reducedMotion ? false : 'hidden'}
              animate="visible"
              className="hero-visual min-h-75 sm:min-h-100 lg:min-h-120"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-6 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle at 50% 48%, rgba(120, 169, 224, 0.26) 0%, rgba(216, 232, 250, 0.18) 45%, transparent 72%)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-4 sm:bottom-6 w-52 sm:w-64 h-6 rounded-full"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(16, 36, 66, 0.20) 0%, rgba(16, 36, 66, 0.06) 55%, transparent 80%)',
                }}
              />
              <div className="relative z-10 w-full max-w-115 h-75 sm:h-100 lg:h-120 flex items-center justify-center">
                <ErrorBoundary>
                  <Suspense fallback={<div className="w-full h-full" aria-hidden="true" />}>
                    <CompanionRobot screenTitle="NEXUS" />
                  </Suspense>
                </ErrorBoundary>
              </div>
            </motion.div>
          </div>
        </section>

        {/* ===================================================================
            03. HORIZONTAL EVENT INFORMATION BAR & 04. DYNAMIC STATS (DARK CARDS)
           =================================================================== */}
        <section
          aria-label="Event details and live expo statistics"
          className="border-b border-(--border-default) theme-canvas-secondary"
        >
          <div className="max-w-380 mx-auto px-3 sm:px-6 lg:px-10 py-8 sm:py-12 space-y-6">
            {/* Solid Navy Event Info Bar */}
            <dl className="navy-card navy-hero px-6 py-6 sm:px-8 sm:py-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x lg:divide-(--border-divider)">
              <div className="flex items-start gap-4 lg:pr-6">
                <span aria-hidden="true" className="navy-icon">
                  <Calendar className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#B0BDD1]">
                    Event Date
                  </dt>
                  <dd className="text-[17px] font-semibold text-[#FFFFFF] mt-0.5 wrap-break-word">
                    {overviewLoading
                      ? 'Loading schedule…'
                      : overview?.config.eventDate
                        ? formatEventDate(overview.config.eventDate)
                        : 'Schedule unavailable'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-4 lg:px-6">
                <span aria-hidden="true" className="navy-icon">
                  <MapPin className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#B0BDD1]">
                    Venue
                  </dt>
                  <dd className="text-[17px] font-semibold text-[#FFFFFF] mt-0.5 wrap-break-word">
                    {overview?.config.venue || (overviewLoading ? 'Loading venue…' : 'A-Block')}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-4 lg:px-6">
                <span aria-hidden="true" className="navy-icon">
                  <Compass className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#B0BDD1]">
                    Organizer
                  </dt>
                  <dd className="text-[17px] font-semibold text-[#FFFFFF] mt-0.5 wrap-break-word">
                    {clubName}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-4 lg:pl-6">
                <span aria-hidden="true" className="navy-icon">
                  <Award className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[#B0BDD1]">
                    Faculty Coordinators
                  </dt>
                  <dd className="text-[17px] font-semibold text-[#FFFFFF] mt-0.5 wrap-break-word">
                    {coordinators.join(' & ')}
                  </dd>
                </div>
              </div>
            </dl>

            {/* Solid Navy Live Metrics Container */}
            <div ref={statsRef} className="navy-card rounded-(--radius-card) px-6 py-6 sm:px-8 sm:py-7">
              {overviewError ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
                  <div>
                    <p className="text-base font-semibold text-[#FFFFFF]">
                      Expo metrics are temporarily unavailable.
                    </p>
                    <p className="text-sm text-[#B0BDD1] mt-0.5">
                      Could not retrieve current registration and room totals from the server.
                    </p>
                  </div>
                  <Button size="sm" variant="primary" onClick={() => void loadOverview()}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    Retry
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6 sm:gap-8 lg:divide-x lg:divide-(--border-divider)">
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
          className="max-w-380 mx-auto px-3 sm:px-6 lg:px-10 py-12 sm:py-16 scroll-mt-24"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <motion.div
              variants={sectionReveal}
              initial={reducedMotion ? false : 'hidden'}
              whileInView="visible"
              viewport={VIEWPORT_ONCE}
              className="lg:col-span-5 space-y-6"
            >
              <p className="text-sm font-bold tracking-widest uppercase theme-accent-text">
                About Innovnexus
              </p>
              <h2 className="type-section-display">
                Engineering Ideas.
                <span className="block font-editorial italic font-semibold text-(--accent) mt-1">
                  Real-World Impact.
                </span>
              </h2>
              <p className="type-body">
                {overview?.config.description ||
                  'Official project exhibition hosted by Innovedge Club where student teams present live engineering prototypes to industry judges.'}
              </p>

              <div className="pt-4 space-y-4 border-t border-(--border-divider)">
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
                      className="w-6 h-6 rounded-lg theme-accent-soft border flex items-center justify-center shrink-0 mt-0.5"
                      aria-hidden="true"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div>
                      <p className="text-base font-semibold text-(--text-heading)">{item.title}</p>
                      <p className="type-caption mt-0.5">{item.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Faculty Coordinator Profiles + Full-Width Exhibition Venue Card */}
            <motion.div
              variants={imageReveal}
              initial={reducedMotion ? false : 'hidden'}
              whileInView="visible"
              viewport={VIEWPORT_ONCE}
              className="lg:col-span-7 flex flex-col gap-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-stretch">
                {FACULTY_COORDINATORS.map((faculty) => (
                  <article
                    key={faculty.id}
                    className="group navy-card navy-interactive rounded-3xl! overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-4/3 w-full overflow-hidden bg-[#1E2E4A] border-b border-[#344B73]">
                      {faculty.photo ? (
                        <ImagePlaceholder
                          src={faculty.photo}
                          alt={`${faculty.name}, ${faculty.designation}, ${clubName}`}
                          wrapperClassName="relative w-full h-full overflow-hidden"
                          className={`w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:group-hover:scale-100 ${faculty.objectPosition ? 'object-[52%_14%]' : 'object-top'
                            }`}
                        />
                      ) : (
                        <div
                          role="img"
                          aria-label={`${faculty.name} portrait placeholder — add src/assets/images/faculty-bhavya.jpg`}
                          className="w-full h-full flex flex-col items-center justify-center gap-2.5 px-6 text-center bg-[#1B2B47] transition-transform duration-300 ease-out group-hover:scale-[1.02] motion-reduce:group-hover:scale-100"
                        >
                          <div className="w-20 h-20 rounded-full bg-[#263858] border-2 border-[#3C5682] flex items-center justify-center text-[#FFD447] shadow-[0_8px_20px_rgba(10,20,40,0.28)]">
                            <UserRound className="w-9 h-9" aria-hidden="true" />
                          </div>
                          <div className="space-y-1">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#263858] border border-[#3C5682] font-mono text-xs font-bold text-[#FFD447]">
                              {faculty.initials}
                            </span>
                            <p className="text-xs font-medium text-[#B0BDD1]">
                              Photo Pending Replacement
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="p-4 sm:p-5 bg-[#263858] flex-1 flex flex-col justify-center space-y-1">
                      <h3 className="text-lg font-bold text-[#FFFFFF] leading-snug">
                        {faculty.name}
                      </h3>
                      <p className="text-sm font-semibold text-[#FFD447]">
                        {faculty.designation}
                      </p>
                      <p className="text-sm text-[#B0BDD1]">
                        {clubName}
                      </p>
                    </div>
                  </article>
                ))}
              </div>

            </motion.div>
          </div>
        </section>

        {/* ===================================================================
            06. HOW IT WORKS
           =================================================================== */}
        <section
          id="how-it-works"
          className="border-t border-(--border-default) theme-canvas-secondary scroll-mt-24"
        >
          <div className="max-w-380 mx-auto px-3 sm:px-6 lg:px-10 py-12 sm:py-16">
            <div className="max-w-2xl mb-14 space-y-2">
              <p className="text-sm font-bold tracking-widest uppercase theme-accent-text">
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
                className="hidden lg:block absolute top-6 left-6 right-6 h-px bg-(--border-strong) origin-left"
              />
              <motion.div
                aria-hidden="true"
                initial={reducedMotion ? false : { scaleY: 0 }}
                whileInView={{ scaleY: 1 }}
                viewport={VIEWPORT_ONCE}
                transition={{ duration: 0.6, ease: EASE_REFINED }}
                className="lg:hidden absolute top-5 bottom-5 left-6 w-px bg-(--border-strong) origin-top"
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
                        className="absolute left-0 top-0 w-12 h-12 rounded-2xl bg-[#263858] border border-[#38517D] text-[#FFD447] flex items-center justify-center z-10 shadow-[0_6px_16px_rgba(20,36,66,0.16)]"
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
        <section className="border-t border-(--border-default)">
          <div className="max-w-380 mx-auto px-3 sm:px-6 lg:px-10 py-12 sm:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-5 flex flex-col sm:flex-row items-start sm:items-center gap-6">
                <BrandLogo
                  size="emblem"
                  variant="mark"
                  alt="INNOVEDGE — Innovation and Entrepreneurship Development Club Logo"
                />
                <div className="space-y-2 min-w-0">
                  <p className="text-sm font-bold tracking-widest uppercase theme-accent-text">
                    Organized By
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-(--text-heading)">
                    INNOVEDGE
                  </h2>
                  <p className="text-base font-semibold text-(--text-primary)">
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
                    <Card key={name} interactive padding="md" className="flex items-center gap-4">
                      <div aria-hidden="true" className="navy-icon font-mono text-base font-bold">
                        {initials}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-lg font-bold text-[#FFFFFF] truncate">
                          {name}
                        </p>
                        <p className="text-sm text-[#B0BDD1] mt-0.5">Faculty Coordinator · {clubName}</p>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            08. FINAL CALL TO ACTION
           =================================================================== */}
        <section className="border-t border-(--border-default) theme-canvas-secondary relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(ellipse 65% 80% at 50% 100%, rgba(133, 174, 219, 0.28), transparent 72%)',
            }}
          />
          <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-16 sm:pt-20 pb-24 sm:pb-28 text-center relative space-y-5">
            <h2 className="type-section-display">
              Ready for <span className="font-editorial italic text-(--accent)">Innovnexus</span>?
            </h2>
            <p className="type-body max-w-lg mx-auto">
              Sign in with your participant, volunteer, or judge role to begin.
            </p>
            <div className="pt-3 flex flex-wrap items-center justify-center gap-3.5">
              <RouterLink
                to="/auth"
                className="inline-flex items-center justify-center gap-2.5 min-h-13.5 px-8 py-3 text-base sm:text-[17px] font-bold rounded-(--radius-button) theme-accent-btn"
              >
                <span>Get Started</span>
                <ArrowRight className="w-5 h-5" aria-hidden="true" />
              </RouterLink>
            </div>
          </div>
        </section>
      </main>

      {/* =====================================================================
          09. SOLID NAVY FOOTER
         ===================================================================== */}
      <footer className="app-footer dark-surface -mt-8 relative z-10">
        <div className="footer-container">
          <div className="footer-grid">
            <div className="footer-brand-column">
              <div className="footer-brand">
                <BrandLogo size="footer" variant="mark" alt="INNOVEDGE Club Logo" />
                <div className="min-w-0">
                  <p className="footer-brand-title">Innovnexus</p>
                  <p className="footer-organizer">Organized by INNOVEDGE Club</p>
                  <p className="text-sm leading-snug text-[#B0BDD1] mt-1">
                    Innovation and Entrepreneurship Development Club
                  </p>
                </div>
              </div>
              <p className="footer-description">
                {overview?.config.description ||
                  'Official engineering project exhibition where student teams demonstrate working prototypes and compete for recognition.'}
              </p>
            </div>

            <div className="min-w-0">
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

            <div className="min-w-0 lg:max-w-[320px]">
              <p className="footer-heading">Event Information</p>
              <div className="space-y-3 text-[15.5px] text-[#B0BDD1]">
                <p className="flex items-start gap-2.5 m-0 leading-relaxed">
                  <Calendar className="w-4 h-4 text-[#FFD447] shrink-0 mt-1" aria-hidden="true" />
                  <span>{formatEventDate(overview?.config.eventDate)}</span>
                </p>
                {overview?.config.venue && (
                  <p className="flex items-start gap-2.5 m-0 leading-relaxed">
                    <MapPin className="w-4 h-4 text-[#FFD447] shrink-0 mt-1" aria-hidden="true" />
                    <span>{overview.config.venue}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={scrollToTop}
                onPointerDown={backToTopRipple.onPointerDown}
                onKeyDown={backToTopRipple.onKeyDown}
                className="inx-liquid-btn footer-back-to-top"
              >
                <LiquidRippleLayer ripples={backToTopRipple.ripples} variant="secondary" />
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
                <span>Back to top</span>
              </button>
            </div>
          </div>

          <div className="footer-bottom">


            <p className="m-0 flex flex-wrap items-center gap-3">
              <span>
                © {new Date().getFullYear()} Innovnexus
              </span>

              <span
                className="
      relative inline-flex items-center gap-1.5
      overflow-hidden rounded-full
      border border-white/35
      bg-linear-to-b from-white/25 via-white/12 to-white/5
      px-5 py-2
      text-sm font-semibold text-white
      backdrop-blur-2xl
      shadow-[inset_0_1px_1px_rgba(255,255,255,0.4),inset_0_-1px_2px_rgba(255,255,255,0.1),0_4px_12px_rgba(0,0,0,0.2)]
      transition-all duration-300
      hover:from-white/30 hover:border-white/50
    "
              >
                Built by
                <strong className="font-extrabold text-[#FFDE59]">
                  Team Nexus
                </strong>
                💛
              </span>
            </p>

            <p className="m-0">Faculty Coordinators: {coordinators.join(' & ')}</p>
          </div>
        </div>
      </footer>
    </div>
  );
};
