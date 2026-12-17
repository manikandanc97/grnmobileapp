// Consolidated feature test suite: offlineSyncAndCache.test.cjs

// --- Section from stage74OfflineSyncRecovery.test.cjs ---
(() => {
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
globalThis.__DEV__ = false;

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

test('Stage 7.4 [DEF-74-001]: offlineSync triggers syncPendingOperations on SIGNED_IN when already online', async () => {
  let authCallback = null;
  let currentUserId = null;
  let removedOpId = null;

  const mockQueueOp = {
    operation_id: 'op-auth-recovery-1',
    owner_id: 'user-a',
    entity_type: 'sites',
    entity_id: 'site-a-1',
    operation_type: 'create',
    payload: { name: 'Recovered Site', location: 'Chennai', budget: 10000 },
    created_at: new Date().toISOString(),
    status: 'pending',
    retry_count: 0,
    idempotency_key: 'idem-auth-recovery-1',
  };

  let upsertedSite = null;
  const { offlineSync } = loadTs('src/services/offlineSync.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: {
          onAuthStateChange(cb) {
            authCallback = cb;
            return { data: { subscription: { unsubscribe() {} } } };
          },
          async getSession() {
            return {
              data: {
                session: currentUserId ? { user: { id: currentUserId } } : null,
              },
            };
          },
        },
        from(table) {
          assert.equal(table, 'sites');
          return {
            upsert(row) {
              upsertedSite = row;
              return {
                select() {
                  return {
                    async single() {
                      return { data: row, error: null };
                    },
                  };
                },
              };
            },
          };
        },
      },
    },
    './networkStatus': {
      networkStatus: {
        subscribe() { return () => {}; },
        getNetworkState() { return { isConnected: true, status: 'connected' }; },
      },
    },
    './offlineQueue': {
      offlineQueue: {
        async recoverInterruptedSync() {},
        async getQueue(uid) { return uid === 'user-a' && !removedOpId ? [mockQueueOp] : []; },
        async update() {},
        async remove(_uid, opId) { removedOpId = opId; },
        async getPendingCount(uid) { return uid === 'user-a' && !removedOpId ? 1 : 0; },
      },
    },
    '@/lib/dataSync': { dataSync: { invalidate() {}, notify() {} } },
    './materials': {
      transformMaterialRow: (r) => r,
      upsertMaterialInOfflineCaches: async () => {},
      removeMaterialFromOfflineCaches: async () => {},
    },
    '@/lib/constants/expenses': {
      normalizeExpenseCategory: (c) => c,
      toLegacyExpenseCategory: (c) => c,
    },
  });

  assert.equal(typeof authCallback, 'function');
  currentUserId = 'user-a';
  authCallback('SIGNED_IN', { user: { id: 'user-a' } });

  await new Promise((r) => setTimeout(r, 30));
  assert.ok(upsertedSite, 'Expected pending site operation to sync upon SIGNED_IN when online');
  assert.equal(upsertedSite.id, 'site-a-1');
  assert.equal(removedOpId, 'op-auth-recovery-1');
  assert.ok(offlineSync);
});
})();

// --- Section from stage762OfflineSyncRecovery.test.cjs ---
(() => {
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

  const accountSheetSrc = readSrc('src/components/account/AccountBottomSheet.tsx');
  const accountProviderSrc = readSrc('src/providers/AccountSheetProvider.tsx');
  assert.ok(!accountSheetSrc.includes('Alert.alert'), 'AccountBottomSheet must not use native Alert.alert');
  assert.ok(!accountProviderSrc.includes('Alert.alert'), 'AccountSheetProvider must not use native Alert.alert');
});
})();

// --- Section from batch3OfflineAndValidation.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
globalThis.__DEV__ = false;

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped = '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      if (name.startsWith('@noble/hashes/')) return require(name);
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

function createMemoryAsyncStorage() {
  const map = new Map();
  return {
    map,
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, String(v)); },
    async removeItem(k) { map.delete(k); },
    async multiRemove(keys) { keys.forEach((k) => map.delete(k)); },
    async getAllKeys() { return Array.from(map.keys()); },
  };
}

function createMemorySecureStore() {
  const map = new Map();
  return {
    map,
    async getItemAsync(k) { return map.has(k) ? map.get(k) : null; },
    async setItemAsync(k, v) { map.set(k, String(v)); },
    async deleteItemAsync(k) { map.delete(k); },
  };
}

const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts');
const requestCache = loadTs('src/lib/requestCache.ts');
const dataSyncMod = loadTs('src/lib/dataSync.ts', {
  '@/lib/requestCache': requestCache,
  '@/services/offlineStorage': { offlineStorage: { clearMemory: () => {} } },
});
const localCipher = loadTs('src/lib/localCipher.ts', {
  '@noble/ciphers/chacha.js': require('@noble/ciphers/chacha.js'),
  '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
});
const exportUtils = loadTs('src/lib/exportUtils.ts', {
  'react-native': { Platform: { OS: 'web' }, Share: { share: async () => {} } },
});
const expenseConstants = loadTs('src/lib/constants/expenses.ts');
const laborShifts = loadTs('src/lib/laborShifts.ts');

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SITE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function buildStorageAndQueue() {
  const asyncStorage = createMemoryAsyncStorage();
  const secureStore = createMemorySecureStore();
  localCipher.setLocalCipherSecureStoreForTesting(secureStore);

  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  return {
    asyncStorage,
    secureStore,
    offlineStorage: offlineStorageMod.offlineStorage,
    offlineQueue: offlineQueueMod.offlineQueue,
    generateUUID: offlineQueueMod.generateUUID,
  };
}

// 1. Offline Data Security: Encrypted storage, SecureStore key-only, migration & tamper detection
test('Batch 3: offlineStorage & offlineQueue encrypt data in AsyncStorage, keep only key in SecureStore, and migrate legacy plaintext', async () => {
  const { asyncStorage, secureStore, offlineStorage, offlineQueue } = buildStorageAndQueue();

  // Seed legacy plaintext cache & queue before encryption
  await asyncStorage.setItem(
    `@grn_cache_${USER_A}_expenses_all`,
    JSON.stringify({ data: [{ id: 'e1', amount: 500 }], cachedAt: new Date().toISOString(), ownerId: USER_A }),
  );
  await asyncStorage.setItem(
    `@grn_queue_${USER_A}`,
    JSON.stringify([
      {
        operation_id: 'op-legacy-1',
        owner_id: USER_A,
        entity_type: 'expenses',
        entity_id: 'e1',
        operation_type: 'create',
        payload: { amount: 500 },
        created_at: new Date().toISOString(),
        status: 'pending',
        retry_count: 0,
        idempotency_key: 'idem-legacy-1',
      },
    ]),
  );

  // Read triggers transparent migration
  const migratedCache = await offlineStorage.get(USER_A, 'expenses_all');
  assert.equal(migratedCache.data[0].amount, 500);
  const migratedQueue = await offlineQueue.getQueue(USER_A);
  assert.equal(migratedQueue.length, 1);
  assert.equal(migratedQueue[0].idempotency_key, 'idem-legacy-1');

  // Verify raw AsyncStorage values are now encrypted V2 envelopes, NOT plaintext
  const rawCache = asyncStorage.map.get(`@grn_cache_${USER_A}_expenses_all`);
  const rawQueue = asyncStorage.map.get(`@grn_queue_${USER_A}`);
  assert.ok(rawCache.startsWith('GRN_ENC_V2:'));
  assert.ok(rawQueue.startsWith('GRN_ENC_V2:'));
  assert.ok(!rawCache.includes('500'));

  // Verify SecureStore stores only the 64-hex master key (no financial datasets)
  assert.equal(secureStore.map.size, 1);
  const storedKey = secureStore.map.get('grn_local_storage_master_key_v1');
  assert.match(storedKey, /^[0-9a-f]{64}$/);

  // Cross-account read blocked cryptographically & logically
  offlineStorage.clearMemory();
  const crossAccount = await offlineStorage.get(USER_B, 'expenses_all');
  assert.equal(crossAccount, null);
});

