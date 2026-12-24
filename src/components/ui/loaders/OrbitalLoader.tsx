import React from 'react';

export type OrbitalLoaderSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<OrbitalLoaderSize, string> = {
  sm: 'w-9 h-9',
  md: 'w-11 h-11 sm:w-[52px] sm:h-[52px]',
  lg: 'w-12 h-12 sm:w-14 sm:h-14',
};

/**
 * Minimalist concentric orbital roller for blocking startup/workspace initialization.
 * The center intentionally remains completely empty (never contains any logo or symbol).
 */
export const OrbitalLoader: React.FC<{
  size?: OrbitalLoaderSize;
  label?: string;
  accessibleLabel?: string;
  className?: string;
}> = ({
  size = 'md',
  label,
  accessibleLabel = 'Loading workspace',
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label || accessibleLabel}
    className={`inline-flex flex-col items-center justify-center gap-3 ${className}`}
  >
    <svg
      viewBox="0 0 56 56"
      fill="none"
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} shrink-0`}
    >
      {/* Subtle outer track */}
      <circle
        cx="28"
        cy="28"
        r="24"
        stroke="var(--border-subtle)"
        strokeWidth="2"
      />
      {/* Primary outer clockwise metallic gold arc */}
      <circle
        cx="28"
        cy="28"
        r="24"
        stroke="var(--accent-metallic)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray="58 94"
        className="inx-orbit-outer"
      />
      {/* Secondary inner counter-clockwise deep gold arc */}
      <circle
        cx="28"
        cy="28"
        r="16.5"
        stroke="var(--accent)"
        strokeOpacity="0.85"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="34 72"
        className="inx-orbit-inner"
      />
    </svg>
    {label && (
      <p className="text-sm font-medium text-[var(--text-secondary)] tracking-tight">
        {label}
      </p>
    )}
    {!label && <span className="sr-only">{accessibleLabel}</span>}
  </div>
);

export const WorkspaceInitFallback: React.FC<{ label?: string }> = ({
  label = 'Loading your workspace...',
}) => (
  <div className="min-h-[calc(100dvh-4rem)] theme-canvas flex items-center justify-center px-4">
    <OrbitalLoader size="md" label={label} />
  </div>
);
