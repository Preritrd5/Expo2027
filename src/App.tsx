/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { Suspense, lazy, useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import {
  SuspenseProgressBridge,
  TopProgressBar,
  WorkspaceInitFallback,
} from './components/ui/loaders/index.ts';
import { pageTransition, usePrefersReducedMotion } from './lib/motion.ts';
import {
  getDashboardPath,
  getLoginPath,
  navigate,
  usePathname,
} from './lib/router.tsx';

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstError) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return await importer();
      } catch (retryError) {
        if (typeof window !== 'undefined') {
          const reloadKey = 'innovnexus_chunk_reload';
          const alreadyReloaded = window.sessionStorage.getItem(reloadKey);
          if (!alreadyReloaded) {
            window.sessionStorage.setItem(reloadKey, String(Date.now()));
            window.location.reload();
          }
        }
        throw retryError ?? firstError;
      }
    }
  });
}

const AuthSelectionPage = lazyWithRetry(() => import('./pages/auth/AuthSelectionPage.tsx'));
const StudentLoginPage = lazyWithRetry(() => import('./pages/auth/StudentLoginPage.tsx'));
const StudentSignupPage = lazyWithRetry(() => import('./pages/auth/StudentSignupPage.tsx'));
const VolunteerLoginPage = lazyWithRetry(() => import('./pages/auth/VolunteerLoginPage.tsx'));
const VolunteerSignupPage = lazyWithRetry(() => import('./pages/auth/VolunteerSignupPage.tsx'));
const JudgeLoginPage = lazyWithRetry(() => import('./pages/auth/JudgeLoginPage.tsx'));
const JudgeSignupPage = lazyWithRetry(() => import('./pages/auth/JudgeSignupPage.tsx'));
const AdminLoginPage = lazyWithRetry(() => import('./pages/auth/AdminLoginPage.tsx'));
const VerifyEmailPage = lazyWithRetry(() => import('./pages/auth/VerifyEmailPage.tsx'));
const ActivateAccountPage = lazyWithRetry(() => import('./pages/auth/ActivateAccountPage.tsx'));
const ForgotPasswordPage = lazyWithRetry(() => import('./pages/auth/ForgotPasswordPage.tsx'));
const ResetPasswordPage = lazyWithRetry(() => import('./pages/auth/ResetPasswordPage.tsx'));
const WorkspaceShell = lazyWithRetry(() =>
  import('./components/WorkspaceShell.tsx').then((m) => ({ default: m.WorkspaceShell })),
);

const AUTH_ROUTES = new Set([
  '/auth',
  '/student/login',
  '/student/signup',
  '/volunteer/login',
  '/volunteer/signup',
  '/judge/login',
  '/judge/signup',
  '/admin/login',
  '/verify-email',
  '/activate-account',
  '/forgot-password',
  '/reset-password',
]);

const DASHBOARD_ROUTES = new Set([
  '/student/dashboard',
  '/volunteer/dashboard',
  '/judge/dashboard',
  '/admin/dashboard',
]);

function resolveUnauthRedirect(pathname: string): string | null {
  if (pathname === '/' || AUTH_ROUTES.has(pathname)) return null;
  if (pathname.startsWith('/admin')) return '/admin/login';
  if (pathname.startsWith('/student')) return '/student/login';
  if (pathname.startsWith('/volunteer')) return '/volunteer/login';
  if (pathname.startsWith('/judge')) return '/judge/login';
  return '/';
}

function InnovnexusApp() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (loading) return;

    if (!user) {
      const target = resolveUnauthRedirect(pathname);
      if (target) navigate(target, { replace: true });
      return;
    }

    const expectedDashboard = getDashboardPath(user.role);
    if (pathname === '/admin/login' && user.role !== 'admin') {
      // Non-admin visiting private admin login is denied and returned to their own workspace
      navigate(expectedDashboard, { replace: true });
      return;
    }

    if (pathname !== expectedDashboard) {
      navigate(expectedDashboard, { replace: true });
    }
  }, [user, loading, pathname]);

  if (loading && (DASHBOARD_ROUTES.has(pathname) || AUTH_ROUTES.has(pathname))) {
    return (
      <>
        <TopProgressBar />
        <WorkspaceInitFallback label="Verifying session..." />
      </>
    );
  }

  let viewKey = 'landing';
  let content: React.ReactNode = <LandingPage />;

  if (!loading && user) {
    viewKey = `workspace-${user.role}-${user.id}`;
    content = (
      <ErrorBoundary resetKey={viewKey}>
        <Suspense
          fallback={
            <SuspenseProgressBridge
              fallback={<WorkspaceInitFallback label="Initializing workspace..." />}
            />
          }
        >
          <WorkspaceShell />
        </Suspense>
      </ErrorBoundary>
    );
  } else if (AUTH_ROUTES.has(pathname)) {
    viewKey = `auth-${pathname}`;
    const AuthComponent =
      pathname === '/auth'
        ? AuthSelectionPage
        : pathname === '/student/login'
          ? StudentLoginPage
          : pathname === '/student/signup'
            ? StudentSignupPage
            : pathname === '/volunteer/login'
              ? VolunteerLoginPage
              : pathname === '/volunteer/signup'
                ? VolunteerSignupPage
                : pathname === '/judge/login'
                  ? JudgeLoginPage
                  : pathname === '/judge/signup'
                    ? JudgeSignupPage
                    : pathname === '/verify-email'
                      ? VerifyEmailPage
                      : pathname === '/activate-account'
                        ? ActivateAccountPage
                        : pathname === '/forgot-password'
                          ? ForgotPasswordPage
                          : pathname === '/reset-password'
                            ? ResetPasswordPage
                            : AdminLoginPage;

    content = (
      <ErrorBoundary
        resetKey={viewKey}
        fallback={
          <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6 text-center">
            <div className="space-y-3">
              <p className="text-[var(--text-heading)] font-semibold">
                Unable to load authentication view.
              </p>
              <div className="flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-5 py-2.5 rounded-xl bg-[#003080] hover:bg-[#0044B3] text-white text-sm font-medium cursor-pointer transition-colors"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={() => navigate(user ? getLoginPath(user.role) : '/', { replace: true })}
                  className="px-5 py-2.5 rounded-xl border border-[rgba(0,48,128,0.22)] bg-white hover:bg-[#EEF2F8] text-[#001D4D] text-sm font-medium cursor-pointer transition-colors"
                >
                  Return to Home
                </button>
              </div>
            </div>
          </div>
        }
      >
        <Suspense
          fallback={
            <SuspenseProgressBridge
              fallback={<WorkspaceInitFallback label="Preparing sign in..." />}
            />
          }
        >
          <AuthComponent />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <>
      <TopProgressBar />
      <AnimatePresence mode="wait">
        <motion.div
          key={viewKey}
          variants={reducedMotion ? undefined : pageTransition}
          initial={reducedMotion ? false : 'hidden'}
          animate="visible"
          exit={reducedMotion ? undefined : 'exit'}
        >
          {content}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <InnovnexusApp />
      </AuthProvider>
    </MotionConfig>
  );
}
