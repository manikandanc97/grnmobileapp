export type ApkUpdateStatus =
  | 'idle'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'installing'
  | 'failed';

export interface ApkReleaseMetadata {
  packageName: string;
  versionCode: number;
  versionName: string;
  downloadUrl: string;
  downloadUrlExpiresAt?: number | null;
  sha256: string;
  fileSizeBytes: number;
  releaseNotes: string[];
  isMandatory: boolean;
}

export interface InstalledAndroidAppInfo {
  platform: string;
  packageName: string | null;
  versionCode: number | null;
}

export interface ApkUpdateState {
  status: ApkUpdateStatus;
  metadata: ApkReleaseMetadata | null;
  downloadProgress: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  localFilePath: string | null;
  errorMessage: string | null;
  needsUnknownSourcesPermission: boolean;
}

export interface ApkDownloadTaskHandle {
  promise: Promise<{ statusCode: number; path: string }>;
  cancel: () => Promise<void>;
}

export interface ApkUpdateServiceDeps {
  getInstalledAppInfo: () => InstalledAndroidAppInfo;
  getCacheDir: () => string;
  isConnected: () => Promise<boolean>;
  startDownload: (options: {
    url: string;
    destPath: string;
    onProgress: (receivedBytes: number, totalBytes: number) => void;
  }) => ApkDownloadTaskHandle;
  statFile: (path: string) => Promise<{ size: number } | null>;
  hashFileSha256: (path: string) => Promise<string>;
  unlinkFile: (path: string) => Promise<void>;
  listUpdatesCacheFiles?: () => Promise<string[]>;
  refreshReleaseMetadata?: () => Promise<ApkReleaseMetadata | null>;
  launchAndroidInstaller: (path: string) => Promise<void>;
  openAppSettings: () => Promise<void>;
  now?: () => number;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;

export function validateApkEligibility(
  metadata: ApkReleaseMetadata | null | undefined,
  installed: InstalledAndroidAppInfo,
): { eligible: boolean; reason: string | null } {
  if (installed.platform !== 'android') {
    return { eligible: false, reason: 'In-app APK updates are only supported on Android.' };
  }
  if (!metadata) {
    return { eligible: false, reason: 'No trusted release metadata is available.' };
  }
  if (!installed.packageName || metadata.packageName !== installed.packageName) {
    return {
      eligible: false,
      reason: 'Release package name does not match the installed application.',
    };
  }
  if (
    installed.versionCode == null ||
    !Number.isInteger(metadata.versionCode) ||
    metadata.versionCode <= installed.versionCode
  ) {
    return {
      eligible: false,
      reason: 'No newer Android build is available for this device.',
    };
  }
  if (!metadata.downloadUrl || !metadata.downloadUrl.startsWith('https://')) {
    return {
      eligible: false,
      reason: 'APK download URL must use HTTPS.',
    };
  }
  if (!SHA256_HEX_REGEX.test(metadata.sha256.trim())) {
    return {
      eligible: false,
      reason: 'Release metadata is missing a valid SHA-256 checksum.',
    };
  }
  if (!Number.isFinite(metadata.fileSizeBytes) || metadata.fileSizeBytes <= 0) {
    return {
      eligible: false,
      reason: 'Release metadata is missing a valid file size.',
    };
  }

  return { eligible: true, reason: null };
}

function classifyInstallError(error: unknown): {
  message: string;
  needsPermission: boolean;
} {
  if (!(error instanceof Error)) {
    return {
      message: 'Unable to open the Android package installer.',
      needsPermission: false,
    };
  }
  const msg = error.message.trim();
  const lower = msg.toLowerCase();

  if (
    lower.includes('permission') ||
    lower.includes('unknown') ||
    lower.includes('request_install_packages') ||
    lower.includes('security')
  ) {
    return {
      message:
        'Allow "Install unknown apps" for GRN Construction in Android Settings, then try installing again.',
      needsPermission: true,
    };
  }
  if (lower.includes('cancel') || lower.includes('abort')) {
    return {
      message: 'Installation was cancelled.',
      needsPermission: false,
    };
  }
  return {
    message: msg || 'Unable to open the Android package installer.',
    needsPermission: false,
  };
}

export function createApkUpdateController(deps: ApkUpdateServiceDeps) {
  const nowFn = deps.now ?? (() => Date.now());
  let state: ApkUpdateState = {
    status: 'idle',
    metadata: null,
    downloadProgress: null,
    downloadedBytes: null,
    totalBytes: null,
    localFilePath: null,
    errorMessage: null,
    needsUnknownSourcesPermission: false,
  };

  const listeners = new Set<() => void>();
  let activeDownloadTask: ApkDownloadTaskHandle | null = null;
  let activeDownloadPromise: Promise<void> | null = null;
  let isCancelledByUser = false;

  const emit = () => {
    listeners.forEach((listener) => listener());
  };

  const setState = (patch: Partial<ApkUpdateState>) => {
    state = { ...state, ...patch };
    emit();
  };

  const getState = (): ApkUpdateState => state;

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const cleanupFile = async (path: string | null) => {
    if (!path) return;
    await deps.unlinkFile(path).catch(() => {});
  };

  const cleanupStaleCacheFiles = async (keepPath?: string | null) => {
    if (!deps.listUpdatesCacheFiles) return;
    const files = await deps.listUpdatesCacheFiles().catch(() => []);
    for (const filePath of files) {
      if (keepPath && filePath === keepPath) continue;
      await cleanupFile(filePath);
    }
  };

  const setAvailableRelease = (metadata: ApkReleaseMetadata | null): void => {
    if (activeDownloadPromise) return;
    if (!metadata) {
      setState({
        status: 'idle',
        metadata: null,
        downloadProgress: null,
        downloadedBytes: null,
        totalBytes: null,
        errorMessage: null,
        needsUnknownSourcesPermission: false,
      });
      return;
    }

    const eligibility = validateApkEligibility(metadata, deps.getInstalledAppInfo());
    if (!eligibility.eligible) {
      setState({
        status: 'idle',
        metadata: null,
        downloadProgress: null,
        downloadedBytes: null,
        totalBytes: null,
        errorMessage: null,
        needsUnknownSourcesPermission: false,
      });
      return;
    }

    setState({
      status: 'available',
      metadata,
      downloadProgress: null,
      downloadedBytes: null,
      totalBytes: metadata.fileSizeBytes,
      errorMessage: null,
      needsUnknownSourcesPermission: false,
    });
  };

  const verifyFileIntegrity = async (
    filePath: string,
    metadata: ApkReleaseMetadata,
  ): Promise<{ valid: boolean; reason: string | null }> => {
    const stat = await deps.statFile(filePath).catch(() => null);
    if (!stat || stat.size !== metadata.fileSizeBytes) {
      return {
        valid: false,
        reason: 'Downloaded APK file is incomplete or size does not match release metadata.',
      };
    }

    const actualHash = (await deps.hashFileSha256(filePath)).trim().toLowerCase();
    const expectedHash = metadata.sha256.trim().toLowerCase();
    if (!actualHash || actualHash !== expectedHash) {
      return {
        valid: false,
        reason: 'APK integrity verification failed (SHA-256 checksum mismatch).',
      };
    }

    return { valid: true, reason: null };
  };

  const downloadApk = async (): Promise<void> => {
    if (activeDownloadPromise) {
      return activeDownloadPromise;
    }

    const initialMetadata = state.metadata;
    const initialEligibility = validateApkEligibility(initialMetadata, deps.getInstalledAppInfo());
    if (!initialEligibility.eligible || !initialMetadata) {
      setState({
        status: 'failed',
        errorMessage: initialEligibility.reason || 'APK update is not eligible for this device.',
      });
      return;
    }

    let metadata: ApkReleaseMetadata = initialMetadata;

    activeDownloadPromise = (async () => {
      isCancelledByUser = false;
      const connected = await deps.isConnected().catch(() => true);
      if (!connected) {
        setState({
          status: 'failed',
          errorMessage: 'You appear to be offline. Connect to the internet and try again.',
        });
        return;
      }

      if (metadata.downloadUrlExpiresAt != null && nowFn() >= metadata.downloadUrlExpiresAt) {
        const refreshed = deps.refreshReleaseMetadata
          ? await deps.refreshReleaseMetadata().catch(() => null)
          : null;
        const refreshedEligibility = validateApkEligibility(refreshed, deps.getInstalledAppInfo());
        if (
          !refreshed ||
          !refreshedEligibility.eligible ||
          (refreshed.downloadUrlExpiresAt != null && nowFn() >= refreshed.downloadUrlExpiresAt)
        ) {
          setState({
            status: 'failed',
            downloadProgress: null,
            downloadedBytes: null,
            localFilePath: null,
            errorMessage: 'Download link has expired. Please check for updates again.',
          });
          return;
        }
        metadata = refreshed;
        setState({
          metadata: refreshed,
          totalBytes: refreshed.fileSizeBytes,
        });
      }

      const cacheRoot = deps.getCacheDir().replace(/\/+$/, '');
      const destPath = `${cacheRoot}/grn-updates/grn-v${metadata.versionCode}.apk`;
      await cleanupFile(state.localFilePath);
      await cleanupFile(destPath);
      await cleanupStaleCacheFiles(destPath);

      setState({
        status: 'downloading',
        downloadProgress: 0,
        downloadedBytes: 0,
        totalBytes: metadata.fileSizeBytes,
        localFilePath: null,
        errorMessage: null,
        needsUnknownSourcesPermission: false,
      });

      try {
        const task = deps.startDownload({
          url: metadata.downloadUrl,
          destPath,
          onProgress: (receivedBytes, totalBytes) => {
            if (isCancelledByUser) return;
            const effectiveTotal = totalBytes > 0 ? totalBytes : metadata.fileSizeBytes;
            const ratio =
              effectiveTotal > 0 ? Math.max(0, Math.min(1, receivedBytes / effectiveTotal)) : null;
            setState({
              downloadedBytes: receivedBytes,
              totalBytes: effectiveTotal,
              downloadProgress: ratio,
            });
          },
        });
        activeDownloadTask = task;

        const response = await task.promise;
        if (isCancelledByUser) {
          await cleanupFile(destPath);
          return;
        }

        if (response.statusCode < 200 || response.statusCode >= 300) {
          await cleanupFile(response.path || destPath);
          setState({
            status: 'failed',
            downloadProgress: null,
            downloadedBytes: null,
            localFilePath: null,
            errorMessage: `Download failed with HTTP status ${response.statusCode}.`,
          });
          return;
        }

        const downloadedPath = response.path || destPath;
        setState({
          status: 'verifying',
          downloadProgress: 1,
          downloadedBytes: metadata.fileSizeBytes,
        });

        const integrity = await verifyFileIntegrity(downloadedPath, metadata);
        if (!integrity.valid) {
          await cleanupFile(downloadedPath);
          setState({
            status: 'failed',
            downloadProgress: null,
            downloadedBytes: null,
            localFilePath: null,
            errorMessage: integrity.reason || 'APK integrity check failed.',
          });
          return;
        }

        setState({
          status: 'ready',
          downloadProgress: 1,
          downloadedBytes: metadata.fileSizeBytes,
          localFilePath: downloadedPath,
          errorMessage: null,
        });
      } catch (error) {
        await cleanupFile(destPath);
        if (isCancelledByUser) {
          return;
        }
        const message =
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : 'APK download was interrupted. Please try again.';
        setState({
          status: 'failed',
          downloadProgress: null,
          downloadedBytes: null,
          localFilePath: null,
          errorMessage: message,
        });
      } finally {
        activeDownloadTask = null;
        activeDownloadPromise = null;
      }
    })();

    return activeDownloadPromise;
  };

  const cancelDownload = async (): Promise<void> => {
    if (!activeDownloadTask) return;
    isCancelledByUser = true;
    const task = activeDownloadTask;
    activeDownloadTask = null;
    await task.cancel().catch(() => {});
    setState({
      status: state.metadata ? 'available' : 'idle',
      downloadProgress: null,
      downloadedBytes: null,
      localFilePath: null,
      errorMessage: null,
    });
  };

  const installVerifiedApk = async (): Promise<boolean> => {
    const metadata = state.metadata;
    const filePath = state.localFilePath;
    if (state.status !== 'ready' || !metadata || !filePath) {
      return false;
    }

    const eligibility = validateApkEligibility(metadata, deps.getInstalledAppInfo());
    if (!eligibility.eligible) {
      await cleanupFile(filePath);
      setState({
        status: 'failed',
        localFilePath: null,
        errorMessage: eligibility.reason || 'APK is not eligible for installation.',
      });
      return false;
    }

    const integrity = await verifyFileIntegrity(filePath, metadata);
    if (!integrity.valid) {
      await cleanupFile(filePath);
      setState({
        status: 'failed',
        localFilePath: null,
        errorMessage: integrity.reason || 'APK integrity verification failed.',
      });
      return false;
    }

    setState({
      status: 'installing',
      errorMessage: null,
      needsUnknownSourcesPermission: false,
    });

    try {
      await deps.launchAndroidInstaller(filePath);
      setState({
        status: 'ready',
        errorMessage: null,
      });
      return true;
    } catch (error) {
      const classified = classifyInstallError(error);
      setState({
        status: 'ready',
        errorMessage: classified.message,
        needsUnknownSourcesPermission: classified.needsPermission,
      });
      return false;
    }
  };

  const retry = async (): Promise<void> => {
    if (!state.metadata) return;
    await downloadApk();
  };

  const openInstallSettings = async (): Promise<void> => {
    await deps.openAppSettings().catch(() => {});
  };

  return {
    getState,
    subscribe,
    setAvailableRelease,
    downloadApk,
    cancelDownload,
    installVerifiedApk,
    retry,
    openInstallSettings,
  };
}
