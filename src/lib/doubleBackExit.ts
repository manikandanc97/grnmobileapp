import { toast } from '@/lib/toast';

export const DOUBLE_BACK_EXIT_WINDOW_MS = 2000;
export const EXIT_TOAST_ID = 'double-back-exit';
export const EXIT_TOAST_TITLE = 'Press back again to exit';

export interface DoubleBackPressOptions {
  isBlocked?: boolean;
  now?: number;
  onExit?: () => void;
}

/**
 * Coordinates the Android Double Back to Exit state without triggering React
 * re-renders or unnecessary timers.
 */
export class DoubleBackExitController {
  private lastAttemptAt: number | null = null;

  public reset(options?: { dismissToast?: boolean }): void {
    this.lastAttemptAt = null;
    if (options?.dismissToast !== false && toast.getActive()?.id === EXIT_TOAST_ID) {
      toast.dismiss();
    }
  }

  public hasPendingAttempt(now: number = Date.now()): boolean {
    if (this.lastAttemptAt === null) return false;
    return now - this.lastAttemptAt <= DOUBLE_BACK_EXIT_WINDOW_MS;
  }

  public getLastAttemptTimestamp(): number | null {
    return this.lastAttemptAt;
  }

  public handleBackPress(options?: DoubleBackPressOptions): boolean {
    if (options?.isBlocked) {
      this.reset({ dismissToast: true });
      return false;
    }

    const now = options?.now ?? Date.now();

    if (this.lastAttemptAt !== null && now - this.lastAttemptAt <= DOUBLE_BACK_EXIT_WINDOW_MS) {
      this.lastAttemptAt = null;
      if (toast.getActive()?.id === EXIT_TOAST_ID) {
        toast.dismiss();
      }
      options?.onExit?.();
      return true;
    }

    this.lastAttemptAt = now;
    toast.show({
      id: EXIT_TOAST_ID,
      type: 'info',
      title: EXIT_TOAST_TITLE,
      duration: DOUBLE_BACK_EXIT_WINDOW_MS,
    });
    return true;
  }
}

export const doubleBackExit = new DoubleBackExitController();

export function resetExitAttempt(options?: { dismissToast?: boolean }): void {
  doubleBackExit.reset(options);
}
