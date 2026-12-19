import type { ApkReleaseMetadata, InstalledAndroidAppInfo } from './apkUpdateCore';

export interface RawAppReleaseRow {
  id?: unknown;
  platform?: unknown;
  channel?: unknown;
  package_name?: unknown;
  version_name?: unknown;
  version_code?: unknown;
  runtime_version?: unknown;
  release_notes?: unknown;
  apk_storage_path?: unknown;
  sha256?: unknown;
  file_size_bytes?: unknown;
  is_mandatory?: unknown;
  is_active?: unknown;
  released_at?: unknown;
}

export interface ReleaseLookupTarget {
  channel: string;
  installed: InstalledAndroidAppInfo;
}

export interface ReleaseMetadataDeps {
  getSessionUserId: () => Promise<string | null>;
  queryLatestActiveRelease: (params: {
    platform: 'android';
    channel: string;
    packageName: string;
    minVersionCodeExclusive: number;
  }) => Promise<{ row: RawAppReleaseRow | null; error: string | null }>;
  createSignedApkUrl: (
    storagePath: string,
    expiresInSeconds: number,
  ) => Promise<{ signedUrl: string | null; error: string | null }>;
  signedUrlTtlSeconds?: number;
  now?: () => number;
}

export type ReleaseFetchStatus =
  | 'available'
  | 'none'
  | 'unauthenticated'
  | 'unsupported'
  | 'invalid'
  | 'error';

export interface ReleaseFetchResult {
  status: ReleaseFetchStatus;
  release: ApkReleaseMetadata | null;
  error: string | null;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;
const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;

function isSafeStoragePath(path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
    return false;
  }
  return trimmed.toLowerCase().endsWith('.apk');
}

function normalizeReleaseNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Validates raw database row against expected target and security invariants.
 * Returns null if any required field is missing, malformed, or incompatible.
 */
export function parseTrustedReleaseRow(
  row: RawAppReleaseRow | null | undefined,
  expected: {
    channel: string;
    packageName: string;
    installedVersionCode: number;
  },
): {
  versionName: string;
  versionCode: number;
  packageName: string;
  apkStoragePath: string;
  sha256: string;
  fileSizeBytes: number;
  releaseNotes: string[];
  isMandatory: boolean;
} | null {
  if (!row || typeof row !== 'object') return null;

  if (row.platform !== 'android') return null;
  if (row.is_active !== true) return null;
  if (typeof row.channel !== 'string' || row.channel.trim() !== expected.channel) return null;
  if (typeof row.package_name !== 'string' || row.package_name.trim() !== expected.packageName) {
    return null;
  }
  if (typeof row.version_name !== 'string' || !row.version_name.trim()) return null;
  if (
    typeof row.version_code !== 'number' ||
    !Number.isInteger(row.version_code) ||
    row.version_code <= expected.installedVersionCode
  ) {
    return null;
  }
  if (typeof row.runtime_version !== 'string' || !row.runtime_version.trim()) return null;
  if (!isSafeStoragePath(row.apk_storage_path)) return null;
  if (typeof row.sha256 !== 'string' || !SHA256_HEX_REGEX.test(row.sha256.trim())) {
    return null;
  }
  if (
    typeof row.file_size_bytes !== 'number' ||
    !Number.isFinite(row.file_size_bytes) ||
    row.file_size_bytes <= 0
  ) {
    return null;
  }

  return {
    versionName: row.version_name.trim(),
    versionCode: row.version_code,
    packageName: row.package_name.trim(),
    apkStoragePath: row.apk_storage_path.trim(),
    sha256: row.sha256.trim().toLowerCase(),
    fileSizeBytes: Math.trunc(row.file_size_bytes),
    releaseNotes: normalizeReleaseNotes(row.release_notes),
    isMandatory: row.is_mandatory === true,
  };
}

export async function fetchLatestCompatibleApkRelease(
  deps: ReleaseMetadataDeps,
  target: ReleaseLookupTarget,
): Promise<ReleaseFetchResult> {
  if (target.installed.platform !== 'android') {
    return {
      status: 'unsupported',
      release: null,
      error: null,
    };
  }

  if (!target.installed.packageName || target.installed.versionCode == null) {
    return {
      status: 'unsupported',
      release: null,
      error: null,
    };
  }

  const channel = target.channel.trim();
  if (!channel) {
    return {
      status: 'unsupported',
      release: null,
      error: null,
    };
  }

  const userId = await deps.getSessionUserId().catch(() => null);
  if (!userId) {
    return {
      status: 'unauthenticated',
      release: null,
      error: null,
    };
  }

  const queryRes = await deps.queryLatestActiveRelease({
    platform: 'android',
    channel,
    packageName: target.installed.packageName,
    minVersionCodeExclusive: target.installed.versionCode,
  });

  if (queryRes.error) {
    return {
      status: 'error',
      release: null,
      error: queryRes.error,
    };
  }

  if (!queryRes.row) {
    return {
      status: 'none',
      release: null,
      error: null,
    };
  }

  const parsed = parseTrustedReleaseRow(queryRes.row, {
    channel,
    packageName: target.installed.packageName,
    installedVersionCode: target.installed.versionCode,
  });

  if (!parsed) {
    return {
      status: 'invalid',
      release: null,
      error: 'Received incomplete or invalid release metadata.',
    };
  }

  const ttl = deps.signedUrlTtlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;
  const nowFn = deps.now ?? (() => Date.now());
  const signedRes = await deps.createSignedApkUrl(parsed.apkStoragePath, ttl);

  if (signedRes.error || !signedRes.signedUrl) {
    return {
      status: 'error',
      release: null,
      error: signedRes.error || 'Unable to generate secure APK download link.',
    };
  }

  if (!signedRes.signedUrl.startsWith('https://')) {
    return {
      status: 'invalid',
      release: null,
      error: 'Download URL must use HTTPS.',
    };
  }

  const safetyBufferSeconds = Math.min(15, Math.floor(ttl / 2));
  const downloadUrlExpiresAt = nowFn() + Math.max(1, ttl - safetyBufferSeconds) * 1000;

  return {
    status: 'available',
    release: {
      packageName: parsed.packageName,
      versionCode: parsed.versionCode,
      versionName: parsed.versionName,
      downloadUrl: signedRes.signedUrl,
      downloadUrlExpiresAt,
      sha256: parsed.sha256,
      fileSizeBytes: parsed.fileSizeBytes,
      releaseNotes: parsed.releaseNotes,
      isMandatory: parsed.isMandatory,
    },
    error: null,
  };
}
