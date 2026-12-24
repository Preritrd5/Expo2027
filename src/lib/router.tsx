import React, { useEffect, useState } from 'react';
import type { UserRole } from '../shared/types.ts';

const NAV_EVENT = 'innovnexus:navigate';

export function normalizePathname(raw: string): string {
  if (!raw || raw === '/') return '/';
  const cleaned = raw.replace(/\/+$/, '');
  return cleaned || '/';
}

export function getCurrentPathname(): string {
  if (typeof window === 'undefined') return '/';
  return normalizePathname(window.location.pathname);
}

export function navigate(to: string, options?: { replace?: boolean }): void {
  if (typeof window === 'undefined') return;
  const qIndex = to.indexOf('?');
  const rawPath = qIndex >= 0 ? to.slice(0, qIndex) : to;
  const rawSearch = qIndex >= 0 ? to.slice(qIndex) : '';
  const targetPath = normalizePathname(rawPath);
  const targetFull = `${targetPath}${rawSearch}`;
  const currentFull = `${getCurrentPathname()}${window.location.search}`;
  if (targetFull !== currentFull) {
    if (options?.replace) {
      window.history.replaceState(null, '', targetFull);
    } else {
      window.history.pushState(null, '', targetFull);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function usePathname(): string {
  const [pathname, setPathname] = useState<string>(getCurrentPathname);

  useEffect(() => {
    const sync = () => setPathname(getCurrentPathname());
    window.addEventListener('popstate', sync);
    window.addEventListener(NAV_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(NAV_EVENT, sync);
    };
  }, []);

  return pathname;
}

export function getDashboardPath(role: UserRole): string {
  switch (role) {
    case 'student':
      return '/student/dashboard';
    case 'volunteer':
      return '/volunteer/dashboard';
    case 'judge':
      return '/judge/dashboard';
    case 'admin':
      return '/admin/dashboard';
  }
}

export function getLoginPath(role: UserRole): string {
  switch (role) {
    case 'student':
      return '/student/login';
    case 'volunteer':
      return '/volunteer/login';
    case 'judge':
      return '/judge/login';
    case 'admin':
      return '/admin/login';
  }
}

export function useNoIndexMeta(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const created = !meta;
    const prevContent = meta?.getAttribute('content') ?? null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', 'noindex, nofollow, noarchive');
    return () => {
      if (!meta) return;
      if (created) {
        meta.remove();
      } else if (prevContent !== null) {
        meta.setAttribute('content', prevContent);
      } else {
        meta.removeAttribute('content');
      }
    };
  }, [active]);
}

export interface RouterLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  replace?: boolean;
}

export const RouterLink: React.FC<RouterLinkProps> = ({
  to,
  replace = false,
  onClick,
  children,
  ...rest
}) => (
  <a
    href={to}
    onClick={(e) => {
      onClick?.(e);
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        e.button !== 0
      ) {
        return;
      }
      e.preventDefault();
      navigate(to, { replace });
    }}
    {...rest}
  >
    {children}
  </a>
);
