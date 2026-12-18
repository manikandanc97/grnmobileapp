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
  getNotificationsPage,
  getUnreadNotificationsCount,
  markNotificationAsRead as apiMarkAsRead,
  markAllNotificationsAsRead as apiMarkAllAsRead,
  deleteNotification as apiDeleteNotification,
  createNotification as apiCreateNotification,
  isLocallyCreatedNotification,
  clearLocallyCreatedNotifications,
} from '@/services/notifications';
import { dataSync } from '@/lib/dataSync';
import { toast } from '@/lib/toast';
import { useAuth } from '@/providers/AuthProvider';

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  refreshing: boolean;
  activeBanner: NotificationItem | null;
  dismissBanner: () => void;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  refetch: () => Promise<void>;
  loadMore: () => Promise<void>;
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
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [activeBanner, setActiveBanner] = useState<NotificationItem | null>(null);

  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);
  const activeUserIdRef = useRef<string | undefined>(currentUserId);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const nextCursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const isFetchingMoreRef = useRef(false);
  const hasMoreRef = useRef(false);
  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);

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

  const upsertIncomingNotification = useCallback((row: NotificationItem, options?: { suppressBanner?: boolean }) => {
    const isDuplicate = seenNotificationIdsRef.current.has(row.id);
    seenNotificationIdsRef.current.add(row.id);

    setNotifications((prev) => {
      if (prev.some((n) => n.id === row.id)) {
        return prev.map((n) => (n.id === row.id ? { ...n, ...row } : n));
      }
      return [row, ...prev];
    });

    if (!isDuplicate) {
      if (!row.read) {
        setUnreadCount((prev) => prev + 1);
      }
      if (
        !options?.suppressBanner &&
        !isLocallyCreatedNotification(row.id) &&
        !(dataSync as any).isLocalNotification?.(row.id)
      ) {
        triggerBanner(row);
      }
    }
  }, [triggerBanner]);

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
        const page = await getNotificationsPage({ limit: 20 });
        const items = page.items;

        // Discard stale responses if user changed or a newer request started
        if (
          requestIdRef.current !== myRequestId ||
          activeUserIdRef.current !== targetUserId
        ) {
          return;
        }

        const scopedItems = items.filter((item) => item.user_id === targetUserId);
        // Only query exact count if there are more pages; otherwise we already have all rows.
        const count = page.hasMore
          ? await getUnreadNotificationsCount()
          : scopedItems.filter((item) => !item.read).length;

        if (
          requestIdRef.current !== myRequestId ||
          activeUserIdRef.current !== targetUserId
        ) {
          return;
        }

        nextCursorRef.current = page.nextCursor;
        setHasMore(page.hasMore);
        seenNotificationIdsRef.current = new Set(scopedItems.map((item) => item.id));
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

    seenNotificationIdsRef.current.clear();
    clearLocallyCreatedNotifications();
    (dataSync as any).clearLocalNotifications?.();
    toast.reset();
    nextCursorRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHasMore(false);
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
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (!cancelled && activeUserIdRef.current === currentUserId) {
        void loadNotifications(false, currentUserId);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [currentUserId, loadNotifications]);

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
                setNotifications((prev) => {
                  const existing = prev.find((n) => n.id === row.id);
                  const next = prev.map((n) => (n.id === row.id ? { ...n, ...row } : n));
                  if (!hasMoreRef.current) {
                    setUnreadCount(next.filter((n) => !n.read).length);
                  } else if (existing && existing.read !== row.read) {
                    setUnreadCount((c) => Math.max(0, c + (row.read ? -1 : 1)));
                  }
                  return next;
                });
              }
            } else if (eventType === 'DELETE') {
              const id = oldRecord?.id;
              if (id) {
                setNotifications((prev) => {
                  const existing = prev.find((n) => n.id === id);
                  const next = prev.filter((n) => n.id !== id);
                  if (!hasMoreRef.current) {
                    setUnreadCount(next.filter((n) => !n.read).length);
                  } else if (existing && !existing.read) {
                    setUnreadCount((c) => Math.max(0, c - 1));
                  }
                  return next;
                });
              }
            }
          }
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
  }, [currentUserId, upsertIncomingNotification]);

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
        setNotifications((prev) => {
          const existing = prev.find((n) => n.id === item.id);
          const next = prev.map((n) => (n.id === item.id ? { ...n, ...item } : n));
          if (!hasMoreRef.current) {
            setUnreadCount(next.filter((n) => !n.read).length);
          } else if (existing && existing.read !== item.read) {
            setUnreadCount((c) => Math.max(0, c + (item.read ? -1 : 1)));
          }
          return next;
        });
      } else if (event.action === 'delete') {
        const { id } = event.payload as { id: string };
        setNotifications((prev) => {
          const existing = prev.find((n) => n.id === id);
          const next = prev.filter((n) => n.id !== id);
          if (!hasMoreRef.current) {
            setUnreadCount(next.filter((n) => !n.read).length);
          } else if (existing && !existing.read) {
            setUnreadCount((c) => Math.max(0, c - 1));
          }
          return next;
        });
      } else if (event.action === 'invalidate') {
        void loadNotifications(true, currentUserId);
      }
    });

    return unsubscribe;
  }, [currentUserId, upsertIncomingNotification, loadNotifications]);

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

  const loadMore = useCallback(async () => {
    const targetUserId = currentUserId;
    if (!targetUserId || !hasMore || isFetchingMoreRef.current || !nextCursorRef.current) return;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await getNotificationsPage({
        cursorCreatedAt: nextCursorRef.current.createdAt,
        cursorId: nextCursorRef.current.id,
        limit: 20,
      });
      if (activeUserIdRef.current !== targetUserId) return;
      nextCursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      const scopedItems = page.items.filter((item) => item.user_id === targetUserId);
      setNotifications((prev) => {
        const seen = new Set(prev.map((n) => n.id));
        const next = scopedItems.filter((n) => !seen.has(n.id));
        for (const n of next) seenNotificationIdsRef.current.add(n.id);
        return [...prev, ...next];
      });
    } catch {
      // Non-fatal pagination error
    } finally {
      setLoadingMore(false);
      isFetchingMoreRef.current = false;
    }
  }, [currentUserId, hasMore]);

  const contextValue = useMemo<NotificationContextType>(
    () => ({
      notifications: isOwnerAligned ? notifications : [],
      unreadCount: isOwnerAligned ? unreadCount : 0,
      loading,
      loadingMore,
      hasMore,
      refreshing,
      activeBanner: isOwnerAligned ? activeBanner : null,
      dismissBanner,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      refetch,
      loadMore,
      sendNotification,
    }),
    [
      isOwnerAligned,
      notifications,
      unreadCount,
      loading,
      loadingMore,
      hasMore,
      refreshing,
      activeBanner,
      dismissBanner,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      refetch,
      loadMore,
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
