export interface ReloadSafetyContext {
  isSyncing?: boolean;
  pendingOfflineCount?: number;
}

export interface ReloadSafetyResult {
  canReload: boolean;
  blockReason: string | null;
  warningMessage: string | null;
}

const activeCriticalOperations = new Map<string, string>();
const dirtyForms = new Map<string, string>();
let nextTokenSeq = 1;

/**
 * Marks an active submission or critical operation as in-flight.
 * Returns an idempotent release function to clear the lock when finished.
 */
export function beginCriticalOperation(label = 'An operation'): () => void {
  const token = `op_${nextTokenSeq++}`;
  activeCriticalOperations.set(token, label);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeCriticalOperations.delete(token);
  };
}

/**
 * Registers or clears an unsaved form so an OTA reload cannot discard user input.
 */
export function setUnsavedFormState(formId: string, isDirty: boolean, label?: string): void {
  if (!formId) return;
  if (isDirty) {
    dirtyForms.set(formId, label || 'Unsaved changes');
  } else {
    dirtyForms.delete(formId);
  }
}

/**
 * Clears all registered reload blocks (primarily for test isolation).
 */
export function resetReloadGuards(): void {
  activeCriticalOperations.clear();
  dirtyForms.clear();
}

/**
 * Evaluates whether an OTA reload (`Updates.reloadAsync`) is safe to perform right now.
 * Blocks during active submissions, critical operations, unsaved forms, or active sync.
 * Warns (without blocking) when pending offline entries exist so the user can confirm.
 */
export function getReloadSafetyStatus(context: ReloadSafetyContext = {}): ReloadSafetyResult {
  if (activeCriticalOperations.size > 0) {
    const firstLabel = activeCriticalOperations.values().next().value;
    return {
      canReload: false,
      blockReason: `${firstLabel} is currently in progress. Please wait for it to finish before restarting.`,
      warningMessage: null,
    };
  }

  if (dirtyForms.size > 0) {
    return {
      canReload: false,
      blockReason:
        'You have unsaved form changes. Please save or discard your changes before restarting.',
      warningMessage: null,
    };
  }

  if (context.isSyncing) {
    return {
      canReload: false,
      blockReason:
        'Data synchronization is currently in progress. Please wait for it to finish before restarting.',
      warningMessage: null,
    };
  }

  const pending = context.pendingOfflineCount ?? 0;
  if (pending > 0) {
    return {
      canReload: true,
      blockReason: null,
      warningMessage: `You have ${pending} pending offline ${pending === 1 ? 'entry' : 'entries'} saved locally. Your offline data is preserved, and will sync automatically when online.`,
    };
  }

  return {
    canReload: true,
    blockReason: null,
    warningMessage: null,
  };
}
