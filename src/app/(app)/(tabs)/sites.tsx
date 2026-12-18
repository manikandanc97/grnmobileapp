import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  View,
  FlatList,
  RefreshControl,
  Pressable,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from '@/components/primitives/text';
import { safePush, removeRouteFromHistory } from '@/lib/navigationHistory';
import { SiteItem, SiteType } from '@/types/dashboard';
import { SiteRow } from '@/types/database';
import { getSiteStatusStyle, normalizeSiteStatus } from '@/lib/siteStatus';
import { SiteFormProps } from '@/components/forms/SiteForm';
import { SiteFormModal } from '@/components/sites/SiteFormModal';

import { SiteCard } from '@/components/dashboard/SiteCard';
import { SearchBar } from '@/components/ui/SearchBar';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useSites } from '@/hooks/useSites';
import { softDeleteSite } from '@/services/sites';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SuccessDialog } from '@/components/ui/SuccessDialog';
import { ErrorDialog } from '@/components/ui/ErrorDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { SitesListSkeleton } from '@/components/skeletons/CoreScreenSkeletons';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { NoInternetScreen } from '@/components/ui/NoInternetScreen';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { BottomActionBar } from '@/components/ui/BottomActionBar';
import { AppButton } from '@/components/ui/Button';
import { parseAppError } from '@/lib/errorHandler';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { IconSizes, Spacing } from '@/constants/theme';

type SiteFilterOption = 'All' | 'In Progress' | 'Completed' | 'On Hold' | (string & {});
const SITE_FILTER_OPTIONS: SiteFilterOption[] = ['All', 'In Progress', 'Completed', 'On Hold'];

