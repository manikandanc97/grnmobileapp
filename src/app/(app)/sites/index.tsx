import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { ChevronDown, Check, Plus } from 'lucide-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { safePush, removeRouteFromHistory } from '@/lib/navigationHistory';
import { SiteItem } from '@/types/dashboard';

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
import { Colors, LayoutTokens, Spacing, Radius, Shadows, Typography, TouchTargets } from '@/constants/theme';

type SiteFilterOption = 'All' | 'In Progress' | 'Active' | 'On Hold' | 'Completed';
const SITE_FILTER_OPTIONS: SiteFilterOption[] = ['All', 'In Progress', 'Active', 'On Hold', 'Completed'];

export default function SitesListScreen() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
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
    if (userFilter) return userFilter;
    if (filter && SITE_FILTER_OPTIONS.includes(filter as SiteFilterOption)) {
      return filter as SiteFilterOption;
    }
    return 'All';
  }, [userFilter, filter]);

  const {
    sites,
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

  const filteredSites = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sites.filter((site) => {
      const matchesSearch =
        !query ||
        site.name.toLowerCase().includes(query) ||
        site.location.toLowerCase().includes(query) ||
        site.type.toLowerCase().includes(query) ||
        site.status.toLowerCase().includes(query);

      if (activeFilter === 'In Progress') {
        return matchesSearch && site.status === 'In Progress';
      }
      if (activeFilter === 'Active') {
        return matchesSearch && site.status !== 'Completed' && site.status !== 'On Hold';
      }
      if (activeFilter === 'On Hold') return matchesSearch && site.status === 'On Hold';
      if (activeFilter === 'Completed') return matchesSearch && site.status === 'Completed';
      return matchesSearch;
    });
  }, [sites, searchQuery, activeFilter]);

  const handleSitePress = useCallback((site: SiteItem) => {
    safePush(router, { pathname: '/(app)/sites/[id]', params: { id: site.id } });
  }, []);

  const handleEditSite = useCallback((site: SiteItem) => {
    safePush(router, { pathname: '/(app)/sites/edit', params: { id: site.id } });
  }, []);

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

  const handleAddSitePress = () => {
    safePush(router, '/(app)/sites/add');
  };

  const activeCount = useMemo(
    () => sites.filter((s) => s.status !== 'Completed' && s.status !== 'On Hold').length,
    [sites]
  );

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Sites"
        subtitle={
          activeCount > 0
            ? `${activeCount} Active Project${activeCount === 1 ? '' : 's'}`
            : 'Manage your construction projects'
        }
      />

      {/* Search Bar + Filter Select */}
      <View style={styles.searchWrap}>
        <View style={styles.searchInputWrap}>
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
          style={({ pressed }) => [styles.filterSelectBtn, pressed && styles.pressed]}
        >
          <Text style={styles.filterSelectText} numberOfLines={1}>
            {activeFilter}
          </Text>
          <ChevronDown size={15} color={Colors.light.brand} />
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
            <View style={styles.centerContainer}>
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
          <FlatList
            data={filteredSites}
            keyExtractor={siteKeyExtractor}
            initialNumToRender={10}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            renderItem={renderSiteItem}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={Colors.light.primary}
                colors={[Colors.light.primary]}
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
                <View style={{ paddingVertical: Spacing.md, alignItems: 'center' }}>
                  <ActivityIndicator size="small" color={Colors.light.primary} />
                </View>
              ) : loadMoreError ? (
                <View style={{ paddingVertical: Spacing.md, alignItems: 'center', gap: Spacing.sm }}>
                  <Text style={{ ...Typography.secondary, color: Colors.light.error }}>{loadMoreError}</Text>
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
          icon={<Plus size={16} color={Colors.light.onPrimary} strokeWidth={2} />}
          style={{ flex: 1 }}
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

          return (
            <Pressable
              key={opt}
              accessibilityRole="button"
              onPress={() => {
                setUserFilter(opt);
                setFilterModalVisible(false);
              }}
              style={({ pressed }) => [
                styles.optionRow,
                active && styles.optionRowActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.optionName, active && styles.optionNameActive]}>{opt}</Text>
              {active && <Check size={18} color={Colors.light.brand} />}
            </Pressable>
          );
        })}
      </BottomSheetModal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  searchInputWrap: {
    flex: 1,
  },
  filterSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: Spacing.smd,
    height: TouchTargets.min,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  filterSelectText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
  },
  pressed: {
    opacity: 0.75,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TouchTargets.min,
    paddingVertical: Spacing.smd,
    paddingHorizontal: Spacing.smd,
    borderRadius: Radius.md,
    marginBottom: Spacing.xs,
  },
  optionRowActive: {
    backgroundColor: Colors.light.brandBg,
  },
  optionName: {
    ...Typography.cardTitle,
    color: Colors.light.text,
  },
  optionNameActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  listContent: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: 2,
    paddingBottom: 96,
  },
});