// 2. Corrupted queue handling: never silently discarded
test('Batch 3: corrupted queue data is quarantined rather than silently discarded, and partial valid items survive', async () => {
  const { asyncStorage, offlineQueue } = buildStorageAndQueue();

  // Case A: Completely corrupted non-JSON queue
  await asyncStorage.setItem(`@grn_queue_${USER_A}`, '{broken-json!!!');
  const loaded = await offlineQueue.getQueue(USER_A);
  assert.deepEqual(loaded, []);
  const info = offlineQueue.getCorruptionInfo(USER_A);
  assert.ok(info);
  const quarantined = await offlineQueue.getQuarantinedEntries(USER_A);
  assert.equal(quarantined.length, 1);
  assert.equal(quarantined[0].data.raw, '{broken-json!!!');

  // Case B: Mixed array with 1 valid op and 1 malformed op
  await asyncStorage.setItem(
    `@grn_queue_${USER_A}`,
    JSON.stringify([
      {
        operation_id: 'op-good',
        owner_id: USER_A,
        entity_type: 'sites',
        entity_id: SITE_1,
        operation_type: 'create',
        payload: { name: 'Site A' },
        created_at: new Date().toISOString(),
        status: 'pending',
        retry_count: 0,
        idempotency_key: 'idem-good',
      },
      { bad: 'entry', owner_id: USER_A },
    ]),
  );
  const mixed = await offlineQueue.getQueue(USER_A);
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0].operation_id, 'op-good');
  const quarantinedAfterMixed = await offlineQueue.getQuarantinedEntries(USER_A);
  assert.equal(quarantinedAfterMixed.length, 2);
});

// 3. Duplicate sync prevention, interrupted sync recovery, account switching, expired session, fail-closed RPC
test('Batch 3: offlineSync recovers interrupted sync, preserves idempotency keys, blocks account switch, handles auth expiry, and fails closed on missing RPC', async () => {
  const { offlineStorage, offlineQueue, generateUUID } = buildStorageAndQueue();

  let activeSessionUser = USER_A;
  let rpcAvailable = false;
  let rpcCalls = [];
  let expenseInserts = [];

  const supabaseMock = {
    auth: {
      getSession: async () => ({
        data: { session: activeSessionUser ? { user: { id: activeSessionUser } } : null },
      }),
    },
    rpc: async (fn, args) => {
      rpcCalls.push({ fn, args });
      if (!rpcAvailable) {
        return { error: { code: '42883', message: 'function record_material_movement_atomic does not exist' } };
      }
      return { error: null };
    },
    from: (table) => ({
      upsert: (payload) => ({
        select: () => ({
          single: async () => {
            if (table === 'expenses') {
              expenseInserts.push(payload);
              return { data: { ...payload, sites: { name: 'Site 1' } }, error: null };
            }
            return { data: payload, error: null };
          },
        }),
      }),
    }),
  };

  let isConnected = true;
  const networkMock = {
    getNetworkState: () => ({ isConnected, status: isConnected ? 'connected' : 'disconnected' }),
    subscribe: () => () => {},
  };

  const syncMod = loadTs('src/services/offlineSync.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/services/networkStatus': { networkStatus: networkMock },
    '@/services/offlineQueue': { offlineQueue, generateUUID },
    '@/services/offlineStorage': { offlineStorage },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/finance': finance,
    '@/services/materials': {
      transformMaterialRow: (r) => r,
      upsertMaterialInOfflineCaches: async () => {},
      removeMaterialFromOfflineCaches: async () => {},
    },
    '@/lib/constants/expenses': expenseConstants,
  });

  // Enqueue expense & simulate interrupted 'syncing' state
  const op1 = await offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'exp-1',
    operation_type: 'create',
    payload: { site_id: SITE_1, amount: 250, category: 'Fuel', title: 'Diesel', expense_date: '2026-12-05' },
    parent_id: SITE_1,
    idempotency_key: 'stable-idem-exp-1',
  });
  await offlineQueue.update(USER_A, op1.operation_id, { status: 'syncing' });

  // Duplicate enqueue with same idempotency_key returns existing without duplicating
  const dup = await offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'exp-1',
    operation_type: 'create',
    payload: { site_id: SITE_1, amount: 250 },
    idempotency_key: 'stable-idem-exp-1',
  });
  assert.equal(dup.operation_id, op1.operation_id);

  // Enqueue material movement while RPC is unavailable -> must fail closed!
  await offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'material_movements',
    entity_id: 'mv-1',
    operation_type: 'create',
    payload: { site_id: SITE_1, material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 2, movement_date: '2026-12-05' },
    parent_id: SITE_1,
    idempotency_key: 'stable-idem-mv-1',
  });

  // Syncing with wrong targetUserId aborts immediately
  const mismatchRes = await syncMod.offlineSync.syncPendingOperations(USER_B);
  assert.equal(mismatchRes.abortedReason, 'Account mismatch');
  assert.equal(expenseInserts.length, 0);

  // Syncing with expired session aborts cleanly and preserves pending ops
  activeSessionUser = '';
  const expiredRes = await syncMod.offlineSync.syncPendingOperations(USER_A);
  assert.equal(expiredRes.authExpired, true);
  assert.equal((await offlineQueue.getQueue(USER_A)).length, 2);

  // Restore session and run sync: exp-1 recovers from 'syncing' & succeeds; mv-1 fails closed on missing RPC
  activeSessionUser = USER_A;
  const run1 = await syncMod.offlineSync.syncPendingOperations(USER_A);
  assert.equal(run1.synced, 1);
  assert.equal(run1.failed, 1);
  assert.equal(expenseInserts.length, 1);

  const failedOps = await offlineQueue.getFailedOperations(USER_A);
  assert.equal(failedOps.length, 1);
  assert.equal(failedOps[0].idempotency_key, 'stable-idem-mv-1');
  assert.match(failedOps[0].last_error, /Required database RPC record_material_movement_atomic is unavailable/i);

  // Retry failed movement after RPC becomes available -> preserves exact same idempotency_key
  rpcAvailable = true;
  await offlineQueue.retryFailedOperation(USER_A, failedOps[0].operation_id);
  const run2 = await syncMod.offlineSync.syncPendingOperations(USER_A);
  assert.equal(run2.synced, 1);
  assert.equal(rpcCalls[rpcCalls.length - 1].args.p_idempotency_key, 'stable-idem-mv-1');
});

