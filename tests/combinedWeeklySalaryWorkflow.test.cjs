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

function loadWorkflowModules() {
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const exportUtils = {
    escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    sanitizeExportFilenameBase: (s, fallback) => String(s || fallback || 'export').replace(/[^a-zA-Z0-9_-]+/g, '_'),
  };
  const weeklySalaryCalculations = loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
  });
  const siteAccountsLedger = loadTs('src/lib/siteAccountsLedger.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });
  const siteAccountsReport = loadTs('src/lib/siteAccountsReport.ts', {
    '@/constants/logoDataUri': { GRN_LOGO_BASE64: '' },
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });
  const reportsCalculations = loadTs('src/lib/reportsCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });

  return {
    dateUtils,
    finance,
    laborShifts,
    weeklySalaryCalculations,
    siteAccounts,
    siteAccountsLedger,
    siteAccountsReport,
    reportsCalculations,
  };
}

function createSalaryServiceHarness() {
  const mods = loadWorkflowModules();
  const settlementsDb = new Map();
  const expensesDb = new Map();
  const storageMap = new Map();

  const supabaseStub = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'owner-1' } } } }),
    },
    from(table) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        is() {
          return this;
        },
        order() {
          return this;
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then(resolve) {
          if (table === 'weekly_labour_settlements') {
            resolve({
              data: Array.from(settlementsDb.values()).filter((s) => !s.deleted_at),
              error: null,
            });
          } else {
            resolve({ data: [], error: null });
          }
        },
      };
    },
    rpc: async (fnName, params) => {
      if (fnName === 'record_weekly_labour_settlement') {
        const idemHit = Array.from(settlementsDb.values()).find(
          (s) => !s.deleted_at && s.idempotency_key === params.p_idempotency_key,
        );
        if (idemHit) {
          return { data: idemHit, error: null };
        }

        const breakdown = Array.isArray(params.p_work_breakdown) ? params.p_work_breakdown : [];
        const labels = breakdown
          .filter((b) => (b.salaryPayment ?? b.amount ?? 0) > 0)
          .map((b) => b.label);
        const weekLabel = mods.weeklySalaryCalculations.formatCompactWeekRangeLabel(
          params.p_week_start,
          params.p_week_end,
        );

        let expenseId = null;
        if (params.p_net_paid > 0) {
          expenseId = params.p_expense_id || `exp-${expensesDb.size + 1}`;
          expensesDb.set(expenseId, {
            id: expenseId,
            owner_id: 'owner-1',
            site_id: params.p_site_id,
            title: 'Weekly Salary',
            amount: params.p_net_paid,
            category: 'Labor',
            expense_date: params.p_settlement_date,
            vendor: labels.length > 0 ? `${labels.join(' & ')} · ${weekLabel}` : `Weekly Labour · ${weekLabel}`,
            payment_method: params.p_payment_method || 'Cash',
            payment_status: 'Paid',
            entry_kind: 'labour_settlement',
            entry_mode: 'lump_sum',
            linked_material_id: null,
            linked_expense_id: null,
            linked_cash_transaction_id: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            deleted_at: null,
          });
        }

        const row = {
          id: params.p_settlement_id,
          owner_id: 'owner-1',
          site_id: params.p_site_id,
          week_start: params.p_week_start,
          week_end: params.p_week_end,
          week_preset: params.p_week_preset,
          start_weekday: params.p_start_weekday,
          end_weekday: params.p_end_weekday,
          work_group: params.p_work_group,
          gross_wages: params.p_gross_wages,
          advances_deducted: params.p_advances_deducted,
          net_paid: params.p_net_paid,
          excess_advance: params.p_excess_advance,
          settlement_date: params.p_settlement_date,
          payment_method: params.p_payment_method,
          notes: params.p_notes,
          expense_id: expenseId,
          advance_deductions: params.p_advance_deductions,
          work_breakdown: params.p_work_breakdown,
          daily_snapshot: params.p_daily_snapshot,
          idempotency_key: params.p_idempotency_key,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          deleted_at: null,
        };
        settlementsDb.set(row.id, row);
        return { data: row, error: null };
      }

      if (fnName === 'reverse_weekly_labour_settlement') {
        const existing = settlementsDb.get(params.p_settlement_id);
        if (!existing || existing.deleted_at) {
          return { data: null, error: { message: 'SETTLEMENT_NOT_FOUND' } };
        }
        const now = new Date().toISOString();
        existing.deleted_at = now;
        if (existing.expense_id && expensesDb.has(existing.expense_id)) {
          expensesDb.get(existing.expense_id).deleted_at = now;
        }
        return { data: existing, error: null };
      }

      return { data: null, error: null };
    },
  };

  let seq = 0;
  const weeklySalaryService = loadTs('src/services/weeklySalary.ts', {
    '@/lib/supabase': { supabase: supabaseStub },
    '@/lib/weeklySalaryCalculations': mods.weeklySalaryCalculations,
    '@/lib/finance': mods.finance,
    '@/lib/dataSync': { dataSync: { isStale: () => false, notify: () => {} } },
    '@/lib/requestCache': {
      bumpMutationEpoch: () => {},
      dedupeInFlight: async (_u, _k, fn) => fn(),
      getWithShortTtl: async (_u, _k, _t, fn) => fn(),
      invalidateRequestCache: () => {},
    },
    './offlineStorage': {
      offlineStorage: {
        get: async (_u, k) => storageMap.get(k) ?? null,
        set: async (_u, k, v) => storageMap.set(k, { data: v, cachedAt: new Date().toISOString() }),
        remove: async (_u, k) => storageMap.delete(k),
      },
    },
    './offlineQueue': {
      offlineQueue: { enqueue: async () => {} },
      generateUUID: () => `uuid-${++seq}`,
    },
    './networkStatus': {
      networkStatus: { getNetworkState: () => ({ isConnected: true }) },
    },
    './expenses': {
      softDeleteExpense: async () => {},
      upsertExpenseInOfflineCaches: async () => {},
    },
  });

  return {
    ...mods,
    weeklySalaryService,
    settlementsDb,
    expensesDb,
  };
}

function makeLaborRow(siteId, workDate, overrides = {}) {
  return {
    id: `lab-${siteId}-${workDate}`,
    owner_id: 'owner-1',
    site_id: siteId,
    work_date: workDate,
    mason_count: 0,
    mason_rate: 1000,
    men_helper_count: 0,
    men_helper_rate: 0,
    women_helper_count: 0,
    women_helper_rate: 0,
    painter_count: 0,
    painter_rate: 1000,
    carpenter_count: 0,
    carpenter_rate: 0,
    plumber_count: 0,
    plumber_rate: 0,
    electrician_count: 0,
    electrician_rate: 0,
    bar_bender_count: 0,
    bar_bender_rate: 0,
    welder_count: 0,
    welder_rate: 0,
    flooring_count: 0,
    flooring_rate: 0,
    shift_counts: null,
    lump_sum_entries: null,
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-14T10:00:00Z',
    ...overrides,
  };
}

function makeExpenseRow(id, siteId, overrides = {}) {
  return {
    id,
    owner_id: 'owner-1',
    site_id: siteId,
    title: 'Expense',
    amount: 0,
    category: 'General',
    expense_date: '2026-12-15',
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
    created_at: '2026-12-15T10:00:00Z',
    updated_at: '2026-12-15T10:00:00Z',
    deleted_at: null,
    ...overrides,
  };
}

