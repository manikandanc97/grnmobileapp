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

function loadCoreModules() {
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const weeklySalaryCalculations = loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/exportUtils': { escapeHtml: (s) => String(s ?? '') },
  });
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });
  const siteAccountsLedger = loadTs('src/lib/siteAccountsLedger.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });
  const quickExpenseForm = loadTs('src/lib/quickExpenseForm.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/sitePaymentForm': {},
  });
  const sitePaymentForm = loadTs('src/lib/sitePaymentForm.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/quickExpenseForm': quickExpenseForm,
    '@/lib/finance': finance,
  });

  return {
    finance,
    siteAccounts,
    siteAccountsLedger,
    sitePaymentForm,
  };
}

const SITE_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('Financial summary rules: receipts do not inflate budget, accrued wages are not assumed paid, and no double counting occurs', () => {
  const { finance, siteAccounts } = loadCoreModules();

  assert.equal(finance.formatCurrency(100000), '₹1,00,000');

  const summary = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    projectBudget: 500000,
    expenses: [
      {
        id: 'rec-1',
        owner_id: OWNER_ID,
        site_id: SITE_ID,
        title: 'Owner Installment 1',
        amount: 200000,
        category: null,
        expense_date: '2026-12-10',
        vendor: 'Mr. Sharma',
        payment_method: 'Bank Transfer',
        payment_status: 'Paid',
        notes: 'Stage 1',
        entry_kind: 'payment_in',
        entry_mode: 'lump_sum',
        quantity: null,
        unit: null,
        rate: null,
        created_at: '2026-12-10T08:00:00Z',
        updated_at: '2026-12-10T08:00:00Z',
        deleted_at: null,
      },
      {
        id: 'exp-mat-1',
        owner_id: OWNER_ID,
        site_id: SITE_ID,
        title: 'Cement',
        amount: 32000,
        category: null,
        expense_date: '2026-12-11',
        vendor: 'Ramesh Traders',
        payment_method: 'Cash',
        payment_status: 'Paid',
        notes: null,
        entry_kind: 'material_purchase',
        entry_mode: 'quantity_rate',
        quantity: 100,
        unit: 'Bags',
        rate: 320,
        linked_cash_transaction_id: 'cash-linked-1',
        created_at: '2026-12-11T08:00:00Z',
        updated_at: '2026-12-11T08:00:00Z',
        deleted_at: null,
      },
      {
        id: 'exp-adv-1',
        owner_id: OWNER_ID,
        site_id: SITE_ID,
        title: 'Mason Advance',
        amount: 5000,
        category: null,
        expense_date: '2026-12-12',
        vendor: null,
        payment_method: 'Cash',
        payment_status: 'Paid',
        notes: null,
        entry_kind: 'labour_advance',
        entry_mode: 'lump_sum',
        quantity: null,
        unit: null,
        rate: null,
        created_at: '2026-12-12T08:00:00Z',
        updated_at: '2026-12-12T08:00:00Z',
        deleted_at: null,
      },
    ],
    cashTransactions: [
      {
        id: 'cash-linked-1',
        owner_id: OWNER_ID,
        site_id: SITE_ID,
        type: 'cash_out',
        amount: 32000,
        description: 'Linked Cement Cash Payment',
        transaction_date: '2026-12-11',
        linked_expense_id: 'exp-mat-1',
        created_at: '2026-12-11T09:00:00Z',
        updated_at: '2026-12-11T09:00:00Z',
        deleted_at: null,
      },
    ],
    laborRows: [
      {
        id: 'lab-1',
        owner_id: OWNER_ID,
        site_id: SITE_ID,
        work_date: '2026-12-12',
        mason_count: 5,
        mason_rate: 1000,
        men_helper_count: 0,
        men_helper_rate: 0,
        women_helper_count: 0,
        women_helper_rate: 0,
        painter_count: 0,
        painter_rate: 0,
        electrician_count: 0,
        electrician_rate: 0,
        plumber_count: 0,
        plumber_rate: 0,
        custom_works: null,
        shift_counts: null,
        lump_sum_entries: null,
        notes: null,
        created_at: '2026-12-12T08:00:00Z',
        updated_at: '2026-12-12T08:00:00Z',
      },
    ],
  });

  // Budget remains agreed project budget (500,000), not increased by 200,000 receipt
  assert.equal(summary.budget.projectBudget, 500000);
  // Received Amount = 200,000
  assert.equal(summary.paymentIn, 200000);
  // Project Cost = Cement (32,000) + Accrued Labour (5,000) = 37,000 (supplier payment & advance not double-counted)
  assert.equal(summary.projectCost.total, 37000);
  // Cash outflows = Cement (32,000) + Advance (5,000) = 37,000 (linked supplier payment deduplicated; accrued labour not assumed paid)
  assert.equal(summary.paymentOut, 37000);
  // Balance = 200,000 - 37,000 = 163,000
  assert.equal(summary.balance, 163000);
  assert.equal(summary.excludedDuplicateCount, 1);
});

