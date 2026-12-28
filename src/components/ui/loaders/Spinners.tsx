import React from 'react';
import { RefreshCw } from 'lucide-react';
import { CubeLoader } from './CubeLoader.tsx';

/**
 * Compact Isometric Cube indicator inheriting button/inline layout proportions.
 */
export const InlineSpinner: React.FC<{
  size?: number;
  className?: string;
  label?: string;
}> = ({ size = 16, className = '', label }) => (
  <CubeLoader variant="compact" size={size} label={label} className={className} />
);

/**
 * Renders an indeterminate compact Isometric Cube loader unless a measurable numeric
 * determinate progress value is explicitly provided.
 */
export const CircularLoader: React.FC<{
  size?: number;
  progress?: number;
  strokeWidth?: number;
  className?: string;
  accessibleLabel?: string;
}> = ({
  size = 18,
  progress,
  strokeWidth = 2.2,
  className = '',
  accessibleLabel,
}) => {
  const hasProgress = typeof progress === 'number' && Number.isFinite(progress);
  if (!hasProgress) {
    return (
      <CubeLoader
        variant="compact"
        size={size}
        accessibleLabel={accessibleLabel}
        className={className}
      />
    );
  }

  const radius = 9.5;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, progress));
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role={accessibleLabel ? 'progressbar' : undefined}
      aria-label={accessibleLabel}
      aria-valuenow={accessibleLabel ? Math.round(clamped) : undefined}
      aria-valuemin={accessibleLabel ? 0 : undefined}
      aria-valuemax={accessibleLabel ? 100 : undefined}
      aria-hidden={accessibleLabel ? undefined : true}
      className={`shrink-0 ${className}`}
    >
      <circle
        cx="12"
        cy="12"
        r={radius}
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth={strokeWidth}
      />
      <circle
        cx="12"
        cy="12"
        r={radius}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 12 12)"
        className="transition-[stroke-dashoffset] duration-200 ease-out"
      />
    </svg>
  );
};

/**
 * Compact Isometric Cube indicator dedicated to attendance check-in operations.
 */
export const DottedLoader: React.FC<{
  size?: number;
  className?: string;
  label?: string;
}> = ({ size = 16, className = '', label }) => (
  <CubeLoader variant="compact" size={size} label={label} className={className} />
);

/**
 * Compact 3-dot vertical stagger loader for asynchronous lookups and searches.
 */
export const BouncingDots: React.FC<{
  label?: string;
  className?: string;
}> = ({ label, className = '' }) => (
  <span
    role={label ? 'status' : undefined}
    aria-live={label ? 'polite' : undefined}
    className={`inline-flex items-center gap-1.5 ${className}`}
  >
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      {[0, 140, 280].map((delayMs) => (
        <span
          key={delayMs}
          className="w-1.5 h-1.5 rounded-full bg-current inx-dot-bounce"
          style={{ animationDelay: `${delayMs}ms` }}
        />
      ))}
    </span>
    {label && <span className="text-xs">{label}</span>}
  </span>
);

/**
 * Subtle rotating RefreshCw indicator for background synchronization & refresh buttons.
 */
export const RefreshIndicator: React.FC<{
  active?: boolean;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}> = ({ active = false, label, size = 'sm', className = '' }) => {
  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const cubeSize = size === 'sm' ? 14 : 16;
  return (
    <span
      role={active && label ? 'status' : undefined}
      aria-live={active && label ? 'polite' : undefined}
      className={`inline-flex items-center gap-1.5 ${className}`}
    >
      {active ? (
        <CubeLoader variant="compact" size={cubeSize} />
      ) : (
        <RefreshCw className={`${iconCls} shrink-0`} aria-hidden="true" />
      )}
      {label && <span className="text-xs text-[var(--text-muted)]">{label}</span>}
    </span>
  );
};

/**
 * Lightweight animated spreadsheet grid icon for Excel export processing.
 */
export const FileSpreadsheetLoader: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 15, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <path
      d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <rect
      x="7.5"
      y="12"
      width="9"
      height="2"
      rx="0.6"
      fill="currentColor"
      className="inx-doc-line-anim"
    />
    <rect
      x="7.5"
      y="16"
      width="6.5"
      height="2"
      rx="0.6"
      fill="currentColor"
      className="inx-doc-line-anim"
      style={{ animationDelay: '220ms' }}
    />
  </svg>
);

/**
 * Crisp animated SVG success checkmark in semantic success color.
 */
export const SuccessCheckmark: React.FC<{
  size?: number;
  label?: string;
  className?: string;
}> = ({ size = 18, label, className = '' }) => (
  <span
    role={label ? 'status' : undefined}
    aria-live={label ? 'polite' : undefined}
    className={`inline-flex items-center gap-1.5 text-[var(--status-success-text)] ${className}`}
  >
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx="12"
        cy="12"
        r="9.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeOpacity="0.45"
        fill="var(--status-success-bg)"
      />
      <path
        d="M8.2 12.4l2.5 2.5 5.3-5.4"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="inx-check-path"
      />
    </svg>
    {label && <span className="text-xs font-medium">{label}</span>}
  </span>
);
