import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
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

export function WeeklySalarySettingsSheet({
  visible,
  siteName,
  initialPreset,
  initialStartWeekday,
  initialEndWeekday,
  saving,
  onClose,
  onSave,
}: WeeklySalarySettingsSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Weekly Salary Settings"
      subtitle={siteName}
      onClose={onClose}
      closeAccessibilityLabel="Close weekly salary settings"
      scrollable
      keyboardAware={false}
    >
      {visible ? (
        <SettingsSheetContent
          initialPreset={initialPreset}
          initialStartWeekday={initialStartWeekday}
          initialEndWeekday={initialEndWeekday}
          saving={saving}
          onSave={onSave}
        />
      ) : null}
    </BottomSheetModal>
  );
}

function SettingsSheetContent({
  initialPreset,
  initialStartWeekday,
  initialEndWeekday,
  saving,
  onSave,
}: Omit<WeeklySalarySettingsSheetProps, 'visible' | 'siteName' | 'onClose'>) {
  const theme = useTheme();
  const [preset, setPreset] = useState<SalaryWeekPreset>(initialPreset);
  const [startWeekday, setStartWeekday] = useState<number>(initialStartWeekday);
  const [endWeekday, setEndWeekday] = useState<number>(initialEndWeekday);

  const handleSelectPreset = (next: SalaryWeekPreset) => {
    setPreset(next);
    if (next === 'sunday_saturday') {
      setStartWeekday(0);
      setEndWeekday(6);
    } else if (next === 'monday_saturday') {
      setStartWeekday(1);
      setEndWeekday(6);
    }
  };

  return (
    <View className="gap-smd pb-sm">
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
              onPress={() => handleSelectPreset(opt.key)}
              className={cn(
                'flex-row items-center justify-between gap-sm rounded-md border p-smd active:opacity-pressed',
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
              {selected ? <Check size={18} color={theme.brand} /> : null}
            </Pressable>
          );
        })}
      </View>

      {preset === 'custom' && (
        <View className="gap-sm rounded-md bg-surface-muted border border-border-subtle p-smd">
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
                    onPress={() => setStartWeekday(idx)}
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
                    onPress={() => setEndWeekday(idx)}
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

      <View className="pt-xs">
        <Button
          title={saving ? 'Saving...' : 'Save Settings'}
          disabled={saving}
          onPress={() =>
            onSave({
              weekPreset: preset,
              startWeekday,
              endWeekday,
            })
          }
        />
      </View>
    </View>
  );
}
