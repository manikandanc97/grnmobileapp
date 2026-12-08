// Consolidated feature test suite: paginationAndUiConsistency.test.cjs

// --- Section from stage75Pagination.test.cjs ---
(() => {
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
  const matSharedSrc = readSrc('src/components/materials/MaterialsModuleContent.tsx');
  assert.match(matTabSrc, /onLoadMoreMaterials/);
  assert.match(matSharedSrc, /Load More Purchases/);
});

test('Stage 7.5 [Pagination]: Reports screen paginates rendered detailed stock list while keeping complete exports', () => {
  const reportsSrc = readSrc('src/app/(app)/reports.tsx');
  assert.match(reportsSrc, /materialVisibleCount/);
  assert.match(reportsSrc, /materialStock\.slice\(0,\s*materialVisibleCount\)/);
  assert.match(reportsSrc, /Show More/);
});
})();

// --- Section from stage761UiConsistency.test.cjs ---
(() => {
'use strict';

/**
 * Stage 7.6.1 – UI Consistency, Global Sync State, Shared Tabs & Button System Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Stage 7.6.1 [Sync]: OfflineSyncProvider is mounted at root and guards hydration, account switch & stale async responses', () => {
  const rootLayout = readSrc('src/app/_layout.tsx');
  assert.ok(rootLayout.includes('OfflineSyncProvider'), 'RootLayout must mount OfflineSyncProvider');

  const provider = readSrc('src/providers/OfflineSyncProvider.tsx');
  assert.ok(provider.includes('refreshSeqRef'), 'OfflineSyncProvider must guard against stale async responses');
  assert.ok(provider.includes('activeUserIdRef'), 'OfflineSyncProvider must track active userId across async calls');
  assert.ok(provider.includes('hydratedUserId === userId'), 'OfflineSyncProvider must bind hydration to current userId');
  assert.ok(provider.includes('authRequiredUserId === userId'), 'OfflineSyncProvider must scope authRequired to current userId');

  const hook = readSrc('src/hooks/useOfflineSync.ts');
  assert.ok(hook.includes('OfflineSyncContext'), 'useOfflineSync must consume global OfflineSyncContext');
});

test('Stage 7.6.1 [Sync]: OfflineIndicator does not flash failed-sync banner before hydration or while syncing', () => {
  const indicator = readSrc('src/components/ui/OfflineIndicator.tsx');
  assert.ok(indicator.includes('hydrated &&'), 'OfflineIndicator must gate sync alerts on hydrated');
  assert.ok(indicator.includes('else if (isSyncing)'), 'OfflineIndicator must prioritize isSyncing over stale failedCount');
  assert.ok(indicator.includes('Typography.buttonCompact'), 'OfflineIndicator action button must use Typography.buttonCompact');
});

test('Stage 7.6.1 [Sync]: Screens render OfflineIndicator without isCached-only gating', () => {
  const screens = [
    'src/app/(app)/index.tsx',
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/sites/[id].tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/labor/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/cash-book/index.tsx',
  ];
  for (const rel of screens) {
    const src = readSrc(rel);
    assert.ok(src.includes('<OfflineIndicator'), `${rel} must render OfflineIndicator`);
    assert.ok(!/\{(?:form\.)?isCached\s*&&\s*<OfflineIndicator/.test(src), `${rel} must not hide genuine sync alerts behind isCached`);
  }
});

test('Stage 7.6.1 [Tabs]: Shared AppTabs component is used across all horizontal tab screens', () => {
  const appTabs = readSrc('src/components/ui/AppTabs.tsx');
  assert.ok(appTabs.includes('accessibilityRole="tablist"'), 'AppTabs must expose tablist role');
  assert.ok(appTabs.includes('accessibilityRole="tab"'), 'AppTabs must expose tab role');
  assert.ok(appTabs.includes('TabTokens.minHeight'), 'AppTabs must enforce TabTokens.minHeight');
  assert.ok(appTabs.includes("variant === 'scrollable'"), 'AppTabs must support scrollable variant');

  const tabConsumers = [
    'src/app/(app)/sites/[id].tsx',
    'src/components/materials/MaterialsModuleContent.tsx',
    'src/components/labor/LabourTopControls.tsx',
    'src/components/sites/details/SiteLabourModal.tsx',
    'src/app/(app)/cash-book/index.tsx',
    'src/app/(app)/reports.tsx',
    'src/app/(app)/search.tsx',
    'src/app/(app)/more/notifications.tsx',
  ];
  for (const rel of tabConsumers) {
    const src = readSrc(rel);
    assert.ok(src.includes('<AppTabs'), `${rel} must use shared AppTabs component`);
  }
});

test('Stage 7.6.1 [Buttons]: Design tokens, AppButton, Auth buttons, and Dialogs use unified button typography and 48dp touch targets', () => {
  const theme = readSrc('src/constants/theme.ts');
  assert.ok(theme.includes('min: 48'), 'TouchTargets.min must be 48dp');
  assert.ok(theme.includes("button: { fontSize: 14, lineHeight: 20, fontWeight: '600'"), 'Typography.button must be 14sp / 600');
  assert.ok(theme.includes("buttonCompact: { fontSize: 13, lineHeight: 18, fontWeight: '600'"), 'Typography.buttonCompact must be 13sp / 600');

  const btn = readSrc('src/components/ui/Button.tsx');
  assert.ok(btn.includes('export function AppButton'), 'Button.tsx must export AppButton');
  assert.ok(btn.includes('export const Button = AppButton'), 'Button.tsx must preserve Button alias');
  assert.ok(btn.includes('ButtonTokens.standardHeight'), 'AppButton must use ButtonTokens.standardHeight');
  assert.ok(btn.includes('COMPACT_HIT_SLOP'), 'Compact AppButton must preserve >=48dp touch target via hitSlop');

  for (const rel of [
    'src/components/auth/PrimaryButton.tsx',
    'src/components/auth/GoogleButton.tsx',
    'src/components/actions/ConfirmDeleteDialog.tsx',
    'src/components/auth/SignOutConfirmDialog.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('Typography.button'), `${rel} must use Typography.button`);
  }
});

test('Stage 7.6.1 [Loading]: SiteOverviewTab does not show misleading remaining budget while budgetLoading is true', () => {
  const overview = readSrc('src/components/sites/details/SiteOverviewTab.tsx');
  assert.ok(
    overview.includes("budgetLoading || !budgetSummary ? (\n                  <Text style={styles.financeMainValueHighlight}>—</Text>"),
    'SiteOverviewTab must show placeholder instead of remainingBudget while budgetLoading is true',
  );
});
})();

// --- Section from stage76Regression.test.cjs ---
(() => {
'use strict';

/**
 * Stage 7.6 – Final Enterprise Corrections, >1,000-Record Pagination Boundary,
 * Financial Oracle, and Database Integrity Regression Tests
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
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

const PRODUCTION_REF_DENYLIST = new Set([
  String(process.env.EXPO_PUBLIC_SUPABASE_URL || '')
    .replace(/^https?:\/\//i, '')
    .split('.')[0]
    .toLowerCase(),
  'cagynfodmhcpjxyruuuh',
].filter(Boolean));

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function mustData(res, label) {
  if (res?.error) {
    assert.fail(`${label} failed: ${res.error.message || JSON.stringify(res.error)}`);
  }
  assert.ok(res && res.data !== undefined && res.data !== null, `${label}: expected non-null data`);
  return res.data;
}

function getIsolatedClientsOrSkip(t) {
  if (!OPT_IN) {
    t.skip('E2E_TEST_OPT_IN is not true; isolated DB integration test skipped (fail-closed).');
    return null;
  }

  const approvedRef = String(process.env.E2E_ISOLATED_APPROVED_REF || '').trim().toLowerCase();
  const accountA = String(process.env.E2E_ISOLATED_ACCOUNT_A_ID || '').trim().toLowerCase();
  const accountB = String(process.env.E2E_ISOLATED_ACCOUNT_B_ID || '').trim().toLowerCase();

  if (!approvedRef || PRODUCTION_REF_DENYLIST.has(approvedRef)) {
    throw new Error('E2E_BLOCKED: Target project ref is missing or matches production denylist.');
  }

  const approval = createIndependentApproval({
    approvedProjectRefs: [approvedRef],
    designatedTestAccountIds: [accountA, accountB],
    source: 'isolated_ci_registry',
  });

  const validatedRaw = validateE2EEnvironment(process.env, approval, { allowReuseRunId: true });
  const validated = Object.freeze({
    ...validatedRaw,
    accountAId: validatedRaw.accountA,
    accountBId: validatedRaw.accountB,
  });
  const publishableKey = String(process.env.E2E_SUPABASE_PUBLISHABLE_KEY || '').trim();

  const clientA = createClient(validated.supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const anonClient = createClient(validated.supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return { validatedRaw, validated, clientA, anonClient };
}

async function signInClient(client, email, password, validated) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  assertAuthenticatedTestSession(data.session?.user?.id, validated, 'accountA');
  return data.session;
}

async function cleanupTracked(runCtx, clientA, ownerId) {
  await runCtx.runSafeCleanup({
    onDelete: async (table, ids) => {
      if (table === 'sites') {
        await clientA.from('sites').update({ deleted_at: new Date().toISOString() }).in('id', ids).eq('owner_id', ownerId);
      } else if (table === 'materials' || table === 'expenses') {
        await clientA.from(table).update({ deleted_at: new Date().toISOString() }).in('id', ids).eq('owner_id', ownerId);
      } else {
        await clientA.from(table).delete().in('id', ids).eq('owner_id', ownerId);
      }
    },
  });
}

// ============================================================================
// Stage 7.6 Unit & Static Regression Tests
// ============================================================================

test('Stage 7.6 [Pagination]: useSites reloads when filter or searchQuery changes', () => {
  const src = readSrc('src/hooks/useSites.ts');
  assert.match(src, /useEffect\(\(\) => \{\s*isMountedRef\.current = true;\s*nextCursorRef\.current = null;[\s\S]*?\}, \[loadData\]\);/);
});

test('Stage 7.6 [Pagination]: SiteCostCashTab exposes load-more controls for Expenses and Cash Book', () => {
  const siteDetailsSrc = readSrc('src/app/(app)/sites/[id].tsx');
  const tabSrc = readSrc('src/components/sites/details/SiteCostCashTab.tsx');
  assert.match(siteDetailsSrc, /loadMore:\s*loadMoreExpenses/);
  assert.match(siteDetailsSrc, /loadMore:\s*loadMoreCash/);
  assert.match(siteDetailsSrc, /onLoadMoreCash=\{\(\) => void loadMoreCash\(\)\}/);
  assert.match(siteDetailsSrc, /onLoadMoreExpenses=\{\(\) => void loadMoreExpenses\(\)\}/);
  assert.match(tabSrc, /Load More Cash Entries/);
  assert.match(tabSrc, /Load More Expenses/);
  assert.doesNotMatch(tabSrc, /cashTransactions\.slice\(0,\s*3\)/);
  assert.doesNotMatch(tabSrc, /siteExpenses\.slice\(0,\s*3\)/);
});

test('Stage 7.6 [Pagination]: MaterialsScreen connects getMaterialMovementsPage to Movements UI', () => {
  const src = readSrc('src/app/(app)/materials/index.tsx');
  const hookSrc = readSrc('src/hooks/useMaterialMovements.ts');
  assert.match(hookSrc, /getMaterialMovementsPage/);
  assert.match(src, /useMaterialMovements/);
  assert.match(src, /'movements'/);
  assert.match(src, /loadMoreMovements/);
});

test('Stage 7.6 [Pagination]: Global Search stock tab uses fetchAllSupabasePages without limit(200) cap', () => {
  const src = readSrc('src/app/(app)/search.tsx');
  assert.match(src, /fetchAllSupabasePages/);
  assert.doesNotMatch(src, /\.limit\(200\)/);
});

test('Stage 7.6 [Pagination]: Reports uses fetchAllSupabasePages for site_labor_daily', () => {
  const src = readSrc('src/app/(app)/reports.tsx');
  assert.match(src, /fetchAllSupabasePages<SiteLaborDailyRow>/);
});

test('Stage 7.6 [UI-75-001]: Login screen wraps form in KeyboardAvoidingView and preserves release gate', () => {
  const src = readSrc('src/app/(auth)/index.tsx');
  assert.match(src, /KeyboardAvoidingView/);
  assert.match(src, /keyboardShouldPersistTaps="handled"/);
  assert.match(src, /__DEV__ &&[\s\S]*process\.env\.NODE_ENV !== 'production'/);
});

test('Stage 7.6 [UI-75-002]: Material category chips and tabs enforce >= 48dp touch targets with gap', () => {
  const matShared = readSrc('src/components/materials/MaterialsModuleContent.tsx');
  const catBar = readSrc('src/components/ui/CategoryFilterBar.tsx');
  assert.match(catBar, /catChipTouch:\s*\{[\s\S]*?minHeight:\s*TouchTargets\.min/);
  assert.match(catBar, /catList:\s*\{[\s\S]*?gap:\s*Spacing\.sm/);
  assert.ok(matShared.includes('<AppTabs'), 'MaterialsModuleContent must use AppTabs');
  const appTabs = readSrc('src/components/ui/AppTabs.tsx');
  const theme = readSrc('src/constants/theme.ts');
  assert.ok(appTabs.includes('TabTokens.minHeight'), 'AppTabs must use TabTokens.minHeight');
  assert.match(theme, /TabTokens\s*=\s*\{[\s\S]*?minHeight:\s*48/);
  assert.match(matShared, /adjustBtn:\s*\{[\s\S]*?minHeight:\s*TouchTargets\.min/);
});

test('Stage 7.6 [Performance]: offlineStorage bounds memory cache and lastWrittenFingerprint', () => {
  const src = readSrc('src/services/offlineStorage.ts');
  assert.match(src, /MAX_MEMORY_ENTRIES\s*=\s*50/);
  assert.match(src, /MAX_LAST_WRITTEN_ENTRIES\s*=\s*40/);
  assert.doesNotMatch(src, /lastWrittenJson/);
});

// ============================================================================
// Stage 7.6 Isolated DB Integration Tests (>1,000 rows, Oracle, Security)
// ============================================================================

test('Stage 7.6 [Isolated DB]: >1,000-record pagination boundary, identical timestamps, and payload measurement', async (t) => {
  const ctx = getIsolatedClientsOrSkip(t);
  if (!ctx) return;

  const { validatedRaw, validated, clientA } = ctx;
  const runNonce = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const runCtx = createE2ERunContext({ ...validatedRaw, runId: `${validatedRaw.runId}-s76p-${runNonce}` });

  await signInClient(clientA, process.env.E2E_TEST_ACCOUNT_A_EMAIL, process.env.E2E_TEST_ACCOUNT_A_PASSWORD, validated);

  const siteId = crypto.randomUUID();
  try {
    mustData(
      await clientA.from('sites').insert({
        id: siteId,
        owner_id: validated.accountAId,
        name: `S76-Pag1020-${runNonce}`,
        location: 'Chennai',
        type: 'Commercial',
        status: 'In Progress',
        budget: 500000,
      }).select('id').single(),
      'create site',
    );
    runCtx.trackRecord('sites', siteId, validated.accountAId);

    // Insert 1,020 expenses in 4 batches with identical expense_date across page boundaries
    const TOTAL_ROWS = 1020;
    const sharedDate = '2026-11-15';
    for (let start = 0; start < TOTAL_ROWS; start += 255) {
      const batch = [];
      for (let i = start; i < Math.min(TOTAL_ROWS, start + 255); i += 1) {
        const id = crypto.randomUUID();
        batch.push({
          id,
          owner_id: validated.accountAId,
          site_id: siteId,
          title: `S76-Exp-${String(i).padStart(4, '0')}`,
          category: 'Transport',
          amount: 100,
          payment_status: 'Paid',
          expense_date: sharedDate,
        });
      }
      const inserted = mustData(
        await clientA.from('expenses').insert(batch).select('id'),
        `insert batch ${start}`,
      );
      for (const row of inserted) runCtx.trackRecord('expenses', row.id, validated.accountAId);
    }

    // Traverse all pages with limit=100 using deterministic cursor (expense_date DESC, id DESC)
    const collectedIds = [];
    let cursorDate = null;
    let cursorId = null;
    let pageRequests = 0;
    let firstPageBytes = 0;
    let totalBytes = 0;

    while (true) {
      pageRequests += 1;
      let q = clientA
        .from('expenses')
        .select('id, site_id, title, category, amount, payment_status, expense_date')
        .eq('site_id', siteId)
        .is('deleted_at', null)
        .order('expense_date', { ascending: false })
        .order('id', { ascending: false })
        .limit(101);
      if (cursorDate && cursorId) {
        q = q.or(`expense_date.lt.${cursorDate},and(expense_date.eq.${cursorDate},id.lt.${cursorId})`);
      }
      const res = await q;
      const rows = mustData(res, `page ${pageRequests}`);
      const hasMore = rows.length > 100;
      const pageItems = hasMore ? rows.slice(0, 100) : rows;
      const payloadBytes = Buffer.byteLength(JSON.stringify(pageItems), 'utf8');
      if (pageRequests === 1) firstPageBytes = payloadBytes;
      totalBytes += payloadBytes;

      for (const r of pageItems) collectedIds.push(r.id);
      if (!hasMore || pageItems.length === 0) break;
      const last = pageItems[pageItems.length - 1];
      cursorDate = last.expense_date;
      cursorId = last.id;
    }

    assert.equal(collectedIds.length, TOTAL_ROWS, 'Must traverse all 1,020 rows past Supabase 1,000 cap');
    assert.equal(new Set(collectedIds).size, TOTAL_ROWS, 'Zero duplicate IDs across identical-timestamp boundaries');
    assert.equal(pageRequests, 11, '1,020 rows at pageSize=100 should take 11 page requests');
    assert.ok(firstPageBytes < totalBytes, `Single page (${firstPageBytes} B) must be smaller than full dataset (${totalBytes} B)`);
  } finally {
    await cleanupTracked(runCtx, clientA, validated.accountAId);
  }
});

test('Stage 7.6 [Isolated DB]: Financial & Inventory Oracle across >20 paginated records', async (t) => {
  const ctx = getIsolatedClientsOrSkip(t);
  if (!ctx) return;

  const { validatedRaw, validated, clientA } = ctx;
  const runNonce = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const runCtx = createE2ERunContext({ ...validatedRaw, runId: `${validatedRaw.runId}-s76o-${runNonce}` });

  await signInClient(clientA, process.env.E2E_TEST_ACCOUNT_A_EMAIL, process.env.E2E_TEST_ACCOUNT_A_PASSWORD, validated);

  const siteId = crypto.randomUUID();
  try {
    mustData(
      await clientA.from('sites').insert({
        id: siteId,
        owner_id: validated.accountAId,
        name: `S76-Oracle-${runNonce}`,
        location: 'Madurai',
        type: 'Residential',
        status: 'In Progress',
        budget: 100000,
      }).select('id').single(),
      'create oracle site',
    );
    runCtx.trackRecord('sites', siteId, validated.accountAId);

    // 25 materials totaling ₹65,000 + 100 bags of Cement
    const matBatch = [];
    // 100 bags Cement at ₹400 = ₹40,000
    matBatch.push({
      id: crypto.randomUUID(),
      owner_id: validated.accountAId,
      site_id: siteId,
      name: 'Cement',
      category: 'Cement',
      quantity: 100,
      unit: 'Bags',
      unit_price: 400,
      total_cost: 40000,
      purchase_date: '2026-11-10',
    });
    // 24 Steel/Aggregate purchases totaling ₹25,000 (23 x ₹1,000 + 1 x ₹2,000) -> forces pagination >20
    for (let i = 0; i < 24; i += 1) {
      matBatch.push({
        id: crypto.randomUUID(),
        owner_id: validated.accountAId,
        site_id: siteId,
        name: 'Steel',
        category: 'Steel',
        quantity: 1,
        unit: 'Tons',
        unit_price: i === 23 ? 2000 : 1000,
        total_cost: i === 23 ? 2000 : 1000,
        purchase_date: '2026-11-11',
      });
    }
    const insertedMats = mustData(await clientA.from('materials').insert(matBatch).select('id'), 'insert oracle materials');
    for (const m of insertedMats) runCtx.trackRecord('materials', m.id, validated.accountAId);

    // 30 bags Cement USAGE -> 70 bags remaining
    const mvRes = mustData(
      await clientA.rpc('record_material_movement_atomic', {
        p_site_id: siteId,
        p_material_name: 'Cement',
        p_unit: 'Bags',
        p_movement_type: 'USAGE',
        p_quantity: 30,
        p_movement_date: '2026-11-12',
        p_remarks: 'Foundation',
        p_idempotency_key: crypto.randomUUID(),
      }),
      'record 30 bags usage',
    );
    if (mvRes?.id) runCtx.trackRecord('material_movements', mvRes.id, validated.accountAId);

    // Labour: ₹7,700
    const laborId = crypto.randomUUID();
    mustData(
      await clientA.from('site_labor_daily').insert({
        id: laborId,
        owner_id: validated.accountAId,
        site_id: siteId,
        work_date: '2026-11-12',
        mason_count: 7,
        mason_rate: 1100,
      }).select('id').single(),
      'insert oracle labor',
    );
    runCtx.trackRecord('site_labor_daily', laborId, validated.accountAId);

    // Expenses: 25 rows totaling ₹3,500 (24 x ₹100 + 1 x ₹1,100)
    const expBatch = [];
    for (let i = 0; i < 25; i += 1) {
      expBatch.push({
        id: crypto.randomUUID(),
        owner_id: validated.accountAId,
        site_id: siteId,
        title: `Oracle-Exp-${i}`,
        category: 'Transport',
        amount: i === 24 ? 1100 : 100,
        payment_status: 'Paid',
        expense_date: '2026-11-12',
      });
    }
    const insertedExps = mustData(await clientA.from('expenses').insert(expBatch).select('id'), 'insert oracle expenses');
    for (const e of insertedExps) runCtx.trackRecord('expenses', e.id, validated.accountAId);

    // Cash Book: 25 rows: ₹20,000 INWARD - ₹6,200 OUTWARD = ₹13,800 closing balance
    const cashBatch = [
      {
        id: crypto.randomUUID(),
        owner_id: validated.accountAId,
        site_id: siteId,
        transaction_type: 'INWARD',
        transaction_date: '2026-11-10',
        particulars: 'Opening Advance',
        amount: 20000,
      },
    ];
    for (let i = 0; i < 24; i += 1) {
      cashBatch.push({
        id: crypto.randomUUID(),
        owner_id: validated.accountAId,
        site_id: siteId,
        transaction_type: 'OUTWARD',
        transaction_date: '2026-11-12',
        particulars: `Petty-${i}`,
        amount: i === 23 ? 1600 : 200, // 23*200 + 1600 = 4600 + 1600 = 6200
      });
    }
    const insertedCash = mustData(await clientA.from('site_cash_transactions').insert(cashBatch).select('id'), 'insert oracle cash');
    for (const c of insertedCash) runCtx.trackRecord('site_cash_transactions', c.id, validated.accountAId);

    // Verify authoritative server RPCs
    const stockSummary = mustData(await clientA.rpc('get_site_stock_summary', { p_site_id: siteId }), 'get_site_stock_summary');
    const cementRow = stockSummary.find((r) => String(r.material_name).toLowerCase() === 'cement');
    assert.ok(cementRow, 'Cement row must exist in stock summary');
    assert.equal(Number(cementRow.available_quantity), 70, 'Cement stock must equal 70 bags');

    const cashSummaryRows = mustData(await clientA.rpc('get_site_cash_summary', { p_site_id: siteId }), 'get_site_cash_summary');
    const cashSummary = Array.isArray(cashSummaryRows) ? cashSummaryRows[0] : cashSummaryRows;
    assert.ok(cashSummary, 'Cash summary row must exist');
    assert.equal(Number(cashSummary.total_inward), 20000);
    assert.equal(Number(cashSummary.total_outward), 6200);
    assert.equal(Number(cashSummary.cash_on_hand), 13800, 'Closing cash balance must equal ₹13,800');

    const expRows = mustData(
      await clientA.from('expenses').select('amount').eq('site_id', siteId).is('deleted_at', null),
      'fetch oracle expenses total',
    );
    const expTotal = expRows.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    assert.equal(expTotal, 3500, 'Expenses total must equal ₹3,500');

    const dashRows = mustData(await clientA.rpc('get_dashboard_summary', { p_start_date: null, p_end_date: null }), 'get_dashboard_summary');
    const siteBreakdown = (dashRows || []).find((s) => s.site_id === siteId);
    assert.ok(siteBreakdown, 'Site must appear in dashboard site_breakdown');
    assert.equal(Number(siteBreakdown.material_cost), 65000);
    assert.equal(Number(siteBreakdown.labor_cost), 7700);
    assert.equal(Number(siteBreakdown.expense_cost), 3500);
    assert.equal(Number(siteBreakdown.total_cost), 76200);
    assert.equal(100000 - Number(siteBreakdown.total_cost), 23800, 'Remaining budget must equal ₹23,800');
  } finally {
    await cleanupTracked(runCtx, clientA, validated.accountAId);
  }
});

test('Stage 7.6 [Isolated DB]: Active tables, private storage, and anon restrictions verified', async (t) => {
  const ctx = getIsolatedClientsOrSkip(t);
  if (!ctx) return;

  const { anonClient } = ctx;
  const activeTables = [
    'profiles',
    'sites',
    'materials',
    'expenses',
    'notifications',
    'site_labor_daily',
    'site_cash_transactions',
    'material_movements',
  ];

  for (const tbl of activeTables) {
    const res = await anonClient.from(tbl).select('id').limit(1);
    const rows = res.data || [];
    assert.ok(res.error || rows.length === 0, `Anon must not read rows from ${tbl}`);
  }

  // Private site-images bucket must not allow anonymous listing
  const storageRes = await anonClient.storage.from('site-images').list('', { limit: 1 });
  assert.ok(
    storageRes.error || (Array.isArray(storageRes.data) && storageRes.data.length === 0),
    'Anon must not list private site-images bucket',
  );
});
})();
