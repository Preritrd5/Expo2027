import React from 'react';

export const Skeleton: React.FC<{
  className?: string;
  rounded?: 'xs' | 'sm' | 'md' | 'lg' | 'full';
}> = ({ className = '', rounded = 'sm' }) => {
  const rad =
    rounded === 'xs'
      ? 'rounded-[var(--radius-xs)]'
      : rounded === 'md'
        ? 'rounded-[var(--radius-md)]'
        : rounded === 'lg'
          ? 'rounded-[var(--radius-lg)]'
          : rounded === 'full'
            ? 'rounded-[var(--radius-full)]'
            : 'rounded-[var(--radius-sm)]';

  return <div aria-hidden="true" className={`inx-skeleton ${rad} ${className}`} />;
};

/**
 * Matches AdminStatCard / portal KPI cards (icon, label, numerical value, description).
 */
export const SkeletonStatGrid: React.FC<{
  count?: number;
  columnsClass?: string;
  showProgress?: boolean;
}> = ({
  count = 4,
  columnsClass = 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  showProgress = false,
}) => (
  <div
    className={`grid ${columnsClass} gap-3.5 sm:gap-4`}
    aria-busy="true"
    aria-label="Loading summary statistics"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        aria-hidden="true"
        className="rounded-[var(--radius-card)] dark-surface theme-surface p-5 sm:p-6 flex flex-col justify-between gap-3"
      >
        <div className="flex items-start justify-between gap-3">
          <Skeleton className="h-4 w-28" rounded="xs" />
          <Skeleton className="w-10 h-10 shrink-0" rounded="sm" />
        </div>
        <div className="space-y-2.5 pt-1">
          <Skeleton className="h-9 w-16" rounded="sm" />
          {showProgress ? (
            <Skeleton className="h-2.5 w-full" rounded="full" />
          ) : (
            <Skeleton className="h-3.5 w-32" rounded="xs" />
          )}
        </div>
      </div>
    ))}
  </div>
);

/**
 * Contextual card skeletons matching team, project, judge, room, and volunteer cards.
 */
export const SkeletonCardGrid: React.FC<{
  count?: number;
  columnsClass?: string;
  withAvatar?: boolean;
}> = ({
  count = 4,
  columnsClass = 'grid-cols-1 md:grid-cols-2',
  withAvatar = false,
}) => (
  <div
    className={`grid ${columnsClass} gap-4`}
    aria-busy="true"
    aria-label="Loading cards"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        aria-hidden="true"
        className="rounded-[var(--radius-card)] dark-surface theme-surface p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {withAvatar && <Skeleton className="w-10 h-10 shrink-0" rounded="sm" />}
            <div className="space-y-2 flex-1 min-w-0">
              <Skeleton className="h-3 w-20" rounded="xs" />
              <Skeleton className="h-5 w-3/4" rounded="sm" />
            </div>
          </div>
          <Skeleton className="h-6 w-20 shrink-0" rounded="full" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-full" rounded="xs" />
          <Skeleton className="h-3.5 w-5/6" rounded="xs" />
        </div>
        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-24" rounded="xs" />
          <Skeleton className="h-8 w-28" rounded="sm" />
        </div>
      </div>
    ))}
  </div>
);

const COL_WIDTHS = ['w-20', 'w-40', 'w-28', 'w-24', 'w-16', 'w-20'];

/**
 * Matches desktop data tables (preserving real headers + aligned row cells)
 * and mobile stacked record cards.
 */
export const SkeletonTable: React.FC<{
  columns: string[];
  rows?: number;
  label?: string;
}> = ({ columns, rows = 6, label = 'Loading records' }) => (
  <div aria-busy="true" aria-label={label}>
    {/* Desktop Table Skeleton */}
    <div className="hidden md:block table-shell dark-surface overflow-hidden">
      <table className="w-full text-left border-collapse">
        <thead className="table-head">
          <tr>
            {columns.map((col) => (
              <th key={col} className="px-5 py-4 font-semibold whitespace-nowrap">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }).map((_, rIdx) => (
            <tr key={rIdx} className="table-row" aria-hidden="true">
              {columns.map((col, cIdx) => (
                <td key={col} className="px-5 py-4">
                  <Skeleton
                    className={`h-4 ${COL_WIDTHS[cIdx % COL_WIDTHS.length]}`}
                    rounded={cIdx === columns.length - 1 ? 'full' : 'xs'}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    {/* Mobile Card List Skeleton */}
    <div className="md:hidden space-y-3" aria-hidden="true">
      {Array.from({ length: Math.min(rows, 5) }).map((_, idx) => (
        <div key={idx} className="rounded-[var(--radius-card)] dark-surface theme-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-24" rounded="xs" />
            <Skeleton className="h-5 w-16" rounded="full" />
          </div>
          <Skeleton className="h-4 w-3/4" rounded="xs" />
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Skeleton className="h-3.5 w-28" rounded="xs" />
            <Skeleton className="h-7 w-20" rounded="sm" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

const BAR_HEIGHTS = ['h-24', 'h-36', 'h-20', 'h-40', 'h-28'];

/**
 * Chart-matched skeleton for Donut and Bar analytics containers.
 */
export const SkeletonChartCard: React.FC<{
  variant: 'donut' | 'bar';
  className?: string;
}> = ({ variant, className = '' }) => (
  <div
    aria-busy="true"
    aria-label="Loading analytics chart"
    className={`rounded-[var(--radius-card)] dark-surface theme-surface p-5 sm:p-6 space-y-4 ${className}`}
  >
    <div aria-hidden="true" className="space-y-1.5">
      <Skeleton className="h-5 w-44" rounded="xs" />
      <Skeleton className="h-3 w-64 max-w-full" rounded="xs" />
    </div>

    {variant === 'donut' ? (
      <div
        aria-hidden="true"
        className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4 py-2"
      >
        <div className="flex items-center justify-center h-48">
          <div className="relative w-36 h-36 rounded-full border-[14px] border-[var(--bg-interactive)] flex items-center justify-center">
            <Skeleton className="h-6 w-12" rounded="xs" />
          </div>
        </div>
        <div className="space-y-3">
          <Skeleton className="h-11 w-full" rounded="sm" />
          <Skeleton className="h-11 w-full" rounded="sm" />
          <Skeleton className="h-3 w-3/4" rounded="xs" />
        </div>
      </div>
    ) : (
      <div
        aria-hidden="true"
        className="h-60 pt-4 pb-2 px-3 flex items-end justify-around gap-3 border-b border-l border-[var(--border-subtle)]"
      >
        {BAR_HEIGHTS.map((hCls, idx) => (
          <div key={idx} className="flex-1 flex items-end justify-center gap-1.5">
            <Skeleton className={`w-4 sm:w-5 ${hCls}`} rounded="xs" />
            <Skeleton className="w-4 sm:w-5 h-16" rounded="xs" />
          </div>
        ))}
      </div>
    )}
  </div>
);
