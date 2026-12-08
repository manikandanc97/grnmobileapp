import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  RefreshControl,
} from 'react-native';

import { useRouter } from 'expo-router';
import { safePush, safeNavigate } from '@/lib/navigationHistory';
import { HomeHeader } from '@/components/dashboard/HomeHeader';
import { OverviewSection, DashboardCardTarget } from '@/components/dashboard/OverviewSection';
import { ActiveSitesSection } from '@/components/dashboard/ActiveSitesSection';
import { SiteItem } from '@/types/dashboard';
import { useSites } from '@/hooks/useSites';
import { useDashboard } from '@/hooks/useDashboard';
import { useDoubleBackToExit } from '@/hooks/useDoubleBackToExit';
import { useAccountSheet } from '@/providers/AccountSheetProvider';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { DashboardSkeleton, ActiveSitesSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, MaxContentWidth } from '@/constants/theme';

export default function HomeDashboardScreen() {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const { isOpen: isAccountSheetOpen } = useAccountSheet();

  useDoubleBackToExit({ enabled: true, isBlocked: isAccountSheetOpen });

  const { sites, loading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();
  const {
    period,
    setPeriod,
    metrics,
    loading,
    error,
    isOffline,
    lastUpdated,
    refetch: refetchDashboard,
  } = useDashboard('all');

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetchSites(), refetchDashboard()]);
    } catch {
      toast.error('Refresh Failed', 'Unable to refresh dashboard data');
    } finally {
      setRefreshing(false);
    }
  }, [refetchSites, refetchDashboard]);

  const handleSitePress = (site: SiteItem) => {
    safePush(router, { pathname: '/(app)/sites/[id]', params: { id: site.id, from: 'home' } });
  };

  const handleCardPress = (target: DashboardCardTarget) => {
    switch (target) {
      case 'labor':
        safeNavigate(router, '/(app)/labor');
        break;
      case 'materials':
        safeNavigate(router, '/(app)/materials');
        break;
      case 'sites':
        safeNavigate(router, '/(app)/sites');
        break;
      case 'expenses':
        safeNavigate(router, '/(app)/expenses');
        break;
    }
  };

  return (
    <ScreenWrapper>
      <View style={styles.webContainer}>
        <HomeHeader />

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Colors.light.primary}
              colors={[Colors.light.primary]}
            />
          }
        >
          {(loading || sitesLoading) && !refreshing && !metrics ? (
            <DashboardSkeleton />
          ) : error && !metrics ? (
            (() => {
              const parsed = parseAppError(error);
              if (parsed.isNetworkError || isOffline) {
                return <NoInternetScreen onRetry={onRefresh} />;
              }
              return (
                <View style={styles.errorContainer}>
                  <ErrorState
                    title={parsed.title}
                    message={parsed.message}
                    onRetry={onRefresh}
                    retryLabel="Retry"
                  />
                </View>
              );
            })()
          ) : (
            <>
              <OverviewSection
                metricsData={metrics}
                period={period}
                onPeriodChange={setPeriod}
                onCardPress={handleCardPress}
                onViewAllOverview={() => safeNavigate(router, '/(app)/reports')}
              />

              <OfflineIndicator
                lastUpdated={lastUpdated}
                onRetry={onRefresh}
                style={{ marginHorizontal: Spacing.md, marginTop: Spacing.md }}
              />

              {sitesLoading && sites.length === 0 && !refreshing ? (
                <ActiveSitesSkeleton count={2} />
              ) : sitesError && sites.length === 0 ? (
                <View style={styles.errorContainer}>
                  <ErrorState
                    title="Unable to load sites"
                    message={parseAppError(sitesError).message}
                    onRetry={refetchSites}
                  />
                </View>
              ) : (
                <ActiveSitesSection
                  sites={sites.filter((s) => s.status !== 'Completed' && s.status !== 'On Hold').slice(0, 4)}
                  onOpenSitesPress={() => safeNavigate(router, '/(app)/sites')}
                  onSitePress={handleSitePress}
                  onViewAllPress={() =>
                    safeNavigate(router, {
                      pathname: '/(app)/sites',
                      params: { filter: 'Active' },
                    })
                  }
                />
              )}
            </>
          )}
        </ScrollView>
      </View>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  webContainer: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.xl,
  },
  errorContainer: {
    padding: Spacing.lg,
  },
});
