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

  assert.match(readText('src/app/(app)/sites/index.tsx'), /useSites\(\{\s*paginated:\s*true\s*\}\)/);
  assert.match(readText('src/app/(app)/expenses/index.tsx'), /useExpenses\(siteId,\s*\{\s*paginated:\s*true\s*\}\)/);
  assert.match(readText('src/app/(app)/cash-book/index.tsx'), /useCashBook\(siteId,\s*filters,\s*\{\s*paginated:\s*true\s*\}\)/);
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
