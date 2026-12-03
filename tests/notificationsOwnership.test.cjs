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

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const SITE_A = '33333333-3333-4333-8333-333333333333';

function createMocks({ sessionUserId = USER_A, isConnected = true } = {}) {
  const inserted = [];
  const upserted = [];
  const enqueued = [];
  const events = [];
  const queuesByUser = new Map();

  const supabase = {
    auth: {
      getSession: async () => ({
        data: { session: sessionUserId ? { user: { id: sessionUserId } } : null },
      }),
    },
    from: (table) => ({
      insert: (payload) => {
        inserted.push({ table, payload });
        return {
          select: () => ({
            single: async () => ({
              data: { id: 'notif-server-1', ...payload, created_at: '2026-12-02T00:00:00Z' },
              error: null,
            }),
          }),
        };
      },
      upsert: (payload) => {
        upserted.push({ table, payload });
        return {
          select: () => ({
            single: async () => ({
              data: { ...payload, created_at: '2026-12-02T00:00:00Z' },
              error: null,
            }),
          }),
        };
      },
    }),
  };

  const offlineQueue = {
    enqueue: async (op) => {
      const fullOp = {
        operation_id: `op-${enqueued.length + 1}`,
        status: 'pending',
        retry_count: 0,
        created_at: new Date().toISOString(),
        ...op,
      };
      enqueued.push(fullOp);
      const list = queuesByUser.get(op.owner_id) || [];
      list.push(fullOp);
      queuesByUser.set(op.owner_id, list);
      return fullOp;
    },
    getQueue: async (uid) => [...(queuesByUser.get(uid) || [])],
    update: async () => {},
    remove: async (uid, opId) => {
      const list = (queuesByUser.get(uid) || []).filter((o) => o.operation_id !== opId);
      queuesByUser.set(uid, list);
    },
    getPendingCount: async (uid) => (queuesByUser.get(uid) || []).length,
  };

  const mocks = {
    '@/lib/supabase': { supabase },
    './sites': { formatDatabaseError: (_e, f) => f },
    '@/lib/dataSync': {
      dataSync: {
        notify: (ev) => events.push(ev),
        invalidate: (entity) => events.push({ entity, action: 'invalidate' }),
      },
    },
    './offlineQueue': {
      offlineQueue,
      generateUUID: () => '44444444-4444-4444-8444-444444444444',
    },
    './networkStatus': {
      networkStatus: {
        getNetworkState: () => ({ isConnected, status: isConnected ? 'connected' : 'disconnected' }),
        subscribe: () => () => {},
      },
    },
    '@/lib/constants/expenses': {
      normalizeExpenseCategory: (c) => c,
      toLegacyExpenseCategory: (c) => c,
    },
    './materials': { transformMaterialRow: (r) => r },
  };

  return { mocks, inserted, upserted, enqueued, events, queuesByUser };
}

test('valid authenticated notification creation binds verified user_id', async () => {
  const { mocks, inserted, events } = createMocks({ sessionUserId: USER_A, isConnected: true });
  const notifications = loadTsModule('src/services/notifications.ts', mocks);

  const row = await notifications.createNotification({
    title: 'Material Added',
    message: '10 Bags Cement',
    type: 'material',
    site_id: SITE_A,
  });

  assert.ok(row);
  assert.equal(row.user_id, USER_A);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].payload.user_id, USER_A);
  assert.equal(events.length, 1);
});

test('missing authenticated identity safely aborts without creating invalid row', async () => {
  const { mocks, inserted, enqueued, events } = createMocks({ sessionUserId: null, isConnected: false });
  const notifications = loadTsModule('src/services/notifications.ts', mocks);

  const row = await notifications.createNotification({
    title: 'Should Fail',
    message: 'No session',
    type: 'system',
  });

  assert.equal(row, null);
  assert.equal(inserted.length, 0);
  assert.equal(enqueued.length, 0);
  assert.equal(events.length, 0);
});

test('invalid UUID or cross-account user_id override is rejected', async () => {
  const invalidSession = createMocks({ sessionUserId: 'not-a-uuid', isConnected: true });
  const notifInvalid = loadTsModule('src/services/notifications.ts', invalidSession.mocks);
  assert.equal(
    await notifInvalid.createNotification({ title: 'Bad Session', message: 'Invalid UUID', type: 'system' }),
    null
  );
  assert.equal(invalidSession.inserted.length, 0);

  const crossAccount = createMocks({ sessionUserId: USER_A, isConnected: true });
  const notifCross = loadTsModule('src/services/notifications.ts', crossAccount.mocks);
  assert.equal(
    await notifCross.createNotification({
      title: 'Spoofed',
      message: 'Target B',
      type: 'system',
      user_id: USER_B,
    }),
    null
  );
  assert.equal(crossAccount.inserted.length, 0);
});

test('offline notification queues under verified owner and syncs on reconnect', async () => {
  let online = false;
  const ctx = createMocks({ sessionUserId: USER_A, isConnected: false });
  ctx.mocks['./networkStatus'] = {
    networkStatus: {
      getNetworkState: () => ({ isConnected: online, status: online ? 'connected' : 'disconnected' }),
      subscribe: () => () => {},
    },
  };

  const notifications = loadTsModule('src/services/notifications.ts', ctx.mocks);
  const offlineSyncMod = loadTsModule('src/services/offlineSync.ts', ctx.mocks);

  const offlineRow = await notifications.createNotification({
    title: 'Offline Expense',
    message: '₹500 Diesel',
    type: 'expense',
    site_id: SITE_A,
  });

  assert.ok(offlineRow);
  assert.equal(offlineRow.user_id, USER_A);
  assert.equal(ctx.enqueued.length, 1);
  assert.equal(ctx.enqueued[0].owner_id, USER_A);
  assert.equal(ctx.enqueued[0].entity_type, 'notifications');

  online = true;
  const syncRes = await offlineSyncMod.offlineSync.syncPendingOperations(USER_A);
  assert.equal(syncRes.synced, 1);
  assert.equal(ctx.inserted.length, 1);
  assert.equal(ctx.inserted[0].table, 'notifications');
  assert.equal(ctx.inserted[0].payload.user_id, USER_A);
});

test('cross-account queue isolation prevents Account B from syncing Account A notifications', async () => {
  const ctx = createMocks({ sessionUserId: USER_A, isConnected: false });
  const notifications = loadTsModule('src/services/notifications.ts', ctx.mocks);

  await notifications.createNotification({
    title: 'User A Private',
    message: 'Queued offline',
    type: 'material',
    site_id: SITE_A,
  });
  assert.equal(ctx.enqueued.length, 1);

  // Switch active session to Account B and go online
  const switchedCtx = createMocks({ sessionUserId: USER_B, isConnected: true });
  switchedCtx.mocks['./offlineQueue'] = ctx.mocks['./offlineQueue'];
  const offlineSyncB = loadTsModule('src/services/offlineSync.ts', switchedCtx.mocks);

  // Attempting to sync USER_A's queue while signed in as USER_B is aborted
  const blockedRes = await offlineSyncB.offlineSync.syncPendingOperations(USER_A);
  assert.equal(blockedRes.synced, 0);
  assert.equal(switchedCtx.upserted.length, 0);

  // Syncing USER_B's own queue never touches USER_A's queued notification
  const ownRes = await offlineSyncB.offlineSync.syncPendingOperations(USER_B);
  assert.equal(ownRes.synced, 0);
  assert.equal(switchedCtx.upserted.length, 0);
});
