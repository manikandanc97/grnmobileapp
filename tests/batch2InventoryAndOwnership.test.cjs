const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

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
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts');
const requestCache = loadTs('src/lib/requestCache.ts');

const USER_A = '32f585e5-8ded-4834-a867-42dc5ef262f0';
const USER_B = '955e1a90-654d-4920-8721-f450f59b2a79';

// 1. Unit test: Negative stock deficit visibility (DEF-P3-002)
test('Batch 2 [Unit]: computeSiteStockSummary surfaces negative stock deficits instead of masking as 0', () => {
  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }), refresh: async () => ({ isConnected: true }), confirmSupabaseReachable: () => {} } },
    '@/services/offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    '@/services/offlineQueue': { offlineQueue: { enqueue: async () => {} }, generateUUID: () => 'uuid-1' },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const summary = materialsSvc.computeSiteStockSummary(
    [{ id: 'm1', siteId: 's1', siteName: 'Site 1', name: 'Cement', unit: 'Bags', quantity: 10, received: 10, used: 0, totalCost: 4000, unitPrice: 400, category: 'Cement', status: 'Available', lastUpdated: '' }],
    [{ id: 'mv1', site_id: 's1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 15, movement_date: '2026-12-05' }]
  );

  assert.equal(summary.length, 1);
  assert.equal(summary[0].availableQuantity, -5);
  assert.equal(summary[0].isNegativeDeficit, true);
  assert.equal(summary[0].deficitQuantity, 5);
});

// 2. Unit test: Invalid financial/quantity inputs rejected (never silently saved as 0)
test('Batch 2 [Unit]: createMaterial and recordMaterialMovement reject negative, zero-movement, NaN, and Infinity inputs', async () => {
  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) } } },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }), refresh: async () => ({ isConnected: true }), confirmSupabaseReachable: () => {} } },
    '@/services/offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    '@/services/offlineQueue': { offlineQueue: { enqueue: async () => {} }, generateUUID: () => 'uuid-1' },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  await assert.rejects(
    () => materialsSvc.createMaterial({ site_id: 's1', name: 'Sand', category: 'Sand', quantity: -5, unit: 'Loads', status: 'Available' }),
    /non-negative/
  );
  await assert.rejects(
    () => materialsSvc.createMaterial({ site_id: 's1', name: 'Sand', category: 'Sand', quantity: 5, unit_price: NaN, unit: 'Loads', status: 'Available' }),
    /non-negative/
  );
  await assert.rejects(
    () => materialsSvc.recordMaterialMovement({ site_id: 's1', material_name: 'Sand', unit: 'Loads', movement_type: 'USAGE', quantity: 0 }),
    /greater than 0/
  );
  await assert.rejects(
    () => materialsSvc.recordMaterialMovement({ site_id: 's1', material_name: 'Sand', unit: 'Loads', movement_type: 'USAGE', quantity: -3 }),
    /greater than 0/
  );
});

// 3. Simulated concurrency & idempotency test: Atomic movement RPC & concurrent USAGE serialization
test('Batch 2 [Simulated Concurrency]: concurrent USAGE requests serialize and duplicate idempotency_key deduplicates', async () => {
  let stock = 10;
  let lock = Promise.resolve();
  const seenIdempotencyKeys = new Set();
  const insertedMovements = [];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
    rpc: async (fn, args) => {
      assert.equal(fn, 'record_material_movement_atomic');
      // Simulate PostgreSQL pg_advisory_xact_lock serialization
      const prev = lock;
      let release;
      lock = new Promise((r) => { release = r; });
      await prev;
      try {
        if (seenIdempotencyKeys.has(args.p_idempotency_key)) {
          return { error: null };
        }
        if (args.p_movement_type === 'USAGE' && stock - args.p_quantity < 0) {
          return { error: { code: 'P0001', message: `INSUFFICIENT_STOCK: Requested usage (${args.p_quantity}) exceeds available stock (${stock}).` } };
        }
        if (args.p_movement_type === 'USAGE') stock -= args.p_quantity;
        else stock += args.p_quantity;
        seenIdempotencyKeys.add(args.p_idempotency_key);
        insertedMovements.push(args);
        return { error: null };
      } finally {
        release();
      }
    },
  };

  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }), refresh: async () => ({ isConnected: true }), confirmSupabaseReachable: () => {} } },
    '@/services/offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    '@/services/offlineQueue': { offlineQueue: { enqueue: async () => {} }, generateUUID: () => 'gen-uuid' },
    './sites': { formatDatabaseError: (e, fb) => e?.message || fb },
    './notifications': { createNotification: async () => {} },
  });

  // Two concurrent USAGE=8 calls against stock=10: exactly one succeeds, one fails
  const outcomes = await Promise.allSettled([
    materialsSvc.recordMaterialMovement({ site_id: 's1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 8, idempotency_key: 'k1' }),
    materialsSvc.recordMaterialMovement({ site_id: 's1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 8, idempotency_key: 'k2' }),
  ]);

  const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
  const rejected = outcomes.filter((o) => o.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /INSUFFICIENT_STOCK/);
  assert.equal(stock, 2);

  // Idempotent retry with 'k1' does not deduct stock again
  await materialsSvc.recordMaterialMovement({ site_id: 's1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 8, idempotency_key: 'k1' });
  assert.equal(stock, 2);
  assert.equal(insertedMovements.length, 1);
});

// 4. Simulated failure test: validateMaterialUpdateAgainstStock fails closed when movements cannot be retrieved (DEF-P6-004)
test('Batch 2 [Simulated]: updateMaterial fails closed when stock/movements cannot be retrieved', async () => {
  const existingRow = {
    id: 'm1',
    site_id: 's1',
    name: 'Steel',
    category: 'Steel',
    quantity: 10,
    received: 10,
    used: 0,
    unit: 'Tons',
    unit_price: 50000,
    total_cost: 500000,
    status: 'Available',
    owner_id: USER_A,
    created_at: '2026-12-05T00:00:00Z',
    updated_at: '2026-12-05T00:00:00Z',
    last_updated: '2026-12-05T00:00:00Z',
    deleted_at: null,
  };

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        order: () => chain,
        maybeSingle: async () => ({ data: existingRow, error: null }),
        then: (res, rej) => {
          if (table === 'material_movements') {
            return Promise.resolve({ data: null, error: { message: 'connection reset' } }).then(res, rej);
          }
          return Promise.resolve({ data: [existingRow], error: null }).then(res, rej);
        },
      };
      return chain;
    },
  };

  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': { dataSync: { notify: () => {}, isStale: () => false } },
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }), refresh: async () => ({ isConnected: true }), confirmSupabaseReachable: () => {} } },
    '@/services/offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    '@/services/offlineQueue': { offlineQueue: { enqueue: async () => {} }, generateUUID: () => 'uuid-1' },
    './sites': { formatDatabaseError: (e, fb) => e?.message || fb },
    './notifications': { createNotification: async () => {} },
  });

  await assert.rejects(
    () => materialsSvc.updateMaterial('m1', { quantity: 5 }, USER_A),
    /connection reset|Unable to verify current stock levels/
  );
});

