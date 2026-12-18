import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { AppButton } from '@/components/ui/Button';
import { DialogModal } from '@/components/ui/DialogModal';
import { IconSizes } from '@/constants/theme';

export interface SignOutConfirmDialogProps {
  visible: boolean;
  userName?: string;
  userEmail?: string;
  pendingOfflineCount?: number;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

export function SignOutConfirmDialog({
  visible,
  userName,
  userEmail,
  pendingOfflineCount = 0,
  loading = false,
  onConfirm,
  onCancel,
  testID = 'sign-out-confirm-dialog',
}: SignOutConfirmDialogProps) {
  const initials = (userName || userEmail || 'GR')
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <DialogModal
      visible={visible}
      onDismiss={onCancel}
      dismissable={!loading}
      backdropOpacity={0.55}
      testID={testID}
    >
      <View className="w-14 h-14 rounded-full bg-error-bg border border-error/20 items-center justify-center self-center mb-md">
        <AppIcon name="signOut" size={IconSizes.lg} tone="error" />
      </View>

      <Text
        variant="h4"
        className="text-heading text-center mb-xs"
        accessibilityRole="header"
      >
        Sign out?
      </Text>

      <Text
        variant="default"
        className="text-foreground-secondary text-center mb-md"
        accessibilityRole="text"
      >
        You can sign in again whenever you need to manage your sites.
      </Text>

      {pendingOfflineCount > 0 ? (
        <View
          className="bg-warning-bg border border-warning/30 rounded-md p-smd mb-md"
          accessibilityRole="alert"
        >
          <Text variant="muted" className="text-warning font-semibold">
            You have {pendingOfflineCount} unsynchronized offline change
            {pendingOfflineCount === 1 ? '' : 's'}. They will remain safely queued on this device
            for your account until you sign back in and sync.
          </Text>
        </View>
      ) : null}

      {userName || userEmail ? (
        <View className="flex-row items-center gap-smd bg-background border border-border rounded-md p-smd mb-lg">
          <View className="w-9 h-9 rounded-full bg-primary-bg items-center justify-center">
            <Text variant="small" className="text-brand font-bold">
              {initials}
            </Text>
          </View>
          <View className="flex-1 min-w-0">
            {userName ? (
              <Text variant="small" className="text-heading font-semibold" numberOfLines={1}>
                {userName}
              </Text>
            ) : null}
            {userEmail ? (
              <Text variant="muted" className="text-foreground-secondary" numberOfLines={1}>
                {userEmail}
              </Text>
            ) : null}
          </View>
          <View className="flex-row items-center gap-xs bg-success-bg px-sm py-xs rounded-full">
            <View className="w-1.5 h-1.5 rounded-full bg-success" />
            <Text className="text-label text-success">
              Active
            </Text>
          </View>
        </View>
      ) : (
        <View className="mb-sm" />
      )}

      <View className="flex-row gap-smd">
        <AppButton
          testID={`${testID}-cancel-button`}
          title="Cancel"
          variant="secondary"
          onPress={onCancel}
          disabled={loading}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="default" />}
          className="flex-1"
        />
        <AppButton
          testID={`${testID}-confirm-button`}
          title="Sign Out"
          variant="destructive"
          onPress={onConfirm}
          loading={loading}
          loadingText="Signing out…"
          disabled={loading}
          icon={<AppIcon name="signOut" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      </View>
    </DialogModal>
  );
}
