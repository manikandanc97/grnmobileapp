import { useState, useRef, useEffect } from 'react';
import { router } from 'expo-router';
import { softDeleteSite, updateSite } from '@/services/sites';
import {
  pickAndCompressSiteImage,
  uploadAndAttachSiteCoverImage,
  removeSiteCoverImage,
} from '@/services/siteImages';
import { networkStatus } from '@/services/networkStatus';
import { offlineQueue } from '@/services/offlineQueue';
import { useAuth } from '@/providers/AuthProvider';
import { SiteItem } from '@/types/dashboard';
import { toast, createMutationAttemptId } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';
import { getTodayLocalDateStr } from '@/lib/dateUtils';
import { removeRouteFromHistory, type StackNavigationLike } from '@/lib/navigationHistory';

interface UseSiteActionsParams {
  site: SiteItem | null | undefined;
  from?: string;
  refetchSite: () => Promise<any>;
  navigation?: StackNavigationLike;
}

export function useSiteActions({ site, from, refetchSite, navigation }: UseSiteActionsParams) {
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [photoPreviewVisible, setPhotoPreviewVisible] = useState(false);
  const [showRemovePhotoConfirm, setShowRemovePhotoConfirm] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [showCompleteConfirm, setShowCompleteConfirm] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletedSiteName, setDeletedSiteName] = useState('');
  const [isDeleted, setIsDeleted] = useState(false);

  const { userId } = useAuth();
  const activeUserIdRef = useRef(userId);
  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const mountedRef = useRef(true);
  const deletingRef = useRef(false);
  const statusUpdatingRef = useRef(false);
  const photoActionRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleDeleteConfirm = async () => {
    if (!site || deletingRef.current || isDeleting) return;
    const startUserId = activeUserIdRef.current;
    deletingRef.current = true;
    setIsDeleting(true);
    setDeletedSiteName(site.name);
    try {
      setIsDeleted(true);
      await softDeleteSite(site.id);
      removeRouteFromHistory(`/(app)/sites/${site.id}`);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setShowConfirmDelete(false);
      setIsDeleting(false);
      setShowDeleteSuccess(true);
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setIsDeleting(false);
      setIsDeleted(false);
      const msg = err instanceof Error ? err.message : 'Failed to delete site.';
      setDeleteError(msg);
    } finally {
      deletingRef.current = false;
    }
  };

  const handleDeleteSuccessClose = () => {
    setShowDeleteSuccess(false);
    if (from === 'home') {
      if (navigation?.dispatch) {
        const state = navigation.getState?.();
        if (state?.type === 'stack' && typeof state.index === 'number' && state.index > 0) {
          try {
            navigation.dispatch({ type: 'POP_TO_TOP' });
          } catch {
            // Ignore if navigator does not support POP_TO_TOP
          }
        }
      }
      router.replace('/(app)');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/sites');
    }
  };

  const handleToggleSiteStatus = async (newStatus: 'Completed' | 'In Progress') => {
    if (!site || statusUpdatingRef.current || isUpdatingStatus) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId(`site-status:${site.id}`);
    statusUpdatingRef.current = true;
    setIsUpdatingStatus(true);
    try {
      await updateSite(site.id, {
        status: newStatus,
        expectedCompletion: newStatus === 'Completed' ? getTodayLocalDateStr() : '',
      });
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setShowCompleteConfirm(false);
      const isOfflineSave = offlineQueue.consumeEnqueuedOffline(site.id) || !networkStatus.getNetworkState().isConnected;
      if (isOfflineSave) {
        toast.success('Saved locally', 'Site status update will sync when online.', undefined, attemptId);
      } else if (newStatus === 'Completed') {
        toast.success('Site Completed', `"${site.name}" has been marked as completed.`, undefined, attemptId);
      } else {
        toast.success('Site Reopened', `"${site.name}" is now marked as active.`, undefined, attemptId);
      }
      await refetchSite();
    } catch (err: any) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error('Error', err?.message || 'Failed to update site status');
    } finally {
      statusUpdatingRef.current = false;
      if (mountedRef.current) setIsUpdatingStatus(false);
    }
  };

  const handleUploadPhoto = async (source: 'camera' | 'gallery') => {
    if (!site || photoActionRef.current || uploadingCover) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId(`site-photo-upload:${site.id}`);
    photoActionRef.current = true;
    try {
      const picked = await pickAndCompressSiteImage(source);
      if (!picked || !mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setUploadingCover(true);
      await uploadAndAttachSiteCoverImage(site.id, picked.uri, site.coverImagePath);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      await refetchSite();
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      toast.success('Photo Updated', 'Site cover photo saved.', undefined, attemptId);
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      appDialog.error('Upload Failed', err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      photoActionRef.current = false;
      if (mountedRef.current) setUploadingCover(false);
    }
  };

  const handleRemovePhoto = () => {
    if (!site) return;
    setShowRemovePhotoConfirm(true);
  };

  const handleConfirmRemovePhoto = async () => {
    if (!site || photoActionRef.current || uploadingCover) return;
    const startUserId = activeUserIdRef.current;
    const attemptId = createMutationAttemptId(`site-photo-remove:${site.id}`);
    photoActionRef.current = true;
    try {
      setUploadingCover(true);
      await removeSiteCoverImage(site.id, site.coverImagePath);
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      await refetchSite();
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setShowRemovePhotoConfirm(false);
      toast.success('Photo Removed', 'Site cover photo removed.', undefined, attemptId);
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== startUserId) return;
      setShowRemovePhotoConfirm(false);
      appDialog.error('Remove Failed', err instanceof Error ? err.message : 'Could not remove photo.');
    } finally {
      photoActionRef.current = false;
      if (mountedRef.current) setUploadingCover(false);
    }
  };

  return {
    photoSheetVisible,
    setPhotoSheetVisible,
    photoPreviewVisible,
    setPhotoPreviewVisible,
    showRemovePhotoConfirm,
    setShowRemovePhotoConfirm,
    uploadingCover,
    showConfirmDelete,
    setShowConfirmDelete,
    showCompleteConfirm,
    setShowCompleteConfirm,
    isUpdatingStatus,
    isDeleting,
    showDeleteSuccess,
    deleteError,
    setDeleteError,
    deletedSiteName,
    isDeleted,
    handleDeleteConfirm,
    handleDeleteSuccessClose,
    handleToggleSiteStatus,
    handleUploadPhoto,
    handleRemovePhoto,
    handleConfirmRemovePhoto,
  };
}
