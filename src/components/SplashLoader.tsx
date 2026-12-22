import React, { useEffect } from 'react';
import { motion } from 'framer-motion';

export const SplashLoader: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  useEffect(() => {
    const timer = window.setTimeout(onDone, 2200);
    return () => window.clearTimeout(timer);
  }, [onDone]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] } }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between py-14 px-6 theme-canvas overflow-hidden"
    >
      {/* Subtle architectural radial glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, var(--accent-soft), transparent 58%)',
        }}
      />

      <div className="relative z-10 text-xs tracking-[0.22em] uppercase text-slate-400">
        Project Expo Portal
      </div>

      {/* Center Mark */}
      <div className="relative z-10 flex flex-col items-center text-center">
        {/* Animated concentric emblem */}
        <div className="relative w-20 h-20 mb-7 flex items-center justify-center">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 8, ease: 'linear', repeat: Infinity }}
            className="absolute inset-0 rounded-full border"
            style={{ borderColor: 'var(--accent-border)', borderTopColor: 'var(--accent)' }}
          />
          <motion.div
            animate={{ rotate: -360 }}
            transition={{ duration: 5.5, ease: 'linear', repeat: Infinity }}
            className="absolute inset-3 rounded-full border"
            style={{ borderColor: 'rgba(255,255,255,0.12)', borderBottomColor: 'var(--accent)' }}
          />
          <div
            className="w-3.5 h-3.5 rounded-sm rotate-45"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        </div>

        <motion.h1
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="text-4xl sm:text-5xl font-bold tracking-tight text-white"
        >
          Innovedge Club
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.18, duration: 0.45 }}
          className="mt-2.5 text-lg font-medium theme-accent-text tracking-wide"
        >
          Innovnexus
        </motion.p>

        {/* Smooth progress bar */}
        <div className="mt-8 w-48 h-[2px] bg-white/10 rounded-full overflow-hidden">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '0%' }}
            transition={{ duration: 2.0, ease: [0.22, 1, 0.36, 1] }}
            className="h-full w-full"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        </div>
      </div>

      {/* Bottom Faculty Coordinators */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.32, duration: 0.5 }}
        className="relative z-10 text-center"
      >
        <p className="text-[11px] uppercase tracking-[0.2em] text-slate-500 mb-2">
          Faculty Coordinators
        </p>
        <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-5 text-sm font-semibold text-slate-100">
          <span>Dr Denny Andrews</span>
          <span className="hidden sm:inline text-slate-600">·</span>
          <span>Dr Bhavya</span>
        </div>
        <button
          type="button"
          onClick={onDone}
          className="mt-5 text-[11px] text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
        >
          Enter now
        </button>
      </motion.div>
    </motion.div>
  );
};
