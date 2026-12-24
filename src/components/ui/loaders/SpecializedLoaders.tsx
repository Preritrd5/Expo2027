import React, { useEffect, useState } from 'react';
import { Camera, ImageOff } from 'lucide-react';
import { CircularLoader } from './Spinners.tsx';

/**
 * Image wrapper with aspect-matched shimmer placeholder, smooth load transition,
 * and broken-image prevention. Never applied to the official INNOVEDGE logo.
 */
export const ImagePlaceholder: React.FC<{
  src: string;
  alt: string;
  className?: string;
  wrapperClassName?: string;
  loading?: 'eager' | 'lazy';
  decoding?: 'sync' | 'async';
}> = ({
  src,
  alt,
  className = 'w-full h-full object-cover object-center',
  wrapperClassName = 'relative w-full h-full overflow-hidden',
  loading = 'lazy',
  decoding = 'async',
}) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [src]);

  return (
    <div className={wrapperClassName}>
      {!loaded && !failed && (
        <div aria-hidden="true" className="absolute inset-0 inx-skeleton" />
      )}
      {failed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[var(--bg-canvas-subtle)] text-[var(--text-subtle)] text-xs p-4 text-center">
          <ImageOff className="w-5 h-5" aria-hidden="true" />
          <span>Image unavailable</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          decoding={decoding}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`${className} transition-opacity duration-300 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
};

/**
 * QR generation placeholder with corner framing and scanning beam (non-scannable abstract matrix).
 * Replaced completely once real QR PNG dataUrl renders.
 */
export const QRLoader: React.FC<{
  size?: number;
  label?: string;
  className?: string;
}> = ({ size = 160, label = 'Generating QR code...', className = '' }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    style={{ width: size, height: size }}
    className={`relative rounded-[var(--radius-sm)] bg-[var(--bg-canvas-subtle)] border border-[var(--border-default)] p-2.5 flex flex-col items-center justify-center overflow-hidden ${className}`}
  >
    {/* Corner markers */}
    <span aria-hidden="true" className="absolute top-2 left-2 w-3.5 h-3.5 border-t-2 border-l-2 border-[var(--accent)]" />
    <span aria-hidden="true" className="absolute top-2 right-2 w-3.5 h-3.5 border-t-2 border-r-2 border-[var(--accent)]" />
    <span aria-hidden="true" className="absolute bottom-2 left-2 w-3.5 h-3.5 border-b-2 border-l-2 border-[var(--accent)]" />
    <span aria-hidden="true" className="absolute bottom-2 right-2 w-3.5 h-3.5 border-b-2 border-r-2 border-[var(--accent)]" />

    {/* Abstract non-scannable grid */}
    <div aria-hidden="true" className="grid grid-cols-5 gap-1.5 w-3/5 h-3/5 opacity-30">
      {[1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1].map((cell, i) => (
        <span
          key={i}
          className={`rounded-[2px] ${cell ? 'bg-[var(--text-muted)]' : 'bg-transparent'}`}
        />
      ))}
    </div>

    {/* Horizontal scanning accent line */}
    <div
      aria-hidden="true"
      className="absolute inset-x-3 top-0 h-0.5 inx-qr-scanline rounded-full"
      style={{ backgroundColor: 'var(--accent)' }}
    />

    <span className="sr-only">{label}</span>
  </div>
);

/**
 * Ripple loader for Volunteer camera permission & hardware initialization.
 */
export const RippleLoader: React.FC<{
  label?: string;
  onCancel?: () => void;
}> = ({ label = 'Initializing camera...', onCancel }) => (
  <div
    role="status"
    aria-live="polite"
    className="flex flex-col items-center justify-center gap-3 py-6 px-4 text-center"
  >
    <div className="relative w-20 h-20 flex items-center justify-center" aria-hidden="true">
      <span className="absolute inset-0 rounded-full border border-[var(--accent)] inx-ripple-ring" />
      <span
        className="absolute inset-0 rounded-full border border-[var(--accent)] inx-ripple-ring"
        style={{ animationDelay: '550ms' }}
      />
      <span
        className="absolute inset-0 rounded-full border border-[var(--accent)] inx-ripple-ring"
        style={{ animationDelay: '1100ms' }}
      />
      <span className="relative z-10 w-11 h-11 rounded-full theme-accent-soft border flex items-center justify-center">
        <Camera className="w-5 h-5" />
      </span>
    </div>
    <p className="text-xs font-medium text-[var(--text-secondary)]">{label}</p>
    {onCancel && (
      <button
        type="button"
        onClick={onCancel}
        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] underline cursor-pointer"
      >
        Cancel initialization
      </button>
    )}
  </div>
);

/**
 * Minimal folded-corner SVG document outline with animated horizontal lines for PDF exports.
 */
export const DocumentLoader: React.FC<{
  variant?: 'inline' | 'panel';
  label?: string;
  className?: string;
}> = ({ variant = 'inline', label, className = '' }) => {
  const size = variant === 'panel' ? 40 : 16;
  return (
    <span
      role={label ? 'status' : undefined}
      aria-live={label ? 'polite' : undefined}
      className={`inline-flex ${variant === 'panel' ? 'flex-col' : ''} items-center gap-2 ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <line
          x1="8"
          y1="12.5"
          x2="16"
          y2="12.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="inx-doc-line-anim"
        />
        <line
          x1="8"
          y1="16"
          x2="14"
          y2="16"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="inx-doc-line-anim"
          style={{ animationDelay: '220ms' }}
        />
      </svg>
      {label && <span className="text-xs font-medium">{label}</span>}
    </span>
  );
};

