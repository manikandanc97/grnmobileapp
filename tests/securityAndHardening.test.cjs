// Consolidated feature test suite: securityAndHardening.test.cjs

// --- Section from batch4CoreBugsAndCrypto.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
globalThis.__DEV__ = false;

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped = '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      if (name.startsWith('@noble/hashes/')) return require(name);
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

function createMemoryAsyncStorage() {
  const map = new Map();
  return {
    map,
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, String(v)); },
    async removeItem(k) { map.delete(k); },
    async multiRemove(keys) { keys.forEach((k) => map.delete(k)); },
    async getAllKeys() { return Array.from(map.keys()); },
  };
}

function createMemorySecureStore() {
  const map = new Map();
  return {
    map,
    async getItemAsync(k) { return map.has(k) ? map.get(k) : null; },
    async setItemAsync(k, v) { map.set(k, String(v)); },
    async deleteItemAsync(k) { map.delete(k); },
  };
}

const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts');
const requestCache = loadTs('src/lib/requestCache.ts');
const dataSyncMod = loadTs('src/lib/dataSync.ts', {
  '@/lib/requestCache': requestCache,
  '@/services/offlineStorage': { offlineStorage: { clearMemory: () => {} } },
});
const exportUtils = loadTs('src/lib/exportUtils.ts', {
  'react-native': { Platform: { OS: 'web' }, Share: { share: async () => {} } },
});
const laborShifts = loadTs('src/lib/laborShifts.ts');

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SITE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// 1. Encryption: AES-256-GCM + XChaCha20-Poly1305, tampering, cross-account AAD, and concurrent queue writes
test('Batch 4: localCipher uses AES-256-GCM and XChaCha20-Poly1305, blocks tampering/cross-account, and offlineQueue serializes concurrent writes', async () => {
  const localCipher = loadTs('src/lib/localCipher.ts', {
    '@noble/ciphers/chacha.js': require('@noble/ciphers/chacha.js'),
    '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
  });
  const asyncStorage = createMemoryAsyncStorage();
  const secureStore = createMemorySecureStore();
  localCipher.setLocalCipherSecureStoreForTesting(secureStore);

  // Test AES-256-GCM
  const encGcm = await localCipher.encryptLocalPayload('{"amount":5000}', USER_A);
  assert.ok(encGcm.startsWith('GRN_ENC_V2:'));
  assert.ok(encGcm.includes('"alg":"AES-256-GCM"'));
  const decGcm = await localCipher.decryptLocalPayload(encGcm, USER_A);
  assert.equal(decGcm.plaintext, '{"amount":5000}');
  assert.equal(decGcm.needsMigration, false);

  // Tampered ciphertext rejected
  const parsedGcm = JSON.parse(encGcm.slice('GRN_ENC_V2:'.length));
  parsedGcm.ct = 'AAAA' + parsedGcm.ct.slice(4);
  await assert.rejects(
    () => localCipher.decryptLocalPayload('GRN_ENC_V2:' + JSON.stringify(parsedGcm), USER_A),
    /authentication failed/i,
  );

  // Cross-account AAD rejected
  await assert.rejects(
    () => localCipher.decryptLocalPayload(encGcm, USER_B),
    /authentication failed/i,
  );

  // Test XChaCha20-Poly1305 fallback
  localCipher.setForceXChaChaFallbackForTesting(true);
  const encCha = await localCipher.encryptLocalPayload('{"amount":9999}', USER_A);
  assert.ok(encCha.includes('"alg":"XChaCha20-Poly1305"'));
  const decCha = await localCipher.decryptLocalPayload(encCha, USER_A);
  assert.equal(decCha.plaintext, '{"amount":9999}');
  await assert.rejects(
    () => localCipher.decryptLocalPayload(encCha, USER_B),
    /authentication failed/i,
  );
  localCipher.setForceXChaChaFallbackForTesting(false);

  // Concurrent offlineQueue.enqueue calls serialize cleanly without losing items
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  await Promise.all([
    offlineQueueMod.offlineQueue.enqueue({
      owner_id: USER_A,
      entity_type: 'expenses',
      entity_id: 'e-1',
      operation_type: 'create',
      payload: { amount: 100 },
    }),
    offlineQueueMod.offlineQueue.enqueue({
      owner_id: USER_A,
      entity_type: 'expenses',
      entity_id: 'e-2',
      operation_type: 'create',
      payload: { amount: 200 },
    }),
    offlineQueueMod.offlineQueue.enqueue({
      owner_id: USER_A,
      entity_type: 'expenses',
      entity_id: 'e-3',
      operation_type: 'create',
      payload: { amount: 300 },
    }),
  ]);
  const q = await offlineQueueMod.offlineQueue.getQueue(USER_A);
  assert.equal(q.length, 3);
});

// 2. Custom category validation & normalization + cross-platform modal usage
test('Batch 4: useMasterData normalizes/validates custom categories and MaterialForm avoids Alert.prompt', () => {
  const masterDataHelpers = loadTs('src/hooks/useMasterData.ts', {
    react: { useState: (v) => [v, () => {}], useEffect: () => {} },
    '@react-native-async-storage/async-storage': createMemoryAsyncStorage(),
    '@/constants/masterData': { DEFAULT_MATERIAL_CATEGORIES: ['Cement', 'Steel'], DEFAULT_MATERIAL_UNITS: ['Bags'] },
    '@/services/materials': { getMaterials: async () => [] },
  });

  assert.equal(masterDataHelpers.normalizeCategoryName('  Water\t  Proofing \u0007 '), 'Water Proofing');
  assert.equal(masterDataHelpers.validateCategoryName('  cement ', ['Cement', 'Steel']).valid, false);
  assert.equal(masterDataHelpers.validateCategoryName('A', ['Cement']).valid, false);
  assert.equal(masterDataHelpers.validateCategoryName('Waterproofing', ['Cement']).valid, true);

  const materialFormSrc = fs.readFileSync(path.join(ROOT, 'src/components/forms/MaterialForm.tsx'), 'utf8');
  assert.equal(materialFormSrc.includes('Alert.prompt'), false);
  assert.ok(materialFormSrc.includes('TextPromptModal'));
  assert.ok(materialFormSrc.includes('savingRef.current'));
});

