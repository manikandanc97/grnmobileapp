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
