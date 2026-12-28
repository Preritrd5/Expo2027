import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../lib/motion.ts';

export type LiquidRippleVariant =
  | 'primary'
  | 'secondary'
  | 'gold'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'success'
  | 'icon';

interface RippleItem {
  id: number;
  x: number;
  y: number;
  size: number;
}

const MAX_ACTIVE_RIPPLES = 3;
const RIPPLE_LIFETIME_MS = 420;

export function useLiquidRipple(disabled = false) {
  const reducedMotion = usePrefersReducedMotion();
  const [ripples, setRipples] = useState<RippleItem[]>([]);
  const timersRef = useRef<Set<number>>(new Set());
  const seqRef = useRef(0);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  const spawnAt = useCallback(
    (x: number, y: number, rect: DOMRect) => {
      if (disabled || reducedMotion) return;
      const dx = Math.max(x, rect.width - x);
      const dy = Math.max(y, rect.height - y);
      const size = Math.max(36, Math.ceil(Math.hypot(dx, dy) * 2.15));
      const id = ++seqRef.current;
      setRipples((prev) => [...prev.slice(-(MAX_ACTIVE_RIPPLES - 1)), { id, x, y, size }]);
      const timerId = window.setTimeout(() => {
        timersRef.current.delete(timerId);
        setRipples((prev) => prev.filter((item) => item.id !== id));
      }, RIPPLE_LIFETIME_MS);
      timersRef.current.add(timerId);
    },
    [disabled, reducedMotion],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (disabled || reducedMotion) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX > 0 || e.clientY > 0 ? e.clientX - rect.left : rect.width / 2;
      const y = e.clientX > 0 || e.clientY > 0 ? e.clientY - rect.top : rect.height / 2;
      spawnAt(x, y, rect);
    },
    [disabled, reducedMotion, spawnAt],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (disabled || reducedMotion) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const rect = e.currentTarget.getBoundingClientRect();
      spawnAt(rect.width / 2, rect.height / 2, rect);
    },
    [disabled, reducedMotion, spawnAt],
  );

  return {
    ripples,
    onPointerDown: handlePointerDown,
    onKeyDown: handleKeyDown,
  };
}

export const LiquidRippleLayer: React.FC<{
  ripples: RippleItem[];
  variant?: LiquidRippleVariant;
}> = ({ ripples, variant = 'primary' }) => {
  if (ripples.length === 0) return null;
  return (
    <span className="inx-liquid-clip" aria-hidden="true">
      {ripples.map((r) => (
        <span
          key={r.id}
          className="inx-liquid-bubble"
          data-variant={variant}
          style={{
            left: `${r.x}px`,
            top: `${r.y}px`,
            width: `${r.size}px`,
            height: `${r.size}px`,
          }}
        />
      ))}
    </span>
  );
};