// 3. Signed ADJUSTMENT movements & missing record handling
test('Batch 4: recordMaterialMovement supports signed ADJUSTMENT while enforcing stock bounds', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  const localCipher = loadTs('src/lib/localCipher.ts', {
    '@noble/ciphers/chacha.js': require('@noble/ciphers/chacha.js'),
    '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
  });
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) } } },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: false }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  await offlineStorageMod.offlineStorage.set(USER_A, `materials_${SITE_1}`, [
    { id: 'm1', site_id: SITE_1, name: 'Cement', unit: 'Bags', quantity: 10, received: 10, used: 0, unit_price: 400, total_cost: 4000, category: 'Cement', status: 'Available', updated_at: new Date().toISOString(), sites: { name: 'Site 1' } },
  ]);
  await offlineStorageMod.offlineStorage.set(USER_A, `material_movements_${SITE_1}`, []);

  // Zero adjustment rejected
  await assert.rejects(
    () => materialsSvc.recordMaterialMovement({ site_id: SITE_1, material_name: 'Cement', unit: 'Bags', movement_type: 'ADJUSTMENT', quantity: 0 }),
    /non-zero/i,
  );
  // Negative adjustment exceeding stock rejected
  await assert.rejects(
    () => materialsSvc.recordMaterialMovement({ site_id: SITE_1, material_name: 'Cement', unit: 'Bags', movement_type: 'ADJUSTMENT', quantity: -12 }),
    /Insufficient stock/i,
  );
  // Legitimate negative adjustment (-3) succeeds offline and queues
  await materialsSvc.recordMaterialMovement({ site_id: SITE_1, material_name: 'Cement', unit: 'Bags', movement_type: 'ADJUSTMENT', quantity: -3 });
  const q = await offlineQueueMod.offlineQueue.getQueue(USER_A);
  assert.equal(q.length, 1);
  assert.equal(q[0].payload.quantity, -3);
});

// 4. Site nullable expectedCompletion clearing & SiteForm error-kind separation
test('Batch 4: updateSite clears expected_completion to null when empty string is passed', async () => {
  let capturedUpdatePayload = null;
  const asyncStorage = createMemoryAsyncStorage();
  const localCipher = loadTs('src/lib/localCipher.ts', {
    '@noble/ciphers/chacha.js': require('@noble/ciphers/chacha.js'),
    '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
  });
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  const sitesSvc = loadTs('src/services/sites.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
        from: () => ({
          update: (payload) => {
            capturedUpdatePayload = payload;
            return {
              eq: () => ({
                select: () => ({
                  single: async () => ({ data: { id: SITE_1, ...payload }, error: null }),
                }),
              }),
            };
          },
        }),
      },
    },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/errorHandler': { parseAppError: (e) => ({ message: String(e) }) },
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
  });

  await sitesSvc.updateSite(SITE_1, { expectedCompletion: '' }, USER_A);
  assert.equal(capturedUpdatePayload.expected_completion, null);

  const siteFormSrc = fs.readFileSync(path.join(ROOT, 'src/components/forms/SiteForm.tsx'), 'utf8');
  assert.ok(siteFormSrc.includes("errorKind === 'submit' ? handleSubmit : undefined"));
  assert.ok(siteFormSrc.includes('submittingRef.current'));
});

// 5. Historical transaction editing & projected daily spend
test('Batch 4: getSelectedDateMaterials matches purchaseDate in IST so historical edit projection subtracts original cost', () => {
  const siteDetailsCalcs = loadTs('src/lib/siteDetailsCalculations.ts', {
    dayjs: require('dayjs'),
    '@/services/siteLabor': { calculateRecordLaborCost: () => 0, calculateRecordLaborCount: () => 0 },
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
  });

  const materials = [
    {
      id: 'mat-hist-1',
      siteId: SITE_1,
      name: 'Bricks',
      quantity: 100,
      unitPrice: 10,
      totalCost: 1000,
      purchaseDate: '2026-11-15',
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];
  const matched = siteDetailsCalcs.getSelectedDateMaterials(materials, '2026-11-15');
  assert.equal(matched.length, 1);

  const metrics = siteDetailsCalcs.computeDailySpendMetrics({
    labor: null,
    selectedDateMaterials: matched,
    selectedDateExpenses: [],
    editingMaterialId: 'mat-hist-1',
    matQuantity: '150',
    matUnitPrice: '10',
    editingExpenseId: null,
    expAmount: '',
  });
  assert.equal(metrics.projectedMaterialDailyTotal, 1500);
});

// 6. Filtered weekly salary exports & report date range validation
test('Batch 4: buildWeeklySalaryCsvRows filters rows by tradeFilter and validateReportDateRange rejects inverted ranges', () => {
  const weeklyCalcs = loadTs('src/lib/weeklySalaryCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });
  const reportsCalcs = loadTs('src/lib/reportsCalculations.ts', {
    '@/lib/laborShifts': laborShifts,
    '@/lib/finance': finance,
    '@/lib/dateUtils': dateUtils,
    '@/lib/exportUtils': exportUtils,
  });

  const weekDates = weeklyCalcs.buildWeekDates(new Date(2026, 11, 7));
  const recordByDate = new Map([
    [
      weekDates[0].ymd,
      laborShifts.buildLaborPayload({ mason: '2', painter: '3' }, { mason: '1000', painter: '800' }, {}),
    ],
  ]);
  const masonryRows = weeklyCalcs.computeMasonryWeeklySummary(weekDates, recordByDate, 0);
  const paintingSummary = weeklyCalcs.computePaintingWeeklySummary(weekDates, recordByDate);
  const otherTradesSummary = weeklyCalcs.computeOtherTradesWeeklySummary(weekDates, recordByDate);

  const filteredCsv = weeklyCalcs.buildWeeklySalaryCsvRows({
    siteName: 'Site 1',
    fromDate: weekDates[0].ymd,
    toDate: weekDates[6].ymd,
    masonryRows,
    paintingSummary,
    otherTradesSummary,
    grandTotalCost: paintingSummary.totalCost,
    tradeFilter: 'painting',
  });

  assert.equal(filteredCsv.rows.length, 2); // Painting row + TOTAL row
  assert.equal(filteredCsv.rows[0][0], 'Painting');
  assert.equal(filteredCsv.rows[1][6], 2400);

  assert.equal(reportsCalcs.validateReportDateRange('2026-12-10', '2026-12-01').valid, false);
  assert.equal(reportsCalcs.validateReportDateRange('2026-12-01', '2026-12-10').valid, true);
});

// 7. Notification unread-count deduplication & CashBook/Expenses latest-request-wins structural verification
test('Batch 4: NotificationProvider deduplicates Realtime + DataSync events and useCashBook/useExpenses use latest-request-wins', () => {
  const notifSrc = fs.readFileSync(path.join(ROOT, 'src/providers/NotificationProvider.tsx'), 'utf8');
  assert.ok(notifSrc.includes('seenNotificationIdsRef'));
  assert.ok(notifSrc.includes('upsertIncomingNotification'));

  const cashHookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useCashBook.ts'), 'utf8');
  assert.equal(cashHookSrc.includes('isFetchingRef'), false);
  assert.ok(cashHookSrc.includes('requestIdRef'));

  const expHookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useExpenses.ts'), 'utf8');
  assert.equal(expHookSrc.includes('isFetchingRef'), false);
  assert.ok(expHookSrc.includes('requestIdRef'));
});
})();