export default function SitesListScreen() {
  const theme = useTheme();
  const { filter, openSiteModal, siteId: deepLinkSiteId } = useLocalSearchParams<{
    filter?: string;
    openSiteModal?: string;
    siteId?: string;
  }>();
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);
  const [userFilterSelection, setUserFilterSelection] = useState<{ routeFilter?: string; option: SiteFilterOption } | null>(null);
  const userFilter = userFilterSelection && userFilterSelection.routeFilter === filter ? userFilterSelection.option : null;
  const setUserFilter = useCallback(
    (option: SiteFilterOption) => setUserFilterSelection({ routeFilter: filter, option }),
    [filter],
  );
  const [filterModalVisible, setFilterModalVisible] = useState(false);

  const activeFilter: SiteFilterOption = useMemo(() => {
    const raw = userFilter || (filter && filter.trim() ? filter.trim() : 'All');
    if (raw === 'All') return 'All';
    if (raw === 'Active') return 'In Progress';
    return normalizeSiteStatus(raw);
  }, [userFilter, filter]);

  const {
    sites,
    rawSites,
    totalCount,
    loading,
    loadingMore,
    loadMoreError,
    hasMore,
    refreshing,
    error,
    isOffline,
    lastUpdated,
    onRefresh,
    refetch,
    loadMore,
  } = useSites({
    paginated: true,
    pageSize: 20,
    statusFilter: activeFilter,
    searchQuery: debouncedSearchQuery,
  });

  const [siteToDelete, setSiteToDelete] = useState<SiteItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deletedSiteName, setDeletedSiteName] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [siteModalState, setSiteModalState] = useState<{
    visible: boolean;
    mode: 'create' | 'edit';
    siteId?: string;
    initialData?: SiteFormProps['initialData'];
  }>({ visible: false, mode: 'create' });

  const buildInitialData = useCallback(
    (site: SiteItem, row?: SiteRow): SiteFormProps['initialData'] => ({
      name: row?.name ?? site.name,
      location: row?.location ?? site.location,
      type: (row?.type as SiteType | undefined) ?? site.type,
      status: normalizeSiteStatus(row?.status ?? site.status),
      startDate: row?.start_date ?? site.startDate,
      expectedCompletion: row?.expected_completion ?? site.expectedCompletion,
      budget: row?.budget != null ? String(row.budget) : site.budget,
      coverImagePath: row?.cover_image_path ?? site.coverImagePath ?? null,
    }),
    [],
  );

  const resolvedSiteModalState = useMemo(() => {
    if (siteModalState.visible) return siteModalState;
    if (openSiteModal === 'create') {
      return { visible: true, mode: 'create' as const };
    }
    if (openSiteModal === 'edit' && deepLinkSiteId) {
      const matchedRow = rawSites.find((row) => row.id === deepLinkSiteId);
      const matchedItem = sites.find((item) => item.id === deepLinkSiteId);
      return {
        visible: true,
        mode: 'edit' as const,
        siteId: deepLinkSiteId,
        initialData:
          matchedRow && matchedItem
            ? buildInitialData(matchedItem, matchedRow)
            : undefined,
      };
    }
    return siteModalState;
  }, [siteModalState, openSiteModal, deepLinkSiteId, rawSites, sites, buildInitialData]);

  const handleCloseSiteModal = useCallback(() => {
    setSiteModalState((prev) => ({ ...prev, visible: false }));
    if (openSiteModal || deepLinkSiteId) {
      router.setParams({ openSiteModal: undefined, siteId: undefined });
    }
  }, [openSiteModal, deepLinkSiteId]);

  const filteredSites = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sites.filter((site) => {
      const matchesSearch =
        !query ||
        site.name.toLowerCase().includes(query) ||
        site.location.toLowerCase().includes(query) ||
        site.type.toLowerCase().includes(query) ||
        site.status.toLowerCase().includes(query);

      if (activeFilter !== 'All') {
        return matchesSearch && normalizeSiteStatus(site.status) === activeFilter;
      }
      return matchesSearch;
    });
  }, [sites, searchQuery, activeFilter]);

  const handleSitePress = useCallback((site: SiteItem) => {
    safePush(router, { pathname: '/(app)/sites/[id]', params: { id: site.id } });
  }, []);

  const handleEditSite = useCallback(
    (site: SiteItem) => {
      const matchedRow = rawSites.find((row) => row.id === site.id);
      setSiteModalState({
        visible: true,
        mode: 'edit',
        siteId: site.id,
        initialData: matchedRow ? buildInitialData(site, matchedRow) : undefined,
      });
    },
    [rawSites, buildInitialData],
  );

  const handleDeleteSitePress = useCallback((site: SiteItem) => {
    setSiteToDelete(site);
  }, []);

  const siteKeyExtractor = useCallback((item: SiteItem) => item.id, []);

  const renderSiteItem = useCallback(
    ({ item }: { item: SiteItem }) => (
      <SiteCard
        site={item}
        onPress={handleSitePress}
        onEdit={handleEditSite}
        onDelete={handleDeleteSitePress}
      />
    ),
    [handleSitePress, handleEditSite, handleDeleteSitePress],
  );

  const handleConfirmDelete = async () => {
    if (!siteToDelete || deletingRef.current || isDeleting) return;
    deletingRef.current = true;
    setIsDeleting(true);
    const siteId = siteToDelete.id;
    const siteName = siteToDelete.name;
    try {
      await softDeleteSite(siteId);
      removeRouteFromHistory(`/(app)/sites/${siteId}`);
      setIsDeleting(false);
      setSiteToDelete(null);
      setDeletedSiteName(siteName);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      const msg = err instanceof Error ? err.message : 'Failed to delete site.';
      setDeleteError(msg);
    } finally {
      deletingRef.current = false;
    }
  };

  const handleAddSitePress = useCallback(() => {
    setSiteModalState({
      visible: true,
      mode: 'create',
    });
  }, []);

  const listHeaderLabel = useMemo(() => {
    if (searchQuery.trim()) {
      return activeFilter === 'All' ? 'Search Results' : `${activeFilter} Results`;
    }
    return activeFilter === 'All' ? 'All Sites' : `${activeFilter} Sites`;
  }, [searchQuery, activeFilter]);

  const displayCount = useMemo(() => {
    const hasPendingSearch = searchQuery.trim().toLowerCase() !== debouncedSearchQuery.toLowerCase();
    if (hasMore && !hasPendingSearch && totalCount !== null) {
      return totalCount;
    }
    if (!hasMore) {
      return filteredSites.length;
    }
    return totalCount ?? filteredSites.length;
  }, [searchQuery, debouncedSearchQuery, hasMore, totalCount, filteredSites.length]);

  const siteCountLabel = `${displayCount} Site${displayCount === 1 ? '' : 's'}`;

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Sites"
        subtitle="Manage your projects"
      />

      {/* Search Bar + Filter Select */}
      <View className="flex-row items-center gap-sm px-screen-x py-sm">
        <View className="flex-1">
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search Site..."
            onClear={() => setSearchQuery('')}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Filter sites, currently ${activeFilter}`}
          onPress={() => setFilterModalVisible(true)}
          className="flex-row items-center gap-1.5 px-smd h-touch-min rounded-md bg-surface border border-border shadow-sm active:opacity-75"
        >
          {activeFilter !== 'All' ? (
            <View className={cn('h-2 w-2 rounded-full', getSiteStatusStyle(activeFilter).dotClass)} />
          ) : null}
          <Text className="text-caption font-bold text-foreground" numberOfLines={1}>
            {activeFilter}
          </Text>
          <AppIcon name="expand" size={IconSizes.sm} tone="brand" />
        </Pressable>
      </View>

      {loading && !refreshing && sites.length === 0 ? (
        <SitesListSkeleton count={4} />
      ) : error && sites.length === 0 ? (
        (() => {
          const parsed = parseAppError(error);
          if (parsed.isNetworkError || isOffline) {
            return <NoInternetScreen onRetry={refetch} />;
          }
          return (
            <View className="flex-1 justify-center p-lg">
              <ErrorState title={parsed.title} message={parsed.message} onRetry={refetch} />
            </View>
          );
        })()
      ) : (
        <>
          <OfflineIndicator
            lastUpdated={lastUpdated}
            onRetry={onRefresh}
            style={{ marginHorizontal: Spacing.md, marginBottom: Spacing.sm }}
          />
          <View
            className="flex-row items-center justify-between gap-sm px-screen-x pt-xs pb-sm"
            accessibilityRole="header"
            accessibilityLabel={`${listHeaderLabel}, ${siteCountLabel}`}
          >
            <Text className="text-secondary font-semibold text-foreground shrink" numberOfLines={1}>
              {listHeaderLabel}
            </Text>
            <Text className="text-caption text-foreground-secondary tabular-nums" numberOfLines={1}>
              {siteCountLabel}
            </Text>
          </View>
          <FlatList
            data={filteredSites}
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
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={theme.primary}
                colors={[theme.primary]}
              />
            }
            onEndReached={() => {
              if (hasMore && !loadingMore && !loadMoreError) {
                void loadMore();
              }
            }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              loadingMore ? (
                <View className="py-md items-center">
                  <ActivityIndicator size="small" color={theme.primary} />
                </View>
              ) : loadMoreError ? (
                <View className="py-md items-center gap-sm">
                  <Text className="text-secondary text-error">{loadMoreError}</Text>
                  <AppButton
                    title="Retry"
                    variant="secondary"
                    size="compact"
                    onPress={() => void loadMore()}
                    accessibilityLabel="Retry loading more sites"
                  />
                </View>
              ) : undefined
            }
            ListEmptyComponent={() => {
              const hasSearch = Boolean(searchQuery.trim() || debouncedSearchQuery.trim());
              const hasFilter = activeFilter !== 'All';
              const isFiltered = hasSearch || hasFilter;

              let title = 'No sites added yet';
              let description = 'Add your first project.';
              let actionLabel: string | undefined;
              let onAction: (() => void) | undefined;

              if (hasSearch && hasFilter) {
                title = 'No matching sites found';
                description = 'Try a different search or clear the selected filters.';
                actionLabel = 'Clear filters';
                onAction = () => {
                  setSearchQuery('');
                  setUserFilter('All');
                };
              } else if (hasSearch) {
                title = 'No matching sites found';
                description = 'Try a different search.';
                actionLabel = 'Clear search';
                onAction = () => {
                  setSearchQuery('');
                };
              } else if (hasFilter) {
                title = 'No sites match the selected filters';
                description = 'Clear filters to view all sites.';
                actionLabel = 'Clear filters';
                onAction = () => {
                  setUserFilter('All');
                };
              }

              return (
                <EmptyState
                  title={title}
                  description={description}
                  actionLabel={isFiltered ? actionLabel : undefined}
                  onAction={isFiltered ? onAction : undefined}
                />
              );
            }}
          />
        </>
      )}

      <BottomActionBar aboveTabBar>
        <AppButton
          title="Add Site"
          onPress={handleAddSitePress}
          icon={<AppIcon name="add" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      </BottomActionBar>

      <ConfirmDeleteDialog
        visible={!!siteToDelete}
        title="Delete Site?"
        message={
          siteToDelete
            ? `Are you sure you want to delete "${siteToDelete.name}"? Project records, materials, and expenses for this site will be archived.`
            : ''
        }
        confirmText="Delete Site"
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!isDeleting) setSiteToDelete(null);
        }}
      />

      <SuccessDialog
        visible={showDeleteSuccess}
        title="Site Deleted"
        message={`"${deletedSiteName || 'Site'}" has been successfully archived.`}
        buttonText="Done"
        onClose={() => setShowDeleteSuccess(false)}
      />

      <ErrorDialog
        visible={!!deleteError}
        title="Delete Failed"
        message={deleteError || ''}
        onClose={() => setDeleteError(null)}
      />

      {/* Status Filter Select Modal */}
      <BottomSheetModal
        visible={filterModalVisible}
        title="Filter Sites"
        onClose={() => setFilterModalVisible(false)}
        closeAccessibilityLabel="Close filter selector"
      >
        {SITE_FILTER_OPTIONS.map((opt) => {
          const active = opt === activeFilter;
          const statusStyle = opt === 'All' ? null : getSiteStatusStyle(opt);

          return (
            <Pressable
              key={opt}
              accessibilityRole="button"
              onPress={() => {
                setUserFilter(opt);
                setFilterModalVisible(false);
              }}
              className={cn(
                'flex-row items-center justify-between min-h-touch-min py-smd px-smd rounded-md mb-xs active:opacity-75',
                active && (statusStyle ? statusStyle.containerClass : 'bg-brand-bg')
              )}
            >
              <View className="flex-row items-center gap-sm">
                {statusStyle ? (
                  <View className={cn('h-2.5 w-2.5 rounded-full', statusStyle.dotClass)} />
                ) : null}
                <Text
                  className={cn(
                    'text-card-title text-foreground',
                    active && (statusStyle ? statusStyle.textClass : 'text-brand font-bold')
                  )}
                >
                  {opt}
                </Text>
              </View>
              {active && <AppIcon name="check" size={IconSizes.md} tone="brand" />}
            </Pressable>
          );
        })}
      </BottomSheetModal>

      <SiteFormModal
        visible={resolvedSiteModalState.visible}
        mode={resolvedSiteModalState.mode}
        siteId={resolvedSiteModalState.siteId}
        initialData={resolvedSiteModalState.initialData}
        onClose={handleCloseSiteModal}
      />
    </ScreenWrapper>
  );
}
