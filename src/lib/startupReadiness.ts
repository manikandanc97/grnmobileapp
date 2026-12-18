/**
 * Lightweight startup-readiness coordinator to defer nonessential background
 * initialization (e.g., notifications fetch/realtime, offline queue count sync)
 * until after meaningful above-the-fold content has rendered.
 */

type ReadyListener = () => void;

let startupReady = false;
const listeners = new Set<ReadyListener>();

export function isStartupContentReady(): boolean {
  return startupReady;
}

export function markStartupContentReady(): void {
  if (startupReady) return;
  startupReady = true;
  const pending = Array.from(listeners);
  listeners.clear();
  for (const listener of pending) {
    try {
      listener();
    } catch {
      // Ignore listener errors so other deferred tasks still run
    }
  }
}

export function onStartupContentReady(
  listener: ReadyListener,
  fallbackMs: number = 1200,
): () => void {
  if (startupReady) {
    let cancelled = false;
    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            if (!cancelled) listener();
          })
        : (setTimeout(() => {
            if (!cancelled) listener();
          }, 0) as unknown as number);
    return () => {
      cancelled = true;
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      } else {
        clearTimeout(rafId);
      }
    };
  }

  let done = false;
  const wrapped = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    listeners.delete(wrapped);
    listener();
  };

  listeners.add(wrapped);
  const timer = setTimeout(wrapped, fallbackMs);

  return () => {
    done = true;
    clearTimeout(timer);
    listeners.delete(wrapped);
  };
}

export function resetStartupContentReady(): void {
  startupReady = false;
  listeners.clear();
}
