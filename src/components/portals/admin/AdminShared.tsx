import React from 'react';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { AnimatedNumber, Button, SearchInput, selectCompactClass } from '../../ui/Primitives.tsx';

export const AdminPageHeader: React.FC<{
  title: string;
  description: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  stackedActions?: boolean;
}> = ({ title, description, badge, actions, stackedActions = false }) => {
  if (stackedActions) {
    return (
      <div className="space-y-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="type-page-title">{title}</h2>
            {badge}
          </div>
          <p className="type-body-sm max-w-3xl">{description}</p>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            {actions}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
      <div className="flex-1 min-w-[min(100%,380px)] space-y-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="type-page-title">{title}</h2>
          {badge}
        </div>
        <p className="type-body-sm max-w-2xl">{description}</p>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 max-w-full pt-0.5">
          {actions}
        </div>
      )}
    </div>
  );
};

export const AdminStatCard: React.FC<{
  label: string;
  value: number;
  suffix?: string;
  sub: string;
  icon?: React.FC<{ className?: string }>;
  onClick?: () => void;
  actionHint?: string;
}> = ({ label, value, suffix = '', sub, icon: Icon, onClick, actionHint }) => {
  const inner = (
    <>
      <div className="metric-card-header flex items-start justify-between gap-3">
        <p className="text-[14.5px] font-semibold leading-snug text-[#B0BDD1]">
          {label}
        </p>
        {Icon && (
          <span aria-hidden="true" className="navy-icon">
            <Icon className="w-[21px] h-[21px]" />
          </span>
        )}
      </div>
      <div className="mt-auto pt-3">
        <p className="type-stat text-[34px] sm:text-[40px] leading-none text-[#FFFFFF]">
          <AnimatedNumber value={value} suffix={suffix} durationMs={420} />
        </p>
        <div className="metric-card-footer flex items-center justify-between gap-2.5 mt-2.5">
          <p className="text-[14px] text-[#B0BDD1] truncate">{sub}</p>
          {onClick && actionHint && (
            <span className="text-[13.5px] font-semibold text-[#FFD447] shrink-0">{actionHint}</span>
          )}
        </div>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full h-full metric-card text-left navy-card navy-interactive cursor-pointer"
      >
        {inner}
      </button>
    );
  }

  return <div className="h-full metric-card navy-card">{inner}</div>;
};

export const AdminFilterBar: React.FC<{
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  searchAriaLabel: string;
  resultCount: number;
  totalCount: number;
  unitLabel: string;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  filters?: React.ReactNode;
}> = ({
  search,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel,
  resultCount,
  totalCount,
  unitLabel,
  hasActiveFilters,
  onResetFilters,
  filters,
}) => (
  <div className="navy-card rounded-[var(--radius-card)] p-4 sm:p-5 space-y-3">
    <div className="flex flex-wrap items-center gap-2.5">
      <SearchInput
        value={search}
        onChange={onSearchChange}
        placeholder={searchPlaceholder}
        ariaLabel={searchAriaLabel}
        className="flex-1 min-w-[min(100%,260px)] max-w-full lg:max-w-md"
      />
      {filters && (
        <div className="w-full sm:w-auto flex flex-wrap items-center gap-2 max-w-full [&>select]:flex-1 sm:[&>select]:flex-initial sm:[&>select]:w-auto [&>select]:min-w-[min(100%,150px)]">
          {filters}
        </div>
      )}
      {hasActiveFilters && (
        <Button size="sm" variant="ghost" onClick={onResetFilters}>
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset
        </Button>
      )}
    </div>
    <p className="text-sm text-[var(--text-muted)] tabular-nums">
      Showing <span className="font-semibold text-[var(--text-heading)]">{resultCount}</span> of{' '}
      <span className="font-semibold text-[var(--text-heading)]">{totalCount}</span> {unitLabel}
      {hasActiveFilters ? ' (filtered)' : ''}
    </p>
  </div>
);

export const AdminPagination: React.FC<{
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}> = ({ page, pageSize, totalItems, onPageChange, onPageSizeChange }) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  if (totalItems === 0) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
      <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--text-secondary)] tabular-nums">
        <span>
          Rows {start}–{end} of {totalItems}
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-2">
            <span className="text-[var(--text-muted)]">Per page</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label="Rows per page"
              className={`${selectCompactClass} px-2.5`}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            Prev
          </Button>
          <span className="px-3 text-sm font-mono font-medium text-[var(--text-heading)] tabular-nums">
            {safePage} / {totalPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
          >
            Next
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
};