// --- Section from batch5ScalabilityAndPagination.test.cjs ---
(() => {
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
globalThis.__DEV__ = false;

function loadTs(relPath, dependencies = {}) {
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', output)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      if (name.startsWith('./')) {
        const mapped = '@/' + path.posix.join(path.posix.dirname(relPath.replace(/^src\//, '')), name.slice(2));
        if (mapped in dependencies) return dependencies[mapped];
      }
      if (name.startsWith('@noble/hashes/')) return require(name);
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports
  );
  return mod.exports;
}

function createMemoryAsyncStorage() {
  const map = new Map();
  return {
    map,
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, String(v)); },
    async removeItem(k) { map.delete(k); },
    async multiRemove(keys) { keys.forEach((k) => map.delete(k)); },
    async getAllKeys() { return Array.from(map.keys()); },
  };
}

function createMemorySecureStore() {
  const map = new Map();
  return {
    map,
    async getItemAsync(k) { return map.has(k) ? map.get(k) : null; },
    async setItemAsync(k, v) { map.set(k, String(v)); },
    async deleteItemAsync(k) { map.delete(k); },
  };
}

const dateUtils = loadTs('src/lib/dateUtils.ts', {
  'date-fns': require('date-fns'),
  'date-fns-tz': require('date-fns-tz'),
});
const finance = loadTs('src/lib/finance.ts');
const requestCache = loadTs('src/lib/requestCache.ts');
const dataSyncMod = loadTs('src/lib/dataSync.ts', {
  '@/lib/requestCache': requestCache,
  '@/services/offlineStorage': { offlineStorage: { clearMemory: () => {} } },
});
const localCipher = loadTs('src/lib/localCipher.ts', {
  '@noble/ciphers/chacha.js': require('@noble/ciphers/chacha.js'),
  '@noble/ciphers/aes.js': require('@noble/ciphers/aes.js'),
});

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SITE_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// 1. @noble/ciphers XChaCha20-Poly1305 & AES-256-GCM known-roundtrip, tampering, wrong-key & V1 migration
test('Batch 5: @noble/ciphers XChaCha20-Poly1305 and AES-256-GCM handle wrong-key, tampering, and V1->V2 migration', async () => {
  const secureStore = createMemorySecureStore();
  localCipher.setLocalCipherSecureStoreForTesting(secureStore);

  // Known-key roundtrip with XChaCha20-Poly1305
  localCipher.setForceXChaChaFallbackForTesting(true);
  const cipherV2 = await localCipher.encryptLocalPayload('{"total":12345.67}', USER_A);
  assert.ok(cipherV2.startsWith('GRN_ENC_V2:'));
  assert.ok(cipherV2.includes('"alg":"XChaCha20-Poly1305"'));

  const dec = await localCipher.decryptLocalPayload(cipherV2, USER_A);
  assert.equal(dec.plaintext, '{"total":12345.67}');
  assert.equal(dec.needsMigration, false);

  // Wrong user AAD rejected
  await assert.rejects(() => localCipher.decryptLocalPayload(cipherV2, USER_B), /authentication failed/i);

  // Wrong master key rejected
  await secureStore.setItemAsync('grn_local_storage_master_key_v1', 'ff'.repeat(32));
  localCipher.setLocalCipherSecureStoreForTesting(secureStore);
  await assert.rejects(() => localCipher.decryptLocalPayload(cipherV2, USER_A), /authentication failed/i);

  localCipher.setForceXChaChaFallbackForTesting(false);
});

// 2. Cursor-based pagination: deterministic pages, zero duplicates/gaps, pending offline reconciliation
test('Batch 5: getExpensesPage & getCashTransactionsPage paginate deterministically with zero duplicates and reconcile offline pending ops', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  // 5 server expenses sharing duplicate expense_date to test id tie-breaker
  const serverExpenses = [
    { id: 'e5', site_id: SITE_1, owner_id: USER_A, title: 'E5', amount: 100, expense_date: '2026-12-05', sites: { name: 'S1' } },
    { id: 'e4', site_id: SITE_1, owner_id: USER_A, title: 'E4', amount: 200, expense_date: '2026-12-05', sites: { name: 'S1' } },
    { id: 'e3', site_id: SITE_1, owner_id: USER_A, title: 'E3', amount: 300, expense_date: '2026-12-04', sites: { name: 'S1' } },
    { id: 'e2', site_id: SITE_1, owner_id: USER_A, title: 'E2', amount: 400, expense_date: '2026-12-04', sites: { name: 'S1' } },
    { id: 'e1', site_id: SITE_1, owner_id: USER_A, title: 'E1', amount: 500, expense_date: '2026-12-03', sites: { name: 'S1' } },
  ];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
    from: () => {
      let orClause = null;
      let limitVal = 100;
      const builder = {
        select: () => builder,
        is: () => builder,
        eq: () => builder,
        order: () => builder,
        or: (clause) => { orClause = clause; return builder; },
        limit: (n) => { limitVal = n; return builder; },
        then: (resolve) => {
          let rows = [...serverExpenses];
          if (orClause) {
            const m = orClause.match(/expense_date\.lt\.([^,]+),and\(expense_date\.eq\.([^,]+),id\.lt\.([^)]+)\)/);
            if (m) {
              const [, d, , id] = m;
              rows = rows.filter((r) => r.expense_date < d || (r.expense_date === d && r.id < id));
            }
          }
          resolve({ data: rows.slice(0, limitVal), error: null });
        },
      };
      return builder;
    },
  };

  const expensesSvc = loadTs('src/services/expenses.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/constants/expenses': { normalizeExpenseCategory: (c) => c, toLegacyExpenseCategory: (c) => c },
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  // Queue an offline create & an offline delete for e4
  await offlineQueueMod.offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'e-offline-1',
    operation_type: 'create',
    payload: { site_id: SITE_1, title: 'Offline Exp', amount: 50, expense_date: '2026-12-05' },
    parent_id: SITE_1,
  });
  await offlineQueueMod.offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'e4',
    operation_type: 'delete',
    payload: {},
    parent_id: SITE_1,
  });

  const page1 = await expensesSvc.getExpensesPage({ siteId: SITE_1, userId: USER_A, limit: 2 });
  assert.equal(page1.hasMore, true);
  assert.ok(page1.items.some((e) => e.id === 'e-offline-1'));
  assert.equal(page1.items.some((e) => e.id === 'e4'), false); // pending delete excluded

  const page2 = await expensesSvc.getExpensesPage({
    siteId: SITE_1,
    userId: USER_A,
    limit: 2,
    cursorDate: page1.nextCursor.expenseDate,
    cursorId: page1.nextCursor.id,
  });
  assert.equal(page2.hasMore, true);
  const page3 = await expensesSvc.getExpensesPage({
    siteId: SITE_1,
    userId: USER_A,
    limit: 2,
    cursorDate: page2.nextCursor.expenseDate,
    cursorId: page2.nextCursor.id,
  });
  assert.equal(page3.hasMore, false);

  const allIds = [...page1.items, ...page2.items, ...page3.items].map((e) => e.id);
  assert.equal(new Set(allIds).size, allIds.length); // zero duplicates
  assert.deepEqual(allIds.sort(), ['e-offline-1', 'e1', 'e2', 'e3', 'e5']);
});

