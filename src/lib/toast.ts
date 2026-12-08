/**
 * GRN Construction - Global Toast Notification System
 * Lightweight, accessible, singleton-friendly toast manager.
 */

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastOptions {
  id?: string;
  operationId?: string;
  type?: ToastType;
  title: string;
  message?: string;
  duration?: number; // ms, default 3200 (4000 for error)
  action?: {
    label: string;
    onPress: () => void;
  };
}

export type ToastListener = (toast: ToastOptions | null) => void;

const OPERATION_DEDUP_TTL_MS = 4500;
const DEFAULT_TOAST_DURATION_MS = 3200;
const DEFAULT_ERROR_DURATION_MS = 4000;

let mutationAttemptSeq = 0;

/**
 * Generates a unique operationId per user mutation attempt so that
 * duplicate emissions from the same attempt are suppressed while separate
 * legitimate operations on the same record still display independent feedback.
 */
export function createMutationAttemptId(prefix: string): string {
  mutationAttemptSeq += 1;
  return `${prefix}:${Date.now()}:${mutationAttemptSeq}`;
}

class ToastManager {
  private listeners: Set<ToastListener> = new Set();
  private activeToast: ToastOptions | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private recentOperations: Map<string, number> = new Map();

  public subscribe(listener: ToastListener): () => void {
    this.listeners.add(listener);
    if (this.activeToast) {
      listener(this.activeToast);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(toast: ToastOptions | null) {
    this.activeToast = toast;
    this.listeners.forEach((listener) => listener(toast));
  }

  private pruneExpiredOperations(now: number) {
    for (const [opId, timestamp] of this.recentOperations.entries()) {
      if (now - timestamp >= OPERATION_DEDUP_TTL_MS) {
        this.recentOperations.delete(opId);
      }
    }
  }

  public show(options: ToastOptions) {
    const now = Date.now();
    this.pruneExpiredOperations(now);

    if (options.operationId) {
      const lastEmitted = this.recentOperations.get(options.operationId);
      if (lastEmitted !== undefined && now - lastEmitted < OPERATION_DEDUP_TTL_MS) {
        return;
      }
      this.recentOperations.set(options.operationId, now);
    }

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const type: ToastType = options.type || 'info';
    const resolvedDuration =
      options.duration ?? (type === 'error' ? DEFAULT_ERROR_DURATION_MS : DEFAULT_TOAST_DURATION_MS);

    const toastData: ToastOptions = {
      id: options.id || options.operationId || String(now),
      operationId: options.operationId,
      type,
      title: options.title,
      message: options.message,
      duration: resolvedDuration,
      action: options.action,
    };

    this.notify(toastData);

    if (resolvedDuration > 0) {
      this.timer = setTimeout(() => {
        this.dismiss();
      }, resolvedDuration);
    }
  }

  public success(title: string, message?: string, duration?: number, operationId?: string) {
    this.show({ title, message, type: 'success', duration, operationId });
  }

  public error(title: string, message?: string, duration?: number, operationId?: string) {
    this.show({ title, message, type: 'error', duration, operationId });
  }

  public info(title: string, message?: string, duration?: number, operationId?: string) {
    this.show({ title, message, type: 'info', duration, operationId });
  }

  public warning(title: string, message?: string, duration?: number, operationId?: string) {
    this.show({ title, message, type: 'warning', duration, operationId });
  }

  public dismiss() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.notify(null);
  }

  public clearOperation(operationId: string) {
    this.recentOperations.delete(operationId);
  }

  public reset() {
    this.recentOperations.clear();
    this.dismiss();
  }

  public getActive(): ToastOptions | null {
    return this.activeToast;
  }
}

export const toast = new ToastManager();
