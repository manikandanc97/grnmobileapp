import React from 'react';
import { View } from 'react-native';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { IconSizes } from '@/constants/theme';
import type { HelpCalculationData, HelpContentEntry } from '@/types/help';
import { cn } from '@/lib/utils';

export interface HelpSheetModalProps {
  visible: boolean;
  entry: HelpContentEntry | null;
  calculation?: HelpCalculationData | null;
  onClose: () => void;
}

export function HelpSheetModal({
  visible,
  entry,
  calculation,
  onClose,
}: HelpSheetModalProps) {
  if (!entry) return null;

  const activeCalc = calculation ?? entry.staticCalculation ?? null;

  return (
    <BottomSheetModal
      visible={visible}
      title={entry.title}
      subtitle="How it works"
      titleIcon={
        <View className="w-7 h-7 rounded-sm bg-brand-bg items-center justify-center">
          <AppIcon name={entry.icon} size={IconSizes.sm} tone="brand" />
        </View>
      }
      scrollable
      onClose={onClose}
      closeAccessibilityLabel={`Close ${entry.title} help`}
    >
      <View className="gap-md pb-md">
        {/* Explanation Details */}
        {entry.details.length > 0 ? (
          <View className="bg-surface-muted rounded-card p-card gap-sm border border-border-subtle">
            {entry.details.map((line, index) => (
              <View key={index} className="flex-row items-start gap-sm">
                <View className="w-1.5 h-1.5 rounded-full bg-brand mt-2 shrink-0" />
                <Text className="flex-1 text-body text-foreground leading-5">{line}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Calculation Breakdown */}
        {activeCalc ? (
          <View className="bg-surface rounded-card border border-border p-card gap-sm">
            <View className="flex-row items-center gap-xs">
              <AppIcon name="balance" size={IconSizes.sm} tone="brand" />
              <Text className="text-card-title text-heading flex-1">
                {activeCalc.heading}
              </Text>
            </View>

            <View className="bg-brand-bg rounded-md px-smd py-sm border border-border-subtle">
              <Text className="text-caption font-semibold text-brand">
                {activeCalc.formula}
              </Text>
            </View>

            <View className="gap-xs pt-xs">
              {activeCalc.rows.map((row, idx) => (
                <View
                  key={`${row.label}-${idx}`}
                  className={cn(
                    'flex-row items-center justify-between gap-sm py-xs',
                    row.isResult && 'border-t border-border pt-sm mt-xs',
                  )}
                >
                  <Text
                    className={cn(
                      'text-body flex-1',
                      row.isResult
                        ? 'font-bold text-heading'
                        : 'text-foreground-secondary',
                    )}
                  >
                    {row.operator ? `${row.operator} ` : ''}
                    {row.label}
                  </Text>
                  <Text
                    className={cn(
                      'text-body tabular-nums',
                      row.isResult
                        ? 'text-financial-medium text-brand'
                        : row.tone === 'negative'
                          ? 'font-semibold text-error'
                          : row.tone === 'positive'
                            ? 'font-semibold text-success'
                            : row.tone === 'warning'
                              ? 'font-semibold text-warning'
                              : 'font-semibold text-heading',
                    )}
                  >
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>

            {activeCalc.note ? (
              <Text className="text-caption text-foreground-secondary pt-xs border-t border-border-subtle">
                {activeCalc.note}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Connected Workflow */}
        {entry.workflowSteps && entry.workflowSteps.length > 0 ? (
          <View className="bg-surface rounded-card border border-border p-card gap-sm">
            <View className="flex-row items-center gap-xs">
              <AppIcon name="navigateForward" size={IconSizes.sm} tone="brand" />
              <Text className="text-card-title text-heading flex-1">
                {entry.workflowTitle || 'Connected Workflow'}
              </Text>
            </View>

            <View className="gap-xs pt-xs">
              {entry.workflowSteps.map((step, idx) => {
                const isLast = idx === entry.workflowSteps!.length - 1;
                return (
                  <View key={`${step.label}-${idx}`} className="gap-xs">
                    <View className="flex-row items-start gap-smd bg-surface-muted rounded-md p-sm border border-border-subtle">
                      <View className="w-7 h-7 rounded-sm bg-brand-bg items-center justify-center shrink-0 mt-0.5">
                        <AppIcon
                          name={step.icon ?? 'navigateForward'}
                          size={IconSizes.sm}
                          tone="brand"
                        />
                      </View>
                      <View className="flex-1 min-w-0">
                        <Text className="text-secondary font-bold text-heading">
                          {idx + 1}. {step.label}
                        </Text>
                        <Text className="text-caption text-foreground-secondary mt-0.5">
                          {step.detail}
                        </Text>
                      </View>
                    </View>
                    {!isLast ? (
                      <View className="items-center py-0.5">
                        <AppIcon name="expand" size={14} tone="muted" />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Transaction Impacts */}
        {entry.impactNotes && entry.impactNotes.length > 0 ? (
          <View className="bg-warning-bg rounded-card border border-border-subtle p-card gap-xs">
            <View className="flex-row items-center gap-xs">
              <AppIcon name="warning" size={IconSizes.sm} tone="warning" />
              <Text className="text-card-title text-warning">What Changes</Text>
            </View>
            {entry.impactNotes.map((note, idx) => (
              <Text key={idx} className="text-caption text-foreground leading-5">
                {note}
              </Text>
            ))}
          </View>
        ) : null}

        {/* Status Meanings */}
        {entry.statuses && entry.statuses.length > 0 ? (
          <View className="bg-surface rounded-card border border-border p-card gap-sm">
            <Text className="text-card-title text-heading">Status Meanings</Text>
            <View className="gap-sm">
              {entry.statuses.map((st, idx) => (
                <View key={`${st.label}-${idx}`} className="gap-1">
                  <View className="flex-row items-center">
                    <StatusBadge
                      status={st.label}
                      type={
                        st.tone === 'success'
                          ? 'success'
                          : st.tone === 'warning'
                            ? 'warning'
                            : st.tone === 'error'
                              ? 'error'
                              : st.tone === 'brand'
                                ? 'info'
                                : 'neutral'
                      }
                      compact
                    />
                  </View>
                  <Text className="text-caption text-foreground-secondary">
                    {st.description}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </BottomSheetModal>
  );
}
