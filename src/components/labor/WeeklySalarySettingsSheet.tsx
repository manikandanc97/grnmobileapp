import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/primitives/text';
import { IconSizes } from '@/constants/theme';
import { getWeeklySalarySettingsState } from '@/lib/formDirtyState';
import { WEEKDAYS } from '@/lib/weeklySalaryCalculations';
import type { SalaryWeekPreset } from '@/types/database';
import { cn } from '@/lib/utils';

interface WeeklySalarySettingsSheetProps {
  visible: boolean;
  siteName: string;
  initialPreset: SalaryWeekPreset;
  initialStartWeekday: number;
  initialEndWeekday: number;
  saving: boolean;
  onClose: () => void;
  onSave: (config: {
    weekPreset: SalaryWeekPreset;
    startWeekday: number;
    endWeekday: number;
  }) => void;
}

const PRESET_OPTIONS: {
  key: SalaryWeekPreset;
  label: string;
  subtitle: string;
}[] = [
  {
    key: 'sunday_saturday',
    label: 'Sunday – Saturday',
    subtitle: '7-day cycle (Sun to Sat)',
  },
  {
    key: 'monday_saturday',
    label: 'Monday – Saturday',
    subtitle: '6-day cycle (Mon to Sat)',
  },
  {
    key: 'date_based',
    label: 'Date-based weeks',
    subtitle: '1–7, 8–14, 15–21, 22–28, and 29–month end',
  },
  {
    key: 'custom',
    label: 'Custom weekdays',
    subtitle: 'Choose recurring start and end weekdays',
  },
];

export function WeeklySalarySettingsSheet(props: WeeklySalarySettingsSheetProps) {
  if (!props.visible) return null;
  return <SettingsSheetContent {...props} />;
}

function SettingsSheetContent({
  visible,
  siteName,
  initialPreset,
  initialStartWeekday,
  initialEndWeekday,
  saving,
  onClose,
  onSave,
}: WeeklySalarySettingsSheetProps) {
  const [preset, setPreset] = useState<SalaryWeekPreset>(initialPreset);
  const [startWeekday, setStartWeekday] = useState<number>(initialStartWeekday);
  const [endWeekday, setEndWeekday] = useState<number>(initialEndWeekday);

  const { hasChanges, isSubmitDisabled } = getWeeklySalarySettingsState({
    initialPreset,
    initialStartWeekday,
    initialEndWeekday,
    preset,
    startWeekday,
    endWeekday,
    saving,
  });
  const showMutedDisabled = isSubmitDisabled && !saving;

  const footer = (
    <View className="flex-row gap-smd">
      <Button
        title="Cancel"
        variant="outline"
        onPress={onClose}
        disabled={saving}
        icon={<AppIcon name="close" size={IconSizes.sm} tone="brand" />}
        className="flex-1"
      />
      <Button
        title="Save Settings"
        loading={saving}
        loadingText="Saving..."
        disabled={isSubmitDisabled}
        icon={
          <AppIcon
            name="save"
            size={IconSizes.sm}
            tone={showMutedDisabled ? 'muted' : 'onPrimary'}
          />
        }
        onPress={() => {
          if (isSubmitDisabled) return;
          onSave({
            weekPreset: preset,
            startWeekday,
            endWeekday,
          });
        }}
        className={cn(
          'flex-1',
          showMutedDisabled && 'bg-surface-muted border border-border opacity-100',
        )}
        textClassName={showMutedDisabled ? 'text-muted' : undefined}
      />
    </View>
  );

  return (
    <BottomSheetModal
      visible={visible}
      title="Weekly Salary Settings"
      titleIcon={<AppIcon name="settings" size={IconSizes.md} tone="brand" />}
      subtitle={siteName}
      onClose={onClose}
      closeAccessibilityLabel="Close weekly salary settings"
      dismissible={!saving}
      dismissOnBackdropPress={!saving}
      confirmOnDismiss={hasChanges}
      footer={footer}
      scrollable
      keyboardAware={false}
    >
      <SettingsSheetBody
        preset={preset}
        startWeekday={startWeekday}
        endWeekday={endWeekday}
        onChangePreset={(next) => {
          setPreset(next);
          if (next === 'sunday_saturday') {
            setStartWeekday(0);
            setEndWeekday(6);
          } else if (next === 'monday_saturday') {
            setStartWeekday(1);
            setEndWeekday(6);
          }
        }}
        onChangeStartWeekday={setStartWeekday}
        onChangeEndWeekday={setEndWeekday}
      />
    </BottomSheetModal>
  );
}

function SettingsSheetBody({
  preset,
  startWeekday,
  endWeekday,
  onChangePreset,
  onChangeStartWeekday,
  onChangeEndWeekday,
}: {
  preset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
  onChangePreset: (next: SalaryWeekPreset) => void;
  onChangeStartWeekday: (day: number) => void;
  onChangeEndWeekday: (day: number) => void;
}) {
  return (
    <View className="gap-smd pt-xs pb-sm">
      <Text className="text-caption text-foreground-secondary">
        Configure how weeks are grouped for this site. Historical settlement periods remain preserved.
      </Text>

      <View className="gap-sm">
        {PRESET_OPTIONS.map((opt) => {
          const selected = preset === opt.key;
          return (
            <Pressable
              key={opt.key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChangePreset(opt.key)}
              className={cn(
                'flex-row items-center justify-between gap-sm rounded-input border p-smd active:opacity-pressed',
                selected ? 'border-brand bg-brand-bg' : 'border-border bg-surface-muted'
              )}
            >
              <View className="flex-1 min-w-0">
                <Text
                  className={cn(
                    'text-secondary font-bold',
                    selected ? 'text-brand' : 'text-foreground'
                  )}
                >
                  {opt.label}
                </Text>
                <Text className="text-caption text-foreground-secondary mt-0.5">
                  {opt.subtitle}
                </Text>
              </View>
              {selected ? <AppIcon name="confirm" size={IconSizes.md} tone="brand" /> : null}
            </Pressable>
          );
        })}
      </View>

      {preset === 'custom' && (
        <View className="gap-sm rounded-input bg-surface-muted border border-border-subtle p-smd">
          <View className="gap-xs">
            <Text className="text-caption font-bold text-foreground">Start Weekday</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-xs"
            >
              {WEEKDAYS.map((dayLabel, idx) => {
                const active = startWeekday === idx;
                return (
                  <Pressable
                    key={`start-${dayLabel}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => onChangeStartWeekday(idx)}
                    className={cn(
                      'px-smd py-xs rounded-sm border active:opacity-pressed',
                      active ? 'bg-accent-bg border-accent' : 'bg-surface border-border'
                    )}
                  >
                    <Text
                      className={cn(
                        'text-caption font-semibold',
                        active ? 'text-accent-ink font-bold' : 'text-foreground-secondary'
                      )}
                    >
                      {dayLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View className="gap-xs">
            <Text className="text-caption font-bold text-foreground">End Weekday</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="gap-xs"
            >
              {WEEKDAYS.map((dayLabel, idx) => {
                const active = endWeekday === idx;
                return (
                  <Pressable
                    key={`end-${dayLabel}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => onChangeEndWeekday(idx)}
                    className={cn(
                      'px-smd py-xs rounded-sm border active:opacity-pressed',
                      active ? 'bg-accent-bg border-accent' : 'bg-surface border-border'
                    )}
                  >
                    <Text
                      className={cn(
                        'text-caption font-semibold',
                        active ? 'text-accent-ink font-bold' : 'text-foreground-secondary'
                      )}
                    >
                      {dayLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      )}
    </View>
  );
}
