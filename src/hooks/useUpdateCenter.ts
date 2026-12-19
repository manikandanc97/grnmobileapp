import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { OfflineSyncContext } from '@/providers/OfflineSyncProvider';
import { otaUpdateController, type OtaStatus } from '@/services/otaUpdateController';
import { apkUpdateService, type ApkUpdateState } from '@/services/apkUpdateService';
import { checkLatestCompatibleApkRelease } from '@/services/releaseMetadataService';

export type UpdateCenterStatus = OtaStatus;

export type UpdateArtifactKind = 'ota' | 'apk';

export interface UpdateReleaseInfo {
  kind: UpdateArtifactKind;
  versionName: string | null;
  versionCode: number | null;
  sizeBytes: number | null;
  releaseNotes: string[];
  isMandatory: boolean;
  manifestId?: string | null;
  createdAt?: string | null;
}

export interface InstalledAppMetadata {
  appVersion: string;
  nativeBuildVersion: string | null;
  runtimeVersion: string | null;
  updateChannel: string | null;
  isOtaEnabled: boolean;
}

export interface UpdateCenterState {
  status: UpdateCenterStatus;
  release: UpdateReleaseInfo | null;
  downloadProgress: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  isSupported: boolean;
  unsupportedReason: string | null;
}

export interface UpdateCenterActionsAvailability {
  check: boolean;
  download: boolean;
  install: boolean;
  retry: boolean;
}

export interface ApkActionsAvailability {
  download: boolean;
  cancel: boolean;
  install: boolean;
  retry: boolean;
}

/**
 * Shared Update Center hook backed by the singleton OTA update controller,
 * the Android APK update service, and `expo-updates` native state events.
 */
