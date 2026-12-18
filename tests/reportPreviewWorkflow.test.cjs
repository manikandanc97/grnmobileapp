'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { unzipSync } = require('fflate');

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

function loadWorkflowModules(overrides = {}) {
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
  const logoDataUri = loadTs('src/constants/logoDataUri.ts');
  const exportUtils = loadTs('src/lib/exportUtils.ts', {
    'react-native': { Platform: { OS: overrides.platformOS || 'android' } },
    'expo-file-system': overrides.expoFileSystem || {},
    'expo-sharing': overrides.expoSharing || {},
    'expo-print': overrides.expoPrint || {},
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
  const reportPreviewStore = loadTs('src/lib/reportPreviewStore.ts', {
    'expo-file-system': overrides.expoFileSystem || {},
  });
  const xlsxGenerator = loadTs('src/lib/xlsxGenerator.ts', {
    '@/lib/reportExport': reportExport,
  });

  return {
    exportUtils,
    reportExport,
    reportPreviewStore,
    xlsxGenerator,
  };
}

test('Site Accounts snapshot isolates siteId, preserves filters, and generates valid XLSX', async () => {
  const { reportExport, xlsxGenerator } = loadWorkflowModules();

  const entries = [
    {
      id: 'exp-1',
      source: 'expenses',
      entryKind: 'expense',
      siteId: 'site-a',
      siteName: 'Site Alpha',
      date: '2026-12-01',
      title: 'Cement Bags',
      subtitle: null,
      supplierName: 'UltraTech',
      quantity: 50,
      unit: 'bags',
      rate: 380,
      amount: 19000,
      direction: 'out',
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'exp-2',
      source: 'expenses',
      entryKind: 'expense',
      siteId: 'site-b',
      siteName: 'Site Beta',
      date: '2026-12-01',
      title: 'Steel Rods',
      subtitle: null,
      supplierName: 'Tata',
      quantity: 10,
      unit: 'ton',
      rate: 60000,
      amount: 600000,
      direction: 'out',
      createdAt: '2026-12-01T11:00:00Z',
    },
  ];

  const snapshot = reportExport.createSiteAccountsReportSnapshot({
    siteId: 'site-a',
    siteName: 'Site Alpha',
    scope: 'filtered',
    filters: {
      transactionType: 'expense',
      dateRange: 'this_month',
      customStartDate: null,
      customEndDate: null,
      query: 'Cement',
    },
    entries,
    format: 'xlsx',
  });

  assert.equal(snapshot.siteName, 'Site Alpha');
  assert.equal(snapshot.recordCount, 1);
  assert.equal(snapshot.spreadsheet.rows.length, 1);
  assert.equal(snapshot.spreadsheet.rows[0][7].raw, 19000);
  assert.ok(snapshot.appliedFilters.some((f) => f.includes('Cement')));
  assert.ok(snapshot.pdfHtml.includes('Site Alpha'));
  assert.ok(!snapshot.pdfHtml.includes('Steel Rods'));

  const buffer = await xlsxGenerator.buildXlsxArrayBuffer(snapshot);
  const bytes = new Uint8Array(buffer);
  assert.ok(bytes.length > 200);
  // XLSX files are ZIP archives starting with PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const unzipped = unzipSync(bytes);
  const decoder = new TextDecoder();
  const sheetXml = decoder.decode(unzipped['xl/worksheets/sheet1.xml']);
  const sharedStringsXml = decoder.decode(unzipped['xl/sharedStrings.xml']);
  const stylesXml = decoder.decode(unzipped['xl/styles.xml']);

  // Verify GRN branding, site isolation, filters, and column headers in XLSX
  assert.ok(sharedStringsXml.includes('GRN Construction — Site Accounts Report'));
  assert.ok(sharedStringsXml.includes('Site Alpha'));
  assert.ok(sharedStringsXml.includes('Cement'));
  assert.ok(sharedStringsXml.includes('Transaction Type'));
  assert.ok(sharedStringsXml.includes('Amount (INR)'));
  assert.ok(sharedStringsXml.includes('TOTAL RECORDS'));
  assert.ok(!sharedStringsXml.includes('Site Beta'));
  assert.ok(!sharedStringsXml.includes('Steel Rods'));

  // Verify numeric values and INR currency format
  assert.ok(sheetXml.includes('<v>50</v>'));
  assert.ok(sheetXml.includes('<v>380</v>'));
  assert.ok(sheetXml.includes('<v>19000</v>'));
  assert.ok(stylesXml.includes('₹#,##0.00'));
});

test('Large report (500 rows) is preserved without truncation in preview and XLSX', async () => {
  const { reportExport, xlsxGenerator } = loadWorkflowModules();

  const entries = Array.from({ length: 500 }, (_, i) => ({
    id: `entry-${i}`,
    entryKind: 'expense',
    date: '2026-12-10',
    siteId: 'site-a',
    siteName: 'Site Alpha',
    description: `Material Item ${i + 1}`,
    sellerName: 'Vendor X',
    quantity: 2,
    unit: 'pcs',
    rate: 150,
    amount: 300,
  }));

  const snapshot = reportExport.createSmartSearchReportSnapshot({
    format: 'xlsx',
    result: {
      entries,
      matchingCount: 500,
      totalAmount: 150000,
    },
    meta: {
      searchQuery: 'Material',
      siteLabel: 'Site Alpha',
      dateRange: { isAllTime: true, start: '', end: '' },
    },
  });

  assert.equal(snapshot.recordCount, 500);
  assert.equal(snapshot.spreadsheet.rows.length, 500);
  assert.equal(snapshot.spreadsheet.totalsRows[0][7].raw, 150000);

  const buffer = await xlsxGenerator.buildXlsxArrayBuffer(snapshot);
  assert.ok(buffer.byteLength > 1000);
  const unzipped = unzipSync(new Uint8Array(buffer));
  const decoder = new TextDecoder();
  const sheetXml = decoder.decode(unzipped['xl/worksheets/sheet1.xml']);
  const sharedStringsXml = decoder.decode(unzipped['xl/sharedStrings.xml']);

  assert.ok(sharedStringsXml.includes('Material Item 1'));
  assert.ok(sharedStringsXml.includes('Material Item 500'));
  assert.ok(sharedStringsXml.includes('GRAND TOTAL'));
  assert.ok(sheetXml.includes('<v>150000</v>'));
});

test('Weekly Salary snapshot preserves totals and work group breakdowns', () => {
  const { reportExport } = loadWorkflowModules();

  const snapshot = reportExport.createWeeklySalaryReportSnapshot({
    format: 'pdf',
    siteName: 'Site Alpha',
    siteLocation: 'Chennai',
    weekLabel: 'Dec 14 - Dec 20',
    fromDate: '2026-12-14',
    toDate: '2026-12-20',
    workFilterLabel: 'All Works',
    days: [
      {
        ymd: '2026-12-14',
        dayFullName: 'Monday',
        hasAttendance: true,
        isFuture: false,
        categories: [{ label: 'Mason', count: 2, shifts: 2, rate: 900, wages: 1800 }],
      },
    ],
    totalWages: 1800,
    advancesDeducted: 300,
    previouslyPaid: 0,
    excessAdvance: 0,
    salaryToPay: 1500,
    workGroups: [
      {
        key: 'masonry',
        label: 'Masonry',
        grossWages: 1800,
        advancesDeducted: 300,
        previouslyPaid: 0,
        netSalary: 1500,
        excessAdvance: 0,
      },
    ],
  });

  assert.equal(snapshot.reportName, 'Weekly Salary Report');
  assert.equal(snapshot.recordCount, 1);
  assert.ok(snapshot.pdfHtml.includes('Site Alpha'));
  assert.ok(snapshot.spreadsheet.summaryItems.some((s) => s.label === 'Salary to Pay'));
});

test('Preview store cleans up temp file on cancel and handles cancelled file picker', async () => {
  let deleted = false;
  class FakeFile {
    constructor(uri) {
      this.uri = uri;
      this.exists = true;
    }
    delete() {
      deleted = true;
      this.exists = false;
    }
    async bytes() {
      return new Uint8Array([1, 2, 3]);
    }
  }
  const FakeDirectory = {
    async pickDirectoryAsync() {
      throw new Error('User cancelled directory selection');
    },
  };

  const { reportExport, reportPreviewStore, exportUtils } = loadWorkflowModules({
    platformOS: 'android',
    expoFileSystem: { File: FakeFile, Directory: FakeDirectory },
  });

  const snapshot = reportExport.createSmartSearchReportSnapshot({
    format: 'pdf',
    result: { entries: [], matchingCount: 0, totalAmount: 0 },
    meta: {
      searchQuery: '',
      siteLabel: 'All Sites',
      dateRange: { isAllTime: true, start: '', end: '' },
    },
  });

  const id = reportPreviewStore.registerReportSnapshot(snapshot);
  reportPreviewStore.setSnapshotTempFileUri(id, 'file:///cache/test.pdf');
  assert.equal(reportPreviewStore.getSnapshotTempFileUri(id), 'file:///cache/test.pdf');

  const saveResult = await exportUtils.saveGeneratedFileToDevice({
    uri: 'file:///cache/test.pdf',
    filename: 'test.pdf',
    mimeType: 'application/pdf',
    uti: 'com.adobe.pdf',
  });
  assert.equal(saveResult.status, 'cancelled');

  await reportPreviewStore.cleanupReportSnapshot(id);
  assert.equal(deleted, true);
  assert.equal(reportPreviewStore.getReportSnapshot(id), null);

  await assert.rejects(
    () =>
      exportUtils.saveGeneratedFileToDevice({
        uri: '',
        filename: 'test.pdf',
        mimeType: 'application/pdf',
        uti: 'com.adobe.pdf',
      }),
    /No generated report file/,
  );
});

test('PDF generation moves temp file into cache, saves on confirm, and cleans up', async () => {
  const files = new Map();
  files.set('file:///tmp/print-raw.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46])); // %PDF

  class FakeFile {
    constructor(...parts) {
      if (parts.length === 1) {
        this.uri = parts[0];
      } else {
        const base = typeof parts[0] === 'string' ? parts[0] : parts[0].uri;
        this.uri = `${base}/${parts.slice(1).join('/')}`;
      }
    }
    get exists() {
      return files.has(this.uri);
    }
    create() {
      files.set(this.uri, new Uint8Array());
    }
    write(bytes) {
      files.set(this.uri, bytes);
    }
    move(target) {
      const data = files.get(this.uri) || new Uint8Array();
      files.set(target.uri, data);
      files.delete(this.uri);
    }
    delete() {
      files.delete(this.uri);
    }
    async bytes() {
      return files.get(this.uri) || new Uint8Array();
    }
  }

  const FakeDirectory = {
    async pickDirectoryAsync() {
      return {
        uri: 'content://downloads/grn',
        createFile(name) {
          return new FakeFile('content://downloads/grn', name);
        },
      };
    },
  };

  const { reportExport, reportPreviewStore, exportUtils } = loadWorkflowModules({
    platformOS: 'android',
    expoFileSystem: {
      File: FakeFile,
      Paths: { cache: 'file:///cache' },
      Directory: FakeDirectory,
    },
    expoPrint: {
      async printToFileAsync({ html }) {
        assert.ok(html.includes('Site Alpha'));
        return { uri: 'file:///tmp/print-raw.pdf' };
      },
    },
  });

  const snapshot = reportExport.createSmartSearchReportSnapshot({
    format: 'pdf',
    result: { entries: [], matchingCount: 0, totalAmount: 0 },
    meta: {
      searchQuery: '',
      siteLabel: 'Site Alpha',
      dateRange: { isAllTime: true, start: '', end: '' },
    },
  });
  const id = reportPreviewStore.registerReportSnapshot(snapshot);
  const cachedUri = await exportUtils.generateLocalPdfFile(snapshot.pdfHtml, snapshot.filenameBase);
  assert.ok(cachedUri.startsWith('file:///cache/'));
  assert.ok(cachedUri.endsWith('.pdf'));
  assert.equal(files.has(cachedUri), true);
  assert.equal(files.has('file:///tmp/print-raw.pdf'), false);

  reportPreviewStore.setSnapshotTempFileUri(id, cachedUri);
  const saveResult = await exportUtils.saveGeneratedFileToDevice({
    uri: cachedUri,
    filename: `${snapshot.filenameBase}.pdf`,
    mimeType: 'application/pdf',
    uti: 'com.adobe.pdf',
  });
  assert.equal(saveResult.status, 'saved');
  assert.ok(files.has(saveResult.savedUri));

  await reportPreviewStore.cleanupReportSnapshot(id);
  assert.equal(files.has(cachedUri), false);
  assert.equal(files.has(saveResult.savedUri), true);
});

test('Active export UI routes exclusively through preview workflow with no legacy CSV buttons', () => {
  const uiFiles = [
    'src/components/sites/details/SiteAccountsExportSheet.tsx',
    'src/components/sites/details/SiteAccountsTab.tsx',
    'src/components/labor/WeeklySalaryExportSheet.tsx',
    'src/components/sites/details/SiteWeeklySalaryView.tsx',
    'src/components/search/SmartSearchView.tsx',
  ];

  for (const relPath of uiFiles) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(!content.includes('Export CSV'), `Legacy "Export CSV" label found in ${relPath}`);
    assert.ok(!content.includes('exportRowsAsCsv'), `Legacy direct CSV export found in ${relPath}`);
    assert.ok(!content.includes('exportHtmlAsPdf'), `Legacy direct PDF export found in ${relPath}`);
  }

  const previewScreen = fs.readFileSync(
    path.join(ROOT, 'src/app/(app)/reports/preview.tsx'),
    'utf8',
  );
  assert.match(previewScreen, /Download PDF/);
  assert.match(previewScreen, /Download Excel/);
  assert.match(previewScreen, /Cancel/);
});
