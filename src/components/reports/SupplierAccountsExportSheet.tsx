import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { FileDown, FileSpreadsheet } from 'lucide-react-native';
import { Text } from '@/components/primitives/text';
import { BottomSheetModal } from '@/components/ui/BottomSheetModal';
import { AppButton } from '@/components/ui/Button';
import { useTheme } from '@/hooks/use-theme';
import type {
  SupplierAccountsExportFormat,
  SupplierAccountsExportScope,
} from '@/lib/supplierAccountsReport';
import { cn } from '@/lib/utils';

interface SupplierAccountsExportSheetProps {
  visible: boolean;
  supplierName: string;
  hasActiveFilters: boolean;
  allCount: number;
  filteredCount: number;
  exporting: boolean;
  initialFormat?: SupplierAccountsExportFormat;
  onClose: () => void;
  onExport: (scope: SupplierAccountsExportScope, format: SupplierAccountsExportFormat) => void;
}

export function SupplierAccountsExportSheet({
  visible,
  supplierName,
  hasActiveFilters,
  allCount,
  filteredCount,
  exporting,
  onClose,
  onExport,
}: SupplierAccountsExportSheetProps) {
  return (
    <BottomSheetModal
      visible={visible}
      title="Export Supplier Account"
      subtitle={supplierName}
      onClose={onClose}
      closeAccessibilityLabel="Close supplier export options"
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
}: Omit<SupplierAccountsExportSheetProps, 'visible' | 'onClose' | 'supplierName'>) {
  const theme = useTheme();
  const [scope, setScope] = useState<SupplierAccountsExportScope>(
    hasActiveFilters ? 'filtered' : 'full'
  );

  const selectedCount = scope === 'filtered' ? filteredCount : allCount;
  const isDisabled = exporting || selectedCount === 0;

  return (
    <View className="gap-md pb-sm pt-xs">
      {hasActiveFilters ? (
        <View className="gap-sm">
          <Text className="text-label text-foreground-secondary uppercase tracking-wider">
            Export Scope
          </Text>
          <View className="flex-row gap-sm">
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: scope === 'filtered' }}
              accessibilityLabel={`Export filtered supplier records (${filteredCount})`}
              onPress={() => setScope('filtered')}
              className={cn(
                'flex-1 py-smd px-smd rounded-md border items-center justify-center active:opacity-pressed',
                scope === 'filtered'
                  ? 'bg-brand-bg border-brand'
                  : 'bg-surface-muted border-border'
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold text-center',
                  scope === 'filtered' ? 'text-brand font-bold' : 'text-foreground-secondary'
                )}
              >
                Filtered Results ({filteredCount})
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: scope === 'full' }}
              accessibilityLabel={`Export full supplier account (${allCount})`}
              onPress={() => setScope('full')}
              className={cn(
                'flex-1 py-smd px-smd rounded-md border items-center justify-center active:opacity-pressed',
                scope === 'full'
                  ? 'bg-brand-bg border-brand'
                  : 'bg-surface-muted border-border'
              )}
            >
              <Text
                variant="muted"
                className={cn(
                  'font-semibold text-center',
                  scope === 'full' ? 'text-brand font-bold' : 'text-foreground-secondary'
                )}
              >
                Full Supplier Account ({allCount})
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View className="bg-background rounded-md border border-border-subtle p-smd">
          <Text variant="small" className="text-foreground-secondary">
            Exporting all {allCount} {allCount === 1 ? 'transaction' : 'transactions'} across all
            sites with site-wise breakdown and unit quantities.
          </Text>
        </View>
      )}

      {selectedCount === 0 ? (
        <Text variant="muted" className="text-error font-semibold">
          No matching transactions in the selected scope to export.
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
