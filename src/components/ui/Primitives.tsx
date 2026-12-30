import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Info,
  Search,
} from 'lucide-react';
import {
  EASE_REFINED,
  SPRING_LIQUID,
  SPRING_SNAPPY,
  modalBackdrop,
  modalPanel,
  toastSlide,
  usePrefersReducedMotion,
} from '../../lib/motion.ts';
import { generateQrDataUrl } from '../../lib/qrUtils.ts';
import { BrandLogo } from './BrandLogo.tsx';
import {
  LiquidRippleLayer,
  type LiquidRippleVariant,
  useLiquidRipple,
} from './LiquidRipple.tsx';
import {
  CubeLoader,
  QRLoader,
  Skeleton,
  SuccessCheckmark,
} from './loaders/index.ts';

/* ==========================================================================
   BRAND IDENTITY
   ========================================================================== */
export { BrandLogo };

export const BrandMark: React.FC<{
  showText?: boolean;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  priority?: boolean;
}> = ({ showText = true, subtitle, size = 'md', priority = false }) => {
  const mappedSize = size === 'sm' ? 'sm' : size === 'lg' ? 'sidebar' : 'nav';
  return (
    <BrandLogo
      size={mappedSize}
      variant={showText ? 'lockup' : 'mark'}
      showWordmark={showText}
      subtitle={subtitle}
      priority={priority}
    />
  );
};

/* ==========================================================================
   BUTTON SYSTEM & SHARED CLASS TOKENS
   ========================================================================== */
export const inputClass =
  'w-full min-w-0 min-h-[48px] rounded-[var(--radius-input)] bg-[var(--bg-input)] border border-[var(--border-default)] hover:border-[var(--border-strong)] px-3.5 sm:px-4 py-2.5 text-base md:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none focus:border-[var(--focus-outline)] focus:ring-2 focus:ring-[var(--focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,box-shadow] duration-150';

export const readOnlyInputClass =
  'w-full min-w-0 min-h-[48px] rounded-[var(--radius-input)] bg-[var(--bg-canvas-subtle)] border border-[var(--border-subtle)] px-3.5 sm:px-4 py-2.5 text-base md:text-[15px] font-medium text-[var(--text-secondary)] placeholder:text-[var(--text-placeholder)] focus:outline-none cursor-default select-text transition-[background-color,border-color] duration-150';

export const selectClass =
  'w-full min-w-0 min-h-[48px] max-w-full rounded-[var(--radius-input)] bg-[var(--bg-input)] border border-[var(--border-default)] hover:border-[var(--border-strong)] px-3.5 py-2 text-base md:text-[15px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-outline)] focus:ring-2 focus:ring-[var(--focus-ring)] disabled:opacity-55 disabled:cursor-not-allowed transition-[background-color,border-color,box-shadow] duration-150';

export const selectCompactClass =
  'min-h-[44px] sm:min-h-[38px] max-w-full rounded-[var(--radius-input)] bg-[var(--bg-input)] border border-[var(--border-default)] hover:border-[var(--border-strong)] px-3 py-1.5 text-base md:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--focus-outline)] focus:ring-2 focus:ring-[var(--focus-ring)] disabled:opacity-50 disabled:cursor-not-allowed transition-[background-color,border-color,box-shadow] duration-150';

export const buttonPrimary =
  'btn-primary inline-flex items-center justify-center gap-2 min-h-[50px] px-5 py-2.5 text-base font-semibold rounded-[var(--radius-button)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer';

export const buttonSecondary =
  'inline-flex items-center justify-center gap-2 min-h-[50px] px-5 py-2.5 text-base font-semibold rounded-[var(--radius-button)] solid-button disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer';

export const buttonOutline =
  'inline-flex items-center justify-center gap-2 min-h-[50px] px-5 py-2.5 text-base font-semibold rounded-[var(--radius-button)] bg-transparent text-[var(--btn-outline-text)] hover:bg-[var(--btn-outline-hover-bg)] border border-[var(--btn-outline-border)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer';

export const buttonGhost =
  'inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 py-2 text-[15px] font-medium rounded-[var(--radius-button)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-heading)] hover:bg-[var(--bg-interactive-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer';

export const buttonDanger =
  'inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 py-2 text-[14px] font-semibold rounded-[var(--radius-button)] bg-[#DC2626] text-[#FFFFFF] hover:bg-[#B91C1C] border border-[#EF4444] disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer';

export type ButtonVariant = 'primary' | 'secondary' | 'gold' | 'outline' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingIcon?: React.ReactNode;
}

