import React, { useCallback, useMemo } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { Text } from '@/components/primitives/text';
import { EmptyState } from '@/components/ui/EmptyState';
import type {
  SpreadsheetCellValue,
  SpreadsheetColumn,
  SpreadsheetData,
} from '@/lib/reportExport';
import { cn } from '@/lib/utils';

interface SpreadsheetReportPreviewProps {
  spreadsheet: SpreadsheetData;
}

const MIN_COL_PX = 84;
const CHAR_PX = 7.5;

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
  const colWidths = useMemo(
    () => spreadsheet.columns.map(getColumnPixelWidth),
    [spreadsheet.columns],
  );

  const totalTableWidth = useMemo(
    () => colWidths.reduce((acc, w) => acc + w, 0),
    [colWidths],
  );

  const renderDataRow = useCallback(
    ({ item, index }: { item: SpreadsheetCellValue[]; index: number }) => (
      <View
        className={cn(
          'flex-row border-b border-border-subtle',
          index % 2 === 1 ? 'bg-surface-muted/45' : 'bg-surface',
        )}
      >
        {item.map((cell, colIdx) => {
          const col = spreadsheet.columns[colIdx];
          const width = colWidths[colIdx] ?? MIN_COL_PX;
          const isNumeric = cell.kind === 'number' || cell.kind === 'currency' || col?.align === 'right';
          return (
            <View
              key={col?.key ?? String(colIdx)}
              style={{ width }}
              className="px-sm py-sm border-r border-border-subtle justify-center"
            >
              <Text
                numberOfLines={2}
                className={cn(
                  'text-caption text-foreground',
                  isNumeric && 'text-right tabular-nums',
                  cell.kind === 'currency' && 'font-semibold',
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

  const keyExtractor = useCallback((_: SpreadsheetCellValue[], index: number) => `row-${index}`, []);

  return (
    <View className="flex-1 bg-background">
      {/* Summary Strip */}
      {spreadsheet.summaryItems.length > 0 ? (
        <View className="bg-surface border-b border-border px-screen-x py-sm">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="flex-row gap-sm"
          >
            {spreadsheet.summaryItems.map((item) => (
              <View
                key={item.label}
                className="bg-surface-muted rounded-md border border-border-subtle px-smd py-xs"
              >
                <Text className="text-micro text-foreground-secondary font-medium">
                  {item.label}
                </Text>
                <Text
                  className={cn(
                    'text-caption font-bold tabular-nums',
                    getToneClass(item.tone),
                  )}
                >
                  {item.value}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}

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
            {/* Fixed Table Header */}
            <View className="flex-row bg-primary border-b border-primary-pressed">
              {spreadsheet.columns.map((col, idx) => (
                <View
                  key={col.key}
                  style={{ width: colWidths[idx] ?? MIN_COL_PX }}
                  className="px-sm py-sm border-r border-primary-pressed/40 justify-center"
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
              initialNumToRender={30}
              maxToRenderPerBatch={40}
              windowSize={11}
              removeClippedSubviews={true}
              showsVerticalScrollIndicator={true}
              className="flex-1"
            />

            {/* Totals Footer */}
            {spreadsheet.totalsRows.length > 0 ? (
              <View className="border-t-2 border-border-strong bg-surface-muted">
                {spreadsheet.totalsRows.map((totRow, rIdx) => (
                  <View
                    key={`total-${rIdx}`}
                    className="flex-row border-b border-border"
                  >
                    {totRow.map((cell, cIdx) => {
                      const col = spreadsheet.columns[cIdx];
                      const width = colWidths[cIdx] ?? MIN_COL_PX;
                      const isNumeric = cell.kind === 'number' || cell.kind === 'currency' || col?.align === 'right';
                      return (
                        <View
                          key={`${rIdx}-${cIdx}`}
                          style={{ width }}
                          className="px-sm py-sm border-r border-border-subtle justify-center"
                        >
                          <Text
                            numberOfLines={2}
                            className={cn(
                              'text-caption font-bold text-heading',
                              isNumeric && 'text-right tabular-nums',
                              cell.kind === 'currency' && 'text-brand',
                            )}
                          >
                            {cell.display}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
