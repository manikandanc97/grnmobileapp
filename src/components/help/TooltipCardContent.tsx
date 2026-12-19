import React from 'react';
import { LayoutChangeEvent, Pressable, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconSizes, TooltipTokens } from '@/constants/theme';
import type { HelpCalculationData, HelpContentEntry } from '@/types/help';
import { cn } from '@/lib/utils';

interface TooltipCardContentProps {
  entry: HelpContentEntry;
  activeCalc: HelpCalculationData | null;
  onHeaderLayout: (event: LayoutChangeEvent) => void;
  onClose: () => void;
  onOpenFullGuide?: () => void;
  hasFullSheet: boolean;
}

export function TooltipCardContent({
  entry,
  activeCalc,
  onHeaderLayout,
  onClose,
  onOpenFullGuide,
  hasFullSheet,
}: TooltipCardContentProps) {
  return (
    <View
      className="rounded-lg overflow-hidden"
      style={{
        backgroundColor: TooltipTokens.bodyBg,
        borderWidth: 1,
        borderColor: TooltipTokens.borderColor,
        elevation: TooltipTokens.elevation,
      }}
    >
      {/* Medium Teal Header */}
      <View
        onLayout={onHeaderLayout}
        className="px-smd py-sm flex-row items-center justify-between gap-sm"
        style={{
          backgroundColor: TooltipTokens.headerBg,
          borderBottomWidth: 1,
          borderBottomColor: TooltipTokens.headerDivider,
        }}
      >
        <View className="flex-row items-center gap-xs flex-1 min-w-0">
          <AppIcon
            name={entry.icon}
            size={IconSizes.sm}
            color={TooltipTokens.headerText}
          />
          <Text
            className="text-card-title font-semibold flex-1 min-w-0"
            style={{ color: TooltipTokens.headerText }}
            numberOfLines={2}
          >
            {entry.title}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close tooltip"
          hitSlop={12}
          onPress={onClose}
          className="w-touch-min h-touch-min -m-3 items-center justify-center shrink-0 active:opacity-pressed"
        >
          <View
            className="w-6 h-6 rounded-full items-center justify-center"
            style={{ backgroundColor: TooltipTokens.headerCloseBg }}
          >
            <AppIcon name="close" size={14} color={TooltipTokens.headerText} />
          </View>
        </Pressable>
      </View>

      {/* Soft Mint Teal Body */}
      <View className="px-smd py-sm gap-sm">
        <Text
          className="text-secondary leading-5"
          style={{ color: TooltipTokens.bodyText }}
        >
          {entry.tooltipSummary}
        </Text>

        {/* Clean White Calculation Section */}
        {activeCalc && activeCalc.rows.length > 0 ? (
          <View
            className="rounded-md p-sm gap-xs"
            style={{
              backgroundColor: TooltipTokens.calcBg,
              borderWidth: 1,
              borderColor: TooltipTokens.calcDivider,
            }}
          >
            <View className="flex-row items-start gap-xs">
              <View className="mt-0.5 shrink-0">
                <AppIcon
                  name="calculator"
                  size={14}
                  color={TooltipTokens.calcHeading}
                />
              </View>
              <Text
                className="text-caption font-semibold flex-1 min-w-0 leading-4"
                style={{ color: TooltipTokens.calcHeading }}
              >
                {activeCalc.formula}
              </Text>
            </View>

            <View
              className="pt-xs gap-xs"
              style={{
                borderTopWidth: 1,
                borderTopColor: TooltipTokens.calcDivider,
              }}
            >
              {activeCalc.rows.slice(0, 4).map((row, idx) => (
                <View
                  key={`${row.label}-${idx}`}
                  className={cn(
                    'flex-row items-start justify-between gap-sm',
                    row.isResult && 'pt-xs mt-0.5',
                  )}
                  style={
                    row.isResult
                      ? {
                          borderTopWidth: 1,
                          borderTopColor: TooltipTokens.calcDivider,
                        }
                      : undefined
                  }
                >
                  <Text
                    className={cn(
                      'text-caption flex-1 min-w-0 leading-4',
                      row.isResult ? 'font-semibold' : 'font-normal',
                    )}
                    style={{
                      color: row.isResult
                        ? TooltipTokens.calcValue
                        : TooltipTokens.calcLabel,
                    }}
                  >
                    {row.operator ? `${row.operator} ` : ''}
                    {row.label}
                  </Text>
                  <Text
                    className="text-caption font-semibold tabular-nums shrink-0 text-right leading-4"
                    style={{
                      color: row.isResult
                        ? TooltipTokens.calcResult
                        : TooltipTokens.calcValue,
                    }}
                  >
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : entry.tooltipFormula ? (
          <View
            className="rounded-md px-sm py-xs flex-row items-start gap-xs"
            style={{
              backgroundColor: TooltipTokens.calcBg,
              borderWidth: 1,
              borderColor: TooltipTokens.calcDivider,
            }}
          >
            <View className="mt-0.5 shrink-0">
              <AppIcon
                name="calculator"
                size={14}
                color={TooltipTokens.calcHeading}
              />
            </View>
            <Text
              className="text-caption font-semibold flex-1 min-w-0 leading-4"
              style={{ color: TooltipTokens.calcHeading }}
            >
              {entry.tooltipFormula}
            </Text>
          </View>
        ) : null}

        {/* Medium Teal Workflow Action Button */}
        {hasFullSheet && onOpenFullGuide ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open full details for ${entry.title}`}
            onPress={onOpenFullGuide}
            className="min-h-touch-min rounded-button-compact px-smd py-xs flex-row items-center justify-between gap-sm active:opacity-pressed"
            style={{ backgroundColor: TooltipTokens.actionBg }}
          >
            <Text
              className="text-caption font-semibold flex-1 min-w-0"
              style={{ color: TooltipTokens.actionText }}
            >
              View full breakdown & workflow
            </Text>
            <AppIcon
              name="navigateForward"
              size={14}
              color={TooltipTokens.actionText}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
