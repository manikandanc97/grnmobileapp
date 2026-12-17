import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Building2, ChevronRight, Users } from 'lucide-react-native';
import { Card } from '@/components/primitives/card';
import { Text } from '@/components/primitives/text';
import { Button } from '@/components/ui/Button';
import { SearchBar } from '@/components/ui/SearchBar';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { formatDate, parseSafeDate } from '@/lib/dateUtils';
import { formatCurrency } from '@/lib/finance';
import { getLedgerEntryPresentation } from '@/lib/siteAccountsLedger';
import type {
  SupplierAccountView,
  SupplierDirectoryItem,
  SupplierLedgerEntry,
} from '@/lib/supplierAccounts';

interface SupplierAccountsTabProps {
  directory: SupplierDirectoryItem[];
  searchQuery: string;
  onChangeSearchQuery: (q: string) => void;
  selectedSupplierKey: string | null;
  onSelectSupplier: (key: string | null) => void;
  selectedView: SupplierAccountView | null;
  selectedSiteId: string;
  onSelectSite?: (siteId: string) => void;
  isCached?: boolean;
  hideSearch?: boolean;
}

const PAGE_SIZE = 20;

function formatShortDate(dateStr: string): string {
  const trimmed = (dateStr ?? '').trim();
  if (!trimmed) return '—';
  const parsed = parseSafeDate(trimmed);
  return parsed ? formatDate(parsed, 'dd MMM yyyy') : trimmed;
}

function formatQuantityUnitRate(item: SupplierLedgerEntry): string | null {
  const hasQty = item.quantity !== null && Number.isFinite(item.quantity);
  const hasRate = item.rate !== null && Number.isFinite(item.rate);
  const unitText = item.unit && item.unit.trim() ? item.unit.trim() : '';

  if (!hasQty && !hasRate && !unitText) return null;

  const qtyPart = hasQty ? `${item.quantity}${unitText ? ` ${unitText}` : ''}` : unitText || '—';
  const ratePart = hasRate ? formatCurrency(item.rate as number) : '—';
  return `Qty: ${qtyPart} • Rate: ${ratePart}`;
}

