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

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('1. Successful create/update/delete/error emit exactly one toast per operationId', () => {
  const { toast } = loadTsModule('src/lib/toast.ts');
  toast.reset();

  const emitted = [];
  const unsub = toast.subscribe((t) => {
    if (t) emitted.push(t);
  });

  // Create
  toast.success('Expense Added', '₹500 • Fuel', undefined, 'op-create-1');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].type, 'success');
  assert.equal(emitted[0].title, 'Expense Added');

  // Duplicate emission for same create operationId is suppressed
  toast.success('Expense Added', '₹500 • Fuel', undefined, 'op-create-1');
  assert.equal(emitted.length, 1);

  // Update (separate operation)
  toast.success('Expense Updated', '₹600 • Fuel', undefined, 'op-update-1');
  assert.equal(emitted.length, 2);
  assert.equal(emitted[1].title, 'Expense Updated');

  // Delete (separate operation)
  toast.success('Expense Deleted', 'Expense removed', undefined, 'op-delete-1');
  assert.equal(emitted.length, 3);
  assert.equal(emitted[2].title, 'Expense Deleted');

  // Failed mutation (separate operation)
  toast.error('Save Failed', 'Network error', undefined, 'op-error-1');
  assert.equal(emitted.length, 4);
  assert.equal(emitted[3].type, 'error');
  assert.equal(emitted[3].duration, 4000);

  unsub();
  toast.reset();
});

test('2. Separate legitimate operations without operationId still receive independent feedback', () => {
  const { toast } = loadTsModule('src/lib/toast.ts');
  toast.reset();

  const emitted = [];
  const unsub = toast.subscribe((t) => {
    if (t) emitted.push(t);
  });

  toast.success('Material Added', '10 bags Cement');
  toast.success('Material Added', '10 bags Cement');
  assert.equal(emitted.length, 2);

  unsub();
  toast.reset();
});

test('3. Account switching / reset clears active toast and deduplication state', () => {
  const { toast } = loadTsModule('src/lib/toast.ts');
  toast.reset();

  toast.success('Site Created', 'Project A', undefined, 'site-op-1');
  assert.ok(toast.getActive());

  toast.reset();
  assert.equal(toast.getActive(), null);

  // After reset (e.g., new account session), same operationId can emit cleanly if triggered
  toast.success('Site Created', 'Project A', undefined, 'site-op-1');
  assert.ok(toast.getActive());
  toast.reset();
});

test('4. Forms using SuccessDialog do not also call toast.success for the same save operation', () => {
  const expenseForm = readSrc('src/components/forms/ExpenseForm.tsx');
  const materialForm = readSrc('src/components/forms/MaterialForm.tsx');
  const siteForm = readSrc('src/components/forms/SiteForm.tsx');

  // ExpenseForm and SiteForm should not import or call toast at all
  assert.equal(expenseForm.includes('toast.success'), false);
  assert.equal(siteForm.includes('toast.success'), false);

  const toastMatches = materialForm.match(/toast\.success\(/g) || [];
  assert.equal(toastMatches.length, 1);
  assert.ok(materialForm.includes("toast.success('Category Added'"));
});

test('5. Cash Book form emits single toast and delete screens enforce synchronous double-tap ref guards', () => {
  const cashForm = readSrc('src/components/forms/CashTransactionForm.tsx');
  assert.ok(cashForm.includes('toast.success('));
  assert.ok(cashForm.includes("isOfflineSave ? 'Saved locally'"));

  const deleteGuardFiles = [
    'src/app/(app)/cash-book/index.tsx',
    'src/app/(app)/expenses/index.tsx',
    'src/app/(app)/materials/index.tsx',
    'src/app/(app)/sites/index.tsx',
    'src/app/(app)/expenses/[id].tsx',
    'src/app/(app)/materials/[id].tsx',
  ];
  for (const file of deleteGuardFiles) {
    const src = readSrc(file);
    assert.ok(src.includes('deletingRef.current'), `${file} must guard delete with deletingRef.current`);
  }
});

test('6. Local createNotification suppresses NotificationBanner so Realtime/DataSync do not duplicate mutation toast', async () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const events = [];
  const mocks = {
    '@/lib/supabase': {
      supabase: {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: USER_A } } } }),
        },
        from: () => ({
          insert: (payload) => ({
            select: () => ({
              single: async () => ({
                data: { id: 'notif-local-1', ...payload, created_at: '2026-12-08T00:00:00Z' },
                error: null,
              }),
            }),
          }),
        }),
      },
    },
    './sites': { formatDatabaseError: (_e, f) => f },
    '@/lib/dataSync': {
      dataSync: {
        notify: (ev) => events.push(ev),
        invalidate: () => {},
      },
    },
    './offlineQueue': {
      offlineQueue: { enqueue: async () => {} },
      generateUUID: () => '44444444-4444-4444-8444-444444444444',
    },
    './networkStatus': {
      networkStatus: { getNetworkState: () => ({ isConnected: true }) },
    },
  };

  const notificationsMod = loadTsModule('src/services/notifications.ts', mocks);
  const created = await notificationsMod.createNotification({
    title: 'New Expense Added',
    message: '₹500',
    type: 'expense',
  });

  assert.equal(created.id, '44444444-4444-4444-8444-444444444444');
  assert.equal(events.length, 1);
  assert.equal(events[0].suppressBanner, true);
  assert.equal(notificationsMod.isLocallyCreatedNotification('44444444-4444-4444-8444-444444444444'), true);
  assert.equal(notificationsMod.isLocallyCreatedNotification('notif-remote-99'), false);

  notificationsMod.clearLocallyCreatedNotifications();
  assert.equal(notificationsMod.isLocallyCreatedNotification('44444444-4444-4444-8444-444444444444'), false);
});

