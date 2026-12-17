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
      if (!name.startsWith('@/') && !name.startsWith('.')) {
        return require(name);
      }
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '99999999-9999-4999-8999-999999999999';
const SITE_A1 = '22222222-2222-4222-8222-222222222222';
const SITE_A2 = '33333333-3333-4333-8333-333333333333';
const SITE_B1 = '44444444-4444-4444-8444-444444444444';

function createServiceHarness(options = {}) {
  let activeUserId = options.activeUserId ?? OWNER_A;
  let isConnected = options.isConnected ?? true;
  const storageMap = new Map();
  const queryLog = [];
  const expensesRows = options.expenses ?? [];
  const materialsRows = options.materials ?? [];
  const sitesRows = options.sites ?? [];

  const requestCache = loadTs('src/lib/requestCache.ts');
  const expenseSuggestionsLib = loadTs('src/lib/expenseSuggestions.ts');

  const offlineStorage = {
    async get(userId, key) {
      const k = `${userId}::${key}`;
      return storageMap.get(k) ?? null;
    },
    async set(userId, key, data) {
      const k = `${userId}::${key}`;
      storageMap.set(k, {
        data,
        cachedAt: new Date().toISOString(),
        ownerId: userId,
      });
    },
    async remove(userId, key) {
      storageMap.delete(`${userId}::${key}`);
    },
  };

  const networkStatus = {
    getNetworkState() {
      return { isConnected, status: isConnected ? 'connected' : 'disconnected' };
    },
  };

  function makeQuery(table) {
    const state = {
      table,
      selectCols: '',
      eqFilters: [],
      isNullCols: [],
      ilikeFilters: [],
      limitVal: null,
    };
    const builder = {
      select(cols) {
        state.selectCols = cols;
        return builder;
      },
      eq(col, val) {
        state.eqFilters.push({ col, val });
        return builder;
      },
      is(col, val) {
        state.isNullCols.push({ col, val });
        return builder;
      },
      ilike(col, pattern) {
        state.ilikeFilters.push({ col, pattern });
        return builder;
      },
      order() {
        return builder;
      },
      limit(n) {
        state.limitVal = n;
        return builder;
      },
      then(resolve, reject) {
        try {
          queryLog.push({ ...state });
          const source = state.table === 'expenses' ? expensesRows : materialsRows;
          const activeSiteSet = new Set(sitesRows.filter((s) => !s.deleted_at).map((s) => s.id));
          let filtered = source.filter((r) => !r.deleted_at && activeSiteSet.has(r.site_id));

          for (const f of state.eqFilters) {
            filtered = filtered.filter((r) => r[f.col] === f.val);
          }
          for (const f of state.ilikeFilters) {
            const needle = f.pattern.replace(/%/g, '').toLowerCase();
            filtered = filtered.filter((r) =>
              String(r[f.col] ?? '').toLowerCase().includes(needle),
            );
          }
          if (state.limitVal != null) {
            filtered = filtered.slice(0, state.limitVal);
          }
          resolve({ data: filtered, error: null });
        } catch (err) {
          reject(err);
        }
      },
    };
    return builder;
  }

  const supabase = {
    auth: {
      async getSession() {
        return {
          data: {
            session: activeUserId ? { user: { id: activeUserId } } : null,
          },
        };
      },
    },
    from(table) {
      return makeQuery(table);
    },
  };

  const service = loadTs('src/services/expenseSuggestions.ts', {
    '@/lib/supabase': { supabase },
    '@/lib/requestCache': requestCache,
    '@/services/offlineStorage': { offlineStorage },
    '@/services/networkStatus': { networkStatus },
    '@/lib/expenseSuggestions': expenseSuggestionsLib,
    '@/types/database': {},
  });

  return {
    service,
    expenseSuggestionsLib,
    requestCache,
    offlineStorage,
    queryLog,
    setConnected(v) {
      isConnected = v;
    },
    setActiveUser(uid) {
      activeUserId = uid;
    },
  };
}

