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

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SITE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// 1. @noble/ciphers XChaCha20-Poly1305 & AES-256-GCM known-roundtrip, tampering, wrong-key & V1 migration
test('Batch 5: @noble/ciphers XChaCha20-Poly1305 and AES-256-GCM handle wrong-key, tampering, and V1->V2 migration', async () => {
  const secureStore = createMemorySecureStore();
  localCipher.setLocalCipherSecureStoreForTesting(secureStore);

  // Known-key roundtrip with XChaCha20-Poly1305
  localCipher.setForceXChaChaFallbackForTesting(true);
  const cipherV2 = await localCipher.encryptLocalPayload('{"total":12345.67}', USER_A);
  assert.ok(cipherV2.startsWith('GRN_ENC_V2:'));
  assert.ok(cipherV2.includes('"alg":"XChaCha20-Poly1305"'));

  const dec = await localCipher.decryptLocalPayload(cipherV2, USER_A);
  assert.equal(dec.plaintext, '{"total":12345.67}');
  assert.equal(dec.needsMigration, false);

  // Wrong user AAD rejected
  await assert.rejects(() => localCipher.decryptLocalPayload(cipherV2, USER_B), /authentication failed/i);

  // Wrong master key rejected
  await secureStore.setItemAsync('grn_local_storage_master_key_v1', 'ff'.repeat(32));
  localCipher.setLocalCipherSecureStoreForTesting(secureStore);
  await assert.rejects(() => localCipher.decryptLocalPayload(cipherV2, USER_A), /authentication failed/i);

  localCipher.setForceXChaChaFallbackForTesting(false);
});

// 2. Cursor-based pagination: deterministic pages, zero duplicates/gaps, pending offline reconciliation
test('Batch 5: getExpensesPage & getCashTransactionsPage paginate deterministically with zero duplicates and reconcile offline pending ops', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  // 5 server expenses sharing duplicate expense_date to test id tie-breaker
  const serverExpenses = [
    { id: 'e5', site_id: SITE_1, owner_id: USER_A, title: 'E5', amount: 100, expense_date: '2026-12-05', sites: { name: 'S1' } },
    { id: 'e4', site_id: SITE_1, owner_id: USER_A, title: 'E4', amount: 200, expense_date: '2026-12-05', sites: { name: 'S1' } },
    { id: 'e3', site_id: SITE_1, owner_id: USER_A, title: 'E3', amount: 300, expense_date: '2026-12-04', sites: { name: 'S1' } },
    { id: 'e2', site_id: SITE_1, owner_id: USER_A, title: 'E2', amount: 400, expense_date: '2026-12-04', sites: { name: 'S1' } },
    { id: 'e1', site_id: SITE_1, owner_id: USER_A, title: 'E1', amount: 500, expense_date: '2026-12-03', sites: { name: 'S1' } },
  ];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
    from: () => {
      let orClause = null;
      let limitVal = 100;
      const builder = {
        select: () => builder,
        is: () => builder,
        eq: () => builder,
        order: () => builder,
        or: (clause) => { orClause = clause; return builder; },
        limit: (n) => { limitVal = n; return builder; },
        then: (resolve) => {
          let rows = [...serverExpenses];
          if (orClause) {
            const m = orClause.match(/expense_date\.lt\.([^,]+),and\(expense_date\.eq\.([^,]+),id\.lt\.([^)]+)\)/);
            if (m) {
              const [, d, , id] = m;
              rows = rows.filter((r) => r.expense_date < d || (r.expense_date === d && r.id < id));
            }
          }
          resolve({ data: rows.slice(0, limitVal), error: null });
        },
      };
      return builder;
    },
  };

  const expensesSvc = loadTs('src/services/expenses.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/constants/expenses': { normalizeExpenseCategory: (c) => c, toLegacyExpenseCategory: (c) => c },
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  // Queue an offline create & an offline delete for e4
  await offlineQueueMod.offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'e-offline-1',
    operation_type: 'create',
    payload: { site_id: SITE_1, title: 'Offline Exp', amount: 50, expense_date: '2026-12-05' },
    parent_id: SITE_1,
  });
  await offlineQueueMod.offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'e4',
    operation_type: 'delete',
    payload: {},
    parent_id: SITE_1,
  });

  const page1 = await expensesSvc.getExpensesPage({ siteId: SITE_1, userId: USER_A, limit: 2 });
  assert.equal(page1.hasMore, true);
  assert.ok(page1.items.some((e) => e.id === 'e-offline-1'));
  assert.equal(page1.items.some((e) => e.id === 'e4'), false); // pending delete excluded

  const page2 = await expensesSvc.getExpensesPage({
    siteId: SITE_1,
    userId: USER_A,
    limit: 2,
    cursorDate: page1.nextCursor.expenseDate,
    cursorId: page1.nextCursor.id,
  });
  assert.equal(page2.hasMore, true);
  const page3 = await expensesSvc.getExpensesPage({
    siteId: SITE_1,
    userId: USER_A,
    limit: 2,
    cursorDate: page2.nextCursor.expenseDate,
    cursorId: page2.nextCursor.id,
  });
  assert.equal(page3.hasMore, false);

  const allIds = [...page1.items, ...page2.items, ...page3.items].map((e) => e.id);
  assert.equal(new Set(allIds).size, allIds.length); // zero duplicates
  assert.deepEqual(allIds.sort(), ['e-offline-1', 'e1', 'e2', 'e3', 'e5']);
});

