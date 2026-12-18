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

function loadPdfModules() {
  const logoDataUri = loadTs('src/constants/logoDataUri.ts');
  const dateUtils = loadTs('src/lib/dateUtils.ts');
  const finance = loadTs('src/lib/finance.ts', {
    '@/lib/dateUtils': dateUtils,
  });
  const laborShifts = loadTs('src/lib/laborShifts.ts');
  const exportUtils = loadTs('src/lib/exportUtils.ts', {
    'react-native': { Platform: { OS: 'android' } },
  });
  const siteAccounts = loadTs('src/lib/siteAccounts.ts', {
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/dateUtils': dateUtils,
  });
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
  const reportsCalculations = loadTs('src/lib/reportsCalculations.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/siteAccounts': siteAccounts,
  });
  const smartSearch = loadTs('src/lib/smartSearch.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/laborShifts': laborShifts,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/siteAccounts': siteAccounts,
  });
  const expenseSuggestions = loadTs('src/lib/expenseSuggestions.ts');
  const supplierAccounts = loadTs('src/lib/supplierAccounts.ts', {
    '@/lib/expenseSuggestions': expenseSuggestions,
    '@/lib/finance': finance,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
  });
  const supplierAccountsReport = loadTs('src/lib/supplierAccountsReport.ts', {
    '@/constants/logoDataUri': logoDataUri,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
    '@/lib/supplierAccounts': supplierAccounts,
  });
  const reportExport = loadTs('src/lib/reportExport.ts', {
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
    '@/lib/finance': finance,
    '@/lib/siteAccountsLedger': siteAccountsLedger,
    '@/lib/siteAccountsReport': siteAccountsReport,
    '@/lib/smartSearch': smartSearch,
    '@/lib/supplierAccountsReport': supplierAccountsReport,
    '@/lib/weeklySalaryCalculations': weeklySalaryCalculations,
  });

  return {
    logoDataUri,
    exportUtils,
    siteAccountsReport,
    supplierAccountsReport,
    smartSearch,
    reportsCalculations,
    weeklySalaryCalculations,
    reportExport,
  };
}