test('Section 15 regression: cash-based workflow, combined weekly salary payment, search, export, and idempotent retry', async () => {
  const h = createSalaryServiceHarness();
  const SITE_1 = 'site-1';

  // 1. Owner Receipt: ₹1,00,000
  const receipt = makeExpenseRow('exp-rcpt-1', SITE_1, {
    title: 'Owner Receipt',
    amount: 100000,
    entry_kind: 'payment_in',
    expense_date: '2026-12-14',
  });
  h.expensesDb.set(receipt.id, receipt);

  // 2. Masonry attendance wages: ₹30,000; Painting attendance wages: ₹12,000
  const laborRows = [
    makeLaborRow(SITE_1, '2026-12-14', {
      mason_count: 10,
      mason_rate: 1000, // ₹10,000
      painter_count: 4,
      painter_rate: 1000, // ₹4,000
    }),
    makeLaborRow(SITE_1, '2026-12-15', {
      mason_count: 10,
      mason_rate: 1000, // ₹10,000
      painter_count: 4,
      painter_rate: 1000, // ₹4,000
    }),
    makeLaborRow(SITE_1, '2026-12-16', {
      mason_count: 10,
      mason_rate: 1000, // ₹10,000
      painter_count: 4,
      painter_rate: 1000, // ₹4,000
    }),
  ];

  // After recording attendance: Total Expense = ₹0, Balance = ₹1,00,000, no attendance rows in All Entries
  let allExpenses = Array.from(h.expensesDb.values());
  let summary = h.siteAccounts.computeSiteAccountSummary({
    siteId: SITE_1,
    projectBudget: 200000,
    expenses: allExpenses,
    laborRows,
  });
  assert.equal(summary.paymentIn, 100000);
  assert.equal(summary.paymentOut, 0);
  assert.equal(summary.balance, 100000);

  let ledger = h.siteAccountsLedger.filterAccountsLedgerEntries(
    h.siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_1, expenses: allExpenses, laborRows }),
  );
  assert.equal(ledger.some((i) => i.entryKind === 'labour_wages'), false);
  assert.equal(ledger.length, 1);

  // 3. Masonry Advance: ₹5,000 -> Total Expense: ₹5,000, Balance: ₹95,000
  const masonryAdvance = makeExpenseRow('exp-adv-1', SITE_1, {
    title: 'Masonry Advance',
    amount: 5000,
    entry_kind: 'labour_advance',
    expense_date: '2026-12-15',
    notes: '[work_group:masonry]',
  });
  h.expensesDb.set(masonryAdvance.id, masonryAdvance);

  allExpenses = Array.from(h.expensesDb.values());
  summary = h.siteAccounts.computeSiteAccountSummary({
    siteId: SITE_1,
    projectBudget: 200000,
    expenses: allExpenses,
    laborRows,
  });
  assert.equal(summary.paymentOut, 5000);
  assert.equal(summary.balance, 95000);

  // 4. Cement Payment: ₹10,000 -> Total Expense: ₹15,000, Balance: ₹85,000
  const cementExpense = makeExpenseRow('exp-cem-1', SITE_1, {
    title: 'Cement Payment',
    amount: 10000,
    entry_kind: 'material_purchase',
    expense_date: '2026-12-16',
    vendor: 'UltraTech',
  });
  h.expensesDb.set(cementExpense.id, cementExpense);

  allExpenses = Array.from(h.expensesDb.values());
  summary = h.siteAccounts.computeSiteAccountSummary({
    siteId: SITE_1,
    projectBudget: 200000,
    expenses: allExpenses,
    laborRows,
  });
  assert.equal(summary.paymentOut, 15000);
  assert.equal(summary.balance, 85000);

  // 5. Weekly Salary calculations: Masonry payable ₹25,000, Painting payable ₹12,000, Combined ₹37,000
  const config = h.weeklySalaryCalculations.getPresetWeekConfig('monday_saturday');
  const weeks = h.weeklySalaryCalculations.getWeeksForMonth(2026, 11, config);
  const targetWeek = weeks.find((w) => w.weekStartYmd === '2026-12-14');
  assert.ok(targetWeek);

  const recordByDate = new Map(laborRows.map((r) => [r.work_date, r]));
  const workBreakdown = h.weeklySalaryCalculations.computeWeeklyWorkBreakdown(targetWeek.dates, recordByDate, 0);
  let advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: allExpenses,
    priorSettlements: [],
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });

  assert.equal(advSummary.byWorkGroup.masonry.grossWages, 30000);
  assert.equal(advSummary.byWorkGroup.masonry.advancesDeducted, 5000);
  assert.equal(advSummary.byWorkGroup.masonry.netSalary, 25000);

  assert.equal(advSummary.byWorkGroup.painting.grossWages, 12000);
  assert.equal(advSummary.byWorkGroup.painting.advancesDeducted, 0);
  assert.equal(advSummary.byWorkGroup.painting.netSalary, 12000);
  assert.equal(advSummary.netSalary, 37000);

  // 6. Confirm both work groups together (with idempotent retry)
  const payload = {
    siteId: SITE_1,
    siteName: 'Test Site',
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'masonry,painting',
    grossWages: 42000,
    advancesDeducted: 5000,
    netPaid: 37000,
    excessAdvance: 0,
    settlementDate: '2026-12-19',
    advanceDeductions: advSummary.newDeductions,
    workBreakdown: workBreakdown.workGroups.map((wg) => ({
      ...wg,
      grossWages: advSummary.byWorkGroup[wg.key].grossWages,
      advancesDeducted: advSummary.byWorkGroup[wg.key].newAdvancesDeducted,
      salaryPayment: advSummary.byWorkGroup[wg.key].netSalary,
    })),
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'batch-idem-1',
  };

  const batch1 = await h.weeklySalaryService.recordWeeklyLabourSettlement(payload);
  const batchRetry = await h.weeklySalaryService.recordWeeklyLabourSettlement(payload);
  assert.equal(batchRetry.id, batch1.id);

  // 7. Verify expected results
  allExpenses = Array.from(h.expensesDb.values());
  const activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  assert.equal(activeSettlements.length, 1);

  summary = h.siteAccounts.computeSiteAccountSummary({
    siteId: SITE_1,
    projectBudget: 200000,
    expenses: allExpenses,
    laborRows,
  });
  assert.equal(summary.paymentIn, 100000);
  assert.equal(summary.paymentOut, 52000);
  assert.equal(summary.balance, 48000);
  assert.equal(summary.cashOutflows.total, 52000);
  assert.equal(summary.cashOutflows.labour, 42000); // 5,000 advance + 37,000 salary payment
  assert.equal(summary.cashOutflows.materials, 10000);

  ledger = h.siteAccountsLedger.filterAccountsLedgerEntries(
    h.siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_1, expenses: allExpenses, laborRows }),
  );
  assert.equal(ledger.length, 4);
  const salaryEntry = ledger.find((i) => i.entryKind === 'labour_settlement');
  assert.ok(salaryEntry);
  assert.equal(salaryEntry.description, 'Weekly Salary');
  assert.equal(salaryEntry.amount, 37000);
  assert.match(salaryEntry.supplierName, /Masonry & Painting/);

  // Remaining salary for both groups is ₹0
  advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: allExpenses,
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  assert.equal(advSummary.byWorkGroup.masonry.netSalary, 0);
  assert.equal(advSummary.byWorkGroup.painting.netSalary, 0);
  assert.equal(advSummary.netSalary, 0);
  assert.equal(advSummary.previouslyPaid, 37000);

  // 8. Search for Masonry or Painting finds combined Weekly Salary entry once
  const masonrySearch = h.siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    query: 'Masonry',
    transactionType: 'all',
    dateRange: 'all',
    customStartDate: null,
    customEndDate: null,
  });
  assert.equal(masonrySearch.filter((i) => i.entryKind === 'labour_settlement').length, 1);

  const paintingSearch = h.siteAccountsLedger.filterSiteAccountLedgerEntries(ledger, {
    query: 'Painting',
    transactionType: 'all',
    dateRange: 'all',
    customStartDate: null,
    customEndDate: null,
  });
  assert.equal(paintingSearch.length, 1);
  assert.equal(paintingSearch[0].id, salaryEntry.id);

  // 9. Export totals match displayed report (no double-counting)
  const reportData = h.siteAccountsReport.prepareSiteAccountsReportData({
    siteId: SITE_1,
    siteName: 'Test Site',
    scope: 'full',
    filters: h.siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries: ledger,
  });
  assert.equal(reportData.summary.paymentIn, 100000);
  assert.equal(reportData.summary.paymentOut, 52000);
  assert.equal(reportData.summary.balance, 48000);

  // 10. Reports aggregation matches cash-based outflows
  const reportSummary = h.reportsCalculations.aggregateSiteCostSummary({
    sites: [{ id: SITE_1, name: 'Test Site' }],
    selectedSiteId: SITE_1,
    laborRows,
    materials: [],
    expenses: allExpenses,
  });
  assert.equal(reportSummary[0].total, 52000);
  assert.equal(reportSummary[0].labor, 42000);
  assert.equal(reportSummary[0].material, 10000);
});

