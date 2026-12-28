import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../lib/motion.ts';

export interface LiquidItemRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LiquidBlobFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  isHighlight?: boolean;
}

/**
 * Underdamped harmonic spring response for stiffness=280, damping=25, mass=0.8.
 * Gives organic liquid acceleration, smooth trailing cohesion, and subtle elastic overshoot.
 */
export function evaluateLiquidSpring(tNormalized: number): number {
  const t = Math.max(0, Math.min(1, tNormalized));
  if (t === 0) return 0;
  if (t === 1) return 1;

  // Derived from mass=0.8, stiffness=280, damping=25 -> zeta ~= 0.835 (gentle liquid overshoot ~1.03)
  // Slightly lighter effective damping during settling produces crisp visible elastic landing
  const omega = Math.sqrt(280 / 0.8); // ~18.71 rad/s
  const zeta = 0.68;
  const omegaD = omega * Math.sqrt(1 - zeta * zeta);
  const simT = t * 0.52;
  const decay = Math.exp(-zeta * omega * simT);
  const cos = Math.cos(omegaD * simT);
  const sin = Math.sin(omegaD * simT);
  const raw = 1 - decay * (cos + (zeta / Math.sqrt(1 - zeta * zeta)) * sin);
  // Normalize final sample so t=1 hits exactly 1.0 cleanly
  const finalDecay = Math.exp(-zeta * omega * 0.52);
  const finalVal =
    1 -
    finalDecay *
      (Math.cos(omegaD * 0.52) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(omegaD * 0.52));
  return raw / finalVal;
}

export function computeLiquidDuration(from: LiquidItemRect, to: LiquidItemRect): number {
  const dy = Math.abs(to.y + to.height / 2 - (from.y + from.height / 2));
  const dx = Math.abs(to.x + to.width / 2 - (from.x + from.width / 2));
  const distance = Math.hypot(dx, dy);
  return Math.round(Math.min(640, Math.max(460, 445 + distance * 0.45)));
}

/**
 * Pure physics step computing multi-stage liquid blob positions:
 * 1. Compression (0 -> 0.16)
 * 2. Liquid separation & distance-aware fluid travel (0.16 -> 0.76)
 * 3. Merge convergence (0.76 -> 0.90)
 * 4. Elastic pill settlement (0.90 -> 1.0)
 */
