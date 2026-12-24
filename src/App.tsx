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

const AuthSelectionPage = lazy(() => import('./pages/auth/AuthSelectionPage.tsx'));
const StudentLoginPage = lazy(() => import('./pages/auth/StudentLoginPage.tsx'));
const StudentSignupPage = lazy(() => import('./pages/auth/StudentSignupPage.tsx'));
const VolunteerLoginPage = lazy(() => import('./pages/auth/VolunteerLoginPage.tsx'));
const VolunteerSignupPage = lazy(() => import('./pages/auth/VolunteerSignupPage.tsx'));
const JudgeLoginPage = lazy(() => import('./pages/auth/JudgeLoginPage.tsx'));
const JudgeSignupPage = lazy(() => import('./pages/auth/JudgeSignupPage.tsx'));
const AdminLoginPage = lazy(() => import('./pages/auth/AdminLoginPage.tsx'));
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage.tsx'));
const ActivateAccountPage = lazy(() => import('./pages/auth/ActivateAccountPage.tsx'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage.tsx'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage.tsx'));
const WorkspaceShell = lazy(() =>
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
      <ErrorBoundary>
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
        fallback={
          <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-6 text-center">
            <div className="space-y-3">
              <p className="text-[var(--text-heading)] font-semibold">
                Unable to load authentication view.
              </p>
              <button
                type="button"
                onClick={() => navigate(user ? getLoginPath(user.role) : '/', { replace: true })}
                className="px-5 py-2.5 rounded-xl bg-[#241F19] text-[#FFFDF8] text-sm font-medium cursor-pointer"
              >
                Return to Home
              </button>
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
