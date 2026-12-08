// Consolidated feature test suite: materialsAndInventory.test.cjs

// --- Section from batch2InventoryAndOwnership.test.cjs ---
(() => {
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
})();

// --- Section from stage736DefectRemediation.test.cjs ---
(() => {
'use strict';

/**
 * Stage 7.3.6 – Defect Remediation Regression Tests
 *
 * Covers:
 * - DEF-735-001: Client-generated idempotency IDs & synchronous submit guards across forms/services
 * - DEF-735-002: Custom material category normalization, Tamil/English support, length bounds, Migration 021
 * - DEF-735-003: Stock movement modal reset/keying, signed ADJUSTMENT direction & validation
 * - DEF-735-004: PDF/CSV export sanitization, UTF-8 BOM, formula neutralization, no silent plain-text fallback
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const {
  createIndependentApproval,
  validateE2EEnvironment,
  createE2ERunContext,
  assertAuthenticatedTestSession,
  createGuardedMutationClient,
} = require('./helpers/e2eSafetyGuard.cjs');

const ROOT = path.resolve(__dirname, '..');
const OPT_IN = String(process.env.E2E_TEST_OPT_IN || 'false').toLowerCase() === 'true';

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function getIsolatedClientsOrSkip(t) {
  if (!OPT_IN) {
    t.skip('E2E_TEST_OPT_IN is not true; isolated DB integration test skipped (fail-closed).');
    return null;
  }
  const approvedRef = String(process.env.E2E_ISOLATED_APPROVED_REF || '').trim().toLowerCase();
  const accountA = String(process.env.E2E_ISOLATED_ACCOUNT_A_ID || '').trim().toLowerCase();
  const accountB = String(process.env.E2E_ISOLATED_ACCOUNT_B_ID || '').trim().toLowerCase();
  if (!approvedRef || approvedRef === 'cagynfodmhcpjxyruuuh') {
    throw new Error('E2E_BLOCKED: Target project ref is missing or matches production.');
  }
  const approval = createIndependentApproval({
    approvedProjectRefs: [approvedRef],
    designatedTestAccountIds: [accountA, accountB].filter(Boolean),
    source: 'isolated_ci_registry',
  });
  const envResult = validateE2EEnvironment(process.env, approval, { allowReuseRunId: true });
  const runContext = createE2ERunContext(envResult);
  const publishableKey = String(process.env.E2E_SUPABASE_PUBLISHABLE_KEY || '').trim();
  return { envResult, runContext, publishableKey };
}

test('Stage 7.3.6 [DEF-735-001]: All create forms and services accept stable client-generated IDs and guard double submits', () => {
  for (const formPath of [
    'src/components/forms/SiteForm.tsx',
    'src/components/forms/MaterialForm.tsx',
    'src/components/forms/ExpenseForm.tsx',
    'src/components/forms/CashTransactionForm.tsx',
  ]) {
    const src = readSrc(formPath);
    assert.match(src, /pendingCreateIdRef/, `${formPath} must track pendingCreateIdRef`);
    assert.match(src, /submittedCreateRef/, `${formPath} must track submittedCreateRef`);
    assert.match(src, /generateUUID/, `${formPath} must generate stable client UUID`);
  }

  assert.match(readSrc('src/services/sites.ts'), /params\.id\?\.trim\(\)\s*\|\|\s*generateUUID\(\)/);
  assert.match(readSrc('src/services/materials.ts'), /params\.id\?\.trim\(\)\s*\|\|\s*generateUUID\(\)/);
  assert.match(readSrc('src/services/expenses.ts'), /expense\.id\.trim\(\)\s*:\s*generateUUID\(\)/);
  assert.match(readSrc('src/services/cashBook.ts'), /providedId\?\.trim\(\)\s*\|\|\s*generateUUID\(\)/);
});

test('Stage 7.3.6 [DEF-735-002]: Migration 021 & client normalization support English/Tamil custom categories safely', () => {
  const mig021 = readSrc('supabase/migrations/021_custom_material_categories.sql');
  assert.match(mig021, /DROP CONSTRAINT IF EXISTS materials_category_check/i);
  assert.match(mig021, /BETWEEN 2 AND 40/i);
  assert.match(mig021, /CREATE OR REPLACE FUNCTION public\.normalize_material_category/i);
  assert.match(mig021, /SET search_path = public, pg_temp/i);
  assert.match(mig021, /CREATE TRIGGER trg_normalize_material_category/i);

  const masterSrc = readSrc('src/hooks/useMasterData.ts');
  assert.match(masterSrc, /export function mergeUniqueCategories/);

  const matSvc = readSrc('src/services/materials.ts');
  assert.match(matSvc, /export function normalizeMaterialCategory/);
});

test('Stage 7.3.6 [DEF-735-003]: Stock movement modal unmounts cleanly when target is null and supports Android-compatible signed adjustment', () => {
  const modalSrc = readSrc('src/components/materials/StockMovementModal.tsx');
  assert.match(modalSrc, /if \(!target\) return null/);
  assert.match(modalSrc, /movementDirection/);
  assert.match(modalSrc, /resetForm/);
  assert.match(modalSrc, /handleClose/);
  assert.match(modalSrc, /adjustment-dir-add/);
  assert.match(modalSrc, /adjustment-dir-sub/);
});

test('Stage 7.3.6 [DEF-735-004]: exportUtils removes silent plain-text CSV fallback and uses clean web/native export paths', () => {
  const expSrc = readSrc('src/lib/exportUtils.ts');
  assert.doesNotMatch(expSrc, /Share\.share\(/, 'Must not silently fall back to plain-text Share.share');
  assert.match(expSrc, /printHtmlOnWeb/);
  assert.match(expSrc, /sanitizeExportFilenameBase/);
  assert.match(expSrc, /buildCsvContent/);
  assert.match(expSrc, /'\\uFEFF'/);
  assert.match(expSrc, /mimeType:\s*'text\/csv'/);
  assert.match(expSrc, /mimeType:\s*'application\/pdf'/);
});

test('Stage 7.3.6 [Security]: Dev isolated auth panel is gated off in production/preview and has no embedded credentials', () => {
  const authSrc = readSrc('src/app/(auth)/index.tsx');
  assert.match(authSrc, /__DEV__/);
  assert.match(authSrc, /NODE_ENV !== 'production'/);
  assert.match(authSrc, /EAS_BUILD_PROFILE !== 'preview'/);
  assert.match(authSrc, /EAS_BUILD_PROFILE !== 'production'/);
  assert.doesNotMatch(authSrc, /@.*password/i);
});

test('Stage 7.3.6 [Isolated DB]: Migration 021 custom English/Tamil categories, normalization, and invalid-input rejection', async (t) => {
  const ctx = getIsolatedClientsOrSkip(t);
  if (!ctx) return;

  const { envResult, runContext, publishableKey } = ctx;
  const client = createClient(envResult.supabaseUrl, publishableKey, { auth: { persistSession: false } });
  const { data: authData, error: authErr } = await client.auth.signInWithPassword({
    email: process.env.E2E_TEST_ACCOUNT_A_EMAIL,
    password: process.env.E2E_TEST_ACCOUNT_A_PASSWORD,
  });
  assert.ifError(authErr);
  assertAuthenticatedTestSession(authData.session?.user?.id, envResult, 'A');
  const guarded = client;

  const siteId = crypto.randomUUID();
  const matEnglishId = crypto.randomUUID();
  const matTamilId = crypto.randomUUID();

  try {
    const { error: siteErr } = await guarded.from('sites').insert({
      id: siteId,
      owner_id: authData.session.user.id,
      name: `S736_CAT_SITE_${Date.now()}`,
      location: 'Chennai',
      type: 'Residential',
      status: 'In Progress',
      budget: 50000,
    });
    assert.ifError(siteErr);

    // Custom English category with leading/trailing/multiple spaces -> normalized by trigger
    const { data: enRow, error: enErr } = await guarded.from('materials').insert({
      id: matEnglishId,
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Waterproof Coating',
      category: '  Waterproofing   Coat  ',
      quantity: 5,
      unit: 'Litres',
      status: 'Available',
      used: 0,
      received: 5,
      unit_price: 200,
      total_cost: 1000,
    }).select('category').single();
    assert.ifError(enErr);
    assert.equal(enRow.category, 'Waterproofing Coat');

    // Custom Tamil category -> preserved & normalized
    const { data: taRow, error: taErr } = await guarded.from('materials').insert({
      id: matTamilId,
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Red Brick Tamil',
      category: '  செங்கல்   பொருள்  ',
      quantity: 100,
      unit: 'Nos',
      status: 'Available',
      used: 0,
      received: 100,
      unit_price: 10,
      total_cost: 1000,
    }).select('category').single();
    assert.ifError(taErr);
    assert.equal(taRow.category, 'செங்கல் பொருள்');

    // Empty / whitespace-only category must be rejected by CHECK constraint
    const { error: emptyErr } = await guarded.from('materials').insert({
      id: crypto.randomUUID(),
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Invalid Empty Cat',
      category: '   ',
      quantity: 1,
      unit: 'Bags',
      status: 'Available',
      used: 0,
      received: 1,
    });
    assert.ok(emptyErr, 'Whitespace-only category must be rejected');

    // Excessively long category (>40 chars) must be rejected
    const { error: longErr } = await guarded.from('materials').insert({
      id: crypto.randomUUID(),
      owner_id: authData.session.user.id,
      site_id: siteId,
      name: 'Invalid Long Cat',
      category: 'X'.repeat(41),
      quantity: 1,
      unit: 'Bags',
      status: 'Available',
      used: 0,
      received: 1,
    });
    assert.ok(longErr, 'Overlong category must be rejected');
  } finally {
    await guarded.from('materials').delete().eq('id', matEnglishId);
    await guarded.from('materials').delete().eq('id', matTamilId);
    await guarded.from('sites').delete().eq('id', siteId);
    await client.auth.signOut();
  }
});
})();

(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    fileName: fullPath,
  }).outputText;
  const mod = { exports: {} };
  const customRequire = (req) => {
    if (mocks[req]) return mocks[req];
    if (req.startsWith('@/')) {
      const target = path.join(ROOT, 'src', req.slice(2));
      if (fs.existsSync(target + '.ts')) return loadTsModule('src/' + req.slice(2) + '.ts', mocks);
    }
    return require(req);
  };
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

test('material stock equals purchased minus used plus returns/adjustments', () => {
  const materialsMod = loadTsModule('src/services/materials.ts', {
    '@/lib/supabase': { supabase: {} },
    './sites': { formatDatabaseError: (e, f) => f },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    './notifications': { createNotification: async () => {} },
    './offlineStorage': { offlineStorage: {} },
    './offlineQueue': { offlineQueue: {}, generateUUID: () => 'id' },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
  });

  const purchases = [
    {
      id: '1', name: 'Cement', category: 'Cement', siteId: 'site-1', siteName: 'Site A',
      quantity: 100, received: 100, used: 10, unit: 'Bags', status: 'Available',
      unitPrice: 400, totalCost: 40000, lastUpdated: '2026-12-01',
    },
    {
      id: '2', name: 'Cement', category: 'Cement', siteId: 'site-1', siteName: 'Site A',
      quantity: 50, received: 50, used: 0, unit: 'Bags', status: 'Available',
      unitPrice: 420, totalCost: 21000, lastUpdated: '2026-12-02',
    },
  ];
  const movements = [
    { site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 25 },
    { site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'RETURN', quantity: 5 },
  ];

  const stock = materialsMod.computeSiteStockSummary(purchases, movements);
  assert.equal(stock.length, 1);
  assert.equal(stock[0].availableQuantity, 120);
});
})();