/**
 * Landscape certificate outline illustration (no official logo or signatures).
 */
export const CertificateLoader: React.FC<{
  variant?: 'inline' | 'panel';
  label?: string;
  className?: string;
}> = ({ variant = 'inline', label = 'Generating certificate...', className = '' }) => {
  if (variant === 'inline') {
    return (
      <span className={`inline-flex items-center gap-2 ${className}`}>
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
          <rect x="2.5" y="4.5" width="19" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <line
            x1="6"
            y1="9.5"
            x2="14"
            y2="9.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="inx-doc-line-anim"
          />
          <line
            x1="6"
            y1="13"
            x2="12"
            y2="13"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="inx-doc-line-anim"
            style={{ animationDelay: '200ms' }}
          />
          <circle cx="17" cy="13.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        {label && <span>{label}</span>}
      </span>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-[var(--radius-md)] theme-canvas-subtle border border-[var(--border-default)] p-5 flex flex-col items-center justify-center gap-3 text-center ${className}`}
    >
      <svg width={88} height={62} viewBox="0 0 88 62" fill="none" aria-hidden="true">
        <rect
          x="2"
          y="2"
          width="84"
          height="58"
          rx="4"
          fill="var(--bg-surface)"
          stroke="var(--border-default)"
          strokeWidth="1.5"
        />
        <rect
          x="6"
          y="6"
          width="76"
          height="50"
          rx="2"
          stroke="var(--accent)"
          strokeOpacity="0.4"
          strokeWidth="1"
        />
        <rect
          x="24"
          y="14"
          width="40"
          height="3.5"
          rx="1.5"
          fill="var(--accent)"
          className="inx-doc-line-anim"
        />
        <rect
          x="18"
          y="24"
          width="52"
          height="3"
          rx="1.5"
          fill="var(--text-muted)"
          className="inx-doc-line-anim"
          style={{ animationDelay: '180ms' }}
        />
        <rect
          x="24"
          y="31"
          width="40"
          height="2.5"
          rx="1.25"
          fill="var(--text-subtle)"
          className="inx-doc-line-anim"
          style={{ animationDelay: '340ms' }}
        />
        <circle cx="44" cy="45" r="5" stroke="var(--accent)" strokeWidth="1.6" />
        <path d="M41.5 49l-1 5 3.5-1.5 3.5 1.5-1-5" stroke="var(--accent)" strokeWidth="1.3" />
      </svg>
      <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
        <CircularLoader size={14} className="theme-accent-text" />
        <span>{label}</span>
      </div>
    </div>
  );
};

/**
 * Genuine progress panel supporting determinate counts/percentages or indeterminate movement.
 */
export const BatchProgressPanel: React.FC<{
  stage: string;
  completed?: number;
  total?: number;
  percent?: number;
  indeterminate?: boolean;
  className?: string;
}> = ({ stage, completed, total, percent, indeterminate = false, className = '' }) => {
  const hasCounts =
    typeof completed === 'number' && typeof total === 'number' && total > 0;
  const computedPct =
    typeof percent === 'number'
      ? Math.min(100, Math.max(0, Math.round(percent)))
      : hasCounts
        ? Math.min(100, Math.max(0, Math.round((completed / total) * 100)))
        : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-[var(--radius-sm)] theme-canvas-subtle border border-[var(--border-subtle)] p-3.5 space-y-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[var(--text-primary)] truncate">{stage}</span>
        {computedPct !== null && !indeterminate && (
          <span className="font-mono font-semibold theme-accent-text tabular-nums shrink-0">
            {computedPct}%
          </span>
        )}
      </div>

      <div
        role="progressbar"
        aria-label={stage}
        aria-valuenow={!indeterminate && computedPct !== null ? computedPct : undefined}
        aria-valuemin={!indeterminate && computedPct !== null ? 0 : undefined}
        aria-valuemax={!indeterminate && computedPct !== null ? 100 : undefined}
        className="relative h-2 rounded-[var(--radius-full)] bg-[var(--bg-interactive-active)] overflow-hidden"
      >
        {indeterminate || computedPct === null ? (
          <div
            className="h-full w-1/2 rounded-[var(--radius-full)] inx-top-progress-indeterminate"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        ) : (
          <div
            className="h-full rounded-[var(--radius-full)] transition-[width] duration-200 ease-out"
            style={{ width: `${computedPct}%`, backgroundColor: 'var(--accent)' }}
          />
        )}
      </div>

      {hasCounts && (
        <p className="text-[11px] text-[var(--text-subtle)] font-mono tabular-nums">
          {completed} of {total} completed
        </p>
      )}
    </div>
  );
};