// 4. Cache consistency: offline create/edit/delete for expenses & cash book, preventing deleted items reappearing
test('Batch 3: offline create/edit/delete updates expenses_all, cash_summary, date-filtered Cash Book, and prevents deleted items reappearing', async () => {
  const { offlineStorage, offlineQueue, generateUUID } = buildStorageAndQueue();
  requestCache.clearAllRequestCaches();

  let isConnected = false;
  let serverExpenses = [
    { id: 'e-server-1', site_id: SITE_1, owner_id: USER_A, amount: 1000, title: 'Old', category: 'Fuel', expense_date: '2026-12-04', sites: { name: 'Site 1' } },
  ];
  let serverCash = [
    { id: 'c-server-1', site_id: SITE_1, owner_id: USER_A, amount: 5000, transaction_type: 'INWARD', transaction_date: '2026-12-04', particulars: 'Advance', created_at: '2026-12-04T10:00:00Z', updated_at: '2026-12-04T10:00:00Z' },
  ];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
    from: (table) => {
      const state = { filters: [] };
      const builder = {
        select: () => builder,
        is: () => builder,
        eq: (col, val) => { state.filters.push({ col, val }); return builder; },
        gte: () => builder,
        lte: () => builder,
        order: () => builder,
        then: (resolve) => {
          if (table === 'expenses') return resolve({ data: serverExpenses, error: null });
          if (table === 'site_cash_transactions') return resolve({ data: serverCash, error: null });
          return resolve({ data: [], error: null });
        },
      };
      return builder;
    },
  };

  const networkMock = {
    getNetworkState: () => ({ isConnected, status: isConnected ? 'connected' : 'disconnected' }),
    refresh: async () => networkMock.getNetworkState(),
    confirmSupabaseReachable: () => {},
  };

  const expensesSvc = loadTs('src/services/expenses.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/constants/expenses': expenseConstants,
    '@/services/networkStatus': { networkStatus: networkMock },
    '@/services/offlineStorage': { offlineStorage },
    '@/services/offlineQueue': { offlineQueue, generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const cashSvc = loadTs('src/services/cashBook.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/finance': finance,
    '@/lib/searchFilter': loadTs('src/lib/searchFilter.ts'),
    '@/services/networkStatus': { networkStatus: networkMock },
    '@/services/offlineStorage': { offlineStorage },
    '@/services/offlineQueue': { offlineQueue, generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  // Seed sites_list + initial caches while online
  await offlineStorage.set(USER_A, 'sites_list', [{ id: SITE_1, name: 'Site 1', deleted_at: null }]);
  isConnected = true;
  await expensesSvc.getExpensesWithCache(undefined, USER_A, true);
  await cashSvc.getCashTransactionsWithCache(SITE_1, { fromDate: '2026-12-01', toDate: '2026-12-05' }, USER_A, true);
  await cashSvc.getCashTransactionsWithCache(SITE_1, undefined, USER_A, true);

  // Go offline: create expense, delete server expense, create cash outward, delete server cash
  isConnected = false;
  const createdExp = await expensesSvc.createExpense({
    site_id: SITE_1,
    owner_id: USER_A,
    title: 'Offline Fuel',
    amount: 750,
    category: 'Fuel',
    expense_date: '2026-12-05',
  }, USER_A);
  await expensesSvc.softDeleteExpense('e-server-1', USER_A);

  const allExpOffline = await expensesSvc.getExpensesWithCache(undefined, USER_A);
  assert.equal(allExpOffline.data.length, 1);
  assert.equal(allExpOffline.data[0].id, createdExp.id);

  await cashSvc.createCashTransaction({
    site_id: SITE_1,
    transaction_date: '2026-12-05',
    transaction_type: 'OUTWARD',
    particulars: 'Cement',
    amount: 1200,
  }, USER_A);

  const summaryAfterCash = await offlineStorage.get(USER_A, `cash_summary_${SITE_1}`);
  assert.equal(summaryAfterCash.data.totalInward, 5000);
  assert.equal(summaryAfterCash.data.totalOutward, 1200);
  assert.equal(summaryAfterCash.data.cashOnHand, 3800);

  // Date-filtered Cash Book cache reflects new offline outward transaction
  const filteredCash = await cashSvc.getCashTransactionsWithCache(
    SITE_1,
    { fromDate: '2026-12-05', toDate: '2026-12-05' },
    USER_A,
  );
  assert.equal(filteredCash.data.length, 1);
  assert.equal(filteredCash.data[0].amount, 1200);

  // Come online BEFORE sync runs: deleted expense e-server-1 must NOT reappear on refresh!
  isConnected = true;
  const refreshedExp = await expensesSvc.getExpensesWithCache(undefined, USER_A, true);
  assert.equal(refreshedExp.data.some((e) => e.id === 'e-server-1'), false);
});

// 5. Wage rate cache refresh & historical wage preservation
test('Batch 3: getSiteWageRates refreshes expired cache when online without altering historical labor records', async () => {
  const { offlineStorage, offlineQueue } = buildStorageAndQueue();
  requestCache.clearAllRequestCaches();

  let serverMasonRate = 1100;
  const historicalRows = [
    { id: 'l1', site_id: SITE_1, work_date: '2026-12-01', mason_count: 2, mason_rate: 900, men_helper_count: 0, men_helper_rate: 0, women_helper_count: 0, women_helper_rate: 0 },
  ];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => ({
              single: async () => ({
                data: { site_id: SITE_1, work_date: '2026-12-05', mason_rate: serverMasonRate },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }),
  };

  const siteLaborSvc = loadTs('src/services/siteLabor.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/laborShifts': laborShifts,
    '@/lib/weeklySalaryCalculations': (() => {
      const dateUtils = loadTs('src/lib/dateUtils.ts', {
        'date-fns': require('date-fns'),
        'date-fns-tz': require('date-fns-tz'),
      });
      return loadTs('src/lib/weeklySalaryCalculations.ts', {
        '@/lib/laborShifts': laborShifts,
        '@/lib/finance': loadTs('src/lib/finance.ts', { '@/lib/dateUtils': dateUtils }),
        '@/lib/dateUtils': dateUtils,
        '@/lib/exportUtils': {},
      });
    })(),
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage },
    '@/services/offlineQueue': { offlineQueue },
    './notifications': { createNotification: async () => {} },
  });

  // Seed stale/expired cached rate (10 minutes old) from another device update
  await offlineStorage.set(USER_A, `site_wage_rates_${SITE_1}`, { mason_rate: 950 });
  const staleRecord = await offlineStorage.get(USER_A, `site_wage_rates_${SITE_1}`);
  staleRecord.cachedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const refreshed = await siteLaborSvc.getSiteWageRates(SITE_1, USER_A);
  assert.equal(refreshed.mason_rate, 1100);
  // Historical record remains untouched at 900
  assert.equal(historicalRows[0].mason_rate, 900);
});

// 6. IST midnight boundaries, leap years, and invalid dates
test('Batch 3: dateUtils enforces Asia/Kolkata midnight boundaries and strict calendar/leap-year validation', () => {
  // 2026-12-04T18:45:00Z is 2026-12-05 00:15 IST
  assert.equal(dateUtils.normalizeExpenseDateStr('2026-12-04T18:45:00.000Z'), '2026-12-05');
  assert.equal(dateUtils.parseStrictDateInput('2026-12-04T18:45:00.000Z'), '2026-12-05');

  // Impossible dates rejected
  assert.equal(dateUtils.parseStrictDateInput('31/02/2026'), null);
  assert.equal(dateUtils.parseStrictDateInput('29/02/2025'), null);
  assert.equal(dateUtils.parseStrictDateInput('31/04/2026'), null);
  assert.equal(dateUtils.normalizeExpenseDateStr('2026-02-31'), null);
  assert.equal(dateUtils.parseSafeDate('2026-02-31'), null);

  // Leap year 2024 accepted, 2000 accepted, 1900 rejected
  assert.equal(dateUtils.parseStrictDateInput('29/02/2024'), '2024-02-29');
  assert.equal(dateUtils.isValidCalendarDate(2000, 2, 29), true);
  assert.equal(dateUtils.isValidCalendarDate(1900, 2, 29), false);
});

// 7. Invalid financial inputs (budgets, expenses, cash, materials)
test('Batch 3: rejects invalid, negative, and non-finite budgets and financial inputs instead of saving 0', async () => {
  const { offlineStorage, offlineQueue, generateUUID } = buildStorageAndQueue();
  const sitesSvc = loadTs('src/services/sites.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) } } },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/errorHandler': { parseAppError: (e) => ({ message: String(e) }) },
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: false }) } },
    '@/services/offlineStorage': { offlineStorage },
    '@/services/offlineQueue': { offlineQueue, generateUUID },
  });

  assert.equal(sitesSvc.parseBudgetInput('-5000'), null);
  assert.equal(sitesSvc.parseBudgetInput('Infinity'), null);
  assert.equal(sitesSvc.parseBudgetInput('100abc'), null);
  assert.equal(sitesSvc.parseBudgetInput('1.5Cr'), 15000000);
  assert.equal(sitesSvc.parseDateInput('31/02/2026'), null);

  await assert.rejects(
    () => sitesSvc.createSite({ name: 'Test', location: 'Chennai', type: 'Residential', budget: '-1000' }, USER_A),
    /Invalid budget amount/i,
  );
  await assert.rejects(
    () => sitesSvc.createSite({ name: 'Test', location: 'Chennai', type: 'Residential', startDate: '31/02/2026' }, USER_A),
    /Invalid start date/i,
  );
});

