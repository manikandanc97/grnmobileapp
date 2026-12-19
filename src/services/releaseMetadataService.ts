import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { supabase } from '@/lib/supabase';
import { resolveUserId } from '@/lib/supabaseHelpers';
import {
  fetchLatestCompatibleApkRelease,
  type ReleaseFetchResult,
  type ReleaseMetadataDeps,
} from '@/services/releaseMetadataCore';
import type { InstalledAndroidAppInfo } from '@/services/apkUpdateCore';

export type {
  RawAppReleaseRow,
  ReleaseFetchResult,
  ReleaseFetchStatus,
  ReleaseLookupTarget,
  ReleaseMetadataDeps,
} from '@/services/releaseMetadataCore';
export { fetchLatestCompatibleApkRelease, parseTrustedReleaseRow } from '@/services/releaseMetadataCore';

const APP_RELEASES_BUCKET = 'app-releases';
const SIGNED_URL_TTL_SECONDS = 300;

function getInstalledAndroidInfo(): InstalledAndroidAppInfo {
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

function getReleaseChannel(): string {
  return Updates.channel || 'production';
}

const supabaseReleaseDeps: ReleaseMetadataDeps = {
  signedUrlTtlSeconds: SIGNED_URL_TTL_SECONDS,
  getSessionUserId: async () => {
    const userId = await resolveUserId();
    return userId || null;
  },
  queryLatestActiveRelease: async ({
    platform,
    channel,
    packageName,
    minVersionCodeExclusive,
  }) => {
    const { data, error } = await supabase
      .from('app_releases')
      .select(
        'id, platform, channel, package_name, version_name, version_code, runtime_version, release_notes, apk_storage_path, sha256, file_size_bytes, is_mandatory, is_active, released_at',
      )
      .eq('platform', platform)
      .eq('channel', channel)
      .eq('package_name', packageName)
      .eq('is_active', true)
      .gt('version_code', minVersionCodeExclusive)
      .order('version_code', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      return { row: null, error: error.message || 'Unable to check app releases.' };
    }
    return { row: data ?? null, error: null };
  },
  createSignedApkUrl: async (storagePath, expiresInSeconds) => {
    const { data, error } = await supabase.storage
      .from(APP_RELEASES_BUCKET)
      .createSignedUrl(storagePath, expiresInSeconds);

    if (error || !data?.signedUrl) {
      return {
        signedUrl: null,
        error: error?.message || 'Unable to create signed download URL.',
      };
    }
    return { signedUrl: data.signedUrl, error: null };
  },
};

export async function checkLatestCompatibleApkRelease(): Promise<ReleaseFetchResult> {
  return fetchLatestCompatibleApkRelease(supabaseReleaseDeps, {
    channel: getReleaseChannel(),
    installed: getInstalledAndroidInfo(),
  });
}
