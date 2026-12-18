import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, useWindowDimensions } from 'react-native';
import type Animated from 'react-native-reanimated';
import {
  useAnimatedScrollHandler,
  useReducedMotion,
  useSharedValue,
  runOnJS,
} from 'react-native-reanimated';

export type SiteTab = 'overview' | 'accounts' | 'labor';

export function useSiteDetailsPager(params: {
  siteId: string | undefined;
  tabKeys: readonly SiteTab[];
  activeTab: SiteTab;
  setActiveTab: React.Dispatch<React.SetStateAction<SiteTab>>;
  onVisitAccountsTab?: () => void;
  onVisitLaborTab: () => void;
  onResetOnSiteChange: () => void;
}) {
  const {
    siteId,
    tabKeys,
    activeTab,
    setActiveTab,
    onVisitAccountsTab,
    onVisitLaborTab,
    onResetOnSiteChange,
  } = params;
  const { width: windowWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const prevSiteIdRef = useRef<string | undefined>(siteId);
  const [pagerWidth, setPagerWidth] = useState<number>(windowWidth);
  const pagerWidthRef = useRef<number>(windowWidth);
  const activeTabRef = useRef<SiteTab>(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const initialVisited: Record<SiteTab, boolean> = {
    overview: true,
    accounts: activeTab === 'accounts',
    labor: activeTab === 'labor',
  };
  const [visitedTabs, setVisitedTabs] = useState<Record<SiteTab, boolean>>(initialVisited);
  const visitedTabsRef = useRef<Record<SiteTab, boolean>>(initialVisited);

  const pagerRef = useRef<ComponentRef<typeof Animated.ScrollView> | null>(null);
  const hasInitializedPagerRef = useRef(false);
  const pagerWidthShared = useSharedValue(windowWidth);
  const scrollProgress = useSharedValue(Math.max(0, tabKeys.indexOf(activeTab)));
  const visitedAccountsShared = useSharedValue(activeTab === 'accounts');
  const visitedLaborShared = useSharedValue(activeTab === 'labor');
  const programmaticTargetShared = useSharedValue(-1);

  const markTabVisited = useCallback(
    (tab: SiteTab) => {
      if (visitedTabsRef.current[tab]) return;
      const nextVisited = { ...visitedTabsRef.current, [tab]: true };
      visitedTabsRef.current = nextVisited;
      if (tab === 'accounts') {
        // eslint-disable-next-line react-hooks/immutability
        visitedAccountsShared.value = true;
        onVisitAccountsTab?.();
      } else if (tab === 'labor') {
        // eslint-disable-next-line react-hooks/immutability
        visitedLaborShared.value = true;
        onVisitLaborTab();
      }
      setVisitedTabs(nextVisited);
    },
    [onVisitAccountsTab, onVisitLaborTab, visitedAccountsShared, visitedLaborShared],
  );

  const scrollHandler = useAnimatedScrollHandler({
    onBeginDrag: () => {
      'worklet';
      programmaticTargetShared.value = -1;
    },
    onScroll: (event) => {
      'worklet';
      const width = pagerWidthShared.value;
      if (width <= 0) return;

      const progress = event.contentOffset.x / width;
      if (Math.abs(scrollProgress.value - progress) > 0.001) {
        scrollProgress.value = progress;
      }

      const targetIndex = programmaticTargetShared.value;
      if (targetIndex >= 0) {
        if (Math.abs(progress - targetIndex) < 0.02) {
          programmaticTargetShared.value = -1;
        }
        return;
      }

      if (progress > 0.15 && !visitedAccountsShared.value) {
        // eslint-disable-next-line react-hooks/immutability
        visitedAccountsShared.value = true;
        runOnJS(markTabVisited)('accounts');
      }
      if (progress > 1.15 && !visitedLaborShared.value) {
        // eslint-disable-next-line react-hooks/immutability
        visitedLaborShared.value = true;
        runOnJS(markTabVisited)('labor');
      }
    },
    onMomentumEnd: () => {
      'worklet';
      programmaticTargetShared.value = -1;
    },
  });

  const handleSelectTab = useCallback(
    (tab: SiteTab) => {
      const nextIndex = tabKeys.indexOf(tab);
      if (nextIndex < 0 || tab === activeTabRef.current) return;

      activeTabRef.current = tab;
      markTabVisited(tab);
      setActiveTab(tab);

      const width = pagerWidthRef.current;
      if (width > 0 && pagerRef.current) {
        const shouldAnimate = Platform.OS !== 'web' && !reducedMotion;
        // eslint-disable-next-line react-hooks/immutability
        programmaticTargetShared.value = nextIndex;
        pagerRef.current.scrollTo({ x: nextIndex * width, animated: shouldAnimate });
        if (!shouldAnimate) {
          // eslint-disable-next-line react-hooks/immutability
          scrollProgress.value = nextIndex;
        }
      } else {
        scrollProgress.value = nextIndex;
      }
    },
    [tabKeys, markTabVisited, setActiveTab, reducedMotion, programmaticTargetShared, scrollProgress],
  );

  const handlePagerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const nextWidth = e.nativeEvent.layout.width;
      if (nextWidth <= 0) return;

      const activeIndex = Math.max(0, tabKeys.indexOf(activeTabRef.current));

      if (!hasInitializedPagerRef.current || Math.abs(nextWidth - pagerWidthRef.current) > 0.5) {
        hasInitializedPagerRef.current = true;
        pagerWidthRef.current = nextWidth;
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
    [tabKeys, pagerWidthShared, scrollProgress],
  );

  const syncTabFromOffset = useCallback(
    (offsetX: number) => {
      const width = pagerWidthRef.current;
      if (width <= 0) return;
      // eslint-disable-next-line react-hooks/immutability
      programmaticTargetShared.value = -1;
      const rawIndex = Math.round(offsetX / width);
      const clampedIndex = Math.max(0, Math.min(tabKeys.length - 1, rawIndex));
      const nextTab = tabKeys[clampedIndex];
      if (nextTab) {
        markTabVisited(nextTab);
        if (activeTabRef.current !== nextTab) {
          activeTabRef.current = nextTab;
          setActiveTab(nextTab);
        }
      }
    },
    [tabKeys, markTabVisited, setActiveTab, programmaticTargetShared],
  );

  useEffect(() => {
    if (prevSiteIdRef.current !== siteId) {
      prevSiteIdRef.current = siteId;
      activeTabRef.current = 'overview';
      const resetVisited: Record<SiteTab, boolean> = {
        overview: true,
        accounts: false,
        labor: false,
      };
      visitedTabsRef.current = resetVisited;
      setActiveTab('overview');
      setVisitedTabs(resetVisited);
      onResetOnSiteChange();
      // eslint-disable-next-line react-hooks/immutability
      visitedAccountsShared.value = false;
      // eslint-disable-next-line react-hooks/immutability
      visitedLaborShared.value = false;
      // eslint-disable-next-line react-hooks/immutability
      programmaticTargetShared.value = -1;
      // eslint-disable-next-line react-hooks/immutability
      scrollProgress.value = 0;
      pagerRef.current?.scrollTo({ x: 0, animated: false });
    }
  }, [
    siteId,
    setActiveTab,
    onResetOnSiteChange,
    scrollProgress,
    visitedAccountsShared,
    visitedLaborShared,
    programmaticTargetShared,
  ]);

  return {
    pagerWidth,
    pagerRef,
    visitedTabs,
    scrollProgress,
    scrollHandler,
    handleSelectTab,
    handlePagerLayout,
    syncTabFromOffset,
  };
}
