'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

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

const finance = loadTs('src/lib/finance.ts');
const dateUtils = loadTs('src/lib/dateUtils.ts');
const laborShifts = loadTs('src/lib/laborShifts.ts');
const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
  '@/lib/finance': finance,
  '@/lib/dateUtils': dateUtils,
  '@/lib/laborShifts': laborShifts,
});

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_SITE_ID = '33333333-3333-4333-8333-333333333333';

function makeExpense(overrides = {}) {
  return {
    id: 'exp-1',
    owner_id: OWNER_ID,
    site_id: SITE_ID,
    title: 'Sample Expense',
    amount: 0,
    category: null,
    expense_date: '2026-12-10',
    vendor: null,
    payment_method: 'Cash',
    payment_status: 'Paid',
    reference: null,
    notes: null,
    entry_kind: 'expense',
    entry_mode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: '2026-12-10T10:00:00.000Z',
    updated_at: '2026-12-10T10:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

function makeMaterial(overrides = {}) {
  return {
    id: 'mat-1',
    owner_id: OWNER_ID,
    site_id: SITE_ID,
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
    remarks: null,
    purchase_date: '2026-12-08',
    last_updated: '2026-12-08T10:00:00.000Z',
    created_at: '2026-12-08T10:00:00.000Z',
    updated_at: '2026-12-08T10:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

function makeLaborDaily(overrides = {}) {
  return {
    id: 'lab-1',
    owner_id: OWNER_ID,
    site_id: SITE_ID,
    work_date: '2026-12-09',
    shift_counts: {},
    lump_sum_entries: {},
    mason_count: 2,
    mason_rate: 1200,
    men_helper_count: 2,
    men_helper_rate: 800,
    women_helper_count: 0,
    women_helper_rate: 650,
    painter_count: 0,
    painter_rate: 1000,
    carpenter_count: 0,
    carpenter_rate: 1100,
    plumber_count: 0,
    plumber_rate: 1000,
    electrician_count: 0,
    electrician_rate: 1000,
    bar_bender_count: 0,
    bar_bender_rate: 1050,
    welder_count: 0,
    welder_rate: 1000,
    flooring_count: 0,
    flooring_rate: 1150,
    created_at: '2026-12-09T18:00:00.000Z',
    updated_at: '2026-12-09T18:00:00.000Z',
    ...overrides,
  };
}

function makeCashTx(overrides = {}) {
  return {
    id: 'cash-1',
    owner_id: OWNER_ID,
    site_id: SITE_ID,
    transaction_type: 'INWARD',
    transaction_date: '2026-12-07',
    particulars: 'Client Advance',
    amount: 50000,
    created_at: '2026-12-07T09:00:00.000Z',
    updated_at: '2026-12-07T09:00:00.000Z',
    ...overrides,
  };
}

test('Phase 2: supports both Cement (quantity_rate) and Earth Work JCB (lump_sum) without category or inventory', () => {
  const cementAmt = siteAccounts.calculateQuantityRateAmount(80, 320);
  assert.equal(cementAmt, 25600);
  assert.equal(
    siteAccounts.formatQuantityRateSummary(80, 'Bags', 320, cementAmt),
    '80 Bags × ₹320 = ₹25,600'
  );

  const cementValidation = siteAccounts.validateSiteAccountEntryInput({
    siteId: SITE_ID,
    date: '2026-12-10',
    description: 'Cement',
    entryKind: 'material_purchase',
    entryMode: 'quantity_rate',
    quantity: 80,
    unit: 'Bags',
    rate: 320,
    supplierName: 'Sri Murugan Traders',
  });
  assert.equal(cementValidation.valid, true);
  assert.equal(cementValidation.normalized.amount, 25600);
  assert.equal(cementValidation.normalized.category, null);

  const jcbValidation = siteAccounts.validateSiteAccountEntryInput({
    siteId: SITE_ID,
    date: '2026-12-10',
    description: 'Earth Work JCB',
    entryKind: 'expense',
    entryMode: 'lump_sum',
    amount: 5000,
  });
  assert.equal(jcbValidation.valid, true);
  assert.equal(jcbValidation.normalized.amount, 5000);
  assert.equal(jcbValidation.normalized.quantity, null);
  assert.equal(jcbValidation.normalized.category, null);

  // Paise-safe fractional quantity * rate and mismatch rejection
  assert.equal(siteAccounts.calculateQuantityRateAmount(2.5, 100.33), 250.83);
  const mismatch = siteAccounts.validateSiteAccountEntryInput({
    siteId: SITE_ID,
    date: '2026-12-10',
    description: 'Cement',
    entryMode: 'quantity_rate',
    quantity: 80,
    rate: 320,
    amount: 20000,
  });
  assert.equal(mismatch.valid, false);
});

test('Phase 2: Payment In, Payment Out, and Balance use paise-safe arithmetic', () => {
  const summary = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    cashTransactions: [
      makeCashTx({ id: 'c1', transaction_type: 'INWARD', amount: 100000.55 }),
      makeCashTx({ id: 'c2', transaction_type: 'OUTWARD', amount: 12000.25, particulars: 'Diesel' }),
    ],
    expenses: [
      makeExpense({
        id: 'e1',
        title: 'Cement',
        entry_kind: 'material_purchase',
        entry_mode: 'quantity_rate',
        quantity: 80,
        unit: 'Bags',
        rate: 320,
        amount: 25600,
        payment_status: 'Paid',
      }),
      makeExpense({
        id: 'e2',
        title: 'Earth Work JCB',
        entry_kind: 'expense',
        entry_mode: 'lump_sum',
        amount: 5000,
        payment_status: 'Pending',
      }),
    ],
  });

  assert.equal(summary.paymentIn, 100000.55);
  assert.equal(summary.paymentOut, 37600.25); // 12000.25 + 25600 (historical Pending JCB never silently converted to cash out)
  assert.equal(summary.balance, 62400.3);
  assert.equal(summary.projectCost.materials, 25600);
  assert.equal(summary.projectCost.expenses, 5000);
  assert.equal(summary.projectCost.total, 30600);
});

test('Phase 2: prevents double counting of material purchases, linked cash payments, and labour wages/advances/settlements', () => {
  const summary = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    cashTransactions: [
      makeCashTx({ id: 'cash-in', transaction_type: 'INWARD', amount: 100000 }),
      makeCashTx({ id: 'cash-mat-pay', transaction_type: 'OUTWARD', amount: 25600, particulars: 'Cement Cash' }),
    ],
    materials: [
      makeMaterial({ id: 'mat-legacy', total_cost: 50000 }),
    ],
    laborRows: [
      // 2 * 1200 + 2 * 800 = 4000 calculated wages
      makeLaborDaily({ id: 'lab-day-1' }),
    ],
    expenses: [
      // Material purchase linked to cash-mat-pay: cost counted once (25600), cash NOT double-counted
      makeExpense({
        id: 'exp-cement',
        title: 'Cement',
        entry_kind: 'material_purchase',
        entry_mode: 'quantity_rate',
        quantity: 80,
        unit: 'Bags',
        rate: 320,
        amount: 25600,
        payment_status: 'Paid',
        linked_cash_transaction_id: 'cash-mat-pay',
      }),
      // Supplier payment settling legacy material: cash out = 30000, cost = 0 (no duplicate material cost)
      makeExpense({
        id: 'exp-sup-pay',
        title: 'Steel Part Payment',
        entry_kind: 'supplier_payment',
        amount: 30000,
        payment_status: 'Paid',
        linked_material_id: 'mat-legacy',
      }),
      // Labour advance + settlement: cash out = 1500 + 2000 = 3500, cost = 0 (no duplicate labour cost)
      makeExpense({
        id: 'exp-lab-adv',
        title: 'Mason Advance',
        entry_kind: 'labour_advance',
        amount: 1500,
        payment_status: 'Paid',
      }),
      makeExpense({
        id: 'exp-lab-set',
        title: 'Weekly Labour Settlement',
        entry_kind: 'labour_settlement',
        amount: 2000,
        payment_status: 'Paid',
      }),
    ],
  });

  // Payment In = 100,000
  assert.equal(summary.paymentIn, 100000);
  // Payment Out = 25,600 (cash-mat-pay) + 30,000 (supplier_payment) + 1,500 + 2,000 = 59,100 (exp-cement did not double-count!)
  assert.equal(summary.paymentOut, 59100);
  assert.equal(summary.balance, 40900);

  // Project cost = 50,000 (legacy mat) + 25,600 (cement) + 4,000 (labour wages) = 79,600
  // supplier_payment, labour_advance, labour_settlement do NOT inflate projectCost!
  assert.equal(summary.projectCost.materials, 75600);
  assert.equal(summary.projectCost.expenses, 0);
  assert.equal(summary.projectCost.labourWages, 4000);
  assert.equal(summary.projectCost.total, 79600);

  // Labour separation: 4000 calculated wages, 3500 paid (1500 advance + 2000 settlement), 500 net unpaid wages
  assert.equal(summary.labour.calculatedWages, 4000);
  assert.equal(summary.labour.advancesPaid, 1500);
  assert.equal(summary.labour.settlementsPaid, 2000);
  assert.equal(summary.labour.totalPaid, 3500);
  assert.equal(summary.labour.netBalance, 500);
  assert.equal(summary.liabilities.unpaidLabourWages, 500);
  assert.equal(summary.excludedDuplicateCount, 2);
});

