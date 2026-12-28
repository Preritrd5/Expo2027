import React from 'react';
import { WarmBackground } from '../WarmBackground.tsx';

export type CubeLoaderVariant = 'full-page' | 'section' | 'compact';
export type CubeLoaderSize = 'xs' | 'sm' | 'md' | 'lg' | number;

const SIZE_PIXEL_MAP: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 18,
  sm: 24,
  md: 72,
  lg: 100,
};

function resolveCubeClass(variant: CubeLoaderVariant, size?: CubeLoaderSize): {
  className: string;
  inlinePx?: number;
} {
  if (typeof size === 'number') {
    return { className: '', inlinePx: size };
  }
  if (size) {
    return { className: '', inlinePx: SIZE_PIXEL_MAP[size] };
  }
  if (variant === 'full-page') {
    return { className: 'w-[84px] h-[84px] sm:w-[104px] sm:h-[104px]' };
  }
  if (variant === 'section') {
    return { className: 'w-[72px] h-[72px] sm:w-[88px] sm:h-[88px]' };
  }
  return { className: '', inlinePx: 18 };
}

const CubeSvg: React.FC<{ className?: string; inlinePx?: number }> = ({
  className = '',
  inlinePx,
}) => (
  <svg
    viewBox="16 14 88 92"
    width={inlinePx}
    height={inlinePx}
    fill="none"
    aria-hidden="true"
    shapeRendering="geometricPrecision"
    className={`shrink-0 overflow-visible ${className}`}
  >
    {/* Left Face — Royal Blue (#2563EB) */}
    <path
      d="M 36 48 L 60 62 L 60 90 L 36 76 Z"
      fill="#2563EB"
      stroke="#1D4ED8"
      strokeWidth="0.6"
      strokeLinejoin="round"
      className="inx-cube-face-left"
    />
    {/* Right Face — Deep Navy (#142442) */}
    <path
      d="M 60 62 L 84 48 L 84 76 L 60 90 Z"
      fill="#142442"
      stroke="#2D4366"
      strokeWidth="0.6"
      strokeLinejoin="round"
      className="inx-cube-face-right"
    />
    {/* Top Face — Golden Yellow (#FFD447) */}
    <path
      d="M 60 34 L 84 48 L 60 62 L 36 48 Z"
      fill="#FFD447"
      stroke="#E5B82E"
      strokeWidth="0.6"
      strokeLinejoin="round"
      className="inx-cube-face-top"
    />
  </svg>
);

export interface CubeLoaderProps {
  variant?: CubeLoaderVariant;
  size?: CubeLoaderSize;
  message?: string;
  label?: string;
  accessibleLabel?: string;
  delayMs?: number;
  className?: string;
}

/**
 * Isometric 3-face cube assembly loader (#FFD447 top, #2563EB left, #142442 right).
 * Supports full-page (over stationary silver-blue waves), section, and compact button variants.
 */
export const CubeLoader: React.FC<CubeLoaderProps> = ({
  variant = 'section',
  size,
  message,
  label,
  accessibleLabel = 'Please wait...',
  delayMs,
  className = '',
}) => {
  const displayMessage = message ?? label;
  const resolvedDelay = delayMs ?? (variant === 'compact' ? 0 : 150);
  const { className: sizeCls, inlinePx } = resolveCubeClass(variant, size);
  const delayStyle =
    resolvedDelay > 0
      ? ({
          animationDelay: `${resolvedDelay}ms`,
        } as React.CSSProperties)
      : undefined;

  if (variant === 'compact') {
    return (
      <span
        role={displayMessage ? 'status' : undefined}
        aria-live={displayMessage ? 'polite' : undefined}
        aria-label={displayMessage || undefined}
        className={`inline-flex items-center gap-2 shrink-0 ${className}`}
      >
        <CubeSvg className={sizeCls} inlinePx={inlinePx} />
        {displayMessage && <span className="text-xs font-medium">{displayMessage}</span>}
      </span>
    );
  }

  if (variant === 'full-page') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={displayMessage || accessibleLabel}
        className={`relative min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 text-center overflow-hidden ${className}`}
      >
        <WarmBackground variant="portal" />
        <div
          style={delayStyle}
          className={`relative z-10 flex flex-col items-center justify-center gap-5 ${
            resolvedDelay > 0 ? 'inx-cube-delayed' : ''
          }`}
        >
          <CubeSvg className={sizeCls} inlinePx={inlinePx} />
          <p className="text-base sm:text-[17px] font-semibold tracking-tight text-[#142442] m-0">
            {displayMessage || accessibleLabel}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={displayMessage || accessibleLabel}
      style={delayStyle}
      className={`flex flex-col items-center justify-center gap-5 py-10 px-4 text-center ${
        resolvedDelay > 0 ? 'inx-cube-delayed' : ''
      } ${className}`}
    >
      <CubeSvg className={sizeCls} inlinePx={inlinePx} />
      {displayMessage ? (
        <p className="text-sm sm:text-[15px] font-semibold tracking-tight text-[var(--text-primary)] m-0">
          {displayMessage}
        </p>
      ) : (
        <span className="sr-only">{accessibleLabel}</span>
      )}
    </div>
  );
};
