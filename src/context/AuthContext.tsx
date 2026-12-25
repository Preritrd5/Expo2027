import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PublicUserSession, UserRole } from '../shared/types.ts';
import {
  apiFetch,
  bumpApiAuthEpoch,
  setAuthToken,
  setTokenRefreshHandler,
  setUnauthorizedHandler,
} from '../lib/api.ts';
import { clearQrCache } from '../lib/qrUtils.ts';
import { tabSessionManager } from '../lib/tabSession.ts';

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

interface LoginResponsePayload {
  token: string;
  refreshToken?: string;
  expiresAt?: number;
  sid?: string;
  user: PublicUserSession;
}

interface AuthContextValue {
  user: PublicUserSession | null;
  sessionEpoch: number;
  status: AuthStatus;
  statusResolved: boolean;
  statusError: boolean;
  loading: boolean;
  login: (
    email: string,
    password: string,
    options?: AuthRequestOptions,
  ) => Promise<PublicUserSession | null>;
  logout: (scope?: 'local' | 'global') => Promise<void>;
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
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [status, setStatus] = useState<AuthStatus>(DEFAULT_STATUS);
  const [statusResolved, setStatusResolved] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [loading, setLoading] = useState(true);

  const authEpochRef = useRef(0);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);
  const currentRefreshTokenRef = useRef<string | null>(null);
  const currentExpiresAtRef = useRef<number | null>(null);

  const clearCurrentTabState = useCallback(() => {
    authEpochRef.current += 1;
    bumpApiAuthEpoch();
    refreshPromiseRef.current = null;
    currentRefreshTokenRef.current = null;
    currentExpiresAtRef.current = null;
    setAuthToken(null);
    tabSessionManager.clearSession();
    clearQrCache();
    setUser(null);
    setSessionEpoch((n) => n + 1);
  }, []);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }
    const refreshToken =
      currentRefreshTokenRef.current ?? tabSessionManager.readStoredSession()?.refreshToken;
    if (!refreshToken) return null;

    const epochAtStart = authEpochRef.current;
    const promise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          credentials: 'same-origin',
          body: JSON.stringify({
          refreshToken,
          activeRole: tabSessionManager.readStoredSession()?.user?.role,
        }),
        });
        if (epochAtStart !== authEpochRef.current) return null;
        if (!res.ok) {
          clearCurrentTabState();
          return null;
        }
        const data = (await res.json()) as LoginResponsePayload;
        if (epochAtStart !== authEpochRef.current) return null;
        currentRefreshTokenRef.current = data.refreshToken ?? null;
        currentExpiresAtRef.current = data.expiresAt ?? null;
        setAuthToken(data.token, data.user.role);
        tabSessionManager.saveSession({
          sid: data.sid ?? data.user.sid,
          token: data.token,
          refreshToken: data.refreshToken,
          expiresAt: data.expiresAt,
          user: data.user,
        });
        setUser(data.user);
        return data.token;
      } catch {
        return null;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    refreshPromiseRef.current = promise;
    return promise;
  }, [clearCurrentTabState]);

  const shouldProactivelyRefresh = useCallback(() => {
    const exp = currentExpiresAtRef.current;
    if (!exp || !currentRefreshTokenRef.current) return false;
    return exp - Date.now() < 60_000;
  }, []);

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
    setTokenRefreshHandler(refreshAccessToken, shouldProactivelyRefresh);
    setUnauthorizedHandler(clearCurrentTabState);
    return () => {
      setTokenRefreshHandler(null, null);
      setUnauthorizedHandler(null);
    };
  }, [refreshAccessToken, shouldProactivelyRefresh, clearCurrentTabState]);

  useEffect(() => {
    let active = true;

    const handlePageHide = () => {
      tabSessionManager.dispose();
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    const init = async () => {
      const [statusResult, tabResolved] = await Promise.all([
        apiFetch<AuthStatus>('/api/auth/status').then(
          (value) => ({ ok: true as const, value }),
          () => ({ ok: false as const }),
        ),
        tabSessionManager.resolveInitialSession(),
      ]);

      if (!active) return;

      if (statusResult.ok) {
        setStatus(statusResult.value);
        setStatusResolved(true);
        setStatusError(false);
      } else {
        setStatusError(true);
        setStatusResolved(false);
      }

      const stored = tabResolved.session;
      if (!stored) {
        setAuthToken(null);
        currentRefreshTokenRef.current = null;
        currentExpiresAtRef.current = null;
        setUser(null);
        setLoading(false);
        return;
      }

      // Hydrate ONLY this tab's own Bearer token & refresh lifecycle (never fallback to shared browser cookies)
      currentRefreshTokenRef.current = stored.refreshToken ?? null;
      currentExpiresAtRef.current = stored.expiresAt ?? null;
      setAuthToken(stored.token, stored.user.role);

      try {
        const me = await apiFetch<{ user: PublicUserSession }>('/api/auth/me');
        if (!active) return;
        const verifiedUser = me.user;
        tabSessionManager.saveSession({
          sid: stored.sid ?? verifiedUser.sid,
          token: currentRefreshTokenRef.current
            ? tabSessionManager.readStoredSession()?.token ?? stored.token
            : stored.token,
          refreshToken: currentRefreshTokenRef.current ?? undefined,
          expiresAt: currentExpiresAtRef.current ?? undefined,
          user: verifiedUser,
        });
        setUser(verifiedUser);
      } catch {
        if (!active) return;
        clearCurrentTabState();
      } finally {
        if (active) setLoading(false);
      }
    };

    void init();
    return () => {
      active = false;
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      tabSessionManager.dispose();
    };
  }, [clearCurrentTabState]);

  const cancelPendingAuth = useCallback(() => {
    authEpochRef.current += 1;
    bumpApiAuthEpoch();
  }, []);

  const login = useCallback(
    async (email: string, password: string, options?: AuthRequestOptions) => {
      const epoch = ++authEpochRef.current;
      bumpApiAuthEpoch();
      clearQrCache();
      refreshPromiseRef.current = null;

      const res = await apiFetch<LoginResponsePayload>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(options?.expectedRole ? { expectedRole: options.expectedRole } : {}),
        }),
        signal: options?.signal,
      });

      if (epoch !== authEpochRef.current || options?.signal?.aborted) return null;

      // Isolate tab session exclusively inside this tab's sessionStorage namespace
      currentRefreshTokenRef.current = res.refreshToken ?? null;
      currentExpiresAtRef.current = res.expiresAt ?? null;
      setAuthToken(res.token, res.user.role);
      tabSessionManager.saveSession({
        sid: res.sid ?? res.user.sid,
        token: res.token,
        refreshToken: res.refreshToken,
        expiresAt: res.expiresAt,
        user: res.user,
      });
      setUser(res.user);
      setSessionEpoch((n) => n + 1);
      return res.user;
    },
    [],
  );

  const logout = useCallback(
    async (scope: 'local' | 'global' = 'local') => {
      const tokenToRevoke = tabSessionManager.readStoredSession()?.token;
      const refreshToRevoke =
        currentRefreshTokenRef.current ?? tabSessionManager.readStoredSession()?.refreshToken;

      clearCurrentTabState();

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (tokenToRevoke) {
          headers.Authorization = `Bearer ${tokenToRevoke}`;
        }
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify({
            scope,
            ...(refreshToRevoke ? { refreshToken: refreshToRevoke } : {}),
          }),
        });
      } catch {
        // ignore network error on logout
      }
      void refreshStatus();
    },
    [clearCurrentTabState, refreshStatus],
  );

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      sessionEpoch,
      status,
      statusResolved,
      statusError,
      loading,
      login,
      logout,
      cancelPendingAuth,
      refreshStatus,
    }),
    [
      user,
      sessionEpoch,
      status,
      statusResolved,
      statusError,
      loading,
      login,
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