test('Separate group payments in same week and reversal restore remaining salary accurately', async () => {
  const h = createSalaryServiceHarness();
  const SITE_1 = 'site-1';
  const laborRows = [
    makeLaborRow(SITE_1, '2026-12-14', { mason_count: 5, mason_rate: 1000, painter_count: 3, painter_rate: 1000 }),
  ];
  const config = h.weeklySalaryCalculations.getPresetWeekConfig('monday_saturday');
  const weeks = h.weeklySalaryCalculations.getWeeksForMonth(2026, 11, config);
  const targetWeek = weeks.find((w) => w.weekStartYmd === '2026-12-14');
  const recordByDate = new Map(laborRows.map((r) => [r.work_date, r]));
  const workBreakdown = h.weeklySalaryCalculations.computeWeeklyWorkBreakdown(targetWeek.dates, recordByDate, 0);

  // Pay Masonry only first
  const batchMasonry = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'masonry',
    grossWages: 5000,
    advancesDeducted: 0,
    netPaid: 5000,
    excessAdvance: 0,
    settlementDate: '2026-12-18',
    advanceDeductions: [],
    workBreakdown: [{ ...workBreakdown.workGroups.find((g) => g.key === 'masonry'), grossWages: 5000, advancesDeducted: 0, salaryPayment: 5000 }],
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'sep-1',
  });

  // Remaining salary: Masonry 0, Painting 3000
  let activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  let advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: [],
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  assert.equal(advSummary.byWorkGroup.masonry.netSalary, 0);
  assert.equal(advSummary.byWorkGroup.painting.netSalary, 3000);

  // Pay Painting separately
  await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'painting',
    grossWages: 3000,
    advancesDeducted: 0,
    netPaid: 3000,
    excessAdvance: 0,
    settlementDate: '2026-12-19',
    advanceDeductions: [],
    workBreakdown: [{ ...workBreakdown.workGroups.find((g) => g.key === 'painting'), grossWages: 3000, advancesDeducted: 0, salaryPayment: 3000 }],
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'sep-2',
  });

  activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  assert.equal(activeSettlements.length, 2);
  assert.equal(Array.from(h.expensesDb.values()).filter((e) => !e.deleted_at).length, 2);

  // Reverse Masonry batch -> Masonry remaining salary restored to 5000, Painting stays 0
  await h.weeklySalaryService.reverseWeeklyLabourSettlement({ settlement: batchMasonry, reason: 'Correction' });
  activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: [],
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  assert.equal(advSummary.byWorkGroup.masonry.netSalary, 5000);
  assert.equal(advSummary.byWorkGroup.painting.netSalary, 0);
});

test('Zero budget, overspending, and negative balance edge cases', () => {
  const { siteAccounts, finance } = loadWorkflowModules();

  const summary = siteAccounts.computeSiteAccountSummary({
    siteId: 'site-z',
    projectBudget: 0,
    expenses: [
      makeExpenseRow('e1', 'site-z', { amount: 1000, entry_kind: 'payment_in' }),
      makeExpenseRow('e2', 'site-z', { amount: 2500, entry_kind: 'expense' }),
    ],
  });

  assert.equal(summary.paymentIn, 1000);
  assert.equal(summary.paymentOut, 2500);
  assert.equal(summary.balance, -1500);

  const budget = finance.calculateBudgetSummary(0, 0, 0, 2500);
  assert.equal(budget.usagePercent, 0);
  assert.equal(budget.remainingBudget, -2500);

  const overBudget = finance.calculateBudgetSummary(2000, 0, 0, 2500);
  assert.equal(overBudget.usagePercent, 125);
  assert.equal(overBudget.status, 'Exceeded');
});

