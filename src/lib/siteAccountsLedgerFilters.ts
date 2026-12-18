import {
  getEndOfWeek,
  getStartOfWeek,
  isDateInCurrentMonth,
  isDateInCurrentWeek,
  isDateToday,
  normalizeExpenseDateStr,
} from '@/lib/dateUtils';
import { fromPaise, toPaise } from '@/lib/finance';
import type { UnifiedLedgerEntryKind, UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  formatLedgerEntryTitle,
  getWeeklySalaryDisplayMetadata,
} from './siteAccountsLedgerPresentation';
import type {
  FilteredLedgerSummary,
  LedgerDateRangeFilter,
  LedgerExpenseTypeFilter,
  PaginatedLedgerResult,
  QuantityUnitTotal,
  SiteAccountLedgerFilters,
} from './siteAccountsLedgerTypes';

const LABOUR_FILTER_KINDS: ReadonlySet<UnifiedLedgerEntryKind> = new Set([
  'labour_advance',
  'labour_settlement',
]);

const OTHER_EXPENSE_FILTER_KINDS: ReadonlySet<UnifiedLedgerEntryKind> = new Set([
  'expense',
  'material_purchase',
  'material_legacy',
]);

/**
 * Returns unified ledger entries for the primary Accounts ledger view,
 * excluding unpaid calculated daily attendance wage rows (cash-based ledger).
 */
export function filterAccountsLedgerEntries(
  entries: readonly UnifiedLedgerItem[],
): UnifiedLedgerItem[] {
  return entries.filter((item) => item.entryKind !== 'labour_wages');
}

/**
 * Returns a bounded slice of ledger entries for efficient list rendering.
 * Summary totals remain computed across all site records separately.
 */
export function paginateLedgerEntries(
  entries: readonly UnifiedLedgerItem[],
  limit: number,
): PaginatedLedgerResult {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 25;
  return {
    items: entries.slice(0, safeLimit),
    hasMore: entries.length > safeLimit,
    totalCount: entries.length,
  };
}

export function hasActiveSiteAccountFilters(filters: SiteAccountLedgerFilters): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.transactionType !== 'all' ||
    filters.dateRange !== 'all'
  );
}

export function countActiveSiteAccountFacetFilters(filters: SiteAccountLedgerFilters): number {
  let count = 0;
  if (filters.transactionType !== 'all') count += 1;
  if (filters.dateRange !== 'all') count += 1;
  return count;
}

export function matchesLedgerSearchQuery(
  item: UnifiedLedgerItem,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  const descMatch = (item.description ?? '').toLowerCase().includes(normalizedQuery);
  if (descMatch) return true;
  const supplierMatch = (item.supplierName ?? '').toLowerCase().includes(normalizedQuery);
  if (supplierMatch) return true;
  const categoryMatch = (item.category ?? '').toLowerCase().includes(normalizedQuery);
  if (categoryMatch) return true;
  const workLabelMatch = (item.labourMeta?.workLabel ?? '').toLowerCase().includes(normalizedQuery);
  if (workLabelMatch) return true;
  if (item.entryKind === 'labour_wages' && ('labour wages'.includes(normalizedQuery) || 'labor'.includes(normalizedQuery))) {
    return true;
  }
  if (item.entryKind === 'labour_settlement') {
    const display = getWeeklySalaryDisplayMetadata(item);
    if (display.title.toLowerCase().includes(normalizedQuery)) return true;
    if (display.workGroupsLabel.toLowerCase().includes(normalizedQuery)) return true;
    if (display.salaryPeriodLabel && display.salaryPeriodLabel.toLowerCase().includes(normalizedQuery)) {
      return true;
    }
  }
  const normalizedTitle = formatLedgerEntryTitle(item).toLowerCase();
  if (normalizedTitle.includes(normalizedQuery)) return true;
  return false;
}

export function matchesLedgerExpenseType(
  item: UnifiedLedgerItem,
  expenseType: LedgerExpenseTypeFilter,
): boolean {
  if (expenseType === 'all') return true;
  if (expenseType === 'labour') {
    return LABOUR_FILTER_KINDS.has(item.entryKind);
  }
  if (expenseType === 'other') {
    return OTHER_EXPENSE_FILTER_KINDS.has(item.entryKind) || item.source === 'materials';
  }
  return true;
}

export const matchesLedgerTransactionType = matchesLedgerExpenseType;