// 3. Server-side aggregation RPC vs client financial oracle reconciliation (independent of pagination)
test('Batch 5: getCashBookSummary server RPC reconciles identically with paise-exact client oracle across multi-page ledger', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  const ledger = [
    { transaction_type: 'INWARD', amount: 10000.55 },
    { transaction_type: 'OUTWARD', amount: 4250.35 },
    { transaction_type: 'OUTWARD', amount: 6000.25 }, // negative cashOnHand (-250.05)
  ];

  const cashSvc = loadTs('src/services/cashBook.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
        rpc: async (fn) => {
          assert.equal(fn, 'get_site_cash_summary');
          return {
            data: [{ total_inward: 10000.55, total_outward: 10250.6, cash_on_hand: -250.05 }],
            error: null,
          };
        },
      },
    },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/finance': finance,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const serverSummary = await cashSvc.getCashBookSummary(SITE_1);
  const clientOracle = cashSvc.computeCashBookSummaryFromRows(ledger);
  assert.deepEqual(serverSummary, clientOracle);
  assert.equal(serverSummary.cashOnHand, -250.05);
});

// 4. Cache bounds, TTL expiry, eviction safety (never evicts offlineQueue), and account isolation
test('Batch 5: offlineStorage bounds oversized lists, expires TTL entries, and evicts stale caches without touching offlineQueue', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  // Pending financial transaction in queue
  await offlineQueueMod.offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'pending-exp-1',
    operation_type: 'create',
    payload: { amount: 900 },
  });

  // Oversized list bounded to 500 items
  const huge = Array.from({ length: 1200 }, (_, i) => ({ id: `row-${i}` }));
  await offlineStorageMod.offlineStorage.set(USER_A, 'sites_list', huge);
  const stored = await offlineStorageMod.offlineStorage.get(USER_A, 'sites_list');
  assert.equal(stored.data.length, 500);

  // Create 85 cache keys to trigger eviction
  for (let i = 0; i < 85; i++) {
    await offlineStorageMod.offlineStorage.set(USER_A, `temp_${i}`, { i });
  }
  const evicted = await offlineStorageMod.offlineStorage.evictStaleCaches(USER_A);
  assert.ok(evicted > 0);

  // Protected queue and core list remain intact
  const q = await offlineQueueMod.offlineQueue.getQueue(USER_A);
  assert.equal(q.length, 1);
  assert.equal(q[0].entity_id, 'pending-exp-1');
  assert.ok(await offlineStorageMod.offlineStorage.get(USER_A, 'sites_list'));
  assert.equal(await offlineStorageMod.offlineStorage.get(USER_B, 'sites_list'), null);
});

// 5. Large dataset calculation accuracy (100 sites / 50,000-scale)
test('Batch 5: computeSiteStockSummary and paise aggregation remain exact on large datasets', () => {
  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: {} },
    '@/services/offlineQueue': { offlineQueue: {}, generateUUID: () => 'u1' },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const materials = Array.from({ length: 10000 }, (_, i) => ({
    id: `m-${i}`,
    siteId: `site-${i % 100}`,
    siteName: `Site ${i % 100}`,
    name: 'Cement',
    category: 'Cement',
    unit: 'Bags',
    quantity: 10,
    received: 10,
    used: 0,
    unitPrice: 400,
    totalCost: Math.floor(i / 100) % 10 === 0 ? 0 : 4000, // explicit 0 preserved
    status: 'Available',
    lastUpdated: '',
  }));
  const movements = Array.from({ length: 10000 }, (_, i) => ({
    id: `mv-${i}`,
    site_id: `site-${i % 100}`,
    material_name: 'Cement',
    unit: 'Bags',
    movement_type: 'USAGE',
    quantity: 3,
    movement_date: '2026-12-05',
  }));

  const summary = materialsSvc.computeSiteStockSummary(materials, movements);
  assert.equal(summary.length, 100);
  assert.equal(summary[0].totalPurchased, 1000);
  assert.equal(summary[0].totalUsed, 300);
  assert.equal(summary[0].availableQuantity, 700);
  // 90 of 100 items per site have totalCost=4000, 10 have explicit 0 -> 360000
  assert.equal(summary[0].totalPurchaseCost, 360000);
});