const VARIANT_MAP: Record<ButtonVariant, string> = {
  primary: 'theme-accent-btn font-semibold',
  secondary: 'solid-button font-semibold',
  gold: 'theme-gold-btn font-semibold',
  outline:
    'bg-transparent text-[var(--btn-outline-text)] hover:bg-[var(--btn-outline-hover-bg)] hover:-translate-y-0.5 border border-[var(--btn-outline-border)] font-semibold',
  ghost:
    'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-heading)] hover:bg-[var(--bg-interactive-hover)] font-medium',
  danger:
    'bg-[#DC2626] text-[#FFFFFF] hover:bg-[#B91C1C] hover:-translate-y-0.5 border border-[#EF4444] font-semibold shadow-sm',
  success:
    'bg-[#15803D] text-[#FFFFFF] hover:bg-[#166534] hover:-translate-y-0.5 border border-[#22C55E] font-semibold shadow-sm',
};

const SIZE_MAP: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] sm:min-h-[42px] px-3.5 sm:px-4 py-2 text-[14px] gap-2',
  md: 'min-h-[48px] sm:min-h-[50px] px-4 sm:px-5 py-2.5 text-[15px] sm:text-base gap-2',
  lg: 'min-h-[52px] sm:min-h-[54px] px-5 sm:px-6 py-3 text-base sm:text-[17px] gap-2.5',
  icon: 'min-h-[44px] min-w-[44px] p-2.5 text-base',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  loadingIcon,
  disabled,
  className = '',
  children,
  type = 'button',
  onPointerDown,
  onKeyDown,
  ...rest
}) => {
  const isDisabled = Boolean(disabled || loading);
  const rippleVariant: LiquidRippleVariant = size === 'icon' ? 'icon' : variant;
  const { ripples, onPointerDown: triggerRipple, onKeyDown: triggerKeyRipple } =
    useLiquidRipple(isDisabled);

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      onPointerDown={(e) => {
        triggerRipple(e);
        onPointerDown?.(e);
      }}
      onKeyDown={(e) => {
        triggerKeyRipple(e);
        onKeyDown?.(e);
      }}
      className={`inx-liquid-btn inline-flex items-center justify-center rounded-[var(--radius-button)] transition-[background-color,border-color,color,transform,box-shadow,opacity] duration-150 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.975] disabled:active:scale-100 disabled:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_MAP[variant]} ${SIZE_MAP[size]} ${className}`}
      {...rest}
    >
      <LiquidRippleLayer ripples={ripples} variant={rippleVariant} />
      {loading && (loadingIcon ?? <CubeLoader variant="compact" size={16} />)}
      {children}
    </button>
  );
};

/* ==========================================================================
   STATUS BADGES, ALERTS, CARDS & PROGRESS
   ========================================================================== */
export type BadgeVariant =
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'pending'
  | 'completed';

const BADGE_STYLE: Record<BadgeVariant, React.CSSProperties> = {
  accent: {
    backgroundColor: 'var(--accent-soft)',
    borderColor: 'var(--accent-border)',
    color: 'var(--accent)',
  },
  success: {
    backgroundColor: 'var(--status-success-bg)',
    borderColor: 'var(--status-success-border)',
    color: 'var(--status-success-text)',
  },
  completed: {
    backgroundColor: 'var(--status-completed-bg)',
    borderColor: 'var(--status-completed-border)',
    color: 'var(--status-completed-text)',
  },
  warning: {
    backgroundColor: 'var(--status-warning-bg)',
    borderColor: 'var(--status-warning-border)',
    color: 'var(--status-warning-text)',
  },
  pending: {
    backgroundColor: 'var(--status-pending-bg)',
    borderColor: 'var(--status-pending-border)',
    color: 'var(--status-pending-text)',
  },
  danger: {
    backgroundColor: 'var(--status-danger-bg)',
    borderColor: 'var(--status-danger-border)',
    color: 'var(--status-danger-text)',
  },
  info: {
    backgroundColor: 'var(--status-info-bg)',
    borderColor: 'var(--status-info-border)',
    color: 'var(--status-info-text)',
  },
  neutral: {
    backgroundColor: 'var(--status-neutral-bg)',
    borderColor: 'var(--status-neutral-border)',
    color: 'var(--status-neutral-text)',
  },
};

