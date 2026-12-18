import { useState, useEffect, useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { MaterialItem } from '@/types/dashboard';
import { getMaterialById } from '@/services/materials';
import { dataSync } from '@/lib/dataSync';
import { useAuth } from '@/providers/AuthProvider';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export interface UseMaterialDetailsResult {
  material: MaterialItem | null;
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  isCached: boolean;
  lastUpdated: string | null;
  refetch: (isSilent?: boolean) => Promise<void>;
}

export function useMaterialDetails(id: string | undefined): UseMaterialDetailsResult {
  const { userId } = useAuth();
  const { isOffline } = useNetworkStatus();

  const [material, setMaterial] = useState<MaterialItem | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(id));
  const [error, setError] = useState<string | null>(id ? null : 'Invalid material ID provided.');
  const [isCached, setIsCached] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);

  const loadDetail = useCallback(async (targetId: string, isSilent = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (!isSilent) {
      setLoading(true);
    }
    setError(null);

    try {
      const data = await getMaterialById(targetId, userId);
      if (isMountedRef.current) {
        if (!data) {
          setMaterial(null);
          setError('Material not found.');
        } else {
          setMaterial(data);
          setIsCached(isOffline);
          setLastUpdated(data.createdAt || data.lastUpdated || null);
        }
      }
    } catch (err) {
      if (isMountedRef.current) {
        const message = err instanceof Error ? err.message : 'Unable to load material details.';
        setError(message);
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
      isFetchingRef.current = false;
    }
  }, [userId, isOffline]);

  useEffect(() => {
    if (!id) return;
    isMountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadDetail(id);
    return () => {
      isMountedRef.current = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id) return;

    const unsubscribe = dataSync.subscribe('materials', (event) => {
      if (event.action === 'update' && event.payload.id === id) {
        setMaterial(event.payload);
      } else if (event.action === 'delete' && event.payload.id === id) {
        setMaterial(null);
        setError('Material has been deleted.');
      } else if (event.action === 'invalidate') {
        loadDetail(id, true);
      }
    });

    return unsubscribe;
  }, [id, loadDetail]);

  useFocusEffect(
    useCallback(() => {
      if (id && dataSync.isStale('materials')) {
        loadDetail(id, true);
      }
    }, [id, loadDetail]),
  );

  const refetch = useCallback(
    async (isSilent?: boolean) => {
      if (!id) return;
      const silent = isSilent ?? (material !== null);
      await loadDetail(id, silent);
    },
    [id, loadDetail, material],
  );

  return {
    material,
    loading,
    error,
    isOffline,
    isCached,
    lastUpdated,
    refetch,
  };
}
