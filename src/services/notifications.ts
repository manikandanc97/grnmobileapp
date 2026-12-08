import { supabase } from '@/lib/supabase';
import { Database, NotificationRow } from '@/types/database';
import { formatDatabaseError } from './sites';
import { dataSync } from '@/lib/dataSync';
import { offlineQueue, generateUUID } from './offlineQueue';
import { networkStatus } from './networkStatus';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const locallyCreatedNotificationIds = new Set<string>();
const MAX_LOCAL_NOTIFICATION_IDS = 200;

export function markNotificationLocallyCreated(id: string): void {
  if (!id) return;
  if (locallyCreatedNotificationIds.size >= MAX_LOCAL_NOTIFICATION_IDS) {
    const first = locallyCreatedNotificationIds.values().next().value;
    if (first) locallyCreatedNotificationIds.delete(first);
  }
  locallyCreatedNotificationIds.add(id);
}

export function isLocallyCreatedNotification(id: string): boolean {
  return Boolean(id && locallyCreatedNotificationIds.has(id));
}

export function clearLocallyCreatedNotifications(): void {
  locallyCreatedNotificationIds.clear();
}

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

async function resolveVerifiedUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    return isValidUuid(uid) ? uid.trim() : null;
  } catch {
    return null;
  }
}

export type NotificationType = 'material' | 'attendance' | 'expense' | 'system' | 'progress';

export type NotificationInsert = Database['public']['Tables']['notifications']['Insert'];
export type NotificationUpdate = Database['public']['Tables']['notifications']['Update'];

export interface NotificationItem extends NotificationRow {
  site_name?: string;
}

export interface CreateNotificationParams {
  title: string;
  message: string;
  type: NotificationType;
  site_id?: string | null;
  user_id?: string | null;
}

const NOTIFICATION_COLUMNS = 'id, user_id, site_id, title, message, type, read, created_at, sites(name)';

export interface NotificationsPageResult {
  items: NotificationItem[];
  nextCursor: { createdAt: string; id: string } | null;
  hasMore: boolean;
}

/**
 * Fetch cursor-paginated notifications, newest first with deterministic ID tie-breaker.
 */
export async function getNotificationsPage(params?: {
  cursorCreatedAt?: string;
  cursorId?: string;
  limit?: number;
}): Promise<NotificationsPageResult> {
  const pageSize = Math.max(1, Math.min(params?.limit ?? 30, 100));
  let query = supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (params?.cursorCreatedAt && params?.cursorId) {
    query = query.or(
      `created_at.lt.${params.cursorCreatedAt},and(created_at.eq.${params.cursorCreatedAt},id.lt.${params.cursorId})`,
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch notifications.'));
  }

  const rows = (data || []).map((row: any) => ({
    id: row.id,
    user_id: row.user_id,
    site_id: row.site_id,
    title: row.title,
    message: row.message,
    type: row.type as NotificationType,
    read: row.read,
    created_at: row.created_at,
    site_name: Array.isArray(row.sites) ? row.sites[0]?.name : row.sites?.name,
  })) as NotificationItem[];

  const hasMore = rows.length > pageSize;
  const items = hasMore ? rows.slice(0, pageSize) : rows;
  const last = items[items.length - 1];
  return {
    items,
    hasMore,
    nextCursor: hasMore && last ? { createdAt: last.created_at, id: last.id } : null,
  };
}

/**
 * Fetch notifications from Supabase, newest first.
 */
export async function getNotifications(limit: number = 50): Promise<NotificationItem[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to fetch notifications.'));
  }

  return (data || []).map((row: any) => ({
    id: row.id,
    user_id: row.user_id,
    site_id: row.site_id,
    title: row.title,
    message: row.message,
    type: row.type as NotificationType,
    read: row.read,
    created_at: row.created_at,
    site_name: Array.isArray(row.sites) ? row.sites[0]?.name : row.sites?.name,
  }));
}

/**
 * Fetch total unread notifications count.
 */
export async function getUnreadNotificationsCount(): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('read', false);

  if (error) {
    console.warn('[notifications] Failed to fetch unread count:', error.message);
    return 0;
  }

  return count || 0;
}

/**
 * Mark a single notification as read.
 */
export async function markNotificationAsRead(id: string): Promise<NotificationRow> {
  const { data, error } = await supabase
    .from('notifications')
    .update({ read: true })
    .eq('id', id)
    .select()
    .single();

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to mark notification as read.'));
  }

  dataSync.notify({ entity: 'notifications', action: 'update', payload: data });
  return data;
}

