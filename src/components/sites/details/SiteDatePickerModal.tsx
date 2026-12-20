import React, { useCallback, useMemo } from 'react';
import { Pressable, View } from 'react-native';
import DateTimePicker, { type CalendarDay } from 'react-native-ui-datepicker';
import dayjs from 'dayjs';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import {
  formatDateDisplay,
  getTodayLocalDateStr,
  getYesterdayLocalDateStr,
} from '@/lib/dateUtils';
import { datePickerStyles } from '@/constants/datePickerTheme';
import { ButtonTokens } from '@/constants/theme';

interface SiteDatePickerModalProps {
  visible: boolean;
  selectedDate: string;
  siteStartDate?: string | null;
  workedDates?: ReadonlySet<string>;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

function toYmdKey(raw: unknown): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
    const parsed = dayjs(trimmed);
    return parsed.isValid() ? parsed.format('YYYY-MM-DD') : null;
  }
  const parsed = dayjs(raw as string | number | Date);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : null;
}

export function SiteDatePickerModal({
  visible,
  selectedDate,
  siteStartDate,
  workedDates,
  onSelectDate,
  onClose,
}: SiteDatePickerModalProps) {
  const theme = useTheme();
  const todayStr = getTodayLocalDateStr();
  const yesterdayStr = getYesterdayLocalDateStr();

  const normalizedStartDate = useMemo(() => toYmdKey(siteStartDate), [siteStartDate]);
  const hasWorkedDates = Boolean(workedDates && workedDates.size > 0);
  const showLegend = Boolean(normalizedStartDate || hasWorkedDates);

  const renderDay = useCallback(
    (day: CalendarDay) => {
      const dayKey = toYmdKey(day.date);
      const isWorkDay = !day.isDisabled && Boolean(dayKey && workedDates?.has(dayKey));
      const isStartDay = Boolean(dayKey && normalizedStartDate && dayKey === normalizedStartDate);
      const showDots = isWorkDay || isStartDay;

      const labelColor = day.isSelected
        ? theme.onPrimary
        : day.isToday
          ? theme.brand
          : theme.text;
      const labelOpacity = day.isSelected || day.isToday
        ? 1
        : day.isDisabled
          ? 0.25
          : day.isCurrentMonth
            ? 1
            : 0.35;

      return (
        <View
          style={{
            width: 38,
            height: 38,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{
              fontSize: 14,
              fontWeight: day.isSelected || day.isToday ? '700' : '500',
              color: labelColor,
              opacity: labelOpacity,
              textAlign: 'center',
              includeFontPadding: false,
            }}
          >
            {day.text}
          </Text>
          {showDots ? (
            <View
              style={{
                position: 'absolute',
                bottom: 4,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 2,
                opacity: day.isCurrentMonth || day.isSelected ? 1 : 0.35,
              }}
            >
              {isStartDay ? (
                <View
                  style={{
                    width: 4.5,
                    height: 4.5,
                    borderRadius: 3,
                    backgroundColor: theme.accent,
                    borderWidth: day.isSelected ? 0.75 : 0,
                    borderColor: theme.onPrimary,
                  }}
                />
              ) : null}
              {isWorkDay ? (
                <View
                  style={{
                    width: 4,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: day.isSelected ? theme.onPrimary : theme.brand,
                  }}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      );
    },
    [normalizedStartDate, theme.accent, theme.brand, theme.onPrimary, theme.text, workedDates],
  );

  return (
    <BottomSheetModal
      visible={visible}
      title="Select Site Date"
      subtitle={formatDateDisplay(selectedDate)}
      onClose={onClose}
      closeAccessibilityLabel="Close date picker"
      maxHeight="85%"
      keyboardAware={false}
    >
      <View className="py-sm">
        <DateTimePicker
          mode="single"
          date={dayjs(selectedDate).toDate()}
          maxDate={dayjs().toDate()}
          styles={datePickerStyles}
          components={{
            Day: renderDay,
            IconNext: <ChevronRight size={18} color={theme.text} />,
            IconPrev: <ChevronLeft size={18} color={theme.text} />,
          }}
          onChange={(params: { date?: unknown }) => {
            if (params.date) {
              const chosen = dayjs(params.date as string | number | Date).format('YYYY-MM-DD');
              onSelectDate(chosen > todayStr ? todayStr : chosen);
              onClose();
            }
          }}
        />
        {showLegend ? (
          <View className="flex-row items-center justify-center gap-md pt-xs">
            {normalizedStartDate ? (
              <View className="flex-row items-center gap-xs">
                <View
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: theme.accent }}
                />
                <Text className="text-caption text-foreground-secondary">Site start</Text>
              </View>
            ) : null}
            {hasWorkedDates ? (
              <View className="flex-row items-center gap-xs">
                <View
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: theme.brand }}
                />
                <Text className="text-caption text-foreground-secondary">Work logged</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View className="flex-row items-center justify-end gap-sm pt-sm border-t border-border-subtle">
        <Pressable
          className={cn(
            'px-smd py-1.5 rounded-full border',
            selectedDate === todayStr
              ? 'bg-brand-bg border-brand'
              : 'bg-surface-muted border-border',
          )}
          onPress={() => {
            onSelectDate(todayStr);
            onClose();
          }}
        >
          <Text
            variant="muted"
            className={cn(
              'font-semibold',
              selectedDate === todayStr ? 'text-brand font-bold' : 'text-foreground-secondary',
            )}
          >
            Today
          </Text>
        </Pressable>

        <Pressable
          className={cn(
            'px-smd py-1.5 rounded-full border',
            selectedDate === yesterdayStr
              ? 'bg-brand-bg border-brand'
              : 'bg-surface-muted border-border',
          )}
          onPress={() => {
            onSelectDate(yesterdayStr);
            onClose();
          }}
        >
          <Text
            variant="muted"
            className={cn(
              'font-semibold',
              selectedDate === yesterdayStr ? 'text-brand font-bold' : 'text-foreground-secondary',
            )}
          >
            Yesterday
          </Text>
        </Pressable>

        <Button
          title="Cancel"
          variant="ghost"
          size="compact"
          icon={<AppIcon name="close" size={ButtonTokens.compactIconSize} tone="brand" />}
          onPress={onClose}
        />
      </View>
    </BottomSheetModal>
  );
}