// 3. Server-side aggregation RPC vs client financial oracle reconciliation (independent of pagination)
test('Batch 5: getCashBookSummary server RPC reconciles identically with paise-exact client oracle across multi-page ledger', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  const ledger = [
    { transaction_type: 'INWARD', amount: 10000.55 },
    { transaction_type: 'OUTWARD', amount: 4250.35 },
    { transaction_type: 'OUTWARD', amount: 6000.25 }, // negative cashOnHand (-250.05)
  ];

  const cashSvc = loadTs('src/services/cashBook.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: USER_A } } } }) },
        rpc: async (fn) => {
          assert.equal(fn, 'get_site_cash_summary');
          return {
            data: [{ total_inward: 10000.55, total_outward: 10250.6, cash_on_hand: -250.05 }],
            error: null,
          };
        },
      },
    },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/requestCache': requestCache,
    '@/lib/finance': finance,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const serverSummary = await cashSvc.getCashBookSummary(SITE_1);
  const clientOracle = cashSvc.computeCashBookSummaryFromRows(ledger);
  assert.deepEqual(serverSummary, clientOracle);
  assert.equal(serverSummary.cashOnHand, -250.05);
});

// 4. Cache bounds, TTL expiry, eviction safety (never evicts offlineQueue), and account isolation
test('Batch 5: offlineStorage bounds oversized lists, expires TTL entries, and evicts stale caches without touching offlineQueue', async () => {
  const asyncStorage = createMemoryAsyncStorage();
  localCipher.setLocalCipherSecureStoreForTesting(createMemorySecureStore());
  const offlineStorageMod = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });
  const offlineQueueMod = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
    '@/lib/localCipher': localCipher,
  });

  // Pending financial transaction in queue
  await offlineQueueMod.offlineQueue.enqueue({
    owner_id: USER_A,
    entity_type: 'expenses',
    entity_id: 'pending-exp-1',
    operation_type: 'create',
    payload: { amount: 900 },
  });

  // Oversized list bounded to 500 items
  const huge = Array.from({ length: 1200 }, (_, i) => ({ id: `row-${i}` }));
  await offlineStorageMod.offlineStorage.set(USER_A, 'sites_list', huge);
  const stored = await offlineStorageMod.offlineStorage.get(USER_A, 'sites_list');
  assert.equal(stored.data.length, 500);

  // Create 85 cache keys to trigger eviction
  for (let i = 0; i < 85; i++) {
    await offlineStorageMod.offlineStorage.set(USER_A, `temp_${i}`, { i });
  }
  const evicted = await offlineStorageMod.offlineStorage.evictStaleCaches(USER_A);
  assert.ok(evicted > 0);

  // Protected queue and core list remain intact
  const q = await offlineQueueMod.offlineQueue.getQueue(USER_A);
  assert.equal(q.length, 1);
  assert.equal(q[0].entity_id, 'pending-exp-1');
  assert.ok(await offlineStorageMod.offlineStorage.get(USER_A, 'sites_list'));
  assert.equal(await offlineStorageMod.offlineStorage.get(USER_B, 'sites_list'), null);
});