export const Badge: React.FC<{
  variant?: BadgeVariant;
  className?: string;
  children: React.ReactNode;
}> = ({ variant = 'neutral', className = '', children }) => (
  <span
    style={BADGE_STYLE[variant]}
    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-xs)] border text-[13px] font-semibold whitespace-nowrap ${className}`}
  >
    {children}
  </span>
);

export const Alert: React.FC<{
  variant?: 'error' | 'warning' | 'success' | 'info';
  children: React.ReactNode;
  className?: string;
}> = ({ variant = 'info', children, className = '' }) => {
  const map = {
    error: {
      style: BADGE_STYLE.danger,
      Icon: AlertCircle,
      role: 'alert' as const,
    },
    warning: {
      style: BADGE_STYLE.warning,
      Icon: AlertTriangle,
      role: 'status' as const,
    },
    success: {
      style: BADGE_STYLE.success,
      Icon: CheckCircle2,
      role: 'status' as const,
    },
    info: {
      style: BADGE_STYLE.info,
      Icon: Info,
      role: 'status' as const,
    },
  }[variant];

  const Icon = map.Icon;

  return (
    <div
      role={map.role}
      style={map.style}
      className={`flex items-start gap-3 rounded-[var(--radius-md)] border px-4 py-3 text-[15px] leading-relaxed ${className}`}
    >
      <Icon className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
};

export const Card: React.FC<{
  padding?: 'none' | 'sm' | 'md' | 'lg';
  variant?: 'card' | 'hero' | 'content' | 'decorative';
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({
  padding = 'md',
  variant = 'card',
  interactive = false,
  className = '',
  children,
}) => {
  const pad =
    padding === 'none'
      ? ''
      : padding === 'sm'
        ? 'p-4 sm:p-5'
        : padding === 'lg'
          ? 'p-6 sm:p-7'
          : 'p-5 sm:p-6';

  const variantClass =
    variant === 'hero'
      ? 'navy-card navy-hero'
      : variant === 'content'
        ? 'navy-content'
        : variant === 'decorative'
          ? 'surface-decorative'
          : 'navy-card';

  return (
    <div
      className={`${variantClass} ${
        interactive ? 'navy-interactive' : ''
      } ${pad} ${className}`}
    >
      {children}
    </div>
  );
};

export const ProgressBar: React.FC<{
  value: number;
  max?: number;
  label?: string;
}> = ({ value, max = 100, label }) => {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2.5 rounded-[var(--radius-full)] bg-[var(--border-subtle)] overflow-hidden"
    >
      <div
        className="h-full rounded-[var(--radius-full)] transition-[width] duration-300 ease-out"
        style={{ width: `${pct}%`, background: 'var(--accent-gold-gradient)' }}
      />
    </div>
  );
};

/* ==========================================================================
   ANIMATED NUMBER (Smooth count-up & delta transition, zero re-render reset)
   ========================================================================== */
export const AnimatedNumber: React.FC<{
  value: number;
  active?: boolean;
  durationMs?: number;
  suffix?: string;
  className?: string;
}> = ({ value, active = true, durationMs = 520, suffix = '', className = '' }) => {
  const reducedMotion = usePrefersReducedMotion();
  const [display, setDisplay] = useState<number>(reducedMotion || !active ? value : 0);
  const currentRef = useRef<number>(reducedMotion || !active ? value : 0);
  const hasAnimatedRef = useRef<boolean>(false);

  useEffect(() => {
    if (reducedMotion) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }
    if (!active) return;

    const from = hasAnimatedRef.current ? currentRef.current : 0;
    hasAnimatedRef.current = true;
    if (from === value) {
      setDisplay(value);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (value - from) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        currentRef.current = value;
        setDisplay(value);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, active, durationMs, reducedMotion]);

  return (
    <span className={`tabular-nums ${className}`}>
      {display}
      {suffix}
    </span>
  );
};

/* ==========================================================================
   NAVIGATION TABS & SEARCH
   ========================================================================== */
export const TabGroup: React.FC<{
  tabs: Array<{ id: string; label: string }>;
  activeId: string;
  onChange: (id: string) => void;
  fullWidth?: boolean;
  compact?: boolean;
  ariaLabel?: string;
}> = ({ tabs, activeId, onChange, fullWidth = false, compact = false, ariaLabel = 'Sections' }) => {
  const groupId = useId();
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div className={fullWidth && compact ? 'inx-tabgroup-compact-wrap' : 'w-fit max-w-full min-w-0'}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`${
          fullWidth && compact
            ? 'inx-tabgroup-compact'
            : `flex flex-wrap max-w-full items-center ${fullWidth ? 'w-full' : 'w-fit'}`
        } gap-1 p-1.5 rounded-[var(--radius-md)] theme-canvas-subtle`}
      >
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.id)}
              className={`relative min-w-0 ${
                fullWidth
                  ? compact
                    ? 'w-full'
                    : 'flex-1 min-w-[96px]'
                  : 'shrink-0'
              } ${
                compact
                  ? 'min-h-[36px] px-2 py-1.5 text-xs sm:text-[13px]'
                  : 'min-h-[42px] px-3.5 sm:px-4 py-2 text-sm sm:text-[15px]'
              } rounded-[var(--radius-sm)] transition-colors duration-150 cursor-pointer whitespace-nowrap truncate text-center ${
                active
                  ? 'text-[#FFFFFF] font-bold'
                  : 'text-[var(--text-secondary)] font-medium hover:text-[var(--text-heading)]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={`tab-pill-${groupId}`}
                  transition={reducedMotion ? { duration: 0 } : SPRING_LIQUID}
                  className="absolute inset-0 rounded-[var(--radius-sm)] bg-gradient-to-br from-[#307BFF] to-[#1854E8] border border-[rgba(165,211,255,0.65)] shadow-[0_6px_16px_rgba(37,99,235,0.28),inset_0_1px_0_rgba(255,255,255,0.38)]"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const SearchInput: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}> = ({ value, onChange, placeholder = 'Search...', ariaLabel = 'Search', className = '' }) => (
  <div className={`relative ${className}`}>
    <Search
      className="w-[18px] h-[18px] text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
      aria-hidden="true"
    />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={`${inputClass} pl-10 ${value ? 'pr-10' : ''}`}
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        aria-label="Clear search"
        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    )}
  </div>
);

