import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  ScrollView,
  RefreshControl,
} from 'react-native';

import { useRouter } from 'expo-router';
import { safePush, safeNavigate } from '@/lib/navigationHistory';
import { HomeHeader } from '@/components/dashboard/HomeHeader';
import { OverviewSection } from '@/components/dashboard/OverviewSection';
import { QuickActionsSection, type HomeQuickActionType } from '@/components/dashboard/QuickActionsSection';
import { ActiveSitesSection } from '@/components/dashboard/ActiveSitesSection';
import { SiteSelectionBottomSheet } from '@/components/ui/SiteSelectionBottomSheet';
import { SiteFormModal } from '@/components/sites/SiteFormModal';
import { SiteQuickExpenseModal } from '@/components/sites/details/SiteQuickExpenseModal';
import { SiteReceiptModal } from '@/components/sites/details/SiteReceiptModal';
import { SiteItem } from '@/types/dashboard';
import { useSites } from '@/hooks/useSites';
import { useDashboard } from '@/hooks/useDashboard';
import { useDoubleBackToExit } from '@/hooks/useDoubleBackToExit';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { DashboardSkeleton, ActiveSitesSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { ErrorState } from '@/components/ui/ErrorState';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { parseAppError } from '@/lib/errorHandler';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import { toast } from '@/lib/toast';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/constants/theme';
import { markStartupContentReady } from '@/lib/startupReadiness';

type SiteScopedQuickActionType = Exclude<HomeQuickActionType, 'add-site'>;

const QUICK_ACTION_SUBTITLES: Record<SiteScopedQuickActionType, string> = {
  expense: 'Select a site for Add Expense',
  receipt: 'Select a site for Receive Money',
  attendance: 'Select a site to Add Attendance',
};

export default function HomeDashboardScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [showAddSiteModal, setShowAddSiteModal] = useState(false);
  const [pendingQuickAction, setPendingQuickAction] = useState<SiteScopedQuickActionType | null>(null);
  const [activeQuickEntry, setActiveQuickEntry] = useState<{
    type: 'expense' | 'receipt';
    site: SiteItem;
  } | null>(null);

  useDoubleBackToExit({ enabled: true });

  const { sites, rawSites, loading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();
  const {
    metrics,
    loading,
    error,
    isOffline,
    lastUpdated,
    refetch: refetchDashboard,
  } = useDashboard('all');

  const eligibleSites = useMemo(
    () => sites.filter((s) => normalizeSiteStatus(s.status) !== 'Completed'),
    [sites],
  );

  const handleSelectQuickAction = useCallback((action: HomeQuickActionType) => {
    if (action === 'add-site') {
      setShowAddSiteModal(true);
      return;
    }
    setPendingQuickAction(action);
  }, []);

  const handleSelectQuickActionSite = useCallback(
    (site: SiteItem) => {
      const action = pendingQuickAction;
      setPendingQuickAction(null);
      if (!action) return;

      if (action === 'attendance') {
        safePush(router, {
          pathname: '/(app)/sites/[id]',
          params: { id: site.id, tab: 'labor', from: 'home' },
        });
        return;
      }

      setActiveQuickEntry({ type: action, site });
    },
    [pendingQuickAction, router],
  );

  const handleCloseQuickEntry = useCallback(() => {
    setActiveQuickEntry(null);
  }, []);

  const handleQuickEntrySaved = useCallback(async () => {
    setActiveQuickEntry(null);
    await refetchDashboard();
  }, [refetchDashboard]);

  const handleCloseAddSite = useCallback(() => {
    setShowAddSiteModal(false);
  }, []);

  const handleSiteCreated = useCallback(async () => {
    setShowAddSiteModal(false);
    await Promise.all([refetchSites(), refetchDashboard()]);
  }, [refetchSites, refetchDashboard]);

  useEffect(() => {
    if (metrics) {
      markStartupContentReady();
    }
  }, [metrics]);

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

  const handleStatusPress = useCallback(
    (status: string) => {
      safeNavigate(router, {
        pathname: '/(app)/sites',
        params: { filter: status },
      });
    },
    [router],
  );

  return (
    <ScreenWrapper>
      <View className="flex-1 w-full max-w-content self-center">
        <HomeHeader />

        <ScrollView
          className="flex-1"
          contentContainerClassName="pb-xl"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={theme.primary}
              colors={[theme.primary]}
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
                <View className="p-lg">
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
                rawSites={rawSites}
                onStatusPress={handleStatusPress}
                onViewAllSites={() => safeNavigate(router, '/(app)/sites')}
              />

              <OfflineIndicator
                lastUpdated={lastUpdated}
                onRetry={onRefresh}
                style={{ marginHorizontal: Spacing.md, marginTop: Spacing.md }}
              />

              <QuickActionsSection
                onSelectAction={handleSelectQuickAction}
                disabled={sitesLoading && sites.length === 0}
              />

              {sitesLoading && sites.length === 0 && !refreshing ? (
                <ActiveSitesSkeleton count={2} />
              ) : sitesError && sites.length === 0 ? (
                <View className="p-lg">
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

      <SiteSelectionBottomSheet
        visible={pendingQuickAction !== null}
        subtitle={pendingQuickAction ? QUICK_ACTION_SUBTITLES[pendingQuickAction] : undefined}
        sites={eligibleSites}
        onSelectSite={handleSelectQuickActionSite}
        onClose={() => setPendingQuickAction(null)}
        emptyTitle="No eligible active sites"
        emptyDescription="Completed sites are read-only. Create or reopen a site to record entries."
      />

      <SiteQuickExpenseModal
        visible={activeQuickEntry?.type === 'expense'}
        mode="create"
        siteId={activeQuickEntry?.site.id}
        siteName={activeQuickEntry?.site.name ?? ''}
        onClose={handleCloseQuickEntry}
        onSaved={handleQuickEntrySaved}
      />

      <SiteReceiptModal
        visible={activeQuickEntry?.type === 'receipt'}
        mode="create"
        siteId={activeQuickEntry?.site.id}
        siteName={activeQuickEntry?.site.name ?? ''}
        onClose={handleCloseQuickEntry}
        onSaved={handleQuickEntrySaved}
      />

      <SiteFormModal
        visible={showAddSiteModal}
        mode="create"
        onClose={handleCloseAddSite}
        onSuccess={handleSiteCreated}
      />
    </ScreenWrapper>
  );
}
