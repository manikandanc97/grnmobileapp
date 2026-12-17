import { cleanSuggestionWording, normalizeSuggestionKey } from '@/lib/expenseSuggestions';
import { fromPaise, toPaise } from '@/lib/finance';
import { isDateStrInRange, type ReportDateRange } from '@/lib/reportsCalculations';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import { computeFilteredLedgerSummary, type QuantityUnitTotal } from '@/lib/siteAccountsLedger';

export interface SupplierLedgerEntry extends UnifiedLedgerItem {
  siteName: string;
  supplierKey: string;
  supplierDisplayName: string;
}

export interface SupplierDirectoryItem {
  key: string;
  displayName: string;
  displayVariants: string[];
  transactionCount: number;
  siteCount: number;
  siteIds: string[];
  purchaseExpenseTotal: number;
  cashOutTotal: number;
  cashInTotal: number;
  lastTransactionDate: string;
}

export interface SupplierSiteBreakdown {
  siteId: string;
  siteName: string;
  transactionCount: number;
  purchaseExpenseTotal: number;
  cashOutTotal: number;
  cashInTotal: number;
  quantityTotalsByUnit: QuantityUnitTotal[];
}

export interface SupplierAccountSummary {
  supplierKey: string;
  displayName: string;
  matchingCount: number;
  siteCount: number;
  purchaseExpenseTotal: number;
  cashOutTotal: number;
  cashInTotal: number;
  quantityTotalsByUnit: QuantityUnitTotal[];
  excludedDuplicateCount: number;
}

export interface SupplierAccountView {
  summary: SupplierAccountSummary;
  siteBreakdown: SupplierSiteBreakdown[];
  transactions: SupplierLedgerEntry[];
  fullSummary: SupplierAccountSummary;
  fullSiteBreakdown: SupplierSiteBreakdown[];
  fullTransactions: SupplierLedgerEntry[];
}

/**
 * Normalizes supplier names (outer/internal whitespace + case) for exact matching
 * without merging distinct suppliers.
 */
export function normalizeSupplierMatchKey(raw: string | null | undefined): string {
  return normalizeSuggestionKey(raw ?? '');
}

/**
 * Preserves the original supplier display name while trimming outer whitespace.
 */
export function formatSupplierDisplayName(raw: string | null | undefined): string {
  return cleanSuggestionWording(raw ?? '');
}

function resolveSiteName(
  siteId: string,
  siteNameById?: ReadonlyMap<string, string> | Record<string, string>,
): string {
  if (!siteNameById) return 'Unknown Site';
  if (siteNameById instanceof Map) {
    return siteNameById.get(siteId) || 'Unknown Site';
  }
  return (siteNameById as Record<string, string>)[siteId] || 'Unknown Site';
}

/**
 * Filters unified ledger items to supplier-attributed records belonging strictly to the
 * authenticated owner's active sites.
 */
export function filterOwnerScopedSupplierEntries(params: {
  entries: readonly UnifiedLedgerItem[];
  ownerId?: string | null;
  allowedSiteIds?: ReadonlySet<string> | null;
  siteNameById?: ReadonlyMap<string, string> | Record<string, string>;
}): SupplierLedgerEntry[] {
  const normalizedOwnerId = (params.ownerId ?? '').trim();
  const allowedSiteIds = params.allowedSiteIds ?? null;
  const result: SupplierLedgerEntry[] = [];

  for (const item of params.entries) {
    if (normalizedOwnerId && item.ownerId && item.ownerId !== normalizedOwnerId) {
      continue;
    }
    if (allowedSiteIds && !allowedSiteIds.has(item.siteId)) {
      continue;
    }

    const displayName = formatSupplierDisplayName(item.supplierName);
    const key = normalizeSupplierMatchKey(displayName);
    if (!key || !displayName) {
      continue;
    }

    result.push({
      ...item,
      siteName: resolveSiteName(item.siteId, params.siteNameById),
      supplierKey: key,
      supplierDisplayName: displayName,
    });
  }

  return result;
}