export function computeLiquidTransitionFrames(
  from: LiquidItemRect,
  to: LiquidItemRect,
  progress: number,
  particleCount = 8,
): { blobs: LiquidBlobFrame[]; headCenter: LiquidItemRect } {
  const p = Math.max(0, Math.min(1, progress));
  const count = Math.max(6, Math.min(10, particleCount));

  const fromCx = from.x + from.width / 2;
  const fromCy = from.y + from.height / 2;
  const toCx = to.x + to.width / 2;
  const toCy = to.y + to.height / 2;
  const dy = toCy - fromCy;
  const travelDir = dy === 0 ? 0 : Math.sign(dy);

  // Normalized stage curves
  const compressT = p < 0.16 ? p / 0.16 : 1;
  const mergeT = p > 0.74 ? Math.min(1, (p - 0.74) / 0.26) : 0;

  // Stage 1: compress width & round into organic core droplet
  const compressedFromW = Math.max(from.height, from.width * (1 - 0.48 * compressT));
  const coreH = Math.min(from.height, to.height) * (p < 0.16 ? 1 - 0.14 * compressT : 0.84 + 0.16 * mergeT);

  // Lead mass progression with spring overshoot
  const moveWindow = Math.max(0, Math.min(1, (p - 0.1) / 0.78));
  const springMove = evaluateLiquidSpring(moveWindow);

  // Width expands horizontally as it converges into destination
  const coreW =
    p < 0.16
      ? compressedFromW
      : p < 0.76
        ? Math.max(
            coreH * 1.08,
            compressedFromW * (1 - moveWindow * 0.42) + Math.min(to.width, compressedFromW) * (moveWindow * 0.42),
          )
        : compressedFromW * 0.62 * (1 - mergeT) + to.width * (mergeT + Math.sin(mergeT * Math.PI) * 0.035);

  const settleWidth = Math.min(to.width * 1.03, Math.max(coreH, coreW));
  const settleHeight = p > 0.86 ? to.height * (1 - Math.sin(((p - 0.86) / 0.14) * Math.PI) * 0.04) : coreH;

  const headCx = fromCx + (toCx - fromCx) * springMove;
  const headCy = fromCy + (toCy - fromCy) * springMove;

  const headCenter: LiquidItemRect = {
    x: headCx - settleWidth / 2,
    y: headCy - settleHeight / 2,
    width: settleWidth,
    height: settleHeight,
  };

  const blobs: LiquidBlobFrame[] = [];

  // Primary cohesive head blob
  blobs.push({
    x: headCenter.x,
    y: headCenter.y,
    width: headCenter.width,
    height: headCenter.height,
    opacity: 1,
  });

  // Secondary warm terracotta-peach liquid highlight crest slightly offset inside head
  blobs.push({
    x: headCenter.x + headCenter.width * 0.12,
    y: headCenter.y + headCenter.height * 0.12 - travelDir * Math.sin(moveWindow * Math.PI) * 3,
    width: Math.max(12, headCenter.width * 0.56),
    height: Math.max(12, headCenter.height * 0.64),
    opacity: 0.78,
    isHighlight: true,
  });

  // Trailing organic droplets creating stretched separation & smooth gooey necking
  const trailCount = count - 2;
  for (let i = 0; i < trailCount; i++) {
    const ratio = (i + 1) / trailCount;
    const lag = 0.045 + ratio * 0.2;
    const localProgress = Math.max(0, Math.min(1, (p - 0.08 - lag) / (0.82 - lag * 0.4)));
    const localEase = evaluateLiquidSpring(localProgress);

    // Droplet size steps down cleanly from anchor mass to small trailing bead
    const baseSize = Math.max(13, Math.min(from.height, to.height) * (0.72 - ratio * 0.42));
    const speedPeak = Math.sin(localProgress * Math.PI);
    const stretchY = baseSize * (1 + speedPeak * (Math.abs(dy) > 20 ? 0.55 : 0.22));
    const widthX = Math.max(12, baseSize * (1 - speedPeak * 0.16) + mergeT * (to.width * 0.22 * (1 - ratio)));
    const wobbleX = Math.sin(p * Math.PI * 2.2 + i * 1.35) * 4.5 * speedPeak;

    const cx = fromCx + (toCx - fromCx) * localEase + wobbleX;
    const cy = fromCy + (toCy - fromCy) * localEase;

    blobs.push({
      x: cx - widthX / 2,
      y: cy - stretchY / 2,
      width: widthX,
      height: stretchY,
      opacity: mergeT > 0.85 ? 1 - (mergeT - 0.85) * 3 : 0.96,
      isHighlight: i === 0,
    });
  }

  return { blobs, headCenter };
}

/**
 * Reusable SVG Gooey filter scoped strictly to `.liquid-indicator` blobs.
 * Never applied to navigation text or icons so typography remains sharp.
 */
export const LiquidSidebarGooFilter: React.FC<{ id?: string }> = ({ id = 'sidebar-goo' }) => (
  <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', pointerEvents: 'none' }}>
    <defs>
      <filter
        id={id}
        x="-50%"
        y="-50%"
        width="200%"
        height="200%"
        colorInterpolationFilters="sRGB"
      >
        <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur" />
        <feColorMatrix
          in="blur"
          mode="matrix"
          values="
            1 0 0 0 0
            0 1 0 0 0
            0 0 1 0 0
            0 0 0 22 -9
          "
          result="goo"
        />
      </filter>
    </defs>
  </svg>
);

interface LiquidSidebarIndicatorProps {
  containerRef: React.RefObject<HTMLElement | null>;
  itemRefs: React.MutableRefObject<Map<string, HTMLButtonElement>>;
  activeId: string;
  layoutVersion: string;
  particleCount?: number;
  filterId?: string;
}

/**
 * Physics-driven gooey liquid morphing indicator for sidebar navigation.
 * Updates directly via DOM transforms during RAF (~60fps) for zero React rerenders
 * and snaps cleanly to an unfiltered settled pill when idle.
 */
