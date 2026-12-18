import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { Money } from '@/components/ui/Money';
import { IconSizes } from '@/constants/theme';
import { formatDate, parseSafeDate } from '@/lib/dateUtils';
import type { ReportListItem, SmartSearchEntry } from '@/lib/smartSearch';

export function formatShortDate(dateStr: string): string {
  const trimmed = (dateStr ?? '').trim();
  if (!trimmed) return '—';
  const parsed = parseSafeDate(trimmed);
  return parsed ? formatDate(parsed, 'dd MMM yyyy') : trimmed;
}

function formatSectionDateLabel(dateStr: string, todayStr: string, yesterdayStr: string): string {
  const trimmed = (dateStr ?? '').trim();
  if (!trimmed) return 'Unknown Date';
  const formatted = formatShortDate(trimmed);
  if (trimmed === todayStr) return `Today · ${formatted}`;
  if (trimmed === yesterdayStr) return `Yesterday · ${formatted}`;
  return formatted;
}

function formatEntryQuantity(quantity: number | null, unit: string | null): string | null {
  if (quantity === null || !Number.isFinite(quantity)) return null;
  const trimmedUnit = unit?.trim();
  return trimmedUnit ? `${quantity} ${trimmedUnit}` : String(quantity);
}

function EntryIcon({ entryKind }: { entryKind: SmartSearchEntry['entryKind'] }) {
  if (entryKind === 'labour_wages') {
    return <AppIcon name="tabLabour" size={IconSizes.sm} tone="brand" />;
  }
  if (entryKind === 'material_purchase' || entryKind === 'material_legacy') {
    return <AppIcon name="materials" size={IconSizes.sm} tone="brand" />;
  }
  return <AppIcon name="receipt" size={IconSizes.sm} tone="brand" />;
}

export function SmartSearchResultRow({
  item,
  todayDateStr,
  yesterdayDateStr,
  onSelectEntry,
}: {
  item: ReportListItem;
  todayDateStr: string;
  yesterdayDateStr: string;
  onSelectEntry: (entry: SmartSearchEntry) => void;
}) {
  if (item.type === 'header') {
    return (
      <View className="flex-row items-center justify-between pt-sm pb-xs px-xs">
        <Text className="text-label text-foreground-secondary" numberOfLines={1}>
          {formatSectionDateLabel(item.date, todayDateStr, yesterdayDateStr)}
        </Text>
        <Text className="text-caption text-muted tabular-nums">
          {item.count} {item.count === 1 ? 'entry' : 'entries'}
        </Text>
      </View>
    );
  }

  const entry = item.entry;
  const quantityLabel = formatEntryQuantity(entry.quantity, entry.unit);
  const hasMeta = Boolean(entry.sellerName || quantityLabel);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View details for ${entry.description}`}
      onPress={() => onSelectEntry(entry)}
      className="flex-row items-center gap-smd bg-surface rounded-card p-smd border border-border active:opacity-pressed"
    >
      <View className="w-touch-compact h-touch-compact rounded-sm bg-brand-bg items-center justify-center shrink-0">
        <EntryIcon entryKind={entry.entryKind} />
      </View>

      <View className="flex-1 gap-0.5 min-w-0">
        <Text className="text-card-title text-foreground" numberOfLines={2}>
          {entry.description}
        </Text>

        <View className="flex-row items-start gap-xs">
          <AppIcon name="location" size={IconSizes.xs} tone="brand" />
          <Text className="text-caption font-semibold text-brand flex-1">
            {entry.siteName}
          </Text>
        </View>

        {hasMeta ? (
          <View className="flex-row flex-wrap items-center gap-x-sm gap-y-0.5">
            {entry.sellerName ? (
              <View className="flex-row items-center gap-xs shrink min-w-0">
                <AppIcon name="supplier" size={IconSizes.xs} tone="secondary" />
                <Text className="text-caption text-foreground-secondary shrink" numberOfLines={1}>
                  {entry.sellerName}
                </Text>
              </View>
            ) : null}
            {quantityLabel ? (
              <Text className="text-caption text-foreground-secondary shrink-0">
                {entry.sellerName ? `· ${quantityLabel}` : quantityLabel}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <View className="flex-row items-center gap-xs shrink-0">
        <Money amount={entry.amount} className="text-card-title font-bold text-brand" />
        <AppIcon name="next" size={IconSizes.sm} tone="muted" />
      </View>
    </Pressable>
  );
}