function computeSupplierFinancials(entries: readonly SupplierLedgerEntry[]): {
  purchaseExpenseTotal: number;
  cashOutTotal: number;
  cashInTotal: number;
  quantityTotalsByUnit: QuantityUnitTotal[];
  excludedDuplicateCount: number;
} {
  const ledgerSummary = computeFilteredLedgerSummary(entries);
  let excludedDuplicateCount = 0;
  for (const item of entries) {
    if (item.deduplicatedReason) {
      excludedDuplicateCount += 1;
    }
  }

  return {
    purchaseExpenseTotal: ledgerSummary.expensesTotal,
    cashOutTotal: ledgerSummary.paymentOut,
    cashInTotal: ledgerSummary.paymentIn,
    quantityTotalsByUnit: ledgerSummary.quantityTotalsByUnit,
    excludedDuplicateCount,
  };
}

/**
 * Builds a searchable directory of suppliers across the owner's sites.
 * Only whitespace/case variants of the same normalized key are grouped together.
 */
export function buildSupplierDirectory(
  entries: readonly SupplierLedgerEntry[],
  searchQuery = '',
): SupplierDirectoryItem[] {
  const grouped = new Map<
    string,
    {
      key: string;
      displayName: string;
      variants: Set<string>;
      siteIds: Set<string>;
      transactionCount: number;
      purchasePaise: number;
      cashOutPaise: number;
      cashInPaise: number;
      lastDate: string;
    }
  >();

  for (const item of entries) {
    const existing = grouped.get(item.supplierKey);
    const purchasePaise = toPaise(item.costImpact);
    const cashOutPaise = item.cashImpact === 'out' ? toPaise(item.cashAmount) : 0;
    const cashInPaise = item.cashImpact === 'in' ? toPaise(item.cashAmount) : 0;

    if (!existing) {
      grouped.set(item.supplierKey, {
        key: item.supplierKey,
        displayName: item.supplierDisplayName,
        variants: new Set([item.supplierDisplayName]),
        siteIds: new Set([item.siteId]),
        transactionCount: 1,
        purchasePaise,
        cashOutPaise,
        cashInPaise,
        lastDate: item.date || '',
      });
      continue;
    }

    existing.variants.add(item.supplierDisplayName);
    existing.siteIds.add(item.siteId);
    existing.transactionCount += 1;
    existing.purchasePaise += purchasePaise;
    existing.cashOutPaise += cashOutPaise;
    existing.cashInPaise += cashInPaise;

    // Entries are normally newest-first, but compare explicitly for determinism
    if (item.date && (!existing.lastDate || item.date > existing.lastDate)) {
      existing.lastDate = item.date;
      existing.displayName = item.supplierDisplayName;
    }
  }

  const normalizedQuery = normalizeSupplierMatchKey(searchQuery);
  const items: SupplierDirectoryItem[] = [];

  for (const g of grouped.values()) {
    const variants = Array.from(g.variants);
    if (normalizedQuery) {
      const matchesKey = g.key.includes(normalizedQuery);
      const matchesVariant = variants.some((v) =>
        normalizeSupplierMatchKey(v).includes(normalizedQuery),
      );
      if (!matchesKey && !matchesVariant) {
        continue;
      }
    }

    items.push({
      key: g.key,
      displayName: g.displayName,
      displayVariants: variants,
      transactionCount: g.transactionCount,
      siteCount: g.siteIds.size,
      siteIds: Array.from(g.siteIds),
      purchaseExpenseTotal: fromPaise(g.purchasePaise),
      cashOutTotal: fromPaise(g.cashOutPaise),
      cashInTotal: fromPaise(g.cashInPaise),
      lastTransactionDate: g.lastDate,
    });
  }

  return items.sort((a, b) => {
    if (a.lastTransactionDate !== b.lastTransactionDate) {
      return a.lastTransactionDate > b.lastTransactionDate ? -1 : 1;
    }
    if (a.purchaseExpenseTotal !== b.purchaseExpenseTotal) {
      return b.purchaseExpenseTotal - a.purchaseExpenseTotal;
    }
    return a.displayName.localeCompare(b.displayName);
  });
}

