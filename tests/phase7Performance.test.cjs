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

test('Phase 7: structural checks for eliminated duplicate queries and DrawerModal isolation', () => {
  const dashboardSrc = fs.readFileSync('src/services/dashboard.ts', 'utf8');
  assert.equal(dashboardSrc.includes('todayLaborResult'), false, 'dashboard.ts should not query todayLaborResult separately');

  const siteLaborSrc = fs.readFileSync('src/services/siteLabor.ts', 'utf8');
  assert.match(siteLaborSrc, /\.eq\('work_date', dateStr\)\s*\.maybeSingle\(\)/, 'getSiteLaborByDate should use maybeSingle()');

  const drawerSrc = fs.readFileSync('src/providers/DrawerProvider.tsx', 'utf8');
  assert.match(drawerSrc, /\{isOpen && <DrawerModal/, 'DrawerProvider should mount DrawerModal only when open');
});