test('Simplified Weekly Salary workflow: automatic inclusion of Masonry (16900), Painting (915), Centering (2300) = 20115 and no manual selection UI', async () => {
  const h = createSalaryServiceHarness();
  const SITE_1 = 'site-simplified';

  // Verify SiteWeeklySalaryView has no manual selection checkboxes, selection state, or selected-group counters
  const weeklyViewSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteWeeklySalaryView.tsx'),
    'utf8',
  );
  assert.equal(weeklyViewSrc.includes('accessibilityRole="checkbox"'), false);
  assert.equal(weeklyViewSrc.includes('deselectedByScope'), false);
  assert.equal(weeklyViewSrc.includes('toggleGroupSelected'), false);
  assert.equal(weeklyViewSrc.includes('work groups selected'), false);
  assert.equal(weeklyViewSrc.includes('No work groups selected'), false);
  assert.ok(weeklyViewSrc.includes('eligibleWorkGroups'));

  // Owner receipt: ₹50,000
  h.expensesDb.set(
    'exp-rcpt-s1',
    makeExpenseRow('exp-rcpt-s1', SITE_1, {
      title: 'Owner Receipt',
      amount: 50000,
      entry_kind: 'payment_in',
      expense_date: '2026-12-14',
    }),
  );

  // Masonry: gross ₹20,000 (adv ₹2,000 + prev paid ₹1,100 -> payable ₹16,900)
  // Painting: gross ₹915 (payable ₹915)
  // Centering (custom): gross ₹2,300 (payable ₹2,300)
  const laborRows = [
    makeLaborRow(SITE_1, '2026-12-14', {
      mason_count: 10,
      mason_rate: 2000,
      painter_count: 1,
      painter_rate: 915,
      lump_sum_entries: {
        _custom_works: [
          {
            key: 'custom:centering',
            name: 'Centering',
            count: 2,
            rate: 1150,
          },
        ],
      },
    }),
  ];

  h.expensesDb.set(
    'exp-adv-mason',
    makeExpenseRow('exp-adv-mason', SITE_1, {
      title: 'Masonry Advance',
      amount: 2000,
      entry_kind: 'labour_advance',
      expense_date: '2026-12-14',
      notes: '[work_group:masonry]',
    }),
  );

  const config = h.weeklySalaryCalculations.getPresetWeekConfig('monday_saturday');
  const weeks = h.weeklySalaryCalculations.getWeeksForMonth(2026, 11, config);
  const targetWeek = weeks.find((w) => w.weekStartYmd === '2026-12-14');
  assert.ok(targetWeek);

  const recordByDate = new Map(laborRows.map((r) => [r.work_date, r]));
  const workBreakdown = h.weeklySalaryCalculations.computeWeeklyWorkBreakdown(targetWeek.dates, recordByDate, 0);

  // Previously recorded partial payment for Masonry of ₹1,100 (plus ₹2,000 advance already deducted in that batch)
  await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    siteName: 'Simplified Site',
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'masonry',
    grossWages: 20000,
    advancesDeducted: 2000,
    netPaid: 1100,
    excessAdvance: 0,
    settlementDate: '2026-12-15',
    advanceDeductions: [{ expenseId: 'exp-adv-mason', deductedAmount: 2000 }],
    workBreakdown: [
      {
        ...workBreakdown.workGroups.find((g) => g.key === 'masonry'),
        grossWages: 20000,
        advancesDeducted: 2000,
        salaryPayment: 1100,
      },
    ],
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'prev-mason-1',
  });

  let activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  let allExpenses = Array.from(h.expensesDb.values());

  let advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: allExpenses,
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });

  const eligibleGroups = workBreakdown.workGroups
    .map((wg) => advSummary.byWorkGroup[wg.key])
    .filter((item) => item && item.netSalary > 0);

  assert.equal(eligibleGroups.length, 3);
  assert.equal(advSummary.byWorkGroup.masonry.netSalary, 16900);
  assert.equal(advSummary.byWorkGroup.painting.netSalary, 915);
  assert.equal(advSummary.byWorkGroup['custom:centering'].netSalary, 2300);
  assert.equal(advSummary.netSalary, 20115);

  const combinedTotal = h.finance.roundCurrency(
    h.finance.sumCurrency(eligibleGroups.map((g) => g.netSalary)),
  );
  assert.equal(combinedTotal, 20115);

  // Record one combined payment batch for all automatically included eligible work groups
  await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    siteName: 'Simplified Site',
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: eligibleGroups.map((g) => g.key).join(','),
    grossWages: h.finance.roundCurrency(h.finance.sumCurrency(eligibleGroups.map((g) => g.grossWages))),
    advancesDeducted: h.finance.roundCurrency(h.finance.sumCurrency(eligibleGroups.map((g) => g.newAdvancesDeducted))),
    netPaid: combinedTotal,
    excessAdvance: 0,
    settlementDate: '2026-12-18',
    advanceDeductions: eligibleGroups.flatMap((g) => g.newDeductions),
    workBreakdown: eligibleGroups.map((g) => ({
      ...workBreakdown.workGroups.find((wg) => wg.key === g.key),
      grossWages: g.grossWages,
      advancesDeducted: g.newAdvancesDeducted,
      salaryPayment: g.netSalary,
    })),
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'combined-20115',
  });

  activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  allExpenses = Array.from(h.expensesDb.values());

  // Financial summary updates: 2,000 advance + 1,100 prior + 20,115 combined = 23,215 outflow; balance = 26,785
  const siteSummary = h.siteAccounts.computeSiteAccountSummary({
    siteId: SITE_1,
    projectBudget: 100000,
    expenses: allExpenses,
    laborRows,
  });
  assert.equal(siteSummary.paymentIn, 50000);
  assert.equal(siteSummary.paymentOut, 23215);
  assert.equal(siteSummary.balance, 26785);

  // All Entries shows the combined Weekly Salary entry of ₹20,115
  const ledger = h.siteAccountsLedger.filterAccountsLedgerEntries(
    h.siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_1, expenses: allExpenses, laborRows }),
  );
  const combinedEntry = ledger.find((i) => i.entryKind === 'labour_settlement' && i.amount === 20115);
  assert.ok(combinedEntry);
  assert.equal(combinedEntry.description, 'Weekly Salary');
  assert.match(combinedEntry.supplierName, /Masonry/);
  assert.match(combinedEntry.supplierName, /Painting/);
  assert.match(combinedEntry.supplierName, /Centering/);

  // Remaining salary is now ₹0 across all groups (Pay Salary action hidden)
  advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: allExpenses,
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  assert.equal(advSummary.netSalary, 0);
  assert.equal(advSummary.byWorkGroup.masonry.netSalary, 0);
  assert.equal(advSummary.byWorkGroup.painting.netSalary, 0);
  assert.equal(advSummary.byWorkGroup['custom:centering'].netSalary, 0);
});

