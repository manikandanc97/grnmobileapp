import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { DateSelectorBar } from '@/components/ui/DateSelectorBar';
import { AppTabs } from '@/components/ui/AppTabs';
import { LABOR_TRADES, TradeKey } from '@/lib/laborShifts';
import { SiteItem } from '@/types/dashboard';
import { Colors, LayoutTokens, Spacing } from '@/constants/theme';

interface LabourTopControlsProps {
  sites: SiteItem[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  selectedDate: string;
  onChangeDate: (days: number) => void;
  onOpenDatePicker: () => void;
  activeTrade: TradeKey | 'custom';
  onSelectTrade: (trade: TradeKey | 'custom') => void;
  tradeWorkerCounts?: Partial<Record<TradeKey | 'custom', number>>;
}

export function LabourTopControls({
  sites,
  selectedSiteId,
  onSelectSite,
  selectedDate,
  onChangeDate,
  onOpenDatePicker,
  activeTrade,
  onSelectTrade,
  tradeWorkerCounts,
}: LabourTopControlsProps) {
  return (
    <>
      <View style={styles.topControls}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={onSelectSite}
        />

        <DateSelectorBar
          selectedDate={selectedDate}
          onChangeDate={onChangeDate}
          onOpenDatePicker={onOpenDatePicker}
        />
      </View>

      <AppTabs
        tabs={[
          ...LABOR_TRADES.map((trade) => {
            const count = tradeWorkerCounts?.[trade.key] ?? 0;
            return {
              key: trade.key as TradeKey | 'custom',
              label: trade.label,
              badge: count > 0 ? count : undefined,
              accessibilityLabel: count > 0 ? `${trade.label}, ${count} workers` : trade.label,
            };
          }),
          (() => {
            const customCount = tradeWorkerCounts?.custom ?? 0;
            return {
              key: 'custom' as const,
              label: 'Custom',
              badge: customCount > 0 ? customCount : undefined,
              accessibilityLabel: customCount > 0 ? `Custom, ${customCount} workers` : 'Custom',
            };
          })(),
        ]}
        activeKey={activeTrade}
        onSelect={onSelectTrade}
        variant="equal"
        style={styles.tradeTabsWrap}
      />
    </>
  );
}

const styles = StyleSheet.create({
  topControls: {
    paddingHorizontal: LayoutTokens.screenHorizontal,
    paddingTop: Spacing.sm,
    gap: Spacing.sm,
    backgroundColor: Colors.light.background,
  },
  tradeTabsWrap: {
    marginTop: Spacing.sm,
  },
});