export function useUpdateCenter() {
  const otaState = useSyncExternalStore(
    otaUpdateController.subscribe,
    otaUpdateController.getState,
    otaUpdateController.getState,
  );
  const apkState: ApkUpdateState = useSyncExternalStore(
    apkUpdateService.subscribe,
    apkUpdateService.getState,
    apkUpdateService.getState,
  );
  const updatesHook = Updates.useUpdates();
  const offlineSyncContext = useContext(OfflineSyncContext);
  const [apkCheckError, setApkCheckError] = useState<string | null>(null);
  const apkCheckInFlightRef = useRef(false);

  const pendingOfflineCount =
    (offlineSyncContext?.pendingCount ?? 0) + (offlineSyncContext?.failedCount ?? 0);
  const isSyncing = offlineSyncContext?.isSyncing ?? false;

  const installed = useMemo<InstalledAppMetadata>(() => {
    const appVersion = Constants.expoConfig?.version || '1.0.0';
    const fallbackBuild =
      Platform.OS === 'android' && Constants.expoConfig?.android?.versionCode != null
        ? String(Constants.expoConfig.android.versionCode)
        : null;
    const nativeBuildVersion = Constants.nativeBuildVersion || fallbackBuild;

    return {
      appVersion,
      nativeBuildVersion,
      runtimeVersion: Updates.runtimeVersion ?? null,
      updateChannel: Updates.channel ?? null,
      isOtaEnabled: !__DEV__ && Platform.OS !== 'web' && Updates.isEnabled,
    };
  }, []);

  const state = useMemo<UpdateCenterState>(() => {
    const hasAvailableRelease =
      otaState.status === 'available' ||
      otaState.status === 'downloading' ||
      otaState.status === 'ready';

    const release: UpdateReleaseInfo | null = hasAvailableRelease
      ? {
          kind: 'ota',
          versionName: installed.appVersion,
          versionCode: null,
          sizeBytes: null,
          releaseNotes: [],
          isMandatory: false,
          manifestId: otaState.manifestId,
          createdAt: otaState.createdAt,
        }
      : null;

    const rawProgress =
      otaState.status === 'downloading' &&
      updatesHook.isDownloading &&
      typeof updatesHook.downloadProgress === 'number' &&
      Number.isFinite(updatesHook.downloadProgress) &&
      updatesHook.downloadProgress > 0
        ? updatesHook.downloadProgress
        : null;

    return {
      status: otaState.status,
      release,
      downloadProgress: rawProgress,
      downloadedBytes: null,
      totalBytes: null,
      lastCheckedAt: otaState.lastCheckedAt,
      errorMessage: otaState.errorMessage,
      isSupported: otaState.isSupported,
      unsupportedReason: otaState.unsupportedReason,
    };
  }, [
    installed.appVersion,
    otaState,
    updatesHook.downloadProgress,
    updatesHook.isDownloading,
  ]);

  const actionsAvailable = useMemo<UpdateCenterActionsAvailability>(
    () => ({
      check:
        otaState.isSupported &&
        otaState.status !== 'checking' &&
        otaState.status !== 'downloading',
      download: otaState.isSupported && otaState.status === 'available',
      install: otaState.isSupported && otaState.status === 'ready',
      retry: otaState.isSupported && otaState.status === 'failed',
    }),
    [otaState.isSupported, otaState.status],
  );

  const applyApkReleaseResult = useCallback(
    (result: Awaited<ReturnType<typeof checkLatestCompatibleApkRelease>>) => {
      if (result.status === 'available' && result.release) {
        setApkCheckError(null);
        apkUpdateService.setAvailableRelease(result.release);
      } else if (result.status === 'error' || result.status === 'invalid') {
        setApkCheckError(result.error || 'Unable to check for full app updates.');
      } else {
        setApkCheckError(null);
        if (apkState.status === 'available') {
          apkUpdateService.setAvailableRelease(null);
        }
      }
    },
    [apkState.status],
  );

  const checkForApkRelease = useCallback(async () => {
    if (Platform.OS !== 'android' || apkCheckInFlightRef.current) return;
    if (
      apkState.status === 'downloading' ||
      apkState.status === 'verifying' ||
      apkState.status === 'installing'
    ) {
      return;
    }

    apkCheckInFlightRef.current = true;
    try {
      const result = await checkLatestCompatibleApkRelease();
      applyApkReleaseResult(result);
    } catch {
      setApkCheckError('Unable to check for full app updates.');
    } finally {
      apkCheckInFlightRef.current = false;
    }
  }, [apkState.status, applyApkReleaseResult]);

  useEffect(() => {
    if (Platform.OS !== 'android' || apkState.status !== 'idle' || apkCheckInFlightRef.current) {
      return undefined;
    }
    let cancelled = false;
    apkCheckInFlightRef.current = true;
    void checkLatestCompatibleApkRelease()
      .then((result) => {
        if (!cancelled) {
          applyApkReleaseResult(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApkCheckError('Unable to check for full app updates.');
        }
      })
      .finally(() => {
        apkCheckInFlightRef.current = false;
      });
    return () => {
      cancelled = true;
    };
    // Run initial APK metadata check once when Update Center mounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const checkForUpdates = useCallback(async () => {
    await Promise.all([
      otaUpdateController.checkForUpdates({ source: 'manual' }),
      checkForApkRelease(),
    ]);
  }, [checkForApkRelease]);

  const downloadUpdate = useCallback(async () => {
    await otaUpdateController.downloadUpdate({ source: 'manual' });
  }, []);

  const installUpdate = useCallback(async () => {
    await otaUpdateController.applyUpdate({
      safetyContext: {
        isSyncing,
        pendingOfflineCount,
      },
    });
  }, [isSyncing, pendingOfflineCount]);

  const retry = useCallback(async () => {
    await otaUpdateController.retry();
  }, []);

  const apkActionsAvailable = useMemo<ApkActionsAvailability>(
    () => ({
      download: Boolean(apkState.metadata) && apkState.status === 'available',
      cancel: apkState.status === 'downloading',
      install: Boolean(apkState.metadata) && apkState.status === 'ready',
      retry: Boolean(apkState.metadata) && apkState.status === 'failed',
    }),
    [apkState.metadata, apkState.status],
  );

  const downloadApk = useCallback(async () => {
    await apkUpdateService.downloadApk();
  }, []);

  const cancelApkDownload = useCallback(async () => {
    await apkUpdateService.cancelDownload();
  }, []);

  const installApk = useCallback(async () => {
    await apkUpdateService.installVerifiedApk();
  }, []);

  const retryApk = useCallback(async () => {
    await apkUpdateService.retry();
  }, []);

  const openInstallSettings = useCallback(async () => {
    await apkUpdateService.openInstallSettings();
  }, []);

  return {
    installed,
    state,
    actionsAvailable,
    apkState,
    apkActionsAvailable,
    apkCheckError,
    pendingOfflineCount,
    isSyncing,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    retry,
    downloadApk,
    cancelApkDownload,
    installApk,
    retryApk,
    openInstallSettings,
  };
}
