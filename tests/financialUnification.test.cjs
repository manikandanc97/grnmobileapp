const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const moduleCache = new Map();

function loadTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (moduleCache.has(fullPath)) return moduleCache.get(fullPath);

  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });

  const mod = { exports: {} };
  moduleCache.set(fullPath, mod.exports);

  const customRequire = (specifier) => {
    if (specifier.startsWith('@/')) {
      const targetRel = specifier.slice(2);
      const candidates = [
        path.join('src', targetRel + '.ts'),
        path.join('src', targetRel + '.tsx'),
        path.join('src', targetRel, 'index.ts'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(path.join(ROOT, c))) {
          return loadTsModule(c);
        }
      }
      if (targetRel === 'constants/logoDataUri') {
        return { GRN_LOGO_BASE64: 'data:image/png;base64,AAAA' };
      }
    }
    if (specifier === 'react-native') return { Platform: { OS: 'ios' }, Share: {} };
    if (specifier === 'expo-print') return {};
    if (specifier === 'expo-sharing') return {};
    if (specifier === 'expo-file-system') return {};
    if (specifier === 'expo-file-system/legacy') return {};
    return require(specifier);
  };

  const fn = new Function('require', 'module', 'exports', outputText);
  fn(customRequire, mod, mod.exports);
  moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

const finance = loadTsModule('src/lib/finance.ts');
const siteAccounts = loadTsModule('src/lib/siteAccounts.ts');
const siteAccountsLedger = loadTsModule('src/lib/siteAccountsLedger.ts');
const siteAccountsReport = loadTsModule('src/lib/siteAccountsReport.ts');
const reportsCalculations = loadTsModule('src/lib/reportsCalculations.ts');
const weeklySalary = loadTsModule('src/lib/weeklySalaryCalculations.ts');

const SITE_ID = 'site-unify-1';
const OTHER_SITE_ID = 'site-unify-2';
const OWNER_ID = 'owner-1';

function makeLaborRow(overrides = {}) {
  return {
    id: 'lab-1',
    site_id: SITE_ID,
    owner_id: OWNER_ID,
    work_date: '2026-12-10',
    mason_count: 2,
    mason_rate: 1200,
    men_helper_count: 1,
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
    shift_counts: { mason: { '1.5': 1 } }, // 1 full + 1 at 1.5 = 2.5 shifts * 1200 = 3000
    lump_sum_entries: {
      _custom_works: [
        { key: 'custom:tile polishing', name: 'Tile Polishing', count: 2, rate: 900 },
      ],
    },
    created_at: '2026-12-10T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    ...overrides,
  };
}

function makeExpense(overrides = {}) {
  return {
    id: 'exp-1',
    site_id: SITE_ID,
    owner_id: OWNER_ID,
    title: 'Cement Purchase',
    amount: 25600,
    category: 'Materials',
    expense_date: '2026-12-10',
    vendor: 'UltraTech',
    payment_method: 'Cash',
    payment_status: 'Paid',
    notes: null,
    entry_kind: 'material_purchase',
    entry_mode: 'quantity_rate',
    quantity: 80,
    unit: 'Bags',
    rate: 320,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: '2026-12-10T08:00:00Z',
    updated_at: '2026-12-10T08:00:00Z',
    deleted_at: null,
    ...overrides,
  };
}

test('Budget: Project Budget and Remaining Budget reflect changes and stay separate from Total In', () => {
  const expenses = [
    makeExpense({ id: 'pi-1', title: 'Client Payment', entry_kind: 'payment_in', entry_mode: 'lump_sum', quantity: null, unit: null, rate: null, amount: 100000 }),
    makeExpense({ id: 'exp-mat', amount: 25600 }),
    makeExpense({ id: 'exp-other', title: 'JCB Hire', entry_kind: 'expense', entry_mode: 'lump_sum', quantity: null, unit: null, rate: null, amount: 5000 }),
  ];
  const laborRows = [makeLaborRow()]; // 3000 + 800 + 1800 = 5600

  const summary1 = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    projectBudget: 500000,
    expenses,
    laborRows,
  });

  // Total Expense = 25600 + 5000 + 5600 = 36200
  assert.equal(summary1.projectCost.total, 36200);
  assert.equal(summary1.budget.projectBudget, 500000);
  assert.equal(summary1.budget.remainingBudget, 463800);
  // Total In is strictly actual incoming payments (100000), NOT 500000
  assert.equal(summary1.paymentIn, 100000);

  // Budget change is reflected immediately without creating incoming payments
  const summary2 = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    projectBudget: 400000,
    expenses,
    laborRows,
  });
  assert.equal(summary2.budget.projectBudget, 400000);
  assert.equal(summary2.budget.remainingBudget, 363800);
  assert.equal(summary2.paymentIn, 100000);

  const budgetSummary = finance.calculateBudgetSummary(
    400000,
    summary2.projectCost.materials,
    summary2.projectCost.labourWages,
    summary2.projectCost.expenses,
  );
  assert.equal(budgetSummary.totalSpent, summary2.projectCost.total);
  assert.equal(budgetSummary.remainingBudget, summary2.budget.remainingBudget);
});

