import type { NotificationItem } from '@/services/notifications';

export function applyNotificationUpdate(
  prev: NotificationItem[],
  row: NotificationItem,
  hasMore: boolean,
  setUnreadCount: (updater: (c: number) => number) => void,
): NotificationItem[] {
  const existing = prev.find((n) => n.id === row.id);
  const next = prev.map((n) => (n.id === row.id ? { ...n, ...row } : n));
  if (!hasMore) {
    setUnreadCount(() => next.filter((n) => !n.read).length);
  } else if (existing && existing.read !== row.read) {
    setUnreadCount((c) => Math.max(0, c + (row.read ? -1 : 1)));
  }
  return next;
}

export function applyNotificationDelete(
  prev: NotificationItem[],
  id: string,
  hasMore: boolean,
  setUnreadCount: (updater: (c: number) => number) => void,
): NotificationItem[] {
  const existing = prev.find((n) => n.id === id);
  const next = prev.filter((n) => n.id !== id);
  if (!hasMore) {
    setUnreadCount(() => next.filter((n) => !n.read).length);
  } else if (existing && !existing.read) {
    setUnreadCount((c) => Math.max(0, c - 1));
  }
  return next;
}

export function mergeNotificationItem(
  prev: NotificationItem[],
  row: NotificationItem,
): NotificationItem[] {
  if (prev.some((n) => n.id === row.id)) {
    return prev.map((n) => (n.id === row.id ? { ...n, ...row } : n));
  }
  return [row, ...prev];
}
