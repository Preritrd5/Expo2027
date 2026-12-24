import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicUserSession, UserRole } from '../shared/types.ts';
import { apiFetch, setAuthToken, setUnauthorizedHandler } from '../lib/api.ts';
import { clearQrCache } from '../lib/qrUtils.ts';

export interface AuthStatus {
  demoEnabled: boolean;
  adminClaimed: boolean;
  passcodeConfigured: boolean;
  rooms: string[];
}

export interface AuthRequestOptions {
  signal?: AbortSignal;
  expectedRole?: UserRole;
}

interface AuthContextValue {
  user: PublicUserSession | null;
  status: AuthStatus;
  statusResolved: boolean;
  statusError: boolean;
  loading: boolean;
  login: (
    email: string,
    password: string,
    options?: AuthRequestOptions,
  ) => Promise<PublicUserSession | null>;
  activateAccount: (
    token: string,
    password: string,
    options?: AuthRequestOptions,
  ) => Promise<PublicUserSession | null>;
  logout: () => Promise<void>;
  cancelPendingAuth: () => void;
  refreshStatus: () => Promise<void>;
}

const DEFAULT_STATUS: AuthStatus = {
  demoEnabled: false,
  adminClaimed: false,
  passcodeConfigured: false,
  rooms: [],
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<PublicUserSession | null>(null);
  const [status, setStatus] = useState<AuthStatus>(DEFAULT_STATUS);
  const [statusResolved, setStatusResolved] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [loading, setLoading] = useState(true);

  const authEpochRef = useRef(0);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await apiFetch<AuthStatus>('/api/auth/status');
      setStatus(res);
      setStatusResolved(true);
      setStatusError(false);
    } catch {
      setStatusError(true);
      setStatusResolved(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const [statusRes, meRes] = await Promise.allSettled([
        apiFetch<AuthStatus>('/api/auth/status'),
        fetch('/api/auth/me', { credentials: 'same-origin' }).then(async (r) =>
          r.ok ? ((await r.json()) as { user: PublicUserSession }) : null,
        ),
      ]);
      if (!active) return;

      if (statusRes.status === 'fulfilled') {
        setStatus(statusRes.value);
        setStatusResolved(true);
        setStatusError(false);
      } else {
        setStatusError(true);
        setStatusResolved(false);
      }

      if (meRes.status === 'fulfilled' && meRes.value?.user) {
        setUser(meRes.value.user);
      }
      setLoading(false);
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const cancelPendingAuth = useCallback(() => {
    authEpochRef.current += 1;
  }, []);

  const login = useCallback(
    async (email: string, password: string, options?: AuthRequestOptions) => {
      const epoch = ++authEpochRef.current;
      const res = await apiFetch<{ token: string; user: PublicUserSession }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(options?.expectedRole ? { expectedRole: options.expectedRole } : {}),
        }),
        signal: options?.signal,
      });
      if (epoch !== authEpochRef.current || options?.signal?.aborted) return null;
      setAuthToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const activateAccount = useCallback(
    async (token: string, password: string, options?: AuthRequestOptions) => {
      const epoch = ++authEpochRef.current;
      const res = await apiFetch<{ token: string; user: PublicUserSession }>(
        '/api/auth/activate-account',
        {
          method: 'POST',
          body: JSON.stringify({ token, password }),
          signal: options?.signal,
        },
      );
      if (epoch !== authEpochRef.current || options?.signal?.aborted) return null;
      setAuthToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    authEpochRef.current += 1;
    setAuthToken(null);
    clearQrCache();
    setUser(null);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // ignore network error on logout
    }
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      authEpochRef.current += 1;
      setAuthToken(null);
      clearQrCache();
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      statusResolved,
      statusError,
      loading,
      login,
      activateAccount,
      logout,
      cancelPendingAuth,
      refreshStatus,
    }),
    [
      user,
      status,
      statusResolved,
      statusError,
      loading,
      login,
      activateAccount,
      logout,
      cancelPendingAuth,
      refreshStatus,
    ],
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
