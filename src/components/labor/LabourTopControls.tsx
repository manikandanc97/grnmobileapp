import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react-native';
import { SiteSelectorBar } from '@/components/ui/SiteSelectorBar';
import { LABOR_TRADES, TradeKey } from '@/lib/laborShifts';
import { SiteItem } from '@/types/dashboard';
import { getTodayLocalDateStr, formatDateHuman } from '@/lib/dateUtils';
import { Colors, Spacing, Typography, Radius } from '@/constants/theme';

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
  const todayStr = getTodayLocalDateStr();

  return (
    <>
      <View style={styles.topControls}>
        <SiteSelectorBar
          sites={sites}
          selectedSiteId={selectedSiteId}
          onSelectSite={onSelectSite}
        />

        <View style={styles.dateRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            onPress={() => onChangeDate(-1)}
            style={styles.dateArrow}
          >
            <ChevronLeft size={18} color={Colors.light.brand} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select date"
            onPress={onOpenDatePicker}
            style={styles.dateCenter}
          >
            <CalendarIcon size={15} color={Colors.light.brand} />
            <Text style={styles.dateText}>
              {selectedDate === todayStr
                ? `Today • ${formatDateHuman(selectedDate)}`
                : formatDateHuman(selectedDate)}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next day"
            disabled={selectedDate >= todayStr}
            onPress={() => onChangeDate(1)}
            style={[styles.dateArrow, selectedDate >= todayStr && styles.dateArrowDisabled]}
          >
            <ChevronRight
              size={18}
              color={selectedDate >= todayStr ? Colors.light.textMuted : Colors.light.brand}
            />
          </Pressable>
        </View>
      </View>

      <View style={styles.tradeTabsWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tradeTabsContent}
        >
          {LABOR_TRADES.map((trade) => {
            const active = trade.key === activeTrade;
            return (
              <Pressable
                key={trade.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => onSelectTrade(trade.key)}
                style={[styles.tradeTab, active && styles.tradeTabActive]}
              >
                <Text style={[styles.tradeTabText, active && styles.tradeTabTextActive]}>
                  {trade.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topControls: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: Spacing.sm,
    backgroundColor: Colors.light.background,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    height: 44,
    paddingHorizontal: 4,
  },
  dateArrow: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  dateArrowDisabled: {
    opacity: 0.4,
  },
  dateCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dateText: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
  },
  tradeTabsWrap: {
    marginTop: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  tradeTabsContent: {
    paddingHorizontal: Spacing.md,
    gap: 6,
    paddingVertical: 8,
  },
  tradeTab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.light.surfaceMuted,
  },
  tradeTabActive: {
    backgroundColor: Colors.light.brand,
  },
  tradeTabText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  tradeTabTextActive: {
    color: Colors.light.onPrimary,
  },
});
