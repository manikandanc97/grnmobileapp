import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  Pressable,
  Modal,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Plus, ChevronDown, Check, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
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
import { parseAppError } from '@/lib/errorHandler';
import { Colors, Spacing, Radius, Shadows, Typography, TouchTargets } from '@/constants/theme';

type SiteFilterOption = 'All' | 'In Progress' | 'Active' | 'On Hold' | 'Completed';
const SITE_FILTER_OPTIONS: SiteFilterOption[] = ['All', 'In Progress', 'Active', 'On Hold', 'Completed'];

export default function SitesListScreen() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const insets = useSafeAreaInsets();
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
    isCached,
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
    router.push({ pathname: '/(app)/sites/[id]', params: { id: site.id } });
  }, []);

  const handleEditSite = useCallback((site: SiteItem) => {
    router.push({ pathname: '/(app)/sites/edit', params: { id: site.id } });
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
    if (!siteToDelete) return;
    setIsDeleting(true);
    const siteName = siteToDelete.name;
    try {
      await softDeleteSite(siteToDelete.id);
      setIsDeleting(false);
      setSiteToDelete(null);
      setDeletedSiteName(siteName);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      const msg = err instanceof Error ? err.message : 'Failed to delete site.';
      setDeleteError(msg);
    }
  };

  const handleAddSitePress = () => {
    router.push('/(app)/sites/add');
  };

  const activeCount = useMemo(
    () => sites.filter((s) => s.status !== 'Completed' && s.status !== 'On Hold').length,
    [sites]
  );

  return (
    <ScreenWrapper>
      <ScreenHeader
        title="Sites"
        showMenu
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
          {isCached && (
            <OfflineIndicator
              lastUpdated={lastUpdated}
              onRetry={onRefresh}
              style={{ marginHorizontal: Spacing.md, marginBottom: Spacing.sm }}
            />
          )}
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
                <View style={{ paddingVertical: Spacing.md, alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: Colors.light.error, fontSize: 13 }}>{loadMoreError}</Text>
                  <Pressable
                    onPress={() => void loadMore()}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading more sites"
                    style={{
                      paddingHorizontal: Spacing.md,
                      paddingVertical: 8,
                      borderRadius: Radius.md,
                      backgroundColor: Colors.light.surfaceMuted,
                      borderWidth: 1,
                      borderColor: Colors.light.border,
                    }}
                  >
                    <Text style={{ color: Colors.light.primary, fontWeight: '600', fontSize: 13 }}>Retry</Text>
                  </Pressable>
                </View>
              ) : null
            }
            ListEmptyComponent={() => (
              <EmptyState
                title={sites.length === 0 ? 'No sites added yet' : 'No sites found'}
                description={
                  sites.length === 0
                    ? 'Tap the + button below to register your first project.'
                    : 'Try adjusting your search query.'
                }
                actionLabel={sites.length === 0 ? 'Add Site' : 'Clear filters'}
                onAction={
                  sites.length === 0
                    ? handleAddSitePress
                    : () => {
                        setSearchQuery('');
                        setUserFilter('All');
                      }
                }
              />
            )}
          />
        </>
      )}

      {/* Floating + Add Site Button */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add Site"
        onPress={handleAddSitePress}
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
      >
        <Plus size={26} color={Colors.light.onPrimary} strokeWidth={2.5} />
      </Pressable>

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
      <Modal
        visible={filterModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setFilterModalVisible(false)} />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Filter Sites</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close filter selector"
                onPress={() => setFilterModalVisible(false)}
                style={styles.closeBtn}
              >
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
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
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: Spacing.md,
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
    paddingHorizontal: 12,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    marginBottom: Spacing.sm,
  },
  modalTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    marginBottom: 4,
  },
  optionRowActive: {
    backgroundColor: Colors.light.brandBg,
  },
  optionName: {
    ...Typography.cardTitle,
    fontSize: 15,
    color: Colors.light.text,
  },
  optionNameActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  loadingContainer: {
    paddingHorizontal: Spacing.md,
    gap: 10,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  listContent: {
    paddingHorizontal: Spacing.md,
    paddingTop: 2,
    paddingBottom: 96,
  },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    bottom: Spacing.lg,
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.brand,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.lg,
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
});
