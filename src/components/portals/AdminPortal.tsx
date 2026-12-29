import React, { Suspense, lazy } from 'react';
import {
  SkeletonCardGrid,
  SkeletonChartCard,
  SkeletonStatGrid,
  SuspenseProgressBridge,
} from '../ui/loaders/index.ts';
import type { AdminNavigationHint, AdminTab } from './admin/adminUtils.ts';

export type { AdminTab, AdminNavigationHint };

const CHUNK_RELOAD_STORAGE_KEY = 'inx_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadFailure(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg)
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (err) {
      await new Promise((r) => window.setTimeout(r, 300));
      try {
        return await loader();
      } catch (retryErr) {
        // After a Vercel deploy, old hashed JS chunks return 404. Perform one guarded reload
        // to fetch the new index.html manifest cleanly without looping.
        if (typeof window !== 'undefined' && isChunkLoadFailure(retryErr)) {
          try {
            const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) || '0');
            if (!Number.isFinite(lastReload) || Date.now() - lastReload > CHUNK_RELOAD_COOLDOWN_MS) {
              window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(Date.now()));
              window.location.reload();
              return new Promise<{ default: T }>(() => {});
            }
          } catch {
            // fall through to ErrorBoundary reload prompt
          }
        }
        throw retryErr;
      }
    }
  });
}

const AdminOverview = lazyWithRetry(() =>
  import('./admin/AdminOverview.tsx').then((m) => ({ default: m.AdminOverview })),
);
const AdminAcademicConfig = lazyWithRetry(() =>
  import('./admin/AdminAcademicConfig.tsx').then((m) => ({ default: m.AdminAcademicConfig })),
);
const AdminTeams = lazyWithRetry(() =>
  import('./admin/AdminTeams.tsx').then((m) => ({ default: m.AdminTeams })),
);
const AdminRooms = lazyWithRetry(() =>
  import('./admin/AdminRooms.tsx').then((m) => ({ default: m.AdminRooms })),
);
const AdminAttendance = lazyWithRetry(() =>
  import('./admin/AdminAttendance.tsx').then((m) => ({ default: m.AdminAttendance })),
);
const AdminJudges = lazyWithRetry(() =>
  import('./admin/AdminJudges.tsx').then((m) => ({ default: m.AdminJudges })),
);
const AdminCertificates = lazyWithRetry(() =>
  import('./admin/AdminCertificates.tsx').then((m) => ({ default: m.AdminCertificates })),
);
const AdminVolunteers = lazyWithRetry(() =>
  import('./admin/AdminVolunteers.tsx').then((m) => ({ default: m.AdminVolunteers })),
);

export const AdminPortal: React.FC<{
  activeTab: AdminTab;
  navigationHint?: AdminNavigationHint | null;
  onClearHint?: () => void;
  onNavigate: (tab: AdminTab, hint?: AdminNavigationHint) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({ activeTab, navigationHint, onClearHint, onNavigate, onToast }) => {
  return (
    <Suspense
      fallback={
        <SuspenseProgressBridge
          fallback={
            <div className="space-y-6">
              <SkeletonStatGrid count={4} />
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <SkeletonChartCard variant="donut" className="lg:col-span-5" />
                <SkeletonChartCard variant="bar" className="lg:col-span-7" />
              </div>
              <SkeletonCardGrid count={2} />
            </div>
          }
        />
      }
    >
      {activeTab === 'overview' && (
        <AdminOverview onNavigate={onNavigate} onToast={onToast} />
      )}
      {activeTab === 'academic' && (
        <AdminAcademicConfig
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
      {activeTab === 'teams' && (
        <AdminTeams
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
      {activeTab === 'rooms' && (
        <AdminRooms
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
      {activeTab === 'attendance' && (
        <AdminAttendance
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
      {activeTab === 'judges' && (
        <AdminJudges
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
      {activeTab === 'certificates' && (
        <AdminCertificates
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
      {activeTab === 'volunteers' && (
        <AdminVolunteers
          navigationHint={navigationHint}
          onClearHint={onClearHint}
          onToast={onToast}
        />
      )}
    </Suspense>
  );
};
