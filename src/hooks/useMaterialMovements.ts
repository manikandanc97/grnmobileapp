import { useState, useCallback, useEffect, useRef } from 'react';
import { MaterialMovementRow } from '@/types/database';
import { getMaterialMovements, getMaterialMovementsPage } from '@/services/materials';
import { networkStatus } from '@/services/networkStatus';
import { dataSync } from '@/lib/dataSync';

export interface UseMaterialMovementsOptions {
  siteId?: string;
  searchQuery?: string;
  loadPaged?: boolean;
}

/**
 * Shared hook for loading material movements (full list for stock summary +
 * cursor-paginated movements for Movement History tab) with stale-request guards.
 */
export function useMaterialMovements({
  siteId,
  searchQuery = '',
  loadPaged = false,
}: UseMaterialMovementsOptions) {
  const [movements, setMovements] = useState<MaterialMovementRow[]>([]);
  const [pagedMovements, setPagedMovements] = useState<MaterialMovementRow[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const [loadMoreMovementsError, setLoadMoreMovementsError] = useState<string | null>(null);
  const [hasMoreMovements, setHasMoreMovements] = useState(false);

  const movementsCursorRef = useRef<{
    movementDate: string;
    createdAt: string;
    id: string;
  } | null>(null);
  const isFetchingMoreRef = useRef(false);
  const movementsReqIdRef = useRef(0);
  const pagedReqIdRef = useRef(0);
  const activeSiteRef = useRef(siteId);

  const loadMovements = useCallback(
    async (force = false) => {
      const targetSiteId = siteId;
      if (!targetSiteId) {
        setMovements([]);
        return;
      }
      const myReqId = ++movementsReqIdRef.current;
      try {
        const rows = await getMaterialMovements(targetSiteId, undefined, force);
        if (
          movementsReqIdRef.current !== myReqId ||
          activeSiteRef.current !== targetSiteId
        ) {
          return;
        }
        setMovements(rows);
      } catch {
        // Handled by caller / offline cache
      }
    },
    [siteId],
  );

  const loadPagedMovements = useCallback(async () => {
    const targetSiteId = siteId;
    if (!targetSiteId) {
      setPagedMovements([]);
      setHasMoreMovements(false);
      movementsCursorRef.current = null;
      return;
    }
    const myReqId = ++pagedReqIdRef.current;
    setMovementsLoading(true);
    setLoadMoreMovementsError(null);
    movementsCursorRef.current = null;
    try {
      if (networkStatus.getNetworkState().isConnected) {
        const page = await getMaterialMovementsPage({
          siteId: targetSiteId,
          searchQuery: searchQuery || undefined,
          limit: 20,
        });
        if (pagedReqIdRef.current !== myReqId || activeSiteRef.current !== targetSiteId) {
          return;
        }
        movementsCursorRef.current = page.nextCursor;
        setHasMoreMovements(page.hasMore);
        setPagedMovements(page.items);
      } else {
        const allMv = await getMaterialMovements(targetSiteId);
        if (pagedReqIdRef.current !== myReqId || activeSiteRef.current !== targetSiteId) {
          return;
        }
        const q = searchQuery.toLowerCase();
        const filtered = q
          ? allMv.filter(
              (m) =>
                m.material_name.toLowerCase().includes(q) ||
                m.movement_type.toLowerCase().includes(q) ||
                (m.remarks || '').toLowerCase().includes(q),
            )
          : allMv;
        setHasMoreMovements(false);
        movementsCursorRef.current = null;
        setPagedMovements(filtered);
      }
    } catch (err) {
      if (pagedReqIdRef.current === myReqId) {
        setLoadMoreMovementsError(
          err instanceof Error ? err.message : 'Failed to load movement history.',
        );
      }
    } finally {
      if (pagedReqIdRef.current === myReqId) {
        setMovementsLoading(false);
      }
    }
  }, [siteId, searchQuery]);

  const loadMoreMovements = useCallback(async () => {
    const targetSiteId = siteId;
    if (
      !targetSiteId ||
      !hasMoreMovements ||
      isFetchingMoreRef.current ||
      !movementsCursorRef.current
    ) {
      return;
    }
    if (!networkStatus.getNetworkState().isConnected) return;
    const myReqId = pagedReqIdRef.current;
    isFetchingMoreRef.current = true;
    setLoadingMoreMovements(true);
    setLoadMoreMovementsError(null);
    try {
      const page = await getMaterialMovementsPage({
        siteId: targetSiteId,
        searchQuery: searchQuery || undefined,
        cursorDate: movementsCursorRef.current.movementDate,
        cursorCreatedAt: movementsCursorRef.current.createdAt,
        cursorId: movementsCursorRef.current.id,
        limit: 20,
      });
      if (pagedReqIdRef.current !== myReqId || activeSiteRef.current !== targetSiteId) {
        return;
      }
      movementsCursorRef.current = page.nextCursor;
      setHasMoreMovements(page.hasMore);
      setPagedMovements((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...page.items.filter((m) => !seen.has(m.id))];
      });
    } catch (err) {
      if (pagedReqIdRef.current === myReqId) {
        setLoadMoreMovementsError(
          err instanceof Error ? err.message : 'Failed to load more movements.',
        );
      }
    } finally {
      setLoadingMoreMovements(false);
      isFetchingMoreRef.current = false;
    }
  }, [siteId, hasMoreMovements, searchQuery]);

  useEffect(() => {
    activeSiteRef.current = siteId;
    movementsReqIdRef.current += 1;
    pagedReqIdRef.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMovements([]);
    setPagedMovements([]);
    movementsCursorRef.current = null;
    setHasMoreMovements(false);
    void loadMovements(false);
  }, [siteId, loadMovements]);

  useEffect(() => {
    if (!siteId) return;
    const unsub = dataSync.subscribe('materials', () => {
      void loadMovements(true);
    });
    return unsub;
  }, [siteId, loadMovements]);

  useEffect(() => {
    if (loadPaged) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void loadPagedMovements();
    }
  }, [loadPaged, loadPagedMovements]);

  return {
    movements,
    pagedMovements,
    movementsLoading,
    loadingMoreMovements,
    loadMoreMovementsError,
    hasMoreMovements,
    loadMovements,
    loadPagedMovements,
    loadMoreMovements,
  };
}
