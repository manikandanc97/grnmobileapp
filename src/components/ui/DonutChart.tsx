import React, { useMemo } from 'react';
import { View, Pressable } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { Text } from '@/components/primitives/text';
import { useTheme } from '@/hooks/use-theme';
import { formatCurrency } from '@/lib/finance';

export interface DonutChartSlice {
  label: string;
  value: number;
  color: string;
  formattedValue?: string;
  sublabel?: string;
}

interface DonutChartProps {
  data: DonutChartSlice[];
  totalValue?: number;
  centerValue?: string;
  centerLabel?: string;
  size?: number;
  strokeWidth?: number;
  emptyColor?: string;
  showLegend?: boolean;
  showPercentage?: boolean;
  compactLegend?: boolean;
  segmentGap?: number;
  onSlicePress?: (slice: DonutChartSlice) => void;
}

export function DonutChart({
  data,
  totalValue,
  centerValue,
  centerLabel,
  size = 140,
  strokeWidth = 18,
  emptyColor,
  showLegend = true,
  showPercentage = true,
  compactLegend = false,
  segmentGap,
  onSlicePress,
}: DonutChartProps) {
  const theme = useTheme();
  const resolvedEmptyColor = emptyColor ?? theme.surfaceMuted;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Calculate actual total
  const computedTotal = useMemo(() => {
    if (totalValue !== undefined) return totalValue;
    return data.reduce((sum, item) => sum + Math.max(0, item.value || 0), 0);
  }, [totalValue, data]);

  // Filter positive slices
  const positiveSlices = useMemo(() => {
    return data.filter((item) => (item.value || 0) > 0);
  }, [data]);

  // If there's only 1 slice with value or total is 0, handle specially to avoid SVG dash bugs
  const isSingleSlice = positiveSlices.length === 1;
  const isNoData = computedTotal <= 0 || positiveSlices.length === 0;

  // Calculate slice layouts purely and immutably
  const slicesWithLayout = useMemo(() => {
    const gap = segmentGap ?? (positiveSlices.length > 1 ? 3 : 0);

    return positiveSlices.map((slice, index) => {
      const fraction = computedTotal > 0 ? slice.value / computedTotal : 0;
      const sliceLength = fraction * circumference;
      const visualLength = Math.max(1, sliceLength - gap);

      const offset = positiveSlices
        .slice(0, index)
        .reduce((sum, prev) => sum + (computedTotal > 0 ? (prev.value / computedTotal) * circumference : 0), 0);

      return {
        ...slice,
        percentage: Math.round(fraction * 100),
        visualLength,
        offset,
      };
    });
  }, [positiveSlices, computedTotal, circumference, segmentGap]);

  return (
    <View className={showLegend ? 'flex-row items-center justify-between' : 'items-center justify-center'}>
      {/* Donut Graphic */}
      <View className="relative justify-center items-center" style={{ width: size, height: size }}>
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {/* Background track circle */}
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={resolvedEmptyColor}
            strokeWidth={strokeWidth}
            fill="transparent"
          />

          {isSingleSlice ? (
            // Single item: render a seamless, complete ring
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={positiveSlices[0].color}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
          ) : !isNoData ? (
            <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
              {slicesWithLayout.map((slice, index) => (
                <Circle
                  key={index}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${slice.visualLength} ${circumference}`}
                  strokeDashoffset={-slice.offset}
                  strokeLinecap="butt"
                  fill="transparent"
                />
              ))}
            </G>
          ) : null}
        </Svg>

        {/* Center Content */}
        <View className="absolute inset-0 items-center justify-center px-sm" pointerEvents="none">
          {centerValue ? (
            <Text
              className="text-financial-medium text-foreground text-center tracking-tight"
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {centerValue}
            </Text>
          ) : null}
          {centerLabel ? (
            <Text
              className="text-label text-foreground-secondary text-center mt-0.5"
              numberOfLines={1}
            >
              {centerLabel}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Legend */}
      {showLegend && (
        <View
          className={`flex-1 ml-lg justify-center ${
            onSlicePress ? 'gap-0' : compactLegend ? 'gap-1.5' : 'gap-2.5'
          }`}
        >
          {data.map((item, index) => {
            const pct =
              computedTotal > 0
                ? Math.round(((item.value || 0) / computedTotal) * 100)
                : 0;
            const content = (
              <>
                <View className="w-2.5 h-2.5 rounded-full mr-sm" style={{ backgroundColor: item.color }} />
                <View className="flex-1">
                  <Text className="text-secondary font-semibold text-foreground-secondary" numberOfLines={1}>
                    {item.label}
                  </Text>
                  {item.sublabel ? (
                    <Text className="text-caption text-muted" numberOfLines={1}>
                      {item.sublabel}
                    </Text>
                  ) : null}
                </View>
                <View className="items-end ml-1.5">
                  <Text className="text-secondary font-bold text-foreground tabular-nums">
                    {item.formattedValue ?? formatCurrency(item.value)}
                  </Text>
                  {showPercentage ? (
                    <Text className="text-label font-medium text-foreground-secondary tabular-nums">
                      {pct}%
                    </Text>
                  ) : null}
                </View>
              </>
            );
            if (onSlicePress) {
              return (
                <Pressable
                  key={item.label || index}
                  accessibilityRole="button"
                  accessibilityLabel={`Filter sites by ${item.label}, ${item.formattedValue ?? item.value}`}
                  onPress={() => onSlicePress(item)}
                  className={
                    compactLegend
                      ? 'flex-row items-center min-h-touch-min py-xs active:opacity-pressed'
                      : 'flex-row items-center min-h-touch-min py-xs px-1.5 -mx-1.5 rounded-sm active:bg-surface-muted'
                  }
                >
                  {content}
                </Pressable>
              );
            }
            return (
              <View key={item.label || index} className="flex-row items-center">
                {content}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
