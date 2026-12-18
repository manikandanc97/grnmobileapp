import type { CorruptedQueueRecord, EntityType } from '@/services/offlineQueue';
import type { SyncStateLabel } from '@/hooks/useOfflineSync';

const ENTITY_LABELS: Record<EntityType, string> = {
  sites: 'Sites',
  materials: 'Materials',
  material_movements: 'Material Stock Movement',
  expenses: 'Expenses',
  site_labor: 'Daily Labour',
  site_cash: 'Cash Book',
  notifications: 'Notifications',
  site_salary_settings: 'Salary Settings',
  weekly_labour_settlements: 'Weekly Salary Settlement',
};

export function formatEntityModule(entityType: EntityType): string {
  return ENTITY_LABELS[entityType] || entityType;
}

export function formatCacheTime(isoString?: string | null): string | null {
  if (!isoString || typeof isoString !== 'string') return null;
  const trimmed = isoString.trim();
  if (!trimmed) return null;
  try {
    const date = new Date(trimmed);
    if (isNaN(date.getTime())) return null;
    const hours24 = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const period = hours24 >= 12 ? 'PM' : 'AM';
    const hours12 = hours24 % 12 || 12;
    return `${hours12}:${minutes} ${period}`;
  } catch {
    return null;
  }
}

export function formatOfflineIndicatorText(lastUpdated?: string | null): string {
  const formattedTime = formatCacheTime(lastUpdated);
  if (formattedTime) {
    return `Offline • Saved at ${formattedTime}`;
  }
  return 'Offline • Showing saved data';
}

export function buildOfflineDisplayText(params: {
  hydrated: boolean;
  isOffline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  syncStatus: SyncStateLabel;
  corruptionInfo: CorruptedQueueRecord | null;
  lastUpdated?: string | null;
}): string {
  const {
    hydrated,
    isOffline,
    isSyncing,
    pendingCount,
    failedCount,
    syncStatus,
    corruptionInfo,
    lastUpdated,
  } = params;

  if (!hydrated) {
    return formatOfflineIndicatorText(lastUpdated);
  }
  if (corruptionInfo) {
    return 'Offline queue recovery notice: corrupted entry quarantined.';
  }
  if (isSyncing) {
    const totalSyncing = pendingCount + failedCount;
    return totalSyncing > 0
      ? `Syncing ${totalSyncing} change${totalSyncing === 1 ? '' : 's'}…`
      : 'Syncing pending changes…';
  }
  if (syncStatus === 'auth_required') {
    return `Sign in required to sync ${pendingCount + failedCount} pending change${pendingCount + failedCount === 1 ? '' : 's'}`;
  }
  if (failedCount > 0 && pendingCount > 0) {
    return `${pendingCount} pending • ${failedCount} failed sync`;
  }
  if (failedCount > 0) {
    return `${failedCount} change${failedCount === 1 ? '' : 's'} failed to sync`;
  }
  if (!isOffline && pendingCount > 0) {
    return `${pendingCount} pending change${pendingCount === 1 ? '' : 's'} waiting to sync`;
  }
  if (isOffline && pendingCount > 0) {
    return `${formatOfflineIndicatorText(lastUpdated)} • ${pendingCount} pending`;
  }
  return formatOfflineIndicatorText(lastUpdated);
}
