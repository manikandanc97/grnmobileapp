import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { AppIcon } from '@/components/ui/AppIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconSizes } from '@/constants/theme';
import type {
  SpreadsheetCellValue,
  SpreadsheetColumn,
  SpreadsheetData,
} from '@/lib/reportExport';
import { cn } from '@/lib/utils';

interface SpreadsheetReportPreviewProps {
  spreadsheet: SpreadsheetData;
}

const ROW_NUM_COL_PX = 38;
const MIN_COL_PX = 76;
const CHAR_PX = 7.0;

function getColumnPixelWidth(col: SpreadsheetColumn): number {
  return Math.max(MIN_COL_PX, Math.round(col.width * CHAR_PX));
}

function getToneClass(tone?: 'default' | 'brand' | 'success' | 'warning' | 'error'): string {
  switch (tone) {
    case 'brand':
      return 'text-brand';
    case 'success':
      return 'text-success';
    case 'warning':
      return 'text-warning';
    case 'error':
      return 'text-error';
    default:
      return 'text-heading';
  }
}

export function SpreadsheetReportPreview({
  spreadsheet,
}: SpreadsheetReportPreviewProps) {
  const [totalsExpanded, setTotalsExpanded] = useState(false);

  const colWidths = useMemo(
    () => spreadsheet.columns.map(getColumnPixelWidth),
    [spreadsheet.columns],
  );

  const totalTableWidth = useMemo(
    () => ROW_NUM_COL_PX + colWidths.reduce((acc, w) => acc + w, 0),
    [colWidths],
  );

  const renderDataRow = useCallback(
    ({ item, index }: { item: SpreadsheetCellValue[]; index: number }) => (
      <View
        className={cn(
          'flex-row border-b border-border-subtle min-h-[34px]',
          index % 2 === 1 ? 'bg-surface-muted/45' : 'bg-surface',
        )}
      >
        <View
          style={{ width: ROW_NUM_COL_PX }}
          className="px-xs py-xs border-r border-border-subtle justify-center items-end bg-surface-muted/30"
        >
          <Text className="text-micro text-muted tabular-nums">
            {index + 1}
          </Text>
        </View>
        {item.map((cell, colIdx) => {
          const col = spreadsheet.columns[colIdx];
          const width = colWidths[colIdx] ?? MIN_COL_PX;
          const isNumeric =
            cell.kind === 'number' ||
            cell.kind === 'currency' ||
            col?.align === 'right';
          return (
            <View
              key={col?.key ?? String(colIdx)}
              style={{ width }}
              className="px-sm py-xs border-r border-border-subtle justify-center"
            >
              <Text
                numberOfLines={2}
                className={cn(
                  'text-caption text-foreground',
                  isNumeric && 'text-right tabular-nums',
                  cell.kind === 'currency' && 'font-semibold',
                  cell.tone && getToneClass(cell.tone),
                )}
              >
                {cell.display}
              </Text>
            </View>
          );
        })}
      </View>
    ),
    [spreadsheet.columns, colWidths],
  );

  const keyExtractor = useCallback(
    (_: SpreadsheetCellValue[], index: number) => `row-${index}`,
    [],
  );

  return (
    <View className="flex-1 bg-background">
      {/* Compact Financial Summary Strip */}
      {spreadsheet.summaryItems.length > 0 ? (
        <View className="bg-surface border-b border-border px-screen-x py-xs">
          <View className="flex-row flex-wrap gap-x-md gap-y-xs">
            {spreadsheet.summaryItems.map((item) => (
              <View key={item.label} className="min-w-[96px]">
                <Text
                  numberOfLines={1}
                  className="text-micro text-foreground-secondary font-medium"
                >
                  {item.label}
                </Text>
                <Text
                  numberOfLines={1}
                  className={cn(
                    'text-caption font-bold tabular-nums',
                    getToneClass(item.tone),
                  )}
                >
                  {item.value}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Main Virtualized Spreadsheet Viewport */}
      {spreadsheet.rows.length === 0 ? (
        <View className="flex-1 justify-center px-screen-x">
          <EmptyState
            icon="exportExcel"
            title="No Rows to Preview"
            description="There are no matching records in this report."
          />
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={true}
          className="flex-1"
          contentContainerStyle={{ minWidth: '100%' }}
        >
          <View style={{ width: totalTableWidth }} className="flex-1 bg-surface">
            {/* Sticky Column Header */}
            <View className="flex-row bg-primary border-b border-primary-pressed min-h-[34px]">
              <View
                style={{ width: ROW_NUM_COL_PX }}
                className="px-xs py-xs border-r border-primary-pressed/40 justify-center items-end"
              >
                <Text className="text-caption font-bold text-on-primary tabular-nums">
                  #
                </Text>
              </View>
              {spreadsheet.columns.map((col, idx) => (
                <View
                  key={col.key}
                  style={{ width: colWidths[idx] ?? MIN_COL_PX }}
                  className="px-sm py-xs border-r border-primary-pressed/40 justify-center"
                >
                  <Text
                    numberOfLines={1}
                    className={cn(
                      'text-caption font-bold text-on-primary',
                      col.align === 'right' && 'text-right',
                    )}
                  >
                    {col.label}
                  </Text>
                </View>
              ))}
            </View>

            {/* Virtualized Rows for Large Reports */}
            <FlatList
              data={spreadsheet.rows}
              renderItem={renderDataRow}
              keyExtractor={keyExtractor}
              initialNumToRender={35}
              maxToRenderPerBatch={45}
              windowSize={11}
              removeClippedSubviews={true}
              showsVerticalScrollIndicator={true}
              className="flex-1"
            />
          </View>
        </ScrollView>
      )}

      {/* Collapsible Totals & Quantities Section (Collapsed by Default) */}
      {spreadsheet.totalsRows.length > 0 ? (
        <View className="bg-surface border-t border-border">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: totalsExpanded }}
            onPress={() => setTotalsExpanded((prev) => !prev)}
            className="flex-row items-center justify-between px-screen-x py-xs bg-surface-muted/70 active:opacity-70"
          >
            <View className="flex-row items-center gap-xs">
              <AppIcon name="exportExcel" size={IconSizes.sm} tone="brand" />
              <Text className="text-caption font-semibold text-heading">
                Report Totals &amp; Quantities
              </Text>
              <Text className="text-micro text-foreground-secondary tabular-nums">
                ({spreadsheet.totalsRows.length})
              </Text>
            </View>
            <AppIcon
              name={totalsExpanded ? 'collapse' : 'expand'}
              size={IconSizes.sm}
              tone="secondary"
            />
          </Pressable>

          {totalsExpanded ? (
            <ScrollView
              className="max-h-44 border-t border-border-subtle bg-surface"
              showsVerticalScrollIndicator={true}
            >
              {spreadsheet.totalsRows.map((totRow, rIdx) => {
                const nonEmpty = totRow.filter(
                  (c) =>
                    c.display !== '' &&
                    c.display !== '—' &&
                    c.raw !== null &&
                    c.raw !== '',
                );
                if (nonEmpty.length === 0) return null;
                return (
                  <View
                    key={`total-summary-${rIdx}`}
                    className="flex-row flex-wrap items-center justify-between gap-x-md gap-y-xxs px-screen-x py-xs border-b border-border-subtle"
                  >
                    {nonEmpty.map((cell, cIdx) => {
                      const isNumeric =
                        cell.kind === 'number' || cell.kind === 'currency';
                      return (
                        <Text
                          key={`tot-cell-${rIdx}-${cIdx}`}
                          className={cn(
                            'text-caption',
                            isNumeric
                              ? 'font-bold tabular-nums text-heading'
                              : 'font-semibold text-foreground-secondary',
                            cell.kind === 'currency' && !cell.tone && 'text-brand',
                            cell.tone && getToneClass(cell.tone),
                          )}
                        >
                          {cell.display}
                        </Text>
                      );
                    })}
                  </View>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
