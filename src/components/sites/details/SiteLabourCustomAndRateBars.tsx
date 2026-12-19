import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Input } from '@/components/primitives/input';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AddCustomWorkBar({
  isSaving,
  onAddCustomWork,
}: {
  isSaving: boolean;
  onAddCustomWork: (name: string, rate: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const theme = useTheme();
  const [newWorkName, setNewWorkName] = useState('');
  const [newWorkRate, setNewWorkRate] = useState('900');
  const [customWorkError, setCustomWorkError] = useState<string | null>(null);

  const handleCreate = async () => {
    const res = await onAddCustomWork(newWorkName, newWorkRate);
    if (!res.ok) {
      setCustomWorkError(res.error || 'Unable to add work name');
      return;
    }
    setCustomWorkError(null);
    setNewWorkName('');
  };

  return (
    <View className="bg-background rounded-md border border-border p-sm gap-xs">
      <Text variant="muted" className="font-bold text-heading">
        Add Reusable Work Name
      </Text>
      <View className="flex-row items-center gap-sm">
        <Input
          unstyled
          className="flex-1 h-10 px-smd rounded-sm border border-border bg-surface-muted text-foreground text-secondary font-medium"
          placeholder="e.g. Centering, Plastering"
          placeholderTextColor={theme.textMuted}
          value={newWorkName}
          onChangeText={(txt) => {
            setNewWorkName(txt);
            if (customWorkError) setCustomWorkError(null);
          }}
          maxLength={40}
          editable={!isSaving}
        />
        <Input
          unstyled
          className="w-19 h-10 px-sm rounded-sm border border-border bg-surface-muted text-foreground text-body font-bold text-center"
          placeholder="₹/day"
          placeholderTextColor={theme.textMuted}
          keyboardType="decimal-pad"
          value={newWorkRate}
          onChangeText={(txt) => setNewWorkRate(txt.replace(/[^0-9.]/g, ''))}
          editable={!isSaving}
        />
        <Pressable
          onPress={() => void handleCreate()}
          disabled={isSaving}
          accessibilityRole="button"
          accessibilityLabel="Add custom work"
          className="w-touch-min h-touch-min rounded-sm bg-brand items-center justify-center active:opacity-pressed"
        >
          <AppIcon name="add" size={IconSizes.sm} tone="onPrimary" />
        </Pressable>
      </View>
      {customWorkError ? (
        <Text variant="muted" className="text-error font-semibold">
          {customWorkError}
        </Text>
      ) : null}
    </View>
  );
}

export function WageRateEditorBar({
  roleKey,
  roleLabel,
  defaultRate,
  workerRates,
  customWorkRates,
  onChangeWorkerRate,
  onDone,
}: {
  roleKey: string;
  roleLabel: string;
  defaultRate: number;
  workerRates: Record<string, string>;
  customWorkRates: Record<string, string>;
  onChangeWorkerRate: (roleKey: string, val: string) => void;
  onDone: () => void;
}) {
  return (
    <View className="flex-row items-center gap-sm bg-surface rounded-md border border-brand px-smd py-xs">
      <Text variant="muted" className="flex-1 font-semibold text-foreground">
        {roleLabel} Wage (₹/shift):
      </Text>
      <Input
        unstyled
        className="w-20 h-10 px-sm rounded-sm border border-border bg-surface-muted text-foreground text-body font-bold text-center"
        keyboardType="decimal-pad"
        value={
          roleKey.startsWith('custom:')
            ? (customWorkRates[roleKey] ?? String(defaultRate))
            : (workerRates[roleKey] ?? String(defaultRate))
        }
        onChangeText={(txt) => onChangeWorkerRate(roleKey, txt.replace(/[^0-9.]/g, ''))}
        selectTextOnFocus
        autoFocus
      />
      <Pressable
        onPress={onDone}
        accessibilityRole="button"
        accessibilityLabel="Done editing wage rate"
        className="w-touch-min h-touch-min rounded-sm bg-brand items-center justify-center active:opacity-pressed"
      >
        <AppIcon name="confirm" size={IconSizes.sm} tone="onPrimary" />
      </Pressable>
    </View>
  );
}
