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
  activeTrade: TradeKey;
  onSelectTrade: (trade: TradeKey) => void;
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
        tabs={LABOR_TRADES.map((trade) => ({ key: trade.key, label: trade.label }))}
        activeKey={activeTrade}
        onSelect={onSelectTrade}
        variant="scrollable"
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
