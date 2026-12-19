import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import NetInfo from '@react-native-community/netinfo';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  createApkUpdateController,
  type ApkDownloadTaskHandle,
  type InstalledAndroidAppInfo,
} from '@/services/apkUpdateCore';
import { checkLatestCompatibleApkRelease } from '@/services/releaseMetadataService';

export type {
  ApkReleaseMetadata,
  ApkUpdateServiceDeps,
  ApkUpdateState,
  ApkUpdateStatus,
  InstalledAndroidAppInfo,
} from '@/services/apkUpdateCore';
export { createApkUpdateController, validateApkEligibility } from '@/services/apkUpdateCore';

function getInstalledAndroidAppInfo(): InstalledAndroidAppInfo {
  const packageName = Constants.expoConfig?.android?.package ?? null;
  const rawBuild =
    Constants.nativeBuildVersion ??
    (Constants.expoConfig?.android?.versionCode != null
      ? String(Constants.expoConfig.android.versionCode)
      : null);
  const parsedVersionCode = rawBuild ? Number.parseInt(rawBuild, 10) : NaN;

  return {
    platform: Platform.OS,
    packageName,
    versionCode: Number.isFinite(parsedVersionCode) ? parsedVersionCode : null,
  };
}

export const apkUpdateService = createApkUpdateController({
  getInstalledAppInfo: getInstalledAndroidAppInfo,
  getCacheDir: () => ReactNativeBlobUtil.fs.dirs.CacheDir,
  isConnected: async () => {
    const net = await NetInfo.fetch();
    return Boolean(net.isConnected) && net.isInternetReachable !== false;
  },
  startDownload: ({ url, destPath, onProgress }): ApkDownloadTaskHandle => {
    const task = ReactNativeBlobUtil.config({
      path: destPath,
      overwrite: true,
    }).fetch('GET', url);

    task.progress({ interval: 250 }, (received, total) => {
      onProgress(Number(received), Number(total));
    });

    return {
      promise: task.then((res) => ({
        statusCode: res.info().status,
        path: res.path() ?? destPath,
      })),
      cancel: async () => {
        await task.cancel();
      },
    };
  },
  statFile: async (path) => {
    const exists = await ReactNativeBlobUtil.fs.exists(path);
    if (!exists) return null;
    const stat = await ReactNativeBlobUtil.fs.stat(path);
    return { size: Number(stat.size) };
  },
  hashFileSha256: (path) => ReactNativeBlobUtil.fs.hash(path, 'sha256'),
  unlinkFile: async (path) => {
    const exists = await ReactNativeBlobUtil.fs.exists(path);
    if (exists) {
      await ReactNativeBlobUtil.fs.unlink(path);
    }
  },
  listUpdatesCacheFiles: async () => {
    const cacheRoot = ReactNativeBlobUtil.fs.dirs.CacheDir.replace(/\/+$/, '');
    const updatesDir = `${cacheRoot}/grn-updates`;
    const exists = await ReactNativeBlobUtil.fs.exists(updatesDir);
    if (!exists) return [];
    const entries = await ReactNativeBlobUtil.fs.ls(updatesDir);
    return entries.map((name) => `${updatesDir}/${name}`);
  },
  refreshReleaseMetadata: async () => {
    const res = await checkLatestCompatibleApkRelease();
    return res.status === 'available' ? res.release : null;
  },
  launchAndroidInstaller: async (path) => {
    await ReactNativeBlobUtil.android.actionViewIntent(
      path,
      'application/vnd.android.package-archive',
    );
  },
  openAppSettings: () => Linking.openSettings(),
});
