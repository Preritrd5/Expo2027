import type { ForwardedRef } from 'react';

/**
 * Legacy compatibility shim: glassmorphism pointer reflections are discontinued.
 */
export function useGlassPointerReflection<T extends HTMLElement = HTMLDivElement>(
  _enabled: boolean = true,
  forwardedRef?: ForwardedRef<T>
) {
  return forwardedRef ?? null;
}

export function GlassReflectionLayer() {
  return null;
}