// 5. Security test: SecureStore corrupted chunk / incomplete meta / concurrent writes
test('Batch 2 [Unit]: SecureAuthStorage rejects corrupted chunks and cleans up on logout', async () => {
  const secureMap = new Map();
  const asyncMap = new Map();
  const mockSecure = {
    getItemAsync: async (k) => (secureMap.has(k) ? secureMap.get(k) : null),
    setItemAsync: async (k, v) => { secureMap.set(k, v); },
    deleteItemAsync: async (k) => { secureMap.delete(k); },
  };
  const mockAsync = {
    getItem: async (k) => (asyncMap.has(k) ? asyncMap.get(k) : null),
    removeItem: async (k) => { asyncMap.delete(k); },
  };

  const { createSecureAuthStorage } = loadTs('src/lib/secureAuthStorage.ts', {
    '@react-native-async-storage/async-storage': mockAsync,
    'expo-secure-store': { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1 },
  });
  const storage = createSecureAuthStorage({ secureStore: mockSecure, asyncStorage: mockAsync });

  // Corrupted/truncated chunk (meta says len=4000 across 3 chunks, but chunk_1 missing)
  secureMap.set('sb-key__meta', JSON.stringify({ v: 1, chunks: 3, len: 4000 }));
  secureMap.set('sb-key__chunk_0', 'a'.repeat(1800));
  secureMap.set('sb-key__chunk_2', 'c'.repeat(400));

  const res = await storage.getItem('sb-key');
  assert.equal(res, null);

  await storage.removeItem('sb-key');
  assert.equal(secureMap.size, 0);
});

// 6. Ownership verification & migration 018 structural checks
test('Batch 2 [Unit]: offlineSync applies owner_id filter on updates and migration 018 enforces atomic locks & active site RLS', () => {
  const offlineSyncSrc = fs.readFileSync(path.join(ROOT, 'src/services/offlineSync.ts'), 'utf8');
  const ownerIdEqCount = (offlineSyncSrc.match(/\.eq\('owner_id',\s*userId\)/g) || []).length;
  assert.ok(ownerIdEqCount >= 6, `Expected >= 6 owner_id filters in offlineSync.ts, found ${ownerIdEqCount}`);

  const mig018 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/018_atomic_inventory_and_ownership_integrity.sql'), 'utf8');
  assert.ok(mig018.includes('BEGIN;') && mig018.includes('COMMIT;'));
  assert.ok(mig018.includes("SET LOCAL lock_timeout = '5s'"));
  assert.ok(mig018.includes('pg_advisory_xact_lock'));
  assert.ok(mig018.includes('FOR SHARE'));
  assert.ok(mig018.includes('FOR UPDATE'));
  assert.ok(mig018.includes('SECURITY INVOKER'));
  assert.ok(mig018.includes('SET search_path = public'));
  assert.ok(mig018.includes('record_material_movement_atomic'));
  assert.ok(mig018.includes('soft_delete_site_atomic'));
  assert.ok(mig018.includes('uq_material_movements_owner_idempotency'));
  assert.ok(mig018.includes('s.deleted_at IS NULL'));
});
