import type { ReloadSafetyContext, ReloadSafetyResult } from '../lib/updateReloadGuard';

export type OtaStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'failed';

export interface OtaUpdateState {
  status: OtaStatus;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  isSupported: boolean;
  unsupportedReason: string | null;
  manifestId: string | null;
  createdAt: string | null;
}

export interface OtaUpdateControllerDeps {
  isSupported: () => { supported: boolean; reason: string | null };
  isConnected: () => Promise<boolean>;
  checkForUpdateAsync: () => Promise<{
    isAvailable: boolean;
    manifest?: { id?: string; createdAt?: string } | null;
  }>;
  fetchUpdateAsync: () => Promise<{
    isNew: boolean;
    manifest?: { id?: string; createdAt?: string } | null;
  }>;
  reloadAsync: () => Promise<void>;
  getReloadSafety: (context?: ReloadSafetyContext) => ReloadSafetyResult;
  getDefaultSafetyContext: () => ReloadSafetyContext;
  showPrompt: (options: {
    id: string;
    title: string;
    message: string;
    confirmText: string;
    cancelText?: string;
    onConfirm: () => void;
  }) => void;
  showBlockedAlert: (title: string, message: string) => void;
  now?: () => number;
  minAutoCheckIntervalMs?: number;
}

const DEFAULT_MIN_AUTO_CHECK_INTERVAL_MS = 5 * 60 * 1000;

function formatOtaError(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  const msg = error.message.trim();
  const lower = msg.toLowerCase();

  if (lower.includes('network') || lower.includes('fetch') || lower.includes('timeout')) {
    return 'Unable to reach the update server. Check your internet connection and try again.';
  }
  if (lower.includes('runtime') || lower.includes('incompatible') || lower.includes('manifest')) {
    return 'This update is not compatible with your installed app build.';
  }
  if (lower.includes('development') || lower.includes('not enabled')) {
    return 'OTA updates are only available on release native builds.';
  }
  return msg || fallback;
}

