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

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SITE_ACTIVE = '33333333-3333-4333-8333-333333333333';
const SITE_DELETED = '44444444-4444-4444-8444-444444444444';

// ============================================================================
// Fix 1: Cash Book Transaction RLS Failure
// ============================================================================
test('Fix 1: cashBook create uses INSERT with owner_id, verifies site ownership, scopes update/delete, and computes balances', async () => {
  const ops = [];
  const rows = [
    {
      id: 'tx-prev',
      owner_id: USER_A,
      site_id: SITE_ACTIVE,
      transaction_type: 'INWARD',
      transaction_date: '2026-11-30',
      particulars: 'Opening advance',
      amount: 10000,
      created_at: '2026-11-30T08:00:00Z',
      updated_at: '2026-11-30T08:00:00Z',
    },
  ];

  function createQueryBuilder(table) {
    const state = { filters: [], action: null, payload: null };
    const builder = {
      select: () => {
        if (!state.action) state.action = 'select';
        return builder;
      },
      insert: (payload) => {
        state.action = 'insert';
        state.payload = payload;
        ops.push({ table, action: 'insert', payload });
        return builder;
      },
      upsert: (payload) => {
        state.action = 'upsert';
        state.payload = payload;
        ops.push({ table, action: 'upsert', payload });
        return builder;
      },
      update: (payload) => {
        state.action = 'update';
        state.payload = payload;
        return builder;
      },
      delete: () => {
        state.action = 'delete';
        return builder;
      },
      eq: (col, val) => {
        state.filters.push([col, val]);
        return builder;
      },
      lt: () => builder,
      gte: () => builder,
      lte: () => builder,
      order: () => builder,
      maybeSingle: async () => {
        if (table === 'sites') {
          const id = state.filters.find(([c]) => c === 'id')?.[1];
          const owner = state.filters.find(([c]) => c === 'owner_id')?.[1];
          if (id === SITE_ACTIVE && owner === USER_A) {
            return { data: { id: SITE_ACTIVE, owner_id: USER_A, deleted_at: null }, error: null };
          }
          return { data: null, error: null };
        }
        return { data: rows[0] || null, error: null };
      },
      single: async () => {
        if (state.action === 'insert') {
          const row = { ...state.payload, created_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' };
          rows.push(row);
          return { data: row, error: null };
        }
        if (state.action === 'update') {
          ops.push({ table, action: 'update', filters: state.filters, payload: state.payload });
          return { data: { ...rows[0], ...state.payload }, error: null };
        }
        return { data: null, error: null };
      },
      then: (resolve) => {
        if (state.action === 'delete') {
          ops.push({ table, action: 'delete', filters: state.filters });
          return resolve({ error: null });
        }
        if (table === 'site_cash_transactions') {
          const hasLt = true;
          return resolve({ data: rows, error: null });
        }
        return resolve({ data: [], error: null });
      },
    };
    return builder;
  }

  let uuidCounter = 0;
  const cashBook = loadTsModule('src/services/cashBook.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: USER_A } } } }),
        },
        from: createQueryBuilder,
      },
    },
    './sites': { formatDatabaseError: (e, fallback) => e?.message || fallback },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    './notifications': { createNotification: async () => null },
    './offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    './offlineQueue': {
      offlineQueue: { enqueue: async () => {} },
      generateUUID: () => `uuid-${++uuidCounter}`,
    },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
  });

  // Inward insert
  const inward = await cashBook.createCashTransaction({
    site_id: SITE_ACTIVE,
    transaction_type: 'INWARD',
    transaction_date: '2026-12-01',
    particulars: 'Client payment',
    amount: 5000,
  });
  assert.equal(inward.owner_id, USER_A);
  assert.equal(inward.id, 'uuid-1');

  // Outward insert
  const outward = await cashBook.createCashTransaction({
    site_id: SITE_ACTIVE,
    transaction_type: 'OUTWARD',
    transaction_date: '2026-12-02',
    particulars: 'Diesel',
    amount: 1500,
  });
  assert.equal(outward.owner_id, USER_A);
  assert.equal(ops.filter((o) => o.action === 'upsert').length, 0);
  assert.equal(ops.filter((o) => o.action === 'insert').length, 2);

  // Reject unowned site
  await assert.rejects(
    () =>
      cashBook.createCashTransaction({
        site_id: '99999999-9999-4999-8999-999999999999',
        transaction_type: 'INWARD',
        transaction_date: '2026-12-02',
        particulars: 'Invalid site',
        amount: 100,
      }),
    /not found or does not belong/
  );

  // Scoped update & delete
  await cashBook.updateCashTransaction('uuid-1', { particulars: 'Updated' });
  const updOp = ops.find((o) => o.action === 'update');
  assert.ok(updOp.filters.some(([c, v]) => c === 'id' && v === 'uuid-1'));
  assert.ok(updOp.filters.some(([c, v]) => c === 'owner_id' && v === USER_A));

  await cashBook.deleteCashTransaction('uuid-1');
  const delOp = ops.find((o) => o.action === 'delete');
  assert.ok(delOp.filters.some(([c, v]) => c === 'id' && v === 'uuid-1'));
  assert.ok(delOp.filters.some(([c, v]) => c === 'owner_id' && v === USER_A));

  // Running balance (opening 10000 + 5000 - 1500 = 13500)
  const withBal = cashBook.computeRunningBalance(
    [
      { ...inward },
      { ...outward },
    ],
    10000
  );
  assert.equal(withBal[0].runningBalance, 13500); // newest first
  assert.equal(withBal[1].runningBalance, 15000);
});

