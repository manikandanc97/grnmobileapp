import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginCriticalOperation,
  getReloadSafetyStatus,
  resetReloadGuards,
  setUnsavedFormState,
} from '../src/lib/updateReloadGuard.ts';
import { createOtaUpdateController } from '../src/services/otaUpdateCore.ts';

function createMockDeps(overrides = {}) {
  const prompts = [];
  const blockedAlerts = [];
  const counters = {
    checkCalls: 0,
    fetchCalls: 0,
    reloadCalls: 0,
  };

  const deps = {
    isSupported: () => ({ supported: true, reason: null }),
    isConnected: async () => true,
    checkForUpdateAsync: async () => {
      counters.checkCalls += 1;
      return { isAvailable: false, manifest: null };
    },
    fetchUpdateAsync: async () => {
      counters.fetchCalls += 1;
      return { isNew: true, manifest: { id: 'manifest-1', createdAt: '2026-12-19T00:00:00Z' } };
    },
    reloadAsync: async () => {
      counters.reloadCalls += 1;
    },
    getReloadSafety: getReloadSafetyStatus,
    getDefaultSafetyContext: () => ({ isSyncing: false, pendingOfflineCount: 0 }),
    showPrompt: (opts) => {
      prompts.push(opts);
    },
    showBlockedAlert: (title, message) => {
      blockedAlerts.push({ title, message });
    },
    now: () => 1_700_000_000_000,
    minAutoCheckIntervalMs: 300_000,
    ...overrides,
  };

  return Object.assign(deps, {
    prompts,
    blockedAlerts,
    counters,
  });
}

test('reload guard blocks active operations, unsaved forms, and active sync; warns on pending offline entries', () => {
  resetReloadGuards();

  assert.deepEqual(getReloadSafetyStatus(), {
    canReload: true,
    blockReason: null,
    warningMessage: null,
  });

  const releaseOp = beginCriticalOperation('Saving expense');
  const duringOp = getReloadSafetyStatus();
  assert.equal(duringOp.canReload, false);
  assert.match(duringOp.blockReason || '', /Saving expense/);
  releaseOp();
  releaseOp();

  setUnsavedFormState('expense-form', true);
  const duringDirty = getReloadSafetyStatus();
  assert.equal(duringDirty.canReload, false);
  assert.match(duringDirty.blockReason || '', /unsaved form/i);
  setUnsavedFormState('expense-form', false);

  const duringSync = getReloadSafetyStatus({ isSyncing: true, pendingOfflineCount: 2 });
  assert.equal(duringSync.canReload, false);
  assert.match(duringSync.blockReason || '', /synchronization/i);

  const withPending = getReloadSafetyStatus({ isSyncing: false, pendingOfflineCount: 3 });
  assert.equal(withPending.canReload, true);
  assert.equal(withPending.blockReason, null);
  assert.match(withPending.warningMessage || '', /3 pending offline entries/);
});

test('controller deduplicates concurrent checks and concurrent downloads', async () => {
  resetReloadGuards();
  let resolveCheck;
  let resolveFetch;

  let checkCount = 0;
  let fetchCount = 0;
  const wrappedDeps = createMockDeps({
    checkForUpdateAsync: () => {
      checkCount += 1;
      return new Promise((resolve) => {
        resolveCheck = resolve;
      });
    },
    fetchUpdateAsync: () => {
      fetchCount += 1;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    },
  });

  const controller = createOtaUpdateController(wrappedDeps);

  const c1 = controller.checkForUpdates({ source: 'manual' });
  const c2 = controller.checkForUpdates({ source: 'auto' });
  assert.equal(controller.getState().status, 'checking');
  await new Promise((r) => setTimeout(r, 0));
  resolveCheck({ isAvailable: true, manifest: { id: 'm-123' } });
  await Promise.all([c1, c2]);

  assert.equal(checkCount, 1);
  assert.equal(controller.getState().status, 'available');
  assert.equal(controller.getState().manifestId, 'm-123');

  const d1 = controller.downloadUpdate({ source: 'manual' });
  const d2 = controller.downloadUpdate({ source: 'auto' });
  assert.equal(controller.getState().status, 'downloading');
  await new Promise((r) => setTimeout(r, 0));
  resolveFetch({ isNew: true, manifest: { id: 'm-123' } });
  await Promise.all([d1, d2]);

  assert.equal(fetchCount, 1);
  assert.equal(controller.getState().status, 'ready');
});