test('Phase 5: deduplicates by normalized whitespace/case while preserving original saved wording', () => {
  const lib = loadTs('src/lib/expenseSuggestions.ts');

  const index = lib.buildSuggestionIndexFromRows({
    expenses: [
      {
        title: '  earth   work   jcb ',
        vendor: 'sri   lakshmi traders',
        site_id: SITE_A1,
        expense_date: '2026-12-01',
      },
      {
        title: 'Earth Work JCB',
        vendor: 'Sri Lakshmi Traders',
        site_id: SITE_A1,
        expense_date: '2026-12-10',
      },
      {
        title: 'Cement',
        vendor: 'UltraTech Depot',
        site_id: SITE_A1,
        expense_date: '2026-12-05',
      },
    ],
    materials: [
      {
        name: 'River Sand',
        supplier: 'Sri Lakshmi Traders',
        site_id: SITE_A2,
        purchase_date: '2026-12-08',
      },
    ],
  });

  assert.equal(index.descriptions.length, 3);
  const jcb = index.descriptions.find((d) => d.key === 'earth work jcb');
  assert.ok(jcb);
  assert.equal(jcb.value, 'Earth Work JCB');
  assert.equal(jcb.count, 2);

  assert.equal(index.suppliers.length, 2);
  const lakshmi = index.suppliers.find((s) => s.key === 'sri lakshmi traders');
  assert.ok(lakshmi);
  assert.equal(lakshmi.value, 'Sri Lakshmi Traders');
  assert.equal(lakshmi.count, 3);
  assert.deepEqual(lakshmi.siteIds.sort(), [SITE_A1, SITE_A2].sort());
});

test('Phase 5: ranks prefix matches before partial matches, prioritizes current site and frequency/recency, and limits visible items', () => {
  const lib = loadTs('src/lib/expenseSuggestions.ts');

  const index = lib.buildSuggestionIndexFromRows({
    expenses: [
      { title: 'White Cement', site_id: SITE_A1, expense_date: '2026-12-12' },
      { title: 'Cement', site_id: SITE_A2, expense_date: '2026-12-11' },
      { title: 'Cement Mortar', site_id: SITE_A1, expense_date: '2026-12-09' },
      { title: 'Cement Blocks', site_id: SITE_A1, expense_date: '2026-12-10' },
      { title: 'Cement Blocks', site_id: SITE_A1, expense_date: '2026-12-11' },
      { title: 'Cement Paint', site_id: SITE_A1, expense_date: '2026-12-08' },
      { title: 'Cement Plaster', site_id: SITE_A1, expense_date: '2026-12-07' },
      { title: 'Cement Pipe', site_id: SITE_A1, expense_date: '2026-12-06' },
      { title: 'Cement Primer', site_id: SITE_A1, expense_date: '2026-12-05' },
    ],
  });

  const ranked = lib.rankSuggestions(index.descriptions, 'cem', SITE_A1, 6);
  assert.equal(ranked.length, 6);
  // Prefix matches on current site come first, with most frequent ('Cement Blocks', count=2) at top
  assert.equal(ranked[0].value, 'Cement Blocks');
  assert.equal(ranked[0].matchType, 'prefix');
  assert.equal(ranked[0].isCurrentSite, true);

  // 'White Cement' is a partial match, so it must rank after prefix matches (even from other sites)
  const partialCheck = lib.rankSuggestions(index.descriptions, 'cem', SITE_A1, 10);
  const whiteCementIdx = partialCheck.findIndex((r) => r.value === 'White Cement');
  const cementOtherSiteIdx = partialCheck.findIndex((r) => r.value === 'Cement');
  assert.ok(cementOtherSiteIdx >= 0 && whiteCementIdx > cementOtherSiteIdx);
});

test('Phase 5: newly saved custom descriptions & suppliers appear immediately in subsequent suggestions', async () => {
  const harness = createServiceHarness({
    sites: [{ id: SITE_A1, owner_id: OWNER_A, deleted_at: null }],
    expenses: [
      { id: 'e1', owner_id: OWNER_A, site_id: SITE_A1, title: 'Brick', vendor: 'Balaji Bricks', expense_date: '2026-12-01' },
    ],
  });

  const initial = await harness.service.loadAccountSuggestionIndex({ userId: OWNER_A });
  assert.equal(initial.index.descriptions.length, 1);

  const updated = await harness.service.recordSavedExpenseSuggestions({
    userId: OWNER_A,
    siteId: SITE_A1,
    description: 'Borewell Motor Repair',
    supplierName: 'Kaveri Electricals',
    date: '2026-12-17',
  });

  const descMatches = harness.expenseSuggestionsLib.rankSuggestions(
    updated.descriptions,
    'bore',
    SITE_A1,
  );
  assert.equal(descMatches.length, 1);
  assert.equal(descMatches[0].value, 'Borewell Motor Repair');

  const supMatches = harness.expenseSuggestionsLib.rankSuggestions(
    updated.suppliers,
    'kav',
    SITE_A1,
  );
  assert.equal(supMatches.length, 1);
  assert.equal(supMatches[0].value, 'Kaveri Electricals');

  // Even when offline immediately after, subsequent load returns the newly saved entries
  harness.setConnected(false);
  const offlineAfterSave = await harness.service.loadAccountSuggestionIndex({ userId: OWNER_A });
  assert.ok(offlineAfterSave.index.descriptions.some((d) => d.value === 'Borewell Motor Repair'));
  assert.ok(offlineAfterSave.index.suppliers.some((s) => s.value === 'Kaveri Electricals'));
});

