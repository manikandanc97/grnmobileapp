import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  createApkUpdateController,
  validateApkEligibility,
} from '../src/services/apkUpdateCore.ts';

const require = createRequire(import.meta.url);
const VALID_SHA256 = 'a'.repeat(64);

const BASE_INSTALLED = {
  platform: 'android',
  packageName: 'com.grnconstruction.app',
  versionCode: 10,
};

const BASE_METADATA = {
  packageName: 'com.grnconstruction.app',
  versionCode: 11,
  versionName: '1.1.0',
  downloadUrl: 'https://releases.example.com/grn-11.apk',
  sha256: VALID_SHA256,
  fileSizeBytes: 42_000_000,
  releaseNotes: ['Bug fixes'],
  isMandatory: false,
};

function createMockApkDeps(overrides = {}) {
  const unlinkedPaths = [];
  const installedPaths = [];
  let openedSettings = 0;

  const deps = {
    getInstalledAppInfo: () => BASE_INSTALLED,
    getCacheDir: () => '/data/user/0/com.grnconstruction.app/cache',
    isConnected: async () => true,
    startDownload: ({ destPath, onProgress }) => ({
      promise: (async () => {
        onProgress(21_000_000, 42_000_000);
        onProgress(42_000_000, 42_000_000);
        return { statusCode: 200, path: destPath };
      })(),
      cancel: async () => {},
    }),
    statFile: async () => ({ size: 42_000_000 }),
    hashFileSha256: async () => VALID_SHA256,
    unlinkFile: async (path) => {
      unlinkedPaths.push(path);
    },
    launchAndroidInstaller: async (path) => {
      installedPaths.push(path);
    },
    openAppSettings: async () => {
      openedSettings += 1;
    },
    ...overrides,
  };

  return Object.assign(deps, {
    unlinkedPaths,
    installedPaths,
    getOpenedSettings: () => openedSettings,
  });
}

test('validateApkEligibility enforces Android platform, packageName, versionCode, HTTPS, and SHA-256', () => {
  assert.equal(validateApkEligibility(BASE_METADATA, BASE_INSTALLED).eligible, true);
  assert.equal(
    validateApkEligibility(BASE_METADATA, { ...BASE_INSTALLED, platform: 'ios' }).eligible,
    false,
  );
  assert.equal(
    validateApkEligibility({ ...BASE_METADATA, packageName: 'com.other.app' }, BASE_INSTALLED)
      .eligible,
    false,
  );
  assert.equal(
    validateApkEligibility({ ...BASE_METADATA, versionCode: 10 }, BASE_INSTALLED).eligible,
    false,
  );
  assert.equal(
    validateApkEligibility(
      { ...BASE_METADATA, downloadUrl: 'http://insecure.example.com/app.apk' },
      BASE_INSTALLED,
    ).eligible,
    false,
  );
  assert.equal(
    validateApkEligibility({ ...BASE_METADATA, sha256: 'not-a-sha' }, BASE_INSTALLED).eligible,
    false,
  );
  assert.equal(validateApkEligibility(null, BASE_INSTALLED).eligible, false);
});

test('downloadApk rejects checksum mismatch and incomplete files and never installs', async () => {
  const mismatchDeps = createMockApkDeps({
    hashFileSha256: async () => 'b'.repeat(64),
  });
  const mismatchCtrl = createApkUpdateController(mismatchDeps);
  mismatchCtrl.setAvailableRelease(BASE_METADATA);
  await mismatchCtrl.downloadApk();

  assert.equal(mismatchCtrl.getState().status, 'failed');
  assert.match(mismatchCtrl.getState().errorMessage || '', /checksum mismatch/i);
  assert.equal(mismatchCtrl.getState().localFilePath, null);
  assert.ok(mismatchDeps.unlinkedPaths.length >= 1);
  assert.equal(await mismatchCtrl.installVerifiedApk(), false);
  assert.equal(mismatchDeps.installedPaths.length, 0);

  const sizeDeps = createMockApkDeps({
    statFile: async () => ({ size: 1234 }),
  });
  const sizeCtrl = createApkUpdateController(sizeDeps);
  sizeCtrl.setAvailableRelease(BASE_METADATA);
  await sizeCtrl.downloadApk();
  assert.equal(sizeCtrl.getState().status, 'failed');
  assert.match(sizeCtrl.getState().errorMessage || '', /incomplete|size/i);
  assert.equal(sizeDeps.installedPaths.length, 0);
});