/* ==========================================================================
   QR IMAGE
   ========================================================================== */
export const QRImage: React.FC<{ value: string; size?: number; alt?: string; className?: string }> = ({
  value,
  size = 160,
  alt = 'QR Code',
  className = '',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let active = true;
    setDataUrl('');
    setFailed(false);
    void generateQrDataUrl(value, size * 2)
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [value, size, retryTick]);

  if (failed) {
    return (
      <div
        role="alert"
        style={{ width: size, height: size }}
        className={`rounded-[var(--radius-sm)] bg-[var(--bg-canvas-subtle)] border border-[var(--status-danger-border)] p-3 flex flex-col items-center justify-center text-center gap-2 ${className}`}
      >
        <p className="text-[11px] text-[var(--status-danger-text)]">QR generation failed</p>
        <button
          type="button"
          onClick={() => setRetryTick((n) => n + 1)}
          className="text-[11px] font-medium theme-accent-text underline cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!dataUrl) {
    return <QRLoader size={size} className={className} />;
  }
  return (
    <motion.img
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2, ease: EASE_REFINED }}
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      style={{ imageRendering: 'pixelated' }}
      className={`max-w-full h-auto aspect-square rounded-[var(--radius-sm)] bg-white p-1.5 border border-[var(--border-subtle)] ${className}`}
    />
  );
};

/* ==========================================================================
   ACCESSIBLE MODAL & CONFIRMATION DIALOG
   ========================================================================== */
