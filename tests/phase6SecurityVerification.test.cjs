'use strict';

globalThis.__DEV__ = false;

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (req) => {
    if (Object.prototype.hasOwnProperty.call(mocks, req)) return mocks[req];
    if (req.startsWith('@/')) {
      const target = path.join(ROOT, 'src', req.slice(2));
      if (fs.existsSync(target + '.ts')) return loadTsModule('src/' + req.slice(2) + '.ts', mocks);
      if (fs.existsSync(target + '.tsx')) return loadTsModule('src/' + req.slice(2) + '.tsx', mocks);
    }
    if (req.startsWith('./') || req.startsWith('../')) {
      const resolved = path.resolve(path.dirname(fullPath), req);
      const rel = path.relative(ROOT, resolved).replace(/\\/g, '/');
      if (fs.existsSync(resolved + '.ts')) return loadTsModule(rel + '.ts', mocks);
      if (fs.existsSync(resolved + '.tsx')) return loadTsModule(rel + '.tsx', mocks);
    }
    return require(req);
  };

  const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', transpiled);
  fn(customRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  return mod.exports;
}

function createMemoryStorage() {
  const store = new Map();
  return {
    store,
    getItem: async (k) => (store.has(k) ? store.get(k) : null),
    setItem: async (k, v) => {
      store.set(k, String(v));
    },
    removeItem: async (k) => {
      store.delete(k);
    },
    getAllKeys: async () => Array.from(store.keys()),
    multiRemove: async (keys) => {
      keys.forEach((k) => store.delete(k));
    },
  };
}

test('Phase 6: getMaterialsWithCache filters soft-deleted sites online and offline', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const asyncStorage = createMemoryStorage();
  const capturedSelects = [];
  const capturedIsCalls = [];
  let isConnected = true;

  const onlineRows = [
    {
      id: 'mat-1',
      site_id: 'site-active',
      owner_id: userId,
      name: 'Cement',
      category: 'Cement',
      quantity: 10,
      unit: 'Bags',
      status: 'Available',
      used: 0,
      received: 10,
      unit_price: 400,
      total_cost: 4000,
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:00:00Z',
      last_updated: '2026-12-03T10:00:00Z',
      sites: { name: 'Active Site', deleted_at: null },
    },
  ];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
    from: () => {
      const chain = {
        select: (cols) => {
          capturedSelects.push(cols);
          return chain;
        },
        is: (col, val) => {
          capturedIsCalls.push([col, val]);
          return chain;
        },
        order: () => chain,
        eq: () => chain,
        then: (resolve) => resolve({ data: onlineRows, error: null }),
      };
      return chain;
    },
  };

  const { getMaterialsWithCache } = loadTsModule('src/services/materials.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@react-native-async-storage/async-storage': asyncStorage,
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected }) } },
    './notifications': { createNotification: async () => null },
  });

  const onlineResult = await getMaterialsWithCache(undefined, userId);
  assert.equal(onlineResult.data.length, 1);
  assert.ok(capturedSelects[0].includes('sites!inner(name, deleted_at)'));
  assert.deepEqual(capturedIsCalls, [
    ['deleted_at', null],
    ['sites.deleted_at', null],
  ]);

  // Seed cached sites_list with one active and one soft-deleted site, and cached materials_all with both
  const { offlineStorage } = loadTsModule('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
  });
  await offlineStorage.set(userId, 'sites_list', [
    { id: 'site-active', name: 'Active Site', deleted_at: null },
    { id: 'site-deleted', name: 'Deleted Site', deleted_at: '2026-12-03T09:00:00Z' },
  ]);
  await offlineStorage.set(userId, 'materials_all', [
    ...onlineRows,
    { ...onlineRows[0], id: 'mat-2', site_id: 'site-deleted', sites: { name: 'Deleted Site' } },
  ]);

  isConnected = false;
  const offlineResult = await getMaterialsWithCache(undefined, userId);
  assert.equal(offlineResult.isCached, true);
  assert.equal(offlineResult.data.length, 1);
  assert.equal(offlineResult.data[0].id, 'mat-1');
});

test('Phase 6: getMaterialById returns null when record is missing', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const asyncStorage = createMemoryStorage();

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return chain;
    },
  };

  const { getMaterialById } = loadTsModule('src/services/materials.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@react-native-async-storage/async-storage': asyncStorage,
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    './notifications': { createNotification: async () => null },
  });

  const result = await getMaterialById('missing-id', userId);
  assert.equal(result, null);
});

test('Phase 6: Smart Search scopes materials and expenses to non-deleted sites', () => {
  const searchSource = fs.readFileSync(path.join(ROOT, 'src/app/(app)/search.tsx'), 'utf8');
  const innerJoinMatches = searchSource.match(/sites!inner\(name,\s*deleted_at\)/g) || [];
  const deletedAtFilterMatches = searchSource.match(/\.is\('sites\.deleted_at',\s*null\)/g) || [];
  assert.equal(innerJoinMatches.length, 3, 'All 3 search tabs must inner-join sites with deleted_at');
  assert.equal(deletedAtFilterMatches.length, 3, 'All 3 search tabs must filter sites.deleted_at IS NULL');
});

test('Phase 6: AppLockProvider does not double-prompt biometric authentication on unlock', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/providers/AppLockProvider.tsx'), 'utf8');
  assert.ok(source.includes('onUnlock={markUnlocked}'), 'LockScreen must receive markUnlocked, not requestUnlock');
  assert.ok(source.includes('if (!biometricEnabled)'), 'LockScreen must respect biometricEnabled=false');
});

test('Phase 6: AuthProvider clears state on account switch and handles getSession errors', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/providers/AuthProvider.tsx'), 'utf8');
  assert.ok(source.includes('prevUserId && nextUserId && prevUserId !== nextUserId'));
  assert.ok(source.includes('clearAllCachedSignedUrls()'));
  assert.ok(source.includes('.catch('));
});

test('Phase 6: useSiteOperationsModals rejects negative material unit price', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/hooks/useSiteOperationsModals.ts'), 'utf8');
  assert.ok(source.includes('isNaN(price) || price < 0'), 'Must validate non-negative unit price');
});