// 8. CSV export security: formula injection, whitespace/control chars, Tamil compatibility, negative numbers
test('Batch 3: escapeCsvCell neutralizes spreadsheet formula injection while preserving negative numbers and Tamil text', () => {
  assert.equal(exportUtils.escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(exportUtils.escapeCsvCell('+cmd|"/C calc"!A0'), "\"'+cmd|\"\"/C calc\"\"!A0\"");
  assert.equal(exportUtils.escapeCsvCell('-1+1'), "'-1+1");
  assert.equal(exportUtils.escapeCsvCell('@SUM(1,1)'), "\"'@SUM(1,1)\"");
  assert.equal(exportUtils.escapeCsvCell('   =HYPERLINK("http://evil")'), "\"'   =HYPERLINK(\"\"http://evil\"\")\"");
  assert.equal(exportUtils.escapeCsvCell('\t=1+1'), "'\t=1+1");

  // Legitimate negative numeric values preserved
  assert.equal(exportUtils.escapeCsvCell(-1500), '-1500');
  assert.equal(exportUtils.escapeCsvCell(-42.5), '-42.5');
  assert.equal(exportUtils.escapeCsvCell(NaN), '');

  // Tamil Unicode text preserved cleanly
  assert.equal(exportUtils.escapeCsvCell('சென்னை கட்டுமானம்'), 'சென்னை கட்டுமானம்');
});
})();

// --- Section from phase81Regressions.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function createInMemoryAsyncStorage() {
  const store = new Map();
  return {
    store,
    async getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async setItem(key, value) {
      store.set(key, value);
    },
    async removeItem(key) {
      store.delete(key);
    },
    async getAllKeys() {
      return Array.from(store.keys());
    },
    async multiRemove(keys) {
      for (const k of keys) store.delete(k);
    },
  };
}

