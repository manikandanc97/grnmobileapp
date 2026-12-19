import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchLatestCompatibleApkRelease,
  parseTrustedReleaseRow,
} from '../src/services/releaseMetadataCore.ts';

const VALID_SHA256 = 'c'.repeat(64);

const BASE_TARGET = {
  channel: 'production',
  installed: {
    platform: 'android',
    packageName: 'com.grnconstruction.app',
    versionCode: 10,
  },
};

const VALID_ROW = {
  id: 'rel-1',
  platform: 'android',
  channel: 'production',
  package_name: 'com.grnconstruction.app',
  version_name: '1.2.0',
  version_code: 12,
  runtime_version: '1.2.0',
  release_notes: ['Added offline sync improvements', '  ', 123],
  apk_storage_path: 'production/grn-1.2.0-12.apk',
  sha256: VALID_SHA256.toUpperCase(),
  file_size_bytes: 58_000_000,
  is_mandatory: true,
  is_active: true,
  released_at: '2026-12-19T12:00:00Z',
};

function createMockDeps(overrides = {}) {
  let queryCalled = 0;
  let signedUrlCalls = 0;
  let lastTtl = null;

  const deps = {
    getSessionUserId: async () => 'user-123',
    queryLatestActiveRelease: async () => {
      queryCalled += 1;
      return { row: VALID_ROW, error: null };
    },
    createSignedApkUrl: async (path, ttl) => {
      signedUrlCalls += 1;
      lastTtl = ttl;
      return {
        signedUrl: `https://project.supabase.co/storage/v1/object/sign/app-releases/${path}?token=abc`,
        error: null,
      };
    },
    ...overrides,
  };

  return Object.assign(deps, {
    getStats: () => ({ queryCalled, signedUrlCalls, lastTtl }),
  });
}

test('parseTrustedReleaseRow validates compatibility, storage path, sha256, and file size', () => {
  const parsed = parseTrustedReleaseRow(VALID_ROW, {
    channel: 'production',
    packageName: 'com.grnconstruction.app',
    installedVersionCode: 10,
  });
  assert.ok(parsed);
  assert.equal(parsed.versionCode, 12);
  assert.equal(parsed.sha256, VALID_SHA256);
  assert.deepEqual(parsed.releaseNotes, ['Added offline sync improvements']);
  assert.equal(parsed.isMandatory, true);

  // Rejects inactive, wrong channel, wrong package, downgrade/equal versionCode
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, is_active: false },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, channel: 'preview' },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, version_code: 10 },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );

  // Rejects unsafe paths and invalid sha256/size
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, apk_storage_path: '../escape.apk' },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, apk_storage_path: '/leading.apk' },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, sha256: 'bad-hash' },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );
  assert.equal(
    parseTrustedReleaseRow(
      { ...VALID_ROW, file_size_bytes: 0 },
      { channel: 'production', packageName: 'com.grnconstruction.app', installedVersionCode: 10 },
    ),
    null,
  );
});

test('fetchLatestCompatibleApkRelease requires authentication before querying', async () => {
  const deps = createMockDeps({
    getSessionUserId: async () => null,
  });

  const res = await fetchLatestCompatibleApkRelease(deps, BASE_TARGET);
  assert.equal(res.status, 'unauthenticated');
  assert.equal(res.release, null);
  assert.equal(deps.getStats().queryCalled, 0);
  assert.equal(deps.getStats().signedUrlCalls, 0);
});

test('fetchLatestCompatibleApkRelease returns short-lived HTTPS signed URL for valid release', async () => {
  const deps = createMockDeps({ now: () => 1_000_000 });
  const res = await fetchLatestCompatibleApkRelease(deps, BASE_TARGET);

  assert.equal(res.status, 'available');
  assert.ok(res.release);
  assert.equal(res.release.versionCode, 12);
  assert.ok(res.release.downloadUrl.startsWith('https://'));
  assert.equal(deps.getStats().lastTtl, 300);
  assert.equal(res.release.downloadUrlExpiresAt, 1_000_000 + 285_000);
});

test('fetchLatestCompatibleApkRelease handles missing releases, invalid metadata, and signed URL failures', async () => {
  const noneRes = await fetchLatestCompatibleApkRelease(
    createMockDeps({
      queryLatestActiveRelease: async () => ({ row: null, error: null }),
    }),
    BASE_TARGET,
  );
  assert.equal(noneRes.status, 'none');
  assert.equal(noneRes.release, null);

  const invalidRes = await fetchLatestCompatibleApkRelease(
    createMockDeps({
      queryLatestActiveRelease: async () => ({
        row: { ...VALID_ROW, sha256: 'invalid' },
        error: null,
      }),
    }),
    BASE_TARGET,
  );
  assert.equal(invalidRes.status, 'invalid');
  assert.equal(invalidRes.release, null);

  const signErrorRes = await fetchLatestCompatibleApkRelease(
    createMockDeps({
      createSignedApkUrl: async () => ({ signedUrl: null, error: 'Storage object not found' }),
    }),
    BASE_TARGET,
  );
  assert.equal(signErrorRes.status, 'error');
  assert.match(signErrorRes.error || '', /Storage object not found/);

  const insecureUrlRes = await fetchLatestCompatibleApkRelease(
    createMockDeps({
      createSignedApkUrl: async () => ({ signedUrl: 'http://insecure/app.apk', error: null }),
    }),
    BASE_TARGET,
  );
  assert.equal(insecureUrlRes.status, 'invalid');
  assert.equal(insecureUrlRes.release, null);
});
