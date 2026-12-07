import { supabase } from '@/lib/supabase';
import { generateUUID } from '@/services/offlineQueue';
import { networkStatus } from '@/services/networkStatus';
import { dataSync } from '@/lib/dataSync';
import { offlineStorage } from '@/services/offlineStorage';
import { dedupeInFlight } from '@/lib/requestCache';

export const SITE_IMAGES_BUCKET = 'site-images';
const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.78;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB hard limit after compression
const SIGNED_URL_TTL_SECONDS = 3600; // 1 hour
const REFRESH_MARGIN_MS = 5 * 60 * 1000; // refresh 5 min before expiry

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const inFlightUploads = new Set<string>();
const SIGNED_URL_STORAGE_KEY = 'site_signed_urls';
const PENDING_IMAGE_DELETES_KEY = 'site_image_pending_deletes';
const MAX_PENDING_DELETE_ATTEMPTS = 10;
let hydratedUserId: string | null = null;

export interface PendingSiteImageDelete {
  path: string;
  siteId: string;
  queuedAt: string;
  attempts: number;
}

function extractOwnerPrefix(coverImagePath: string): string {
  const slash = coverImagePath.indexOf('/');
  return slash > 0 ? coverImagePath.slice(0, slash) : '';
}

/**
 * Strictly verify that a storage path belongs to the authenticated owner (and optional siteId)
 * and follows `{ownerId}/{siteId}/{filename}` without path traversal.
 */
export function isOwnedSiteImagePath(
  path: string | null | undefined,
  ownerId: string,
  siteId?: string,
): path is string {
  if (!path || typeof path !== 'string' || !ownerId) return false;
  if (path.startsWith('/') || path.includes('..') || path.includes('\\')) return false;
  const parts = path.split('/');
  if (parts.length !== 3) return false;
  const [pathOwner, pathSite, fileName] = parts;
  if (!pathOwner || !pathSite || !fileName) return false;
  if (fileName === '.' || fileName === '..') return false;
  if (pathOwner !== ownerId) return false;
  if (siteId && pathSite !== siteId) return false;
  return true;
}

function isStorageNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { status?: number; statusCode?: string | number; message?: string };
  const status = Number(err.status ?? err.statusCode ?? 0);
  const msg = String(err.message ?? '').toLowerCase();
  return status === 404 || msg.includes('not found') || msg.includes('no such object');
}

async function loadPendingDeletes(ownerId: string): Promise<PendingSiteImageDelete[]> {
  if (!ownerId) return [];
  const record = await offlineStorage.get<PendingSiteImageDelete[]>(ownerId, PENDING_IMAGE_DELETES_KEY);
  return Array.isArray(record?.data) ? record.data : [];
}

async function savePendingDeletes(ownerId: string, entries: PendingSiteImageDelete[]): Promise<void> {
  if (!ownerId) return;
  if (entries.length === 0) {
    await offlineStorage.remove(ownerId, PENDING_IMAGE_DELETES_KEY);
    return;
  }
  await offlineStorage.set(ownerId, PENDING_IMAGE_DELETES_KEY, entries);
}

async function queuePendingImageDelete(ownerId: string, siteId: string, path: string): Promise<void> {
  if (!isOwnedSiteImagePath(path, ownerId, siteId)) return;
  const existing = await loadPendingDeletes(ownerId);
  if (existing.some((entry) => entry.path === path)) return;
  existing.push({
    path,
    siteId,
    queuedAt: new Date().toISOString(),
    attempts: 0,
  });
  await savePendingDeletes(ownerId, existing);
}

export async function deleteStorageObjectSafely(
  path: string | null | undefined,
  ownerId: string,
  siteId: string,
  options?: { queueOnFailure?: boolean },
): Promise<{ deleted: boolean; queued: boolean; reason?: string }> {
  if (!path) {
    return { deleted: false, queued: false, reason: 'empty_path' };
  }
  if (!isOwnedSiteImagePath(path, ownerId, siteId)) {
    return { deleted: false, queued: false, reason: 'ownership_mismatch' };
  }

  const queueOnFailure = options?.queueOnFailure !== false;

  try {
    const { error } = await supabase.storage.from(SITE_IMAGES_BUCKET).remove([path]);
    if (error && !isStorageNotFoundError(error)) {
      if (queueOnFailure) {
        await queuePendingImageDelete(ownerId, siteId, path);
        return { deleted: false, queued: true, reason: error.message || 'storage_remove_error' };
      }
      return { deleted: false, queued: false, reason: error.message || 'storage_remove_error' };
    }
    return { deleted: true, queued: false };
  } catch (err) {
    if (queueOnFailure) {
      await queuePendingImageDelete(ownerId, siteId, path);
      return {
        deleted: false,
        queued: true,
        reason: err instanceof Error ? err.message : 'network_error',
      };
    }
    return {
      deleted: false,
      queued: false,
      reason: err instanceof Error ? err.message : 'network_error',
    };
  }
}

