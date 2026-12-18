import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { IconSizes } from '@/constants/theme';
import type { ReportFormat } from '@/lib/reportExport';
import type { SiteAccountsExportScope } from '@/lib/siteAccountsReport';
import { cn } from '@/lib/utils';

interface SiteAccountsExportSheetProps {
  visible: boolean;
  siteName: string;
  hasActiveFilters: boolean;
  allCount: number;
  filteredCount: number;
  exporting: boolean;
  onClose: () => void;
  onExport: (scope: SiteAccountsExportScope, format: ReportFormat) => void;
}

export function SiteAccountsExportSheet({
  visible,
  siteName,
  hasActiveFilters,
  allCount,
  filteredCount,
  exporting,
  onClose,
  onExport,
}: SiteAccountsExportSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Export Site Accounts"
      subtitle={siteName}
      onClose={onClose}
      closeAccessibilityLabel="Close export options"
      dismissible={!exporting}
      dismissOnBackdropPress={!exporting}
      keyboardAware={false}
    >
      {visible ? (
        <ExportSheetContent
          hasActiveFilters={hasActiveFilters}
          allCount={allCount}
          filteredCount={filteredCount}
          exporting={exporting}
          onExport={onExport}
        />
      ) : null}
    </BottomSheetModal>
  );
}

function ExportSheetContent({
  hasActiveFilters,
  allCount,
  filteredCount,
  exporting,
  onExport,
}: Omit<SiteAccountsExportSheetProps, 'visible' | 'onClose' | 'siteName'>) {
  const [scope, setScope] = useState<SiteAccountsExportScope>(
    hasActiveFilters ? 'filtered' : 'full'
  );

  const selectedCount = scope === 'filtered' ? filteredCount : allCount;
  const isDisabled = exporting || selectedCount === 0;

  return (
    <View className="gap-md pb-sm pt-xs">
      {hasActiveFilters ? (
        <View className="gap-xs">
          <Text variant="default" className="text-form-label text-heading">
            Export Scope
          </Text>
          <View className="flex-row flex-wrap gap-sm">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: scope === 'filtered' }}
              accessibilityLabel={`Export current filtered results (${filteredCount})`}
              onPress={() => setScope('filtered')}
              className={cn(
                'px-smd py-sm rounded-full border active:opacity-pressed',
                scope === 'filtered'
                  ? 'bg-brand-bg border-brand'
                  : 'bg-surface-muted border-border'
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold',
                  scope === 'filtered' ? 'text-brand' : 'text-foreground-secondary'
                )}
              >
                Filtered site records ({filteredCount})
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: scope === 'full' }}
              accessibilityLabel={`Export all site account records (${allCount})`}
              onPress={() => setScope('full')}
              className={cn(
                'px-smd py-sm rounded-full border active:opacity-pressed',
                scope === 'full'
                  ? 'bg-brand-bg border-brand'
                  : 'bg-surface-muted border-border'
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold',
                  scope === 'full' ? 'text-brand' : 'text-foreground-secondary'
                )}
              >
                Site account records ({allCount})
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View className="flex-row items-center gap-smd bg-surface-muted rounded-md border border-border-subtle px-md py-smd">
        <View className="w-8 h-8 rounded-sm bg-brand-bg items-center justify-center shrink-0">
          <AppIcon name="notes" size={IconSizes.sm} tone="brand" />
        </View>
        <View className="flex-1 min-w-0">
          <Text className="text-body font-semibold text-heading tabular-nums">
            {selectedCount} {scope === 'filtered' ? 'Filtered site records' : 'Site account records'}
          </Text>
        </View>
      </View>

      {selectedCount === 0 ? (
        <Text variant="muted" className="text-error font-semibold">
          No matching records in the selected scope to export.
        </Text>
      ) : null}

      <View className="flex-row gap-sm">
        <AppButton
          title={exporting ? 'Preparing...' : 'Export PDF'}
          variant="outline"
          disabled={isDisabled}
          onPress={() => onExport(scope, 'pdf')}
          icon={<AppIcon name="exportPdf" size={IconSizes.sm} tone="brand" />}
          className="flex-1"
        />
        <AppButton
          title={exporting ? 'Preparing...' : 'Export Excel'}
          variant="primary"
          disabled={isDisabled}
          onPress={() => onExport(scope, 'xlsx')}
          icon={<AppIcon name="exportExcel" size={IconSizes.sm} tone="onPrimary" />}
          className="flex-1"
        />
      </View>
    </View>
  );
}
