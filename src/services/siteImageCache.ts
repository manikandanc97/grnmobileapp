import { supabase } from '@/lib/supabase';
import { networkStatus } from '@/services/networkStatus';
import { offlineStorage } from '@/services/offlineStorage';
import { dedupeInFlight } from '@/lib/requestCache';

export const SITE_IMAGES_BUCKET = 'site-images';
const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour
const REFRESH_MARGIN_MS = 5 * 60 * 1000; // refresh 5 min before expiry
const SIGNED_URL_STORAGE_KEY = 'site_signed_urls';

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
let hydratedUserId: string | null = null;

function extractOwnerPrefix(coverImagePath: string): string {
  const slash = coverImagePath.indexOf('/');
  return slash > 0 ? coverImagePath.slice(0, slash) : '';
}

export function getCachedSiteCoverImageUrl(coverImagePath?: string | null): string | null {
  if (!coverImagePath) return null;
  const cached = signedUrlCache.get(coverImagePath);
  if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) {
    return cached.url;
  }
  return null;
}

async function hydrateSignedUrlCache(ownerId: string): Promise<void> {
  if (!ownerId || hydratedUserId === ownerId) return;
  hydratedUserId = ownerId;
  const record = await offlineStorage.get<Record<string, CachedSignedUrl>>(
    ownerId,
    SIGNED_URL_STORAGE_KEY,
  );
  if (!record?.data) return;
  const now = Date.now();
  for (const [path, entry] of Object.entries(record.data)) {
    if (entry?.url && entry.expiresAt - REFRESH_MARGIN_MS > now && !signedUrlCache.has(path)) {
      signedUrlCache.set(path, entry);
    }
  }
}

export async function persistSignedUrlCache(ownerId: string): Promise<void> {
  if (!ownerId) return;
  const now = Date.now();
  const payload: Record<string, CachedSignedUrl> = {};
  for (const [path, entry] of signedUrlCache.entries()) {
    if (path.startsWith(`${ownerId}/`) && entry.expiresAt > now) {
      payload[path] = entry;
    }
  }
  await offlineStorage.set(ownerId, SIGNED_URL_STORAGE_KEY, payload);
}

export function invalidateCachedSignedUrl(path: string): void {
  signedUrlCache.delete(path);
}

export async function getSiteCoverImageUrl(
  coverImagePath?: string | null,
  forceRefresh = false,
): Promise<string | null> {
  if (!coverImagePath) return null;

  const ownerId = extractOwnerPrefix(coverImagePath);
  if (ownerId && hydratedUserId !== ownerId) {
    await hydrateSignedUrlCache(ownerId);
  }

  const now = Date.now();
  const cached = signedUrlCache.get(coverImagePath);
  if (!forceRefresh && cached && cached.expiresAt - REFRESH_MARGIN_MS > now) {
    return cached.url;
  }

  if (!networkStatus.getNetworkState().isConnected) {
    return cached?.url || null;
  }

  return dedupeInFlight(ownerId || 'anon', `signed_url_${coverImagePath}`, async () => {
    const { data, error } = await supabase.storage
      .from(SITE_IMAGES_BUCKET)
      .createSignedUrl(coverImagePath, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return cached?.url || null;
    }

    signedUrlCache.set(coverImagePath, {
      url: data.signedUrl,
      expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
    });

    if (ownerId) {
      void persistSignedUrlCache(ownerId);
    }

    return data.signedUrl;
  });
}

export function clearAllCachedSignedUrls(): void {
  signedUrlCache.clear();
  hydratedUserId = null;
}