// ============================================================================
// Fix 2: Notification Account Isolation
// ============================================================================
test('Fix 2: NotificationProvider isolates state, Realtime channels, and async responses per account', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/providers/NotificationProvider.tsx'), 'utf8');

  // Clears state on currentUserId change / signout
  assert.match(src, /setNotifications\(\[\]\);\s*setUnreadCount\(0\);\s*setActiveBanner\(null\);/);
  // Account-scoped realtime channel and filter
  assert.match(src, /\.channel\(`public:notifications:\$\{currentUserId\}`\)/);
  assert.match(src, /filter:\s*`user_id=eq\.\$\{currentUserId\}`/);
  // Stale response guard using requestIdRef + activeUserIdRef
  assert.match(src, /requestIdRef\.current !== myRequestId \|\|\s*activeUserIdRef\.current !== targetUserId/);
  // Render-time owner alignment guard prevents temporary cross-account flash
  assert.match(src, /const isOwnerAligned = Boolean\(currentUserId && stateUserId === currentUserId\)/);
  assert.match(src, /notifications:\s*isOwnerAligned \? notifications : \[\]/);
});

// ============================================================================
// Fix 3: Material Form Unexpected Application Reload
// ============================================================================
test('Fix 3: Material add/edit routes avoid React.lazy/Suspense and MaterialForm guards unmounted saves', () => {
  const addSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/materials/add.tsx'), 'utf8');
  const editSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/materials/edit.tsx'), 'utf8');
  const formSrc = fs.readFileSync(path.join(ROOT, 'src/components/forms/MaterialForm.tsx'), 'utf8');

  assert.doesNotMatch(addSrc, /\blazy\(|\bSuspense\b/);
  assert.doesNotMatch(editSrc, /\blazy\(|\bSuspense\b/);
  assert.match(addSrc, /import \{ MaterialForm \} from '@\/components\/forms\/MaterialForm'/);
  assert.match(editSrc, /import \{ MaterialForm \} from '@\/components\/forms\/MaterialForm'/);
  assert.match(addSrc, /const initialData = useMemo\(/);
  assert.match(formSrc, /isMountedRef\.current/);
});

// ============================================================================
// Fix 4: Materials Site Filtering
// ============================================================================
test('Fix 4: materials screen waits for resolved site and useMaterials drops stale responses', () => {
  const hooksSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useMaterials.ts'), 'utf8');
  const screenSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/materials/index.tsx'), 'utf8');

  // Screen waits until selectedSiteId is resolved
  assert.match(screenSrc, /useMaterials\(selectedSiteId \|\| undefined,\s*\{[\s\S]*?enabled:\s*Boolean\(selectedSiteId\)/);
  // Hook supports enabled option (defaulting to true for All Sites) and uses requestIdRef + activeSiteIdRef
  assert.match(hooksSrc, /const enabled = options\?\.enabled \?\? true;/);
  assert.match(hooksSrc, /requestIdRef\.current !== myRequestId \|\|\s*activeSiteIdRef\.current !== targetSiteId/);
  // Movements also guarded against rapid site switching
  assert.match(screenSrc, /movementsRequestIdRef\.current !== myRequestId \|\|\s*activeMovementSiteRef\.current !== targetSiteId/);
});

// ============================================================================
// Fix 5: Notification Offline Synchronization
// ============================================================================
test('Fix 5: offlineSync uses insert-only idempotent retry for notifications and verifies ownership on 23505', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/services/offlineSync.ts'), 'utf8');
  const notifSection = src.slice(src.indexOf("case 'notifications':"));
  assert.doesNotMatch(notifSection, /\.upsert\(/);
  assert.match(notifSection, /\.insert\(insertPayload\)/);

  let mode = 'duplicate_same_owner';
  let existingRow = {
    id: 'notif-1',
    user_id: USER_A,
    title: 'Cash Inward Received',
    type: 'expense',
    message: '₹5,000',
    read: true,
    created_at: '2026-12-02T10:00:00Z',
  };

  let removedIds = [];
  let failedUpdates = [];
  const queue = [
    {
      operation_id: 'op-1',
      owner_id: USER_A,
      entity_type: 'notifications',
      entity_id: 'notif-1',
      operation_type: 'create',
      payload: { title: 'Cash Inward Received', type: 'expense', message: '₹5,000' },
      retry_count: 0,
      status: 'pending',
      created_at: '2026-12-02T09:59:00Z',
    },
  ];

  const offlineSyncMod = loadTsModule('src/services/offlineSync.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: USER_A } } } }),
        },
        from: () => ({
          insert: () => ({
            select: () => ({
              single: async () => ({ data: null, error: { code: '23505', message: 'duplicate key' } }),
            }),
          }),
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => {
                  if (mode === 'duplicate_other_owner') return { data: null, error: null };
                  return { data: existingRow, error: null };
                },
              }),
            }),
          }),
        }),
      },
    },
    './networkStatus': {
      networkStatus: {
        subscribe: () => () => {},
        getNetworkState: () => ({ isConnected: true, status: 'connected' }),
      },
    },
    './offlineQueue': {
      offlineQueue: {
        getQueue: async () => queue,
        update: async (_u, id, patch) => {
          failedUpdates.push({ id, patch });
        },
        remove: async (_u, id) => {
          removedIds.push(id);
        },
        getPendingCount: async () => queue.length - removedIds.length,
      },
    },
    '@/lib/dataSync': { dataSync: { notify: () => {}, invalidate: () => {} } },
    './materials': { transformMaterialRow: (r) => r },
    '@/lib/constants/expenses': {
      normalizeExpenseCategory: (c) => c,
      toLegacyExpenseCategory: (c) => c,
    },
  });

  // Same owner + matching identity -> idempotent success, preserves read: true
  const res1 = await offlineSyncMod.offlineSync.syncPendingOperations(USER_A);
  assert.equal(res1.synced, 1);
  assert.equal(res1.failed, 0);
  assert.deepEqual(removedIds, ['op-1']);

  // Different owner / missing record -> fails and is NOT silently removed
  removedIds = [];
  failedUpdates = [];
  mode = 'duplicate_other_owner';
  const res2 = await offlineSyncMod.offlineSync.syncPendingOperations(USER_A);
  assert.equal(res2.synced, 0);
  assert.equal(res2.failed, 1);
  assert.deepEqual(removedIds, []);
  assert.ok(failedUpdates.some((u) => u.patch.last_error && u.patch.last_error.includes('duplicate conflict')));
  offlineSyncMod.offlineSync.disposeAutoSync?.();
});

