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

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const SITE_1 = '22222222-2222-4222-8222-222222222222';
const SITE_2 = '33333333-3333-4333-8333-333333333333';

function createCalcModule() {
  const finance = loadTs('src/lib/finance.ts');
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const exportUtils = { escapeHtml: (s) => String(s ?? '') };

  return loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/laborShifts': laborShifts,
    '@/lib/exportUtils': exportUtils,
  });
}

function createServiceHarness(options = {}) {
  let isConnected = options.isConnected ?? true;
  const settingsDb = new Map();
  const settlementsDb = new Map();
  const expensesDb = new Map();
  const storageStore = new Map();
  const queueStore = [];
  let uuidCounter = 0;

  const finance = loadTs('src/lib/finance.ts');
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const calc = createCalcModule();

  const offlineStorage = {
    async get(userId, key) {
      const val = storageStore.get(`${userId}:${key}`);
      return val ? { data: val, cachedAt: new Date().toISOString() } : null;
    },
    async set(userId, key, data) {
      storageStore.set(`${userId}:${key}`, JSON.parse(JSON.stringify(data)));
    },
    async remove(userId, key) {
      storageStore.delete(`${userId}:${key}`);
    },
  };

  const offlineQueue = {
    generateUUID() {
      uuidCounter += 1;
      return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, '0')}`;
    },
    async enqueue(op) {
      queueStore.push({ ...op, idempotency_key: op.idempotency_key || `q_${queueStore.length + 1}` });
    },
  };

  const networkStatus = {
    getNetworkState: () => ({ isConnected }),
  };

  const dataSync = {
    isStale: () => false,
    notify: () => {},
  };

  const requestCache = {
    bumpMutationEpoch: () => {},
    dedupeInFlight: async (_u, _k, fn) => fn(),
    getWithShortTtl: async (_u, _k, _ttl, fn) => fn(),
    invalidateRequestCache: () => {},
  };

  const supabase = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: OWNER_A } } } }),
    },
    from(table) {
      const filters = {};
      return {
        select() { return this; },
        eq(col, val) { filters[col] = val; return this; },
        is() { return this; },
        order() { return this; },
        async maybeSingle() {
          if (table === 'site_salary_settings') {
            return { data: settingsDb.get(filters.site_id) || null, error: null };
          }
          return { data: null, error: null };
        },
        upsert(payload) {
          return {
            select() {
              return {
                async single() {
                  if (table === 'site_salary_settings') {
                    const row = {
                      ...payload,
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                    };
                    settingsDb.set(payload.site_id, row);
                    return { data: row, error: null };
                  }
                  return { data: null, error: null };
                },
              };
            },
          };
        },
        then(resolve) {
          if (table === 'weekly_labour_settlements') {
            const rows = Array.from(settlementsDb.values()).filter(
              (r) => !r.deleted_at && (!filters.site_id || r.site_id === filters.site_id)
            );
            return Promise.resolve({ data: rows, error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve);
        },
      };
    },
    async rpc(fnName, params) {
      if (fnName !== 'record_weekly_labour_settlement') {
        throw new Error(`Unexpected RPC: ${fnName}`);
      }
      for (const s of settlementsDb.values()) {
        if (s.owner_id === OWNER_A && s.idempotency_key === params.p_idempotency_key && !s.deleted_at) {
          return { data: s, error: null };
        }
      }
      for (const s of settlementsDb.values()) {
        if (
          !s.deleted_at &&
          s.site_id === params.p_site_id &&
          s.week_start === params.p_week_start &&
          s.week_end === params.p_week_end &&
          (params.p_work_group === 'all' || s.work_group === 'all' || s.work_group === params.p_work_group)
        ) {
          return { data: null, error: { message: 'DUPLICATE_SETTLEMENT: already settled' } };
        }
      }

      if (params.p_net_paid > 0) {
        expensesDb.set(params.p_expense_id, {
          id: params.p_expense_id,
          owner_id: OWNER_A,
          site_id: params.p_site_id,
          amount: params.p_net_paid,
          entry_kind: 'labour_settlement',
          entry_mode: 'lump_sum',
          payment_status: 'Paid',
          expense_date: params.p_settlement_date,
        });
      }

      const row = {
        id: params.p_settlement_id,
        owner_id: OWNER_A,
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
        expense_id: params.p_net_paid > 0 ? params.p_expense_id : null,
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
    },
  };

  const weeklySalaryService = loadTs('src/services/weeklySalary.ts', {
    '@/lib/supabase': { supabase },
    '@/lib/weeklySalaryCalculations': calc,
    '@/lib/finance': finance,
    '@/lib/dataSync': { dataSync },
    '@/lib/requestCache': requestCache,
    '@/services/offlineStorage': { offlineStorage },
    '@/services/offlineQueue': { offlineQueue, generateUUID: offlineQueue.generateUUID },
    '@/services/networkStatus': { networkStatus },
    '@/services/expenses': {
      upsertExpenseInOfflineCaches: async (_u, row) => {
        expensesDb.set(row.id, row);
      },
    },
  });

  const siteLaborService = loadTs('src/services/siteLabor.ts', {
    '@/lib/supabase': { supabase },
    '@/services/notifications': { createNotification: async () => {} },
    '@/services/offlineStorage': { offlineStorage },
    '@/services/offlineQueue': { offlineQueue },
    '@/services/networkStatus': { networkStatus },
    '@/lib/laborShifts': laborShifts,
    '@/lib/dataSync': { dataSync },
    '@/lib/requestCache': requestCache,
    '@/lib/weeklySalaryCalculations': calc,
  });

  return {
    calc,
    weeklySalaryService,
    siteLaborService,
    settingsDb,
    settlementsDb,
    expensesDb,
    queueStore,
    setConnected(val) { isConnected = val; },
  };
}

test('Phase 11: week boundaries for Sunday-Saturday, Monday-Saturday, Custom Week, and initial selection gate', () => {
  const calc = createCalcModule();

  assert.equal(calc.isSiteSalarySettingConfigured(null), false);
  assert.equal(
    calc.isSiteSalarySettingConfigured({ week_preset: 'monday_saturday', start_weekday: 1, end_weekday: 6 }),
    true
  );

  // Wednesday 2026-12-16
  const refDate = new Date(2026, 11, 16);

  // Sunday-Saturday (7 days: Dec 13 to Dec 19)
  const sunStart = calc.getWeekStartForDate(refDate, 0);
  const sunDates = calc.buildWeekDatesForSetting(sunStart, 0, 6);
  assert.equal(sunDates.length, 7);
  assert.equal(sunDates[0].ymd, '2026-12-13');
  assert.equal(sunDates[6].ymd, '2026-12-19');

  // Monday-Saturday (6 days: Dec 14 to Dec 19)
  const monStart = calc.getWeekStartForDate(refDate, 1);
  const monDates = calc.buildWeekDatesForSetting(monStart, 1, 6);
  assert.equal(monDates.length, 6);
  assert.equal(monDates[0].ymd, '2026-12-14');
  assert.equal(monDates[5].ymd, '2026-12-19');

  // Custom Week: Wed (3) to Tue (2) = 7 days (Dec 16 to Dec 22)
  const wedStart = calc.getWeekStartForDate(refDate, 3);
  const customDates = calc.buildWeekDatesForSetting(wedStart, 3, 2);
  assert.equal(customDates.length, 7);
  assert.equal(customDates[0].ymd, '2026-12-16');
  assert.equal(customDates[6].ymd, '2026-12-22');

  // Custom Week: Mon (1) to Fri (5) = 5 days
  const monFriDates = calc.buildWeekDatesForSetting(monStart, 1, 5);
  assert.equal(monFriDates.length, 5);
  assert.equal(monFriDates[0].ymd, '2026-12-14');
  assert.equal(monFriDates[4].ymd, '2026-12-18');
});

test('Phase 11: calculates wages including custom works & shifts, and deducts advances by site & work group without negative pay or double deduction', () => {
  const calc = createCalcModule();
  const monStart = new Date(2026, 11, 14); // Mon Dec 14, 2026
  const weekDates = calc.buildWeekDatesForSetting(monStart, 1, 6); // Mon..Sat

  const recordByDate = new Map([
    [
      '2026-12-14',
      {
        id: 'lab-1',
        owner_id: OWNER_A,
        site_id: SITE_1,
        work_date: '2026-12-14',
        mason_count: 2,
        mason_rate: 1200,
        men_helper_count: 1,
        men_helper_rate: 800,
        women_helper_count: 0,
        women_helper_rate: 0,
        painter_count: 0,
        painter_rate: 0,
        shift_counts: { mason: { '1.5': 1 } }, // 1 full (1200) + 1*1.5 (1800) = 3000; helper = 800 -> masonry = 3800
        lump_sum_entries: {
          _custom_works: [
            {
              key: 'custom:centering',
              name: 'Centering',
              count: 2,
              rate: 1000,
              shifts: { '0.5': 1 }, // 1 full + 0.5 = 1.5 shifts * 1000 = 1500
            },
          ],
        },
      },
    ],
  ]);

  const breakdown = calc.computeWeeklyWorkBreakdown(weekDates, recordByDate, 0);
  assert.equal(breakdown.totalGrossWages, 5300); // 3800 masonry + 1500 centering

  const expenses = [
    // Matching site + work group (masonry)
    {
      id: 'adv-masonry',
      owner_id: OWNER_A,
      site_id: SITE_1,
      title: 'Masonry Advance',
      vendor: 'Masonry',
      notes: null,
      category: 'Labor',
      amount: 2000,
      expense_date: '2026-12-14',
      entry_kind: 'labour_advance',
      deleted_at: null,
      created_at: '2026-12-14T10:00:00Z',
    },
    // Matching site + custom work (exceeds 1500 centering wages -> 500 excess)
    {
      id: 'adv-centering',
      owner_id: OWNER_A,
      site_id: SITE_1,
      title: 'Centering Advance',
      vendor: 'Centering',
      notes: '[work_group:custom:centering]',
      category: 'Labor',
      amount: 2000,
      expense_date: '2026-12-15',
      entry_kind: 'labour_advance',
      deleted_at: null,
      created_at: '2026-12-15T10:00:00Z',
    },
    // Different site -> MUST NOT be deducted
    {
      id: 'adv-other-site',
      owner_id: OWNER_A,
      site_id: SITE_2,
      title: 'Other Site Advance',
      vendor: 'Masonry',
      notes: null,
      category: 'Labor',
      amount: 5000,
      expense_date: '2026-12-14',
      entry_kind: 'labour_advance',
      deleted_at: null,
      created_at: '2026-12-14T10:00:00Z',
    },
    // Future date after weekEnd -> MUST NOT be deducted for this historical week
    {
      id: 'adv-future',
      owner_id: OWNER_A,
      site_id: SITE_1,
      title: 'Future Advance',
      vendor: 'Masonry',
      notes: null,
      category: 'Labor',
      amount: 1000,
      expense_date: '2026-12-21',
      entry_kind: 'labour_advance',
      deleted_at: null,
      created_at: '2026-12-21T10:00:00Z',
    },
  ];

  const firstRun = calc.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekEnd: '2026-12-19',
    expenses,
    priorSettlements: [],
    workGroups: breakdown.workGroups,
    selectedWorkGroup: 'all',
  });

  // Masonry: 3800 - 2000 = 1800; Centering: 1500 - 1500 = 0 (500 excess)
  assert.equal(firstRun.grossWages, 5300);
  assert.equal(firstRun.advancesDeducted, 3500);
  assert.equal(firstRun.netSalary, 1800);
  assert.equal(firstRun.excessAdvance, 500);

  // Now simulate prior settlement already deducted adv-masonry (2000) and 1500 of adv-centering
  const priorSettlements = [
    {
      id: 'set-1',
      site_id: SITE_1,
      deleted_at: null,
      advance_deductions: firstRun.deductions,
    },
  ];

  const secondRun = calc.computeWeeklyAdvanceDeductions({
    siteId: SITE_1,
    weekEnd: '2026-12-19',
    expenses,
    priorSettlements,
    workGroups: breakdown.workGroups,
    selectedWorkGroup: 'all',
  });

  // adv-masonry has 0 remaining; adv-centering only has 500 remaining! Never deducted twice!
  assert.equal(secondRun.advancesDeducted, 500);
  assert.equal(secondRun.netSalary, 4800);
  assert.equal(secondRun.excessAdvance, 0);
});

test('Phase 11: settlement writes labour_settlement to Site Accounts, prevents duplicates, preserves history on setting change, and locks attendance', async () => {
  const h = createServiceHarness({ isConnected: true });

  // 1. Save initial setting (Monday-Saturday)
  const savedSetting = await h.weeklySalaryService.saveSiteSalarySetting({
    siteId: SITE_1,
    weekPreset: 'monday_saturday',
  });
  assert.equal(savedSetting.week_preset, 'monday_saturday');

  // 2. Record settlement
  const settlement = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    siteName: 'Site A',
    weekStart: '2026-12-14',
    weekEnd: '2026-12-19',
    weekPreset: 'monday_saturday',
    startWeekday: 1,
    endWeekday: 6,
    workGroup: 'all',
    grossWages: 5300,
    advancesDeducted: 3500,
    netPaid: 1800,
    excessAdvance: 500,
    settlementDate: '2026-12-19',
    paymentMethod: 'Cash',
    advanceDeductions: [{ expenseId: 'adv-1', deductedAmount: 3500 }],
    workBreakdown: [],
    dailySnapshot: [],
    idempotencyKey: 'idem-1',
  });

  assert.equal(settlement.net_paid, 1800);
  assert.equal(h.expensesDb.size, 1);
  const exp = Array.from(h.expensesDb.values())[0];
  assert.equal(exp.entry_kind, 'labour_settlement');
  assert.equal(exp.amount, 1800);

  // 3. Idempotent retry with same idempotencyKey returns same settlement without duplicate expense
  const retry = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    weekStart: '2026-12-14',
    weekEnd: '2026-12-19',
    weekPreset: 'monday_saturday',
    startWeekday: 1,
    endWeekday: 6,
    workGroup: 'all',
    grossWages: 5300,
    advancesDeducted: 3500,
    netPaid: 1800,
    excessAdvance: 500,
    settlementDate: '2026-12-19',
    advanceDeductions: [],
    workBreakdown: [],
    dailySnapshot: [],
    idempotencyKey: 'idem-1',
  });
  assert.equal(retry.id, settlement.id);
  assert.equal(h.expensesDb.size, 1);

  // 4. Different idempotencyKey for same week & site is rejected as duplicate
  await assert.rejects(
    () =>
      h.weeklySalaryService.recordWeeklyLabourSettlement({
        siteId: SITE_1,
        weekStart: '2026-12-14',
        weekEnd: '2026-12-19',
        weekPreset: 'monday_saturday',
        startWeekday: 1,
        endWeekday: 6,
        workGroup: 'all',
        grossWages: 5300,
        advancesDeducted: 3500,
        netPaid: 1800,
        excessAdvance: 500,
        settlementDate: '2026-12-19',
        advanceDeductions: [],
        workBreakdown: [],
        dailySnapshot: [],
        idempotencyKey: 'idem-2',
      }),
    /already been settled/i
  );

  // 5. Changing site salary setting does NOT alter historical settlement
  await h.weeklySalaryService.saveSiteSalarySetting({
    siteId: SITE_1,
    weekPreset: 'custom',
    startWeekday: 3,
    endWeekday: 2,
  });
  const history = await h.weeklySalaryService.getWeeklyLabourSettlements(SITE_1);
  assert.equal(history.length, 1);
  assert.equal(history[0].week_start, '2026-12-14');
  assert.equal(history[0].week_end, '2026-12-19');
  assert.equal(history[0].week_preset, 'monday_saturday');

  // 6. Settled attendance dates are protected against edits
  await assert.rejects(
    () =>
      h.siteLaborService.createSiteLabor({
        site_id: SITE_1,
        work_date: '2026-12-15',
        mason_count: 5,
      }),
    /locked/i
  );

  // 7. Offline settlement queues safely and updates local caches
  h.setConnected(false);
  const offlineSettlement = await h.weeklySalaryService.recordWeeklyLabourSettlement({
    siteId: SITE_1,
    weekStart: '2026-12-07',
    weekEnd: '2026-12-12',
    weekPreset: 'monday_saturday',
    startWeekday: 1,
    endWeekday: 6,
    workGroup: 'all',
    grossWages: 4000,
    advancesDeducted: 0,
    netPaid: 4000,
    excessAdvance: 0,
    settlementDate: '2026-12-12',
    advanceDeductions: [],
    workBreakdown: [],
    dailySnapshot: [],
    idempotencyKey: 'idem-offline-1',
  });
  assert.equal(offlineSettlement.net_paid, 4000);
  assert.equal(h.queueStore.length, 1);
  assert.equal(h.queueStore[0].entity_type, 'weekly_labour_settlements');
  assert.equal(h.expensesDb.size, 2);
});
