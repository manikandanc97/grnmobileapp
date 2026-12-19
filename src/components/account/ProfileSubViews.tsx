import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { TextField } from '@/components/ui/TextField';
import { Button } from '@/components/ui/Button';
import { BrandMark } from '@/components/brand/BrandMark';
import { normalizeCollapsedText } from '@/lib/formDirtyState';
import { cn } from '@/lib/utils';
import { IconSizes } from '@/constants/theme';

export function ProfileEditView({
  nameInput,
  displayName,
  isSavingName,
  onChangeName,
  onCancel,
  onSave,
}: {
  nameInput: string;
  displayName: string;
  isSavingName: boolean;
  onChangeName: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const normalizedInput = normalizeCollapsedText(nameInput);
  const normalizedDisplay = normalizeCollapsedText(displayName);
  const isSaveDisabled = !normalizedInput || normalizedInput === normalizedDisplay || isSavingName;
  const showMutedDisabled = isSaveDisabled && !isSavingName;

  return (
    <View className="pt-xs pb-sm gap-smd">
      <Text variant="small" className="text-foreground-secondary">
        This name will appear on your home page and profile.
      </Text>
      <TextField
        value={nameInput}
        onChangeText={onChangeName}
        placeholder="Full name"
        leftIcon={<AppIcon name="party" size={IconSizes.md} tone="secondary" />}
        autoCapitalize="words"
        autoCorrect={false}
        autoFocus
        maxLength={60}
        editable={!isSavingName}
        onSubmitEditing={() => {
          if (!isSaveDisabled) onSave();
        }}
      />
      <View className="flex-row gap-smd mt-xs">
        <Button
          title="Cancel"
          variant="outline"
          onPress={onCancel}
          disabled={isSavingName}
          icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
        />
        <Button
          title="Save"
          onPress={onSave}
          loading={isSavingName}
          disabled={isSaveDisabled}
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
        />
      </View>
    </View>
  );
}

export function ProfileAboutView({ appVersion }: { appVersion: string }) {
  return (
    <View className="items-center py-md px-sm">
      <View className="w-18 h-18 rounded-lg bg-surface items-center justify-center border-medium border-border-subtle mb-md shadow-md">
        <BrandMark size={72} showName={false} />
      </View>
      <Text variant="h2" className="text-heading mb-xs">
        GRN
      </Text>
      <Text variant="default" className="text-foreground-secondary text-center mb-md">
        Construction management made simple.
      </Text>
      <View className="bg-surface-muted px-md py-xs rounded-md mb-lg">
        <Text variant="muted" className="font-semibold text-foreground-secondary">
          Version {appVersion}
        </Text>
      </View>
      <Text variant="small" className="text-foreground-secondary text-center mb-lg">
        Record site materials, daily attendance, expenses and site accounts. Open a site to
        view its daily summary and budget.
      </Text>
      <Text variant="muted" className="text-center text-muted leading-5">
        © {new Date().getFullYear()} GRN Constructions Pvt. Ltd.{'\n'}
        All rights reserved.
      </Text>
    </View>
  );
}