test('Labour Integration: work-wise entries, custom works, edits, deletions, and settled-week lock', () => {
  const labor1 = makeLaborRow({ id: 'lab-1', work_date: '2026-12-10' });
  const laborHistorical = makeLaborRow({
    id: 'lab-hist',
    work_date: '2026-11-15',
    mason_count: 1,
    mason_rate: 1000,
    men_helper_count: 0,
    shift_counts: {},
    lump_sum_entries: {},
  });

  const entries = siteAccounts.buildUnifiedLedgerEntries({
    siteId: SITE_ID,
    laborRows: [labor1, laborHistorical],
  });

  const accountsLedger = siteAccountsLedger.filterAccountsLedgerEntries(entries);
  // 1 daily labour summary on 2026-12-10 + 1 daily labour summary on 2026-11-15 = 2
  assert.equal(accountsLedger.length, 2);

  const dayEntry = accountsLedger.find((e) => e.date === '2026-12-10');
  assert.ok(dayEntry);
  assert.equal(dayEntry.description, 'Labour');
  assert.equal(dayEntry.amount, 5600);
  assert.equal(dayEntry.cashImpact, 'none');
  assert.equal(dayEntry.costImpact, 5600);

  const presentation = siteAccountsLedger.getLedgerEntryPresentation(dayEntry);
  assert.equal(presentation.amountPrefix, '');

  // Edit attendance -> reflected automatically
  const editedLabor1 = makeLaborRow({
    id: 'lab-1',
    work_date: '2026-12-10',
    mason_count: 3,
    shift_counts: {},
  });
  const afterEdit = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    laborRows: [editedLabor1, laborHistorical],
  });
  // 3*1200 + 1*800 + 2*900 + 1*1000 = 3600 + 800 + 1800 + 1000 = 7200
  assert.equal(afterEdit.projectCost.labourWages, 7200);

  // Delete attendance -> reflected automatically
  const afterDelete = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    laborRows: [laborHistorical],
  });
  assert.equal(afterDelete.projectCost.labourWages, 1000);

  // Settled-week protection still locks settled dates
  const settlements = [
    {
      id: 'set-1',
      site_id: SITE_ID,
      owner_id: OWNER_ID,
      week_start: '2026-12-07',
      week_end: '2026-12-13',
      work_group: 'all',
      deleted_at: null,
    },
  ];
  assert.ok(weeklySalary.isDateLockedBySettlement(settlements, SITE_ID, '2026-12-10'));
  assert.equal(weeklySalary.isDateLockedBySettlement(settlements, SITE_ID, '2026-11-15'), null);
});

test('Advance deductions, salary settlement, and duplicate prevention', () => {
  const laborRows = [
    makeLaborRow({
      id: 'lab-w1',
      work_date: '2026-12-10',
      mason_count: 2,
      mason_rate: 1200,
      men_helper_count: 0,
      shift_counts: {},
      lump_sum_entries: {},
    }), // wages = 2400
  ];

  const expenses = [
    // Cash In
    makeExpense({
      id: 'in-1',
      title: 'Client Advance',
      entry_kind: 'payment_in',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      amount: 10000,
    }),
    // Labour Advance (cash out once, no project cost)
    makeExpense({
      id: 'adv-1',
      title: 'Mason Advance',
      entry_kind: 'labour_advance',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      amount: 1000,
    }),
    // Weekly Salary Settlement = net 1400 after deducting 1000 advance (cash out once, no project cost)
    makeExpense({
      id: 'sal-1',
      title: 'Weekly Salary Settlement',
      entry_kind: 'labour_settlement',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      amount: 1400,
    }),
    // Linked duplicate cash record (must be excluded from cash out)
    makeExpense({
      id: 'dup-1',
      title: 'Duplicate Linked Payment',
      entry_kind: 'payment_out',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      amount: 5000,
      linked_cash_transaction_id: 'cash-1',
    }),
  ];

  const summary = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    projectBudget: 50000,
    expenses,
    laborRows,
    cashTransactions: [
      {
        id: 'cash-1',
        site_id: SITE_ID,
        owner_id: OWNER_ID,
        transaction_date: '2026-12-10',
        transaction_type: 'OUTWARD',
        particulars: 'Diesel',
        amount: 5000,
        remarks: null,
        created_at: '2026-12-10T09:00:00Z',
        updated_at: '2026-12-10T09:00:00Z',
        deleted_at: null,
      },
    ],
  });

  // Expense is strictly accrued wages (2400) - NOT duplicated by advance (1000) or settlement (1400)
  assert.equal(summary.projectCost.labourWages, 2400);
  assert.equal(summary.projectCost.expenses, 0);
  assert.equal(summary.projectCost.total, 2400);

  // Total In = 10000, Total Out = 1000 + 1400 + 5000 = 7400 (dup-1 excluded)
  assert.equal(summary.paymentIn, 10000);
  assert.equal(summary.paymentOut, 7400);
  assert.equal(summary.balance, 2600);
  assert.equal(summary.excludedDuplicateCount, 1);
  assert.equal(summary.labour.netBalance, 0);
});

