import type { Database } from '@/types/database';
import { fromPaise, toPaise } from '@/lib/finance';

export type CashTransactionRow = Database['public']['Tables']['site_cash_transactions']['Row'];
export type CashTransactionInsert = Database['public']['Tables']['site_cash_transactions']['Insert'];
export type CashTransactionUpdate = Database['public']['Tables']['site_cash_transactions']['Update'];

export type TransactionType = 'INWARD' | 'OUTWARD';

export interface CashBookSummary {
  totalInward: number;
  totalOutward: number;
  cashOnHand: number;
}

export interface CashTransactionsFetchResult {
  data: CashTransactionRow[];
  isCached: boolean;
  cachedAt: string | null;
  isPartialCache?: boolean;
  totalCount?: number;
}

export function computeCashBookSummaryFromRows(
  rows: Pick<CashTransactionRow, 'transaction_type' | 'amount'>[],
): CashBookSummary {
  let inwardPaise = 0;
  let outwardPaise = 0;
  for (const row of rows) {
    const amtPaise = toPaise(row.amount);
    if (row.transaction_type === 'INWARD') {
      inwardPaise += amtPaise;
    } else if (row.transaction_type === 'OUTWARD') {
      outwardPaise += amtPaise;
    }
  }
  return {
    totalInward: fromPaise(inwardPaise),
    totalOutward: fromPaise(outwardPaise),
    cashOnHand: fromPaise(inwardPaise - outwardPaise),
  };
}

export function filterCashRowsLocally(
  rows: CashTransactionRow[],
  options?: {
    fromDate?: string;
    toDate?: string;
    searchQuery?: string;
    transactionType?: TransactionType;
  },
  pendingDeletes?: Set<string>,
): CashTransactionRow[] {
  let filtered = rows;
  if (pendingDeletes && pendingDeletes.size > 0) {
    filtered = filtered.filter((t) => !pendingDeletes.has(t.id));
  }
  if (options?.fromDate) {
    filtered = filtered.filter((t) => t.transaction_date >= options.fromDate!);
  }
  if (options?.toDate) {
    filtered = filtered.filter((t) => t.transaction_date <= options.toDate!);
  }
  if (options?.transactionType) {
    filtered = filtered.filter((t) => t.transaction_type === options.transactionType);
  }
  if (options?.searchQuery?.trim()) {
    const q = options.searchQuery.trim().toLowerCase();
    filtered = filtered.filter((t) => t.particulars.toLowerCase().includes(q));
  }
  return filtered;
}

/**
 * Compute running balance array for a list of transactions ordered oldest→newest.
 * Returns transactions annotated with their running balance at each point.
 */
export function computeRunningBalance(
  transactions: CashTransactionRow[],
  openingBalance: number = 0,
): (CashTransactionRow & { runningBalance: number })[] {
  const sorted = [...transactions].sort((a, b) => {
    const dateDiff = a.transaction_date.localeCompare(b.transaction_date);
    if (dateDiff !== 0) return dateDiff;
    return a.created_at.localeCompare(b.created_at);
  });

  let balancePaise = toPaise(openingBalance);
  const result = sorted.map((t) => {
    if (t.transaction_type === 'INWARD') {
      balancePaise += toPaise(t.amount);
    } else {
      balancePaise -= toPaise(t.amount);
    }
    return { ...t, runningBalance: fromPaise(balancePaise) };
  });

  // Return in display order: newest first
  return result.reverse();
}