function assertStandardHeader(html, expectedTitle, logoBase64, expectedRecordText) {
  assert.ok(html.includes(logoBase64), `${expectedTitle}: must embed official GRN logo base64`);
  assert.match(html, /class="header"/, `${expectedTitle}: must use .header container`);
  assert.match(html, /class="brand-row"/, `${expectedTitle}: must use .brand-row container`);
  assert.match(html, /class="logo"/, `${expectedTitle}: must use .logo image class`);
  assert.match(html, /<div class="brand-name">GRN Construction<\/div>/, `${expectedTitle}: must display GRN Construction`);
  assert.ok(
    html.includes(`<div class="report-subtitle">${expectedTitle}</div>`),
    `${expectedTitle}: must display report title`,
  );
  assert.match(html, /class="meta-right"/, `${expectedTitle}: must use .meta-right container`);
  assert.match(html, /<div>Generated: /, `${expectedTitle}: must include Generated date`);
  assert.ok(
    html.includes(expectedRecordText),
    `${expectedTitle}: must include record count (${expectedRecordText})`,
  );
  assert.match(html, /border-bottom:\s*1\.5px solid #0F5D71/, `${expectedTitle}: must have primary teal divider`);
  assert.match(html, /background:\s*#FFFFFF/, `${expectedTitle}: must use clean white background`);
}

test('All PDF report generators render standardized GRN Construction header with embedded logo', () => {
  const {
    logoDataUri,
    siteAccountsReport,
    supplierAccountsReport,
    smartSearch,
    reportsCalculations,
    weeklySalaryCalculations,
  } = loadPdfModules();

  const logo = logoDataUri.GRN_LOGO_BASE64;
  assert.ok(logo.startsWith('data:image/'), 'GRN_LOGO_BASE64 must be an embedded data URI');

  const siteAccountsHtml = siteAccountsReport.buildSiteAccountsReportPdfHtml({
    siteId: 'site-1',
    siteName: 'Sunrise Towers',
    totalBudget: 500000,
    scopeLabel: 'All Entries',
    dateRangeLabel: 'All Time',
    activeFilterSummary: null,
    generatedAtLabel: '18 Dec 2026, 12:00 PM',
    entries: [],
    summary: {
      matchingCount: 4,
      paymentIn: 100000,
      expensesTotal: 40000,
      balance: 60000,
      laborTotal: 20000,
      materialTotal: 15000,
      otherExpenseTotal: 5000,
      quantityTotalsByUnit: [],
    },
  });
  assertStandardHeader(siteAccountsHtml, 'Site Accounts Report', logo, 'Entries: 4');

  const supplierHtml = supplierAccountsReport.buildSupplierAccountsReportPdfHtml({
    supplierName: 'Shree Cement',
    scopeLabel: 'All Sites',
    siteLabel: 'All Sites',
    dateRangeLabel: 'All Time',
    generatedAtLabel: '18 Dec 2026, 12:00 PM',
    entries: [],
    siteBreakdown: [],
    summary: {
      matchingCount: 2,
      purchaseExpenseTotal: 25000,
      cashOutTotal: 25000,
      quantityTotalsByUnit: [],
    },
  });
  assertStandardHeader(supplierHtml, 'Supplier Accounts Report', logo, 'Entries: 2');

  const smartSearchHtml = smartSearch.buildSmartSearchPdfHtml(
    {
      entries: [],
      matchingCount: 7,
      totalAmount: 55000,
      byCategory: {},
    },
    {
      searchQuery: 'Cement',
      siteLabel: 'All Sites',
      dateRange: { start: '2026-12-01', end: '2026-12-18', isAllTime: false },
      generatedAtLabel: '18 Dec 2026, 12:00 PM',
    },
  );
  assertStandardHeader(smartSearchHtml, 'GRN Reports', logo, 'Entries: 7');

  const costReportHtml = reportsCalculations.buildCostReportPdfHtml({
    siteSummary: [
      { id: 's1', name: 'Site A', labor: 1000, material: 2000, expense: 500, total: 3500 },
    ],
    dateRange: { start: '2026-12-01', end: '2026-12-18', isAllTime: false },
    grandTotal: 3500,
    totalWorkerDays: 5,
  });
  assertStandardHeader(costReportHtml, 'Project Cost Report', logo, 'Sites: 1');

  const weeklyReportHtml = weeklySalaryCalculations.buildWeeklySalaryReportPdfHtml({
    siteName: 'Sunrise Towers',
    weekLabel: 'Week 3',
    fromDate: '2026-12-13',
    toDate: '2026-12-19',
    workFilterLabel: 'All Work',
    days: [
      {
        date: '2026-12-13',
        dayLabel: 'Sun',
        hasAttendance: true,
        categories: [
          {
            categoryLabel: 'Masonry',
            workers: 3,
            shifts: 3,
            rate: 800,
            amount: 2400,
          },
        ],
        dayTotal: 2400,
      },
    ],
    totalWages: 2400,
    advancesDeducted: 0,
    excessAdvance: 0,
    salaryToPay: 2400,
    generatedAtLabel: '18 Dec 2026, 12:00 PM',
  });
  assertStandardHeader(weeklyReportHtml, 'Weekly Salary Report', logo, 'Entries: 1');

  const legacyWeeklyHtml = weeklySalaryCalculations.buildWeeklySalaryPdfHtml({
    siteName: 'Sunrise Towers',
    fromDate: '2026-12-13',
    toDate: '2026-12-19',
    holidayDay: 0,
    masonryRows: { rows: [], workingDays: 0, totalMasonryCost: 0 },
    paintingSummary: { daysWorked: 0, totalPainterShifts: 0, totalCost: 0 },
    otherTradesSummary: [],
    customWorksSummary: [],
    grandTotalCost: 0,
  });
  assertStandardHeader(legacyWeeklyHtml, 'Weekly Labour Salary', logo, 'Entries: 0');
});

test('CanonicalReportSnapshot uses identical generated timestamp and branding for preview and downloaded PDF', () => {
  const { logoDataUri, reportExport } = loadPdfModules();

  const snapshot = reportExport.createSmartSearchReportSnapshot({
    format: 'pdf',
    result: {
      entries: [],
      matchingCount: 3,
      totalAmount: 12000,
      byCategory: {},
    },
    meta: {
      searchQuery: '',
      siteLabel: 'All Sites',
      dateRange: { start: '2026-12-01', end: '2026-12-18', isAllTime: true },
    },
  });

  assert.ok(snapshot.pdfHtml.includes(logoDataUri.GRN_LOGO_BASE64));
  assert.ok(snapshot.pdfHtml.includes(`Generated: ${snapshot.generatedAtLabel}`));
  assert.ok(snapshot.pdfHtml.includes('Entries: 3'));
});