test('7. NotificationProvider suppresses banner for local/synced notifications and resets toast on user change', () => {
  const providerSrc = readSrc('src/providers/NotificationProvider.tsx');
  const syncSrc = readSrc('src/services/offlineSync.ts');

  assert.ok(providerSrc.includes('!options?.suppressBanner'));
  assert.ok(providerSrc.includes('!isLocallyCreatedNotification(row.id)'));
  assert.ok(providerSrc.includes('isLocalNotification?.(row.id)'));
  assert.ok(providerSrc.includes('toast.reset()'));
  assert.ok(providerSrc.includes('clearLocallyCreatedNotifications()'));
  assert.ok(syncSrc.includes('suppressBanner: true'));
});

test('8. Hooks guard against unmounting, rapid double-tap, and show Saved locally when offline', () => {
  const hookFiles = [
    'src/hooks/useSiteActions.ts',
    'src/hooks/useSiteOperationsModals.ts',
    'src/hooks/useSiteLabourState.ts',
    'src/hooks/useLabourAttendanceForm.ts',
  ];

  for (const file of hookFiles) {
    const src = readSrc(file);
    assert.ok(src.includes('mountedRef.current'), `${file} must check mountedRef.current before emitting feedback`);
    assert.ok(src.includes('Saved locally'), `${file} must show Saved locally when offline`);
  }
});

test('9. OfflineIndicator provides single manual retry/discard feedback without background sync toast spam', () => {
  const indicatorSrc = readSrc('src/components/ui/OfflineIndicator.tsx');
  const syncProviderSrc = readSrc('src/providers/OfflineSyncProvider.tsx');

  assert.ok(indicatorSrc.includes('manualSyncRef.current'));
  assert.ok(indicatorSrc.includes("'Sync Complete'"));
  assert.ok(indicatorSrc.includes("'Sync Failed'"));
  assert.ok(indicatorSrc.includes("'Change Discarded'"));
  assert.equal(syncProviderSrc.includes('toast.'), false);
});

test('10. ToastBanner uses finalized GRN brand tokens, strokeWidth=2, and single TalkBack live region', () => {
  const bannerSrc = readSrc('src/components/ui/ToastBanner.tsx');

  assert.equal(bannerSrc.includes('AccessibilityInfo.announceForAccessibility'), false);
  assert.ok(bannerSrc.includes('accessibilityLiveRegion="polite"'));
  assert.ok(bannerSrc.includes('IconSizes.md'));
  assert.ok(bannerSrc.includes('HeaderTokens.strokeWidth'));
  assert.ok(bannerSrc.includes('Colors.light.surface'));
  assert.ok(bannerSrc.includes('Colors.light.success'));
  assert.ok(bannerSrc.includes('Colors.light.error'));
  assert.ok(bannerSrc.includes('Colors.light.accent'));
  assert.ok(bannerSrc.includes('Colors.light.primary'));
  assert.ok(bannerSrc.includes('Fonts?.sans'));
});

