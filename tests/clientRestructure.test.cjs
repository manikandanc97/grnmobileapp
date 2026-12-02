const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (req) => {
    if (mocks[req]) return mocks[req];
    if (req.startsWith('@/')) {
      const target = path.join(ROOT, 'src', req.slice(2));
      if (fs.existsSync(target + '.ts')) return loadTsModule('src/' + req.slice(2) + '.ts', mocks);
    }
    return require(req);
  };

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const laborShifts = loadTsModule('src/lib/laborShifts.ts');

test('all 10 worker roles map into the 6 client trade tabs', () => {
  const mappedRoles = new Set(laborShifts.LABOR_TRADES.flatMap((t) => t.roleKeys));
  for (const role of laborShifts.WORKER_ROLES) {
    assert.equal(mappedRoles.has(role.key), true, `Missing role ${role.key} in LABOR_TRADES`);
  }
  assert.equal(laborShifts.LABOR_TRADES.length, 6);
});

test('painting weekly calculation: 6 painters x 6 days x 900 = 32400 (not 5400)', () => {
  let weeklyTotal = 0;
  for (let d = 0; d < 6; d++) {
    const dayRecord = { painter_count: 6, painter_rate: 900 };
    weeklyTotal += laborShifts.calculateTradeCost(dayRecord, 'painting');
  }
  assert.equal(weeklyTotal, 32400);
});

test('lump sum entry never double counts wage-based counts for the same trade', () => {
  const record = {
    mason_count: 2,
    mason_rate: 1000,
    electrician_count: 4,
    electrician_rate: 1000,
    lump_sum_entries: {
      electrical: {
        enabled: true,
        persons: 4,
        shift: '1',
        labourDays: 4,
        amount: 3500,
      },
    },
  };

  // Masonry = 2 * 1000 = 2000; Electrical = 3500 (lump sum, NOT 4000 + 3500)
  assert.equal(laborShifts.calculateRecordLaborCost(record), 5500);
  // Headcount = 2 masons + 4 electrical lump sum persons = 6 (NOT 2 + 4 + 4)
  assert.equal(laborShifts.calculateRecordLaborCount(record), 6);
});

test('material stock equals purchased minus used plus returns/adjustments', () => {
  const materialsMod = loadTsModule('src/services/materials.ts', {
    '@/lib/supabase': { supabase: {} },
    './sites': { formatDatabaseError: (e, f) => f },
    '@/lib/dataSync': { dataSync: { notify: () => {} } },
    './notifications': { createNotification: async () => {} },
    './offlineStorage': { offlineStorage: {} },
    './offlineQueue': { offlineQueue: {}, generateUUID: () => 'id' },
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
  });

  const purchases = [
    {
      id: '1',
      name: 'Cement',
      category: 'Cement',
      siteId: 'site-1',
      siteName: 'Site A',
      quantity: 100,
      received: 100,
      used: 10,
      unit: 'Bags',
      status: 'Available',
      unitPrice: 400,
      totalCost: 40000,
      lastUpdated: '2026-12-01',
    },
    {
      id: '2',
      name: 'Cement',
      category: 'Cement',
      siteId: 'site-1',
      siteName: 'Site A',
      quantity: 50,
      received: 50,
      used: 0,
      unit: 'Bags',
      status: 'Available',
      unitPrice: 420,
      totalCost: 21000,
      lastUpdated: '2026-12-02',
    },
  ];

  const movements = [
    { site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'USAGE', quantity: 25 },
    { site_id: 'site-1', material_name: 'Cement', unit: 'Bags', movement_type: 'RETURN', quantity: 5 },
  ];

  const stock = materialsMod.computeSiteStockSummary(purchases, movements);
  assert.equal(stock.length, 1);
  // Total purchased = 100 + 50 + 5 (return) = 155; Total used = 10 + 25 = 35; Available = 120
  assert.equal(stock[0].availableQuantity, 120);
});
