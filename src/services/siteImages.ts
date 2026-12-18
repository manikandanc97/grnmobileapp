import { supabase } from '@/lib/supabase';
import { generateUUID } from '@/services/offlineQueue';
import { networkStatus } from '@/services/networkStatus';
import { dataSync } from '@/lib/dataSync';
import { offlineStorage } from '@/services/offlineStorage';
import {
  SITE_IMAGES_BUCKET,
  clearAllCachedSignedUrls,
  getCachedSiteCoverImageUrl,
  getSiteCoverImageUrl,
  invalidateCachedSignedUrl,
  persistSignedUrlCache,
} from './siteImageCache';
import {
  MAX_SITE_IMAGE_UPLOAD_BYTES,
  pickAndCompressSiteImage,
  type PreparedSiteImage,
} from './siteImagePicker';

export {
  SITE_IMAGES_BUCKET,
  clearAllCachedSignedUrls,
  getCachedSiteCoverImageUrl,
  getSiteCoverImageUrl,
  invalidateCachedSignedUrl,
  pickAndCompressSiteImage,
};
export type { PreparedSiteImage };

const inFlightUploads = new Set<string>();
const PENDING_IMAGE_DELETES_KEY = 'site_image_pending_deletes';
const MAX_PENDING_DELETE_ATTEMPTS = 10;

export interface PendingSiteImageDelete {
  path: string;
  siteId: string;
  queuedAt: string;
  attempts: number;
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

async function resolveOwnerId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) throw new Error('You must be signed in to manage site photos.');
  return uid;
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

export async function uploadAndAttachSiteCoverImage(
  siteId: string,
  localUri: string,
  previousPath?: string | null,
): Promise<string> {
  if (!networkStatus.getNetworkState().isConnected) {
    throw new Error('You are offline. Connect to the internet to upload the site photo.');
  }

  if (inFlightUploads.has(siteId)) {
    throw new Error('An upload is already in progress for this site.');
  }

  inFlightUploads.add(siteId);

  try {
    const ownerId = await resolveOwnerId();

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
    if (arrayBuffer.byteLength > MAX_SITE_IMAGE_UPLOAD_BYTES) {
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

    const { error: dbError } = await supabase
      .from('sites')
      .update({
        cover_image_path: storagePath,
        updated_at: new Date().toISOString(),
      })
      .eq('id', siteId)
      .eq('owner_id', ownerId);

    if (dbError) {
      await deleteStorageObjectSafely(storagePath, ownerId, siteId);
      throw new Error(dbError.message || 'Failed to save site photo reference.');
    }

    if (authoritativePreviousPath && authoritativePreviousPath !== storagePath) {
      invalidateCachedSignedUrl(authoritativePreviousPath);
      await persistSignedUrlCache(ownerId).catch(() => {});
      await deleteStorageObjectSafely(authoritativePreviousPath, ownerId, siteId);
    }

    void flushPendingSiteImageDeletions(ownerId).catch(() => {});
    await getSiteCoverImageUrl(storagePath, true).catch(() => null);
    dataSync.notify({ entity: 'sites', action: 'invalidate' });

    return storagePath;
  } finally {
    inFlightUploads.delete(siteId);
  }
}

export async function removeSiteCoverImage(
  siteId: string,
  currentPath?: string | null,
): Promise<void> {
  if (!networkStatus.getNetworkState().isConnected) {
    throw new Error('You are offline. Connect to the internet to remove the site photo.');
  }

  const ownerId = await resolveOwnerId();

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
    invalidateCachedSignedUrl(targetPath);
    await persistSignedUrlCache(ownerId).catch(() => {});
    await deleteStorageObjectSafely(targetPath, ownerId, siteId);
  }

  void flushPendingSiteImageDeletions(ownerId).catch(() => {});
  dataSync.notify({ entity: 'sites', action: 'invalidate' });
}
