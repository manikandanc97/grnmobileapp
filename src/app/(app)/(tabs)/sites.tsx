import React, { useCallback, useEffect } from 'react';
import {
  View,
  FlatList,
  RefreshControl,
  Pressable,
  Platform,
} from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { useLocalSearchParams } from 'expo-router';
import { Text } from '@/components/primitives/text';
import { SiteItem } from '@/types/dashboard';
import { getSiteStatusStyle } from '@/lib/siteStatus';
import { SiteFormModal } from '@/components/sites/SiteFormModal';
import { SitesEmptyState, SitesFilterModal } from '@/components/sites/SitesFilterModal';
import { useSitesListScreen } from '@/hooks/sites/useSitesListScreen';
import { SiteCard } from '@/components/dashboard/SiteCard';
import { SearchBar } from '@/components/ui/SearchBar';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { SiteCardSkeleton, SitesListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { AppButton } from '@/components/ui/Button';
import { parseAppError } from '@/lib/errorHandler';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { IconSizes, Spacing } from '@/constants/theme';
import { markStartupContentReady } from '@/lib/startupReadiness';

export default function SitesListScreen() {
  const theme = useTheme();
  const { filter, openSiteModal, siteId: deepLinkSiteId } = useLocalSearchParams<{
    filter?: string;
    openSiteModal?: string;
    siteId?: string;
  }>();

  const state = useSitesListScreen({ filter, openSiteModal, deepLinkSiteId });
  useEffect(() => {
    if (state.sites.length > 0 || !state.loading) {
      markStartupContentReady();
    }
  }, [state.sites.length, state.loading]);
  const siteKeyExtractor = useCallback((item: SiteItem) => item.id, []);

  const renderSiteItem = useCallback(
    ({ item }: { item: SiteItem }) => (
      <SiteCard
        site={item}
        onPress={state.handleSitePress}
        onEdit={state.handleEditSite}
        onDelete={state.handleDeleteSitePress}
      />
    ),
    [state.handleSitePress, state.handleEditSite, state.handleDeleteSitePress],
  );

  return (
    <ScreenWrapper>
      <ScreenHeader title="Sites" subtitle="Manage your projects" />

      <View className="flex-row items-center gap-sm px-screen-x py-sm">
        <View className="flex-1">
          <SearchBar
            value={state.searchQuery}
            onChangeText={state.setSearchQuery}
            placeholder="Search Site..."
            onClear={() => state.setSearchQuery('')}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Filter sites, currently ${state.activeFilter}`}
          onPress={() => state.setFilterModalVisible(true)}
          className="flex-row items-center gap-1.5 px-smd h-touch-min rounded-md bg-surface border border-border shadow-sm active:opacity-75"
        >
          {state.activeFilter !== 'All' ? (
            <View className={cn('h-2 w-2 rounded-full', getSiteStatusStyle(state.activeFilter).dotClass)} />
          ) : null}
          <Text className="text-caption font-bold text-foreground" numberOfLines={1}>
            {state.activeFilter}
          </Text>
          <AppIcon name="expand" size={IconSizes.sm} tone="brand" />
        </Pressable>
      </View>

      {state.loading && !state.refreshing && state.sites.length === 0 ? (
        <SitesListSkeleton count={4} />
      ) : state.error && state.sites.length === 0 ? (
        (() => {
          const parsed = parseAppError(state.error);
          if (parsed.isNetworkError || state.isOffline) {
            return <NoInternetScreen onRetry={state.refetch} />;
          }
          return (
            <View className="flex-1 justify-center p-lg">
              <ErrorState title={parsed.title} message={parsed.message} onRetry={state.refetch} />
            </View>
          );
        })()
      ) : (
        <>
          <OfflineIndicator
            lastUpdated={state.lastUpdated}
            onRetry={state.onRefresh}
            style={{ marginHorizontal: Spacing.md, marginBottom: Spacing.sm }}
          />
          <View
            className="flex-row items-center justify-between gap-sm px-screen-x pt-xs pb-sm"
            accessibilityRole="header"
            accessibilityLabel={`${state.listHeaderLabel}, ${state.siteCountLabel}`}
          >
            <Text className="text-secondary font-semibold text-foreground shrink" numberOfLines={1}>
              {state.listHeaderLabel}
            </Text>
            <Text className="text-caption text-foreground-secondary tabular-nums" numberOfLines={1}>
              {state.siteCountLabel}
            </Text>
          </View>
          <FlatList
            data={state.filteredSites}
            keyExtractor={siteKeyExtractor}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={7}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            removeClippedSubviews={Platform.OS === 'android'}
            renderItem={renderSiteItem}
            contentContainerClassName="px-screen-x pt-0.5 pb-24"
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={state.refreshing}
                onRefresh={state.onRefresh}
                tintColor={theme.primary}
                colors={[theme.primary]}
              />
            }
            onEndReached={() => {
              if (state.hasMore && !state.loadingMore && !state.loadMoreError) {
                void state.loadMore();
              }
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              state.loadingMore ? (
                <View className="py-sm gap-2.5">
                  <SiteCardSkeleton />
                  <SiteCardSkeleton />
                </View>
              ) : state.loadMoreError ? (
                <View className="py-md items-center gap-sm">
                  <Text className="text-secondary text-error">{state.loadMoreError}</Text>
                  <AppButton
                    title="Retry"
                    variant="secondary"
                    size="compact"
                    onPress={() => void state.loadMore()}
                    accessibilityLabel="Retry loading more sites"
                  />
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              <SitesEmptyState
                searchQuery={state.searchQuery}
                debouncedSearchQuery={state.debouncedSearchQuery}
                activeFilter={state.activeFilter}
                onClearSearch={() => state.setSearchQuery('')}
                onClearFilter={() => state.setUserFilter('All')}
              />
            }
          />
        </>
      )}

      <BottomActionBar aboveTabBar>
        <AppButton
          title="Add Site"
          onPress={state.handleAddSitePress}
          icon={<AppIcon name="add" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      </BottomActionBar>

      <ConfirmDeleteDialog
        visible={Boolean(state.siteToDelete)}
        title="Delete Site?"
        message={
          state.siteToDelete
            ? `Are you sure you want to delete "${state.siteToDelete.name}"? Project records, materials, and expenses for this site will be archived.`
            : ''
        }
        confirmText="Delete Site"
        loading={state.isDeleting}
        onConfirm={state.handleConfirmDelete}
        onCancel={() => {
          if (!state.isDeleting) state.setSiteToDelete(null);
        }}
      />

      <SuccessDialog
        visible={state.showDeleteSuccess}
        title="Site Deleted"
        message={`"${state.deletedSiteName || 'Site'}" has been successfully archived.`}
        buttonText="Done"
        onClose={() => state.setShowDeleteSuccess(false)}
      />

      <ErrorDialog
        visible={Boolean(state.deleteError)}
        title="Delete Failed"
        message={state.deleteError || ''}
        onClose={() => state.setDeleteError(null)}
      />

      <SitesFilterModal
        visible={state.filterModalVisible}
        activeFilter={state.activeFilter}
        onSelectFilter={state.setUserFilter}
        onClose={() => state.setFilterModalVisible(false)}
      />

      <SiteFormModal
        visible={state.resolvedSiteModalState.visible}
        mode={state.resolvedSiteModalState.mode}
        siteId={state.resolvedSiteModalState.siteId}
        initialData={state.resolvedSiteModalState.initialData}
        onClose={state.handleCloseSiteModal}
      />
    </ScreenWrapper>
  );
}
