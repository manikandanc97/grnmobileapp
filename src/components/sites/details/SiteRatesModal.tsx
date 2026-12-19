import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  BottomSheetModal,
  BottomSheetScrollView,
} from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
import { IconSizes } from '@/constants/theme';
import { cn } from '@/lib/utils';
import { DEFAULT_WORKER_ROLES } from '@/services/siteLabor';

interface SiteRatesModalProps {
  visible: boolean;
  siteName: string;
  workerRates: Record<string, string>;
  isSaving: boolean;
  isSaveDisabled?: boolean;
  onChangeRate: (roleKey: string, value: string) => void;
  onClose: () => void;
  onSave: () => void;
}

export function SiteRatesModal({
  visible,
  siteName,
  workerRates,
  isSaving,
  isSaveDisabled = false,
  onChangeRate,
  onClose,
  onSave,
}: SiteRatesModalProps) {
  const isSubmitDisabled = isSaving || isSaveDisabled;
  const showMutedDisabled = isSubmitDisabled && !isSaving;

  const footer = (
    <View className="flex-row gap-smd">
      <Button
        title="Cancel"
        variant="outline"
        onPress={onClose}
        icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
        className="flex-1"
        disabled={isSaving}
      />
      <Button
        title="Save Rates"
        loading={isSaving}
        loadingText="Saving..."
        onPress={onSave}
        icon={
          <AppIcon
            name="save"
            size={IconSizes.sm}
            tone={showMutedDisabled ? 'muted' : 'onPrimary'}
          />
        }
        className={cn(
          'flex-1',
          showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
        )}
        textClassName={showMutedDisabled ? 'text-muted' : undefined}
        disabled={isSubmitDisabled}
      />
    </View>
  );

  return (
    <BottomSheetModal
      visible={visible}
      title="Daily Wage Rates"
      titleIcon={<AppIcon name="currency" size={IconSizes.md} tone="brand" />}
      subtitle={`Default shift rates • ${siteName}`}
      onClose={onClose}
      closeAccessibilityLabel="Close wage rates modal"
      dismissible={!isSaving}
      dismissOnBackdropPress={!isSaving}
      footer={footer}
      maxHeight="85%"
    >
      <BottomSheetScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="flex-initial pt-xs"
      >
        {DEFAULT_WORKER_ROLES.map((role) => (
          <FormField
            key={role.key}
            label={`${role.label} Rate per shift (₹)`}
            className="mb-smd"
          >
            <TextField
              keyboardType="number-pad"
              value={workerRates[role.key] || ''}
              onChangeText={(val) => onChangeRate(role.key, val.replace(/[^0-9.]/g, ''))}
              placeholder={`e.g. ${role.defaultRate}`}
              leftIcon={<AppIcon name="currency" size={IconSizes.md} tone="brand" />}
              editable={!isSaving}
            />
          </FormField>
        ))}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
}
