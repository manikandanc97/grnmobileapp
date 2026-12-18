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

function loadPaymentModules() {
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
  const exportUtils = loadTs('src/lib/exportUtils.ts', {
    'react-native': { Platform: { OS: 'web' } },
  });
  const logoDataUri = loadTs('src/constants/logoDataUri.ts');
  const weeklySalaryCalculations = loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
  });
  const siteAccountsLedger = loadTs('src/lib/siteAccountsLedger.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });
  const workGroupNotes = loadTs('src/lib/workGroupNotes.ts');
  const quickExpenseForm = loadTs('src/lib/quickExpenseForm.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/finance': finance,
    '@/lib/workGroupNotes': workGroupNotes,
  });
  const sitePaymentForm = loadTs('src/lib/sitePaymentForm.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/quickExpenseForm': quickExpenseForm,
    '@/lib/finance': finance,
    '@/lib/workGroupNotes': workGroupNotes,
  });

  return {
    siteAccounts,
    siteAccountsLedger,
    quickExpenseForm,
    sitePaymentForm,
  };
}

test('Phase 7: sitePaymentForm validates positive amounts, historical dates, and builds correct entry_kind', () => {
  const { sitePaymentForm } = loadPaymentModules();

  assert.equal(sitePaymentForm.resolveSitePaymentKind('payment_in'), 'payment_in');
  assert.equal(sitePaymentForm.resolveSitePaymentKind('payment_out'), 'payment_out');
  assert.equal(sitePaymentForm.resolveSitePaymentKind(undefined), 'payment_in');
  assert.equal(sitePaymentForm.isSitePaymentEntryKind('payment_in'), true);
  assert.equal(sitePaymentForm.isSitePaymentEntryKind('payment_out'), true);
  assert.equal(sitePaymentForm.isSitePaymentEntryKind('expense'), false);

  const invalid = sitePaymentForm.validateSitePaymentForm({
    siteId: '',
    entryKind: 'payment_in',
    date: 'bad-date',
    description: '   ',
    amount: '0',
    partyName: '',
    notes: '',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.site);
  assert.ok(invalid.errors.date);
  assert.ok(invalid.errors.description);
  assert.ok(invalid.errors.amount);

  const validIn = sitePaymentForm.validateSitePaymentForm({
    siteId: 'site-1',
    entryKind: 'payment_in',
    date: '2025-11-15', // historical date
    description: 'Client Advance',
    amount: '100000',
    partyName: 'Mr. Sharma',
    notes: 'Bank transfer',
  });
  assert.equal(validIn.valid, true);
  assert.equal(validIn.computedAmount, 100000);

  const payloadIn = sitePaymentForm.buildSitePaymentInput({
    siteId: 'site-1',
    entryKind: 'payment_in',
    date: '2025-11-15',
    description: 'Client Advance',
    amount: '100000',
    partyName: 'Mr. Sharma',
    notes: 'Bank transfer',
  });
  assert.equal(payloadIn.entryKind, 'payment_in');
  assert.equal(payloadIn.entryMode, 'lump_sum');
  assert.equal(payloadIn.amount, 100000);
  assert.equal(payloadIn.supplierName, 'Mr. Sharma');
  assert.equal(payloadIn.notes, 'Bank transfer');
  assert.equal(payloadIn.category, null);

  const payloadOut = sitePaymentForm.buildSitePaymentInput({
    siteId: 'site-1',
    entryKind: 'payment_out',
    date: '2025-11-16',
    description: 'Owner Transfer',
    amount: '10000',
    partyName: '',
    notes: '',
  });
  assert.equal(payloadOut.entryKind, 'payment_out');
  assert.equal(payloadOut.amount, 10000);
  assert.equal(payloadOut.supplierName, null);
  assert.equal(payloadOut.notes, null);
});

test('Phase 7: financial rules verify Payment In ₹1,00,000, Direct ₹5,000, Cement ₹25,600, Payment Out ₹10,000', () => {
  const { siteAccounts, siteAccountsLedger, quickExpenseForm, sitePaymentForm } =
    loadPaymentModules();

  const paymentInInput = sitePaymentForm.buildSitePaymentInput({
    siteId: 'site-1',
    entryKind: 'payment_in',
    date: '2026-12-10',
    description: 'Client Advance',
    amount: '100000',
    partyName: 'Client A',
    notes: '',
  });

  const directExpenseInput = quickExpenseForm.buildQuickExpenseInput({
    siteId: 'site-1',
    date: '2026-12-11',
    description: 'Earth Work JCB',
    entryMode: 'lump_sum',
    directAmount: '5000',
    quantity: '',
    unit: '',
    rate: '',
    supplierName: '',
    notes: '',
  });

  const cementExpenseInput = quickExpenseForm.buildQuickExpenseInput({
    siteId: 'site-1',
    date: '2026-12-12',
    description: 'Cement',
    entryMode: 'quantity_rate',
    directAmount: '',
    quantity: '80',
    unit: 'Bags',
    rate: '320',
    supplierName: 'Sri Lakshmi Traders',
    notes: '',
  });

  const paymentOutInput = sitePaymentForm.buildSitePaymentInput({
    siteId: 'site-1',
    entryKind: 'payment_out',
    date: '2026-12-13',
    description: 'Owner Withdrawal',
    amount: '10000',
    partyName: 'Owner',
    notes: '',
  });

  const toRow = (id, input) => ({
    id,
    owner_id: 'owner-1',
    site_id: input.siteId,
    title: input.description,
    amount: input.amount,
    category: input.category,
    vendor: input.supplierName,
    payment_method: 'Cash',
    payment_status: 'Paid',
    reference: null,
    notes: input.notes,
    expense_date: input.date,
    entry_kind: input.entryKind,
    entry_mode: input.entryMode,
    quantity: input.quantity,
    unit: input.unit,
    rate: input.rate,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: '2026-12-17T00:00:00Z',
    updated_at: '2026-12-17T00:00:00Z',
    deleted_at: null,
  });

  const rows = [
    toRow('exp-1', paymentInInput),
    toRow('exp-2', directExpenseInput),
    toRow('exp-3', cementExpenseInput),
    toRow('exp-4', paymentOutInput),
  ];

  const summary = siteAccounts.computeSiteAccountSummary({
    siteId: 'site-1',
    expenses: rows,
  });

  assert.equal(summary.paymentIn, 100000);
  assert.equal(summary.paymentOut, 40600);
  assert.equal(summary.projectCost.total, 30600);
  assert.equal(summary.balance, 59400);

  // Also verify duplicate prevention if a legacy cash transaction is linked
  const linkedDuplicateSummary = siteAccounts.computeSiteAccountSummary({
    siteId: 'site-1',
    expenses: [
      ...rows,
      {
        ...toRow('exp-dup', paymentOutInput),
        linked_cash_transaction_id: 'cash-1',
      },
    ],
    cashTransactions: [
      {
        id: 'cash-1',
        owner_id: 'owner-1',
        site_id: 'site-1',
        transaction_date: '2026-12-13',
        particulars: 'Legacy Cash Out',
        transaction_type: 'OUTWARD',
        amount: 10000,
        created_at: '2026-12-13T00:00:00Z',
        updated_at: '2026-12-13T00:00:00Z',
      },
    ],
  });
  assert.equal(linkedDuplicateSummary.excludedDuplicateCount, 1);
  // Legacy cash transaction adds 10000 once, linked expense adds 0
  assert.equal(linkedDuplicateSummary.paymentOut, 50600);

  // Verify ledger presentation for Payment In and Payment Out
  const ledger = siteAccounts.buildUnifiedLedgerEntries({ siteId: 'site-1', expenses: rows });
  const pInItem = ledger.find((i) => i.sourceId === 'exp-1');
  const pOutItem = ledger.find((i) => i.sourceId === 'exp-4');
  assert.ok(pInItem);
  assert.ok(pOutItem);

  const pInPres = siteAccountsLedger.getLedgerEntryPresentation(pInItem);
  assert.equal(pInPres.iconKind, 'receipt');
  assert.equal(pInPres.amountPrefix, '+');
  assert.equal(pInPres.amountTone, 'success');
  assert.equal(pInPres.typeLabel, 'Owner Receipt');
  assert.equal(pInPres.isEditable, true);

  const pOutPres = siteAccountsLedger.getLedgerEntryPresentation(pOutItem);
  assert.equal(pOutPres.iconKind, 'cash_out');
  assert.equal(pOutPres.amountPrefix, '-');
  assert.equal(pOutPres.amountTone, 'error');
  assert.equal(pOutPres.typeLabel, 'Payment Out');
  assert.equal(pOutPres.isEditable, true);
});

test('Phase 7: Accounts UI wires Payment In/Out actions, isolates payment editing from SiteQuickExpenseModal, and omits Paid/Unpaid/Pending UI', () => {
  const siteDetailsSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  const sitePaymentFormSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/forms/SitePaymentForm.tsx'),
    'utf8',
  );
  const quickExpenseModalSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteQuickExpenseModal.tsx'),
    'utf8',
  );
  const appLayoutSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(app)/_layout.tsx'),
    'utf8',
  );

  // Accounts tab has Add Expense action and routes site payments on edit
  assert.match(siteDetailsSrc, /title="Add Expense"/);
  assert.match(siteDetailsSrc, /isSitePaymentEntryKind\(entry\.entryKind\)/);
  assert.match(siteDetailsSrc, /pathname:\s*'\/\(app\)\/sites\/site-payment'/);

  // Route registered
  assert.match(appLayoutSrc, /name="sites\/site-payment"/);

  // SiteQuickExpenseModal guards against loading/saving payment_in or payment_out
  assert.match(
    quickExpenseModalSrc,
    /data\.entry_kind === 'payment_in' \|\| data\.entry_kind === 'payment_out'/,
  );

  // SitePaymentForm guards against non-payment entries and has no Paid/Unpaid/Pending/Mark as Paid UI
  assert.match(sitePaymentFormSrc, /!isSitePaymentEntryKind\(data\.entry_kind\)/);
  assert.doesNotMatch(sitePaymentFormSrc, /Mark as Paid|Unpaid|payment_status/i);
});
