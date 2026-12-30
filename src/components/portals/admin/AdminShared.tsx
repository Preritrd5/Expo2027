import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { AnimatedNumber, Badge, Button, Modal, SearchInput, selectCompactClass } from '../../ui/Primitives.tsx';

function collectActiveSelectFilters(
  node: React.ReactNode,
  out: Array<{ label: string; value: string; valueLabel: string }>,
): void {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === 'select') {
      const props = child.props as {
        value?: string;
        'aria-label'?: string;
        children?: React.ReactNode;
      };
      const val = typeof props.value === 'string' ? props.value : '';
      if (val && val !== 'ALL' && val !== 'none' && val !== 'default') {
        let valueLabel = val;
        React.Children.forEach(props.children, (opt) => {
          if (React.isValidElement(opt) && opt.type === 'option') {
            const optProps = opt.props as { value?: string; children?: React.ReactNode };
            if (String(optProps.value ?? '') === val && optProps.children) {
              valueLabel = React.Children.toArray(optProps.children).join('');
            }
          }
        });
        const aria = (props['aria-label'] || 'Filter')
          .replace(/^Filter\s+(by\s+)?/i, '')
          .replace(/^Select\s+/i, '');
        out.push({
          label: aria.charAt(0).toUpperCase() + aria.slice(1),
          value: val,
          valueLabel,
        });
      }
      return;
    }
    const children = (child.props as { children?: React.ReactNode })?.children;
    if (children) collectActiveSelectFilters(children, out);
  });
}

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
}) => {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const activeSelectFilters = useMemo(() => {
    const out: Array<{ label: string; value: string; valueLabel: string }> = [];
    if (filters) collectActiveSelectFilters(filters, out);
    return out;
  }, [filters]);

  const activeFilterCount = activeSelectFilters.length;

  return (
    <div className="navy-card rounded-[var(--radius-card)] p-4 sm:p-5 space-y-3">
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2.5">
        <SearchInput
          value={search}
          onChange={onSearchChange}
          placeholder={searchPlaceholder}
          ariaLabel={searchAriaLabel}
          className="w-full md:flex-1 md:min-w-[min(100%,260px)] md:max-w-md"
        />

        {/* Desktop inline filters */}
        {filters && (
          <div className="hidden md:flex md:w-auto flex-wrap items-center gap-2 max-w-full [&>select]:flex-initial sm:[&>select]:w-auto [&>select]:min-w-[min(100%,150px)]">
            {filters}
          </div>
        )}

        {/* Mobile Filters drawer trigger + quick Clear */}
        {(filters || hasActiveFilters) && (
          <div className="flex md:hidden items-center gap-2 w-full">
            {filters && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setMobileFiltersOpen(true)}
                aria-label="Open filters drawer"
                className="flex-1 justify-center"
              >
                <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <Badge variant="accent" className="ml-1 font-mono !px-2 !py-0.5 text-[11px]">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            )}
            {hasActiveFilters && (
              <Button
                size="sm"
                variant="ghost"
                onClick={onResetFilters}
                aria-label="Clear all filters"
                className="shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}
          </div>
        )}

        {/* Desktop Reset */}
        {hasActiveFilters && (
          <Button size="sm" variant="ghost" onClick={onResetFilters} className="hidden md:inline-flex">
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset
          </Button>
        )}
      </div>

      {/* Mobile active filter indicator pills */}
      {(activeFilterCount > 0 || search.trim() !== '') && (
        <div className="flex md:hidden flex-wrap items-center gap-1.5">
          {search.trim() !== '' && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-[#1E3254] border border-[#3A5685] text-[#FFD447] cursor-pointer"
            >
              <span>Search: &ldquo;{search.trim()}&rdquo;</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
          {activeSelectFilters.map((f, idx) => (
            <span
              key={`${f.label}-${idx}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-[#1F304D] border border-[#364C72] text-[#E2EAF4]"
            >
              <span className="text-[#B0BDD1]">{f.label}:</span>
              <strong className="font-semibold text-[#FFFFFF]">{f.valueLabel}</strong>
            </span>
          ))}
        </div>
      )}

      <p className="text-sm text-[var(--text-muted)] tabular-nums">
        Showing <span className="font-semibold text-[var(--text-heading)]">{resultCount}</span> of{' '}
        <span className="font-semibold text-[var(--text-heading)]">{totalCount}</span> {unitLabel}
        {hasActiveFilters ? ' (filtered)' : ''}
      </p>

      {/* Mobile Filter Bottom Sheet */}
      {filters && (
        <Modal
          open={mobileFiltersOpen}
          onClose={() => setMobileFiltersOpen(false)}
          title="Filter Records"
          subtitle={`Narrow down ${totalCount} ${unitLabel} by criteria below.`}
          maxWidth="max-w-lg"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 [&>select]:w-full">
              {filters}
            </div>
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <Button
                variant="secondary"
                size="sm"
                disabled={!hasActiveFilters}
                onClick={() => {
                  onResetFilters();
                  setMobileFiltersOpen(false);
                }}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Clear Filters
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setMobileFiltersOpen(false)}
              >
                Apply Filters ({resultCount})
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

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
