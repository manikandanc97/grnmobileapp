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

function loadReportModules() {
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
  const siteAccountsReport = loadTs('src/lib/siteAccountsReport.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });

  return {
    siteAccounts,
    siteAccountsLedger,
    exportUtils,
    siteAccountsReport,
    logoDataUri,
  };
}

const SITE_A = '11111111-1111-4111-8111-111111111111';
const SITE_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeLedgerFixtures() {
  return [
    {
      id: 'expenses:exp-1',
      source: 'expenses',
      sourceId: 'exp-1',
      siteId: SITE_A,
      ownerId: OWNER_A,
      date: '2026-12-10',
      description: 'OPC 53 Cement',
      entryKind: 'material_purchase',
      entryMode: 'quantity_rate',
      quantity: 80,
      unit: 'Bags',
      rate: 320,
      amount: 25600,
      supplierName: 'Sri Balaji Traders',
      category: 'Materials',
      cashImpact: 'out',
      cashAmount: 25600,
      costImpact: 25600,
      isHistoricalLegacy: false,
      deduplicatedReason: null,
    },
    {
      id: 'expenses:exp-2',
      source: 'expenses',
      sourceId: 'exp-2',
      siteId: SITE_A,
      ownerId: OWNER_A,
      date: '2026-12-11',
      description: 'River Sand',
      entryKind: 'material_purchase',
      entryMode: 'quantity_rate',
      quantity: 120,
      unit: 'CFT',
      rate: 55,
      amount: 6600,
      supplierName: 'Kaveri Aggregates',
      category: 'Materials',
      cashImpact: 'out',
      cashAmount: 6600,
      costImpact: 6600,
      isHistoricalLegacy: false,
      deduplicatedReason: null,
    },
    {
      id: 'expenses:exp-3',
      source: 'expenses',
      sourceId: 'exp-3',
      siteId: SITE_A,
      ownerId: OWNER_A,
      date: '2026-12-12',
      description: 'Client Advance',
      entryKind: 'payment_in',
      entryMode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      amount: 50000,
      supplierName: null,
      category: null,
      cashImpact: 'in',
      cashAmount: 50000,
      costImpact: 0,
      isHistoricalLegacy: false,
      deduplicatedReason: null,
    },
    {
      id: 'expenses:exp-other-site',
      source: 'expenses',
      sourceId: 'exp-other-site',
      siteId: SITE_B,
      ownerId: OWNER_A,
      date: '2026-12-12',
      description: 'Foreign Site Steel',
      entryKind: 'material_purchase',
      entryMode: 'quantity_rate',
      quantity: 10,
      unit: 'Tons',
      rate: 60000,
      amount: 600000,
      supplierName: 'Other Supplier',
      category: null,
      cashImpact: 'out',
      cashAmount: 600000,
      costImpact: 600000,
      isHistoricalLegacy: false,
      deduplicatedReason: null,
    },
  ];
}

test('prepareSiteAccountsReportData enforces site isolation and computes accurate totals and unit-grouped quantities', () => {
  const { siteAccountsLedger, siteAccountsReport } = loadReportModules();
  const entries = makeLedgerFixtures();

  const report = siteAccountsReport.prepareSiteAccountsReportData({
    siteId: SITE_A,
    siteName: 'GRN Villa Phase 2',
    scope: 'full',
    filters: siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries,
    generatedAt: new Date('2026-12-17T10:30:00Z'),
  });

  assert.equal(report.entries.length, 3);
  assert.equal(report.entries.some((e) => e.siteId === SITE_B), false);
  assert.equal(report.dateRangeLabel, 'All Dates');
  assert.equal(report.scopeLabel, 'Full Site Accounts');
  assert.equal(report.summary.matchingCount, 3);
  assert.equal(report.summary.expensesTotal, 32200);
  assert.equal(report.summary.paymentIn, 50000);
  assert.equal(report.summary.paymentOut, 32200);
  assert.equal(report.summary.balance, 17800);
  assert.deepEqual(report.summary.quantityTotalsByUnit, [
    { unit: 'Bags', totalQuantity: 80 },
    { unit: 'CFT', totalQuantity: 120 },
  ]);
});

test('CSV export includes all required columns, totals, unit quantities, BOM, and no Paid/Unpaid/Pending fields', () => {
  const { siteAccountsLedger, exportUtils, siteAccountsReport } = loadReportModules();
  const entries = makeLedgerFixtures();

  const filters = {
    ...siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    transactionType: 'other',
    dateRange: 'custom',
    customStartDate: '2026-12-10',
    customEndDate: '2026-12-12',
  };
  const filtered = siteAccountsLedger.filterSiteAccountLedgerEntries(
    entries.filter((e) => e.siteId === SITE_A),
    filters,
  );

  const report = siteAccountsReport.prepareSiteAccountsReportData({
    siteId: SITE_A,
    siteName: 'GRN Villa Phase 2',
    scope: 'filtered',
    filters,
    entries: filtered,
    generatedAt: new Date('2026-12-17T10:30:00Z'),
  });

  const csvData = siteAccountsReport.buildSiteAccountsReportCsv(report);
  const csvContent = exportUtils.buildCsvContent(csvData.headers, csvData.rows);

  assert.equal(csvContent.startsWith('\uFEFF'), true);
  assert.match(csvContent, /Site Name,GRN Villa Phase 2/);
  assert.match(csvContent, /Report Scope,Filtered Results/);
  assert.match(csvContent, /Date,Transaction Type,Description,Supplier,Quantity,Unit,Rate,Amount/);
  assert.match(csvContent, /2026-12-10,Material,OPC 53 Cement,Sri Balaji Traders,80,Bags,320,25600/);
  assert.match(csvContent, /2026-12-11,Material,River Sand,Kaveri Aggregates,120,CFT,55,6600/);
  assert.match(csvContent, /Total Expense,32200/);
  assert.match(csvContent, /QUANTITY TOTALS BY UNIT,Total Quantity/);
  assert.match(csvContent, /Bags,80/);
  assert.match(csvContent, /CFT,120/);

  assert.equal(/\b(Paid|Unpaid|Pending)\b/.test(csvContent), false);
});

test('PDF HTML export includes GRN branding, logo, escaped content, totals, unit quantities, and no Paid/Unpaid/Pending', () => {
  const { siteAccountsLedger, siteAccountsReport, logoDataUri } = loadReportModules();
  const entries = makeLedgerFixtures();
  entries[0].description = 'OPC <53> Cement & "Steel"';

  const report = siteAccountsReport.prepareSiteAccountsReportData({
    siteId: SITE_A,
    siteName: 'GRN & Sons Tower',
    scope: 'full',
    filters: siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries,
    generatedAt: new Date('2026-12-17T10:30:00Z'),
  });

  const html = siteAccountsReport.buildSiteAccountsReportPdfHtml(report);

  assert.match(html, /GRN Construction/);
  assert.match(html, /Site Accounts Report/);
  assert.equal(html.includes(logoDataUri.GRN_LOGO_BASE64), true);
  assert.match(html, /#0F5D71/);
  assert.match(html, /GRN &amp; Sons Tower/);
  assert.match(html, /OPC &lt;53&gt; Cement &amp; &quot;Steel&quot;/);
  assert.match(html, /Sri Balaji Traders/);
  assert.match(html, /Quantity Totals by Unit/);
  assert.match(html, /<strong>80<\/strong> Bags/);
  assert.match(html, /<strong>120<\/strong> CFT/);
  assert.match(html, /<th>Date<\/th>/);
  assert.match(html, /<th>Transaction Type<\/th>/);
  assert.match(html, /<th>Description<\/th>/);
  assert.match(html, /<th>Supplier<\/th>/);
  assert.match(html, /<th class="num">Quantity<\/th>/);
  assert.match(html, /<th>Unit<\/th>/);
  assert.match(html, /<th class="num">Rate<\/th>/);
  assert.match(html, /<th class="num">Amount<\/th>/);
  assert.equal(/\b(Paid|Unpaid|Pending)\b/.test(html), false);
});

test('Export handles all matching records beyond pagination limit (e.g. 35 records > 25 page size)', () => {
  const { siteAccountsLedger, siteAccountsReport } = loadReportModules();
  const manyEntries = Array.from({ length: 35 }, (_, idx) => ({
    id: `expenses:exp-${idx + 1}`,
    source: 'expenses',
    sourceId: `exp-${idx + 1}`,
    siteId: SITE_A,
    ownerId: OWNER_A,
    date: '2026-12-15',
    description: `Material Item ${idx + 1}`,
    entryKind: 'material_purchase',
    entryMode: 'quantity_rate',
    quantity: 2,
    unit: 'Bags',
    rate: 100,
    amount: 200,
    supplierName: 'Bulk Supplier',
    category: null,
    cashImpact: 'out',
    cashAmount: 200,
    costImpact: 200,
    isHistoricalLegacy: false,
    deduplicatedReason: null,
  }));

  const paginated = siteAccountsLedger.paginateLedgerEntries(manyEntries, 25);
  assert.equal(paginated.items.length, 25);
  assert.equal(paginated.hasMore, true);

  const report = siteAccountsReport.prepareSiteAccountsReportData({
    siteId: SITE_A,
    siteName: 'Large Site',
    scope: 'full',
    filters: siteAccountsLedger.DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS,
    entries: manyEntries,
  });

  assert.equal(report.entries.length, 35);
  assert.equal(report.summary.matchingCount, 35);
  assert.equal(report.summary.expensesTotal, 7000);
  assert.deepEqual(report.summary.quantityTotalsByUnit, [
    { unit: 'Bags', totalQuantity: 70 },
  ]);
});

test('Hook and UI wiring pass unpaginated allEntries and filteredEntries to SiteAccountsTab export', () => {
  const hookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useSiteAccounts.ts'), 'utf8');
  const screenSrc = fs.readFileSync(path.join(ROOT, 'src/app/(app)/sites/[id].tsx'), 'utf8');
  const tabSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/sites/details/SiteAccountsTab.tsx'),
    'utf8',
  );

  assert.match(hookSrc, /allEntries,/);
  assert.match(hookSrc, /filteredEntries,/);
  assert.match(screenSrc, /allEntries=\{siteAccounts\.allEntries\}/);
  assert.match(screenSrc, /filteredEntries=\{siteAccounts\.filteredEntries\}/);
  assert.match(tabSrc, /const fullExportEntries = allEntries \?\? entries;/);
  assert.match(tabSrc, /const filteredExportEntries = filteredEntries \?\? entries;/);
  assert.match(tabSrc, /createSiteAccountsReportSnapshot/);
  assert.match(tabSrc, /registerReportSnapshot/);
  assert.match(tabSrc, /\/reports\/preview/);
});
