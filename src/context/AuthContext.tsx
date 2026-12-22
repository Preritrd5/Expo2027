import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PublicUserSession, UserRole } from '../shared/types.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';

interface AuthStatus {
  demoEnabled: boolean;
  adminClaimed: boolean;
  passcodeConfigured: boolean;
  rooms: string[];
}

interface AuthContextValue {
  user: PublicUserSession | null;
  status: AuthStatus;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    role: 'student' | 'volunteer' | 'judge';
    roomNo?: string;
    organization?: string;
    specialization?: string;
  }) => Promise<void>;
  claimAdmin: (data: {
    fullName: string;
    email: string;
    password: string;
    passcode?: string;
  }) => Promise<void>;
  enterDemoRole: (role: UserRole) => Promise<void>;
  logout: () => void;
  refreshStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<PublicUserSession | null>(null);
  const [status, setStatus] = useState<AuthStatus>({
    demoEnabled: true,
    adminClaimed: false,
    passcodeConfigured: false,
    rooms: [],
  });
  const [loading, setLoading] = useState(true);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await apiFetch<AuthStatus>('/api/auth/status');
      setStatus(res);
    } catch {
      // Keep default status on transient hiccup
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: PublicUserSession }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    setUser(res.user);
  }, []);

  const register = useCallback(
    async (data: {
      fullName: string;
      email: string;
      password: string;
      phone?: string;
      role: 'student' | 'volunteer' | 'judge';
      roomNo?: string;
      organization?: string;
      specialization?: string;
    }) => {
      const res = await apiFetch<{ token: string; user: PublicUserSession }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      setAuthToken(res.token);
      setUser(res.user);
    },
    [],
  );

  const claimAdmin = useCallback(
    async (data: { fullName: string; email: string; password: string; passcode?: string }) => {
      const res = await apiFetch<{ token: string; user: PublicUserSession }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      setAuthToken(res.token);
      setUser(res.user);
      setStatus((prev) => ({ ...prev, adminClaimed: true }));
    },
    [],
  );

  const enterDemoRole = useCallback(async (role: UserRole) => {
    const res = await apiFetch<{ token: string; user: PublicUserSession }>('/api/auth/demo-session', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    setAuthToken(res.token);
    setUser(res.user);
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, status, loading, login, register, claimAdmin, enterDemoRole, logout, refreshStatus }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
