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
import {
  applyNotificationDelete,
  applyNotificationUpdate,
  mergeNotificationItem,
} from '@/providers/notifications/notificationStateHelpers';
import { useNotificationBanner } from '@/providers/notifications/useNotificationBanner';
import { useNotificationSubscriptions } from '@/providers/notifications/useNotificationSubscriptions';
import { onStartupContentReady } from '@/lib/startupReadiness';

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
  const [subscriptionsReady, setSubscriptionsReady] = useState<boolean>(false);

  const { activeBanner, triggerBanner, dismissBanner, resetBanner } = useNotificationBanner();

  const requestIdRef = useRef(0);
  const activeUserIdRef = useRef<string | undefined>(currentUserId);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const nextCursorRef = useRef<{ createdAt: string; id: string } | null>(null);
  const isFetchingMoreRef = useRef(false);
  const hasMoreRef = useRef(false);
  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);

  const upsertIncomingNotification = useCallback(
    (row: NotificationItem, options?: { suppressBanner?: boolean }) => {
      const isDuplicate = seenNotificationIdsRef.current.has(row.id);
      seenNotificationIdsRef.current.add(row.id);

      setNotifications((prev) => mergeNotificationItem(prev, row));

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
    },
    [triggerBanner],
  );

  const handleUpdateNotification = useCallback((row: NotificationItem) => {
    setNotifications((prev) =>
      applyNotificationUpdate(prev, row, hasMoreRef.current, setUnreadCount),
    );
  }, []);

  const handleDeleteNotification = useCallback((id: string) => {
    setNotifications((prev) =>
      applyNotificationDelete(prev, id, hasMoreRef.current, setUnreadCount),
    );
  }, []);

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

        if (
          requestIdRef.current !== myRequestId ||
          activeUserIdRef.current !== targetUserId
        ) {
          return;
        }

        const scopedItems = items.filter((item) => item.user_id === targetUserId);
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
    [currentUserId],
  );

  // Immediately clear previous-account state and reload when authenticated user changes or signs out
  useEffect(() => {
    activeUserIdRef.current = currentUserId;
    requestIdRef.current += 1;

    resetBanner();
    seenNotificationIdsRef.current.clear();
    clearLocallyCreatedNotifications();
    (dataSync as any).clearLocalNotifications?.();
    toast.reset();
    nextCursorRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHasMore(false);
    setNotifications([]);
    setUnreadCount(0);
    setStateUserId(currentUserId);
    setRefreshing(false);

    if (!currentUserId) {
      setLoading(false);
      setSubscriptionsReady(false);
      return;
    }

    setLoading(true);
    setSubscriptionsReady(false);
    const cancelDeferred = onStartupContentReady(() => {
      if (activeUserIdRef.current === currentUserId) {
        setSubscriptionsReady(true);
        void loadNotifications(false, currentUserId);
      }
    });
    return cancelDeferred;
  }, [currentUserId, loadNotifications, resetBanner]);

  useNotificationSubscriptions({
    currentUserId: subscriptionsReady ? currentUserId : undefined,
    activeUserIdRef,
    upsertIncomingNotification,
    handleUpdateNotification,
    handleDeleteNotification,
    loadNotifications,
  });

  const markAsRead = useCallback(
    async (id: string) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));

      try {
        await apiMarkAsRead(id);
      } catch (err) {
        console.warn('[NotificationProvider] Failed to mark as read:', err);
        loadNotifications(true);
      }
    },
    [loadNotifications],
  );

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

  const deleteNotification = useCallback(
    async (id: string) => {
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
    },
    [notifications, loadNotifications],
  );

  const refetch = useCallback(async () => {
    await loadNotifications(true);
  }, [loadNotifications]);

  const sendNotification = useCallback(async (params: CreateNotificationParams) => {
    await apiCreateNotification(params);
  }, []);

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