export function createOtaUpdateController(deps: OtaUpdateControllerDeps) {
  const support = deps.isSupported();
  const minAutoInterval = deps.minAutoCheckIntervalMs ?? DEFAULT_MIN_AUTO_CHECK_INTERVAL_MS;
  const nowFn = deps.now ?? (() => Date.now());

  let state: OtaUpdateState = {
    status: 'idle',
    lastCheckedAt: null,
    errorMessage: null,
    isSupported: support.supported,
    unsupportedReason: support.reason,
    manifestId: null,
    createdAt: null,
  };

  const listeners = new Set<() => void>();
  let activeCheckPromise: Promise<void> | null = null;
  let activeDownloadPromise: Promise<void> | null = null;
  let lastAutoCheckedAtMs = 0;
  let promptedManifestKey: string | null = null;

  const emit = () => {
    listeners.forEach((listener) => listener());
  };

  const setState = (patch: Partial<OtaUpdateState>) => {
    state = { ...state, ...patch };
    emit();
  };

  const getState = (): OtaUpdateState => state;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const checkForUpdates = async (options: { source?: 'auto' | 'manual' } = {}): Promise<void> => {
    const source = options.source ?? 'manual';

    if (activeCheckPromise) {
      return activeCheckPromise;
    }
    if (activeDownloadPromise) {
      return activeDownloadPromise;
    }
    if (state.status === 'ready') {
      return;
    }

    const currentSupport = deps.isSupported();
    if (!currentSupport.supported) {
      if (source === 'manual') {
        setState({
          status: 'failed',
          isSupported: false,
          unsupportedReason: currentSupport.reason,
          errorMessage:
            currentSupport.reason || 'OTA updates are only available on release native builds.',
          lastCheckedAt: new Date(nowFn()).toISOString(),
        });
      }
      return;
    }

    activeCheckPromise = (async () => {
      try {
        if (source === 'manual') {
          setState({
            status: 'checking',
            errorMessage: null,
            isSupported: true,
            unsupportedReason: null,
          });
        }

        const connected = await deps.isConnected().catch(() => true);
        if (!connected) {
          if (source === 'manual') {
            setState({
              status: 'failed',
              errorMessage: 'You appear to be offline. Connect to the internet and try again.',
              lastCheckedAt: new Date(nowFn()).toISOString(),
            });
          }
          return;
        }

        if (source !== 'manual') {
          setState({
            status: 'checking',
            errorMessage: null,
            isSupported: true,
            unsupportedReason: null,
          });
        }

        const result = await deps.checkForUpdateAsync();
        const checkedIso = new Date(nowFn()).toISOString();

        if (!result.isAvailable) {
          setState({
            status: 'up_to_date',
            lastCheckedAt: checkedIso,
            errorMessage: null,
            manifestId: null,
            createdAt: null,
          });
          return;
        }

        setState({
          status: 'available',
          lastCheckedAt: checkedIso,
          errorMessage: null,
          manifestId: result.manifest?.id ?? null,
          createdAt: result.manifest?.createdAt ?? null,
        });
      } catch (error) {
        if (source === 'manual') {
          setState({
            status: 'failed',
            lastCheckedAt: new Date(nowFn()).toISOString(),
            errorMessage: formatOtaError(error, 'Failed to check for updates.'),
          });
        } else {
          setState({
            status: state.status === 'checking' ? 'idle' : state.status,
          });
        }
      } finally {
        activeCheckPromise = null;
      }
    })();

    return activeCheckPromise;
  };

  const downloadUpdate = async (options: { source?: 'auto' | 'manual' } = {}): Promise<void> => {
    const source = options.source ?? 'manual';

    if (activeDownloadPromise) {
      return activeDownloadPromise;
    }
    if (state.status === 'ready') {
      return;
    }

    const currentSupport = deps.isSupported();
    if (!currentSupport.supported) {
      if (source === 'manual') {
        setState({
          status: 'failed',
          isSupported: false,
          unsupportedReason: currentSupport.reason,
          errorMessage:
            currentSupport.reason || 'OTA updates are only available on release native builds.',
        });
      }
      return;
    }

    activeDownloadPromise = (async () => {
      try {
        if (source === 'manual') {
          setState({
            status: 'downloading',
            errorMessage: null,
          });
        }

        const connected = await deps.isConnected().catch(() => true);
        if (!connected) {
          if (source === 'manual') {
            setState({
              status: 'failed',
              errorMessage: 'You appear to be offline. Connect to the internet and try again.',
            });
          }
          return;
        }

        if (source !== 'manual') {
          setState({
            status: 'downloading',
            errorMessage: null,
          });
        }

        const fetched = await deps.fetchUpdateAsync();
        if (!fetched.isNew) {
          setState({
            status: 'up_to_date',
            errorMessage: null,
          });
          return;
        }

        setState({
          status: 'ready',
          errorMessage: null,
          manifestId: fetched.manifest?.id ?? state.manifestId,
          createdAt: fetched.manifest?.createdAt ?? state.createdAt,
        });
      } catch (error) {
        if (source === 'manual') {
          setState({
            status: 'failed',
            errorMessage: formatOtaError(error, 'Failed to download the update.'),
          });
        } else {
          setState({
            status: state.manifestId ? 'available' : 'idle',
          });
        }
      } finally {
        activeDownloadPromise = null;
      }
    })();

    return activeDownloadPromise;
  };

  const executeSafeReload = async (safetyContext?: ReloadSafetyContext): Promise<boolean> => {
    const mergedContext: ReloadSafetyContext = {
      ...deps.getDefaultSafetyContext(),
      ...safetyContext,
    };
    const safety = deps.getReloadSafety(mergedContext);

    if (!safety.canReload) {
      const reason = safety.blockReason || 'Cannot restart right now.';
      setState({ errorMessage: reason });
      deps.showBlockedAlert('Restart Deferred', reason);
      return false;
    }

    try {
      await deps.reloadAsync();
      return true;
    } catch (error) {
      const message = formatOtaError(error, 'Unable to restart and apply the update.');
      setState({ status: 'failed', errorMessage: message });
      return false;
    }
  };

  const applyUpdate = async (options: {
    safetyContext?: ReloadSafetyContext;
    skipConfirmIfClean?: boolean;
  } = {}): Promise<boolean> => {
    if (state.status !== 'ready') {
      return false;
    }

    const mergedContext: ReloadSafetyContext = {
      ...deps.getDefaultSafetyContext(),
      ...options.safetyContext,
    };
    const safety = deps.getReloadSafety(mergedContext);

    if (!safety.canReload) {
      const reason = safety.blockReason || 'Cannot restart right now.';
      setState({ errorMessage: reason });
      deps.showBlockedAlert('Restart Deferred', reason);
      return false;
    }

    if (safety.warningMessage || !options.skipConfirmIfClean) {
      const message = safety.warningMessage
        ? `${safety.warningMessage}\n\nRestart the app now to apply the downloaded update?`
        : 'Restart the app now to apply the downloaded update?';

      deps.showPrompt({
        id: 'ota-apply-confirm',
        title: 'Restart & Update',
        message,
        confirmText: 'Restart Now',
        cancelText: 'Later',
        onConfirm: () => {
          void executeSafeReload(mergedContext);
        },
      });
      return true;
    }

    return executeSafeReload(mergedContext);
  };

  const checkAndFetchAuto = async (force = false): Promise<void> => {
    const currentSupport = deps.isSupported();
    if (!currentSupport.supported) return;
    if (state.status === 'ready' || activeCheckPromise || activeDownloadPromise) return;

    const currentMs = nowFn();
    if (!force && currentMs - lastAutoCheckedAtMs < minAutoInterval) {
      return;
    }
    lastAutoCheckedAtMs = currentMs;

    await checkForUpdates({ source: 'auto' });
    if (getState().status !== 'available') {
      return;
    }

    await downloadUpdate({ source: 'auto' });
    if (getState().status !== 'ready') {
      return;
    }

    const promptKey = state.manifestId || 'pending-ota';
    if (promptedManifestKey === promptKey) {
      return;
    }
    promptedManifestKey = promptKey;

    const safety = deps.getReloadSafety(deps.getDefaultSafetyContext());
    const baseMessage =
      'A new app update has been downloaded. Restart now to apply it, or it will apply automatically on your next restart.';
    const message = safety.warningMessage
      ? `${baseMessage}\n\n${safety.warningMessage}`
      : baseMessage;

    deps.showPrompt({
      id: 'ota-update-available',
      title: 'Update Available',
      message,
      confirmText: 'Restart Now',
      cancelText: 'Later',
      onConfirm: () => {
        void executeSafeReload();
      },
    });
  };

  const retry = async (): Promise<void> => {
    if (state.manifestId) {
      await downloadUpdate({ source: 'manual' });
      return;
    }
    await checkForUpdates({ source: 'manual' });
  };

  return {
    getState,
    subscribe,
    checkForUpdates,
    downloadUpdate,
    applyUpdate,
    checkAndFetchAuto,
    retry,
  };
}
