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

/**
 * Simulates PostgREST's `.or(...)` quoted value parser (`pQuotedValue`),
 * `ilike` `*` -> `%` translation, and PostgreSQL `ILIKE` matching (`\` escape).
 */
function simulatePostgrestIlikeMatch(orExpr, rowValue) {
  const firstCond = orExpr.split(/,(?=[a-z_]+\.ilike\.)/)[0];
  const quoted = firstCond.slice(firstCond.indexOf('.ilike.') + '.ilike.'.length);
  assert.ok(quoted.startsWith('"') && quoted.endsWith('"'), `Expected quoted pattern, got: ${quoted}`);
  const inner = quoted.slice(1, -1);

  // PostgREST pQuotedValue: \c -> c for any char
  let afterPQuoted = '';
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      afterPQuoted += inner[i + 1];
      i += 1;
    } else {
      afterPQuoted += inner[i];
    }
  }

  // PostgREST starToPercent: unescaped * -> %, \* -> *
  let pgPattern = '';
  for (let i = 0; i < afterPQuoted.length; i++) {
    if (afterPQuoted[i] === '\\' && i + 1 < afterPQuoted.length) {
      if (afterPQuoted[i + 1] === '*') {
        pgPattern += '*';
      } else {
        pgPattern += '\\' + afterPQuoted[i + 1];
      }
      i += 1;
    } else if (afterPQuoted[i] === '*') {
      pgPattern += '%';
    } else {
      pgPattern += afterPQuoted[i];
    }
  }

  // PostgreSQL ILIKE with '\' escape
  let regexStr = '^';
  for (let i = 0; i < pgPattern.length; i++) {
    const ch = pgPattern[i];
    if (ch === '\\') {
      assert.ok(i + 1 < pgPattern.length, 'SQL LIKE pattern must not end with escape character');
      const next = pgPattern[i + 1];
      regexStr += next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 1;
    } else if (ch === '%') {
      regexStr += '.*';
    } else if (ch === '_') {
      regexStr += '.';
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  regexStr += '$';
  return new RegExp(regexStr, 'is').test(rowValue);
}

// ============================================================================
// Phase 3.2 Fix 1: Smart Search Literal Wildcard Handling
// ============================================================================
test('Phase 3.2 Fix 1: literal %, %%, _, __, *, \\, quotes, parens, commas, and Unicode match literally', () => {
  const { buildPostgrestIlikeOrFilter } = loadTsModule('src/lib/searchFilter.ts');

  const records = [
    'UltraTech Cement 50kg',
    'Discount 100% Pure',
    'Double %% Marker',
    'Grade_43 OPC',
    'Double __ Marker',
    'Star * Bolt',
    'Backslash \\ Path',
    'Quote "OPC" (50kg), Grade',
    'सिमेंट ५० किलो',
  ];

  const matchFor = (q) => {
    const expr = buildPostgrestIlikeOrFilter(['name'], q);
    assert.ok(expr);
    return records.filter((r) => simulatePostgrestIlikeMatch(expr, r));
  };

  assert.deepEqual(matchFor('%%'), ['Double %% Marker']);
  assert.deepEqual(matchFor('%'), ['Discount 100% Pure', 'Double %% Marker']);
  assert.deepEqual(matchFor('__'), ['Double __ Marker']);
  assert.deepEqual(matchFor('_'), ['Grade_43 OPC', 'Double __ Marker']);
  assert.deepEqual(matchFor('*'), ['Star * Bolt']);
  assert.deepEqual(matchFor('\\'), ['Backslash \\ Path']);
  assert.deepEqual(matchFor('"OPC" (50kg),'), ['Quote "OPC" (50kg), Grade']);
  assert.deepEqual(matchFor('ultratech'), ['UltraTech Cement 50kg']);
  assert.deepEqual(matchFor('सिमेंट'), ['सिमेंट ५० किलो']);
  assert.deepEqual(matchFor('NON_EXISTENT_999'), []);
});

// ============================================================================
// Phase 3.2 Fix 2: Expenses Soft-Deleted Site Consistency
// ============================================================================
test('Phase 3.2 Fix 2: getExpensesWithCache excludes soft-deleted sites online and offline, preserves completed sites', async () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const SITE_ACTIVE = '33333333-3333-4333-8333-333333333333';
  const SITE_COMPLETED = '44444444-4444-4444-8444-444444444444';
  const SITE_DELETED = '55555555-5555-4555-8555-555555555555';

  let isConnected = true;
  const cacheStore = new Map();
  const capturedSelects = [];
  const capturedIsFilters = [];

  const allDbExpenses = [
    { id: 'e1', owner_id: USER_A, site_id: SITE_ACTIVE, title: 'Sand', amount: 3800, category: 'Materials', expense_date: '2026-12-01', payment_status: 'Paid', deleted_at: null, sites: { name: 'Active Site', deleted_at: null } },
    { id: 'e2', owner_id: USER_A, site_id: SITE_COMPLETED, title: 'Paint', amount: 2000, category: 'Materials', expense_date: '2026-12-01', payment_status: 'Pending', deleted_at: null, sites: { name: 'Completed Site', deleted_at: null } },
    { id: 'e3', owner_id: USER_A, site_id: SITE_DELETED, title: 'Deleted Site Expense', amount: 1500, category: 'Transport', expense_date: '2026-12-01', payment_status: 'Paid', deleted_at: null, sites: { name: 'Deleted Site', deleted_at: '2026-12-02T00:00:00Z' } },
  ];

  const expensesService = loadTsModule('src/services/expenses.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
        from: (table) => {
          const filters = [];
          const builder = {
            select: (sel) => {
              capturedSelects.push({ table, sel });
              return builder;
            },
            is: (col, val) => {
              filters.push([col, val]);
              capturedIsFilters.push([col, val]);
              return builder;
            },
            eq: (col, val) => {
              filters.push([col, val]);
              return builder;
            },
            order: () => builder,
            then: (resolve) => {
              const filtered = allDbExpenses.filter((row) => {
                if (filters.some(([c, v]) => c === 'sites.deleted_at' && v === null)) {
                  if (row.sites?.deleted_at !== null) return false;
                }
                if (filters.some(([c, v]) => c === 'deleted_at' && v === null)) {
                  if (row.deleted_at !== null) return false;
                }
                return true;
              });
              return resolve({ data: filtered, error: null });
            },
          };
          return builder;
        },
      },
    },
    './sites': { formatDatabaseError: (e, f) => e?.message || f },
    './offlineStorage': {
      offlineStorage: {
        get: async (uid, key) => cacheStore.get(`${uid}:${key}`) || null,
        set: async (uid, key, data) => {
          cacheStore.set(`${uid}:${key}`, { data, cachedAt: '2026-12-03T00:00:00Z' });
        },
        remove: async (uid, key) => {
          cacheStore.delete(`${uid}:${key}`);
        },
      },
    },
    './offlineQueue': { offlineQueue: { enqueue: async () => {} }, generateUUID: () => 'uuid-1' },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected }) } },
    './notifications': { createNotification: async () => {} },
  });

  const onlineRes = await expensesService.getExpensesWithCache(undefined, USER_A);
  assert.ok(capturedSelects.some((s) => s.sel.includes('sites!inner')));
  assert.ok(capturedIsFilters.some(([c, v]) => c === 'sites.deleted_at' && v === null));
  const onlineTotal = onlineRes.data.reduce((s, e) => s + e.amount, 0);
  assert.equal(onlineTotal, 5800);
  assert.equal(onlineRes.data.some((e) => e.site_id === SITE_DELETED), false);

  // Offline cache fallback when stale cache still had deleted site's expense
  isConnected = false;
  cacheStore.set(`${USER_A}:expenses_all`, {
    data: allDbExpenses,
    cachedAt: '2026-12-03T00:00:00Z',
  });
  cacheStore.set(`${USER_A}:sites_list`, {
    data: [
      { id: SITE_ACTIVE, deleted_at: null, status: 'In Progress' },
      { id: SITE_COMPLETED, deleted_at: null, status: 'Completed' },
    ],
    cachedAt: '2026-12-03T00:00:00Z',
  });

  const offlineRes = await expensesService.getExpensesWithCache(undefined, USER_A);
  assert.equal(offlineRes.isCached, true);
  assert.equal(offlineRes.data.reduce((s, e) => s + e.amount, 0), 5800);
  assert.equal(offlineRes.data.some((e) => e.site_id === SITE_DELETED), false);
});

test('Phase 3.2 Fix 2: dataSync invalidates expenses on site delete and expenses screen filters by active sites', () => {
  const { dataSync } = loadTsModule('src/lib/dataSync.ts');
  let invalidated = false;
  const unsub = dataSync.subscribe('expenses', (ev) => {
    if (ev.action === 'invalidate') invalidated = true;
  });

  dataSync.notify({ entity: 'sites', action: 'delete', payload: { id: 'site-deleted-1' } });
  assert.equal(invalidated, true);
  assert.equal(dataSync.isStale('expenses'), true);
  unsub();

  const expensesScreenSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(app)/expenses/index.tsx'),
    'utf8'
  );
  assert.match(expensesScreenSrc, /activeSiteIds\.has\(e\.site_id\)/);
  assert.match(expensesScreenSrc, /effectiveSelectedSiteId/);
});