export async function flushPendingSiteImageDeletions(ownerId?: string): Promise<number> {
  if (!networkStatus.getNetworkState().isConnected) return 0;
  const resolvedOwnerId = ownerId || (await resolveOwnerId().catch(() => ''));
  if (!resolvedOwnerId) return 0;

  const pending = await loadPendingDeletes(resolvedOwnerId);
  if (pending.length === 0) return 0;

  let removedCount = 0;
  const remaining: PendingSiteImageDelete[] = [];

  for (const entry of pending) {
    if (!isOwnedSiteImagePath(entry.path, resolvedOwnerId, entry.siteId)) {
      continue;
    }

    // Never delete an object that is still actively referenced by the site
    const { data: siteRow, error: siteErr } = await supabase
      .from('sites')
      .select('cover_image_path')
      .eq('id', entry.siteId)
      .eq('owner_id', resolvedOwnerId)
      .maybeSingle();

    if (siteErr) {
      remaining.push({ ...entry, attempts: entry.attempts + 1 });
      continue;
    }

    if (siteRow?.cover_image_path === entry.path) {
      // Still active; drop from delete queue without touching storage
      continue;
    }

    const res = await deleteStorageObjectSafely(entry.path, resolvedOwnerId, entry.siteId, {
      queueOnFailure: false,
    });
    if (res.deleted) {
      removedCount++;
    } else if (entry.attempts + 1 < MAX_PENDING_DELETE_ATTEMPTS) {
      remaining.push({ ...entry, attempts: entry.attempts + 1 });
    }
  }

  await savePendingDeletes(resolvedOwnerId, remaining);
  return removedCount;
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

async function persistSignedUrlCache(ownerId: string): Promise<void> {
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

export interface PreparedSiteImage {
  uri: string;
  width: number;
  height: number;
  sizeBytes: number;
}

async function resolveOwnerId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) throw new Error('You must be signed in to manage site photos.');
  return uid;
}

export async function pickAndCompressSiteImage(
  source: 'camera' | 'gallery'
): Promise<PreparedSiteImage | null> {
  let ImagePicker: typeof import('expo-image-picker');
  let ImageManipulator: typeof import('expo-image-manipulator');
  try {
    ImagePicker = await import('expo-image-picker');
    ImageManipulator = await import('expo-image-manipulator');
  } catch {
    throw new Error(
      'Camera and gallery picker require rebuilding the Android/iOS development build with expo-image-picker and expo-image-manipulator.'
    );
  }

  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to take a site photo.');
    }
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to choose a site photo.');
    }
  }

  const pickerOptions = {
    mediaTypes: ['images'] as ('images')[],
    allowsEditing: true,
    aspect: [16, 9] as [number, number],
    quality: 0.9,
    exif: false,
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(pickerOptions)
      : await ImagePicker.launchImageLibraryAsync(pickerOptions);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  if (asset.mimeType && !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(asset.mimeType.toLowerCase())) {
    throw new Error('Unsupported image format. Please choose a JPEG, PNG, or WebP image.');
  }

  const origW = asset.width || MAX_DIMENSION;
  const origH = asset.height || MAX_DIMENSION;
  const actions: import('expo-image-manipulator').Action[] = [];

  if (origW > MAX_DIMENSION || origH > MAX_DIMENSION) {
    if (origW >= origH) {
      actions.push({ resize: { width: MAX_DIMENSION } });
    } else {
      actions.push({ resize: { height: MAX_DIMENSION } });
    }
  }

  // Re-encoding to JPEG strips EXIF/GPS metadata and normalizes orientation
  const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
    compress: JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
  });

  const resp = await fetch(manipulated.uri);
  const buffer = await resp.arrayBuffer();
  const sizeBytes = buffer.byteLength;

  if (sizeBytes === 0) {
    throw new Error('Selected image file is empty.');
  }
  if (sizeBytes > MAX_UPLOAD_BYTES) {
    throw new Error('Image is still too large after compression (max 2 MB). Please choose another photo.');
  }

  return {
    uri: manipulated.uri,
    width: manipulated.width,
    height: manipulated.height,
    sizeBytes,
  };
}

