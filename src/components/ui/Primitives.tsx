import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { generateQrDataUrl } from '../../lib/pdfUtils.ts';

export const QRImage: React.FC<{ value: string; size?: number; alt?: string; className?: string }> = ({
  value,
  size = 160,
  alt = 'QR Code',
  className = '',
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    void generateQrDataUrl(value, size * 2).then((url) => {
      if (active) setDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className={`rounded-lg bg-slate-800/70 animate-pulse ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      className={`rounded-lg bg-white p-1.5 ${className}`}
    />
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-2xl', children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`relative z-10 w-full ${maxWidth} rounded-xl theme-surface shadow-2xl overflow-hidden my-auto`}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
              <div>
                <h3 className="text-lg font-semibold text-white">{title}</h3>
                {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export const Toast: React.FC<{
  toast: { type: 'success' | 'error'; message: string } | null;
  onDismiss: () => void;
}> = ({ toast, onDismiss }) => {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDismiss, 3800);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.18 }}
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-lg border text-sm shadow-xl ${
            toast.type === 'success'
              ? 'theme-elevated theme-accent-soft text-slate-100'
              : 'bg-[#1D1018] border-rose-500/40 text-rose-100'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 theme-accent-text shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const SkeletonRows: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <div className="space-y-2.5 py-2">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="h-11 rounded-lg bg-white/[0.04] animate-pulse" />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="py-12 px-6 text-center border border-dashed border-white/[0.12] rounded-xl bg-white/[0.015]">
    <h4 className="text-base font-semibold text-white">{title}</h4>
    <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 px-4 py-2 text-sm font-semibold rounded-lg theme-accent-btn transition-colors cursor-pointer"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const Field: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-slate-300">{label}</span>
      {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
    </div>
    {children}
  </label>
);

export const inputClass =
  'w-full rounded-lg bg-black/35 border border-white/[0.12] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors';

export const buttonPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg theme-accent-btn disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export const buttonSecondary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-white/[0.06] text-slate-100 hover:bg-white/[0.1] border border-white/[0.08] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer';

export const buttonDanger =
  'inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer';