test('downloadApk supports progress, cancellation, and retry', async () => {
  let resolveDownload;
  let cancelCalled = false;
  let attempt = 0;

  const deps = createMockApkDeps({
    startDownload: ({ destPath, onProgress }) => {
      attempt += 1;
      if (attempt === 1) {
        return {
          promise: new Promise((resolve) => {
            resolveDownload = resolve;
            onProgress(10_000_000, 42_000_000);
          }),
          cancel: async () => {
            cancelCalled = true;
            resolveDownload({ statusCode: 0, path: destPath });
          },
        };
      }
      if (attempt === 2) {
        return {
          promise: Promise.resolve({ statusCode: 503, path: destPath }),
          cancel: async () => {},
        };
      }
      return {
        promise: Promise.resolve({ statusCode: 200, path: destPath }),
        cancel: async () => {},
      };
    },
  });

  const ctrl = createApkUpdateController(deps);
  ctrl.setAvailableRelease(BASE_METADATA);

  const firstDownload = ctrl.downloadApk();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ctrl.getState().status, 'downloading');
  assert.ok((ctrl.getState().downloadProgress ?? 0) > 0);

  await ctrl.cancelDownload();
  await firstDownload;
  assert.equal(cancelCalled, true);
  assert.equal(ctrl.getState().status, 'available');

  await ctrl.downloadApk();
  assert.equal(ctrl.getState().status, 'failed');
  assert.match(ctrl.getState().errorMessage || '', /503/);

  await ctrl.retry();
  assert.equal(ctrl.getState().status, 'ready');
});

test('installVerifiedApk launches installer and handles unknown-sources permission denial', async () => {
  let shouldDenyPermission = true;
  const deps = createMockApkDeps({
    launchAndroidInstaller: async () => {
      if (shouldDenyPermission) {
        throw new Error('REQUEST_INSTALL_PACKAGES permission denied');
      }
    },
  });

  const ctrl = createApkUpdateController(deps);
  ctrl.setAvailableRelease(BASE_METADATA);
  await ctrl.downloadApk();
  assert.equal(ctrl.getState().status, 'ready');

  const firstAttempt = await ctrl.installVerifiedApk();
  assert.equal(firstAttempt, false);
  assert.equal(ctrl.getState().needsUnknownSourcesPermission, true);
  assert.match(ctrl.getState().errorMessage || '', /Install unknown apps/);

  await ctrl.openInstallSettings();
  assert.equal(deps.getOpenedSettings(), 1);

  shouldDenyPermission = false;
  const secondAttempt = await ctrl.installVerifiedApk();
  assert.equal(secondAttempt, true);
  assert.equal(ctrl.getState().needsUnknownSourcesPermission, false);
});

test('app.config.js scopes REQUEST_INSTALL_PACKAGES only to production-apk', () => {
  const appJson = require('../app.json');
  const buildConfig = require('../app.config.js');
  const prevProfile = process.env.EAS_BUILD_PROFILE;

  try {
    process.env.EAS_BUILD_PROFILE = 'production-apk';
    const apkCfg = buildConfig({ config: appJson.expo });
    assert.ok(apkCfg.android.permissions.includes('android.permission.REQUEST_INSTALL_PACKAGES'));

    process.env.EAS_BUILD_PROFILE = 'production';
    const aabCfg = buildConfig({ config: appJson.expo });
    assert.ok(
      !aabCfg.android.permissions.includes('android.permission.REQUEST_INSTALL_PACKAGES'),
    );
  } finally {
    if (prevProfile === undefined) {
      delete process.env.EAS_BUILD_PROFILE;
    } else {
      process.env.EAS_BUILD_PROFILE = prevProfile;
    }
  }
});

test('downloadApk handles expired signed URLs and cleans stale cache files', async () => {
  let nowMs = 2_000_000;
  let downloadCalls = 0;

  // Case 1: Expired URL without refresh fails safely without starting download
  const expiredDeps = createMockApkDeps({
    now: () => nowMs,
    startDownload: (opts) => {
      downloadCalls += 1;
      return createMockApkDeps().startDownload(opts);
    },
  });
  const expiredCtrl = createApkUpdateController(expiredDeps);
  expiredCtrl.setAvailableRelease({
    ...BASE_METADATA,
    downloadUrlExpiresAt: nowMs - 1000,
  });
  await expiredCtrl.downloadApk();
  assert.equal(expiredCtrl.getState().status, 'failed');
  assert.match(expiredCtrl.getState().errorMessage || '', /expired/i);
  assert.equal(downloadCalls, 0);

  // Case 2: Expired URL with refresh succeeds and cleans stale APK files
  const refreshedUrl = 'https://releases.example.com/grn-11-refreshed.apk';
  const stalePath = '/data/user/0/com.grnconstruction.app/cache/grn-updates/grn-v9.apk';
  let downloadedUrl = null;
  const refreshDeps = createMockApkDeps({
    now: () => nowMs,
    listUpdatesCacheFiles: async () => [stalePath],
    refreshReleaseMetadata: async () => ({
      ...BASE_METADATA,
      downloadUrl: refreshedUrl,
      downloadUrlExpiresAt: nowMs + 285_000,
    }),
    startDownload: ({ url, destPath, onProgress }) => {
      downloadedUrl = url;
      return createMockApkDeps().startDownload({ url, destPath, onProgress });
    },
  });
  const refreshCtrl = createApkUpdateController(refreshDeps);
  refreshCtrl.setAvailableRelease({
    ...BASE_METADATA,
    downloadUrlExpiresAt: nowMs - 500,
  });
  await refreshCtrl.downloadApk();
  assert.equal(refreshCtrl.getState().status, 'ready');
  assert.equal(downloadedUrl, refreshedUrl);
  assert.ok(refreshDeps.unlinkedPaths.includes(stalePath));
});
