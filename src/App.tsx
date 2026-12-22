/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { SplashLoader } from './components/SplashLoader.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import type { UserRole } from './shared/types.ts';

function InnovnexusApp() {
  const { user, enterDemoRole } = useAuth();
  const [showSplash, setShowSplash] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [defaultRole, setDefaultRole] = useState<UserRole>('student');

  const handleOpenAuth = (role?: UserRole) => {
    setDefaultRole(role ?? 'student');
    setAuthOpen(true);
  };

  const handleQuickRole = async (role: UserRole) => {
    try {
      await enterDemoRole(role);
    } catch {
      handleOpenAuth(role);
    }
  };

  return (
    <>
      <AnimatePresence>
        {showSplash && <SplashLoader onDone={() => setShowSplash(false)} />}
      </AnimatePresence>

      {user ? (
        <WorkspaceShell />
      ) : (
        <>
          <LandingPage
            onOpenAuth={handleOpenAuth}
            onQuickRole={(r) => void handleQuickRole(r)}
          />
          <AuthModal
            open={authOpen}
            defaultRole={defaultRole}
            onClose={() => setAuthOpen(false)}
          />
        </>
      )}
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <AuthProvider>
          <InnovnexusApp />
        </AuthProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