test('Phase 5: enforces cross-owner isolation, cross-site reuse, bounded queries, and offline cache fallback', async () => {
  const harness = createServiceHarness({
    sites: [
      { id: SITE_A1, owner_id: OWNER_A, deleted_at: null },
      { id: SITE_A2, owner_id: OWNER_A, deleted_at: null },
      { id: SITE_B1, owner_id: OWNER_B, deleted_at: null },
    ],
    expenses: [
      { id: 'ea1', owner_id: OWNER_A, site_id: SITE_A1, title: 'Owner A Site 1 JCB', vendor: 'Owner A Vendor 1', expense_date: '2026-12-10' },
      { id: 'ea2', owner_id: OWNER_A, site_id: SITE_A2, title: 'Owner A Site 2 Crane', vendor: 'Owner A Vendor 2', expense_date: '2026-12-11' },
      { id: 'eb1', owner_id: OWNER_B, site_id: SITE_B1, title: 'Owner B Secret Expense', vendor: 'Owner B Secret Vendor', expense_date: '2026-12-12' },
    ],
    materials: [
      { id: 'ma1', owner_id: OWNER_A, site_id: SITE_A2, name: 'TMT Steel 12mm', supplier: 'Apex Steel', purchase_date: '2026-12-09' },
      { id: 'mb1', owner_id: OWNER_B, site_id: SITE_B1, name: 'Owner B Secret Material', supplier: 'Secret Steel', purchase_date: '2026-12-09' },
    ],
  });

  // Owner A loads bounded queries and sees both Site A1 & Site A2 + Material descriptions, never Owner B
  const resA = await harness.service.loadAccountSuggestionIndex({ userId: OWNER_A });
  assert.equal(resA.isCached, false);
  const descValuesA = resA.index.descriptions.map((d) => d.value);
  assert.ok(descValuesA.includes('Owner A Site 1 JCB'));
  assert.ok(descValuesA.includes('Owner A Site 2 Crane'));
  assert.ok(descValuesA.includes('TMT Steel 12mm'));
  assert.ok(!descValuesA.some((v) => v.includes('Owner B')));

  // Verify queries are bounded (limit 200 / 150) and owner-scoped
  assert.equal(harness.queryLog.length, 2);
  assert.equal(harness.queryLog[0].limitVal, 200);
  assert.equal(harness.queryLog[1].limitVal, 150);
  assert.ok(harness.queryLog.every((q) => q.eqFilters.some((f) => f.col === 'owner_id' && f.val === OWNER_A)));

  // Mismatched userId is rejected fail-closed
  const mismatched = await harness.service.loadAccountSuggestionIndex({ userId: OWNER_B });
  assert.equal(mismatched.index.descriptions.length, 0);

  // Switch session to Owner B offline: Owner B must NOT see Owner A's cached suggestions
  harness.setActiveUser(OWNER_B);
  harness.setConnected(false);
  const offlineB = await harness.service.loadAccountSuggestionIndex({ userId: OWNER_B });
  assert.equal(offlineB.index.descriptions.length, 0);

  // Switch back to Owner A offline: Owner A gets their cached suggestions
  harness.setActiveUser(OWNER_A);
  const offlineA = await harness.service.loadAccountSuggestionIndex({ userId: OWNER_A });
  assert.equal(offlineA.isCached, true);
  assert.ok(offlineA.index.descriptions.some((d) => d.value === 'Owner A Site 1 JCB'));
});

test('Phase 5: SiteQuickExpenseModal integrates AutocompleteField and selection populates only the target field', () => {
  const formSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteQuickExpenseModal.tsx'),
    'utf8',
  );
  const autocompleteSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/ui/AutocompleteField.tsx'),
    'utf8',
  );

  assert.match(formSrc, /useExpenseSuggestions/);
  assert.match(formSrc, /<AutocompleteField/);
  assert.match(formSrc, /onSelectSuggestion=\{\(selected\)\s*=>\s*\{\s*setDescription\(selected\)/);
  assert.match(formSrc, /onSelectSuggestion=\{\(selected\)\s*=>\s*\{\s*setSupplierName\(selected\)/);
  assert.match(formSrc, /recordSavedEntry\(/);

  assert.match(autocompleteSrc, /Loading suggestions\.\.\./);
  assert.match(autocompleteSrc, /No offline match|No matching history/);
  assert.match(autocompleteSrc, /onPressIn/);
});
