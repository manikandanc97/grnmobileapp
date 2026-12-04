import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  ReactNode,
} from 'react';
import { supabase } from '@/lib/supabase';
import {
  NotificationItem,
  CreateNotificationParams,
  getNotifications,
  getUnreadNotificationsCount,
  markNotificationAsRead as apiMarkAsRead,
  markAllNotificationsAsRead as apiMarkAllAsRead,
  deleteNotification as apiDeleteNotification,
  createNotification as apiCreateNotification,
} from '@/services/notifications';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  refreshing: boolean;
  activeBanner: NotificationItem | null;
  dismissBanner: () => void;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
  sendNotification: (params: CreateNotificationParams) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const currentUserId = session?.user?.id;

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [stateUserId, setStateUserId] = useState<string | undefined>(currentUserId);
  const [loading, setLoading] = useState<boolean>(Boolean(currentUserId));
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [activeBanner, setActiveBanner] = useState<NotificationItem | null>(null);

  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);
  const activeUserIdRef = useRef<string | undefined>(currentUserId);

  // Trigger temporary popup banner
  const triggerBanner = useCallback((item: NotificationItem) => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
    }
    setActiveBanner(item);
    bannerTimerRef.current = setTimeout(() => {
      setActiveBanner(null);
      bannerTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissBanner = useCallback(() => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    setActiveBanner(null);
  }, []);

  // Fetch notifications scoped to the current authenticated user
  const loadNotifications = useCallback(
    async (isRefresh = false, targetUserId: string | undefined = currentUserId) => {
      if (!targetUserId) {
        setNotifications([]);
        setUnreadCount(0);
        setStateUserId(undefined);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const myRequestId = ++requestIdRef.current;

      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const items = await getNotifications(50);

        // Discard stale responses if user changed or a newer request started
        if (
          requestIdRef.current !== myRequestId ||
          activeUserIdRef.current !== targetUserId
        ) {
          return;
        }

        const scopedItems = items.filter((item) => item.user_id === targetUserId);
        // Only query exact count if the 50-row page is full; otherwise we already have all rows.
        const count =
          items.length >= 50
            ? await getUnreadNotificationsCount()
            : scopedItems.filter((item) => !item.read).length;

        if (
          requestIdRef.current !== myRequestId ||
          activeUserIdRef.current !== targetUserId
        ) {
          return;
        }

        setNotifications(scopedItems);
        setUnreadCount(count);
        setStateUserId(targetUserId);
        dataSync.markClean('notifications');
      } catch (err) {
        if (
          requestIdRef.current === myRequestId &&
          activeUserIdRef.current === targetUserId
        ) {
          console.warn('[NotificationProvider] Failed to load notifications:', err);
        }
      } finally {
        if (
          requestIdRef.current === myRequestId &&
          activeUserIdRef.current === targetUserId
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [currentUserId]
  );

  // Immediately clear previous-account state and reload when authenticated user changes or signs out
  useEffect(() => {
    activeUserIdRef.current = currentUserId;
    requestIdRef.current += 1;

    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNotifications([]);
    setUnreadCount(0);
    setActiveBanner(null);
    setStateUserId(currentUserId);
    setRefreshing(false);

    if (!currentUserId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void loadNotifications(false, currentUserId);
  }, [currentUserId, loadNotifications]);

  // Realtime Supabase Channel Subscription (strictly isolated to currentUserId)
  useEffect(() => {
    if (!currentUserId) {
      return;
    }

    const channel = supabase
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
              setNotifications((prev) => {
                if (prev.some((n) => n.id === row.id)) return prev;
                return [row, ...prev];
              });
              setUnreadCount((prev) => (row.read ? prev : prev + 1));
              triggerBanner(row);
            }
          } else if (eventType === 'UPDATE') {
            const row = newRecord as NotificationItem;
            if (row.user_id === currentUserId) {
              setNotifications((prev) => {
                const next = prev.map((n) => (n.id === row.id ? { ...n, ...row } : n));
                setUnreadCount(next.filter((n) => !n.read).length);
                return next;
              });
            }
          } else if (eventType === 'DELETE') {
            const id = oldRecord?.id;
            if (id) {
              setNotifications((prev) => {
                const next = prev.filter((n) => n.id !== id);
                setUnreadCount(next.filter((n) => !n.read).length);
                return next;
              });
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId, triggerBanner]);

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
        setNotifications((prev) => {
          if (prev.some((n) => n.id === item.id)) return prev;
          return [item, ...prev];
        });
        setUnreadCount((prev) => (item.read ? prev : prev + 1));
        triggerBanner(item);
      } else if (event.action === 'update') {
        const item = event.payload as NotificationItem;
        if (item.user_id && item.user_id !== currentUserId) return;
        setNotifications((prev) => {
          const next = prev.map((n) => (n.id === item.id ? { ...n, ...item } : n));
          setUnreadCount(next.filter((n) => !n.read).length);
          return next;
        });
      } else if (event.action === 'delete') {
        const { id } = event.payload as { id: string };
        setNotifications((prev) => {
          const next = prev.filter((n) => n.id !== id);
          setUnreadCount(next.filter((n) => !n.read).length);
          return next;
        });
      } else if (event.action === 'invalidate') {
        void loadNotifications(true, currentUserId);
      }
    });

    return unsubscribe;
  }, [currentUserId, triggerBanner, loadNotifications]);

  // Mark single as read
  const markAsRead = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    try {
      await apiMarkAsRead(id);
    } catch (err) {
      console.warn('[NotificationProvider] Failed to mark as read:', err);
      // Rollback if needed
      loadNotifications(true);
    }
  }, [loadNotifications]);

  // Mark all as read
  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);

    try {
      await apiMarkAllAsRead();
    } catch (err) {
      console.warn('[NotificationProvider] Failed to mark all as read:', err);
      loadNotifications(true);
    }
  }, [loadNotifications]);

  // Delete notification
  const deleteNotification = useCallback(async (id: string) => {
    const target = notifications.find((n) => n.id === id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (target && !target.read) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }

    try {
      await apiDeleteNotification(id);
    } catch (err) {
      console.warn('[NotificationProvider] Failed to delete notification:', err);
      loadNotifications(true);
    }
  }, [notifications, loadNotifications]);

  // Refetch
  const refetch = useCallback(async () => {
    await loadNotifications(true);
  }, [loadNotifications]);

  // Send new notification
  const sendNotification = useCallback(
    async (params: CreateNotificationParams) => {
      await apiCreateNotification(params);
    },
    []
  );

  const isOwnerAligned = Boolean(currentUserId && stateUserId === currentUserId);

  const contextValue = useMemo<NotificationContextType>(
    () => ({
      notifications: isOwnerAligned ? notifications : [],
      unreadCount: isOwnerAligned ? unreadCount : 0,
      loading,
      refreshing,
      activeBanner: isOwnerAligned ? activeBanner : null,
      dismissBanner,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      refetch,
      sendNotification,
    }),
    [
      isOwnerAligned,
      notifications,
      unreadCount,
      loading,
      refreshing,
      activeBanner,
      dismissBanner,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      refetch,
      sendNotification,
    ],
  );

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
}
