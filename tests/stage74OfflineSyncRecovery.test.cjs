'use strict';

const test = require('node:test');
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
      throw new Error(`Unexpected dependency in ${relPath}: ${name}`);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

test('Stage 7.4 [DEF-74-001]: offlineSync triggers syncPendingOperations on SIGNED_IN when already online', async () => {
  let authCallback = null;
  let currentUserId = null;
  let removedOpId = null;

  const mockQueueOp = {
    operation_id: 'op-auth-recovery-1',
    owner_id: 'user-a',
    entity_type: 'sites',
    entity_id: 'site-a-1',
    operation_type: 'create',
    payload: { name: 'Recovered Site', location: 'Chennai', budget: 10000 },
    created_at: new Date().toISOString(),
    status: 'pending',
    retry_count: 0,
    idempotency_key: 'idem-auth-recovery-1',
  };

  let upsertedSite = null;
  const { offlineSync } = loadTs('src/services/offlineSync.ts', {
    '@/lib/supabase': {
      supabase: {
        auth: {
          onAuthStateChange(cb) {
            authCallback = cb;
            return { data: { subscription: { unsubscribe() {} } } };
          },
          async getSession() {
            return {
              data: {
                session: currentUserId ? { user: { id: currentUserId } } : null,
              },
            };
          },
        },
        from(table) {
          assert.equal(table, 'sites');
          return {
            upsert(row) {
              upsertedSite = row;
              return {
                select() {
                  return {
                    async single() {
                      return { data: row, error: null };
                    },
                  };
                },
              };
            },
          };
        },
      },
    },
    './networkStatus': {
      networkStatus: {
        subscribe() { return () => {}; },
        getNetworkState() { return { isConnected: true, status: 'connected' }; },
      },
    },
    './offlineQueue': {
      offlineQueue: {
        async recoverInterruptedSync() {},
        async getQueue(uid) { return uid === 'user-a' && !removedOpId ? [mockQueueOp] : []; },
        async update() {},
        async remove(_uid, opId) { removedOpId = opId; },
        async getPendingCount(uid) { return uid === 'user-a' && !removedOpId ? 1 : 0; },
      },
    },
    '@/lib/dataSync': { dataSync: { invalidate() {}, notify() {} } },
    './materials': {
      transformMaterialRow: (r) => r,
      upsertMaterialInOfflineCaches: async () => {},
      removeMaterialFromOfflineCaches: async () => {},
    },
    '@/lib/constants/expenses': {
      normalizeExpenseCategory: (c) => c,
      toLegacyExpenseCategory: (c) => c,
    },
  });

  assert.equal(typeof authCallback, 'function');
  currentUserId = 'user-a';
  authCallback('SIGNED_IN', { user: { id: 'user-a' } });

  await new Promise((r) => setTimeout(r, 30));
  assert.ok(upsertedSite, 'Expected pending site operation to sync upon SIGNED_IN when online');
  assert.equal(upsertedSite.id, 'site-a-1');
  assert.equal(removedOpId, 'op-auth-recovery-1');
  assert.ok(offlineSync);
});
