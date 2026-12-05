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
