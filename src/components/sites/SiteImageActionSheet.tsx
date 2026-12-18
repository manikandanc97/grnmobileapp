import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { IconSizes } from '@/constants/theme';

interface SiteImageActionSheetProps {
  visible: boolean;
  hasImage: boolean;
  onTakePhoto: () => void;
  onChooseGallery: () => void;
  onRemovePhoto?: () => void;
  onClose: () => void;
}

export function SiteImageActionSheet({
  visible,
  hasImage,
  onTakePhoto,
  onChooseGallery,
  onRemovePhoto,
  onClose,
}: SiteImageActionSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Site Cover Photo"
      onClose={onClose}
      closeAccessibilityLabel="Close photo options"
      keyboardAware={false}
    >
      <View className="gap-xs pt-xs pb-sm">
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            onTakePhoto();
          }}
          className="flex-row items-center gap-smd py-smd px-sm rounded-md active:bg-surface-muted min-h-touch-min"
        >
          <View className="w-9.5 h-9.5 rounded-sm bg-brand-bg items-center justify-center">
            <AppIcon name="camera" size={IconSizes.md} tone="brand" />
          </View>
          <Text variant="large" className="text-heading">
            Take Photo
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            onChooseGallery();
          }}
          className="flex-row items-center gap-smd py-smd px-sm rounded-md active:bg-surface-muted min-h-touch-min"
        >
          <View className="w-9.5 h-9.5 rounded-sm bg-success-bg items-center justify-center">
            <AppIcon name="gallery" size={IconSizes.md} tone="success" />
          </View>
          <Text variant="large" className="text-heading">
            Choose from Gallery
          </Text>
        </Pressable>

        {hasImage && onRemovePhoto ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onRemovePhoto();
            }}
            className="flex-row items-center gap-smd py-smd px-sm rounded-md active:bg-error-bg min-h-touch-min"
          >
            <View className="w-9.5 h-9.5 rounded-sm bg-error-bg items-center justify-center">
              <AppIcon name="delete" size={IconSizes.md} tone="error" />
            </View>
            <Text variant="large" className="text-error">
              Remove Photo
            </Text>
          </Pressable>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}
