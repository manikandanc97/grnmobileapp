import React from 'react';
import { View } from 'react-native';
import { AttendanceBreakdownSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { Text } from '@/components/primitives/text';
import { formatCurrency } from '@/lib/finance';
import { cn } from '@/lib/utils';
import type {
  AttendanceLineItem,
  SettlementBreakdownItem,
} from '@/components/sites/details/entryDetailsHelpers';

export function SettlementBreakdownCard({
  settlementBreakdown,
}: {
  settlementBreakdown: readonly SettlementBreakdownItem[];
}) {
  return (
    <View className="rounded-card bg-surface border border-border overflow-hidden">
      <View className="px-md py-sm bg-surface-muted border-b border-border-subtle">
        <Text className="text-caption font-bold text-foreground">
          Work-Group Breakdown
        </Text>
      </View>
      {settlementBreakdown.map((wg, index) => (
        <View
          key={wg.key}
          className={cn(
            'px-md py-sm gap-xs',
            index < settlementBreakdown.length - 1 && 'border-b border-border-subtle',
          )}
        >
          <Text className="text-body font-bold text-heading">{wg.label}</Text>
          <View className="flex-row items-center justify-between">
            <Text className="text-caption text-foreground-secondary">Total Wages</Text>
            <Text className="text-caption font-semibold tabular-nums text-foreground">
              {formatCurrency(wg.grossWages)}
            </Text>
          </View>
          {wg.advancesDeducted > 0 ? (
            <View className="flex-row items-center justify-between">
              <Text className="text-caption text-foreground-secondary">Advance Deducted</Text>
              <Text className="text-caption font-semibold tabular-nums text-error">
                -{formatCurrency(wg.advancesDeducted)}
              </Text>
            </View>
          ) : null}
          <View className="flex-row items-center justify-between pt-0.5">
            <Text className="text-caption font-semibold text-primary">Salary Payment</Text>
            <Text className="text-financial-small font-bold tabular-nums text-primary">
              {formatCurrency(wg.salaryPayment)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export function AttendanceBreakdownCard({
  laborLoading,
  attendanceBreakdown,
}: {
  laborLoading: boolean;
  attendanceBreakdown: {
    lines: AttendanceLineItem[];
    totalWorkers: number;
    totalWages: number;
  } | null;
}) {
  return (
    <View className="rounded-card bg-surface border border-border overflow-hidden">
      <View className="px-md py-sm bg-surface-muted border-b border-border-subtle flex-row items-center justify-between">
        <Text className="text-caption font-bold text-foreground">
          Attendance Breakdown
        </Text>
        {attendanceBreakdown ? (
          <Text className="text-label text-foreground-secondary">
            {attendanceBreakdown.totalWorkers}{' '}
            {attendanceBreakdown.totalWorkers === 1 ? 'worker' : 'workers'}
          </Text>
        ) : null}
      </View>

      {laborLoading ? (
        <AttendanceBreakdownSkeleton rows={3} />
      ) : attendanceBreakdown && attendanceBreakdown.lines.length > 0 ? (
        <>
          {attendanceBreakdown.lines.map((line, index) => (
            <View
              key={line.key}
              className={cn(
                'flex-row items-center justify-between gap-sm px-md py-sm',
                index < attendanceBreakdown.lines.length - 1 && 'border-b border-border-subtle',
              )}
            >
              <View className="flex-1 min-w-0 gap-0.5">
                <Text className="text-body font-medium text-foreground">{line.label}</Text>
                <Text className="text-caption text-foreground-secondary">{line.detail}</Text>
              </View>
              <Text className="text-financial-small tabular-nums text-foreground shrink-0">
                {formatCurrency(line.amount)}
              </Text>
            </View>
          ))}
          <View className="flex-row items-center justify-between px-md py-sm bg-surface-muted border-t border-border-subtle">
            <Text className="text-caption font-semibold text-foreground-secondary">
              Total Daily Wages
            </Text>
            <Text className="text-financial-small tabular-nums font-bold text-foreground">
              {formatCurrency(attendanceBreakdown.totalWages)}
            </Text>
          </View>
        </>
      ) : (
        <View className="px-md py-sm">
          <Text className="text-caption text-foreground-secondary">
            Detailed attendance breakdown is unavailable for this record.
          </Text>
        </View>
      )}
    </View>
  );
}
