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

function loadSmartSearchModule() {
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
  const reportsCalculations = loadTs('src/lib/reportsCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });

  return loadTs('src/lib/smartSearch.ts', {
    '@/lib/siteAccounts': siteAccounts,
    '@/lib/finance': finance,
    '@/lib/reportsCalculations': reportsCalculations,
    '@/lib/exportUtils': exportUtils,
  });
}

const SITE_A = '11111111-1111-4111-8111-111111111111';
const SITE_B = '22222222-2222-4222-8222-222222222222';
const OWNER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeFixtures() {
  const sites = [
    { id: SITE_A, name: 'Alpha Towers' },
    { id: SITE_B, name: 'Beta Villas' },
  ];

  const expenses = [
    {
      id: 'exp-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'OPC 53 Cement',
      amount: 16000,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-12-10',
      entry_kind: 'material_purchase',
      entry_mode: 'quantity_rate',
      quantity: 50,
      unit: 'Bags',
      rate: 320,
      vendor: 'Sri Lakshmi Traders',
      notes: 'Delivered at gate 2',
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-10T10:00:00Z',
    },
    {
      id: 'exp-2',
      owner_id: OWNER_A,
      site_id: SITE_B,
      title: 'JCB Excavation',
      amount: 4500,
      category: 'Equipment',
      payment_status: 'Paid',
      expense_date: '2026-12-15',
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: 'Murugan Earthmovers',
      notes: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-15T10:00:00Z',
    },
    // Linked duplicate should be excluded
    {
      id: 'exp-dup',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Duplicate Steel Entry',
      amount: 7000,
      category: 'Materials',
      payment_status: 'Paid',
      expense_date: '2026-12-11',
      entry_kind: 'material_purchase',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: 'Sri Lakshmi Traders',
      notes: null,
      linked_material_id: 'mat-1',
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-11T09:00:00Z',
    },
    // Advance payment movement should be excluded from project costs
    {
      id: 'exp-adv',
      owner_id: OWNER_A,
      site_id: SITE_A,
      title: 'Labour Advance',
      amount: 1000,
      category: 'Labour',
      payment_status: 'Paid',
      expense_date: '2026-12-14',
      entry_kind: 'labour_advance',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: null,
      notes: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-14T12:00:00Z',
    },
    // Other owner record should be isolated
    {
      id: 'exp-other-owner',
      owner_id: OWNER_B,
      site_id: SITE_A,
      title: 'Other Owner Expense',
      amount: 9999,
      category: 'Other',
      payment_status: 'Paid',
      expense_date: '2026-12-15',
      entry_kind: 'expense',
      entry_mode: 'lump_sum',
      quantity: null,
      unit: null,
      rate: null,
      vendor: null,
      notes: null,
      linked_material_id: null,
      linked_expense_id: null,
      linked_cash_transaction_id: null,
      deleted_at: null,
      created_at: '2026-12-15T12:00:00Z',
    },
  ];

  const materials = [
    {
      id: 'mat-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      name: 'TMT Steel 12mm',
      category: 'Steel',
      quantity: 100,
      unit: 'Kg',
      status: 'Available',
      used: 0,
      received: 100,
      unit_price: 70,
      total_cost: 7000,
      supplier: 'Apex Steels',
      remarks: 'Fe550D grade',
      purchase_date: '2026-12-11',
      last_updated: '2026-12-11',
      created_at: '2026-12-11T08:00:00Z',
      updated_at: '2026-12-11T08:00:00Z',
      deleted_at: null,
    },
  ];

  const laborRows = [
    {
      id: 'lab-1',
      owner_id: OWNER_A,
      site_id: SITE_A,
      work_date: '2026-12-15',
      mason_count: 2,
      mason_rate: 1000,
      men_helper_count: 1,
      men_helper_rate: 600,
      women_helper_count: 0,
      women_helper_rate: 0,
      painter_count: 0,
      painter_rate: 0,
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
      created_at: '2026-12-15T18:00:00Z',
      updated_at: '2026-12-15T18:00:00Z',
    },
  ];

  return { sites, expenses, materials, laborRows };
}

test('AccountBottomSheet removes Account ID row and Copy ID button while preserving auth', () => {
  const sheetSrc = fs.readFileSync(path.join(ROOT, 'src/components/account/AccountBottomSheet.tsx'), 'utf8');
  assert.doesNotMatch(sheetSrc, /title="Account ID"/);
  assert.doesNotMatch(sheetSrc, /Copy Account ID/);
  assert.doesNotMatch(sheetSrc, /handleCopyAccountId/);
  assert.match(sheetSrc, /useAuth/);
});

test('Smart Search searches description, seller, and site across unified ledger without duplication', () => {
  const smartSearch = loadSmartSearchModule();
  const { sites, expenses, materials, laborRows } = makeFixtures();

  const all = smartSearch.buildSmartSearchResults({
    sites,
    ownerId: OWNER_A,
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
    searchQuery: '',
    expenses,
    materials,
    laborRows,
  });

  // exp-1 (16000) + exp-2 (4500) + mat-1 (7000) + lab-1 (2600) = 30100
  assert.equal(all.matchingCount, 4);
  assert.equal(all.totalAmount, 30100);

  const cement = all.entries.find((e) => e.description === 'OPC 53 Cement');
  assert.equal(cement.notes, 'Delivered at gate 2');
  assert.equal(cement.sellerName, 'Sri Lakshmi Traders');

  const steel = all.entries.find((e) => e.description === 'TMT Steel 12mm');
  assert.equal(steel.notes, 'Fe550D grade');

  // Partial search by seller
  const bySeller = smartSearch.buildSmartSearchResults({
    sites,
    ownerId: OWNER_A,
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
    searchQuery: 'apex',
    expenses,
    materials,
    laborRows,
  });
  assert.equal(bySeller.matchingCount, 1);
  assert.equal(bySeller.totalAmount, 7000);

  // Partial search by site name
  const bySite = smartSearch.buildSmartSearchResults({
    sites,
    ownerId: OWNER_A,
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
    searchQuery: 'beta',
    expenses,
    materials,
    laborRows,
  });
  assert.equal(bySite.matchingCount, 1);
  assert.equal(bySite.totalAmount, 4500);

  // Date & site filter
  const filtered = smartSearch.buildSmartSearchResults({
    sites,
    ownerId: OWNER_A,
    selectedSiteId: SITE_A,
    dateRange: { start: '2026-12-15', end: '2026-12-15', isAllTime: false },
    searchQuery: '',
    expenses,
    materials,
    laborRows,
  });
  assert.equal(filtered.matchingCount, 1);
  assert.equal(filtered.totalAmount, 2600);
});

test('Smart Search exports all matching records with exact Grand Total and GRN formatting', () => {
  const smartSearch = loadSmartSearchModule();
  const { sites, expenses, materials, laborRows } = makeFixtures();

  const result = smartSearch.buildSmartSearchResults({
    sites,
    ownerId: OWNER_A,
    selectedSiteId: 'all',
    dateRange: { start: '', end: '', isAllTime: true },
    searchQuery: '',
    expenses,
    materials,
    laborRows,
  });

  const meta = {
    searchQuery: '',
    siteLabel: 'All Sites',
    dateRange: { start: '', end: '', isAllTime: true },
  };

  const csv = smartSearch.buildSmartSearchCsv(result, meta);
  assert.deepEqual(csv.headers, [
    'Date',
    'Site',
    'Description',
    'Seller',
    'Quantity',
    'Unit',
    'Rate',
    'Amount',
  ]);
  const totalRow = csv.rows[csv.rows.length - 1];
  assert.equal(totalRow[0], 'GRAND TOTAL');
  assert.equal(totalRow[7], result.totalAmount);

  const html = smartSearch.buildSmartSearchPdfHtml(result, meta);
  assert.ok(html.includes('GRN Construction — Smart Search Report'));
  assert.ok(html.includes('#0F5D71'));
  assert.ok(html.includes('₹30,100'));
  assert.ok(html.includes('Matching Entries:</strong> 4'));
});

test('groupReportEntriesByDate groups entries by date and preserves pagination slice counts', () => {
  const smartSearch = loadSmartSearchModule();
  const sample = [
    { id: '1', date: '2026-12-17', description: 'Cement' },
    { id: '2', date: '2026-12-17', description: 'Sand' },
    { id: '3', date: '2026-12-15', description: 'Bricks' },
  ];

  const grouped = smartSearch.groupReportEntriesByDate(sample);
  assert.deepEqual(
    grouped.map((item) => (item.type === 'header' ? `${item.date}:${item.count}` : item.id)),
    ['2026-12-17:2', '1', '2', '2026-12-15:1', '3']
  );

  // Paginated slice of 2 items only includes first date header + 2 entries
  const firstPage = smartSearch.groupReportEntriesByDate(sample.slice(0, 2));
  assert.deepEqual(
    firstPage.map((item) => (item.type === 'header' ? `${item.date}:${item.count}` : item.id)),
    ['2026-12-17:2', '1', '2']
  );
});
