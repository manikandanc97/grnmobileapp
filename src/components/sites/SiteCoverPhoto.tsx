import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { SiteCoverImage } from '@/components/sites/SiteCoverImage';
import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { SkeletonBlock } from '@/components/ui/LoadingSkeleton';
import { IconSizes, Radius } from '@/constants/theme';
import { cn } from '@/lib/utils';

export interface SiteCoverPhotoProps {
  variant: 'form' | 'overview';
  coverImagePath?: string | null;
  fallbackUrl?: string | null;
  localUri?: string | null;
  uploading?: boolean;
  disabled?: boolean;
  showOptionalLabel?: boolean;
  onPressAction: () => void;
  onPressPreview?: () => void;
  className?: string;
}

/**
 * Shared cover photo component for Create Site, Edit Site, and Site Overview.
 * Renders a unified compact upload card when empty, a compact thumbnail row in
 * forms, and a clean full-width image with a floating edit button in overview.
 */
export function SiteCoverPhoto({
  variant,
  coverImagePath,
  fallbackUrl,
  localUri,
  uploading = false,
  disabled = false,
  showOptionalLabel = false,
  onPressAction,
  onPressPreview,
  className,
}: SiteCoverPhotoProps) {
  const hasImage = Boolean(localUri || coverImagePath || fallbackUrl);
  const isInteractionDisabled = Boolean(disabled || uploading);

  if (variant === 'overview' && hasImage) {
    return (
      <View
        className={cn(
          'rounded-card overflow-hidden relative w-full bg-surface-muted',
          className,
        )}
      >
        <Pressable
          accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
          accessibilityLabel="View site cover photo"
          disabled={isInteractionDisabled}
          onPress={onPressPreview ?? onPressAction}
          className="relative w-full active:opacity-pressed"
        >
          <SiteCoverImage
            coverImagePath={coverImagePath}
            fallbackUrl={fallbackUrl}
            localUri={localUri}
            containerStyle={{ width: '100%', aspectRatio: 16 / 9 }}
          />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit site cover photo"
          disabled={isInteractionDisabled}
          onPress={(e) => {
            e.stopPropagation();
            onPressAction();
          }}
          className={cn(
            'absolute top-xs right-xs w-touch-min h-touch-min items-center justify-center active:opacity-pressed',
            isInteractionDisabled && 'opacity-disabled',
          )}
        >
          <View className="w-touch-compact h-touch-compact rounded-full bg-backdrop items-center justify-center">
            <AppIcon name="edit" size={IconSizes.sm} tone="onPrimary" />
          </View>
        </Pressable>

        {uploading ? (
          <View className="absolute inset-0 bg-backdrop items-center justify-center gap-sm">
            <Text className="text-secondary font-semibold text-on-primary">
              Updating photo…
            </Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View
      className={cn(
        'flex-row items-center gap-smd p-smd rounded-input bg-brand-bg',
        className,
      )}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hasImage ? 'Change site cover photo' : 'Upload site cover photo'}
        accessibilityState={{ disabled: isInteractionDisabled }}
        disabled={isInteractionDisabled}
        onPress={onPressAction}
        className={cn(
          'flex-1 flex-row items-center gap-smd min-w-0 active:opacity-pressed',
          isInteractionDisabled && 'opacity-disabled',
        )}
      >
        <View className="w-14 h-14 rounded-sm overflow-hidden border border-border-subtle bg-surface items-center justify-center shrink-0 relative">
          {hasImage ? (
            <SiteCoverImage
              coverImagePath={coverImagePath}
              fallbackUrl={fallbackUrl}
              localUri={localUri}
              containerStyle={{ width: '100%', height: '100%' }}
              fallback={<AppIcon name="gallery" size={IconSizes.md} tone="brand" />}
              showErrorRetry={false}
            />
          ) : (
            <AppIcon name="imagePlus" size={IconSizes.md} tone="brand" />
          )}
          {uploading ? (
            <View className="absolute inset-0 bg-backdrop items-center justify-center">
              <SkeletonBlock width="100%" height="100%" borderRadius={Radius.sm} tone="strong" />
            </View>
          ) : null}
        </View>

        <View className="flex-1 min-w-0">
          <View className="flex-row items-center gap-xs">
            <Text variant="default" className="text-form-label text-foreground">
              Cover Photo
            </Text>
            {showOptionalLabel ? (
              <Text variant="muted" className="text-caption text-foreground-secondary">
                Optional
              </Text>
            ) : null}
          </View>
          <Text
            variant="muted"
            className="text-caption text-foreground-secondary mt-0.5"
            numberOfLines={1}
          >
            {hasImage ? 'Tap to change photo' : 'Camera or gallery'}
          </Text>
        </View>
      </Pressable>

      <Button
        size="compact"
        variant="outline"
        title={hasImage ? 'Change' : 'Upload'}
        className="min-h-touch-min"
        icon={
          <AppIcon
            name={hasImage ? 'edit' : 'camera'}
            size={IconSizes.sm}
            tone="brand"
          />
        }
        onPress={onPressAction}
        disabled={isInteractionDisabled}
      />
    </View>
  );
}
