import React from 'react';
import { RefreshCw } from 'lucide-react';

/**
 * Lightweight 14-18px thin circular stroke inheriting foreground color for action buttons.
 */
export const InlineSpinner: React.FC<{
  size?: number;
  className?: string;
  label?: string;
}> = ({ size = 15, className = '', label }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    role={label ? 'status' : undefined}
    aria-hidden={label ? undefined : true}
    aria-label={label}
    className={`animate-spin shrink-0 ${className}`}
  >
    <circle
      cx="12"
      cy="12"
      r="9.5"
      stroke="currentColor"
      strokeOpacity="0.22"
      strokeWidth="2.2"
    />
    <path
      d="M12 2.5A9.5 9.5 0 0 1 21.5 12"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Crisp 16-24px circular roller supporting both indeterminate auth actions and
 * determinate circular progress when genuine measurable progress is provided.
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
  const radius = 9.5;
  const circumference = 2 * Math.PI * radius;
  const hasProgress = typeof progress === 'number' && Number.isFinite(progress);
  const clamped = hasProgress ? Math.min(100, Math.max(0, progress)) : 0;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role={accessibleLabel ? 'progressbar' : undefined}
      aria-label={accessibleLabel}
      aria-valuenow={hasProgress && accessibleLabel ? Math.round(clamped) : undefined}
      aria-valuemin={hasProgress && accessibleLabel ? 0 : undefined}
      aria-valuemax={hasProgress && accessibleLabel ? 100 : undefined}
      aria-hidden={accessibleLabel ? undefined : true}
      className={`${hasProgress ? '' : 'animate-spin'} shrink-0 ${className}`}
    >
      <circle
        cx="12"
        cy="12"
        r={radius}
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth={strokeWidth}
      />
      {hasProgress ? (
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
      ) : (
        <path
          d="M12 2.5a9.5 9.5 0 0 1 8.48 5.2"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
      )}
    </svg>
  );
};

const DOTS_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * 8-dot graduated orbital loader dedicated to attendance check-in operations.
 */
export const DottedLoader: React.FC<{
  size?: number;
  className?: string;
  label?: string;
}> = ({ size = 16, className = '', label }) => (
  <span className={`inline-flex items-center gap-2 ${className}`}>
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      role={label ? 'status' : undefined}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className="animate-spin shrink-0"
    >
      {DOTS_ANGLES.map((deg, idx) => {
        const rad = (deg * Math.PI) / 180;
        const cx = 12 + Math.cos(rad) * 8.4;
        const cy = 12 + Math.sin(rad) * 8.4;
        const opacity = 0.2 + (idx / (DOTS_ANGLES.length - 1)) * 0.8;
        const r = 1.15 + (idx / (DOTS_ANGLES.length - 1)) * 0.7;
        return <circle key={deg} cx={cx} cy={cy} r={r} fillOpacity={Number(opacity.toFixed(2))} />;
      })}
    </svg>
    {label && <span className="text-xs font-medium">{label}</span>}
  </span>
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
  return (
    <span
      role={active && label ? 'status' : undefined}
      aria-live={active && label ? 'polite' : undefined}
      className={`inline-flex items-center gap-1.5 ${className}`}
    >
      <RefreshCw
        className={`${iconCls} shrink-0 ${active ? 'animate-spin theme-accent-text' : ''}`}
        aria-hidden="true"
      />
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