test('Phase 2: legacy compatibility preserves historical records without assuming paid/unpaid and isolates by site', () => {
  const entries = siteAccounts.buildUnifiedLedgerEntries({
    siteId: SITE_ID,
    materials: [
      makeMaterial({ id: 'm1', site_id: SITE_ID }),
      makeMaterial({ id: 'm-other', site_id: OTHER_SITE_ID }),
    ],
    laborRows: [
      makeLaborDaily({ id: 'l1', site_id: SITE_ID }),
    ],
    expenses: [
      makeExpense({ id: 'e-deleted', site_id: SITE_ID, deleted_at: '2026-12-11T00:00:00.000Z', amount: 9999 }),
      makeExpense({ id: 'e1', site_id: SITE_ID, amount: 1200 }),
    ],
    cashTransactions: [
      makeCashTx({ id: 'c1', site_id: SITE_ID }),
    ],
  });

  // Other site and soft-deleted records excluded (1 material + 1 daily labour summary + 1 expense + 1 cash = 4)
  assert.equal(entries.length, 4);
  assert.ok(entries.every((item) => item.siteId === SITE_ID));

  // Historical material & labour never silently assumed paid or converted to cash out
  const matItem = entries.find((i) => i.source === 'materials');
  const labItems = entries.filter((i) => i.source === 'site_labor_daily');
  assert.equal(labItems.length, 1);
  assert.equal(matItem.cashImpact, 'none');
  assert.equal(matItem.cashAmount, 0);
  assert.ok(labItems.every((l) => l.cashImpact === 'none' && l.cashAmount === 0));

  // Deterministic date descending order
  assert.deepEqual(
    entries.map((i) => i.date),
    ['2026-12-10', '2026-12-09', '2026-12-08', '2026-12-07']
  );
});

test('Phase 2: migration 022 is additive, enforces constraints/isolation, and avoids destructive operations', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/022_unified_site_accounts_foundation.sql'),
    'utf8'
  );

  assert.match(sql, /ADD COLUMN IF NOT EXISTS entry_kind/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS entry_mode/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS quantity/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS unit/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS rate/i);
  assert.match(sql, /ALTER COLUMN category DROP NOT NULL/i);
  assert.match(sql, /expenses_entry_mode_consistency_check/i);
  assert.match(sql, /trg_30_expenses_validate_links/i);
  assert.match(sql, /SECURITY INVOKER/i);
  assert.doesNotMatch(sql, /SECURITY DEFINER/i);
  assert.doesNotMatch(sql, /\bDROP TABLE\b|\bTRUNCATE\b|\bDELETE FROM\b/i);
});