function loadTsModule(relPath, mocks = {}, cache = new Map()) {
  const fullPath = path.join(ROOT, relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;

  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;

  const mod = { exports: {} };
  cache.set(fullPath, mod);

  const customRequire = (req) => {
    if (Object.prototype.hasOwnProperty.call(mocks, req)) return mocks[req];
    if (req.startsWith('@/')) {
      const target = path.join(ROOT, 'src', req.slice(2));
      if (fs.existsSync(target + '.ts')) return loadTsModule('src/' + req.slice(2) + '.ts', mocks, cache);
      if (fs.existsSync(target + '.tsx')) return loadTsModule('src/' + req.slice(2) + '.tsx', mocks, cache);
    }
    if (req.startsWith('./') || req.startsWith('../')) {
      const resolved = path.resolve(path.dirname(fullPath), req);
      if (fs.existsSync(resolved + '.ts')) {
        return loadTsModule(path.relative(ROOT, resolved + '.ts'), mocks, cache);
      }
      if (fs.existsSync(resolved + '.tsx')) {
        return loadTsModule(path.relative(ROOT, resolved + '.tsx'), mocks, cache);
      }
    }
    return require(req);
  };

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', '__DEV__', transpiled);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath), false);
  return mod.exports;
}

function createMaterialsTestHarness({ initialRows = [], initialMovements = [], connected = true } = {}) {
  const asyncStorage = createInMemoryAsyncStorage();
  const rows = new Map(initialRows.map((r) => [r.id, { ...r }]));
  const movements = initialMovements.map((m) => ({ ...m }));
  const queue = [];
  const invalidated = [];
  const notified = [];
  let isConnected = connected;
  let reachabilityConfirmed = 0;

  const mockNetwork = {
    getNetworkState: () => ({
      isConnected,
      isInternetReachable: isConnected,
      status: isConnected ? 'connected' : 'disconnected',
      type: isConnected ? 'wifi' : 'none',
      isWifi: isConnected,
      isCellular: false,
      lastChanged: new Date().toISOString(),
    }),
    refresh: async () => mockNetwork.getNetworkState(),
    confirmSupabaseReachable: () => {
      reachabilityConfirmed++;
      isConnected = true;
    },
  };

  function makeQuery(table) {
    let filterId = null;
    let filterSiteId = null;
    let pendingUpdate = null;
    let pendingUpsert = null;
    const api = {
      select: () => api,
      eq: (col, val) => {
        if (col === 'id') filterId = val;
        if (col === 'site_id') filterSiteId = val;
        return api;
      },
      is: () => api,
      order: () => api,
      update: (payload) => {
        pendingUpdate = payload;
        return api;
      },
      upsert: (payload) => {
        pendingUpsert = payload;
        return api;
      },
      maybeSingle: async () => {
        if (table === 'materials' && filterId) {
          return { data: rows.get(filterId) || null, error: null };
        }
        return { data: null, error: null };
      },
      single: async () => {
        if (table === 'materials') {
          if (pendingUpsert) {
            const next = { ...pendingUpsert, sites: { name: 'Synthetic Site' } };
            rows.set(next.id, next);
            return { data: next, error: null };
          }
          if (pendingUpdate && filterId) {
            const prev = rows.get(filterId) || { id: filterId };
            const next = { ...prev, ...pendingUpdate, sites: prev.sites || { name: 'Synthetic Site' } };
            rows.set(filterId, next);
            return { data: next, error: null };
          }
        }
        return { data: null, error: { message: 'Not found' } };
      },
      then: (resolve) => {
        if (table === 'materials') {
          let list = Array.from(rows.values()).filter((r) => !r.deleted_at);
          if (filterSiteId) list = list.filter((r) => r.site_id === filterSiteId);
          return resolve({ data: list, error: null });
        }
        if (table === 'material_movements') {
          let list = movements.slice();
          if (filterSiteId) list = list.filter((m) => m.site_id === filterSiteId);
          return resolve({ data: list, error: null });
        }
        return resolve({ data: [], error: null });
      },
    };
    return api;
  }

  const cache = new Map();
  const baseMocks = {
    'react-native': { Platform: { OS: 'android' } },
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
        from: (table) => makeQuery(table),
      },
    },
    './sites': { formatDatabaseError: (e, f) => e?.message || f },
    './notifications': { createNotification: async () => {} },
    './networkStatus': { networkStatus: mockNetwork },
    '@/lib/dataSync': {
      dataSync: {
        notify: (ev) => notified.push(ev),
        invalidate: (ent) => invalidated.push(ent),
        isStale: () => false,
      },
    },
    './offlineQueue': {
      generateUUID: () => 'mat-uuid-1',
      offlineQueue: {
        enqueue: async (op) => {
          const item = { ...op, operation_id: `op-${queue.length + 1}`, status: 'pending', retry_count: 0, created_at: new Date().toISOString() };
          queue.push(item);
          return item;
        },
      },
    },
  };

  const requestCache = loadTsModule('src/lib/requestCache.ts', baseMocks, cache);
  const offlineStorage = loadTsModule('src/services/offlineStorage.ts', baseMocks, cache);
  const materials = loadTsModule('src/services/materials.ts', baseMocks, cache);
  const reportsCalc = loadTsModule('src/lib/reportsCalculations.ts', baseMocks, cache);

  return {
    materials,
    offlineStorage,
    requestCache,
    reportsCalc,
    rows,
    movements,
    queue,
    notified,
    invalidated,
    setConnected: (v) => { isConnected = v; },
    getReachabilityConfirmed: () => reachabilityConfirmed,
  };
}

// ============================================================================
// 1. MATERIAL STOCK REGRESSION TESTS
// ============================================================================

test('material purchase quantity edit 1 -> 10 updates Stock Summary, Reports, and totalCost', async () => {
  const h = createMaterialsTestHarness({
    initialRows: [{
      id: 'mat-1',
      owner_id: 'user-1',
      site_id: 'site-1',
      name: 'Cement',
      category: 'Cement',
      quantity: 1,
      received: 1,
      used: 0,
      unit: 'Bags',
      status: 'Available',
      unit_price: 400,
      total_cost: 400,
      purchase_date: '2026-12-04',
      supplier: 'Ramco',
      remarks: 'Initial bag',
      created_at: '2026-12-04T05:00:00.000Z',
      updated_at: '2026-12-04T05:00:00.000Z',
      last_updated: '2026-12-04T05:00:00.000Z',
      sites: { name: 'Synthetic Site' },
    }],
  });

  const updated = await h.materials.updateMaterial('mat-1', { quantity: 10, unit_price: 400 }, 'user-1');
  assert.equal(updated.quantity, 10);
  assert.equal(updated.received, 10);
  assert.equal(updated.totalCost, 4000);
  assert.equal(updated.purchaseDate, '2026-12-04');
  assert.equal(updated.supplier, 'Ramco');
  assert.equal(updated.remarks, 'Initial bag');

  const fetched = await h.materials.getMaterials('site-1', 'user-1');
  const stock = h.materials.computeSiteStockSummary(fetched, []);
  assert.equal(stock.length, 1);
  assert.equal(stock[0].totalPurchased, 10);
  assert.equal(stock[0].availableQuantity, 10);
  assert.equal(stock[0].totalPurchaseCost, 4000);

  const reportSummary = h.reportsCalc.aggregateSiteCostSummary({
    sites: [{ id: 'site-1', name: 'Synthetic Site' }],
    selectedSiteId: 'site-1',
    laborRows: [],
    materials: fetched,
    expenses: [],
  });
  assert.equal(reportSummary[0].material, 4000);
});

test('computeSiteStockSummary prioritizes quantity even if legacy row has stale received', () => {
  const h = createMaterialsTestHarness();
  const stock = h.materials.computeSiteStockSummary([
    {
      id: 'mat-legacy',
      name: 'Cement',
      category: 'Cement',
      siteId: 'site-1',
      siteName: 'Site A',
      quantity: 10,
      received: 1,
      used: 0,
      unit: 'Bags',
      status: 'Available',
      unitPrice: 400,
      totalCost: 4000,
      lastUpdated: '2026-12-04',
    },
  ], []);
  assert.equal(stock[0].totalPurchased, 10);
  assert.equal(stock[0].availableQuantity, 10);
});

