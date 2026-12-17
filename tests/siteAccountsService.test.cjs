'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = process.cwd();

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped = '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      if (!name.startsWith('@/') && !name.startsWith('.')) {
        return require(name);
      }
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '99999999-9999-4999-8999-999999999999';
const SITE_1 = '22222222-2222-4222-8222-222222222222';
const SITE_2 = '33333333-3333-4333-8333-333333333333';

function createHarness(options = {}) {
  let activeUserId = options.activeUserId ?? OWNER_A;
  let isConnected = options.isConnected ?? true;
  const expensesDb = new Map();
  const materialsDb = new Map();
  const laborDb = new Map();
  const cashDb = new Map();
  const queueStore = new Map();
  const storageStore = new Map();
  const upsertCalls = [];
  const updateCalls = [];
  let uuidCounter = 0;

  for (const row of options.expenses || []) expensesDb.set(row.id, { ...row });
  for (const row of options.materials || []) materialsDb.set(row.id, { ...row });
  for (const row of options.labor || []) laborDb.set(row.id, { ...row });
  for (const row of options.cash || []) cashDb.set(row.id, { ...row });

  function makeQuery(table) {
    const state = {
      table,
      op: 'select',
      payload: null,
      filters: [],
      isNullFilters: [],
      singleMode: null,
    };

    const builder = {
      select() {
        return builder;
      },
      upsert(payload) {
        state.op = 'upsert';
        state.payload = payload;
        return builder;
      },
      update(payload) {
        state.op = 'update';
        state.payload = payload;
        return builder;
      },
      eq(col, val) {
        state.filters.push({ col, val });
        return builder;
      },
      is(col, val) {
        state.isNullFilters.push({ col, val });
        return builder;
      },
      or() {
        return builder;
      },
      order() {
        return builder;
      },
      range() {
        return builder;
      },
      limit() {
        return builder;
      },
      single() {
        state.singleMode = 'single';
        return execute();
      },
      maybeSingle() {
        state.singleMode = 'maybeSingle';
        return execute();
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      if (state.table === 'expenses') {
        if (state.op === 'upsert') {
          const row = {
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            deleted_at: null,
            ...state.payload,
            sites: { name: 'Site One', deleted_at: null },
          };
          upsertCalls.push({ table: state.table, payload: { ...state.payload } });
          expensesDb.set(row.id, row);
          return { data: row, error: null };
        }
        if (state.op === 'update') {
          const idFilter = state.filters.find((f) => f.col === 'id')?.val;
          const ownerFilter = state.filters.find((f) => f.col === 'owner_id')?.val;
          updateCalls.push({ table: state.table, id: idFilter, ownerFilter, payload: { ...state.payload } });
          const existing = expensesDb.get(idFilter);
          if (!existing || (ownerFilter && existing.owner_id !== ownerFilter)) {
            return { data: null, error: { code: 'PGRST116', message: '0 rows' } };
          }
          const updated = { ...existing, ...state.payload, sites: { name: 'Site One', deleted_at: null } };
          expensesDb.set(idFilter, updated);
          return { data: updated, error: null };
        }
        let rows = Array.from(expensesDb.values()).filter((r) => r.owner_id === activeUserId);
        for (const f of state.filters) rows = rows.filter((r) => r[f.col] === f.val);
        for (const f of state.isNullFilters) {
          if (f.col === 'deleted_at' && f.val === null) rows = rows.filter((r) => !r.deleted_at);
        }
        if (state.singleMode === 'single') {
          return rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: '0 rows' } };
        }
        return { data: rows, error: null };
      }

      if (state.table === 'materials') {
        let rows = Array.from(materialsDb.values()).filter((r) => r.owner_id === activeUserId);
        for (const f of state.filters) rows = rows.filter((r) => r[f.col] === f.val);
        return { data: rows, error: null };
      }
      if (state.table === 'site_labor_daily') {
        let rows = Array.from(laborDb.values()).filter((r) => r.owner_id === activeUserId);
        for (const f of state.filters) rows = rows.filter((r) => r[f.col] === f.val);
        return { data: rows, error: null };
      }
      if (state.table === 'site_cash_transactions') {
        let rows = Array.from(cashDb.values()).filter((r) => r.owner_id === activeUserId);
        for (const f of state.filters) rows = rows.filter((r) => r[f.col] === f.val);
        return { data: rows, error: null };
      }
      return { data: [], error: null };
    }

    return builder;
  }

  const supabase = {
    auth: {
      async getSession() {
        return { data: { session: activeUserId ? { user: { id: activeUserId } } : null } };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
    from(table) {
      return makeQuery(table);
    },
  };

  const finance = loadTs('src/lib/finance.ts');
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const expenseConstants = loadTs('src/lib/constants/expenses.ts');
  const siteAccountsLib = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/laborShifts': laborShifts,
  });

  const networkStatus = {
    getNetworkState() {
      return { isConnected, status: isConnected ? 'connected' : 'disconnected' };
    },
    async refresh() {},
    subscribe() {
      return () => {};
    },
    confirmSupabaseReachable() {},
  };

  const offlineStorage = {
    async get(userId, key) {
      return storageStore.get(`${userId}:${key}`) ?? null;
    },
    async set(userId, key, data) {
      storageStore.set(`${userId}:${key}`, { data, cachedAt: new Date().toISOString() });
    },
    async remove(userId, key) {
      storageStore.delete(`${userId}:${key}`);
    },
  };

  const offlineQueue = {
    generateUUID() {
      uuidCounter += 1;
      return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, '0')}`;
    },
    async getQueue(userId) {
      return queueStore.get(userId) || [];
    },
    async enqueue(op) {
      const list = queueStore.get(op.owner_id) || [];
      const existing = list.find(
        (item) =>
          (op.idempotency_key && item.idempotency_key === op.idempotency_key) ||
          (item.entity_id === op.entity_id &&
            item.entity_type === op.entity_type &&
            item.operation_type === op.operation_type &&
            item.status === 'pending')
      );
      if (existing) return existing;
      const newOp = {
        operation_id: `op-${list.length + 1}`,
        created_at: new Date().toISOString(),
        status: 'pending',
        retry_count: 0,
        idempotency_key: op.idempotency_key || `key-${list.length + 1}`,
        ...op,
      };
      list.push(newOp);
      queueStore.set(op.owner_id, list);
      return newOp;
    },
    async cancelUnsyncedEntity(userId, entityType, entityId) {
      const list = queueStore.get(userId) || [];
      const hasCreate = list.some(
        (op) => op.entity_type === entityType && op.entity_id === entityId && op.operation_type === 'create'
      );
      if (!hasCreate) return false;
      queueStore.set(
        userId,
        list.filter((op) => !(op.entity_type === entityType && op.entity_id === entityId))
      );
      return true;
    },
    async getPendingDeleteIds(userId, entityType) {
      const list = queueStore.get(userId) || [];
      return new Set(
        list
          .filter((op) => op.entity_type === entityType && op.operation_type === 'delete')
          .map((op) => op.entity_id)
      );
    },
    subscribe() {
      return () => {};
    },
  };

  const dataSync = {
    notify() {},
    invalidate() {},
    isStale() {
      return false;
    },
  };

  const requestCache = {
    bumpMutationEpoch() {},
    getMutationEpoch() {
      return 1;
    },
    invalidateRequestCache() {},
    async getWithShortTtl(_u, _k, _ttl, fn) {
      return fn();
    },
    async fetchAllSupabasePages(buildQuery) {
      const res = await buildQuery();
      if (res.error) throw res.error;
      return res.data || [];
    },
  };

  const sitesService = {
    formatDatabaseError(err, fallback) {
      return err?.message || fallback;
    },
  };

  const notificationsService = {
    async createNotification() {},
  };

  const expensesService = loadTs('src/services/expenses.ts', {
    '@/lib/supabase': { supabase },
    '@/types/database': {},
    './sites': sitesService,
    '@/lib/dataSync': { dataSync },
    '@/lib/requestCache': requestCache,
    './notifications': notificationsService,
    './offlineStorage': { offlineStorage },
    './offlineQueue': { offlineQueue, generateUUID: offlineQueue.generateUUID },
    './networkStatus': { networkStatus },
    '@/lib/constants/expenses': expenseConstants,
  });

  const materialsService = {
    async getMaterialsWithCache(siteId) {
      const rows = Array.from(materialsDb.values())
        .filter((m) => m.owner_id === activeUserId && !m.deleted_at && (!siteId || m.site_id === siteId))
        .map((m) => ({
          id: m.id,
          name: m.name,
          category: m.category,
          siteId: m.site_id,
          siteName: 'Site One',
          quantity: m.quantity,
          unit: m.unit,
          status: m.status,
          used: m.used,
          received: m.received,
          unitPrice: m.unit_price,
          totalCost: m.total_cost,
          supplier: m.supplier ?? undefined,
          purchaseDate: m.purchase_date ?? undefined,
          lastUpdated: m.created_at,
          createdAt: m.created_at,
        }));
      return { data: rows, isCached: false, cachedAt: null };
    },
  };

  const siteLaborService = {
    async getSiteLaborHistory(siteId) {
      return Array.from(laborDb.values()).filter(
        (l) => l.owner_id === activeUserId && (!siteId || l.site_id === siteId)
      );
    },
  };

  const cashBookService = {
    async getCashTransactionsWithCache(siteId) {
      const rows = Array.from(cashDb.values()).filter(
        (c) => c.owner_id === activeUserId && (!siteId || c.site_id === siteId)
      );
      return { data: rows, isCached: false, cachedAt: null };
    },
  };

  const siteAccountsService = loadTs('src/services/siteAccounts.ts', {
    '@/lib/siteAccounts': siteAccountsLib,
    '@/types/database': {},
    './expenses': expensesService,
    './materials': materialsService,
    './siteLabor': siteLaborService,
    './cashBook': cashBookService,
    './offlineQueue': { generateUUID: offlineQueue.generateUUID },
  });

  return {
    siteAccountsService,
    expensesService,
    expensesDb,
    materialsDb,
    laborDb,
    cashDb,
    queueStore,
    upsertCalls,
    updateCalls,
    setConnected(val) {
      isConnected = val;
    },
    setActiveUser(uid) {
      activeUserId = uid;
    },
  };
}

test('Phase 3: CRUD for quantity_rate, lump_sum, Payment In/Out, historical dates, and null category', async () => {
  const h = createHarness();

  const cement = await h.siteAccountsService.createSiteAccountEntry({
    siteId: SITE_1,
    date: '2026-10-15',
    description: 'Cement',
    entryKind: 'material_purchase',
    entryMode: 'quantity_rate',
    quantity: 80,
    unit: 'Bags',
    rate: 320,
    supplierName: 'Sri Murugan Traders',
    paymentStatus: 'Paid',
  });
  assert.equal(cement.amount, 25600);
  assert.equal(cement.date, '2026-10-15');
  assert.equal(cement.category, null);
  assert.equal(cement.supplierName, 'Sri Murugan Traders');

  const paymentIn = await h.siteAccountsService.createSiteAccountEntry({
    siteId: SITE_1,
    date: '2026-10-01',
    description: 'Client Advance',
    entryKind: 'payment_in',
    entryMode: 'lump_sum',
    amount: 100000,
    paymentStatus: 'Paid',
  });
  assert.equal(paymentIn.cashImpact, 'in');
  assert.equal(paymentIn.costImpact, 0);

  const updated = await h.siteAccountsService.updateSiteAccountEntry(cement.sourceId, {
    quantity: 100,
    rate: 320,
  });
  assert.equal(updated.amount, 32000);
  assert.equal(updated.quantity, 100);
  assert.equal(updated.category, null);

  const list = await h.siteAccountsService.getSiteAccountEntries(SITE_1);
  assert.equal(list.length, 2);

  await h.siteAccountsService.deleteSiteAccountEntry(cement.sourceId);
  const afterDelete = await h.siteAccountsService.getSiteAccountEntries(SITE_1);
  assert.equal(afterDelete.length, 1);
});

test('Phase 3: financial summaries, payment deduplication, and read-only legacy integration', async () => {
  const h = createHarness({
    materials: [
      {
        id: 'mat-legacy-1',
        owner_id: OWNER_A,
        site_id: SITE_1,
        name: 'Legacy Steel',
        category: 'Steel',
        quantity: 10,
        unit: 'Tons',
        status: 'Available',
        used: 0,
        received: 10,
        unit_price: 5000,
        total_cost: 50000,
        supplier: 'ABC Steels',
        purchase_date: '2026-11-01',
        created_at: '2026-11-01T10:00:00.000Z',
        deleted_at: null,
      },
      {
        id: 'mat-other-site',
        owner_id: OWNER_A,
        site_id: SITE_2,
        name: 'Other Site Sand',
        quantity: 1,
        unit: 'Load',
        unit_price: 9000,
        total_cost: 9000,
        purchase_date: '2026-11-02',
        created_at: '2026-11-02T10:00:00.000Z',
        deleted_at: null,
      },
    ],
    labor: [
      {
        id: 'lab-1',
        owner_id: OWNER_A,
        site_id: SITE_1,
        work_date: '2026-11-02',
        mason_count: 2,
        mason_rate: 1200,
        men_helper_count: 2,
        men_helper_rate: 800,
      },
    ],
    cash: [
      {
        id: 'cash-in-1',
        owner_id: OWNER_A,
        site_id: SITE_1,
        transaction_type: 'INWARD',
        transaction_date: '2026-11-01',
        particulars: 'Owner Deposit',
        amount: 100000,
      },
      {
        id: 'cash-cement-1',
        owner_id: OWNER_A,
        site_id: SITE_1,
        transaction_type: 'OUTWARD',
        transaction_date: '2026-11-03',
        particulars: 'Cement Cash Paid',
        amount: 25600,
      },
    ],
  });

  await h.siteAccountsService.createSiteAccountEntry({
    siteId: SITE_1,
    date: '2026-11-03',
    description: 'Cement',
    entryKind: 'material_purchase',
    entryMode: 'quantity_rate',
    quantity: 80,
    unit: 'Bags',
    rate: 320,
    paymentStatus: 'Paid',
    linkedCashTransactionId: 'cash-cement-1',
  });

  await h.siteAccountsService.createSiteAccountEntry({
    siteId: SITE_1,
    date: '2026-11-04',
    description: 'Steel Part Payment',
    entryKind: 'supplier_payment',
    entryMode: 'lump_sum',
    amount: 20000,
    linkedMaterialId: 'mat-legacy-1',
  });

  await h.siteAccountsService.createSiteAccountEntry({
    siteId: SITE_1,
    date: '2026-11-05',
    description: 'Mason Advance',
    entryKind: 'labour_advance',
    entryMode: 'lump_sum',
    amount: 1500,
  });

  const ledger = await h.siteAccountsService.getSiteAccountLedger({ siteId: SITE_1 });
  assert.equal(ledger.summary.paymentIn, 100000);
  assert.equal(ledger.summary.paymentOut, 47100); // 25600 (cash-cement-1) + 20000 + 1500
  assert.equal(ledger.summary.balance, 52900);
  assert.equal(ledger.summary.projectCost.materials, 75600); // 50000 + 25600
  assert.equal(ledger.summary.projectCost.labourWages, 4000);
  assert.equal(ledger.summary.projectCost.total, 79600);
  assert.equal(ledger.summary.labour.netBalance, 2500);
  assert.equal(ledger.summary.excludedDuplicateCount, 2);

  // Chronological descending order & site-scoped
  assert.ok(ledger.entries.every((item) => item.siteId === SITE_1));
  assert.equal(ledger.entries[0].date, '2026-11-05');

  // Legacy records cannot be edited or deleted through Site Accounts service
  await assert.rejects(
    () => h.siteAccountsService.updateSiteAccountEntry('materials:mat-legacy-1', { description: 'Hack' }),
    /read-only/i
  );
  await assert.rejects(
    () => h.siteAccountsService.deleteSiteAccountEntry({ source: 'site_labor_daily', sourceId: 'lab-1' }),
    /read-only/i
  );
  await assert.rejects(
    () => h.siteAccountsService.deleteSiteAccountEntry('site_cash_transactions:cash-in-1'),
    /read-only/i
  );
});

test('Phase 3: rejects self-links, circular links, cross-site links, and duplicate source mappings', async () => {
  const h = createHarness({
    cash: [
      {
        id: 'cash-site2',
        owner_id: OWNER_A,
        site_id: SITE_2,
        transaction_type: 'OUTWARD',
        transaction_date: '2026-11-01',
        particulars: 'Other Site Cash',
        amount: 500,
      },
      {
        id: 'cash-site1',
        owner_id: OWNER_A,
        site_id: SITE_1,
        transaction_type: 'OUTWARD',
        transaction_date: '2026-11-01',
        particulars: 'Site 1 Cash',
        amount: 500,
      },
    ],
  });

  await assert.rejects(
    () =>
      h.siteAccountsService.createSiteAccountEntry({
        id: 'exp-self',
        siteId: SITE_1,
        date: '2026-11-01',
        description: 'Self Link',
        amount: 500,
        linkedExpenseId: 'exp-self',
      }),
    /cannot link to itself/i
  );

  await assert.rejects(
    () =>
      h.siteAccountsService.createSiteAccountEntry({
        siteId: SITE_1,
        date: '2026-11-01',
        description: 'Cross Site Link',
        amount: 500,
        linkedCashTransactionId: 'cash-site2',
      }),
    /same site/i
  );

  await h.siteAccountsService.createSiteAccountEntry({
    id: 'exp-a',
    siteId: SITE_1,
    date: '2026-11-01',
    description: 'Entry A',
    amount: 500,
    linkedCashTransactionId: 'cash-site1',
  });

  await assert.rejects(
    () =>
      h.siteAccountsService.createSiteAccountEntry({
        id: 'exp-b',
        siteId: SITE_1,
        date: '2026-11-02',
        description: 'Duplicate Cash Link',
        amount: 500,
        linkedCashTransactionId: 'cash-site1',
      }),
    /already linked/i
  );

  const b = await h.siteAccountsService.createSiteAccountEntry({
    id: 'exp-b',
    siteId: SITE_1,
    date: '2026-11-02',
    description: 'Entry B',
    amount: 500,
    linkedExpenseId: 'exp-a',
  });
  assert.equal(b.sourceId, 'exp-b');

  await assert.rejects(
    () =>
      h.siteAccountsService.updateSiteAccountEntry('exp-a', {
        linkedExpenseId: 'exp-b',
      }),
    /circular/i
  );
});

test('Phase 3: offline retry safety, idempotency, and owner/site isolation', async () => {
  const h = createHarness({ isConnected: false });

  const fixedId = '44444444-4444-4444-8444-444444444444';
  const created = await h.siteAccountsService.createSiteAccountEntry({
    id: fixedId,
    siteId: SITE_1,
    date: '2026-11-10',
    description: 'Offline JCB',
    entryKind: 'expense',
    entryMode: 'lump_sum',
    amount: 5000,
  });
  assert.equal(created.sourceId, fixedId);
  assert.equal(created.cashImpact, 'out');
  assert.equal(created.cashAmount, 5000);
  assert.equal(created.costImpact, 5000);

  // Retry with same ID while offline should NOT enqueue duplicate operation
  await h.siteAccountsService.createSiteAccountEntry({
    id: fixedId,
    siteId: SITE_1,
    date: '2026-11-10',
    description: 'Offline JCB',
    entryKind: 'expense',
    entryMode: 'lump_sum',
    amount: 5000,
  });
  const queued = h.queueStore.get(OWNER_A) || [];
  assert.equal(queued.length, 1);
  assert.equal(queued[0].payload.category, null);
  assert.equal(queued[0].payload.entry_kind, 'expense');
  assert.equal(queued[0].payload.entry_mode, 'lump_sum');

  // Offline ledger includes the optimistic offline entry as cash outflow and project expense
  const offlineLedger = await h.siteAccountsService.getSiteAccountLedger({ siteId: SITE_1 });
  assert.equal(offlineLedger.entries.length, 1);
  assert.equal(offlineLedger.summary.paymentOut, 5000);
  assert.equal(offlineLedger.summary.projectCost.expenses, 5000);
  assert.equal(offlineLedger.summary.balance, -5000);

  // Owner B cannot mutate Owner A's queued or remote entries
  h.setConnected(true);
  h.setActiveUser(OWNER_B);
  const ownerAEntries = await h.siteAccountsService.getSiteAccountEntries(SITE_1, OWNER_A);
  assert.equal(ownerAEntries.length, 0);
});