test('Simplified Weekly Salary Details UI and Delete Entry reversal restore advances, remaining salary, and totals without duplication', async () => {
  const detailsSheetSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteAccountEntryDetailsSheet.tsx'),
    'utf8',
  );
  const ledgerRowSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteAccountLedgerRow.tsx'),
    'utf8',
  );
  const siteScreenSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'app', '(app)', 'sites', '[id].tsx'),
    'utf8',
  );

  // Removed Edit Settlement, dedicated edit form, Protected badge, lock icon, and technical warning
  assert.equal(detailsSheetSrc.includes('Edit Settlement'), false);
  assert.equal(detailsSheetSrc.includes('Reverse Settlement'), false);
  assert.equal(detailsSheetSrc.includes('Protected'), false);
  assert.equal(ledgerRowSrc.includes('Edit Settlement'), false);
  assert.equal(ledgerRowSrc.includes('Reverse Settlement'), false);
  assert.equal(siteScreenSrc.includes('SiteSettlementCorrectionModal'), false);
  assert.equal(
    fs.existsSync(path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteSettlementCorrectionModal.tsx')),
    false,
  );

  // Kept Delete Entry + Close, compact date formatting, and clear non-bank-transfer confirmation
  assert.ok(detailsSheetSrc.includes('title="Delete Entry"'));
  assert.ok(detailsSheetSrc.includes('title="Close"'));
  assert.ok(detailsSheetSrc.includes('formatSalaryPeriodLabel'));
  assert.ok(detailsSheetSrc.includes('formatDateHuman'));
  assert.ok(detailsSheetSrc.includes('wg.advancesDeducted > 0'));
  assert.ok(siteScreenSrc.includes('not an actual bank or cash transfer'));
  assert.ok(siteScreenSrc.includes('confirmText="Delete Entry"'));

  const SITE_1 = 'site-1';
  const OWNER_ID = 'owner-1';
  const h = createSalaryServiceHarness();
  const config = h.weeklySalaryCalculations.getPresetWeekConfig('sunday_saturday');
  const monthWeeks = h.weeklySalaryCalculations.getWeeksForMonth(2026, 11, config);
  const targetWeek = monthWeeks.find((w) => w.weekStartYmd === '2026-12-13');
  assert.ok(targetWeek);

  const laborRows = [
    makeLaborRow(SITE_1, '2026-12-14', {
      id: 'lab-rev-1',
      mason_count: 5,
      mason_rate: 1000,
      painter_count: 2,
      painter_rate: 845,
      lump_sum_entries: {
        _custom_works: [{ key: 'custom:centering', name: 'Centering', count: 4, rate: 1000 }],
      },
    }),
  ];

  // Owner receipt ₹20,000 + Labour advance ₹1,000 (masonry)
  h.expensesDb.set('exp-rcpt-1', {
    id: 'exp-rcpt-1',
    owner_id: OWNER_ID,
    site_id: SITE_1,
    title: 'Owner Receipt',
    amount: 20000,
    category: 'Receipt',
    expense_date: '2026-12-13',
    vendor: 'Client',
    payment_method: 'Bank Transfer',
    payment_status: 'Paid',
    reference: null,
    notes: null,
    entry_kind: 'payment_in',
    entry_mode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: '2026-12-13T09:00:00Z',
    updated_at: '2026-12-13T09:00:00Z',
    deleted_at: null,
  });
  h.expensesDb.set('exp-adv-1', {
    id: 'exp-adv-1',
    owner_id: OWNER_ID,
    site_id: SITE_1,
    title: 'Labour Advance',
    amount: 1000,
    category: 'Labor',
    expense_date: '2026-12-14',
    vendor: 'Mason Team',
    payment_method: 'Cash',
    payment_status: 'Paid',
    reference: null,
    notes: '[work_group:masonry]',
    entry_kind: 'labour_advance',
    entry_mode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: '2026-12-14T09:00:00Z',
    updated_at: '2026-12-14T09:00:00Z',
    deleted_at: null,
  });

  const recordByDate = new Map(laborRows.map((r) => [r.work_date, r]));
  const workBreakdown = h.weeklySalaryCalculations.computeWeeklyWorkBreakdown(targetWeek.dates, recordByDate, 0);
  // Gross: Masonry 5000 + Painting 1690 + Centering 4000 = 10690? No, 5000+1690+4000=10690 gross, minus 1000 advance = 9690 net
  let allExpenses = Array.from(h.expensesDb.values());
  let advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: allExpenses,
    priorSettlements: [],
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  assert.equal(advSummary.grossWages, 10690);
  assert.equal(advSummary.advancesDeducted, 1000);
  assert.equal(advSummary.netSalary, 9690);

  const batch = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    siteName: 'Site Alpha',
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'masonry,painting,custom:centering',
    grossWages: advSummary.grossWages,
    advancesDeducted: advSummary.advancesDeducted,
    netPaid: advSummary.netSalary,
    excessAdvance: 0,
    settlementDate: '2026-12-18',
    advanceDeductions: advSummary.newDeductions,
    workBreakdown: workBreakdown.workGroups.map((wg) => ({
      ...wg,
      grossWages: advSummary.byWorkGroup[wg.key]?.grossWages ?? wg.amount,
      advancesDeducted: advSummary.byWorkGroup[wg.key]?.newAdvancesDeducted ?? 0,
      salaryPayment: advSummary.byWorkGroup[wg.key]?.netSalary ?? 0,
    })),
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'wls-rev-1',
  });

  allExpenses = Array.from(h.expensesDb.values());
  let activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  let ledger = h.siteAccountsLedger.filterAccountsLedgerEntries(
    h.siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_1, expenses: allExpenses, laborRows }),
  );
  const settlementEntry = ledger.find((i) => i.entryKind === 'labour_settlement');
  assert.ok(settlementEntry);

  const caps = h.siteAccountsLedger.getLedgerEntryCapabilities(settlementEntry, {
    settlements: activeSettlements,
    allocatedAdvanceIds: new Set(['exp-adv-1']),
  });
  assert.equal(caps.deleteLabel, 'Delete Entry');
  assert.equal(caps.isProtected, false);
  assert.equal(caps.readOnlyReason, null);
  assert.equal(caps.linkedSettlement?.id, batch.id);

  // Delete Entry -> safe atomic reversal
  await h.weeklySalaryService.reverseWeeklyLabourSettlement({
    settlement: batch,
    reason: 'Admin deleted weekly salary entry',
  });

  // Historical settlement is soft-deleted (preserved for audit), expense is soft-deleted, attendance preserved
  assert.ok(h.settlementsDb.get(batch.id)?.deleted_at);
  assert.ok(h.expensesDb.get(batch.expense_id)?.deleted_at);
  assert.equal(laborRows.length, 1);

  allExpenses = Array.from(h.expensesDb.values());
  activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);

  // Total Expense & Balance Amount updated (only ₹1,000 advance remains)
  const summaryAfterDelete = h.siteAccounts.computeSiteAccountSummary({
    projectBudget: 100000,
    expenses: allExpenses,
    laborRows,
  });
  assert.equal(summaryAfterDelete.paymentIn, 20000);
  assert.equal(summaryAfterDelete.paymentOut, 1000);
  assert.equal(summaryAfterDelete.balance, 19000);

  // All Entries no longer shows the deleted settlement
  ledger = h.siteAccountsLedger.filterAccountsLedgerEntries(
    h.siteAccounts.buildUnifiedLedgerEntries({ siteId: SITE_1, expenses: allExpenses, laborRows }),
  );
  assert.equal(ledger.some((i) => i.entryKind === 'labour_settlement'), false);

  // Advance availability and remaining salary are restored
  advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: allExpenses,
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  assert.equal(advSummary.grossWages, 10690);
  assert.equal(advSummary.advancesDeducted, 1000);
  assert.equal(advSummary.netSalary, 9690);

  // Re-record corrected salary payment without duplication
  const reRecorded = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    siteName: 'Site Alpha',
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'masonry,painting,custom:centering',
    grossWages: advSummary.grossWages,
    advancesDeducted: advSummary.advancesDeducted,
    netPaid: advSummary.netSalary,
    excessAdvance: 0,
    settlementDate: '2026-12-18',
    advanceDeductions: advSummary.newDeductions,
    workBreakdown: workBreakdown.workGroups,
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'wls-rev-2',
  });
  assert.notEqual(reRecorded.id, batch.id);
  activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  assert.equal(activeSettlements.length, 1);
});

test('Weekly Salary ledger, details, search, and exports strip technical identifiers and show clean human-readable labels', () => {
  const mods = loadWorkflowModules();

  // Centralized work-group display name resolution
  assert.equal(mods.laborShifts.resolveWorkGroupDisplayName('masonry'), 'Masonry');
  assert.equal(mods.laborShifts.resolveWorkGroupDisplayName('painting'), 'Painting');
  assert.equal(mods.laborShifts.resolveWorkGroupDisplayName('bar_bending'), 'Bar Bending');
  assert.equal(mods.laborShifts.resolveWorkGroupDisplayName('custom:centering'), 'Centering');
  assert.equal(mods.laborShifts.resolveWorkGroupDisplayName('custom:False Ceiling'), 'False Ceiling');
  assert.equal(
    mods.laborShifts.formatWorkGroupListDisplay('masonry,custom:centering'),
    'Masonry & Centering',
  );
  assert.equal(
    mods.laborShifts.formatWorkGroupListDisplay(['masonry', 'painting', 'custom:False Ceiling']),
    'Masonry, Painting & False Ceiling',
  );

  // Salary period formatting
  assert.equal(
    mods.weeklySalaryCalculations.formatSalaryPeriodLabel('2026-12-06', '2026-12-12'),
    '6 – 12 Dec 2026',
  );
  assert.equal(
    mods.weeklySalaryCalculations.formatSalaryPeriodLabel('2026-11-28', '2026-12-04'),
    '28 Nov – 4 Dec 2026',
  );
  assert.equal(
    mods.weeklySalaryCalculations.formatSalaryPeriodLabel('2026-12-28', '2027-01-03'),
    '28 Dec 2026 – 3 Jan 2027',
  );

  // Historical settlement entry with raw technical string
  const legacyItem = {
    id: 'expenses:exp-legacy-1',
    source: 'expenses',
    sourceId: 'exp-legacy-1',
    siteId: 'site-1',
    ownerId: 'owner-1',
    date: '2026-12-15',
    description: 'Weekly Labour Settlement - masonry,custom:centering (2026-12-06 to 2026-12-12)...',
    entryKind: 'labour_settlement',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount: 10690,
    supplierName: 'masonry,custom:centering (2026-12-06 to 2026-12-12)',
    category: 'Labor',
    cashImpact: 'out',
    cashAmount: 10690,
    costImpact: 0,
    isHistoricalLegacy: false,
    deduplicatedReason: null,
  };

  const legacyDisplay = mods.siteAccountsLedger.getWeeklySalaryDisplayMetadata(legacyItem);
  assert.equal(legacyDisplay.title, 'Weekly Salary');
  assert.equal(legacyDisplay.workGroupsLabel, 'Masonry & Centering');
  assert.equal(legacyDisplay.salaryPeriodLabel, '6 – 12 Dec 2026');

  // With linkedSettlement containing custom work-group original name
  const settlementRow = {
    id: 'settle-disp-1',
    owner_id: 'owner-1',
    site_id: 'site-1',
    week_start: '2026-12-06',
    week_end: '2026-12-12',
    week_preset: 'sunday_saturday',
    start_weekday: 0,
    end_weekday: 6,
    work_group: 'masonry,custom:centering',
    gross_wages: 10690,
    advances_deducted: 0,
    net_paid: 10690,
    excess_advance: 0,
    settlement_date: '2026-12-15',
    payment_method: 'Cash',
    notes: null,
    expense_id: 'exp-legacy-1',
    advance_deductions: [],
    work_breakdown: [
      { key: 'masonry', label: 'Masonry', grossWages: 6690, advancesDeducted: 0, salaryPayment: 6690 },
      { key: 'custom:centering', label: 'Centering', grossWages: 4000, advancesDeducted: 0, salaryPayment: 4000 },
    ],
    daily_snapshot: [],
    idempotency_key: 'idem-disp-1',
    created_at: '2026-12-15T10:00:00Z',
    updated_at: '2026-12-15T10:00:00Z',
    deleted_at: null,
  };

  const linkedDisplay = mods.siteAccountsLedger.getWeeklySalaryDisplayMetadata(legacyItem, settlementRow);
  assert.equal(linkedDisplay.title, 'Weekly Salary');
  assert.equal(linkedDisplay.workGroupsLabel, 'Masonry & Centering');
  assert.equal(linkedDisplay.salaryPeriodLabel, '6 – 12 Dec 2026');

  // Search works by "Weekly Salary" and individual work-group names
  assert.equal(mods.siteAccountsLedger.matchesLedgerSearchQuery(legacyItem, 'weekly salary'), true);
  assert.equal(mods.siteAccountsLedger.matchesLedgerSearchQuery(legacyItem, 'masonry'), true);
  assert.equal(mods.siteAccountsLedger.matchesLedgerSearchQuery(legacyItem, 'centering'), true);

  // CSV & PDF exports do not leak raw technical identifiers
  const reportData = mods.siteAccountsReport.prepareSiteAccountsReportData({
    siteName: 'Site Alpha',
    siteId: 'site-1',
    scope: 'full',
    filters: mods.siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries: [legacyItem],
  });
  const csv = mods.siteAccountsReport.buildSiteAccountsReportCsv(reportData);
  const csvFlat = csv.rows.map((r) => r.join(',')).join('\n');
  assert.ok(csvFlat.includes('Weekly Salary'));
  assert.ok(csvFlat.includes('Masonry & Centering · 6 – 12 Dec 2026'));
  assert.equal(csvFlat.includes('custom:'), false);
  assert.equal(csvFlat.includes('Weekly Labour Settlement'), false);

  const pdfHtml = mods.siteAccountsReport.buildSiteAccountsReportPdfHtml(reportData);
  assert.ok(pdfHtml.includes('Weekly Salary'));
  assert.ok(pdfHtml.includes('Masonry &amp; Centering · 6 – 12 Dec 2026'));
  assert.equal(pdfHtml.includes('custom:'), false);
  assert.equal(pdfHtml.includes('Weekly Labour Settlement'), false);
});