export function SupplierAccountsTab({
  directory,
  searchQuery,
  onChangeSearchQuery,
  selectedSupplierKey,
  onSelectSupplier,
  selectedView,
  selectedSiteId,
  onSelectSite,
  isCached,
  hideSearch = false,
}: SupplierAccountsTabProps) {
  const theme = useTheme();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [directoryVisibleCount, setDirectoryVisibleCount] = useState(PAGE_SIZE);

  const visibleDirectory = useMemo(
    () => directory.slice(0, directoryVisibleCount),
    [directory, directoryVisibleCount],
  );

  const visibleTransactions = useMemo(
    () => (selectedView ? selectedView.transactions.slice(0, visibleCount) : []),
    [selectedView, visibleCount],
  );

  const handleSelectSupplier = (key: string | null) => {
    setVisibleCount(PAGE_SIZE);
    onSelectSupplier(key);
  };

  if (!selectedSupplierKey || !selectedView) {
    return (
      <View className="gap-md">
        <Card className="border-border-subtle gap-2.5 shadow-none">
          <View className="flex-row items-center justify-between gap-sm">
            <Text className="text-card-title font-bold text-foreground">Suppliers</Text>
            <View className="bg-background rounded-full px-2.5 py-0.5 border border-border-subtle">
              <Text className="text-caption font-semibold text-foreground-secondary">
                {directory.length} {directory.length === 1 ? 'supplier' : 'suppliers'}
              </Text>
            </View>
          </View>

          {!hideSearch && (
            <SearchBar
              value={searchQuery}
              onChangeText={onChangeSearchQuery}
              placeholder="Search supplier across all sites..."
              onClear={() => onChangeSearchQuery('')}
            />
          )}

          {isCached ? (
            <Text className="text-caption text-muted">Showing offline cached supplier records</Text>
          ) : null}

          {directory.length === 0 ? (
            <View className="items-center py-lg gap-1.5">
              <Users size={24} color={theme.textMuted} />
              <Text className="text-body font-bold text-foreground">
                {searchQuery.trim() ? 'No matching suppliers' : 'No supplier records yet'}
              </Text>
              <Text className="text-caption text-foreground-secondary text-center">
                {searchQuery.trim()
                  ? 'Try a different supplier name or clear the search.'
                  : 'Add supplier names to material purchases or expenses to see cross-site accounts here.'}
              </Text>
            </View>
          ) : (
            <>
              {visibleDirectory.map((sup, idx) => (
                <Pressable
                  key={sup.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Select supplier ${sup.displayName}`}
                  onPress={() => handleSelectSupplier(sup.key)}
                  className={cn(
                    'flex-row items-center gap-2.5 py-2.5 border-b border-border-subtle active:opacity-75',
                    idx === visibleDirectory.length - 1 && 'border-b-0 pb-0.5'
                  )}
                >
                  <View className="flex-1 gap-0.5">
                    <Text className="text-body font-semibold text-foreground" numberOfLines={1}>
                      {sup.displayName}
                    </Text>
                    <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
                      {sup.siteCount} {sup.siteCount === 1 ? 'site' : 'sites'} • {sup.transactionCount}{' '}
                      {sup.transactionCount === 1 ? 'entry' : 'entries'}
                      {sup.lastTransactionDate ? ` • Last: ${formatShortDate(sup.lastTransactionDate)}` : ''}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1.5">
                    <View className="items-end">
                      <Text className="text-body font-bold text-foreground tabular-nums">
                        {formatCurrency(sup.purchaseExpenseTotal)}
                      </Text>
                      {sup.cashOutTotal > 0 ? (
                        <Text className="text-caption font-semibold text-error tabular-nums">
                          Paid: {formatCurrency(sup.cashOutTotal)}
                        </Text>
                      ) : null}
                    </View>
                    <ChevronRight size={15} color={theme.textMuted} />
                  </View>
                </Pressable>
              ))}

              {directory.length > directoryVisibleCount && (
                <View className="mt-1.5">
                  <Button
                    title={`Show More (${directory.length - directoryVisibleCount} remaining)`}
                    variant="outline"
                    onPress={() => setDirectoryVisibleCount((prev) => prev + PAGE_SIZE)}
                  />
                </View>
              )}
            </>
          )}
        </Card>
      </View>
    );
  }

  const { summary, siteBreakdown, transactions } = selectedView;

  return (
    <View className="gap-md">
      {/* Selected Supplier Banner */}
      <View className="flex-row items-center justify-between gap-sm bg-selected rounded-card border border-brand px-md py-smd">
        <View className="flex-1 gap-0.5">
          <Text className="text-caption font-semibold text-brand">Selected Supplier</Text>
          <Text className="text-card-title font-bold text-foreground" numberOfLines={1}>
            {summary.displayName}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change selected supplier"
          onPress={() => handleSelectSupplier(null)}
          className="px-smd py-1.5 rounded-md bg-surface border border-brand active:opacity-75"
        >
          <Text className="text-caption font-bold text-brand">Change</Text>
        </Pressable>
      </View>

      {/* Consolidated Totals (Purchases/Expenses & Cash Movements separated) */}
      <Card className="border-border-subtle gap-2.5 shadow-none">
        <View className="flex-row items-center justify-between gap-sm">
          <Text className="text-card-title font-bold text-foreground">Consolidated Summary</Text>
          <View className="bg-background rounded-full px-2.5 py-0.5 border border-border-subtle">
            <Text className="text-caption font-semibold text-foreground-secondary">
              {summary.matchingCount} {summary.matchingCount === 1 ? 'entry' : 'entries'}
            </Text>
          </View>
        </View>

        <View className="flex-row gap-sm">
          <View className="flex-1 bg-background rounded-md p-2.5 border border-border-subtle gap-0.5">
            <Text className="text-caption text-foreground-secondary">Purchases & Expenses</Text>
            <Text className="text-financial-medium font-extrabold text-foreground">
              {formatCurrency(summary.purchaseExpenseTotal)}
            </Text>
          </View>
          <View className="flex-1 bg-background rounded-md p-2.5 border border-border-subtle gap-0.5">
            <Text className="text-caption text-foreground-secondary">Cash Paid Out</Text>
            <Text className="text-financial-medium font-extrabold text-error">
              {formatCurrency(summary.cashOutTotal)}
            </Text>
          </View>
        </View>

        {summary.cashInTotal > 0 ? (
          <Text className="text-caption text-foreground-secondary">
            Cash received / refunds: {formatCurrency(summary.cashInTotal)}
          </Text>
        ) : null}

        {summary.quantityTotalsByUnit.length > 0 ? (
          <View className="flex-row flex-wrap gap-1.5">
            {summary.quantityTotalsByUnit.map((q) => (
              <View
                key={q.unit}
                className="bg-background rounded-full px-2.5 py-xs border border-border"
              >
                <Text className="text-caption font-semibold text-foreground">
                  {q.totalQuantity} {q.unit}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </Card>

      {/* Site-wise Breakdown */}
      <Card className="border-border-subtle gap-2.5 shadow-none">
        <View className="flex-row items-center justify-between gap-sm">
          <Text className="text-card-title font-bold text-foreground">Site-wise Breakdown</Text>
          <View className="bg-background rounded-full px-2.5 py-0.5 border border-border-subtle">
            <Text className="text-caption font-semibold text-foreground-secondary">
              {siteBreakdown.length} {siteBreakdown.length === 1 ? 'site' : 'sites'}
            </Text>
          </View>
        </View>

        {siteBreakdown.length === 0 ? (
          <Text className="text-caption text-foreground-secondary text-center">
            No site records in this filter.
          </Text>
        ) : (
          siteBreakdown.map((site, idx) => {
            const isSelectedSite = selectedSiteId === site.siteId;
            return (
              <Pressable
                key={site.siteId}
                disabled={!onSelectSite}
                onPress={() => onSelectSite?.(isSelectedSite ? 'all' : site.siteId)}
                className={cn(
                  'flex-row items-center gap-2.5 py-2.5 border-b border-border-subtle',
                  idx === siteBreakdown.length - 1 && 'border-b-0 pb-0.5',
                  onSelectSite && 'active:opacity-75'
                )}
              >
                <View className="w-7.5 h-7.5 rounded-md bg-selected items-center justify-center">
                  <Building2 size={15} color={theme.brand} />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text className="text-body font-semibold text-foreground" numberOfLines={1}>
                    {site.siteName}
                  </Text>
                  <Text className="text-caption text-foreground-secondary" numberOfLines={1}>
                    {site.transactionCount} {site.transactionCount === 1 ? 'entry' : 'entries'} •
                    Cash Out: {formatCurrency(site.cashOutTotal)}
                  </Text>
                </View>
                <Text className="text-body font-bold text-foreground tabular-nums">
                  {formatCurrency(site.purchaseExpenseTotal)}
                </Text>
              </Pressable>
            );
          })
        )}
      </Card>

      {/* Consolidated Transactions */}
      <Card className="border-border-subtle gap-2.5 shadow-none">
        <View className="flex-row items-center justify-between gap-sm">
          <Text className="text-card-title font-bold text-foreground">Transactions</Text>
          <View className="bg-background rounded-full px-2.5 py-0.5 border border-border-subtle">
            <Text className="text-caption font-semibold text-foreground-secondary">
              {transactions.length}
            </Text>
          </View>
        </View>

        {transactions.length === 0 ? (
          <Text className="text-caption text-foreground-secondary text-center">
            No transactions for this supplier in the selected site or date range.
          </Text>
        ) : (
          <>
            {visibleTransactions.map((item, idx) => {
              const presentation = getLedgerEntryPresentation(item);
              const qtyRateLine = formatQuantityUnitRate(item);
              const amountToneClass =
                presentation.amountTone === 'success'
                  ? 'text-success'
                  : presentation.amountTone === 'error'
                    ? 'text-error'
                    : 'text-foreground';

              return (
                <View
                  key={item.id}
                  className={cn(
                    'py-2.5 border-b border-border-subtle gap-xs',
                    idx === visibleTransactions.length - 1 && 'border-b-0 pb-0.5'
                  )}
                >
                  <View className="flex-row items-center justify-between gap-sm">
                    <View className="flex-1 flex-row items-center flex-wrap gap-1.5">
                      <Text className="text-caption font-bold text-foreground-secondary">
                        {formatShortDate(item.date)}
                      </Text>
                      <View className="bg-background rounded-sm px-1.5 py-0.5 border border-border-subtle max-w-30">
                        <Text className="text-label font-semibold text-foreground" numberOfLines={1}>
                          {item.siteName}
                        </Text>
                      </View>
                      <View className="bg-selected rounded-sm px-1.5 py-0.5">
                        <Text className="text-label font-semibold text-brand">
                          {presentation.typeLabel}
                        </Text>
                      </View>
                    </View>
                    <Text className={cn('text-body font-bold tabular-nums', amountToneClass)}>
                      {presentation.amountPrefix}
                      {formatCurrency(item.amount)}
                    </Text>
                  </View>

                  <Text className="text-body font-semibold text-foreground" numberOfLines={2}>
                    {item.description || '—'}
                  </Text>

                  {qtyRateLine ? (
                    <Text className="text-caption text-foreground-secondary">{qtyRateLine}</Text>
                  ) : null}
                </View>
              );
            })}

            {transactions.length > visibleCount ? (
              <View className="mt-1.5">
                <Button
                  title={`Show More (${transactions.length - visibleCount} remaining)`}
                  variant="outline"
                  onPress={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                />
              </View>
            ) : null}
          </>
        )}
      </Card>
    </View>
  );
}