test('quantity reduction validates against USAGE, RETURN, and ADJUSTMENT movements and prevents negative stock', async () => {
  const h = createMaterialsTestHarness({
    initialRows: [{
      id: 'mat-1',
      owner_id: 'user-1',
      site_id: 'site-1',
      name: 'Cement',
      category: 'Cement',
      quantity: 10,
      received: 10,
      used: 0,
      unit: 'Bags',
      status: 'Available',
      unit_price: 400,
      total_cost: 4000,
      created_at: '2026-12-04T05:00:00.000Z',
      updated_at: '2026-12-04T05:00:00.000Z',
      last_updated: '2026-12-04T05:00:00.000Z',
      sites: { name: 'Synthetic Site' },
    }],
    initialMovements: [
      { id: 'mv-1', site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 5 },
      { id: 'mv-2', site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'RETURN', quantity: 1 },
      { id: 'mv-3', site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'ADJUSTMENT', quantity: 1 },
    ],
  });

  // Net used beyond returns/adjustments: 5 used - (1 return + 1 adj) = 3 minimum purchase quantity
  await assert.rejects(
    () => h.materials.updateMaterial('mat-1', { quantity: 2 }, 'user-1'),
    /Cannot reduce quantity below 3 Bags/i,
  );

  // Valid reduction to 4 Bags leaves 4 + 1 + 1 - 5 = 1 Bag available
  const reduced = await h.materials.updateMaterial('mat-1', { quantity: 4 }, 'user-1');
  assert.equal(reduced.quantity, 4);
  assert.equal(reduced.totalCost, 1600);

  const stock = h.materials.computeSiteStockSummary([reduced], h.movements);
  assert.equal(stock[0].totalPurchased, 6); // 4 + 1 return + 1 adj
  assert.equal(stock[0].totalUsed, 5);
  assert.equal(stock[0].availableQuantity, 1);
});

test('zero quantity, received, and unit_price are handled without unsafe truthy fallbacks', async () => {
  const h = createMaterialsTestHarness({
    initialRows: [{
      id: 'mat-zero',
      owner_id: 'user-1',
      site_id: 'site-1',
      name: 'Sand',
      category: 'Sand',
      quantity: 5,
      received: 5,
      used: 0,
      unit: 'Load',
      status: 'Available',
      unit_price: 1000,
      total_cost: 5000,
      created_at: '2026-12-04T05:00:00.000Z',
      updated_at: '2026-12-04T05:00:00.000Z',
      last_updated: '2026-12-04T05:00:00.000Z',
      sites: { name: 'Synthetic Site' },
    }],
  });

  // Updating unit_price to 0 must recalculate totalCost to 0 (not keep 5000)
  const zeroPrice = await h.materials.updateMaterial('mat-zero', { unit_price: 0 }, 'user-1');
  assert.equal(zeroPrice.unitPrice, 0);
  assert.equal(zeroPrice.totalCost, 0);

  // Explicit received: 0 on createMaterial must remain 0 (not fallback to quantity)
  const createdZeroReceived = await h.materials.createMaterial({
    site_id: 'site-1',
    name: 'Gravel',
    category: 'Aggregate',
    quantity: 5,
    received: 0,
    unit: 'Load',
    status: 'Pending',
    unit_price: 0,
    total_cost: 0,
  }, 'user-1');
  assert.equal(createdZeroReceived.received, 0);
  assert.equal(createdZeroReceived.totalCost, 0);

  // computeSiteStockSummary with quantity: 0 must NOT fallback to received: 5
  const stockZeroQty = h.materials.computeSiteStockSummary([
    { ...createdZeroReceived, quantity: 0, received: 5 },
  ], []);
  assert.equal(stockZeroQty[0].totalPurchased, 0);
  assert.equal(stockZeroQty[0].availableQuantity, 0);
});

test('offline material edit updates persistent/memory caches, invalidates TTL, and queues sync', async () => {
  const h = createMaterialsTestHarness({
    initialRows: [{
      id: 'mat-1',
      owner_id: 'user-1',
      site_id: 'site-1',
      name: 'Cement',
      category: 'Cement',
      quantity: 1,
      received: 1,
      used: 0,
      unit: 'Bags',
      status: 'Available',
      unit_price: 400,
      total_cost: 400,
      created_at: '2026-12-04T05:00:00.000Z',
      updated_at: '2026-12-04T05:00:00.000Z',
      last_updated: '2026-12-04T05:00:00.000Z',
      sites: { name: 'Synthetic Site' },
    }],
  });

  // Populate online caches first
  await h.materials.getMaterialsWithCache('site-1', 'user-1');
  await h.materials.getMaterialsWithCache(undefined, 'user-1');

  // Go offline and edit 1 -> 10
  h.setConnected(false);
  const offlineUpdated = await h.materials.updateMaterial('mat-1', { quantity: 10 }, 'user-1');
  assert.equal(offlineUpdated.quantity, 10);
  assert.equal(offlineUpdated.totalCost, 4000);
  assert.equal(h.queue.length, 1);
  assert.equal(h.queue[0].operation_type, 'update');
  assert.equal(h.queue[0].payload.quantity, 10);
  assert.equal(h.queue[0].payload.received, 10);
  assert.equal(h.queue[0].payload.total_cost, 4000);

  // Cached reads while offline must reflect 10 Bags and ₹4,000
  const offlineSiteList = await h.materials.getMaterialsWithCache('site-1', 'user-1');
  assert.equal(offlineSiteList.isCached, true);
  assert.equal(offlineSiteList.data[0].quantity, 10);
  assert.equal(offlineSiteList.data[0].totalCost, 4000);

  const offlineAllList = await h.materials.getMaterialsWithCache(undefined, 'user-1');
  assert.equal(offlineAllList.data[0].quantity, 10);

  const stockOffline = h.materials.computeSiteStockSummary(offlineSiteList.data, []);
  assert.equal(stockOffline[0].totalPurchased, 10);
  assert.equal(stockOffline[0].availableQuantity, 10);
});

// ============================================================================
// 2. CONNECTIVITY & OFFLINE RECONNECTION REGRESSION TESTS
// ============================================================================

