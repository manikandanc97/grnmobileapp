import { useState } from 'react';
import { router } from 'expo-router';
import { softDeleteSite, updateSite } from '@/services/sites';
import {
  pickAndCompressSiteImage,
  uploadAndAttachSiteCoverImage,
  removeSiteCoverImage,
} from '@/services/siteImages';
import { SiteItem } from '@/types/dashboard';
import { toast } from '@/lib/toast';
import { appDialog } from '@/lib/appDialog';

interface UseSiteActionsParams {
  site: SiteItem | null | undefined;
  from?: string;
  refetchSite: () => Promise<any>;
}

export function useSiteActions({ site, from, refetchSite }: UseSiteActionsParams) {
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

  const handleDeleteConfirm = async () => {
    if (!site) return;
    setIsDeleting(true);
    setDeletedSiteName(site.name);
    try {
      setIsDeleted(true);
      await softDeleteSite(site.id);
      setShowConfirmDelete(false);
      setIsDeleting(false);
      setShowDeleteSuccess(true);
    } catch (err) {
      setIsDeleting(false);
      setIsDeleted(false);
      const msg = err instanceof Error ? err.message : 'Failed to delete site.';
      setDeleteError(msg);
    }
  };

  const handleDeleteSuccessClose = () => {
    setShowDeleteSuccess(false);
    if (from === 'home') {
      router.replace('/(app)');
    } else {
      router.replace('/(app)/sites');
    }
  };

  const handleToggleSiteStatus = async (newStatus: 'Completed' | 'In Progress') => {
    if (!site) return;
    setIsUpdatingStatus(true);
    try {
      await updateSite(site.id, { status: newStatus });
      setShowCompleteConfirm(false);
      if (newStatus === 'Completed') {
        toast.success('Site Completed', `"${site.name}" has been marked as completed.`);
      } else {
        toast.success('Site Reopened', `"${site.name}" is now marked as active.`);
      }
      await refetchSite();
    } catch (err: any) {
      appDialog.error('Error', err?.message || 'Failed to update site status');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleUploadPhoto = async (source: 'camera' | 'gallery') => {
    if (!site) return;
    try {
      const picked = await pickAndCompressSiteImage(source);
      if (!picked) return;
      setUploadingCover(true);
      await uploadAndAttachSiteCoverImage(site.id, picked.uri, site.coverImagePath);
      await refetchSite();
      toast.success('Photo Updated', 'Site cover photo saved.');
    } catch (err) {
      appDialog.error('Upload Failed', err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleRemovePhoto = () => {
    if (!site) return;
    setShowRemovePhotoConfirm(true);
  };

  const handleConfirmRemovePhoto = async () => {
    if (!site) return;
    try {
      setUploadingCover(true);
      await removeSiteCoverImage(site.id, site.coverImagePath);
      await refetchSite();
      setShowRemovePhotoConfirm(false);
      toast.success('Photo Removed', 'Site cover photo removed.');
    } catch (err) {
      setShowRemovePhotoConfirm(false);
      appDialog.error('Remove Failed', err instanceof Error ? err.message : 'Could not remove photo.');
    } finally {
      setUploadingCover(false);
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
