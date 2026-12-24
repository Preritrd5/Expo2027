import React, { Suspense, lazy } from 'react';
import {
  SkeletonCardGrid,
  SkeletonChartCard,
  SkeletonStatGrid,
  SuspenseProgressBridge,
} from '../ui/loaders/index.ts';
import type { AdminNavigationHint, AdminTab } from './admin/adminUtils.ts';

export type { AdminTab, AdminNavigationHint };

const AdminOverview = lazy(() =>
  import('./admin/AdminOverview.tsx').then((m) => ({ default: m.AdminOverview })),
);
const AdminTeams = lazy(() =>
  import('./admin/AdminTeams.tsx').then((m) => ({ default: m.AdminTeams })),
);
const AdminRooms = lazy(() =>
  import('./admin/AdminRooms.tsx').then((m) => ({ default: m.AdminRooms })),
);
const AdminAttendance = lazy(() =>
  import('./admin/AdminAttendance.tsx').then((m) => ({ default: m.AdminAttendance })),
);
const AdminJudges = lazy(() =>
  import('./admin/AdminJudges.tsx').then((m) => ({ default: m.AdminJudges })),
);
const AdminCertificates = lazy(() =>
  import('./admin/AdminCertificates.tsx').then((m) => ({ default: m.AdminCertificates })),
);
const AdminVolunteers = lazy(() =>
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