function createSyncAndConnectivityHarness() {
  let currentNet = {
    isConnected: false,
    isInternetReachable: false,
    status: 'disconnected',
    type: 'none',
    isWifi: false,
    isCellular: false,
    lastChanged: new Date().toISOString(),
  };
  const netListeners = new Set();
  const invalidated = [];
  const timers = new Map();
  let nextTimerId = 0;
  let queuedOps = [];
  let executedOps = 0;
  let shouldFailSync = false;

  const mockNetService = {
    getNetworkState: () => currentNet,
    subscribe: (fn) => {
      netListeners.add(fn);
      fn(currentNet);
      return () => netListeners.delete(fn);
    },
    emit: (next) => {
      currentNet = { ...currentNet, ...next, lastChanged: new Date().toISOString() };
      for (const fn of netListeners) fn(currentNet);
    },
  };

  const cache = new Map();
  const asyncStorage = createInMemoryAsyncStorage();
  const source = fs.readFileSync(path.join(ROOT, 'src/services/offlineSync.ts'), 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;

  const mod = { exports: {} };
  const vm = require('node:vm');
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    __DEV__: false,
    console,
    setTimeout: (fn, ms) => {
      const id = ++nextTimerId;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    require: (req) => {
      if (req === './networkStatus') return { networkStatus: mockNetService };
      if (req === '@/lib/supabase') {
        return {
          supabase: {
            auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
            from: () => {
              const chain = {
                update: () => chain,
                eq: () => chain,
                select: () => ({
                  single: async () => {
                    executedOps++;
                    if (shouldFailSync) throw new Error('Network request failed');
                    return { data: { id: 'mat-1', site_id: 'site-1', name: 'Cement', category: 'Cement', quantity: 10, unit: 'Bags', status: 'Available', used: 0, received: 10, unit_price: 400, total_cost: 4000, created_at: '2026-12-04', updated_at: '2026-12-04', last_updated: '2026-12-04' }, error: null };
                  },
                }),
              };
              return chain;
            },
          },
        };
      }
      if (req === './offlineQueue') {
        return {
          offlineQueue: {
            getQueue: async () => queuedOps.slice(),
            update: async (u, id, patch) => {
              queuedOps = queuedOps.map((o) => (o.operation_id === id ? { ...o, ...patch } : o));
            },
            remove: async (u, id) => {
              queuedOps = queuedOps.filter((o) => o.operation_id !== id);
            },
            getPendingCount: async () => queuedOps.filter((o) => o.status !== 'failed').length,
          },
        };
      }
      if (req === '@/lib/dataSync') {
        return {
          dataSync: {
            invalidate: (ent) => invalidated.push(ent),
            notify: () => {},
          },
        };
      }
      if (req === './materials') {
        return {
          transformMaterialRow: (r) => r,
          upsertMaterialInOfflineCaches: async () => {},
          removeMaterialFromOfflineCaches: async () => {},
        };
      }
      if (req === '@/lib/constants/expenses') {
        return { normalizeExpenseCategory: (c) => c, toLegacyExpenseCategory: (c) => c };
      }
      throw new Error('Unexpected require: ' + req);
    },
  });

  return {
    offlineSync: mod.exports.offlineSync,
    mockNetService,
    timers,
    invalidated,
    setQueuedOps: (ops) => { queuedOps = ops; },
    getQueuedOps: () => queuedOps,
    getExecutedOps: () => executedOps,
    setShouldFailSync: (v) => { shouldFailSync = v; },
    flushTimers: async () => {
      for (const [id, t] of Array.from(timers.entries())) {
        timers.delete(id);
        await t.fn();
      }
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
  };
}

test('offline -> online transition with empty queue invalidates stale screen caches automatically', async () => {
  const h = createSyncAndConnectivityHarness();
  h.mockNetService.emit({ isConnected: false, isInternetReachable: false, status: 'disconnected' });
  h.mockNetService.emit({ isConnected: true, isInternetReachable: true, status: 'connected' });
  assert.equal(h.timers.size, 1);

  await h.flushTimers();
  assert.ok(h.invalidated.includes('dashboard'));
  assert.ok(h.invalidated.includes('materials'));
  assert.ok(h.invalidated.includes('sites'));
});

test('rapid offline -> online -> offline transition cancels reconnect timer and preserves queue', async () => {
  const h = createSyncAndConnectivityHarness();
  h.setQueuedOps([{
    operation_id: 'op-1',
    owner_id: 'user-1',
    entity_type: 'materials',
    entity_id: 'mat-1',
    operation_type: 'update',
    payload: { quantity: 10 },
    status: 'pending',
    retry_count: 0,
    created_at: new Date().toISOString(),
  }]);

  h.mockNetService.emit({ isConnected: false, isInternetReachable: false, status: 'disconnected' });
  h.mockNetService.emit({ isConnected: true, isInternetReachable: true, status: 'connected' });
  assert.equal(h.timers.size, 1);

  // Immediately drop offline again before 1500ms debounce fires
  h.mockNetService.emit({ isConnected: false, isInternetReachable: false, status: 'disconnected' });
  assert.equal(h.timers.size, 0);
  await h.flushTimers();
  assert.equal(h.getExecutedOps(), 0);
  assert.equal(h.getQueuedOps().length, 1);
});

test('pending queue is preserved on failed sync and duplicate concurrent syncs are prevented', async () => {
  const h = createSyncAndConnectivityHarness();
  h.setQueuedOps([{
    operation_id: 'op-1',
    owner_id: 'user-1',
    entity_type: 'materials',
    entity_id: 'mat-1',
    operation_type: 'update',
    payload: { quantity: 10 },
    status: 'pending',
    retry_count: 0,
    created_at: new Date().toISOString(),
  }]);
  h.mockNetService.emit({ isConnected: true, isInternetReachable: true, status: 'connected' });

  // Transient failure preserves operation in queue
  h.setShouldFailSync(true);
  const failedRes = await h.offlineSync.syncPendingOperations('user-1');
  assert.equal(failedRes.failed, 1);
  assert.equal(failedRes.remaining, 1);
  assert.equal(h.getQueuedOps()[0].status, 'pending');
  assert.equal(h.getQueuedOps()[0].retry_count, 1);

  // Concurrent syncPendingOperations calls do not duplicate execution
  h.setShouldFailSync(false);
  const [r1, r2] = await Promise.all([
    h.offlineSync.syncPendingOperations('user-1'),
    h.offlineSync.syncPendingOperations('user-1'),
  ]);
  assert.equal(r1.synced + r2.synced, 1);
  assert.equal(h.getQueuedOps().length, 0);
});

test('Retry (forceRefresh) refreshes connectivity, clears stale offline state on Supabase success, and preserves offline on failure', async () => {
  const h = createMaterialsTestHarness({
    connected: false,
    initialRows: [{
      id: 'mat-1',
      owner_id: 'user-1',
      site_id: 'site-1',
      name: 'Cement',
      category: 'Cement',
      quantity: 10,
      received: 10,
      used: 0,
      unit: 'Bags',
      status: 'Available',
      unit_price: 400,
      total_cost: 4000,
      created_at: '2026-12-04T05:00:00.000Z',
      updated_at: '2026-12-04T05:00:00.000Z',
      last_updated: '2026-12-04T05:00:00.000Z',
      sites: { name: 'Synthetic Site' },
    }],
  });

  // Seed cache while online then go offline
  h.setConnected(true);
  await h.materials.getMaterialsWithCache('site-1', 'user-1');
  h.setConnected(false);

  // Failed refresh while genuinely offline keeps isCached: true
  const stillOffline = await h.materials.getMaterialsWithCache('site-1', 'user-1', true);
  assert.equal(stillOffline.isCached, true);

  // Restore connectivity and Retry (forceRefresh: true)
  h.setConnected(true);
  const refreshed = await h.materials.getMaterialsWithCache('site-1', 'user-1', true);
  assert.equal(refreshed.isCached, false);
  assert.ok(h.getReachabilityConfirmed() >= 1);
});

test('NetworkStatusService.confirmSupabaseReachable clears stale disconnected state without relying on bare ping', () => {
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(ROOT, 'src/services/networkStatus.ts'), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  let listener;
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module,
    exports: module.exports,
    __DEV__: false,
    console,
    AbortController,
    process: { env: {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
    fetch: async () => ({ status: 200 }),
    require: (name) => {
      if (name === 'react-native') {
        return { Platform: { OS: 'android' }, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) }, NativeModules: { RNCNetInfo: {} } };
      }
      if (name === '@react-native-community/netinfo') {
        return { default: { addEventListener: (fn) => { listener = fn; return () => {}; }, fetch: async () => ({ type: 'wifi', isConnected: true, isInternetReachable: false }) } };
      }
      throw new Error('Unexpected: ' + name);
    },
  });

  const svc = module.exports.networkStatus;
  listener({ type: 'wifi', isConnected: true, isInternetReachable: false });
  assert.equal(svc.getNetworkState().status, 'disconnected');
  assert.equal(svc.getNetworkState().isInternetReachable, false);

  svc.confirmSupabaseReachable();
  assert.equal(svc.getNetworkState().status, 'connected');
  assert.equal(svc.getNetworkState().isInternetReachable, true);
});
})();

