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
