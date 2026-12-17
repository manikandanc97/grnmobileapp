import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { router } from 'expo-router';
import { safePush } from '@/lib/navigationHistory';
import { Plus, Coins, IndianRupee, BookOpen } from 'lucide-react-native';
import { BudgetSummary } from '@/lib/finance';
import { CashTransactionRow, CashBookSummary } from '@/services/cashBook';
import { ExpenseWithSite } from '@/services/expenses';
import { ExpenseCategory, PaymentStatus } from '@/types/dashboard';
import { CashTransactionCard } from '@/components/cashBook/CashTransactionCard';
import { ExpenseCard } from '@/components/expenses/ExpenseCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import { Button } from '@/components/ui/Button';
import { UiStyles } from '@/constants/uiStyles';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';
import { SiteCostCashTabSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';

interface SiteCostCashTabProps {
  siteId: string;
  siteName: string;
  isSiteReadOnly?: boolean;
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
  onRequestDeleteExpense?: (exp: ExpenseWithSite) => void;
  onOpenCashEntry: () => void;
  onOpenEditCash?: (tx: CashTransactionRow) => void;
  onRequestDeleteCash?: (tx: CashTransactionRow) => void;
}

export function SiteCostCashTab({
  siteId,
  siteName,
  isSiteReadOnly = false,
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
  onRequestDeleteExpense,
  onOpenCashEntry,
  onOpenEditCash,
  onRequestDeleteCash,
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
          <View style={styles.sectionTitleWrap}>
            <Coins size={18} color={Colors.light.success} strokeWidth={2} />
            <Text style={styles.sectionTitle}>Site Petty Cash Book</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View full Cash Book ledger"
            onPress={() =>
              safePush(router, {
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
            {!isSiteReadOnly && (
              <Button
                title="Cash Entry"
                size="compact"
                onPress={onOpenCashEntry}
                icon={<Plus size={15} color={Colors.light.surface} strokeWidth={2} />}
              />
            )}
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
        </View>

        {cashTransactions.length === 0 ? (
          <View style={styles.emptyCardWrap}>
            <EmptyState
              icon={<BookOpen size={36} color={Colors.light.textMuted} strokeWidth={2} />}
              title="No cash transactions"
              description={`No petty cash entries recorded for ${siteName} yet.`}
            />
          </View>
        ) : (
          <View style={styles.cardsList}>
            <Text style={styles.recentTxTitle}>Cash Transactions ({cashTransactions.length})</Text>
            {cashTransactions.map((tx) => (
              <CashTransactionCard
                key={tx.id}
                transaction={tx}
                showRunningBalance={false}
                onEdit={!isSiteReadOnly && onOpenEditCash ? () => onOpenEditCash(tx) : undefined}
                onDelete={!isSiteReadOnly && onRequestDeleteCash ? () => onRequestDeleteCash(tx) : undefined}
              />
            ))}
            {(hasMoreCash || loadingMoreCash || loadMoreCashError) && onLoadMoreCash && (
              <View style={styles.loadMoreWrap}>
                {loadMoreCashError ? (
                  <Text style={styles.loadMoreError}>{loadMoreCashError}</Text>
                ) : null}
                <Button
                  title={
                    loadingMoreCash
                      ? 'Loading...'
                      : loadMoreCashError
                        ? 'Retry Load More'
                        : 'Load More Cash Entries'
                  }
                  variant="outline"
                  disabled={Boolean(loadingMoreCash)}
                  onPress={onLoadMoreCash}
                />
              </View>
            )}
          </View>
        )}
      </View>

      <View style={styles.moduleSection}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleWrap}>
            <IndianRupee size={18} color={Colors.light.error} strokeWidth={2} />
            <Text style={styles.sectionTitle}>Project Expenses & Bills</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all site expenses"
            onPress={() =>
              safePush(router, {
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
            {!isSiteReadOnly && (
              <Button
                title="Add Expense"
                size="compact"
                onPress={onOpenAddExpense}
                icon={<Plus size={15} color={Colors.light.surface} strokeWidth={2} />}
              />
            )}
          </View>
        </View>

        {siteExpenses.length === 0 ? (
          <View style={styles.emptyCardWrap}>
            <EmptyState
              icon={<IndianRupee size={36} color={Colors.light.textMuted} strokeWidth={2} />}
              title="No expenses recorded"
              description={`No project expenses or bills recorded for ${siteName} yet.`}
            />
          </View>
        ) : (
          <View style={styles.cardsList}>
            <Text style={styles.recentTxTitle}>Project Expenses ({siteExpenses.length})</Text>
            {siteExpenses.map((exp) => (
              <ExpenseCard
                key={exp.id}
                expense={{
                  id: exp.id,
                  title: exp.title,
                  amount: exp.amount || 0,
                  category: (exp.category || 'Quick Expense') as ExpenseCategory,
                  siteId: exp.site_id,
                  siteName,
                  expenseDate: exp.expense_date,
                  vendor: exp.vendor ?? '',
                  paymentStatus: exp.payment_status as PaymentStatus,
                  reference: exp.reference ?? undefined,
                  notes: exp.notes ?? undefined,
                }}
                onPress={() => safePush(router, `/(app)/expenses/${exp.id}`)}
                onEdit={!isSiteReadOnly ? () => onOpenEditExpense(exp) : undefined}
                onDelete={!isSiteReadOnly && onRequestDeleteExpense ? () => onRequestDeleteExpense(exp) : undefined}
              />
            ))}
            {(hasMoreExpenses || loadingMoreExpenses || loadMoreExpensesError) && onLoadMoreExpenses && (
              <View style={styles.loadMoreWrap}>
                {loadMoreExpensesError ? (
                  <Text style={styles.loadMoreError}>{loadMoreExpensesError}</Text>
                ) : null}
                <Button
                  title={
                    loadingMoreExpenses
                      ? 'Loading...'
                      : loadMoreExpensesError
                        ? 'Retry Load More'
                        : 'Load More Expenses'
                  }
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
    backgroundColor: Colors.light.surfaceMuted,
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
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  costSplitValue: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  moduleSection: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  sectionTitle: {
    ...Typography.sectionTitle,
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.text,
  },
  seeAllText: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.brand,
  },
  cashBookCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  expenseSummaryCard: {
    ...UiStyles.card,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  cashOnHandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cashOnHandLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  cashOnHandValue: {
    ...Typography.sectionTitle,
    fontSize: 20,
    fontWeight: '700',
    color: Colors.light.text,
    marginTop: 2,
  },
  pendingExpenseLabel: {
    ...Typography.caption,
    color: Colors.light.warning,
    fontWeight: '600',
    marginTop: 2,
  },
  cashFlowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  cashFlowCol: {
    flex: 1,
  },
  cashFlowLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  cashInwardVal: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.success,
    marginTop: 2,
  },
  cashOutwardVal: {
    ...Typography.secondary,
    fontWeight: '700',
    color: Colors.light.error,
    marginTop: 2,
  },
  cardsList: {
    gap: Spacing.xs,
  },
  emptyCardWrap: {
    ...UiStyles.card,
    ...Shadows.sm,
  },
  recentTxTitle: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    marginBottom: Spacing.xs,
  },
  loadMoreWrap: {
    alignItems: 'center',
    paddingTop: Spacing.xs,
    gap: Spacing.xs + 2,
  },
  loadMoreError: {
    ...Typography.caption,
    color: Colors.light.error,
  },
});