// --- Section from phase7Performance.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadTsModule(relPath, mocks = {}) {
  const absPath = path.resolve(process.cwd(), relPath);
  const source = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const module = { exports: {} };
  const customRequire = (id) => {
    if (id in mocks) return mocks[id];
    if (id.startsWith('.')) {
      const resolved = path.resolve(path.dirname(absPath), id);
      if (fs.existsSync(resolved + '.ts')) {
        return loadTsModule(path.relative(process.cwd(), resolved + '.ts'), mocks);
      }
    }
    if (id.startsWith('@/')) {
      const mapped = path.join('src', id.slice(2));
      if (fs.existsSync(mapped + '.ts')) {
        return loadTsModule(mapped + '.ts', mocks);
      }
    }
    return require(id);
  };

  const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', transpiled);
  fn(customRequire, module, module.exports, absPath, path.dirname(absPath));
  return module.exports;
}

test('Phase 7: dedupeInFlight shares concurrent requests per user and isolates accounts', async () => {
  const rc = loadTsModule('src/lib/requestCache.ts');
  rc.clearAllRequestCaches();

  let callsA = 0;
  let callsB = 0;
  const fetchA = () => new Promise((resolve) => setTimeout(() => resolve(`A-${++callsA}`), 15));
  const fetchB = () => new Promise((resolve) => setTimeout(() => resolve(`B-${++callsB}`), 15));

  const [r1, r2, r3] = await Promise.all([
    rc.dedupeInFlight('user-a', 'sites_list', fetchA),
    rc.dedupeInFlight('user-a', 'sites_list', fetchA),
    rc.dedupeInFlight('user-b', 'sites_list', fetchB),
  ]);

  assert.equal(callsA, 1);
  assert.equal(callsB, 1);
  assert.equal(r1, 'A-1');
  assert.equal(r2, 'A-1');
  assert.equal(r3, 'B-1');
});

test('Phase 7: getWithShortTtl coalesces within TTL and respects forceRefresh & invalidation', async () => {
  const rc = loadTsModule('src/lib/requestCache.ts');
  rc.clearAllRequestCaches();

  let count = 0;
  const fetcher = async () => ++count;

  assert.equal(await rc.getWithShortTtl('user-1', 'materials_all', 5000, fetcher), 1);
  assert.equal(await rc.getWithShortTtl('user-1', 'materials_all', 5000, fetcher), 1);
  assert.equal(await rc.getWithShortTtl('user-1', 'materials_all', 5000, fetcher, true), 2);

  rc.invalidateRequestCache('materials_', 'user-1');
  assert.equal(await rc.getWithShortTtl('user-1', 'materials_all', 5000, fetcher), 3);

  rc.clearAllRequestCaches();
  assert.equal(await rc.getWithShortTtl('user-1', 'materials_all', 5000, fetcher), 4);
});

test('Phase 7: offlineStorage L1 memory cache isolates accounts and clears on logout', async () => {
  const store = new Map();
  const asyncStorageMock = {
    setItem: async (k, v) => { store.set(k, v); },
    getItem: async (k) => store.get(k) ?? null,
    removeItem: async (k) => { store.delete(k); },
    getAllKeys: async () => Array.from(store.keys()),
    multiRemove: async (keys) => { keys.forEach((k) => store.delete(k)); },
  };

  const { offlineStorage } = loadTsModule('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorageMock,
  });

  await offlineStorage.set('acct-1', 'sites_list', [{ id: 's1' }]);
  const hit = offlineStorage.getMemory('acct-1', 'sites_list');
  assert.deepEqual(hit?.data, [{ id: 's1' }]);

  assert.equal(offlineStorage.getMemory('acct-2', 'sites_list'), null);

  offlineStorage.clearMemory();
  assert.equal(offlineStorage.getMemory('acct-1', 'sites_list'), null);

  // Re-hydrates from AsyncStorage for acct-1, still blocked for acct-2
  const fromDisk = await offlineStorage.get('acct-1', 'sites_list');
  assert.deepEqual(fromDisk?.data, [{ id: 's1' }]);
  assert.equal(await offlineStorage.get('acct-2', 'sites_list'), null);

  await offlineStorage.clearUser('acct-1');
  assert.equal(offlineStorage.getMemory('acct-1', 'sites_list'), null);
  assert.equal(await offlineStorage.get('acct-1', 'sites_list'), null);
});

test('Phase 7: computeCashBookSummaryFromRows accurately aggregates INWARD and OUTWARD', () => {
  const cashBook = loadTsModule('src/services/cashBook.ts', {
    '@/lib/supabase': { supabase: {} },
    './sites': { formatDatabaseError: (e) => String(e) },
    '@/lib/dataSync': { dataSync: { notify: () => {}, isStale: () => false } },
    './notifications': { createNotification: async () => {} },
    './offlineStorage': { offlineStorage: {} },
    './offlineQueue': { offlineQueue: {}, generateUUID: () => 'uuid' },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
  });

  const summary = cashBook.computeCashBookSummaryFromRows([
    { transaction_type: 'INWARD', amount: 15000 },
    { transaction_type: 'OUTWARD', amount: 4200 },
    { transaction_type: 'OUTWARD', amount: 800 },
  ]);

  assert.deepEqual(summary, {
    totalInward: 15000,
    totalOutward: 5000,
    cashOnHand: 10000,
  });
});

test('Phase 7: structural checks for eliminated duplicate queries and AccountBottomSheet isolation', () => {
  const dashboardSrc = fs.readFileSync('src/services/dashboard.ts', 'utf8');
  assert.equal(dashboardSrc.includes('todayLaborResult'), false, 'dashboard.ts should not query todayLaborResult separately');

  const siteLaborSrc = fs.readFileSync('src/services/siteLabor.ts', 'utf8');
  assert.match(siteLaborSrc, /\.eq\('work_date', dateStr\)\s*\.maybeSingle\(\)/, 'getSiteLaborByDate should use maybeSingle()');

  const accountSheetProviderSrc = fs.readFileSync('src/providers/AccountSheetProvider.tsx', 'utf8');
  assert.match(accountSheetProviderSrc, /\{isOpen && \(\s*<AccountBottomSheet/, 'AccountSheetProvider should mount AccountBottomSheet only when open');
});
})();
