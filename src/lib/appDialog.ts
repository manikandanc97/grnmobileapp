import { resetExitAttempt } from '@/lib/doubleBackExit';

/**
 * GRN Construction - Global Themed Alert/Confirm Dialog Manager
 * Replaces native Alert.alert with a consistent theme-aligned modal dialog.
 */

export type AppDialogTone = 'info' | 'warning' | 'error' | 'success';

export interface AppDialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
}

export interface AppDialogOptions {
  id?: string;
  title: string;
  message?: string;
  tone?: AppDialogTone;
  buttons?: AppDialogButton[];
  cancelable?: boolean;
}

export type AppDialogListener = (dialog: AppDialogOptions | null) => void;

function inferTone(
  title: string,
  buttons?: AppDialogButton[]
): AppDialogTone {
  const lower = title.toLowerCase();
  if (
    lower.includes('error') ||
    lower.includes('failed') ||
    lower.includes('cannot delete')
  ) {
    return 'error';
  }
  if (
    lower.includes('invalid') ||
    lower.includes('validation') ||
    lower.includes('discard') ||
    lower.includes('unsaved') ||
    buttons?.some((b) => b.style === 'destructive')
  ) {
    return 'warning';
  }
  return 'info';
}

class AppDialogManager {
  private listeners: Set<AppDialogListener> = new Set();
  private queue: AppDialogOptions[] = [];
  private activeDialog: AppDialogOptions | null = null;

  public subscribe(listener: AppDialogListener): () => void {
    this.listeners.add(listener);
    listener(this.activeDialog);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(dialog: AppDialogOptions | null) {
    this.activeDialog = dialog;
    this.listeners.forEach((listener) => listener(dialog));
  }

  public show(options: AppDialogOptions) {
    resetExitAttempt({ dismissToast: true });
    const normalized: AppDialogOptions = {
      id: options.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: options.title,
      message: options.message,
      tone: options.tone ?? inferTone(options.title, options.buttons),
      buttons:
        options.buttons && options.buttons.length > 0
          ? options.buttons
          : [{ text: 'OK', style: 'default' }],
      cancelable: options.cancelable ?? true,
    };

    if (this.activeDialog) {
      this.queue.push(normalized);
      return;
    }

    this.notify(normalized);
  }

  public alert(
    title: string,
    message?: string,
    buttons?: AppDialogButton[],
    tone?: AppDialogTone
  ) {
    this.show({ title, message, buttons, tone });
  }

  public error(title: string, message?: string, buttons?: AppDialogButton[]) {
    this.show({ title, message, buttons, tone: 'error' });
  }

  public warning(title: string, message?: string, buttons?: AppDialogButton[]) {
    this.show({ title, message, buttons, tone: 'warning' });
  }

  public info(title: string, message?: string, buttons?: AppDialogButton[]) {
    this.show({ title, message, buttons, tone: 'info' });
  }

  public dismiss() {
    resetExitAttempt({ dismissToast: true });
    if (this.queue.length > 0) {
      const next = this.queue.shift() || null;
      this.notify(next);
    } else {
      this.notify(null);
    }
  }

  public getActive(): AppDialogOptions | null {
    return this.activeDialog;
  }
}

export const appDialog = new AppDialogManager();