test('controller handles unsupported environment and offline connectivity gracefully', async () => {
  resetReloadGuards();
  const unsupportedDeps = createMockDeps({
    isSupported: () => ({ supported: false, reason: 'OTA updates are disabled in development mode.' }),
  });
  const unsupportedCtrl = createOtaUpdateController(unsupportedDeps);
  await unsupportedCtrl.checkForUpdates({ source: 'manual' });
  assert.equal(unsupportedCtrl.getState().status, 'failed');
  assert.equal(unsupportedDeps.counters.checkCalls, 0);

  const offlineDeps = createMockDeps({
    isConnected: async () => false,
  });
  const offlineCtrl = createOtaUpdateController(offlineDeps);
  await offlineCtrl.checkForUpdates({ source: 'auto' });
  assert.equal(offlineCtrl.getState().status, 'idle');

  await offlineCtrl.checkForUpdates({ source: 'manual' });
  assert.equal(offlineCtrl.getState().status, 'failed');
  assert.match(offlineCtrl.getState().errorMessage || '', /offline/i);
});

test('controller retries download when manifestId is known and blocks unsafe reload', async () => {
  resetReloadGuards();
  let shouldFailFetch = true;
  const deps = createMockDeps({
    checkForUpdateAsync: async () => ({
      isAvailable: true,
      manifest: { id: 'm-retry', createdAt: '2026-12-19T12:00:00Z' },
    }),
    fetchUpdateAsync: async () => {
      if (shouldFailFetch) {
        throw new Error('Network timeout while downloading');
      }
      return { isNew: true, manifest: { id: 'm-retry' } };
    },
  });

  const controller = createOtaUpdateController(deps);
  await controller.checkForUpdates({ source: 'manual' });
  assert.equal(controller.getState().status, 'available');

  await controller.downloadUpdate({ source: 'manual' });
  assert.equal(controller.getState().status, 'failed');
  assert.match(controller.getState().errorMessage || '', /internet connection/i);

  shouldFailFetch = false;
  await controller.retry();
  assert.equal(controller.getState().status, 'ready');

  setUnsavedFormState('site-form', true);
  const blocked = await controller.applyUpdate();
  assert.equal(blocked, false);
  assert.equal(deps.blockedAlerts.length, 1);
  assert.equal(deps.counters.reloadCalls, 0);

  setUnsavedFormState('site-form', false);
  const prompted = await controller.applyUpdate({
    safetyContext: { pendingOfflineCount: 2 },
  });
  assert.equal(prompted, true);
  assert.equal(deps.prompts.length, 1);
  assert.match(deps.prompts[0].message, /2 pending offline entries/);
  assert.equal(deps.counters.reloadCalls, 0);

  deps.prompts[0].onConfirm();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(deps.counters.reloadCalls, 1);
});

test('auto check throttles and avoids duplicate prompts for same manifest', async () => {
  resetReloadGuards();
  let nowMs = 1_000_000;
  let checkCount = 0;
  const deps = createMockDeps({
    now: () => nowMs,
    minAutoCheckIntervalMs: 300_000,
    checkForUpdateAsync: async () => {
      checkCount += 1;
      return { isAvailable: true, manifest: { id: 'm-auto-1' } };
    },
    fetchUpdateAsync: async () => ({ isNew: true, manifest: { id: 'm-auto-1' } }),
  });

  const controller = createOtaUpdateController(deps);
  await controller.checkAndFetchAuto(true);
  assert.equal(checkCount, 1);
  assert.equal(deps.prompts.length, 1);

  nowMs += 60_000;
  await controller.checkAndFetchAuto(false);
  assert.equal(checkCount, 1);
  assert.equal(deps.prompts.length, 1);
});