/**
 * Mark all unread notifications as read.
 */
export async function markAllNotificationsAsRead(): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ read: true })
    .eq('read', false);

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to mark all notifications as read.'));
  }

  dataSync.notify({ entity: 'notifications', action: 'invalidate' });
}

/**
 * Delete a notification by ID.
 */
export async function deleteNotification(id: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(formatDatabaseError(error, 'Failed to delete notification.'));
  }

  dataSync.notify({ entity: 'notifications', action: 'delete', payload: { id } });
}

/**
 * Create a new notification.
 * Dispatches via Supabase and immediately alerts via dataSync.
 */
export async function createNotification(
  params: CreateNotificationParams
): Promise<NotificationRow | null> {
  try {
    const verifiedUserId = await resolveVerifiedUserId();
    if (!verifiedUserId) {
      return null;
    }

    if (params.user_id !== undefined && params.user_id !== null) {
      if (!isValidUuid(params.user_id) || params.user_id.trim().toLowerCase() !== verifiedUserId.toLowerCase()) {
        return null;
      }
    }

    const cleanTitle = params.title.trim();
    const cleanMessage = params.message.trim();
    const cleanSiteId = params.site_id || null;

    if (!networkStatus.getNetworkState().isConnected) {
      const offlineId = generateUUID();
      const offlineRow: NotificationRow = {
        id: offlineId,
        title: cleanTitle,
        message: cleanMessage,
        type: params.type,
        site_id: cleanSiteId,
        user_id: verifiedUserId,
        read: false,
        created_at: new Date().toISOString(),
      };
      await offlineQueue.enqueue({
        owner_id: verifiedUserId,
        entity_type: 'notifications',
        entity_id: offlineId,
        operation_type: 'create',
        parent_id: cleanSiteId || undefined,
        payload: {
          title: cleanTitle,
          message: cleanMessage,
          type: params.type,
          site_id: cleanSiteId,
          user_id: verifiedUserId,
          read: false,
        },
      });
      markNotificationLocallyCreated(offlineRow.id);
      dataSync.notify({ entity: 'notifications', action: 'create', payload: offlineRow, suppressBanner: true });
      return offlineRow;
    }

    const notificationId = generateUUID();
    const payload: NotificationInsert & { id: string } = {
      id: notificationId,
      title: cleanTitle,
      message: cleanMessage,
      type: params.type,
      site_id: cleanSiteId,
      user_id: verifiedUserId,
      read: false,
    };

    // Register ID before the network insert so a Realtime INSERT arriving before
    // the HTTP response resolves does not trigger a duplicate NotificationBanner.
    markNotificationLocallyCreated(notificationId);

    const { data, error } = await supabase
      .from('notifications')
      .insert(payload)
      .select()
      .single();

    if (error) {
      console.warn('[notifications] Failed to insert notification in Supabase:', error.message);
      const isNetwork =
        error.message?.includes('Network request failed') ||
        error.message?.includes('Failed to fetch') ||
        error.message?.includes('timeout');

      if (!isNetwork) {
        return null;
      }

      const offlineId = notificationId;
      const offlineRow: NotificationRow = {
        id: offlineId,
        title: cleanTitle,
        message: cleanMessage,
        type: params.type,
        site_id: cleanSiteId,
        user_id: verifiedUserId,
        read: false,
        created_at: new Date().toISOString(),
      };
      await offlineQueue.enqueue({
        owner_id: verifiedUserId,
        entity_type: 'notifications',
        entity_id: offlineId,
        operation_type: 'create',
        parent_id: cleanSiteId || undefined,
        payload: {
          title: cleanTitle,
          message: cleanMessage,
          type: params.type,
          site_id: cleanSiteId,
          user_id: verifiedUserId,
          read: false,
        },
      });
      markNotificationLocallyCreated(offlineRow.id);
      dataSync.notify({ entity: 'notifications', action: 'create', payload: offlineRow, suppressBanner: true });
      return offlineRow;
    }

    markNotificationLocallyCreated(data.id);
    dataSync.notify({ entity: 'notifications', action: 'create', payload: data, suppressBanner: true });
    return data;
  } catch (err) {
    console.warn('[notifications] Exception while creating notification:', err);
    return null;
  }
}