export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerContent?: React.ReactNode;
  hideHeader?: boolean;
  noBodyPadding?: boolean;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  title,
  subtitle,
  headerContent,
  hideHeader = false,
  noBodyPadding = false,
  maxWidth = 'max-w-2xl',
  children,
}) => {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(document.activeElement)) return;
      const focusable = panel.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      (focusable ?? panel).focus();
    }, 10);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const items = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          style={{
            zIndex: 'var(--z-modal)',
            paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          }}
        >
          <motion.div
            variants={modalBackdrop}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0"
            style={{ backgroundColor: 'var(--bg-backdrop)' }}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={hideHeader ? undefined : titleId}
            aria-label={hideHeader ? title : undefined}
            aria-describedby={!hideHeader && subtitle ? descId : undefined}
            tabIndex={-1}
            variants={modalPanel}
            initial="hidden"
            animate="visible"
            exit="exit"
            className={`relative z-10 w-full ${maxWidth} max-h-[92dvh] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col rounded-t-[24px] rounded-b-none sm:rounded-[var(--radius-modal)] dark-surface theme-elevated overflow-hidden sm:my-auto focus:outline-none`}
            style={{ boxShadow: 'var(--shadow-lg)' }}
          >
            {!hideHeader && (
              <div className="shrink-0 flex items-start justify-between gap-3 sm:gap-4 px-4 sm:px-7 py-3.5 sm:py-5 border-b border-[#32466A]">
                <div className="min-w-0 flex-1">
                  {headerContent ? (
                    <div className="space-y-2.5">
                      {headerContent}
                      <div>
                        <h3 id={titleId} className="type-section-title text-[#FFFFFF] break-words">
                          {title}
                        </h3>
                        {subtitle && (
                          <p id={descId} className="type-caption text-[#B0BDD1] mt-1 break-words">
                            {subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 id={titleId} className="type-section-title text-[#FFFFFF] break-words">
                        {title}
                      </h3>
                      {subtitle && (
                        <p id={descId} className="type-caption text-[#B0BDD1] mt-1 break-words">
                          {subtitle}
                        </p>
                      )}
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close dialog"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[var(--radius-sm)] text-[#B0BDD1] hover:text-[#FFFFFF] hover:bg-[#2F466E] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
            )}
            <div
              className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${noBodyPadding ? '' : 'p-4 sm:p-7'}`}
              style={
                noBodyPadding
                  ? undefined
                  : { paddingBottom: 'max(1.125rem, env(safe-area-inset-bottom))' }
              }
            >
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  busy = false,
}) => (
  <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
    <div className="space-y-5">
      <p className="type-body-sm text-[#D0DDEE] leading-relaxed">{description}</p>
      <div className="flex flex-wrap justify-end gap-2.5">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" size="md" loading={busy} onClick={() => void onConfirm()}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  </Modal>
);

/* ==========================================================================
   TOAST NOTIFICATION
   ========================================================================== */
export const Toast: React.FC<{
  toast: { id?: number; type: 'success' | 'error'; message: string } | null;
  onDismiss: () => void;
}> = ({ toast, onDismiss }) => {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => onDismissRef.current(), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <AnimatePresence mode="wait">
      {toast && (
        <motion.div
          key={toast.id ?? `${toast.type}-${toast.message}`}
          role="status"
          aria-live="polite"
          variants={toastSlide}
          initial="hidden"
          animate="visible"
          exit="exit"
          style={{
            zIndex: 'var(--z-toast)',
            boxShadow: 'var(--shadow-floating)',
            backgroundColor: '#213454',
            borderColor: toast.type === 'success' ? '#2A6F5E' : '#8A3948',
            color: '#FFFFFF',
            bottom: 'max(1.25rem, env(safe-area-inset-bottom))',
          }}
          className="dark-surface fixed left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md flex items-center gap-3 px-4 py-3.5 rounded-[var(--radius-md)] border text-[15px]"
        >
          {toast.type === 'success' ? (
            <SuccessCheckmark size={18} className="shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-[var(--status-danger-text)] shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="p-1 rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive)] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/* ==========================================================================
   LOADING, EMPTY & FORM FIELD PRIMITIVES
   ========================================================================== */
export const SkeletonRows: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <div className="space-y-2.5 py-2" aria-busy="true" aria-label="Loading content">
    {Array.from({ length: count }).map((_, i) => (
      <Skeleton key={i} className="h-11 w-full" rounded="sm" />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}> = ({ title, description, actionLabel, onAction, icon }) => (
  <div className="empty-state">
    <svg
      aria-hidden="true"
      viewBox="0 0 800 220"
      className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-36 opacity-25"
      fill="none"
    >
      <path d="M0 160 Q 220 90 460 155 T 800 120" stroke="#85AEDB" strokeWidth="1.4" />
      <path d="M0 190 Q 300 130 560 185 T 800 155" stroke="#FFD447" strokeWidth="1.1" />
    </svg>
    <div className="relative z-10 empty-state-icon" aria-hidden="true">
      {icon ?? <Info className="w-8 h-8" />}
    </div>
    <div className="relative z-10 space-y-2 max-w-2xl">
      <h4 className="text-[22px] sm:text-[26px] font-bold text-[var(--text-heading)] leading-tight">
        {title}
      </h4>
      <p className="text-[15.5px] sm:text-[16.5px] leading-relaxed text-[var(--text-secondary)]">
        {description}
      </p>
    </div>
    {actionLabel && onAction && (
      <div className="relative z-10 pt-2">
        <Button variant="primary" size="md" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    )}
  </div>
);

export const Field: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}> = ({ label, required = false, hint, error, children }) => (
  <label className="block w-full space-y-1.5 min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 min-h-[22px]">
      <span className="type-label leading-snug inline-flex items-center">
        <span>{label}</span>
        {required && (
          <span className="ml-1 text-[#FFD447] font-bold" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {hint && (
        <span className="text-[12.5px] text-[var(--text-muted)] text-right leading-snug">{hint}</span>
      )}
    </div>
    {children}
    {error && (
      <p className="text-sm text-[var(--status-danger-text)]" role="alert">
        {error}
      </p>
    )}
  </label>
);