test('Accounts notebook ledger row presentation simplifies titles, omits work groups from salary subtitle, and removes per-date item counts', () => {
  const mods = loadWorkflowModules();
  const accountsTabSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteAccountsTab.tsx'),
    'utf8',
  );
  const ledgerRowSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteAccountLedgerRow.tsx'),
    'utf8',
  );

  // Date header no longer renders per-date item counts ("1 item" / "items")
  assert.equal(accountsTabSrc.includes("'item' : 'items'"), false);
  assert.ok(ledgerRowSrc.includes('getLedgerRowDisplay'));

  // Weekly Salary row: title = Weekly Salary, subtitle = salary date range only
  const weeklyRow = {
    id: 'expenses:exp-sal-1',
    source: 'expenses',
    sourceId: 'exp-sal-1',
    siteId: 'site-1',
    ownerId: 'owner-1',
    date: '2026-12-15',
    description: 'Weekly Labour Settlement - masonry,custom:centering (2026-12-06 to 2026-12-12)',
    entryKind: 'labour_settlement',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    amount: 10690,
    supplierName: 'Masonry & Centering · 6 – 12 Dec 2026',
    category: 'Labor',
    cashImpact: 'out',
    cashAmount: 10690,
    costImpact: 0,
    isHistoricalLegacy: false,
    deduplicatedReason: null,
  };
  const weeklyDisplay = mods.siteAccountsLedger.getLedgerRowDisplay(weeklyRow);
  assert.equal(weeklyDisplay.title, 'Weekly Salary');
  assert.equal(weeklyDisplay.subtitle, '6 – 12 Dec 2026');
  assert.equal(mods.siteAccountsLedger.matchesLedgerSearchQuery(weeklyRow, 'masonry'), true);
  assert.equal(mods.siteAccountsLedger.matchesLedgerSearchQuery(weeklyRow, 'centering'), true);

  // Mason Advance (Current Week) -> Mason Advance, no redundant type subtitle
  const advanceRow = {
    ...weeklyRow,
    id: 'expenses:exp-adv-1',
    entryKind: 'labour_advance',
    description: 'Mason Advance (Current Week)',
    supplierName: null,
  };
  const advDisplay = mods.siteAccountsLedger.getLedgerRowDisplay(advanceRow);
  assert.equal(advDisplay.title, 'Mason Advance');
  assert.equal(advDisplay.subtitle, null);

  // Supplier On-Account Payment -> Supplier Payment + relevant supplier name
  const supplierRow = {
    ...weeklyRow,
    id: 'expenses:exp-sup-1',
    entryKind: 'supplier_payment',
    description: 'Supplier On-Account Payment',
    supplierName: 'Sri Balaji Traders',
  };
  const supDisplay = mods.siteAccountsLedger.getLedgerRowDisplay(supplierRow);
  assert.equal(supDisplay.title, 'Supplier Payment');
  assert.equal(supDisplay.subtitle, 'Sri Balaji Traders');
  assert.equal(mods.siteAccountsLedger.matchesLedgerSearchQuery(supplierRow, 'supplier payment'), true);

  // User-entered description preserved untouched
  const userRow = {
    ...weeklyRow,
    id: 'expenses:exp-user-1',
    entryKind: 'material_purchase',
    entryMode: 'quantity_rate',
    quantity: 10,
    unit: 'bags',
    rate: 400,
    amount: 4000,
    description: 'PPC Cement for First Floor Slab',
    supplierName: 'Ultratech Depot',
  };
  const userDisplay = mods.siteAccountsLedger.getLedgerRowDisplay(userRow);
  assert.equal(userDisplay.title, 'PPC Cement for First Floor Slab');
  assert.equal(userDisplay.subtitle, '10 bags × ₹400 · Ultratech Depot');
});