export async function uploadAndAttachSiteCoverImage(
  siteId: string,
  localUri: string,
  previousPath?: string | null
): Promise<string> {
  if (!networkStatus.getNetworkState().isConnected) {
    throw new Error('You are offline. Connect to the internet to upload the site photo.');
  }

  if (inFlightUploads.has(siteId)) {
    throw new Error('An upload is already in progress for this site.');
  }

  inFlightUploads.add(siteId);
  let uploadedPath: string | null = null;

  try {
    const ownerId = await resolveOwnerId();

    // Verify site ownership and read authoritative existing path before uploading
    const { data: existingSite, error: siteLookupError } = await supabase
      .from('sites')
      .select('id, owner_id, cover_image_path')
      .eq('id', siteId)
      .eq('owner_id', ownerId)
      .maybeSingle();

    if (siteLookupError) {
      throw new Error(siteLookupError.message || 'Failed to verify site ownership.');
    }
    if (!existingSite) {
      throw new Error('Site not found or you do not have permission to update it.');
    }

    const authoritativePreviousPath = existingSite.cover_image_path ?? previousPath ?? null;

    const uniqueId = generateUUID();
    const storagePath = `${ownerId}/${siteId}/${uniqueId}.jpg`;

    const response = await fetch(localUri);
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_UPLOAD_BYTES) {
      throw new Error('Image exceeds the 2 MB upload limit.');
    }

    const { error: uploadError } = await supabase.storage
      .from(SITE_IMAGES_BUCKET)
      .upload(storagePath, arrayBuffer, {
        contentType: 'image/jpeg',
        upsert: false,
      });

    if (uploadError) {
      throw new Error(uploadError.message || 'Failed to upload site image.');
    }
    uploadedPath = storagePath;

    // Update DB reference scoped to authenticated owner
    const { error: dbError } = await supabase
      .from('sites')
      .update({
        cover_image_path: storagePath,
        updated_at: new Date().toISOString(),
      })
      .eq('id', siteId)
      .eq('owner_id', ownerId);

    if (dbError) {
      // Clean up newly uploaded orphan object; existing image remains intact
      await deleteStorageObjectSafely(storagePath, ownerId, siteId);
      throw new Error(dbError.message || 'Failed to save site photo reference.');
    }

    // Delete previous image only after DB reference succeeds and ownership is verified
    if (authoritativePreviousPath && authoritativePreviousPath !== storagePath) {
      signedUrlCache.delete(authoritativePreviousPath);
      await persistSignedUrlCache(ownerId).catch(() => {});
      await deleteStorageObjectSafely(authoritativePreviousPath, ownerId, siteId);
    }

    // Best-effort flush of any previously queued storage deletions for this user
    void flushPendingSiteImageDeletions(ownerId).catch(() => {});

    // Pre-warm signed URL cache for immediate UI refresh
    await getSiteCoverImageUrl(storagePath, true).catch(() => null);
    dataSync.notify({ entity: 'sites', action: 'invalidate' });

    return storagePath;
  } finally {
    inFlightUploads.delete(siteId);
    if (!uploadedPath) {
      // no-op
    }
  }
}

export async function removeSiteCoverImage(siteId: string, currentPath?: string | null): Promise<void> {
  if (!networkStatus.getNetworkState().isConnected) {
    throw new Error('You are offline. Connect to the internet to remove the site photo.');
  }

  const ownerId = await resolveOwnerId();

  // Read authoritative cover_image_path for this owned site
  const { data: existingSite, error: siteLookupError } = await supabase
    .from('sites')
    .select('id, owner_id, cover_image_path')
    .eq('id', siteId)
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (siteLookupError) {
    throw new Error(siteLookupError.message || 'Failed to verify site ownership.');
  }
  if (!existingSite) {
    throw new Error('Site not found or you do not have permission to update it.');
  }

  const targetPath = existingSite.cover_image_path ?? currentPath ?? null;

  const { error: dbError } = await supabase
    .from('sites')
    .update({
      cover_image_path: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', siteId)
    .eq('owner_id', ownerId);

  if (dbError) {
    throw new Error(dbError.message || 'Failed to clear site photo.');
  }

  if (targetPath) {
    signedUrlCache.delete(targetPath);
    await persistSignedUrlCache(ownerId).catch(() => {});
    await deleteStorageObjectSafely(targetPath, ownerId, siteId);
  }

  void flushPendingSiteImageDeletions(ownerId).catch(() => {});

  dataSync.notify({ entity: 'sites', action: 'invalidate' });
}

export async function getSiteCoverImageUrl(
  coverImagePath?: string | null,
  forceRefresh = false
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

export function clearCachedSignedUrl(coverImagePath?: string | null): void {
  if (coverImagePath) {
    signedUrlCache.delete(coverImagePath);
  }
}

export function clearAllCachedSignedUrls(): void {
  signedUrlCache.clear();
  hydratedUserId = null;
}