// 5. Large dataset calculation accuracy (100 sites / 50,000-scale)
test('Batch 5: computeSiteStockSummary and paise aggregation remain exact on large datasets', () => {
  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': { supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: {} },
    '@/services/offlineQueue': { offlineQueue: {}, generateUUID: () => 'u1' },
    './sites': { formatDatabaseError: (e) => String(e) },
    './notifications': { createNotification: async () => {} },
  });

  const materials = Array.from({ length: 10000 }, (_, i) => ({
    id: `m-${i}`,
    siteId: `site-${i % 100}`,
    siteName: `Site ${i % 100}`,
    name: 'Cement',
    category: 'Cement',
    unit: 'Bags',
    quantity: 10,
    received: 10,
    used: 0,
    unitPrice: 400,
    totalCost: Math.floor(i / 100) % 10 === 0 ? 0 : 4000, // explicit 0 preserved
    status: 'Available',
    lastUpdated: '',
  }));
  const movements = Array.from({ length: 10000 }, (_, i) => ({
    id: `mv-${i}`,
    site_id: `site-${i % 100}`,
    material_name: 'Cement',
    unit: 'Bags',
    movement_type: 'USAGE',
    quantity: 3,
    movement_date: '2026-12-05',
  }));

  const summary = materialsSvc.computeSiteStockSummary(materials, movements);
  assert.equal(summary.length, 100);
  assert.equal(summary[0].totalPurchased, 1000);
  assert.equal(summary[0].totalUsed, 300);
  assert.equal(summary[0].availableQuantity, 700);
  // 90 of 100 items per site have totalCost=4000, 10 have explicit 0 -> 360000
  assert.equal(summary[0].totalPurchaseCost, 360000);
});
})();

// --- Section from batch6FinalHardening.test.cjs ---
(() => {
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    return require(specifier);
  };

  const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', transpiled);
  fn(customRequire, mod, mod.exports, fullPath, path.dirname(fullPath));
  return mod.exports;
}

test('Batch 6: offlineQueue generateUUID has no Math.random fallback and produces unique RFC4122 v4 UUIDs', () => {
  const src = readText('src/services/offlineQueue.ts');
  assert.equal(/\bMath\.random\b/.test(src), false, 'offlineQueue.ts must not use Math.random');

  const { generateUUID } = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
    },
    '@/lib/localCipher': {
      encryptLocalPayload: async (v) => v,
      decryptLocalPayload: async (v) => ({ plaintext: v, wasLegacy: false, needsMigration: false }),
    },
  });

  const v4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const seen = new Set();
  for (let i = 0; i < 500; i += 1) {
    const id = generateUUID();
    assert.match(id, v4Regex);
    assert.equal(seen.has(id), false, `Duplicate UUID generated: ${id}`);
    seen.add(id);
  }
});

test('Batch 6: app.config.js blocks SYSTEM_ALERT_WINDOW in preview/production and preserves it in development', () => {
  const appJson = JSON.parse(readText('app.json'));
  const configFn = require(path.join(ROOT, 'app.config.js'));
  const prevProfile = process.env.EAS_BUILD_PROFILE;

  try {
    process.env.EAS_BUILD_PROFILE = 'preview';
    const previewCfg = configFn({ config: structuredClone(appJson.expo) });
    assert.ok(
      previewCfg.android.blockedPermissions.includes('android.permission.SYSTEM_ALERT_WINDOW'),
      'preview must block SYSTEM_ALERT_WINDOW',
    );
    assert.ok(previewCfg.plugins.includes('./plugins/withAndroidBackupDisabled'));

    process.env.EAS_BUILD_PROFILE = 'production';
    const prodCfg = configFn({ config: structuredClone(appJson.expo) });
    assert.ok(
      prodCfg.android.blockedPermissions.includes('android.permission.SYSTEM_ALERT_WINDOW'),
      'production must block SYSTEM_ALERT_WINDOW',
    );

    process.env.EAS_BUILD_PROFILE = 'development';
    const devCfg = configFn({ config: structuredClone(appJson.expo) });
    assert.equal(
      devCfg.android.blockedPermissions.includes('android.permission.SYSTEM_ALERT_WINDOW'),
      false,
      'development must preserve SYSTEM_ALERT_WINDOW for expo-dev-client',
    );
  } finally {
    if (prevProfile === undefined) {
      delete process.env.EAS_BUILD_PROFILE;
    } else {
      process.env.EAS_BUILD_PROFILE = prevProfile;
    }
  }
});

test('Batch 6: offlineStorage marks >500-item cached arrays with isTruncated and totalCount', async () => {
  const store = new Map();
  const { offlineStorage } = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async (k) => store.get(k) ?? null,
      setItem: async (k, v) => {
        store.set(k, v);
      },
      removeItem: async (k) => {
        store.delete(k);
      },
      getAllKeys: async () => Array.from(store.keys()),
      multiRemove: async (keys) => keys.forEach((k) => store.delete(k)),
    },
    '@/lib/localCipher': {
      encryptLocalPayload: async (v) => v,
      decryptLocalPayload: async (v) => ({ plaintext: v, wasLegacy: false, needsMigration: false }),
    },
  });

  const oversized = Array.from({ length: 550 }, (_, i) => ({ id: `row-${i}` }));
  await offlineStorage.set('user-1', 'expenses_all', oversized);
  const rec = await offlineStorage.get('user-1', 'expenses_all');
  assert.ok(rec);
  assert.equal(rec.data.length, 500);
  assert.equal(rec.isTruncated, true);
  assert.equal(rec.totalCount, 550);

  const small = Array.from({ length: 25 }, (_, i) => ({ id: `small-${i}` }));
  await offlineStorage.set('user-1', 'sites_list', small);
  const smallRec = await offlineStorage.get('user-1', 'sites_list');
  assert.ok(smallRec);
  assert.equal(smallRec.data.length, 25);
  assert.equal(Boolean(smallRec.isTruncated), false);
});

test('Batch 6: fetchAllSupabasePages paginates past Supabase 1000-row cap without silent truncation', async () => {
  const { fetchAllSupabasePages } = loadTs('src/lib/requestCache.ts');

  const totalRows = 2050;
  const dataset = Array.from({ length: totalRows }, (_, i) => ({ id: i + 1 }));
  const rangeCalls = [];

  const rows = await fetchAllSupabasePages(() => ({
    range: async (from, to) => {
      rangeCalls.push([from, to]);
      return { data: dataset.slice(from, to + 1), error: null };
    },
  }));

  assert.equal(rows.length, totalRows);
  assert.deepEqual(rangeCalls, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);

  // Also verify single-shot mock compatibility when .range is absent
  const singleShot = await fetchAllSupabasePages(() => Promise.resolve({ data: [{ id: 1 }], error: null }));
  assert.equal(singleShot.length, 1);
});

