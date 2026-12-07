'use strict';

/**
 * Stage 7.5 – Server-Side Filtered Pagination & Financial Accuracy Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTs(relPath, dependencies = {}) {
  const source = readSrc(relPath);
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function createQuerySpy(rows = []) {
  const calls = [];
  const builder = {
    select(cols) { calls.push(['select', cols]); return builder; },
    is(col, val) { calls.push(['is', col, val]); return builder; },
    eq(col, val) { calls.push(['eq', col, val]); return builder; },
    not(col, op, val) { calls.push(['not', col, op, val]); return builder; },
    gte(col, val) { calls.push(['gte', col, val]); return builder; },
    lte(col, val) { calls.push(['lte', col, val]); return builder; },
    ilike(col, val) { calls.push(['ilike', col, val]); return builder; },
    or(expr) { calls.push(['or', expr]); return builder; },
    order(col, opts) { calls.push(['order', col, opts]); return builder; },
    limit(n) { calls.push(['limit', n]); return builder; },
    then(resolve) {
      return Promise.resolve({ data: rows, error: null }).then(resolve);
    },
  };
  return { builder, calls };
}

test('Stage 7.5 [Pagination]: getSitesPage applies statusFilter, searchQuery, cursor, and default limit=20 server-side', async () => {
  const { builder, calls } = createQuerySpy([]);
  const { getSitesPage } = loadTs('src/services/sites.ts', {
    '@/lib/errorHandler': { parseAppError: (e) => ({ message: String(e) }) },
    '@/lib/finance': { formatCurrency: (n) => `₹${n}` },
    '@/lib/supabase': {
      supabase: {
        from(table) {
          assert.equal(table, 'sites');
          return builder;
        },
      },
    },
    '@/lib/dataSync': { dataSync: { notify() {}, invalidate() {} } },
    '@/lib/requestCache': {
      bumpMutationEpoch() {},
      fetchAllSupabasePages: async () => [],
      getMutationEpoch: () => 0,
      getWithShortTtl: async (_u, _k, _t, fn) => fn(),
      invalidateRequestCache() {},
    },
    '@/lib/searchFilter': {
      buildPostgrestIlikeOrFilter: (cols, q) => (q ? `${cols[0]}.ilike.%${q}%` : ''),
    },
    '@/lib/dateUtils': { parseStrictDateInput: (d) => d },
    './offlineStorage': { offlineStorage: {} },
    './offlineQueue': { offlineQueue: {}, generateUUID: () => 'uuid' },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
  });

  const res = await getSitesPage({
    statusFilter: 'Active',
    searchQuery: 'Tower',
    cursorCreatedAt: '2026-12-01T00:00:00Z',
    cursorId: 'site-1',
  });

  assert.equal(res.hasMore, false);
  assert.ok(calls.some((c) => c[0] === 'limit' && c[1] === 21));
  assert.ok(calls.some((c) => c[0] === 'not' && c[1] === 'status'));
  assert.ok(calls.some((c) => c[0] === 'or' && String(c[1]).includes('Tower')));
  assert.ok(calls.some((c) => c[0] === 'or' && String(c[1]).includes('created_at.lt.2026-12-01T00:00:00Z')));
});

test('Stage 7.5 [Pagination]: getExpensesPage applies category, paymentStatus, date range, and searchQuery server-side with default limit=20', async () => {
  const { builder, calls } = createQuerySpy([]);
  const { getExpensesPage } = loadTs('src/services/expenses.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: null } }) },
        from(table) {
          assert.equal(table, 'expenses');
          return builder;
        },
      },
    },
    './sites': { formatDatabaseError: (e, fb) => fb || String(e) },
    '@/lib/dataSync': { dataSync: { notify() {}, invalidate() {} } },
    '@/lib/requestCache': {
      bumpMutationEpoch() {},
      fetchAllSupabasePages: async () => [],
      getMutationEpoch: () => 0,
      getWithShortTtl: async (_u, _k, _t, fn) => fn(),
      invalidateRequestCache() {},
    },
    '@/lib/searchFilter': {
      buildPostgrestIlikeOrFilter: (cols, q) => (q ? `${cols[0]}.ilike.%${q}%` : ''),
    },
    './notifications': { createNotification: async () => {} },
    './offlineStorage': { offlineStorage: {} },
    './offlineQueue': { offlineQueue: {}, generateUUID: () => 'uuid' },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/lib/constants/expenses': {
      normalizeExpenseCategory: (c) => c,
      toLegacyExpenseCategory: (c) => c,
    },
  });

  const res = await getExpensesPage({
    siteId: 'site-1',
    category: 'Fuel',
    paymentStatus: 'Pending',
    fromDate: '2026-12-01',
    toDate: '2026-12-07',
    searchQuery: 'Diesel',
  });

  assert.equal(res.hasMore, false);
  assert.ok(calls.some((c) => c[0] === 'limit' && c[1] === 21));
  assert.ok(calls.some((c) => c[0] === 'eq' && c[1] === 'category' && c[2] === 'Fuel'));
  assert.ok(calls.some((c) => c[0] === 'eq' && c[1] === 'payment_status' && c[2] === 'Pending'));
  assert.ok(calls.some((c) => c[0] === 'gte' && c[1] === 'expense_date' && c[2] === '2026-12-01'));
  assert.ok(calls.some((c) => c[0] === 'lte' && c[1] === 'expense_date' && c[2] === '2026-12-07'));
  assert.ok(calls.some((c) => c[0] === 'or' && String(c[1]).includes('Diesel')));
});

test('Stage 7.5 [Pagination]: SiteDetailsScreen uses pageSize=10 pagination while preserving full server-side budget and stock totals', () => {
  const siteDetailsSrc = readSrc('src/app/(app)/sites/[id].tsx');
  assert.match(siteDetailsSrc, /useMaterials\(id,\s*\{[\s\S]*paginated:\s*true,\s*pageSize:\s*10/);
  assert.match(siteDetailsSrc, /useExpenses\(id,\s*\{\s*paginated:\s*true,\s*pageSize:\s*10\s*\}\)/);
  assert.match(siteDetailsSrc, /useCashBook\(\s*id,\s*undefined,\s*\{\s*paginated:\s*true,\s*pageSize:\s*10\s*\}/);
  assert.match(siteDetailsSrc, /getSiteStockSummaryServer\(id\)/);
  assert.match(siteDetailsSrc, /materialsPaginated:\s*true/);

  const siteBudgetSrc = readSrc('src/hooks/useSiteBudget.ts');
  assert.match(siteBudgetSrc, /getSiteMaterialsTotalCost\(siteId\)/);
  assert.match(siteBudgetSrc, /expenseTotalOverride/);

  const matTabSrc = readSrc('src/components/sites/details/SiteMaterialsTab.tsx');
  assert.match(matTabSrc, /onLoadMoreMaterials/);
  assert.match(matTabSrc, /Load More Purchases/);
});

test('Stage 7.5 [Pagination]: Reports screen paginates rendered detailed stock list while keeping complete exports', () => {
  const reportsSrc = readSrc('src/app/(app)/reports.tsx');
  assert.match(reportsSrc, /materialVisibleCount/);
  assert.match(reportsSrc, /materialStock\.slice\(0,\s*materialVisibleCount\)/);
  assert.match(reportsSrc, /Show More/);
});
