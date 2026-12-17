import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { FileDown, FileSpreadsheet } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { useTheme } from '@/hooks/use-theme';
import type {
  SiteAccountsExportFormat,
  SiteAccountsExportScope,
} from '@/lib/siteAccountsReport';
import { cn } from '@/lib/utils';

interface SiteAccountsExportSheetProps {
  visible: boolean;
  siteName: string;
  hasActiveFilters: boolean;
  allCount: number;
  filteredCount: number;
  exporting: boolean;
  onClose: () => void;
  onExport: (scope: SiteAccountsExportScope, format: SiteAccountsExportFormat) => void;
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
  const theme = useTheme();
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
                Filtered Results ({filteredCount})
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: scope === 'full' }}
              accessibilityLabel={`Export full site accounts (${allCount})`}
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
                Full Site Accounts ({allCount})
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View className="bg-background rounded-md border border-border-subtle p-smd">
          <Text variant="small" className="text-foreground-secondary">
            Exporting all {allCount} site account {allCount === 1 ? 'record' : 'records'} with
            financial and unit-grouped quantity totals.
          </Text>
        </View>
      )}

      {selectedCount === 0 ? (
        <Text variant="muted" className="text-error font-semibold">
          No matching records in the selected scope to export.
        </Text>
      ) : null}

      <View className="flex-row gap-sm">
        <AppButton
          title={exporting ? 'Exporting...' : 'Export PDF'}
          variant="outline"
          disabled={isDisabled}
          onPress={() => onExport(scope, 'pdf')}
          icon={<FileDown size={16} color={theme.brand} />}
          className="flex-1"
        />
        <AppButton
          title={exporting ? 'Exporting...' : 'Export Excel'}
          variant="primary"
          disabled={isDisabled}
          onPress={() => onExport(scope, 'csv')}
          icon={<FileSpreadsheet size={16} color={theme.onPrimary} />}
          className="flex-1"
        />
      </View>
    </View>
  );
}
