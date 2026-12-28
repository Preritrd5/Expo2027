import { useEffect, useState } from 'react';
import type { Transition, Variants } from 'framer-motion';

/* ==========================================================================
   EASING CURVES & SPRING CONFIGURATIONS
   ========================================================================== */
export const EASE_STANDARD: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const EASE_EXIT: [number, number, number, number] = [0.4, 0, 1, 1];
export const EASE_IN_OUT: [number, number, number, number] = [0.4, 0, 0.2, 1];
export const EASE_REFINED: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

export const SPRING_SOFT: Transition = {
  type: 'spring',
  stiffness: 300,
  damping: 28,
  mass: 0.9,
};

export const SPRING_LIQUID: Transition = {
  type: 'spring',
  stiffness: 280,
  damping: 25,
  mass: 0.8,
};

/* ==========================================================================
   DURATION & STAGGER HIERARCHY
   ========================================================================== */
export const DURATION = {
  instant: 0.1,
  button: 0.15,
  hover: 0.18,
  component: 0.24,
  modal: 0.26,
  page: 0.34,
  section: 0.45,
  hero: 0.65,
} as const;

export const STAGGER = {
  fast: 0.04,
  base: 0.06,
  hero: 0.065,
} as const;

export const VIEWPORT_ONCE = {
  once: true,
  amount: 0.12,
} as const;

/* ==========================================================================
   SHARED TRANSITIONS
   ========================================================================== */
export const TRANSITION_FAST: Transition = {
  duration: DURATION.button,
  ease: EASE_STANDARD,
};

export const TRANSITION_BASE: Transition = {
  duration: DURATION.component,
  ease: EASE_STANDARD,
};

export const TRANSITION_MODAL: Transition = {
  duration: DURATION.modal,
  ease: EASE_STANDARD,
};

export const TRANSITION_PAGE: Transition = {
  duration: DURATION.page,
  ease: EASE_REFINED,
};

/* ==========================================================================
   REUSABLE FRAMER MOTION VARIANTS (Transform & Opacity only)
   ========================================================================== */
export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: TRANSITION_FAST },
  exit: { opacity: 0, transition: { duration: DURATION.instant, ease: EASE_EXIT } },
};

export const fadeInUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: DURATION.section, ease: EASE_STANDARD } },
};

export const fadeInDown: Variants = {
  hidden: { opacity: 0, y: -10 },
  visible: { opacity: 1, y: 0, transition: { duration: DURATION.component, ease: EASE_STANDARD } },
};

export const slideInRight: Variants = {
  hidden: { opacity: 0, x: 16 },
  visible: { opacity: 1, x: 0, transition: { duration: DURATION.component, ease: EASE_STANDARD } },
  exit: { opacity: 0, x: 12, transition: { duration: DURATION.instant, ease: EASE_EXIT } },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.97 },
  visible: { opacity: 1, scale: 1, transition: { duration: DURATION.hero, ease: EASE_STANDARD } },
};

export const staggerContainer: Variants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: STAGGER.hero,
    },
  },
};

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.section, ease: EASE_STANDARD },
  },
};

export const sectionReveal: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: DURATION.section, ease: EASE_STANDARD },
  },
};

export const imageReveal: Variants = {
  hidden: { opacity: 0, scale: 1.03 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.55, ease: EASE_REFINED },
  },
};

export const modalBackdrop: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: DURATION.button, ease: EASE_IN_OUT } },
  exit: { opacity: 0, transition: { duration: DURATION.instant, ease: EASE_EXIT } },
};

export const modalPanel: Variants = {
  hidden: { opacity: 0, y: 10, scale: 0.985 },
  visible: { opacity: 1, y: 0, scale: 1, transition: TRANSITION_MODAL },
  exit: {
    opacity: 0,
    y: 6,
    scale: 0.988,
    transition: { duration: DURATION.button, ease: EASE_EXIT },
  },
};

export const drawerPanel: Variants = {
  hidden: { x: -272 },
  visible: { x: 0, transition: TRANSITION_BASE },
  exit: { x: -272, transition: { duration: DURATION.button, ease: EASE_EXIT } },
};

export const drawerPanelRight: Variants = {
  hidden: { x: '100%' },
  visible: { x: 0, transition: TRANSITION_BASE },
  exit: { x: '100%', transition: { duration: DURATION.button, ease: EASE_EXIT } },
};

export const pageTransition: Variants = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: DURATION.component, ease: EASE_STANDARD } },
  exit: { opacity: 0, y: -4, transition: { duration: DURATION.instant, ease: EASE_EXIT } },
};

export const toastSlide: Variants = {
  hidden: { opacity: 0, y: 14, scale: 0.98 },
  visible: { opacity: 1, y: 0, scale: 1, transition: TRANSITION_FAST },
  exit: { opacity: 0, y: 10, scale: 0.98, transition: { duration: DURATION.instant, ease: EASE_EXIT } },
};

/* ==========================================================================
   DYNAMIC REDUCED MOTION HOOK
   ========================================================================== */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}
