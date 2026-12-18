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

function loadSiteAccountsModules() {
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
  const exportUtils = loadTs('src/lib/exportUtils.ts', {
    'react-native': { Platform: { OS: 'ios' }, Share: {} },
    'expo-print': {},
    'expo-sharing': {},
    'expo-file-system/legacy': {},
  });
  const siteAccountsReport = loadTs('src/lib/siteAccountsReport.ts', {
    '@/constants/logoDataUri': { GRN_LOGO_BASE64: 'data:image/png;base64,AAAA' },
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });

  return { siteAccounts, siteAccountsLedger, siteAccountsReport };
}

test('1. Labour UI removes Attendance History while preserving date selector, daily card, edit/delete, and Weekly Salary', () => {
  const labourTabSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteLabourTab.tsx'),
    'utf8',
  );
  const siteDetailsSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(app)/sites/[id].tsx'),
    'utf8',
  );

  assert.equal(labourTabSrc.includes('Attendance History'), false);
  assert.equal(labourTabSrc.includes('historySection'), false);

  assert.ok(labourTabSrc.includes('<DateSelectorBar'));
  assert.ok(labourTabSrc.includes('Edit Day'));
  assert.ok(labourTabSrc.includes('Delete'));
  assert.ok(labourTabSrc.includes('Daily Total'));
  assert.ok(labourTabSrc.includes('Weekly Salary'));
  assert.ok(siteDetailsSrc.includes('onOpenWeeklySalary'));
  assert.ok(siteDetailsSrc.includes('showDatePickerModal'));
});

test('2. Accounts Ledger aggregates daily labour wages into a single Labour entry per date and site without altering totals or exports', () => {
  const { siteAccounts, siteAccountsLedger, siteAccountsReport } = loadSiteAccountsModules();

  const laborRows = [
    {
      id: 'lab-1',
      owner_id: 'owner-1',
      site_id: 'site-1',
      work_date: '2026-12-17',
      mason_count: 2,
      mason_rate: 1200,
      men_helper_count: 1,
      men_helper_rate: 800,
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
      created_at: '2026-12-17T08:00:00Z',
      updated_at: '2026-12-17T08:00:00Z',
    },
    {
      id: 'lab-2',
      owner_id: 'owner-1',
      site_id: 'site-1',
      work_date: '2026-12-16',
      mason_count: 1,
      mason_rate: 1200,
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
      created_at: '2026-12-16T08:00:00Z',
      updated_at: '2026-12-16T08:00:00Z',
    },
  ];

  const entries = siteAccounts.buildUnifiedLedgerEntries({
    siteId: 'site-1',
    laborRows,
  });

  // One "Labour" entry per date for the site (Mason 2400 + Male Helper 800 = Labour 3200)
  assert.equal(entries.length, 2);

  const dec17 = entries.find((e) => e.date === '2026-12-17');
  assert.ok(dec17);
  assert.equal(dec17.description, 'Labour');
  assert.equal(dec17.amount, 3200);
  assert.equal(dec17.costImpact, 3200);
  assert.equal(dec17.cashImpact, 'none');
  assert.equal(dec17.quantity, null);
  assert.equal(dec17.unit, null);
  assert.equal(dec17.rate, null);
  assert.equal(dec17.labourMeta, undefined);

  const presentation = siteAccountsLedger.getLedgerEntryPresentation(dec17);
  assert.equal(presentation.iconKind, 'labour_payment');
  assert.equal(presentation.quantityRateText, null);
  assert.equal(presentation.typeLabel, 'Labour');

  // Search and filters remain consistent
  const searchResults = siteAccountsLedger.filterSiteAccountLedgerEntries(entries, {
    query: 'labour',
    transactionType: 'expenses',
    dateRange: 'all',
    customStartDate: null,
    customEndDate: null,
  });
  assert.equal(searchResults.length, 2);

  const filteredSummary = siteAccountsLedger.computeFilteredLedgerSummary(searchResults);
  assert.equal(filteredSummary.expensesTotal, 4400);

  const accountSummary = siteAccounts.computeSiteAccountSummary({
    siteId: 'site-1',
    projectBudget: 10000,
    laborRows,
  });
  assert.equal(accountSummary.projectCost.labourWages, 4400);
  assert.equal(accountSummary.projectCost.total, 4400);
  assert.equal(accountSummary.budget.remainingBudget, 5600);

  // Exports show only Labour without worker categories, counts, shifts, or wage rates
  const reportData = siteAccountsReport.prepareSiteAccountsReportData({
    siteId: 'site-1',
    siteName: 'Alpha Site',
    scope: 'full',
    filters: siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries,
  });
  const csv = siteAccountsReport.buildSiteAccountsReportCsv(reportData);
  const csvText = csv.rows.map((r) => r.join(',')).join('\n');
  assert.ok(csvText.includes('2026-12-17,Labour,Labour,,,,,3200'));
  assert.equal(csvText.includes('Mason'), false);
  assert.equal(csvText.includes('Male Helper'), false);

  const ledgerRowSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountLedgerRow.tsx'),
    'utf8',
  );
  assert.ok(ledgerRowSrc.includes("item.entryKind !== 'labour_wages'"));
});

test('3. Default Site Tab opens Overview on new site open without auto-opening Accounts', () => {
  const siteDetailsSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(app)/sites/[id].tsx'),
    'utf8',
  );

  assert.ok(siteDetailsSrc.includes("useState<SiteTab>('overview')"));
  assert.equal(siteDetailsSrc.includes("useState<SiteTab>('accounts')"), false);
  assert.ok(siteDetailsSrc.includes('useSharedValue(0)'));
  assert.ok(siteDetailsSrc.includes("setActiveTab('overview')"));
});
