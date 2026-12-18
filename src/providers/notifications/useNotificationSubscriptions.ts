import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { dataSync } from '@/lib/dataSync';
import type { NotificationItem } from '@/services/notifications';

interface UseNotificationSubscriptionsParams {
  currentUserId: string | undefined;
  activeUserIdRef: { current: string | undefined };
  upsertIncomingNotification: (
    row: NotificationItem,
    options?: { suppressBanner?: boolean },
  ) => void;
  handleUpdateNotification: (row: NotificationItem) => void;
  handleDeleteNotification: (id: string) => void;
  loadNotifications: (isRefresh?: boolean, targetUserId?: string) => Promise<void>;
}

export function useNotificationSubscriptions({
  currentUserId,
  activeUserIdRef,
  upsertIncomingNotification,
  handleUpdateNotification,
  handleDeleteNotification,
  loadNotifications,
}: UseNotificationSubscriptionsParams) {
  // Realtime Supabase Channel Subscription (strictly isolated to currentUserId)
  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const rafId = requestAnimationFrame(() => {
      if (cancelled || activeUserIdRef.current !== currentUserId) return;
      channel = supabase
        .channel(`public:notifications:${currentUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'notifications',
            filter: `user_id=eq.${currentUserId}`,
          },
          (payload: any) => {
            if (activeUserIdRef.current !== currentUserId) return;
            const { eventType, new: newRecord, old: oldRecord } = payload;

            if (eventType === 'INSERT') {
              const row = newRecord as NotificationItem;
              if (row.user_id === currentUserId) {
                upsertIncomingNotification(row);
              }
            } else if (eventType === 'UPDATE') {
              const row = newRecord as NotificationItem;
              if (row.user_id === currentUserId) {
                handleUpdateNotification(row);
              }
            } else if (eventType === 'DELETE') {
              const id = oldRecord?.id;
              if (id) {
                handleDeleteNotification(id);
              }
            }
          },
        )
        .subscribe();
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [
    currentUserId,
    activeUserIdRef,
    upsertIncomingNotification,
    handleUpdateNotification,
    handleDeleteNotification,
  ]);

  // In-app DataSync Event Bus Subscription (client-side zero-latency fallback)
  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    const unsubscribe = dataSync.subscribe('notifications', (event) => {
      if (activeUserIdRef.current !== currentUserId) return;

      if (event.action === 'create') {
        const item = event.payload as NotificationItem;
        if (item.user_id && item.user_id !== currentUserId) return;
        upsertIncomingNotification(item, { suppressBanner: event.suppressBanner });
      } else if (event.action === 'update') {
        const item = event.payload as NotificationItem;
        if (item.user_id && item.user_id !== currentUserId) return;
        handleUpdateNotification(item);
      } else if (event.action === 'delete') {
        const { id } = event.payload as { id: string };
        handleDeleteNotification(id);
      } else if (event.action === 'invalidate') {
        void loadNotifications(true, currentUserId);
      }
    });

    return unsubscribe;
  }, [
    currentUserId,
    activeUserIdRef,
    upsertIncomingNotification,
    handleUpdateNotification,
    handleDeleteNotification,
    loadNotifications,
  ]);
}