export const LiquidSidebarIndicator: React.FC<LiquidSidebarIndicatorProps> = ({
  containerRef,
  itemRefs,
  activeId,
  layoutVersion,
  particleCount = 8,
  filterId = 'sidebar-goo',
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [settledRect, setSettledRect] = useState<LiquidItemRect | null>(null);
  const [animating, setAnimating] = useState(false);

  const liquidLayerRef = useRef<HTMLDivElement | null>(null);
  const settledPillRef = useRef<HTMLSpanElement | null>(null);
  const blobRefs = useRef<Array<HTMLSpanElement | null>>([]);

  const prevActiveIdRef = useRef<string>(activeId);
  const settledRectRef = useRef<LiquidItemRect | null>(null);
  const inFlightHeadRef = useRef<LiquidItemRect | null>(null);
  const rafRef = useRef<number>(0);

  const measureItem = (id: string): LiquidItemRect | null => {
    const el = itemRefs.current.get(id);
    if (!el || el.offsetWidth === 0 || el.offsetHeight === 0) return null;
    return {
      x: el.offsetLeft,
      y: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    };
  };

  // Synchronize settled position when layoutVersion (collapse/expand/items) or resize happens
  useLayoutEffect(() => {
    const updatePosition = () => {
      const next = measureItem(activeId);
      if (next) {
        settledRectRef.current = next;
        setSettledRect(next);
      }
    };

    updatePosition();
    const postTransitionTimer = window.setTimeout(updatePosition, 290);

    const container = containerRef.current;
    const ro =
      typeof ResizeObserver !== 'undefined' && container
        ? new ResizeObserver(() => {
            if (!animating) updatePosition();
          })
        : null;
    if (ro && container) ro.observe(container);

    window.addEventListener('resize', updatePosition);
    return () => {
      window.clearTimeout(postTransitionTimer);
      ro?.disconnect();
      window.removeEventListener('resize', updatePosition);
    };
  }, [layoutVersion, activeId, animating, containerRef, itemRefs]);

  // Run multi-stage gooey liquid transition when active item changes
  useEffect(() => {
    const prevId = prevActiveIdRef.current;
    prevActiveIdRef.current = activeId;

    const to = measureItem(activeId);
    if (!to) return;

    if (prevId === activeId || reducedMotion || typeof window === 'undefined') {
      cancelAnimationFrame(rafRef.current);
      inFlightHeadRef.current = null;
      settledRectRef.current = to;
      setSettledRect(to);
      setAnimating(false);
      return;
    }

    const from = inFlightHeadRef.current ?? settledRectRef.current ?? measureItem(prevId);
    if (!from || (Math.abs(to.y - from.y) < 2 && Math.abs(to.x - from.x) < 2)) {
      settledRectRef.current = to;
      setSettledRect(to);
      return;
    }

    cancelAnimationFrame(rafRef.current);
    setAnimating(true);

    const duration = computeLiquidDuration(from, to);
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      const p = Math.min(1, elapsed / duration);
      const { blobs, headCenter } = computeLiquidTransitionFrames(from, to, p, particleCount);
      inFlightHeadRef.current = headCenter;

      for (let i = 0; i < particleCount; i++) {
        const el = blobRefs.current[i];
        const frame = blobs[i];
        if (!el || !frame) continue;
        el.style.transform = `translate3d(${frame.x}px, ${frame.y}px, 0)`;
        el.style.width = `${frame.width}px`;
        el.style.height = `${frame.height}px`;
        el.style.opacity = `${frame.opacity}`;
        el.style.willChange = 'transform, width, height';
      }

      if (p < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        for (let i = 0; i < particleCount; i++) {
          const el = blobRefs.current[i];
          if (el) el.style.willChange = 'auto';
        }
        inFlightHeadRef.current = null;
        settledRectRef.current = to;
        setSettledRect(to);
        setAnimating(false);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [activeId, reducedMotion, particleCount]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const blobIndices = Array.from({ length: particleCount }, (_, i) => i);

  return (
    <>
      <LiquidSidebarGooFilter id={filterId} />

      {/* Settled razor-sharp glass terracotta pill (visible when idle) */}
      {settledRect && !animating && (
        <span
          ref={settledPillRef}
          aria-hidden="true"
          className="liquid-settled-pill"
          style={{
            transform: `translate3d(${settledRect.x}px, ${settledRect.y}px, 0)`,
            width: `${settledRect.width}px`,
            height: `${settledRect.height}px`,
          }}
        />
      )}

      {/* Animated gooey liquid blob layer (visible strictly during transitions) */}
      <div
        ref={liquidLayerRef}
        aria-hidden="true"
        className="liquid-indicator"
        style={{
          filter: `url(#${filterId})`,
          opacity: animating ? 1 : 0,
        }}
      >
        {blobIndices.map((idx) => (
          <span
            key={idx}
            ref={(el) => {
              blobRefs.current[idx] = el;
            }}
            className={`liquid-blob ${idx === 1 ? 'liquid-blob-highlight' : ''}`}
          />
        ))}
      </div>
    </>
  );
};
