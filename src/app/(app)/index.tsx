import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  RefreshControl,
} from 'react-native';

import { useRouter } from 'expo-router';
import { HomeHeader } from '@/components/dashboard/HomeHeader';
import { OverviewSection, DashboardCardTarget } from '@/components/dashboard/OverviewSection';
import { ActiveSitesSection } from '@/components/dashboard/ActiveSitesSection';
import { SiteItem } from '@/types/dashboard';
import { useSites } from '@/hooks/useSites';
import { useDashboard } from '@/hooks/useDashboard';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { parseAppError } from '@/lib/errorHandler';
import { toast } from '@/lib/toast';
import { Colors, Spacing, MaxContentWidth } from '@/constants/theme';

export default function HomeDashboardScreen() {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  const { sites, loading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();
  const {
    period,
    setPeriod,
    metrics,
    loading,
    error,
    isOffline,
    isCached,
    lastUpdated,
    refetch: refetchDashboard,
  } = useDashboard('month');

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
    router.push({ pathname: '/(app)/sites/[id]', params: { id: site.id, from: 'home' } });
  };

  const handleCardPress = (target: DashboardCardTarget) => {
    switch (target) {
      case 'labor':
        router.push('/(app)/labor' as never);
        break;
      case 'materials':
        router.push('/(app)/materials' as never);
        break;
      case 'sites':
        router.push('/(app)/sites' as never);
        break;
      case 'expenses':
        router.push('/(app)/expenses' as never);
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
          <OverviewSection
            metricsData={metrics}
            period={period}
            onPeriodChange={setPeriod}
            onCardPress={handleCardPress}
            onViewAllOverview={() => router.push('/(app)/reports' as never)}
          />

          {(loading || sitesLoading) && !refreshing && !metrics ? (
            <View style={styles.loadingContainer}>
              <View style={styles.loadingGrid}>
                <LoadingSkeleton type="card" height={100} width="48%" />
                <LoadingSkeleton type="card" height={100} width="48%" />
              </View>
              <LoadingSkeleton type="card" height={180} />
            </View>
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
              {isCached && (
                <OfflineIndicator
                  lastUpdated={lastUpdated}
                  onRetry={onRefresh}
                  style={{ marginHorizontal: Spacing.lg, marginTop: Spacing.md }}
                />
              )}

              {sitesError && sites.length === 0 ? (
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
                  onOpenSitesPress={() => router.push('/(app)/sites')}
                  onSitePress={handleSitePress}
                  onViewAllPress={() =>
                    router.push({
                      pathname: '/(app)/sites',
                      params: { filter: 'Active' },
                    } as never)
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
  loadingContainer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    gap: Spacing.md,
  },
  loadingGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  errorContainer: {
    padding: Spacing.lg,
  },
});
