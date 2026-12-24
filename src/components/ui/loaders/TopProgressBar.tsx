import React, { useEffect, useState, useSyncExternalStore } from 'react';

type Listener = () => void;

let activeCount = 0;
const listeners = new Set<Listener>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

export function beginTopProgress(): () => void {
  activeCount += 1;
  notify();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    activeCount = Math.max(0, activeCount - 1);
    notify();
  };
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return activeCount;
}

/**
 * Fixed 2.5px indeterminate progress bar rendered only when transitions or lazy chunks
 * take longer than ~140ms, preventing unnecessary flashes on cached imports.
 */
export const TopProgressBar: React.FC = () => {
  const pending = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (pending > 0) {
      const timer = window.setTimeout(() => setVisible(true), 140);
      return () => window.clearTimeout(timer);
    }
    const hideTimer = window.setTimeout(() => setVisible(false), 120);
    return () => window.clearTimeout(hideTimer);
  }, [pending]);

  if (!visible && pending === 0) return null;

  return (
    <div
      role="progressbar"
      aria-label="Loading view"
      aria-busy={pending > 0}
      style={{ zIndex: 'var(--z-toast)' }}
      className={`fixed top-0 left-0 right-0 h-[2.5px] pointer-events-none overflow-hidden transition-opacity duration-150 ${
        pending > 0 && visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="absolute inset-0 bg-[var(--accent-soft)]" />
      <div
        className="h-full w-1/2 rounded-r-[var(--radius-full)] inx-top-progress-indeterminate"
        style={{ backgroundColor: 'var(--accent)' }}
      />
    </div>
  );
};

/**
 * Connects React Suspense fallback lifetimes to TopProgressBar automatically.
 */
export const SuspenseProgressBridge: React.FC<{ fallback: React.ReactNode }> = ({ fallback }) => {
  useEffect(() => {
    const done = beginTopProgress();
    return () => done();
  }, []);
  return <>{fallback}</>;
};
