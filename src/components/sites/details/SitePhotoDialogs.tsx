import React from 'react';
import { Modal, Pressable, View } from 'react-native';
import { X } from 'lucide-react-native';
import { useTheme } from '@/hooks/use-theme';
import { SiteItem } from '@/types/dashboard';
import { ConfirmDeleteDialog } from '@/components/actions/ConfirmDeleteDialog';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { SiteImageActionSheet } from '@/components/sites/SiteImageActionSheet';

interface SitePhotoDialogsProps {
  site: SiteItem;
  photoSheetVisible: boolean;
  onClosePhotoSheet: () => void;
  onTakePhoto: () => void;
  onChooseGallery: () => void;
  onRemovePhoto: () => void;
  showRemovePhotoConfirm: boolean;
  isRemovingPhoto: boolean;
  onConfirmRemovePhoto: () => void;
  onCancelRemovePhoto: () => void;
  photoPreviewVisible: boolean;
  onClosePhotoPreview: () => void;
}

export function SitePhotoDialogs({
  site,
  photoSheetVisible,
  onClosePhotoSheet,
  onTakePhoto,
  onChooseGallery,
  onRemovePhoto,
  showRemovePhotoConfirm,
  isRemovingPhoto,
  onConfirmRemovePhoto,
  onCancelRemovePhoto,
  photoPreviewVisible,
  onClosePhotoPreview,
}: SitePhotoDialogsProps) {
  const theme = useTheme();

  return (
    <>
      <ConfirmDeleteDialog
        visible={showRemovePhotoConfirm}
        title="Remove Site Photo?"
        message="This will remove the cover photo for this site."
        confirmText="Remove"
        loading={isRemovingPhoto}
        onConfirm={onConfirmRemovePhoto}
        onCancel={onCancelRemovePhoto}
      />

      <SiteImageActionSheet
        visible={photoSheetVisible}
        hasImage={Boolean(site.coverImagePath || site.imageUrl)}
        onClose={onClosePhotoSheet}
        onTakePhoto={onTakePhoto}
        onChooseGallery={onChooseGallery}
        onRemovePhoto={onRemovePhoto}
      />

      <Modal
        visible={photoPreviewVisible}
        transparent
        animationType="fade"
        onRequestClose={onClosePhotoPreview}
      >
        <View className="flex-1 bg-black/90 justify-center items-center p-md">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close full screen preview"
            onPress={onClosePhotoPreview}
            className="absolute top-12 right-5 w-touch-min h-touch-min rounded-full bg-white/15 items-center justify-center z-10"
          >
            <X size={24} color={theme.onPrimary} />
          </Pressable>
          <SiteCoverImage
            coverImagePath={site.coverImagePath}
            fallbackUrl={site.imageUrl}
            contentFit="contain"
            containerStyle={{ width: '100%', height: '75%' }}
          />
        </View>
      </Modal>
    </>
  );
}
