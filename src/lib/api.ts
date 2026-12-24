// In-memory session token only (never persisted to localStorage/sessionStorage)
let authToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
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
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const { timeoutMs = 15_000, signal: callerSignal, ...rest } = options;
  const headers = new Headers(rest.headers);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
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
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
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
