import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import {
  DEFAULT_SUGGESTION_LIMIT,
  getExactMaterialRateSuggestion,
  mergeSuggestionIndexes,
  normalizeSuggestionKey,
  rankSuggestions,
  type AccountSuggestionIndex,
  type MaterialUnitRateSuggestion,
  type RankedSuggestion,
  type SuggestionField,
} from '@/lib/expenseSuggestions';
import {
  loadAccountSuggestionIndex,
  recordSavedExpenseSuggestions,
  searchRemoteExpenseSuggestions,
} from '@/services/expenseSuggestions';

const EMPTY_INDEX: AccountSuggestionIndex = {
  descriptions: [],
  suppliers: [],
  cachedAt: '',
};

const REMOTE_SEARCH_DEBOUNCE_MS = 250;

export function useExpenseSuggestions(currentSiteId?: string) {
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [index, setIndex] = useState<AccountSuggestionIndex>(EMPTY_INDEX);
  const [loading, setLoading] = useState<boolean>(Boolean(userId));
  const [searchingField, setSearchingField] = useState<SuggestionField | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSearchTokenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!userId) {
      return;
    }

    loadAccountSuggestionIndex({ userId })
      .then((res) => {
        if (!active) return;
        setIndex(res.index);
      })
      .catch(() => {
        // Non-fatal: fallback to empty index
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, isOffline]);

  const effectiveIndex = userId ? index : EMPTY_INDEX;
  const effectiveLoading = Boolean(userId) && loading;

  const cancelPendingSearch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    activeSearchTokenRef.current += 1;
    setSearchingField(null);
  }, []);

  const scheduleRemoteSearch = useCallback(
    (field: SuggestionField, query: string) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const normalized = normalizeSuggestionKey(query);
      if (!userId || isOffline || normalized.length < 2) {
        setSearchingField(null);
        return;
      }

      const token = ++activeSearchTokenRef.current;
      debounceTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || activeSearchTokenRef.current !== token) return;
        setSearchingField(field);
        searchRemoteExpenseSuggestions({ field, query, userId })
          .then((remoteIndex) => {
            if (!mountedRef.current || activeSearchTokenRef.current !== token) return;
            if (remoteIndex.descriptions.length > 0 || remoteIndex.suppliers.length > 0) {
              setIndex((prev) => mergeSuggestionIndexes(prev, remoteIndex));
            }
          })
          .catch(() => {
            // Non-fatal: local cache remains usable
          })
          .finally(() => {
            if (mountedRef.current && activeSearchTokenRef.current === token) {
              setSearchingField(null);
            }
          });
      }, REMOTE_SEARCH_DEBOUNCE_MS);
    },
    [userId, isOffline],
  );

  const getSuggestions = useCallback(
    (
      field: SuggestionField,
      query: string,
      limit = DEFAULT_SUGGESTION_LIMIT,
    ): RankedSuggestion[] => {
      const entries =
        field === 'description' ? effectiveIndex.descriptions : effectiveIndex.suppliers;
      return rankSuggestions(entries, query, currentSiteId, limit);
    },
    [effectiveIndex, currentSiteId],
  );

  const getExactUnitRateSuggestion = useCallback(
    (description: string): MaterialUnitRateSuggestion | null => {
      return getExactMaterialRateSuggestion(
        effectiveIndex.descriptions,
        description,
        currentSiteId,
      );
    },
    [effectiveIndex, currentSiteId],
  );

  const recordSavedEntry = useCallback(
    async (params: {
      siteId?: string | null;
      description?: string | null;
      supplierName?: string | null;
      date?: string | null;
      unit?: string | null;
      rate?: number | null;
    }) => {
      if (!userId) return;
      try {
        const updated = await recordSavedExpenseSuggestions({
          userId,
          ...params,
        });
        if (mountedRef.current) {
          setIndex(updated);
        }
      } catch {
        // Non-fatal cache update error
      }
    },
    [userId],
  );

  return {
    loading: effectiveLoading,
    searchingField,
    isOffline,
    getSuggestions,
    getExactUnitRateSuggestion,
    scheduleRemoteSearch,
    cancelPendingSearch,
    recordSavedEntry,
  };
}