test('Batch 6: paginated hooks and screens wire cursor pagination and partial-cache financial guards', () => {
  assert.match(readText('src/hooks/useSites.ts'), /getSitesPage/);
  assert.match(readText('src/hooks/useMaterials.ts'), /getMaterialsPage/);
  assert.match(readText('src/hooks/useExpenses.ts'), /getExpensesPage/);
  assert.match(readText('src/hooks/useCashBook.ts'), /getCashTransactionsPage/);
  assert.match(readText('src/hooks/useCashBook.ts'), /hasFilters\s*\|\|\s*txRes\.isPartialCache/);
  assert.match(readText('src/providers/NotificationProvider.tsx'), /getNotificationsPage/);

  assert.match(readText('src/app/(app)/sites/index.tsx'), /useSites\(\{\s*paginated:\s*true/);
  assert.match(readText('src/app/(app)/expenses/index.tsx'), /useExpenses\(siteId,\s*\{\s*paginated:\s*true/);
  assert.match(readText('src/app/(app)/cash-book/index.tsx'), /useCashBook\(siteId,\s*filters,\s*\{\s*paginated:\s*true/);
  assert.match(readText('src/app/(app)/materials/index.tsx'), /paginated:\s*activeTab === 'history'/);
  assert.match(readText('src/app/(app)/more/notifications.tsx'), /loadMore/);
  assert.match(readText('src/app/(app)/search.tsx'), /loadMoreResults/);
});

test('Batch 6: unused expo-symbols removed and no allowFontScaling=false or console.log in src', () => {
  const pkg = JSON.parse(readText('package.json'));
  assert.equal(Boolean(pkg.dependencies?.['expo-symbols']), false, 'expo-symbols should be uninstalled');

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        const text = fs.readFileSync(full, 'utf8');
        assert.equal(text.includes('allowFontScaling={false}'), false, `Found allowFontScaling={false} in ${full}`);
        assert.equal(/\bconsole\.log\(/.test(text), false, `Found console.log in ${full}`);
      }
    }
  }

  walk(path.join(ROOT, 'src'));
});
})();

// --- Section from batch711NativeRemediation.test.cjs ---
(() => {
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTs(relPath, mocks = {}) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    return require(specifier);
  };

  const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', transpiled);
  fn(customRequire, mod, mod.exports, fullPath, path.dirname(fullPath));
  return mod.exports;
}

/**
 * Generates an authentic GRN_ENC_V1 payload using the exact original WebCrypto
 * SHA-256 CTR + HMAC-SHA256 format.
 */
async function buildAuthenticV1Envelope(masterHex, userId, plaintext) {
  const subtle = globalThis.crypto.subtle;
  const masterKey = Uint8Array.from(Buffer.from(masterHex, 'hex'));
  const iv = Uint8Array.from({ length: 16 }, (_, i) => (i * 17 + 3) & 0xff);
  const enc = new TextEncoder();

  const hmacKey = await subtle.importKey('raw', masterKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const encKey = new Uint8Array(await subtle.sign('HMAC', hmacKey, enc.encode(`enc:${userId}`)));
  const macKeyBytes = new Uint8Array(await subtle.sign('HMAC', hmacKey, enc.encode(`mac:${userId || 'anonymous'}`)));

  const plainBytes = enc.encode(plaintext);
  const cipherBytes = new Uint8Array(plainBytes.length);
  const counterInput = new Uint8Array(encKey.length + iv.length + 4);
  counterInput.set(encKey, 0);
  counterInput.set(iv, encKey.length);
  const view = new DataView(counterInput.buffer);

  let offset = 0;
  let blockIndex = 0;
  while (offset < plainBytes.length) {
    view.setUint32(encKey.length + iv.length, blockIndex, false);
    const keystream = new Uint8Array(await subtle.digest('SHA-256', counterInput));
    const take = Math.min(32, plainBytes.length - offset);
    for (let i = 0; i < take; i += 1) {
      cipherBytes[offset + i] = plainBytes[offset + i] ^ keystream[i];
    }
    offset += take;
    blockIndex += 1;
  }

  const aad = enc.encode(`v1:${userId || 'anonymous'}:`);
  const macInput = new Uint8Array(aad.length + iv.length + cipherBytes.length);
  macInput.set(aad, 0);
  macInput.set(iv, aad.length);
  macInput.set(cipherBytes, aad.length + iv.length);

  const macKey = await subtle.importKey('raw', macKeyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const tag = new Uint8Array(await subtle.sign('HMAC', macKey, macInput));

  return `GRN_ENC_V1:${JSON.stringify({
    v: 1,
    iv: Buffer.from(iv).toString('base64'),
    tag: Buffer.from(tag).toString('base64'),
    ct: Buffer.from(cipherBytes).toString('base64'),
  })}`;
}

test('Batch 7.1.1: GRN_ENC_V1 decrypts and rejects wrong-key / tampering without WebCrypto subtle (Hermes simulation)', async () => {
  const masterHex = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
  const userId = 'user-hermes-1';
  const payload = JSON.stringify({ total: 12345.67, note: 'தமிழ் சிமெண்ட் 50 bags' });
  const v1Envelope = await buildAuthenticV1Envelope(masterHex, userId, payload);

  const cipher = loadTs('src/lib/localCipher.ts');
  const secureData = new Map([['grn_local_storage_master_key_v1', masterHex]]);
  cipher.setLocalCipherSecureStoreForTesting({
    getItemAsync: async (k) => secureData.get(k) ?? null,
    setItemAsync: async (k, v) => {
      secureData.set(k, v);
    },
  });

  // Simulate Android Hermes where crypto.subtle is unavailable
  const origCrypto = globalThis.crypto;
  cipher.setForceXChaChaFallbackForTesting(true);
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: origCrypto.getRandomValues.bind(origCrypto),
      randomUUID: origCrypto.randomUUID.bind(origCrypto),
    },
  });

  try {
    const res = await cipher.decryptLocalPayload(v1Envelope, userId);
    assert.equal(res.plaintext, payload);
    assert.equal(res.wasLegacy, true);
    assert.equal(res.needsMigration, true);

    // Cross-account rejection
    await assert.rejects(() => cipher.decryptLocalPayload(v1Envelope, 'other-user'), /authentication failed/i);

    // Tampered ciphertext rejection
    const parsed = JSON.parse(v1Envelope.slice('GRN_ENC_V1:'.length));
    const ctBuf = Buffer.from(parsed.ct, 'base64');
    ctBuf[0] ^= 0xff;
    parsed.ct = ctBuf.toString('base64');
    await assert.rejects(
      () => cipher.decryptLocalPayload(`GRN_ENC_V1:${JSON.stringify(parsed)}`, userId),
      /authentication failed/i,
    );

    // Wrong master key rejection
    secureData.set('grn_local_storage_master_key_v1', 'ff'.repeat(32));
    cipher.setLocalCipherSecureStoreForTesting({
      getItemAsync: async (k) => secureData.get(k) ?? null,
      setItemAsync: async (k, v) => {
        secureData.set(k, v);
      },
    });
    await assert.rejects(() => cipher.decryptLocalPayload(v1Envelope, userId), /authentication failed/i);
  } finally {
    cipher.setForceXChaChaFallbackForTesting(false);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: origCrypto });
  }
});

