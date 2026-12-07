import { useContext } from 'react';
import {
  OfflineSyncContext,
  OfflineSyncContextValue,
  DEFAULT_OFFLINE_SYNC_STATE,
  SyncStateLabel,
} from '@/providers/OfflineSyncProvider';

export type { SyncStateLabel };
export type UseOfflineSyncResult = OfflineSyncContextValue;

export function useOfflineSync(): UseOfflineSyncResult {
  const ctx = useContext(OfflineSyncContext);
  return ctx ?? DEFAULT_OFFLINE_SYNC_STATE;
}