test('Owner Receipt validation, payload building, and ledger presentation use receipt icon and green amount', () => {
  const { sitePaymentForm, siteAccountsLedger } = loadCoreModules();

  const invalid = sitePaymentForm.validateSitePaymentForm({
    siteId: SITE_ID,
    entryKind: 'payment_in',
    date: '2026-12-17',
    description: '',
    amount: '0',
    partyName: '',
    paymentMethod: 'UPI',
    notes: '',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.description);
  assert.ok(invalid.errors.amount);

  const validState = {
    siteId: SITE_ID,
    entryKind: 'payment_in',
    date: '2026-12-17',
    description: 'Stage 2 Owner Receipt',
    amount: '150000',
    partyName: 'Mrs. Lakshmi',
    notes: 'UTR 123456',
  };
  const valid = sitePaymentForm.validateSitePaymentForm(validState);
  assert.equal(valid.valid, true);
  assert.equal(valid.computedAmount, 150000);

  const payload = sitePaymentForm.buildSitePaymentInput(validState, valid.computedAmount);
  assert.equal(payload.entryKind, 'payment_in');
  assert.equal(payload.supplierName, 'Mrs. Lakshmi');
  assert.equal(payload.paymentMethod, undefined);
  assert.equal(payload.notes, 'UTR 123456');

  const presentation = siteAccountsLedger.getLedgerEntryPresentation({
    id: 'expenses:rec-1',
    source: 'expenses',
    sourceId: 'rec-1',
    siteId: SITE_ID,
    ownerId: OWNER_ID,
    date: '2026-12-17',
    description: 'Stage 2 Owner Receipt',
    entryKind: 'payment_in',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount: 150000,
    supplierName: 'Mrs. Lakshmi',
    category: null,
    cashImpact: 'in',
    cashAmount: 150000,
    costImpact: 0,
    isHistoricalLegacy: false,
    deduplicatedReason: null,
  });
  assert.equal(presentation.iconKind, 'receipt');
  assert.equal(presentation.typeLabel, 'Owner Receipt');
  assert.equal(presentation.amountPrefix, '+');
  assert.equal(presentation.amountTone, 'success');
});

test('Ledger capabilities support View Details on all entries, attendance-specific labels, and settlement correction', () => {
  const { siteAccountsLedger } = loadCoreModules();

  const dailyLabourEntry = {
    id: 'site_labor_daily:lab-1',
    source: 'site_labor_daily',
    sourceId: 'lab-1',
    siteId: SITE_ID,
    ownerId: OWNER_ID,
    date: '2026-12-16',
    description: 'Labour',
    entryKind: 'labour_wages',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount: 4000,
    supplierName: null,
    category: null,
    cashImpact: 'none',
    cashAmount: 0,
    costImpact: 4000,
    isHistoricalLegacy: false,
    deduplicatedReason: null,
  };

  const unlockedCaps = siteAccountsLedger.getLedgerEntryCapabilities(dailyLabourEntry, {
    settlements: [],
  });
  assert.equal(unlockedCaps.canViewDetails, true);
  assert.equal(unlockedCaps.canEdit, true);
  assert.equal(unlockedCaps.canDelete, true);
  assert.equal(unlockedCaps.editLabel, 'Edit Attendance');
  assert.equal(unlockedCaps.deleteLabel, 'Delete Attendance');

  const settlement = {
    id: 'settle-1',
    owner_id: OWNER_ID,
    site_id: SITE_ID,
    expense_id: 'exp-settle-1',
    work_group: 'all',
    week_start: '2026-12-14',
    week_end: '2026-12-20',
    gross_wages: 10000,
    advances_deducted: 2000,
    net_paid: 8000,
    payment_date: '2026-12-20',
    payment_method: 'Cash',
    notes: null,
    advance_deductions: [{ expenseId: 'exp-adv-1', deductedAmount: 2000 }],
    created_at: '2026-12-20T08:00:00Z',
    updated_at: '2026-12-20T08:00:00Z',
    deleted_at: null,
  };

  const lockedCaps = siteAccountsLedger.getLedgerEntryCapabilities(dailyLabourEntry, {
    settlements: [settlement],
  });
  assert.equal(lockedCaps.canViewDetails, true);
  assert.equal(lockedCaps.canEdit, false);
  assert.equal(lockedCaps.canDelete, false);
  assert.equal(lockedCaps.linkedSettlement?.id, 'settle-1');
});

test('UI components implement Financial Summary 2x2 grid, Receipt modal, Entry Details scroll reset, and BottomSheetModal standardization', () => {
  const accountsTabSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountsTab.tsx'),
    'utf8',
  );
  const siteScreenSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(app)/sites/[id].tsx'),
    'utf8',
  );
  const detailsSheetSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountEntryDetailsSheet.tsx'),
    'utf8',
  );
  const bottomSheetSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/ui/BottomSheetModal.tsx'),
    'utf8',
  );
  const smartSearchSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/search/SmartSearchView.tsx'),
    'utf8',
  );

  // 1. Financial Summary 2x2 grid & circular utilization
  assert.ok(accountsTabSrc.includes('Financial Summary'));
  assert.ok(accountsTabSrc.includes('Total Budget'));
  assert.ok(accountsTabSrc.includes('Received Amount'));
  assert.ok(accountsTabSrc.includes('Total Expense'));
  assert.ok(accountsTabSrc.includes('Balance Amount'));
  assert.ok(accountsTabSrc.includes('Budget used'));
  assert.ok(accountsTabSrc.includes('<DonutChart'));
  assert.ok(accountsTabSrc.includes('rawUsagePercent.toFixed(1)'));

  // 2. Owner Receipt modal wired in SiteDetailsScreen
  assert.ok(siteScreenSrc.includes('Receive Money'));
  assert.ok(siteScreenSrc.includes('Add Expense'));
  assert.ok(siteScreenSrc.includes('<SiteReceiptModal'));

  // 3. Entry Details full title & scroll reset + Reports reuse
  assert.ok(detailsSheetSrc.includes('titleNumberOfLines={0}'));
  assert.ok(detailsSheetSrc.includes('scrollResetKey={item.id}'));
  assert.ok(smartSearchSrc.includes('<SiteAccountEntryDetailsSheet'));

  // 4. BottomSheetModal gesture, scroll reset, keyboard avoidance, Android back button
  assert.ok(bottomSheetSrc.includes('PanResponder.create'));
  assert.ok(bottomSheetSrc.includes('scrollViewRef'));
  assert.ok(bottomSheetSrc.includes('scrollTo({ y: 0, animated: false })'));
  assert.ok(bottomSheetSrc.includes('KeyboardAvoidingView'));
  assert.ok(bottomSheetSrc.includes('onRequestClose'));
  assert.ok(bottomSheetSrc.includes('useSafeAreaInsets'));
});