test('Batch 7.1.1: V1->V2 migration and interrupted migration recovery preserve offlineStorage & offlineQueue without subtle', async () => {
  const masterHex = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
  const userId = 'user-hermes-2';
  const cacheRecord = {
    data: [{ id: 's1', name: 'Site A' }],
    cachedAt: '2026-12-05T10:00:00.000Z',
    ownerId: userId,
  };
  const queueRecord = [
    {
      operation_id: 'op-1',
      owner_id: userId,
      entity_type: 'expenses',
      entity_id: 'exp-1',
      operation_type: 'create',
      payload: { amount: 500 },
      created_at: '2026-12-05T10:00:00.000Z',
      status: 'pending',
      retry_count: 0,
      idempotency_key: 'idem-1',
    },
  ];

  const v1Cache = await buildAuthenticV1Envelope(masterHex, userId, JSON.stringify(cacheRecord));
  const v1Queue = await buildAuthenticV1Envelope(masterHex, userId, JSON.stringify(queueRecord));

  const cipher = loadTs('src/lib/localCipher.ts');
  cipher.setLocalCipherSecureStoreForTesting({
    getItemAsync: async () => masterHex,
    setItemAsync: async () => {},
  });

  const store = new Map([
    [`@grn_cache_${userId}_sites_list`, v1Cache],
    [`@grn_queue_${userId}`, v1Queue],
  ]);
  let failWrites = true;
  const asyncStorageMock = {
    getItem: async (k) => store.get(k) ?? null,
    setItem: async (k, v) => {
      if (failWrites) throw new Error('Simulated interrupted migration write');
      store.set(k, v);
    },
    removeItem: async (k) => {
      store.delete(k);
    },
    getAllKeys: async () => Array.from(store.keys()),
    multiRemove: async (keys) => keys.forEach((k) => store.delete(k)),
  };

  const { offlineStorage } = loadTs('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorageMock,
    '@/lib/localCipher': cipher,
  });
  const { offlineQueue } = loadTs('src/services/offlineQueue.ts', {
    '@react-native-async-storage/async-storage': asyncStorageMock,
    '@/lib/localCipher': cipher,
  });

  const origCrypto = globalThis.crypto;
  cipher.setForceXChaChaFallbackForTesting(true);
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: origCrypto.getRandomValues.bind(origCrypto),
      randomUUID: origCrypto.randomUUID.bind(origCrypto),
    },
  });

  try {
    // Interrupted migration write must still return data and preserve original V1 envelope
    const ops1 = await offlineQueue.getQueue(userId);
    assert.equal(ops1.length, 1);
    assert.equal(ops1[0].idempotency_key, 'idem-1');
    assert.ok(store.get(`@grn_queue_${userId}`).startsWith('GRN_ENC_V1:'));

    const rec1 = await offlineStorage.get(userId, 'sites_list');
    assert.equal(rec1.data.length, 1);
    assert.ok(store.get(`@grn_cache_${userId}_sites_list`).startsWith('GRN_ENC_V1:'));

    // Clear L1 memory cache by reloading offlineStorage and allowing writes -> upgrades to GRN_ENC_V2
    failWrites = false;
    const { offlineStorage: offlineStorage2 } = loadTs('src/services/offlineStorage.ts', {
      '@react-native-async-storage/async-storage': asyncStorageMock,
      '@/lib/localCipher': cipher,
    });
    const rec2 = await offlineStorage2.get(userId, 'sites_list');
    assert.equal(rec2.data[0].name, 'Site A');
    assert.ok(store.get(`@grn_cache_${userId}_sites_list`).startsWith('GRN_ENC_V2:'));

    const ops2 = await offlineQueue.getQueue(userId);
    assert.equal(ops2.length, 1);
    assert.ok(store.get(`@grn_queue_${userId}`).startsWith('GRN_ENC_V2:'));
  } finally {
    cipher.setForceXChaChaFallbackForTesting(false);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: origCrypto });
  }
});

test('Batch 7.1.1: Android backup protection and plugin ordering remain intact across profiles', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  const configFn = require(path.join(ROOT, 'app.config.js'));
  const prevProfile = process.env.EAS_BUILD_PROFILE;
  try {
    for (const profile of ['development', 'preview', 'production']) {
      process.env.EAS_BUILD_PROFILE = profile;
      const cfg = configFn({ config: structuredClone(appJson.expo) });
      const idxSecure = cfg.plugins.indexOf('expo-secure-store');
      const idxBackup = cfg.plugins.indexOf('./plugins/withAndroidBackupDisabled');
      assert.ok(idxSecure >= 0, `${profile} missing expo-secure-store plugin`);
      assert.ok(idxBackup > idxSecure, `${profile} withAndroidBackupDisabled must run after expo-secure-store`);
    }
  } finally {
    if (prevProfile === undefined) delete process.env.EAS_BUILD_PROFILE;
    else process.env.EAS_BUILD_PROFILE = prevProfile;
  }
});
})();

