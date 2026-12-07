import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Plus, Coins, IndianRupee } from 'lucide-react-native';
import { BudgetSummary } from '@/lib/finance';
import { CashTransactionRow, CashBookSummary } from '@/services/cashBook';
import { ExpenseWithSite } from '@/services/expenses';
import { formatDateHuman } from '@/lib/dateUtils';
import { Money } from '@/components/ui/Money';
import { Button } from '@/components/ui/Button';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';
import { SiteCostCashTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

interface SiteCostCashTabProps {
  siteId: string;
  siteName: string;
  budgetSummary: BudgetSummary | null | undefined;
  cashSummary: CashBookSummary | null | undefined;
  cashTransactions: CashTransactionRow[];
  siteExpenses: ExpenseWithSite[];
  totalSiteExpenses: number;
  pendingSiteExpenses: number;
  loading?: boolean;
  hasMoreCash?: boolean;
  loadingMoreCash?: boolean;
  loadMoreCashError?: string | null;
  onLoadMoreCash?: () => void;
  hasMoreExpenses?: boolean;
  loadingMoreExpenses?: boolean;
  loadMoreExpensesError?: string | null;
  onLoadMoreExpenses?: () => void;
  onOpenAddExpense: () => void;
  onOpenEditExpense: (exp: ExpenseWithSite) => void;
}

export function SiteCostCashTab({
  siteId,
  siteName,
  budgetSummary,
  cashSummary,
  cashTransactions,
  siteExpenses,
  totalSiteExpenses,
  pendingSiteExpenses,
  loading,
  hasMoreCash,
  loadingMoreCash,
  loadMoreCashError,
  onLoadMoreCash,
  hasMoreExpenses,
  loadingMoreExpenses,
  loadMoreExpensesError,
  onLoadMoreExpenses,
  onOpenAddExpense,
  onOpenEditExpense,
}: SiteCostCashTabProps) {
  if (loading) {
    return <SiteCostCashTabSkeleton />;
  }
  return (
    <View style={styles.tabContent}>
      {budgetSummary && (
        <View style={styles.subHeaderCard}>
          <View style={styles.subHeaderRow}>
            <View>
              <Text style={styles.subHeaderTitle}>Total Project Cost</Text>
              <Text style={styles.subHeaderSubtitle}>
                Spent ₹{budgetSummary.totalSpent.toLocaleString('en-IN')} of ₹
                {budgetSummary.totalBudget.toLocaleString('en-IN')}
              </Text>
            </View>
            <Text style={styles.budgetPercentBadge}>{budgetSummary.usagePercent.toFixed(1)}%</Text>
          </View>

          <View style={styles.progressTrack}>
            <View
              style={[
                styles.financeProgressFill,
                { width: `${Math.min(100, Math.max(0, budgetSummary.usagePercent))}%` },
                budgetSummary.status === 'Exceeded' && { backgroundColor: Colors.light.error },
                budgetSummary.status === 'Near Limit' && { backgroundColor: Colors.light.warning },
              ]}
            />
          </View>

          <View style={styles.costSplitRow}>
            <View style={styles.costSplitItem}>
              <Text style={styles.costSplitLabel}>Materials</Text>
              <Money amount={budgetSummary.materialCost} style={styles.costSplitValue} />
            </View>
            <View style={styles.costSplitItem}>
              <Text style={styles.costSplitLabel}>Labour</Text>
              <Money amount={budgetSummary.laborCost} style={styles.costSplitValue} />
            </View>
            <View style={styles.costSplitItem}>
              <Text style={styles.costSplitLabel}>Expenses</Text>
              <Money amount={budgetSummary.expenseCost} style={styles.costSplitValue} />
            </View>
          </View>
        </View>
      )}

      <View style={styles.moduleSection}>
        <View style={styles.sectionHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Coins size={18} color={Colors.light.success} style={{ marginRight: 6 }} />
            <Text style={styles.sectionTitle}>Site Petty Cash Book</Text>
          </View>
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/(app)/cash-book',
                params: { siteId, siteName },
              })
            }
          >
            <Text style={styles.seeAllText}>View Ledger &gt;</Text>
          </Pressable>
        </View>

        <View style={styles.cashBookCard}>
          <View style={styles.cashOnHandRow}>
            <View>
              <Text style={styles.cashOnHandLabel}>Cash on Hand</Text>
              <Money amount={cashSummary?.cashOnHand ?? 0} style={styles.cashOnHandValue} />
            </View>
            <Button
              title="Cash Entry"
              onPress={() =>
                router.push({
                  pathname: '/(app)/cash-book/add',
                  params: { siteId, siteName },
                })
              }
              icon={<Plus size={15} color={Colors.light.surface} />}
              style={{ height: 38, paddingHorizontal: 12 }}
            />
          </View>

          <View style={styles.cashFlowRow}>
            <View style={styles.cashFlowCol}>
              <Text style={styles.cashFlowLabel}>Total Inward (+)</Text>
              <Money amount={cashSummary?.totalInward ?? 0} style={styles.cashInwardVal} />
            </View>
            <View style={styles.cashFlowCol}>
              <Text style={styles.cashFlowLabel}>Total Outward (-)</Text>
              <Money amount={cashSummary?.totalOutward ?? 0} style={styles.cashOutwardVal} />
            </View>
          </View>

          {cashTransactions.length > 0 && (
            <View style={styles.recentTxList}>
              <Text style={styles.recentTxTitle}>Cash Transactions ({cashTransactions.length})</Text>
              {cashTransactions.map((tx) => (
                <View key={tx.id} style={styles.recentTxItem}>
                  <View style={styles.recentTxLeft}>
                    <Text style={styles.recentTxParticulars} numberOfLines={1}>
                      {tx.particulars}
                    </Text>
                    <Text style={styles.recentTxDate}>
                      {formatDateHuman(tx.transaction_date)}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.recentTxAmount,
                      tx.transaction_type === 'INWARD' ? styles.txInward : styles.txOutward,
                    ]}
                  >
                    {tx.transaction_type === 'INWARD' ? '+ ' : '- '}₹
                    {tx.amount.toLocaleString('en-IN')}
                  </Text>
                </View>
              ))}
              {(hasMoreCash || loadingMoreCash || loadMoreCashError) && onLoadMoreCash && (
                <View style={{ alignItems: 'center', paddingTop: Spacing.xs, gap: 6 }}>
                  {loadMoreCashError ? (
                    <Text style={{ color: Colors.light.error, fontSize: 12 }}>{loadMoreCashError}</Text>
                  ) : null}
                  <Button
                    title={loadingMoreCash ? 'Loading...' : loadMoreCashError ? 'Retry Load More' : 'Load More Cash Entries'}
                    variant="outline"
                    disabled={Boolean(loadingMoreCash)}
                    onPress={onLoadMoreCash}
                  />
                </View>
              )}
            </View>
          )}
        </View>
      </View>

      <View style={styles.moduleSection}>
        <View style={styles.sectionHeaderRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IndianRupee size={18} color={Colors.light.error} style={{ marginRight: 6 }} />
            <Text style={styles.sectionTitle}>Project Expenses & Bills</Text>
          </View>
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/(app)/expenses',
                params: { siteId },
              })
            }
          >
            <Text style={styles.seeAllText}>View All &gt;</Text>
          </Pressable>
        </View>

        <View style={styles.expenseSummaryCard}>
          <View style={styles.cashOnHandRow}>
            <View>
              <Text style={styles.cashOnHandLabel}>Total Expenses</Text>
              <Money amount={totalSiteExpenses} style={styles.cashOnHandValue} />
              <Text style={styles.pendingExpenseLabel}>
                {pendingSiteExpenses > 0
                  ? `₹${pendingSiteExpenses.toLocaleString('en-IN')} Pending`
                  : 'All Bills Paid'}
              </Text>
            </View>
            <Button
              title="Add Expense"
              onPress={onOpenAddExpense}
              icon={<Plus size={15} color={Colors.light.surface} />}
              style={{ height: 38, paddingHorizontal: 12 }}
            />
          </View>

          {siteExpenses.length > 0 && (
            <View style={styles.recentTxList}>
              <Text style={styles.recentTxTitle}>Project Expenses ({siteExpenses.length})</Text>
              {siteExpenses.map((exp) => (
                <Pressable
                  key={exp.id}
                  style={styles.recentTxItem}
                  onPress={() => onOpenEditExpense(exp)}
                >
                  <View style={styles.recentTxLeft}>
                    <Text style={styles.recentTxParticulars} numberOfLines={1}>
                      {exp.title}
                    </Text>
                    <Text style={styles.recentTxDate}>
                      {exp.category} • {exp.payment_status}
                    </Text>
                  </View>
                  <Money amount={exp.amount} style={styles.recentTxExpenseVal} />
                </Pressable>
              ))}
              {(hasMoreExpenses || loadingMoreExpenses || loadMoreExpensesError) && onLoadMoreExpenses && (
                <View style={{ alignItems: 'center', paddingTop: Spacing.xs, gap: 6 }}>
                  {loadMoreExpensesError ? (
                    <Text style={{ color: Colors.light.error, fontSize: 12 }}>{loadMoreExpensesError}</Text>
                  ) : null}
                  <Button
                    title={loadingMoreExpenses ? 'Loading...' : loadMoreExpensesError ? 'Retry Load More' : 'Load More Expenses'}
                    variant="outline"
                    disabled={Boolean(loadingMoreExpenses)}
                    onPress={onLoadMoreExpenses}
                  />
                </View>
              )}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabContent: {
    gap: Spacing.md,
  },
  subHeaderCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  subHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  subHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  subHeaderSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  budgetPercentBadge: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  progressTrack: {
    height: 8,
    backgroundColor: Colors.light.border,
    borderRadius: Radius.full,
    overflow: 'hidden',
    marginTop: Spacing.sm,
  },
  financeProgressFill: {
    height: '100%',
    backgroundColor: Colors.light.primary,
    borderRadius: Radius.full,
  },
  costSplitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  costSplitItem: {
    flex: 1,
  },
  costSplitLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  costSplitValue: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  moduleSection: {
    marginBottom: Spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    ...UiStyles.sectionTitle,
    marginBottom: 0,
  },
  seeAllText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  cashBookCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  cashOnHandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  cashOnHandLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  cashOnHandValue: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  pendingExpenseLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.error,
    marginTop: 2,
  },
  cashFlowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    marginBottom: Spacing.md,
  },
  cashFlowCol: {
    flex: 1,
  },
  cashFlowLabel: {
    fontSize: 10,
    color: Colors.light.textSecondary,
  },
  cashInwardVal: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.success,
    marginTop: 2,
  },
  cashOutwardVal: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.error,
    marginTop: 2,
  },
  recentTxList: {
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  recentTxTitle: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textMuted,
    marginBottom: 8,
  },
  recentTxItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  recentTxLeft: {
    flex: 1,
    marginRight: 12,
  },
  recentTxParticulars: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  recentTxDate: {
    fontSize: 10,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  recentTxAmount: {
    fontSize: 13,
    fontWeight: '700',
  },
  recentTxExpenseVal: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.text,
  },
  txInward: {
    color: Colors.light.success,
  },
  txOutward: {
    color: Colors.light.error,
  },
  expenseSummaryCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
});