// ============================================================================
// Fix 6 & Fix 8: Dashboard Material Purchase Date Filtering & Soft-Deleted Site Consistency
// ============================================================================
test('Fix 6 & Fix 8: dashboard uses purchase_date for periods and excludes soft-deleted sites from top cards and breakdown', async () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;
  const prevMonthDate = `${y}-${String(now.getMonth() === 0 ? 12 : now.getMonth()).padStart(2, '0')}-15`;

  const dashboard = loadTsModule('src/services/dashboard.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: USER_A } } } }),
        },
        from: (table) => {
          const builder = {
            select: () => builder,
            is: () => builder,
            gte: () => builder,
            lte: () => builder,
            or: () => builder,
            eq: () => builder,
            then: (resolve) => {
              if (table === 'sites') {
                return resolve({
                  data: [{ id: SITE_ACTIVE, name: 'Active Site', status: 'Active' }],
                  error: null,
                });
              }
              if (table === 'expenses') {
                return resolve({
                  data: [
                    { site_id: SITE_ACTIVE, amount: 1000, expense_date: todayStr },
                    { site_id: SITE_DELETED, amount: 9000, expense_date: todayStr }, // must be excluded!
                  ],
                  error: null,
                });
              }
              if (table === 'materials') {
                return resolve({
                  data: [
                    // Purchased today -> included
                    { site_id: SITE_ACTIVE, total_cost: 2500, quantity: 5, unit_price: 500, purchase_date: todayStr, created_at: `${todayStr}T10:00:00Z` },
                    // Backdated to previous month even though created_at is today -> excluded from 'today' and 'month'!
                    { site_id: SITE_ACTIVE, total_cost: 4000, quantity: 4, unit_price: 1000, purchase_date: prevMonthDate, created_at: `${todayStr}T10:00:00Z` },
                    // Soft-deleted site -> excluded!
                    { site_id: SITE_DELETED, total_cost: 8000, quantity: 8, unit_price: 1000, purchase_date: todayStr, created_at: `${todayStr}T10:00:00Z` },
                  ],
                  error: null,
                });
              }
              if (table === 'site_labor_daily') {
                return resolve({
                  data: [
                    { site_id: SITE_ACTIVE, work_date: todayStr, total_workers: 2, total_cost: 1600 },
                    { site_id: SITE_DELETED, work_date: todayStr, total_workers: 10, total_cost: 9999 }, // must be excluded!
                  ],
                  error: null,
                });
              }
              return resolve({ data: [], error: null });
            },
          };
          return builder;
        },
      },
    },
    '@/services/siteLabor': {
      calculateRecordLaborCount: (r) => Number(r.total_workers || 0),
      calculateRecordLaborCost: (r) => Number(r.total_cost || 0),
    },
    './offlineStorage': { offlineStorage: { get: async () => null, set: async () => {} } },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    './sites': { formatDatabaseError: (e, f) => e?.message || f },
  });

  const todayMetrics = await dashboard.getDashboardMetrics(USER_A, 'today');
  assert.equal(todayMetrics.materialCost, 2500);
  assert.equal(todayMetrics.thisMonthExpenses, 1000);
  assert.equal(todayMetrics.laborCost, 1600);
  assert.equal(todayMetrics.laborWorkerDays, 2);
  assert.equal(todayMetrics.totalActiveLabor, 2);

  // Top cards sum must equal Site-wise Overview sum
  const breakdownSum = todayMetrics.siteBreakdown.reduce((s, b) => s + b.totalCost, 0);
  assert.equal(breakdownSum, todayMetrics.materialCost + todayMetrics.thisMonthExpenses + todayMetrics.laborCost);

  // 'all' time includes the backdated purchase for the active site, still excludes soft-deleted site
  const allMetrics = await dashboard.getDashboardMetrics(USER_A, 'all');
  assert.equal(allMetrics.materialCost, 6500);
});

// ============================================================================
// Fix 7: Smart Search Special Characters
// ============================================================================
test('Fix 7: searchFilter safely escapes commas, parens, quotes, backslashes, wildcards, and Unicode', () => {
  const { buildPostgrestIlikeOrFilter } = loadTsModule('src/lib/searchFilter.ts');

  assert.equal(buildPostgrestIlikeOrFilter(['name'], '   '), null);

  const filter = buildPostgrestIlikeOrFilter(
    ['name', 'supplier'],
    'Cement, (50kg) 100% grade_43 "OPC" \\ सिमेंट'
  );
  assert.equal(
    filter,
    'name.ilike."%Cement, (50kg) 100\\\\% grade\\\\_43 \\"OPC\\" \\\\\\\\ सिमेंट%",supplier.ilike."%Cement, (50kg) 100\\\\% grade\\\\_43 \\"OPC\\" \\\\\\\\ सिमेंट%"'
  );

  const searchSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/search.tsx'), 'utf8');
  assert.match(searchSrc, /setSearchError\(/);
  assert.match(searchSrc, /<ErrorState/);
});
