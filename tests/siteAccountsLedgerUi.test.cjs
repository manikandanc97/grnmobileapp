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

function loadLedgerModules() {
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
  });
  const siteAccountsLedger = loadTs('src/lib/siteAccountsLedger.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
  });
  return { siteAccounts, siteAccountsLedger };
}

const SITE_A = '11111111-1111-4111-8111-111111111111';
const SITE_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('Phase 6: chronological ordering, date grouping, quantity/rate, direct amounts, and read-only legacy handling', () => {
  const { siteAccounts, siteAccountsLedger } = loadLedgerModules();

  const entries = siteAccounts.buildUnifiedLedgerEntries({
    siteId: SITE_A,
    expenses: [
      {
        id: 'exp-1',
        owner_id: OWNER_A,
        site_id: SITE_A,
        title: 'Earth Work JCB',
        amount: 5000,
        category: null,
        expense_date: '2026-12-17',
        vendor: null,
        payment_method: 'Cash',
        payment_status: 'Paid',
        notes: null,
        entry_kind: 'expense',
        entry_mode: 'lump_sum',
        quantity: null,
        unit: null,
        rate: null,
        created_at: '2026-12-17T08:00:00Z',
        updated_at: '2026-12-17T08:00:00Z',
        deleted_at: null,
      },
      {
        id: 'exp-2',
        owner_id: OWNER_A,
        site_id: SITE_A,
        title: 'Cement',
        amount: 25600,
        category: null,
        expense_date: '2026-12-16',
        vendor: 'Ramesh Traders',
        payment_method: 'Cash',
        payment_status: 'Pending',
        notes: null,
        entry_kind: 'material_purchase',
        entry_mode: 'quantity_rate',
        quantity: 80,
        unit: 'Bags',
        rate: 320,
        created_at: '2026-12-16T08:00:00Z',
        updated_at: '2026-12-16T08:00:00Z',
        deleted_at: null,
      },
      {
        id: 'exp-3',
        owner_id: OWNER_A,
        site_id: SITE_A,
        title: 'Mason Advance',
        amount: 3000,
        category: null,
        expense_date: '2026-12-15',
        vendor: null,
        payment_method: 'Cash',
        payment_status: 'Paid',
        notes: null,
        entry_kind: 'labour_advance',
        entry_mode: 'lump_sum',
        quantity: null,
        unit: null,
        rate: null,
        created_at: '2026-12-15T08:00:00Z',
        updated_at: '2026-12-15T08:00:00Z',
        deleted_at: null,
      },
    ],
    materials: [
      {
        id: 'mat-1',
        owner_id: OWNER_A,
        site_id: SITE_A,
        name: 'River Sand',
        category: 'Sand',
        quantity: 2,
        unit: 'Loads',
        status: 'In Stock',
        used: 0,
        received: 2,
        unit_price: 4500,
        total_cost: 9000,
        supplier: 'Balaji Sand',
        remarks: null,
        purchase_date: '2026-12-16',
        last_updated: '2026-12-16T08:00:00Z',
        created_at: '2026-12-16T08:00:00Z',
        updated_at: '2026-12-16T08:00:00Z',
        deleted_at: null,
      },
    ],
    laborRows: [
      {
        id: 'lab-1',
        owner_id: OWNER_A,
        site_id: SITE_A,
        work_date: '2026-12-17',
        total_labor_count: 5,
        total_labor_cost: 4000,
        role_counts: { mason: 2 },
        role_rates: { mason: 1000 },
        role_shift_counts: null,
        notes: null,
        created_at: '2026-12-17T08:00:00Z',
        updated_at: '2026-12-17T08:00:00Z',
      },
    ],
    cashTransactions: [
      {
        id: 'cash-1',
        owner_id: OWNER_A,
        site_id: SITE_A,
        transaction_date: '2026-12-17',
        transaction_type: 'INWARD',
        amount: 50000,
        particulars: 'Client Advance',
        remarks: null,
        created_at: '2026-12-17T07:00:00Z',
        updated_at: '2026-12-17T07:00:00Z',
        deleted_at: null,
      },
    ],
  });

  // Daily labour attendance must stay separate from Accounts ledger rows
  const filtered = siteAccountsLedger.filterAccountsLedgerEntries(entries);
  assert.equal(filtered.some((e) => e.source === 'site_labor_daily'), false);
  assert.equal(filtered.some((e) => e.entryKind === 'labour_advance'), true);
  assert.equal(filtered.length, 5);

  const rows = siteAccountsLedger.buildGroupedLedgerRows(filtered, '2026-12-17', '2026-12-16');
  const headers = rows.filter((r) => r.type === 'header');
  assert.deepEqual(
    headers.map((h) => h.label),
    ['Today · 17 Dec 2026', 'Yesterday · 16 Dec 2026', '15 Dec 2026'],
  );

  // Check presentation details
  const jcb = siteAccountsLedger.getLedgerEntryPresentation(filtered[0]);
  assert.equal(jcb.iconKind, 'machinery');
  assert.equal(jcb.amountPrefix, '-');
  assert.equal(jcb.isEditable, true);

  const cashIn = siteAccountsLedger.getLedgerEntryPresentation(filtered[1]);
  assert.equal(cashIn.iconKind, 'cash_in');
  assert.equal(cashIn.amountPrefix, '+');
  assert.equal(cashIn.amountTone, 'success');
  assert.equal(cashIn.isEditable, false);

  const historicalPendingCement = siteAccountsLedger.getLedgerEntryPresentation(filtered[2]);
  assert.equal(historicalPendingCement.iconKind, 'material');
  assert.equal(historicalPendingCement.quantityRateText, '80 Bags × ₹320');
  assert.equal(historicalPendingCement.statusLabel, null); // No payment-status labels
  assert.equal(historicalPendingCement.amountPrefix, ''); // Never represented as cash outflow

  const legacySand = siteAccountsLedger.getLedgerEntryPresentation(filtered[3]);
  assert.equal(legacySand.iconKind, 'material');
  assert.equal(legacySand.statusLabel, null); // No Status unknown label
  assert.equal(legacySand.amountPrefix, ''); // Unknown historical status never assumed paid
  assert.equal(legacySand.isEditable, false);
});