export function resolveLedgerDateRangeBounds(
  dateRange: LedgerDateRangeFilter,
  customStartDate: string | null,
  customEndDate: string | null,
  referenceDate: Date = new Date(),
): { startDate: string | null; endDate: string | null } {
  if (dateRange === 'all') {
    return { startDate: null, endDate: null };
  }
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const d = String(referenceDate.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;

  if (dateRange === 'today') {
    return { startDate: todayStr, endDate: todayStr };
  }
  if (dateRange === 'this_week') {
    const start = getStartOfWeek(referenceDate);
    const end = getEndOfWeek(referenceDate);
    const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    const endStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    return { startDate: startStr, endDate: endStr };
  }
  if (dateRange === 'this_month') {
    const lastDay = new Date(y, referenceDate.getMonth() + 1, 0).getDate();
    return {
      startDate: `${y}-${m}-01`,
      endDate: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  if (dateRange === 'custom') {
    const startNorm = normalizeExpenseDateStr(customStartDate);
    const endNorm = normalizeExpenseDateStr(customEndDate);
    if (startNorm && endNorm) {
      return startNorm <= endNorm
        ? { startDate: startNorm, endDate: endNorm }
        : { startDate: endNorm, endDate: startNorm };
    }
    return { startDate: startNorm ?? null, endDate: endNorm ?? null };
  }
  return { startDate: null, endDate: null };
}

export function matchesLedgerDateFilter(
  itemDate: string,
  dateRange: LedgerDateRangeFilter,
  customStartDate: string | null,
  customEndDate: string | null,
  referenceDate?: Date,
): boolean {
  if (dateRange === 'all') return true;
  const norm = normalizeExpenseDateStr(itemDate);
  if (!norm) return false;

  if (dateRange === 'today') {
    if (!referenceDate) return isDateToday(norm);
    const y = referenceDate.getFullYear();
    const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
    const d = String(referenceDate.getDate()).padStart(2, '0');
    return norm === `${y}-${m}-${d}`;
  }

  if (dateRange === 'this_week') {
    if (!referenceDate) return isDateInCurrentWeek(norm);
    const start = getStartOfWeek(referenceDate);
    const end = getEndOfWeek(referenceDate);
    const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    const endStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    return norm >= startStr && norm <= endStr;
  }

  if (dateRange === 'this_month') {
    if (!referenceDate) return isDateInCurrentMonth(norm);
    const y = referenceDate.getFullYear();
    const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
    const monthPrefix = `${y}-${m}-`;
    return norm.startsWith(monthPrefix);
  }

  if (dateRange === 'custom') {
    const startNorm = normalizeExpenseDateStr(customStartDate);
    const endNorm = normalizeExpenseDateStr(customEndDate);
    if (!startNorm && !endNorm) return true;
    if (startNorm && endNorm) {
      const low = startNorm <= endNorm ? startNorm : endNorm;
      const high = startNorm <= endNorm ? endNorm : startNorm;
      return norm >= low && norm <= high;
    }
    if (startNorm) return norm >= startNorm;
    if (endNorm) return norm <= endNorm!;
  }

  return true;
}

/**
 * Filters the complete accessible site accounts ledger by search query, transaction type,
 * and date range before pagination while preserving chronological order.
 */
export function filterSiteAccountLedgerEntries(
  entries: readonly UnifiedLedgerItem[],
  filters: SiteAccountLedgerFilters,
  referenceDate?: Date,
): UnifiedLedgerItem[] {
  const normalizedQuery = filters.query.trim().toLowerCase();
  const hasQuery = normalizedQuery.length > 0;
  const hasType = filters.transactionType !== 'all';
  const hasDate = filters.dateRange !== 'all';

  if (!hasQuery && !hasType && !hasDate) {
    return entries.slice();
  }

  return entries.filter((item) => {
    if (hasQuery && !matchesLedgerSearchQuery(item, normalizedQuery)) return false;
    if (hasType && !matchesLedgerTransactionType(item, filters.transactionType)) return false;
    if (
      hasDate &&
      !matchesLedgerDateFilter(
        item.date,
        filters.dateRange,
        filters.customStartDate,
        filters.customEndDate,
        referenceDate,
      )
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Computes paise-safe financial totals and unit-grouped quantity totals for filtered entries.
 * Different units are never combined.
 */
export function computeFilteredLedgerSummary(
  entries: readonly UnifiedLedgerItem[],
): FilteredLedgerSummary {
  let paymentInPaise = 0;
  let paymentOutPaise = 0;
  let expensesTotalPaise = 0;
  const unitMap = new Map<string, { displayUnit: string; totalQuantity: number }>();

  for (const item of entries) {
    const cashPaise = toPaise(item.cashAmount);
    if (item.cashImpact === 'in') {
      paymentInPaise += cashPaise;
    } else if (item.cashImpact === 'out') {
      paymentOutPaise += cashPaise;
      expensesTotalPaise += cashPaise;
    }

    if (
      item.quantity !== null &&
      Number.isFinite(item.quantity) &&
      item.quantity > 0 &&
      item.unit &&
      item.unit.trim().length > 0
    ) {
      const trimmedUnit = item.unit.trim();
      const key = trimmedUnit.toLowerCase();
      const existing = unitMap.get(key);
      if (existing) {
        existing.totalQuantity += item.quantity;
      } else {
        unitMap.set(key, { displayUnit: trimmedUnit, totalQuantity: item.quantity });
      }
    }
  }

  const quantityTotalsByUnit: QuantityUnitTotal[] = Array.from(unitMap.values()).map((entry) => ({
    unit: entry.displayUnit,
    totalQuantity: Math.round(entry.totalQuantity * 1000) / 1000,
  }));

  return {
    matchingCount: entries.length,
    paymentIn: fromPaise(paymentInPaise),
    paymentOut: fromPaise(paymentOutPaise),
    balance: fromPaise(paymentInPaise - paymentOutPaise),
    expensesTotal: fromPaise(expensesTotalPaise),
    quantityTotalsByUnit,
  };
}