test('Weekly Salary combined action button derives Pay Salary, Salary Paid, No Salary Due, and loading states from actual payments', async () => {
  const weeklyViewSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteWeeklySalaryView.tsx'),
    'utf8',
  );
  assert.ok(weeklyViewSrc.includes('Weekly Salary Summary'));
  assert.ok(weeklyViewSrc.includes('Salary Paid'));
  assert.ok(weeklyViewSrc.includes('getWeeklySalaryButtonState'));
  assert.ok(weeklyViewSrc.includes('salaryButtonState.label'));
  assert.equal(weeklyViewSrc.includes('Recorded Salary Paid'), false);
  assert.equal(weeklyViewSrc.includes('Total Weekly Salary to Pay'), false);
  assert.ok(weeklyViewSrc.includes('name="success"'));
  assert.ok(weeklyViewSrc.includes('bg-success-bg'));

  const h = createSalaryServiceHarness();
  const SITE_1 = 'site-1';
  const config = h.weeklySalaryCalculations.getPresetWeekConfig('sunday_saturday');
  const weeks = h.weeklySalaryCalculations.getWeeksForMonth(2026, 11, config);
  const targetWeek = weeks.find((w) => w.weekStartYmd === '2026-12-06');
  assert.ok(targetWeek);

  // 1. No attendance or salary records -> disabled "No Salary Due"
  let state = h.weeklySalaryCalculations.getWeeklySalaryButtonState({
    grossWages: 0,
    advancesDeducted: 0,
    previouslyPaid: 0,
    payableTotal: 0,
    hasEligibleWorkGroups: false,
    paying: false,
  });
  assert.equal(state.status, 'no_salary_due');
  assert.equal(state.label, 'No Salary Due');
  assert.equal(state.disabled, true);
  assert.equal(state.loading, false);

  // 2. Salary fully covered by advances without salary payment -> disabled "No Salary Due"
  state = h.weeklySalaryCalculations.getWeeklySalaryButtonState({
    grossWages: 5000,
    advancesDeducted: 5000,
    previouslyPaid: 0,
    payableTotal: 0,
    hasEligibleWorkGroups: false,
    paying: false,
  });
  assert.equal(state.status, 'no_salary_due');
  assert.equal(state.label, 'No Salary Due');
  assert.equal(state.disabled, true);

  // 3. Payment processing -> loading state, disabled
  state = h.weeklySalaryCalculations.getWeeklySalaryButtonState({
    grossWages: 5000,
    advancesDeducted: 0,
    previouslyPaid: 0,
    payableTotal: 5000,
    hasEligibleWorkGroups: true,
    paying: true,
  });
  assert.equal(state.status, 'paying');
  assert.equal(state.loading, true);
  assert.equal(state.disabled, true);

  // 4. Live lifecycle: outstanding -> pay -> "Salary Paid" -> reverse -> "Pay Salary"
  const laborRows = [
    makeLaborRow(SITE_1, '2026-12-08', {
      mason_count: 5,
      mason_rate: 1000,
    }),
  ];
  const recordByDate = new Map(laborRows.map((r) => [r.work_date, r]));
  const workBreakdown = h.weeklySalaryCalculations.computeWeeklyWorkBreakdown(targetWeek.dates, recordByDate, 0);

  let advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: [],
    priorSettlements: [],
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  state = h.weeklySalaryCalculations.getWeeklySalaryButtonState({
    grossWages: advSummary.grossWages,
    advancesDeducted: advSummary.advancesDeducted,
    previouslyPaid: advSummary.previouslyPaid,
    payableTotal: advSummary.netSalary,
    hasEligibleWorkGroups: advSummary.netSalary > 0,
    paying: false,
  });
  assert.equal(state.status, 'pay_salary');
  assert.equal(state.label, 'Pay Salary');
  assert.equal(state.disabled, false);

  const batch = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    siteName: 'Site Alpha',
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    weekPreset: config.weekPreset,
    startWeekday: config.startWeekday,
    endWeekday: config.endWeekday,
    workGroup: 'masonry',
    grossWages: advSummary.grossWages,
    advancesDeducted: 0,
    netPaid: advSummary.netSalary,
    excessAdvance: 0,
    settlementDate: '2026-12-12',
    advanceDeductions: [],
    workBreakdown: workBreakdown.workGroups.filter((g) => g.key === 'masonry').map((g) => ({
      ...g,
      grossWages: 5000,
      advancesDeducted: 0,
      salaryPayment: 5000,
    })),
    dailySnapshot: workBreakdown.dailyBreakdown,
    idempotencyKey: 'wls-btn-1',
  });

  let activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: [],
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  state = h.weeklySalaryCalculations.getWeeklySalaryButtonState({
    grossWages: advSummary.grossWages,
    advancesDeducted: advSummary.advancesDeducted,
    previouslyPaid: advSummary.previouslyPaid,
    payableTotal: advSummary.netSalary,
    hasEligibleWorkGroups: advSummary.netSalary > 0,
    paying: false,
  });
  assert.equal(state.status, 'salary_paid');
  assert.equal(state.label, 'Salary Paid');
  assert.equal(state.disabled, true);

  // Reversal restores enabled "Pay Salary"
  await h.weeklySalaryService.reverseWeeklyLabourSettlement({
    settlement: batch,
    reason: 'Admin deleted weekly salary entry',
  });
  activeSettlements = Array.from(h.settlementsDb.values()).filter((s) => !s.deleted_at);
  advSummary = h.weeklySalaryCalculations.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekStart: targetWeek.weekStartYmd,
    weekEnd: targetWeek.weekEndYmd,
    expenses: [],
    priorSettlements: activeSettlements,
    workGroups: workBreakdown.workGroups,
    allSiteRecords: laborRows,
    weekConfig: config,
  });
  state = h.weeklySalaryCalculations.getWeeklySalaryButtonState({
    grossWages: advSummary.grossWages,
    advancesDeducted: advSummary.advancesDeducted,
    previouslyPaid: advSummary.previouslyPaid,
    payableTotal: advSummary.netSalary,
    hasEligibleWorkGroups: advSummary.netSalary > 0,
    paying: false,
  });
  assert.equal(state.status, 'pay_salary');
  assert.equal(state.label, 'Pay Salary');
  assert.equal(state.disabled, false);
});

test('Application-wide Payment Method UI removal preserves internal backend compatibility', () => {
  const filesToCheck = [
    'src/components/sites/details/SiteAccountEntryDetailsSheet.tsx',
    'src/components/forms/SitePaymentForm.tsx',
    'src/components/sites/details/SiteReceiptModal.tsx',
    'src/lib/sitePaymentForm.ts',
    'src/lib/siteAccountsReport.ts',
  ];

  for (const relPath of filesToCheck) {
    const content = fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
    assert.equal(content.includes('Payment Method'), false, `${relPath} should not contain Payment Method`);
    assert.equal(content.includes('Bank Transfer'), false, `${relPath} should not contain Bank Transfer`);
    assert.equal(content.includes('Cheque'), false, `${relPath} should not contain Cheque`);
    assert.equal(content.includes("label: 'Method'"), false, `${relPath} should not contain Method label`);
    assert.equal(content.includes('PAYMENT_METHOD_OPTIONS'), false, `${relPath} should not contain PAYMENT_METHOD_OPTIONS`);
  }
});

