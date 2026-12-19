import { UiStyles } from '@/constants/uiStyles';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  RefreshControl,
} from 'react-native';
import {
  Bell,
  Box,
  Users,
  IndianRupee,
  CheckCircle2,
  Trash2,
  Activity,
} from 'lucide-react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatRelativeTime } from '@/lib/dateUtils';
import { useRouter } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';

import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { AppTabs } from '@/components/ui/AppTabs';
import { AppButton } from '@/components/ui/Button';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { NotificationsSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Colors, LayoutTokens, Spacing, Typography, Radius, Shadows, IconSizes, TouchTargets } from '@/constants/theme';
import { useNotifications } from '@/hooks/useNotifications';
import { NotificationType, NotificationItem } from '@/services/notifications';

type FilterType = 'all' | 'unread' | 'material' | 'expense' | 'attendance';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default function NotificationsScreen() {
  const router = useRouter();

  const {
    notifications,
    unreadCount,
    loading,
    loadingMore,
    hasMore,
    refreshing,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    refetch,
    loadMore,
  } = useNotifications();

  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [notificationToDelete, setNotificationToDelete] = useState<NotificationItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleConfirmDelete = async () => {
    if (!notificationToDelete || deletingRef.current || isDeleting) return;
    deletingRef.current = true;
    setIsDeleting(true);
    try {
      await deleteNotification(notificationToDelete.id);
      if (mountedRef.current) {
        setNotificationToDelete(null);
      }
    } finally {
      deletingRef.current = false;
      if (mountedRef.current) {
        setIsDeleting(false);
      }
    }
  };

  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      if (activeFilter === 'unread') return !item.read;
      if (activeFilter === 'material') return item.type === 'material';
      if (activeFilter === 'expense') return item.type === 'expense';
      if (activeFilter === 'attendance') return item.type === 'attendance';
      return true;
    });
  }, [notifications, activeFilter]);

  const handleNotificationPress = (notification: NotificationItem) => {
    if (!notification.read) {
      markAsRead(notification.id);
    }
    const siteId =
      typeof notification.site_id === 'string' && UUID_REGEX.test(notification.site_id.trim())
        ? notification.site_id.trim()
        : '';

    switch (notification.type) {
      case 'material':
        safePush(
          router,
          siteId ? { pathname: '/(app)/materials', params: { siteId } } : '/(app)/materials',
        );
        break;
      case 'expense':
        safePush(
          router,
          siteId ? { pathname: '/(app)/expenses', params: { siteId } } : '/(app)/expenses',
        );
        break;
      case 'attendance':
        safePush(
          router,
          siteId
            ? { pathname: '/(app)/sites/[id]', params: { id: siteId, tab: 'labor' } }
            : '/(app)/(tabs)/sites',
        );
        break;
      case 'progress':
      case 'system':
        if (siteId) {
          safePush(router, { pathname: '/(app)/sites/[id]', params: { id: siteId } });
        }
        break;
    }
  };


  const getIcon = (type: NotificationType) => {
    switch (type) {
      case 'material':
        return <Box size={IconSizes.sm} color={Colors.light.warning} />;
      case 'attendance':
        return <Users size={IconSizes.sm} color={Colors.light.success} />;
      case 'expense':
        return <IndianRupee size={IconSizes.sm} color={Colors.light.primary} />;
      case 'progress':
        return <Activity size={IconSizes.sm} color={Colors.light.info} />;
      default:
        return <Bell size={IconSizes.sm} color={Colors.light.info} />;
    }
  };

  const getIconBg = (type: NotificationType) => {
    switch (type) {
      case 'material':
        return Colors.light.warningBg;
      case 'attendance':
        return Colors.light.successBg;
      case 'expense':
        return Colors.light.primaryBg;
      default:
        return Colors.light.infoBg;
    }
  };

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Notifications"
        showBack
        actionButton={
          unreadCount > 0 ? (
            <AppButton
              title="Mark all read"
              variant="text"
              size="compact"
              onPress={markAllAsRead}
              icon={<CheckCircle2 size={IconSizes.sm} color={Colors.light.brand} />}
              accessibilityLabel="Mark all as read"
            />
          ) : undefined
        }
      />

      {/* Filter Tabs */}
      <AppTabs
        tabs={[
          { key: 'all', label: `All (${notifications.length})` },
          { key: 'unread', label: `Unread (${unreadCount})` },
          { key: 'expense', label: 'Expenses' },
          { key: 'material', label: 'Materials' },
          { key: 'attendance', label: 'Attendance' },
        ]}
        activeKey={activeFilter}
        onSelect={setActiveFilter}
        variant="scrollable"
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refetch}
            colors={[Colors.light.primary]}
            tintColor={Colors.light.primary}
          />
        }
      >
        {loading && notifications.length === 0 ? (
          <NotificationsSkeleton count={5} />
        ) : filteredNotifications.length === 0 ? (
          <EmptyState
            icon={<Bell size={48} color={Colors.light.textMuted} />}
            title={activeFilter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
            description={
              activeFilter === 'unread'
                ? 'You are all caught up! Any new updates will appear here in real-time.'
                : "We'll notify you automatically when new materials, expenses, or site updates are added."
            }
          />
        ) : (
          filteredNotifications.map((notification: NotificationItem) => (
            <Pressable
              key={notification.id}
              style={({ pressed }) => [
                styles.notificationCard,
                !notification.read && styles.notificationCardUnread,
                pressed && styles.notificationCardPressed,
              ]}
              onPress={() => handleNotificationPress(notification)}
            >
              {!notification.read && <View style={styles.unreadDot} />}

              <View
                style={[
                  styles.iconContainer,
                  { backgroundColor: getIconBg(notification.type) },
                ]}
              >
                {getIcon(notification.type)}
              </View>

              <View style={styles.contentContainer}>
                <View style={styles.contentHeader}>
                  <Text
                    style={[
                      styles.title,
                      !notification.read && styles.titleUnread,
                    ]}
                    numberOfLines={1}
                  >
                    {notification.title}
                  </Text>
                  <Text style={styles.time}>
                    {formatRelativeTime(notification.created_at)}
                  </Text>
                </View>

                <Text style={styles.message}>{notification.message}</Text>

                {Boolean(notification.site_name) && (
                  <View style={styles.siteBadge}>
                    <AppIcon name="sites" size="xs" tone="muted" />
                    <Text style={styles.siteBadgeText} numberOfLines={1} ellipsizeMode="tail">
                      {notification.site_name}
                    </Text>
                  </View>
                )}
              </View>

              <Pressable
                style={styles.deleteButton}
                onPress={(e) => {
                  e.stopPropagation();
                  setNotificationToDelete(notification);
                }}
                accessibilityRole="button"
                accessibilityLabel="Delete notification"
              >
                <Trash2 size={15} color={Colors.light.textMuted} />
              </Pressable>
            </Pressable>
          ))
        )}
        {hasMore && (
          <AppButton
            title={loadingMore ? 'Loading older notifications...' : 'Load Older Notifications'}
            variant="outline"
            loading={loadingMore}
            disabled={loadingMore}
            onPress={() => void loadMore()}
            accessibilityLabel="Load older notifications"
            style={{ marginVertical: Spacing.md }}
          />
        )}
      </ScrollView>

      <ConfirmDeleteDialog
        visible={Boolean(notificationToDelete)}
        title="Delete Notification?"
        message={
          notificationToDelete
            ? `Are you sure you want to delete "${notificationToDelete.title}"? This action cannot be undone.`
            : ''
        }
        confirmText="Delete"
        cancelText="Cancel"
        loading={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!isDeleting) setNotificationToDelete(null);
        }}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: LayoutTokens.screenHorizontal,
    paddingBottom: Spacing.xl,
  },
  notificationCard: {
    ...UiStyles.card,
    flexDirection: 'row',
    padding: Spacing.md,
    marginBottom: LayoutTokens.cardGap,
    ...Shadows.sm,
    position: 'relative',
    overflow: 'hidden',
    alignItems: 'flex-start',
  },
  notificationCardUnread: {
    backgroundColor: Colors.light.infoBg,
    borderColor: Colors.light.brandBg,
  },
  notificationCardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  unreadDot: {
    position: 'absolute',
    top: 16,
    left: 6,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.light.info,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
    marginLeft: 4,
  },
  contentContainer: {
    flex: 1,
    marginRight: 8,
  },
  contentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    ...Typography.body,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    flex: 1,
    marginRight: Spacing.sm,
  },
  titleUnread: {
    color: Colors.light.text,
    fontWeight: '700',
  },
  time: {
    ...Typography.caption,
    color: Colors.light.textMuted,
  },
  message: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    lineHeight: 19,
  },
  siteBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginTop: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: Colors.light.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  siteBadgeText: {
    ...Typography.caption,
    fontWeight: '400',
    color: Colors.light.textMuted,
    flexShrink: 1,
  },
  deleteButton: {
    minWidth: TouchTargets.min,
    minHeight: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -Spacing.sm,
    marginRight: -Spacing.sm,
    borderRadius: Radius.full,
    alignSelf: 'flex-start',
  },
});
