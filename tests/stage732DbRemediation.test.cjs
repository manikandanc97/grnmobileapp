'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
globalThis.__DEV__ = false;
const readSql = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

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

test('Stage 7.3.2 [Static SQL]: Migration 018 resolves DEF-731-001, 004, 005, 007, 008, 010, 011', () => {
  const sql018 = readSql('supabase/migrations/018_atomic_inventory_and_ownership_integrity.sql');

  // DEF-731-001: Signed ADJUSTMENT constraint & finite checks
  assert.match(sql018, /chk_material_movements_quantity_by_type/);
  assert.match(sql018, /movement_type\s+IN\s*\('USAGE',\s*'RETURN'\)\s+AND\s+quantity\s*>\s*0/i);
  assert.match(sql018, /movement_type\s*=\s*'ADJUSTMENT'\s+AND\s+quantity\s*<>\s*0/i);
  assert.match(sql018, /> '-Infinity'::numeric AND .* < 'Infinity'::numeric/s);

  // DEF-731-004: Idempotency payload conflict detection
  assert.match(sql018, /IDEMPOTENCY_CONFLICT/);
  assert.match(sql018, /WHEN unique_violation THEN/);

  // DEF-731-005: Deleted parent protection on INSERT and UPDATE + worker checks
  assert.match(sql018, /BEFORE INSERT OR UPDATE ON public\.expenses\s+FOR EACH ROW EXECUTE FUNCTION public\.enforce_active_owned_site\(\)/);
  assert.match(sql018, /BEFORE INSERT OR UPDATE ON public\.attendance\s+FOR EACH ROW EXECUTE FUNCTION public\.enforce_active_owned_worker\(\)/);
  assert.match(sql018, /BEFORE INSERT OR UPDATE ON public\.payroll_records\s+FOR EACH ROW EXECUTE FUNCTION public\.enforce_active_owned_worker\(\)/);
  assert.match(sql018, /FOR UPDATE TO authenticated/);

  // DEF-731-007: 64-bit hashtextextended + deterministic dual-group lock ordering + ordered triggers
  assert.match(sql018, /hashtextextended\(/);
  assert.match(sql018, /acquire_material_group_locks\(/);
  assert.doesNotMatch(sql018, /pg_advisory_xact_lock\(hashtext\(/);
  assert.match(sql018, /trg_10_materials_enforce_owner/);
  assert.match(sql018, /trg_20_materials_active_site/);
  assert.match(sql018, /trg_30_materials_validate_stock/);

  // DEF-731-008: Least privilege REVOKE PUBLIC, anon
  assert.match(sql018, /REVOKE ALL ON FUNCTION public\.record_material_movement_atomic.*FROM PUBLIC, anon/i);
  assert.match(sql018, /REVOKE ALL ON FUNCTION public\.soft_delete_site_atomic.*FROM PUBLIC, anon/i);

  // DEF-731-010 & 011: site_labor_daily updated_at trigger & search_path on update_updated_at_column
  assert.match(sql018, /trg_40_site_labor_daily_updated_at/);
  assert.match(sql018, /CREATE OR REPLACE FUNCTION public\.update_updated_at_column\(\)[\s\S]*?SET search_path = public, pg_temp/);
});

test('Stage 7.3.2 [Static SQL]: Migration 019 & verification scripts resolve DEF-731-002, 003, 006, 008, 009', () => {
  const sql019 = readSql('supabase/migrations/019_server_aggregation_and_indexes.sql');
  const sqlConcurrent = readSql('supabase/verification/stage732_concurrent_indexes.sql');
  const sqlBootstrap = readSql('supabase/verification/stage732_fresh_bootstrap.sql');
  const sqlAssertions = readSql('supabase/verification/stage732_remediation_assertions.sql');

  // DEF-731-002: Server financial parity (shifts, lump_sum_entries, paise rounding, IST)
  assert.match(sql019, /compute_labor_role_shifts/);
  assert.match(sql019, /lump_sum_entries/);
  assert.match(sql019, /Asia\/Kolkata/);
  assert.match(sql019, /\* 100\)::bigint/);

  // DEF-731-006: FULL OUTER JOIN in get_site_stock_summary
  assert.match(sql019, /FULL OUTER JOIN mv_agg mv/);

  // DEF-731-008: REVOKE PUBLIC, anon on 019 RPCs
  assert.match(sql019, /REVOKE ALL ON FUNCTION public\.get_dashboard_summary\(date, date\) FROM PUBLIC, anon/);
  assert.match(sql019, /REVOKE ALL ON FUNCTION public\.get_site_stock_summary\(uuid\) FROM PUBLIC, anon/);
  assert.match(sql019, /REVOKE ALL ON FUNCTION public\.get_site_cash_summary\(uuid\) FROM PUBLIC, anon/);

  // DEF-731-009: Redundant idx_site_labor_owner_site_date removed; CONCURRENTLY separated from txn
  assert.doesNotMatch(sql019, /CREATE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?idx_site_labor_owner_site_date/i);
  assert.match(sqlConcurrent, /CREATE INDEX CONCURRENTLY IF NOT EXISTS/);
  assert.doesNotMatch(sqlConcurrent, /^\s*BEGIN\s*;/m);

  // DEF-731-003: Fresh bootstrap shim preserves 004/005 files unmodified
  assert.match(sqlBootstrap, /004_expenses_rebuild\.sql/);
  assert.match(sqlBootstrap, /005_add_expense_date\.sql/);
  assert.match(sqlBootstrap, /RENAME COLUMN expense_date TO "date"/);

  // Stage 7.2 financial dataset assertions present
  assert.match(sqlAssertions, /65000\.00/);
  assert.match(sqlAssertions, /7700\.00/);
  assert.match(sqlAssertions, /3500\.00/);
  assert.match(sqlAssertions, /76200\.00/);
  assert.match(sqlAssertions, /23800\.00/);
  assert.match(sqlAssertions, /13800\.00/);
});

test('Stage 7.3.2 [Client Compatibility]: recordMaterialMovement fails closed on missing RPC and computeSiteStockSummary includes movement-only groups', async () => {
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
  const requestCache = loadTs('src/lib/requestCache.ts');
  const dataSyncMod = loadTs('src/lib/dataSync.ts', {
    '@/lib/requestCache': requestCache,
    '@/services/offlineStorage': { offlineStorage: { clearMemory: () => {} } },
  });
  const dateUtils = loadTs('src/lib/dateUtils.ts', {
    'date-fns': require('date-fns'),
    'date-fns-tz': require('date-fns-tz'),
  });
  const finance = loadTs('src/lib/finance.ts');

  let directInsertCalled = false;
  const materialsSvc = loadTs('src/services/materials.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
        rpc: async () => ({ error: { code: '42883', message: 'function record_material_movement_atomic does not exist' } }),
        from: () => ({
          insert: async () => {
            directInsertCalled = true;
            return { error: null };
          },
        }),
      },
    },
    '@/lib/dataSync': dataSyncMod,
    '@/lib/dateUtils': dateUtils,
    '@/lib/finance': finance,
    '@/lib/requestCache': requestCache,
    '@/services/networkStatus': { networkStatus: { getNetworkState: () => ({ isConnected: true }) } },
    '@/services/offlineStorage': { offlineStorage: offlineStorageMod.offlineStorage },
    '@/services/offlineQueue': { offlineQueue: offlineQueueMod.offlineQueue, generateUUID: offlineQueueMod.generateUUID },
    './sites': { formatDatabaseError: (e) => String(e?.message || e) },
    './notifications': { createNotification: async () => {} },
  });

  await assert.rejects(
    () => materialsSvc.recordMaterialMovement({
      site_id: 's1',
      material_name: 'Cement',
      unit: 'Bags',
      movement_type: 'USAGE',
      quantity: 2,
    }),
    /Required database RPC record_material_movement_atomic is unavailable/
  );
  assert.equal(directInsertCalled, false, 'Must NEVER fall back to unsafe direct insert');

  const stock = materialsSvc.computeSiteStockSummary([], [
    {
      id: 'mv1',
      owner_id: 'u1',
      site_id: 's1',
      material_name: 'Temp Sand',
      unit: 'Loads',
      movement_type: 'RETURN',
      quantity: 3,
      movement_date: '2026-12-05',
      remarks: null,
      created_at: '2026-12-05T00:00:00Z',
    },
  ]);
  assert.equal(stock.length, 1);
  assert.equal(stock[0].availableQuantity, 3);
});

test('Stage 7.3.4 [Static SQL]: Migration 020 drops legacy worker/attendance/payroll tables without CASCADE', () => {
  const sql020 = readSql('supabase/migrations/020_drop_legacy_worker_tables.sql');
  assert.match(sql020, /DROP TABLE IF EXISTS public\.payroll_records;/i);
  assert.match(sql020, /DROP TABLE IF EXISTS public\.attendance;/i);
  assert.match(sql020, /DROP TABLE IF EXISTS public\.workers;/i);
  assert.match(sql020, /DROP FUNCTION IF EXISTS public\.enforce_active_owned_worker\(\);/i);
  assert.match(sql020, /DROP INDEX IF EXISTS public\.idx_cash_txn_owner_site_date;/i);
  assert.match(sql020, /DROP INDEX IF EXISTS public\.idx_material_movements_owner_site;/i);
  const sql020NoComments = sql020.replace(/--.*$/gm, '');
  assert.doesNotMatch(sql020NoComments, /\bCASCADE\b/i);
});
