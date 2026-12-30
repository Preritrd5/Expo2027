// Tab-isolated runtime token manager (backed by per-tab sessionStorage via AuthContext/tabSession, never cookies or localStorage)
let authToken: string | null = null;
let activeRole: string | null = null;
let refreshHandler: (() => Promise<string | null>) | null = null;
let shouldProactiveRefreshHandler: (() => boolean) | null = null;
let unauthorizedHandler: (() => void) | null = null;
let activeAuthEpoch = 0;

export function setAuthToken(token: string | null, role?: string | null): void {
  authToken = token;
  if (token === null) {
    activeRole = null;
  } else if (role !== undefined) {
    activeRole = role;
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function bumpApiAuthEpoch(): number {
  activeAuthEpoch += 1;
  return activeAuthEpoch;
}

export function getApiAuthEpoch(): number {
  return activeAuthEpoch;
}

export function setTokenRefreshHandler(
  handler: (() => Promise<string | null>) | null,
  shouldRefresh?: (() => boolean) | null,
): void {
  refreshHandler = handler;
  shouldProactiveRefreshHandler = shouldRefresh ?? null;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  skipAuthRefresh?: boolean;
}

function isAuthLifecyclePath(path: string): boolean {
  return (
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/signup') ||
    path.startsWith('/api/auth/refresh') ||
    path.startsWith('/api/auth/logout') ||
    path.startsWith('/api/auth/forgot-password') ||
    path.startsWith('/api/auth/verify-reset-otp') ||
    path.startsWith('/api/auth/reset-password') ||
    path.startsWith('/api/auth/claim-admin') ||
    path.startsWith('/api/auth/status')
  );
}

const inflightGets = new Map<string, Promise<unknown>>();

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  if (method === 'GET' && !options.signal) {
    const key = `${activeAuthEpoch}:${activeRole ?? ''}:${authToken ?? ''}:${path}`;
    const existing = inflightGets.get(key);
    if (existing) {
      return existing as Promise<T>;
    }
    const pending = executeApiFetch<T>(path, options, false).finally(() => {
      if (inflightGets.get(key) === pending) {
        inflightGets.delete(key);
      }
    });
    inflightGets.set(key, pending);
    return pending;
  }
  return executeApiFetch<T>(path, options, false);
}

async function executeApiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions,
  hasRetriedAfterRefresh: boolean,
): Promise<T> {
  const { timeoutMs = 15_000, signal: callerSignal, skipAuthRefresh, ...rest } = options;
  const requestEpoch = activeAuthEpoch;

  if (
    !hasRetriedAfterRefresh &&
    !skipAuthRefresh &&
    !isAuthLifecyclePath(path) &&
    authToken &&
    refreshHandler &&
    shouldProactiveRefreshHandler?.()
  ) {
    try {
      await refreshHandler();
    } catch {
      // handled below if server rejects expired token
    }
    if (requestEpoch !== activeAuthEpoch) {
      throw new DOMException('Session changed while preparing request', 'AbortError');
    }
  }

  const headers = new Headers(rest.headers);
  if (authToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (authToken && activeRole && !headers.has('X-Active-Role')) {
    headers.set('X-Active-Role', activeRole);
  }
  if (rest.body && typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      throw new DOMException('Request cancelled', 'AbortError');
    }
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timer =
    timeoutMs > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  let res: Response;
  try {
    res = await fetch(path, {
      credentials: rest.credentials ?? 'same-origin',
      cache: rest.cache ?? 'no-store',
      ...rest,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (timer !== null) window.clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (timedOut) {
        throw new ApiError('Request timed out. Please check your connection and try again.', 408);
      }
      throw err;
    }
    throw new ApiError('Unable to reach the server. Check your connection and try again.', 0);
  }

  if (timer !== null) window.clearTimeout(timer);
  callerSignal?.removeEventListener('abort', onCallerAbort);

  // If the current tab signed out or switched accounts mid-flight, never apply stale response side effects
  if (requestEpoch !== activeAuthEpoch && !isAuthLifecyclePath(path)) {
    throw new DOMException('Session changed while request was in flight', 'AbortError');
  }

  // Attempt single-flight refresh once on 401 before failing or clearing session
  if (
    res.status === 401 &&
    !hasRetriedAfterRefresh &&
    !skipAuthRefresh &&
    !isAuthLifecyclePath(path) &&
    refreshHandler
  ) {
    const newToken = await refreshHandler().catch(() => null);
    if (requestEpoch !== activeAuthEpoch) {
      throw new DOMException('Session changed during token refresh', 'AbortError');
    }
    if (newToken) {
      const retryHeaders = new Headers(rest.headers);
      retryHeaders.set('Authorization', `Bearer ${newToken}`);
      if (activeRole) {
        retryHeaders.set('X-Active-Role', activeRole);
      }
      return executeApiFetch<T>(
        path,
        { ...options, headers: retryHeaders },
        true,
      );
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      const looksLikeHtml = contentType.includes('text/html') || /^\s*</.test(text);
      data = {
        error: looksLikeHtml
          ? `Server returned an unexpected response (${res.status}).`
          : text.slice(0, 240),
      };
    }
  }
  if (!res.ok) {
    if (
      res.status === 401 &&
      !isAuthLifecyclePath(path) &&
      requestEpoch === activeAuthEpoch
    ) {
      unauthorizedHandler?.();
    }
    const defaultByStatus: Record<number, string> = {
      401: 'Your session has expired. Please sign in again.',
      403: 'You do not have permission to perform this action.',
      404: 'Requested record or endpoint was not found.',
      409: 'This record conflicts with an existing entry.',
      413: 'Uploaded payload is too large. Please use a smaller file.',
      422: 'Submitted data could not be processed.',
      429: 'Too many requests. Please wait a moment and try again.',
      503: 'Service temporarily unavailable. Please try again shortly.',
    };
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : defaultByStatus[res.status] || `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }
  return data as T;
}
