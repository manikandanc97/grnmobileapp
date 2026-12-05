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