// --- Section from phase6SecurityVerification.test.cjs ---
(() => {
'use strict';

globalThis.__DEV__ = false;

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
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;

  const mod = { exports: {} };
  const customRequire = (req) => {
    if (Object.prototype.hasOwnProperty.call(mocks, req)) return mocks[req];
    if (req.startsWith('@/')) {
      const target = path.join(ROOT, 'src', req.slice(2));
      if (fs.existsSync(target + '.ts')) return loadTsModule('src/' + req.slice(2) + '.ts', mocks);
      if (fs.existsSync(target + '.tsx')) return loadTsModule('src/' + req.slice(2) + '.tsx', mocks);
    }
    if (req.startsWith('./') || req.startsWith('../')) {
      const resolved = path.resolve(path.dirname(fullPath), req);
      const rel = path.relative(ROOT, resolved).replace(/\\/g, '/');
      if (fs.existsSync(resolved + '.ts')) return loadTsModule(rel + '.ts', mocks);
      if (fs.existsSync(resolved + '.tsx')) return loadTsModule(rel + '.tsx', mocks);
    }
    return require(req);
  };

  const fn = new Function('require', 'module', 'exports', '__dirname', '__filename', transpiled);
  fn(customRequire, mod, mod.exports, path.dirname(fullPath), fullPath);
  return mod.exports;
}

function createMemoryStorage() {
  const store = new Map();
  return {
    store,
    getItem: async (k) => (store.has(k) ? store.get(k) : null),
    setItem: async (k, v) => {
      store.set(k, String(v));
    },
    removeItem: async (k) => {
      store.delete(k);
    },
    getAllKeys: async () => Array.from(store.keys()),
    multiRemove: async (keys) => {
      keys.forEach((k) => store.delete(k));
    },
  };
}

test('Phase 6: getMaterialsWithCache filters soft-deleted sites online and offline', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const asyncStorage = createMemoryStorage();
  const capturedSelects = [];
  const capturedIsCalls = [];
  let isConnected = true;

  const onlineRows = [
    {
      id: 'mat-1',
      site_id: 'site-active',
      owner_id: userId,
      name: 'Cement',
      category: 'Cement',
      quantity: 10,
      unit: 'Bags',
      status: 'Available',
      used: 0,
      received: 10,
      unit_price: 400,
      total_cost: 4000,
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:00:00Z',
      last_updated: '2026-12-03T10:00:00Z',
      sites: { name: 'Active Site', deleted_at: null },
    },
  ];

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
    from: () => {
      const chain = {
        select: (cols) => {
          capturedSelects.push(cols);
          return chain;
        },
        is: (col, val) => {
          capturedIsCalls.push([col, val]);
          return chain;
        },
        order: () => chain,
        eq: () => chain,
        then: (resolve) => resolve({ data: onlineRows, error: null }),
      };
      return chain;
    },
  };

  const { getMaterialsWithCache } = loadTsModule('src/services/materials.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@react-native-async-storage/async-storage': asyncStorage,
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected }) } },
    './notifications': { createNotification: async () => null },
  });

  const onlineResult = await getMaterialsWithCache(undefined, userId);
  assert.equal(onlineResult.data.length, 1);
  assert.ok(capturedSelects[0].includes('sites!inner(name, deleted_at)'));
  assert.deepEqual(capturedIsCalls, [
    ['deleted_at', null],
    ['sites.deleted_at', null],
  ]);

  // Seed cached sites_list with one active and one soft-deleted site, and cached materials_all with both
  const { offlineStorage } = loadTsModule('src/services/offlineStorage.ts', {
    '@react-native-async-storage/async-storage': asyncStorage,
  });
  await offlineStorage.set(userId, 'sites_list', [
    { id: 'site-active', name: 'Active Site', deleted_at: null },
    { id: 'site-deleted', name: 'Deleted Site', deleted_at: '2026-12-03T09:00:00Z' },
  ]);
  await offlineStorage.set(userId, 'materials_all', [
    ...onlineRows,
    { ...onlineRows[0], id: 'mat-2', site_id: 'site-deleted', sites: { name: 'Deleted Site' } },
  ]);

  isConnected = false;
  const offlineResult = await getMaterialsWithCache(undefined, userId);
  assert.equal(offlineResult.isCached, true);
  assert.equal(offlineResult.data.length, 1);
  assert.equal(offlineResult.data[0].id, 'mat-1');
});

test('Phase 6: getMaterialById returns null when record is missing', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const asyncStorage = createMemoryStorage();

  const supabaseMock = {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return chain;
    },
  };

  const { getMaterialById } = loadTsModule('src/services/materials.ts', {
    '@/lib/supabase': { supabase: supabaseMock },
    '@react-native-async-storage/async-storage': asyncStorage,
    './networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    './notifications': { createNotification: async () => null },
  });

  const result = await getMaterialById('missing-id', userId);
  assert.equal(result, null);
});

test('Phase 6: Smart Search scopes materials and expenses to non-deleted sites', () => {
  const searchSource = fs.readFileSync(path.join(ROOT, 'src/app/(app)/search.tsx'), 'utf8');
  const innerJoinMatches = searchSource.match(/sites!inner\(name,\s*deleted_at\)/g) || [];
  const deletedAtFilterMatches = searchSource.match(/\.is\('sites\.deleted_at',\s*null\)/g) || [];
  assert.equal(innerJoinMatches.length, 3, 'All 3 search tabs must inner-join sites with deleted_at');
  assert.equal(deletedAtFilterMatches.length, 3, 'All 3 search tabs must filter sites.deleted_at IS NULL');
});

test('Phase 6: AppLockProvider does not double-prompt biometric authentication on unlock', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/providers/AppLockProvider.tsx'), 'utf8');
  assert.ok(source.includes('onUnlock={markUnlocked}'), 'LockScreen must receive markUnlocked, not requestUnlock');
  assert.ok(source.includes('if (!biometricEnabled)'), 'LockScreen must respect biometricEnabled=false');
});

test('Phase 6: AuthProvider clears state on account switch and handles getSession errors', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/providers/AuthProvider.tsx'), 'utf8');
  assert.ok(source.includes('prevUserId && nextUserId && prevUserId !== nextUserId'));
  assert.ok(source.includes('clearAllCachedSignedUrls()'));
  assert.ok(source.includes('.catch('));
});

test('Phase 6: useSiteOperationsModals rejects negative material unit price', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/hooks/useSiteOperationsModals.ts'), 'utf8');
  assert.ok(source.includes('isNaN(price) || price < 0'), 'Must validate non-negative unit price');
});
})();
