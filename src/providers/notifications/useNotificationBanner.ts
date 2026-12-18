import { useCallback, useEffect, useRef, useState } from 'react';
import type { NotificationItem } from '@/services/notifications';

const BANNER_TIMEOUT_MS = 4500;

export function useNotificationBanner() {
  const [activeBanner, setActiveBanner] = useState<NotificationItem | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBannerTimer = useCallback(() => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const triggerBanner = useCallback(
    (item: NotificationItem) => {
      clearBannerTimer();
      setActiveBanner(item);
      bannerTimerRef.current = setTimeout(() => {
        setActiveBanner(null);
        bannerTimerRef.current = null;
      }, BANNER_TIMEOUT_MS);
    },
    [clearBannerTimer],
  );

  const dismissBanner = useCallback(() => {
    clearBannerTimer();
    setActiveBanner(null);
  }, [clearBannerTimer]);

  const resetBanner = useCallback(() => {
    clearBannerTimer();
    setActiveBanner(null);
  }, [clearBannerTimer]);

  useEffect(() => {
    return () => {
      clearBannerTimer();
    };
  }, [clearBannerTimer]);

  return {
    activeBanner,
    triggerBanner,
    dismissBanner,
    resetBanner,
  };
}