test('Consistency: Accounts, Reports, Search/Filter, and Exports match canonical totals', () => {
  const expenses = [
    makeExpense({ id: 'in-1', title: 'Client Payment', entry_kind: 'payment_in', entry_mode: 'lump_sum', quantity: null, unit: null, rate: null, amount: 50000 }),
    makeExpense({ id: 'mat-1', title: 'Cement', entry_kind: 'material_purchase', amount: 25600 }),
    makeExpense({ id: 'exp-1', title: 'JCB Hire', entry_kind: 'expense', entry_mode: 'lump_sum', quantity: null, unit: null, rate: null, amount: 5000 }),
    makeExpense({ id: 'adv-1', title: 'Mason Advance', entry_kind: 'labour_advance', entry_mode: 'lump_sum', quantity: null, unit: null, rate: null, amount: 1000 }),
    makeExpense({ id: 'other-site', site_id: OTHER_SITE_ID, title: 'Other Site Expense', entry_kind: 'expense', entry_mode: 'lump_sum', quantity: null, unit: null, rate: null, amount: 99999 }),
  ];
  const laborRows = [makeLaborRow({ id: 'lab-1', site_id: SITE_ID })]; // 5600

  const canonical = siteAccounts.computeSiteAccountSummary({
    siteId: SITE_ID,
    projectBudget: 200000,
    expenses,
    laborRows,
  });

  const reportSummary = reportsCalculations.aggregateSiteCostSummary({
    sites: [{ id: SITE_ID, name: 'Site A' }],
    selectedSiteId: SITE_ID,
    laborRows,
    materials: [],
    expenses,
  });

  assert.equal(reportSummary.length, 1);
  assert.equal(reportSummary[0].material, canonical.projectCost.materials);
  assert.equal(reportSummary[0].labor, canonical.projectCost.labourWages);
  assert.equal(reportSummary[0].expense, canonical.projectCost.expenses);
  assert.equal(reportSummary[0].total, canonical.projectCost.total);

  // Search & filter include labour entries
  const allEntries = siteAccountsLedger.filterAccountsLedgerEntries(
    siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_ID, expenses, laborRows }),
  );
  const searchLabour = siteAccountsLedger.filterSiteAccountLedgerEntries(allEntries, {
    query: 'labour',
    transactionType: 'all',
    dateRange: 'all',
    customStartDate: null,
    customEndDate: null,
  });
  assert.ok(searchLabour.some((i) => i.entryKind === 'labour_wages' && i.description === 'Labour'));
  const searchMason = siteAccountsLedger.filterSiteAccountLedgerEntries(allEntries, {
    query: 'mason',
    transactionType: 'all',
    dateRange: 'all',
    customStartDate: null,
    customEndDate: null,
  });
  assert.ok(searchMason.some((i) => i.entryKind === 'labour_advance'));

  const expensesOnly = siteAccountsLedger.filterSiteAccountLedgerEntries(allEntries, {
    query: '',
    transactionType: 'expenses',
    dateRange: 'all',
    customStartDate: null,
    customEndDate: null,
  });
  assert.ok(expensesOnly.some((i) => i.entryKind === 'labour_wages'));
  const filteredSummary = siteAccountsLedger.computeFilteredLedgerSummary(expensesOnly);
  assert.equal(filteredSummary.expensesTotal, canonical.projectCost.total);

  // Exports include labour entries
  const reportData = siteAccountsReport.prepareSiteAccountsReportData({
    siteId: SITE_ID,
    siteName: 'Site A',
    scope: 'full',
    filters: siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries: allEntries,
  });
  const csv = siteAccountsReport.buildSiteAccountsReportCsv(reportData);
  assert.ok(csv.rows.some((r) => String(r[1]).includes('Labour') && Number(r[4] || 0) >= 5600 || String(r[2]).includes('Labour')));
  const html = siteAccountsReport.buildSiteAccountsReportPdfHtml(reportData);
  assert.ok(html.includes('Labour') && html.includes('5,600'));
});
