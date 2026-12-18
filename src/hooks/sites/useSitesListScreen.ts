import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { safePush, removeRouteFromHistory } from '@/lib/navigationHistory';
import { SiteItem, SiteType } from '@/types/dashboard';
import { SiteRow } from '@/types/database';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import type { SiteFormProps } from '@/components/forms/SiteForm';
import { useSites } from '@/hooks/useSites';
import { softDeleteSite } from '@/services/sites';

export type SiteFilterOption = 'All' | 'In Progress' | 'Completed' | 'On Hold' | (string & {});
export const SITE_FILTER_OPTIONS: SiteFilterOption[] = ['All', 'In Progress', 'Completed', 'On Hold'];

export function useSitesListScreen({
  filter,
  openSiteModal,
  deepLinkSiteId,
}: {
  filter?: string;
  openSiteModal?: string;
  deepLinkSiteId?: string;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const [userFilterSelection, setUserFilterSelection] = useState<{
    routeFilter?: string;
    option: SiteFilterOption;
  } | null>(null);
  const userFilter =
    userFilterSelection && userFilterSelection.routeFilter === filter
      ? userFilterSelection.option
      : null;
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
          matchedRow && matchedItem ? buildInitialData(matchedItem, matchedRow) : undefined,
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

  const handleConfirmDelete = useCallback(async () => {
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
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete site.');
    } finally {
      deletingRef.current = false;
    }
  }, [siteToDelete, isDeleting]);

  const handleAddSitePress = useCallback(() => {
    setSiteModalState({ visible: true, mode: 'create' });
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

  return {
    searchQuery,
    setSearchQuery,
    debouncedSearchQuery,
    activeFilter,
    setUserFilter,
    filterModalVisible,
    setFilterModalVisible,
    sites,
    filteredSites,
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
    siteToDelete,
    setSiteToDelete,
    isDeleting,
    showDeleteSuccess,
    setShowDeleteSuccess,
    deletedSiteName,
    deleteError,
    setDeleteError,
    resolvedSiteModalState,
    handleCloseSiteModal,
    handleSitePress,
    handleEditSite,
    handleDeleteSitePress,
    handleConfirmDelete,
    handleAddSitePress,
    listHeaderLabel,
    siteCountLabel,
  };
}