export function buildSupplierSiteBreakdown(
  entries: readonly SupplierLedgerEntry[],
): SupplierSiteBreakdown[] {
  const bySite = new Map<string, { siteName: string; items: SupplierLedgerEntry[] }>();

  for (const item of entries) {
    const existing = bySite.get(item.siteId);
    if (existing) {
      existing.items.push(item);
    } else {
      bySite.set(item.siteId, { siteName: item.siteName, items: [item] });
    }
  }

  const breakdown: SupplierSiteBreakdown[] = [];
  for (const [siteId, group] of bySite.entries()) {
    const fin = computeSupplierFinancials(group.items);
    breakdown.push({
      siteId,
      siteName: group.siteName,
      transactionCount: group.items.length,
      purchaseExpenseTotal: fin.purchaseExpenseTotal,
      cashOutTotal: fin.cashOutTotal,
      cashInTotal: fin.cashInTotal,
      quantityTotalsByUnit: fin.quantityTotalsByUnit,
    });
  }

  return breakdown.sort((a, b) => {
    if (a.purchaseExpenseTotal !== b.purchaseExpenseTotal) {
      return b.purchaseExpenseTotal - a.purchaseExpenseTotal;
    }
    if (a.cashOutTotal !== b.cashOutTotal) {
      return b.cashOutTotal - a.cashOutTotal;
    }
    return a.siteName.localeCompare(b.siteName);
  });
}

function summarizeSupplierEntries(
  supplierKey: string,
  displayName: string,
  entries: readonly SupplierLedgerEntry[],
): SupplierAccountSummary {
  const fin = computeSupplierFinancials(entries);
  const siteIds = new Set(entries.map((e) => e.siteId));
  return {
    supplierKey,
    displayName,
    matchingCount: entries.length,
    siteCount: siteIds.size,
    purchaseExpenseTotal: fin.purchaseExpenseTotal,
    cashOutTotal: fin.cashOutTotal,
    cashInTotal: fin.cashInTotal,
    quantityTotalsByUnit: fin.quantityTotalsByUnit,
    excludedDuplicateCount: fin.excludedDuplicateCount,
  };
}

/**
 * Computes both full (all-sites, all-dates) and filtered (site + date range) views
 * for a selected supplier without double-counting purchases and cash movements.
 */
export function buildSupplierAccountView(params: {
  allOwnerEntries: readonly SupplierLedgerEntry[];
  supplierKey: string;
  selectedSiteId?: string;
  dateRange?: ReportDateRange;
}): SupplierAccountView {
  const normalizedKey = normalizeSupplierMatchKey(params.supplierKey);
  const fullTransactions = normalizedKey
    ? params.allOwnerEntries.filter((item) => item.supplierKey === normalizedKey)
    : [];

  const displayName =
    fullTransactions[0]?.supplierDisplayName ||
    formatSupplierDisplayName(params.supplierKey) ||
    'Supplier';

  const siteFilter = (params.selectedSiteId ?? '').trim();
  const hasSiteFilter = Boolean(siteFilter && siteFilter !== 'all');
  const dateRange = params.dateRange;
  const hasDateFilter = Boolean(dateRange && !dateRange.isAllTime);

  const transactions = fullTransactions.filter((item) => {
    if (hasSiteFilter && item.siteId !== siteFilter) return false;
    if (hasDateFilter && dateRange && !isDateStrInRange(item.date, dateRange)) return false;
    return true;
  });

  const fullSummary = summarizeSupplierEntries(normalizedKey, displayName, fullTransactions);
  const fullSiteBreakdown = buildSupplierSiteBreakdown(fullTransactions);

  const summary = summarizeSupplierEntries(normalizedKey, displayName, transactions);
  const siteBreakdown = buildSupplierSiteBreakdown(transactions);

  return {
    summary,
    siteBreakdown,
    transactions,
    fullSummary,
    fullSiteBreakdown,
    fullTransactions,
  };
}
