'use strict';

/**
 * Stage 7.6.2 – Automatic Synchronization, Error Classification & Failure Recovery Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Stage 7.6.2 [Classification]: offlineSync classifies transient, auth, and permanent errors including INSUFFICIENT_STOCK & PGRST116', () => {
  const syncSrc = readSrc('src/services/offlineSync.ts');
  assert.ok(syncSrc.includes('export function classifySyncError'), 'offlineSync must export classifySyncError');
  assert.ok(syncSrc.includes("msg.includes('insufficient_stock')"), 'isPermanentSyncError must match INSUFFICIENT_STOCK');
  assert.ok(syncSrc.includes("code === 'PGRST116'"), 'isPermanentSyncError must match PGRST116 missing row');
  assert.ok(syncSrc.includes('error_category'), 'offlineSync must persist error_category on failed/retried operations');
});

test('Stage 7.6.2 [AutoSync]: offlineSync triggers on auth restore/init, foreground, online enqueue, and exponential backoff', () => {
  const syncSrc = readSrc('src/services/offlineSync.ts');
  assert.ok(syncSrc.includes("event === 'INITIAL_SESSION'"), 'autoSync must handle INITIAL_SESSION');
  assert.ok(syncSrc.includes("event === 'TOKEN_REFRESHED'"), 'autoSync must handle TOKEN_REFRESHED');
  assert.ok(syncSrc.includes('appState?.addEventListener'), 'autoSync must listen for AppState foreground');
  assert.ok(syncSrc.includes('offlineQueue?.subscribe'), 'autoSync must trigger when new pending operations are enqueued online');
  assert.ok(syncSrc.includes('scheduleRetryBackoff'), 'autoSync must schedule bounded exponential backoff with jitter for transient errors');
  assert.ok(syncSrc.includes('appStateSubscription?.remove?.()') || syncSrc.includes('this.appStateSubscription.remove()'), 'disposeAutoSync must clean up AppState listener');
  assert.ok(syncSrc.includes('this.queueUnsubscribe()'), 'disposeAutoSync must clean up queue subscription');
});

test('Stage 7.6.2 [Recovery]: OfflineSyncProvider & OfflineIndicator support Failure Details modal and confirmed discard', () => {
  const providerSrc = readSrc('src/providers/OfflineSyncProvider.tsx');
  assert.ok(providerSrc.includes('discardFailedOperation'), 'OfflineSyncProvider must expose discardFailedOperation');
  assert.ok(providerSrc.includes('offlineSync.syncPendingOperations(targetUserId)'), 'OfflineSyncProvider must auto-sync pending ops on hydration when online');

  const indicatorSrc = readSrc('src/components/ui/OfflineIndicator.tsx');
  assert.ok(indicatorSrc.includes('Sync Failure Details'), 'OfflineIndicator must render Sync Failure Details modal');
  assert.ok(indicatorSrc.includes('ConfirmDeleteDialog'), 'OfflineIndicator must use GRN ConfirmDeleteDialog instead of native Alert.alert');
  assert.ok(indicatorSrc.includes('Discard Unsynchronized Change?'), 'OfflineIndicator must require explicit confirmation before discarding failed op');
  assert.ok(indicatorSrc.includes('isPermanentSyncError'), 'OfflineIndicator must classify legacy failed ops accurately');

  const settingsSrc = readSrc('src/app/(app)/settings.tsx');
  assert.ok(!settingsSrc.includes('Alert.alert'), 'settings.tsx must use GRN ErrorDialog instead of native Alert.alert');
});
