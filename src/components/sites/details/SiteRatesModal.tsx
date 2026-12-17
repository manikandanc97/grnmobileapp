import React from 'react';
import { ScrollView, View } from 'react-native';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { TextField } from '@/components/ui/TextField';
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
  return (
    <BottomSheetModal
      visible={visible}
      title="Update Site Daily Wage Rates"
      subtitle={`Set default daily wage rates for workers on ${siteName}.`}
      onClose={onClose}
      closeAccessibilityLabel="Close wage rates modal"
      dismissOnBackdropPress={!isSaving}
      maxHeight="85%"
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="max-h-110 my-sm"
      >
        {DEFAULT_WORKER_ROLES.map((role) => (
          <FormField
            key={role.key}
            label={`${role.label} Rate per shift (₹)`}
            className="mb-md"
          >
            <TextField
              keyboardType="number-pad"
              value={workerRates[role.key] || ''}
              onChangeText={(val) => onChangeRate(role.key, val.replace(/[^0-9.]/g, ''))}
              placeholder={`e.g. ${role.defaultRate}`}
              editable={!isSaving}
            />
          </FormField>
        ))}
      </ScrollView>

      <View className="flex-row gap-sm pt-sm border-t border-border-subtle">
        <Button
          title="Cancel"
          variant="secondary"
          onPress={onClose}
          className="flex-1"
          disabled={isSaving}
        />
        <Button
          title="Save Rates"
          loading={isSaving}
          loadingText="Saving..."
          onPress={onSave}
          className="flex-1"
          disabled={isSaving || isSaveDisabled}
        />
      </View>
    </BottomSheetModal>
  );
}
