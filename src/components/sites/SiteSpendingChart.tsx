import React from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '@/components/primitives/text';
import { DonutChart } from '@/components/ui/DonutChart';
import { Money } from '@/components/ui/Money';
import { formatCurrency } from '@/lib/finance';
import { useTheme } from '@/hooks/use-theme';

interface SiteSpendingChartProps {
  materialCost: number;
  laborCost: number;
  expenseCost: number;
  onSelect: (tab: 'accounts' | 'labor') => void;
}

export function SiteSpendingChart({ materialCost, laborCost, expenseCost, onSelect }: SiteSpendingChartProps) {
  const theme = useTheme();
  const data = [
    { label: 'Materials', tab: 'accounts' as const, value: materialCost, color: theme.brand },
    { label: 'Labour', tab: 'labor' as const, value: laborCost, color: theme.accent },
    { label: 'Expenses', tab: 'accounts' as const, value: expenseCost, color: theme.textSecondary },
  ].map(item => ({ ...item, value: Number.isFinite(item.value) ? Math.max(0, item.value) : 0 }));
  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <View className="border-t border-border pt-md gap-md">
      <Text className="text-body font-semibold text-foreground">Spending split</Text>
      <View className="flex-row flex-wrap items-center justify-center gap-md">
        <View
          accessible
          accessibilityLabel={`Total spent on this site: ${formatCurrency(total)}`}
          className="items-center justify-center"
        >
          <DonutChart
            data={data}
            centerValue={formatCurrency(total)}
            centerLabel="Total spent"
            size={148}
            strokeWidth={14}
            showLegend={false}
            emptyColor={theme.border}
          />
        </View>
        <View className="flex-1 min-w-32 gap-xs">
          {data.map(item => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={`View ${item.label.toLowerCase()}, ${formatCurrency(item.value)}`}
              onPress={() => onSelect(item.tab)}
              className="flex-row items-center gap-sm min-h-touch-min rounded-sm py-xs active:bg-surface-muted"
            >
              <View className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
              <View className="flex-1 gap-xs">
                <Text className="text-caption text-foreground-secondary">{item.label}</Text>
                <Money amount={item.value} className="text-financial-small text-foreground" />
              </View>
              {total > 0 && (
                <Text className="text-caption text-foreground-secondary">
                  {Math.round(item.value / total * 100)}%
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      </View>
      {total === 0 && (
        <Text className="text-caption leading-normal text-center text-foreground-secondary">
          Your spending breakdown will appear here.
        </Text>
      )}
    </View>
  );
}