test('11. Separate legitimate operations on the same record use distinct attemptIds and are not suppressed', () => {
  const { toast, createMutationAttemptId } = loadTsModule('src/lib/toast.ts');
  toast.reset();

  const emitted = [];
  const unsub = toast.subscribe((t) => {
    if (t) emitted.push(t);
  });

  const attempt1 = createMutationAttemptId('cash-update:tx-1');
  const attempt2 = createMutationAttemptId('cash-update:tx-1');
  assert.notEqual(attempt1, attempt2);

  toast.success('Transaction Updated', 'Edit 1', undefined, attempt1);
  // Duplicate callback from same attempt1 is suppressed
  toast.success('Transaction Updated', 'Edit 1', undefined, attempt1);
  // Separate legitimate edit on same record within 4500ms emits independently
  toast.success('Transaction Updated', 'Edit 2', undefined, attempt2);

  assert.equal(emitted.length, 2);
  assert.equal(emitted[0].message, 'Edit 1');
  assert.equal(emitted[1].message, 'Edit 2');

  unsub();
  toast.reset();
});

test('12. Pre-await notification ID registration suppresses Realtime INSERT arriving before DB insert resolves', async () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const FIXED_NOTIF_ID = '55555555-5555-4555-8555-555555555555';
  let wasMarkedBeforeResolve = false;
  let notificationsMod;

  const mocks = {
    '@/lib/supabase': {
      supabase: {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: USER_A } } } }),
        },
        from: () => ({
          insert: (payload) => ({
            select: () => ({
              single: async () => {
                // Simulate Realtime INSERT arriving BEFORE DB insert promise resolves
                wasMarkedBeforeResolve = notificationsMod.isLocallyCreatedNotification(payload.id);
                return {
                  data: { ...payload, created_at: '2026-12-08T00:00:00Z' },
                  error: null,
                };
              },
            }),
          }),
        }),
      },
    },
    './sites': { formatDatabaseError: (_e, f) => f },
    '@/lib/dataSync': {
      dataSync: {
        notify: () => {},
        invalidate: () => {},
      },
    },
    './offlineQueue': {
      offlineQueue: { enqueue: async () => {} },
      generateUUID: () => FIXED_NOTIF_ID,
    },
    './networkStatus': {
      networkStatus: { getNetworkState: () => ({ isConnected: true }) },
    },
  };

  notificationsMod = loadTsModule('src/services/notifications.ts', mocks);
  const created = await notificationsMod.createNotification({
    title: 'New Material Added',
    message: '10 bags',
    type: 'material',
  });

  assert.equal(created.id, FIXED_NOTIF_ID);
  assert.equal(wasMarkedBeforeResolve, true);
  assert.equal(notificationsMod.isLocallyCreatedNotification('remote-notif-1'), false);
});

test('13. DataSync local notification tracking suppresses replay banners without affecting remote notifications', () => {
  const { dataSync } = loadTsModule('src/lib/dataSync.ts', {
    '@/lib/requestCache': { invalidateRequestCache: () => {}, clearAllRequestCaches: () => {} },
    '@/services/offlineStorage': { offlineStorage: { clearMemory: () => {} } },
  });

  dataSync.clearLocalNotifications();
  dataSync.markLocalNotification('sync-notif-1');
  assert.equal(dataSync.isLocalNotification('sync-notif-1'), true);
  assert.equal(dataSync.isLocalNotification('remote-notif-2'), false);

  dataSync.clearLocalNotifications();
  assert.equal(dataSync.isLocalNotification('sync-notif-1'), false);
});

test('14. OfflineIndicator manual sync handles partial sync and pending results without misleading success', () => {
  const indicatorSrc = readSrc('src/components/ui/OfflineIndicator.tsx');
  assert.ok(indicatorSrc.includes("res.synced > 0 && res.remaining > 0"));
  assert.ok(indicatorSrc.includes("'Partially Synced'"));
  assert.ok(indicatorSrc.includes("res.synced > 0 && res.remaining === 0"));
  assert.ok(indicatorSrc.includes("'Sync Pending'"));
  assert.ok(indicatorSrc.includes('activeHydratedUserIdRef.current !== startUserId'));
});

test('15. Hooks and screens verify activeUserIdRef after await and consume offlineQueue outcome', () => {
  const files = [
    'src/hooks/useSiteActions.ts',
    'src/hooks/useSiteOperationsModals.ts',
    'src/hooks/useSiteLabourState.ts',
    'src/hooks/useLabourAttendanceForm.ts',
    'src/components/forms/CashTransactionForm.tsx',
  ];

  for (const file of files) {
    const src = readSrc(file);
    assert.ok(src.includes('activeUserIdRef.current !== startUserId'), `${file} must guard against account switch`);
    assert.ok(src.includes('offlineQueue.consumeEnqueuedOffline'), `${file} must check actual offlineQueue outcome`);
    assert.ok(src.includes('createMutationAttemptId'), `${file} must use per-attempt mutation identity`);
  }
});