test('Phase 6: bounded pagination keeps financial summary over all site records and scales to 500+ rows', () => {
  const { siteAccounts, siteAccountsLedger } = loadLedgerModules();

  const expenses = [];
  for (let i = 0; i < 520; i++) {
    const day = String((i % 28) + 1).padStart(2, '0');
    expenses.push({
      id: `exp-${i}`,
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: `Item ${i}`,
      amount: 100,
      category: null,
      expense_date: `2026-12-${day}`,
      vendor: null,
      payment_method: 'Cash',
      payment_status: 'Paid',
      notes: null,
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      created_at: '2026-12-01T08:00:00Z',
      updated_at: '2026-12-01T08:00:00Z',
      deleted_at: null,
    });
  }
  // Other site record must be isolated out
  expenses.push({
    id: 'exp-other-site',
    owner_id: OWNER_A,
    site_id: SITE_B,
    title: 'Other Site Cost',
    amount: 99999,
    category: null,
    expense_date: '2026-12-17',
    vendor: null,
    payment_method: 'Cash',
    payment_status: 'Paid',
    notes: null,
    entry_kind: 'expense',
    entry_mode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    created_at: '2026-12-17T08:00:00Z',
    updated_at: '2026-12-17T08:00:00Z',
    deleted_at: null,
  });

  const summary = siteAccounts.computeSiteAccountSummary({ siteId: SITE_A, expenses });
  assert.equal(summary.projectCost.total, 52000);
  assert.equal(summary.paymentOut, 52000);

  const allEntries = siteAccountsLedger.filterAccountsLedgerEntries(
    siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_A, expenses }),
  );
  assert.equal(allEntries.length, 520);

  const page1 = siteAccountsLedger.paginateLedgerEntries(allEntries, 25);
  assert.equal(page1.items.length, 25);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.totalCount, 520);

  const t0 = Date.now();
  const rows = siteAccountsLedger.buildGroupedLedgerRows(allEntries, '2026-12-17', '2026-12-16');
  const elapsed = Date.now() - t0;
  assert.ok(rows.length > 520);
  assert.ok(elapsed < 500, `Expected grouping 520 rows in <500ms, took ${elapsed}ms`);
});

test('Phase 6: Site Details integrates unified Accounts tab, SiteQuickExpenseModal, and ConfirmDeleteDialog without mandatory stock/petty-cash steps', () => {
  const siteDetails = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  const quickExpenseModal = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteQuickExpenseModal.tsx'),
    'utf8',
  );
  const accountsTab = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountsTab.tsx'),
    'utf8',
  );
  const dialogs = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteDetailsDialogs.tsx'),
    'utf8',
  );

  assert.match(siteDetails, /key:\s*'accounts',\s*label:\s*'Accounts'/);
  assert.match(siteDetails, /<SiteAccountsTab/);
  assert.match(siteDetails, /<SiteQuickExpenseModal/);
  assert.match(siteDetails, /setExpenseModalState\(\{\s*visible:\s*true,\s*mode:\s*'create'\s*\}\)/);
  assert.match(siteDetails, /setExpenseModalState\(\{[^}]*mode:\s*'edit'[^}]*entryId:\s*entry\.sourceId/s);
  assert.doesNotMatch(siteDetails, /pathname:\s*'\/\(app\)\/sites\/quick-expense'/);
  assert.doesNotMatch(siteDetails, /SiteCostCashTab/);

  assert.match(quickExpenseModal, /buildQuickExpenseInput/);
  assert.match(quickExpenseModal, /createSiteAccountEntry/);
  assert.match(quickExpenseModal, /updateSiteAccountEntry/);

  assert.match(accountsTab, /<FlatList/);
  assert.match(accountsTab, /RefreshControl/);
  assert.match(accountsTab, /Project Budget/);
  assert.match(accountsTab, /Total Expense/);
  assert.match(accountsTab, /Remaining Budget/);
  assert.match(accountsTab, /Over Budget By/);
  assert.doesNotMatch(accountsTab, /StockMovementModal|Petty Cash/);

  assert.match(dialogs, /accountEntryToDelete/);
  assert.match(dialogs, /Delete Account Entry\?/);
});