test('Financial summary layout, semantic colors, directional icons, and Receive Money / Add Expense buttons follow GRN conventions', () => {
  const mods = loadWorkflowModules();
  const iconsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'constants', 'icons.ts'), 'utf8');
  const accountsTabSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteAccountsTab.tsx'),
    'utf8',
  );
  const siteScreenSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'app', '(app)', 'sites', '[id].tsx'),
    'utf8',
  );

  // Standardized directional icons (TrendingUp / TrendingDown)
  assert.ok(iconsSrc.includes('received: TrendingUp'));
  assert.ok(iconsSrc.includes('cashIn: TrendingUp'));
  assert.ok(iconsSrc.includes('cashOut: TrendingDown'));
  assert.ok(iconsSrc.includes('expenseOutflow: TrendingDown'));

  // 2x2 Financial Summary order: Total Budget -> Balance Amount -> Received Amount -> Total Expense
  const budgetIdx = accountsTabSrc.indexOf('Total Budget');
  const balanceIdx = accountsTabSrc.indexOf('Balance Amount');
  const receivedIdx = accountsTabSrc.indexOf('Received Amount');
  const expenseIdx = accountsTabSrc.indexOf('Total Expense');
  assert.ok(budgetIdx > 0 && balanceIdx > budgetIdx);
  assert.ok(receivedIdx > balanceIdx && expenseIdx > receivedIdx);

  // Receive Money & Add Expense buttons
  assert.ok(siteScreenSrc.includes('title="Receive Money"'));
  assert.ok(siteScreenSrc.includes('bg-success-bg border-success'));
  assert.ok(siteScreenSrc.includes('title="Add Expense"'));
  assert.ok(siteScreenSrc.includes('variant="destructive"'));

  // Semantic colors for positive, negative, and zero states
  assert.equal(mods.finance.getFinancialToneClass('budget', 100000), 'text-heading');
  assert.equal(mods.finance.getFinancialToneClass('balance', 25000), 'text-primary');
  assert.equal(mods.finance.getFinancialToneClass('balance', -5000), 'text-error');
  assert.equal(mods.finance.getFinancialToneClass('balance', 0), 'text-foreground');
  assert.equal(mods.finance.getFinancialToneClass('received', 1000), 'text-success');
  assert.equal(mods.finance.getFinancialToneClass('received', 0), 'text-foreground');
  assert.equal(mods.finance.getFinancialToneClass('expense', 1000), 'text-error');
  assert.equal(mods.finance.getFinancialToneClass('expense', 0), 'text-foreground');
  assert.equal(mods.finance.getFinancialToneClass('remaining_advance', 500), 'text-warning');

  // Ledger presentation derives direction from cashImpact, handles zero neutrally, and keeps labour_wages non-outflow
  const baseItem = {
    id: 'e1',
    source: 'expenses',
    sourceId: '1',
    siteId: 's1',
    ownerId: 'o1',
    date: '2026-12-18',
    description: 'Item',
    entryMode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    supplierName: null,
    category: null,
    costImpact: 0,
    isHistoricalLegacy: false,
    deduplicatedReason: null,
  };

  const incoming = mods.siteAccountsLedger.getLedgerEntryPresentation({
    ...baseItem,
    entryKind: 'payment_in',
    amount: 5000,
    cashImpact: 'in',
    cashAmount: 5000,
  });
  assert.equal(incoming.amountPrefix, '+');
  assert.equal(incoming.amountTone, 'success');

  const outgoingExpense = mods.siteAccountsLedger.getLedgerEntryPresentation({
    ...baseItem,
    entryKind: 'expense',
    amount: 1200,
    cashImpact: 'out',
    cashAmount: 1200,
  });
  assert.equal(outgoingExpense.amountPrefix, '-');
  assert.equal(outgoingExpense.amountTone, 'error');

  const zeroEntry = mods.siteAccountsLedger.getLedgerEntryPresentation({
    ...baseItem,
    entryKind: 'expense',
    amount: 0,
    cashImpact: 'out',
    cashAmount: 0,
  });
  assert.equal(zeroEntry.amountPrefix, '');
  assert.equal(zeroEntry.amountTone, 'default');

  const accruedWages = mods.siteAccountsLedger.getLedgerEntryPresentation({
    ...baseItem,
    source: 'site_labor_daily',
    entryKind: 'labour_wages',
    amount: 3000,
    cashImpact: 'none',
    cashAmount: 0,
  });
  assert.equal(accruedWages.amountPrefix, '');
  assert.equal(accruedWages.amountTone, 'default');
});

test('Work-group cards and Weekly Salary Summary display unpaid, paid, partial, advance-covered, remaining-advance, and reversed states cleanly', async () => {
  const weeklyViewSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'sites', 'details', 'SiteWeeklySalaryView.tsx'),
    'utf8',
  );
  assert.ok(weeklyViewSrc.includes('Advance Deducted'));
  assert.ok(weeklyViewSrc.includes('Remaining Advance'));
  assert.ok(weeklyViewSrc.includes('Weekly Salary Summary'));
  assert.equal(weeklyViewSrc.includes('Advance Given'), false);
  assert.equal(weeklyViewSrc.includes('Advance Carry-Forward'), false);
  assert.equal(weeklyViewSrc.includes('Carry-Forward Advance'), false);

  const h = createSalaryServiceHarness();
  const calc = h.weeklySalaryCalculations;

  // 1. Unpaid (with and without advance)
  const unpaidNoAdv = calc.getWorkGroupCardDisplayState({
    grossWages: 5000,
    advancesDeducted: 0,
    previouslyPaid: 0,
    netSalary: 5000,
    excessAdvance: 0,
  });
  assert.equal(unpaidNoAdv.status, 'unpaid');
  assert.equal(unpaidNoAdv.showAdvanceDeducted, false);
  assert.equal(unpaidNoAdv.outcomeLabel, 'Salary to Pay');
  assert.equal(unpaidNoAdv.outcomeAmount, 5000);
  assert.equal(unpaidNoAdv.showPartialPaidRow, false);

  // 2. Fully paid -> replaces Salary to Pay with Salary Paid, no separate repeated row
  const fullPaid = calc.getWorkGroupCardDisplayState({
    grossWages: 5000,
    advancesDeducted: 1000,
    previouslyPaid: 4000,
    netSalary: 0,
    excessAdvance: 0,
  });
  assert.equal(fullPaid.status, 'fully_paid');
  assert.equal(fullPaid.showAdvanceDeducted, true);
  assert.equal(fullPaid.outcomeLabel, 'Salary Paid');
  assert.equal(fullPaid.outcomeAmount, 4000);
  assert.equal(fullPaid.showPartialPaidRow, false);

  // 3. Partially paid -> retains both Salary Paid row and Salary to Pay
  const partialPaid = calc.getWorkGroupCardDisplayState({
    grossWages: 5000,
    advancesDeducted: 1000,
    previouslyPaid: 1500,
    netSalary: 2500,
    excessAdvance: 0,
  });
  assert.equal(partialPaid.status, 'partially_paid');
  assert.equal(partialPaid.outcomeLabel, 'Salary to Pay');
  assert.equal(partialPaid.outcomeAmount, 2500);
  assert.equal(partialPaid.showPartialPaidRow, true);

  // 4. Fully covered by advances -> No Salary Due, not Salary Paid
  const advCovered = calc.getWorkGroupCardDisplayState({
    grossWages: 3000,
    advancesDeducted: 3000,
    previouslyPaid: 0,
    netSalary: 0,
    excessAdvance: 500,
  });
  assert.equal(advCovered.status, 'covered_by_advances');
  assert.equal(advCovered.showAdvanceDeducted, true);
  assert.equal(advCovered.outcomeLabel, 'No Salary Due');
  assert.equal(advCovered.outcomeAmount, null);
  assert.equal(advCovered.showRemainingAdvanceRow, true);

  // 5. Weekly Salary Summary rows omit zero optional rows and avoid repeated amounts
  const summaryPaidRows = calc.getWeeklySummaryDisplayRows({
    grossWages: 10690,
    advancesDeducted: 1000,
    previouslyPaid: 9690,
    excessAdvance: 0,
    netSalary: 0,
  });
  assert.deepEqual(
    summaryPaidRows.map((r) => [r.key, r.label, r.amount]),
    [
      ['total_wages', 'Total Wages', 10690],
      ['advance_deducted', 'Advance Deducted', 1000],
      ['salary_paid', 'Salary Paid', 9690],
    ],
  );

  const summaryExcessRows = calc.getWeeklySummaryDisplayRows({
    grossWages: 3000,
    advancesDeducted: 3000,
    previouslyPaid: 0,
    excessAdvance: 500,
    netSalary: 0,
  });
  assert.deepEqual(
    summaryExcessRows.map((r) => [r.key, r.label, r.amount]),
    [
      ['total_wages', 'Total Wages', 3000],
      ['advance_deducted', 'Advance Deducted', 3000],
      ['remaining_advance', 'Remaining Advance', 500],
    ],
  );

  // 6. Reversed payment restores unpaid summary (no Salary Paid, Salary to Pay restored)
  const summaryReversedRows = calc.getWeeklySummaryDisplayRows({
    grossWages: 10690,
    advancesDeducted: 1000,
    previouslyPaid: 0,
    excessAdvance: 0,
    netSalary: 9690,
  });
  assert.deepEqual(
    summaryReversedRows.map((r) => [r.key, r.label, r.amount]),
    [
      ['total_wages', 'Total Wages', 10690],
      ['advance_deducted', 'Advance Deducted', 1000],
      ['salary_to_pay', 'Salary to Pay', 9690],
    ],
  );
});
