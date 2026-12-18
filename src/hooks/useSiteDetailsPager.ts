import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, useWindowDimensions } from 'react-native';
import type Animated from 'react-native-reanimated';
import { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

export type SiteTab = 'overview' | 'accounts' | 'labor';

export function useSiteDetailsPager(params: {
  siteId: string | undefined;
  tabKeys: readonly SiteTab[];
  activeTab: SiteTab;
  setActiveTab: React.Dispatch<React.SetStateAction<SiteTab>>;
  onVisitLaborTab: () => void;
  onResetOnSiteChange: () => void;
}) {
  const {
    siteId,
    tabKeys,
    activeTab,
    setActiveTab,
    onVisitLaborTab,
    onResetOnSiteChange,
  } = params;
  const { width: windowWidth } = useWindowDimensions();
  const prevSiteIdRef = useRef<string | undefined>(siteId);
  const [pagerWidth, setPagerWidth] = useState<number>(windowWidth);
  const pagerRef = useRef<ComponentRef<typeof Animated.ScrollView> | null>(null);
  const hasInitializedPagerRef = useRef(false);
  const pagerWidthShared = useSharedValue(windowWidth);
  const scrollProgress = useSharedValue(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (pagerWidthShared.value > 0) {
        scrollProgress.value = event.contentOffset.x / pagerWidthShared.value;
      }
    },
  });

  const handleSelectTab = useCallback(
    (tab: SiteTab) => {
      const nextIndex = tabKeys.indexOf(tab);
      if (nextIndex < 0) return;
      if (tab === 'labor') {
        onVisitLaborTab();
      }
      setActiveTab(tab);
      if (pagerWidth > 0 && pagerRef.current) {
        pagerRef.current.scrollTo({ x: nextIndex * pagerWidth, animated: true });
      } else {
        // eslint-disable-next-line react-hooks/immutability
        scrollProgress.value = nextIndex;
      }
    },
    [tabKeys, onVisitLaborTab, setActiveTab, pagerWidth, scrollProgress],
  );

  const handlePagerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const nextWidth = e.nativeEvent.layout.width;
      if (nextWidth <= 0) return;

      const activeIndex = Math.max(0, tabKeys.indexOf(activeTab));

      if (!hasInitializedPagerRef.current || Math.abs(nextWidth - pagerWidth) > 0.5) {
        hasInitializedPagerRef.current = true;
        setPagerWidth(nextWidth);
        // eslint-disable-next-line react-hooks/immutability
        pagerWidthShared.value = nextWidth;
        // eslint-disable-next-line react-hooks/immutability
        scrollProgress.value = activeIndex;
        requestAnimationFrame(() => {
          pagerRef.current?.scrollTo({
            x: activeIndex * nextWidth,
            animated: false,
          });
        });
      }
    },
    [tabKeys, activeTab, pagerWidth, pagerWidthShared, scrollProgress],
  );

  const syncTabFromOffset = useCallback(
    (offsetX: number) => {
      if (pagerWidth <= 0) return;
      const rawIndex = Math.round(offsetX / pagerWidth);
      const clampedIndex = Math.max(0, Math.min(tabKeys.length - 1, rawIndex));
      const nextTab = tabKeys[clampedIndex];
      if (nextTab) {
        if (nextTab === 'labor') {
          onVisitLaborTab();
        }
        setActiveTab((prev) => (prev === nextTab ? prev : nextTab));
      }
    },
    [pagerWidth, tabKeys, onVisitLaborTab, setActiveTab],
  );

  useEffect(() => {
    if (prevSiteIdRef.current !== siteId) {
      prevSiteIdRef.current = siteId;
      setActiveTab('overview');
      onResetOnSiteChange();
      // eslint-disable-next-line react-hooks/immutability
      scrollProgress.value = 0;
      pagerRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [siteId, setActiveTab, onResetOnSiteChange, scrollProgress]);

  return {
    pagerWidth,
    pagerRef,
    scrollProgress,
    scrollHandler,
    handleSelectTab,
    handlePagerLayout,
    syncTabFromOffset,
  };
}
