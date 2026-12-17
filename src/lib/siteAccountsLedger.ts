import {
  formatDate,
  getEndOfWeek,
  getStartOfWeek,
  getToday,
  getTodayLocalDateStr,
  getYesterdayLocalDateStr,
  isDateInCurrentMonth,
  isDateInCurrentWeek,
  isDateToday,
  normalizeExpenseDateStr,
  parseSafeDate,
} from '@/lib/dateUtils';
import { formatCurrency, fromPaise, toPaise } from '@/lib/finance';
import type { UnifiedLedgerEntryKind, UnifiedLedgerItem } from '@/lib/siteAccounts';

export type LedgerIconKind =
  | 'cash_in'
  | 'cash_out'
  | 'material'
  | 'labour_payment'
  | 'supplier_payment'
  | 'machinery'
  | 'subcontract'
  | 'expense';

export type LedgerAmountTone = 'success' | 'error' | 'default';
export type LedgerStatusTone = 'warning' | 'muted' | 'info';

export interface LedgerEntryPresentation {
  iconKind: LedgerIconKind;
  typeLabel: string;
  quantityRateText: string | null;
  statusLabel: string | null;
  statusTone: LedgerStatusTone | null;
  amountPrefix: '+' | '-' | '';
  amountTone: LedgerAmountTone;
  isEditable: boolean;
}

export type LedgerListRow =
  | {
      type: 'header';
      id: string;
      date: string;
      label: string;
      count: number;
    }
  | {
      type: 'entry';
      id: string;
      item: UnifiedLedgerItem;
      isLastInGroup?: boolean;
    };

export interface PaginatedLedgerResult {
  items: UnifiedLedgerItem[];
  hasMore: boolean;
  totalCount: number;
}

/**
 * Returns unified ledger entries for the primary Accounts ledger view,
 * including daily labour attendance (work-wise accrued wages) alongside expenses and payments.
 */
export function filterAccountsLedgerEntries(
  entries: readonly UnifiedLedgerItem[],
): UnifiedLedgerItem[] {
  return entries.slice();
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

/**
 * Formats a YYYY-MM-DD ledger date into a compact human-readable group header.
 */
export function formatLedgerDateHeader(
  date: string,
  todayStr: string = getTodayLocalDateStr(),
  yesterdayStr: string = getYesterdayLocalDateStr(),
): string {
  const trimmed = (date ?? '').trim();
  if (!trimmed) return 'Undated';

  const parsed = parseSafeDate(trimmed);
  const formatted = parsed ? formatDate(parsed, 'dd MMM yyyy') : trimmed;

  if (trimmed === todayStr) return `Today · ${formatted}`;
  if (trimmed === yesterdayStr) return `Yesterday · ${formatted}`;
  return formatted;
}

/**
 * Flattens chronologically sorted ledger entries into date-grouped header and entry rows
 * with stable keys for FlatList rendering.
 */
export function buildGroupedLedgerRows(
  entries: readonly UnifiedLedgerItem[],
  todayStr: string = getTodayLocalDateStr(),
  yesterdayStr: string = getYesterdayLocalDateStr(),
): LedgerListRow[] {
  if (entries.length === 0) return [];

  const groups: { date: string; items: UnifiedLedgerItem[] }[] = [];
  for (const item of entries) {
    const key = (item.date ?? '').trim() || 'undated';
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.date === key) {
      lastGroup.items.push(item);
    } else {
      groups.push({ date: key, items: [item] });
    }
  }

  const rows: LedgerListRow[] = [];
  for (const group of groups) {
    const rawDate = group.date === 'undated' ? '' : group.date;
    rows.push({
      type: 'header',
      id: `header:${group.date}`,
      date: rawDate,
      label: formatLedgerDateHeader(rawDate, todayStr, yesterdayStr),
      count: group.items.length,
    });
    for (let i = 0; i < group.items.length; i += 1) {
      rows.push({
        type: 'entry',
        id: group.items[i].id,
        item: group.items[i],
        isLastInGroup: i === group.items.length - 1,
      });
    }
  }

  return rows;
}

function resolveExpenseIconKind(item: UnifiedLedgerItem): LedgerIconKind {
  const text = `${item.category ?? ''} ${item.description ?? ''}`.toLowerCase();
  if (/\b(jcb|machinery|machine|excavator|mixer|crane|equipment|tractor|hire|rent)\b/.test(text)) {
    return 'machinery';
  }
  if (/\b(subcontract|contractor|sub-contract|mason|plumbing|electrical|painting|flooring)\b/.test(text)) {
    return 'subcontract';
  }
  return 'expense';
}

const ENTRY_TYPE_LABELS: Record<UnifiedLedgerEntryKind, string> = {
  expense: 'Expense',
  material_purchase: 'Material',
  material_legacy: 'Material',
  labour_advance: 'Labour Advance',
  labour_settlement: 'Labour Pay',
  labour_wages: 'Labour',
  supplier_payment: 'Supplier Pay',
  payment_out: 'Payment Out',
  payment_in: 'Payment In',
  cash_in: 'Cash In',
  cash_out: 'Cash Out',
};

/**
 * Derives compact visual presentation metadata for a unified ledger row
 * without mutating or assuming unknown historical payment statuses.
 */
export function getLedgerEntryPresentation(item: UnifiedLedgerItem): LedgerEntryPresentation {
  let iconKind: LedgerIconKind = 'expense';
  if (item.entryKind === 'payment_in' || item.entryKind === 'cash_in') {
    iconKind = 'cash_in';
  } else if (item.entryKind === 'payment_out' || item.entryKind === 'cash_out') {
    iconKind = 'cash_out';
  } else if (item.entryKind === 'material_purchase' || item.entryKind === 'material_legacy') {
    iconKind = 'material';
  } else if (
    item.entryKind === 'labour_advance' ||
    item.entryKind === 'labour_settlement' ||
    item.entryKind === 'labour_wages'
  ) {
    iconKind = 'labour_payment';
  } else if (item.entryKind === 'supplier_payment') {
    iconKind = 'supplier_payment';
  } else {
    iconKind = resolveExpenseIconKind(item);
  }

  let quantityRateText: string | null = null;
  if (item.entryKind === 'labour_wages' && item.labourMeta) {
    const { workersCount, shifts, rate, isLumpSum } = item.labourMeta;
    const workerPart =
      workersCount > 0
        ? `${workersCount} worker${workersCount === 1 ? '' : 's'}`
        : null;
    if (isLumpSum) {
      const shiftPart = shifts > 0 ? `${shifts} ${shifts === 1 ? 'day' : 'days'}` : null;
      quantityRateText = [workerPart, shiftPart, 'Lump Sum'].filter(Boolean).join(' · ') || 'Lump Sum';
    } else {
      const shiftRatePart = `${shifts} shift${shifts === 1 ? '' : 's'} × ${formatCurrency(rate ?? 0)}`;
      quantityRateText = workerPart ? `${workerPart} · ${shiftRatePart}` : shiftRatePart;
    }
  } else if (
    item.entryMode === 'quantity_rate' &&
    item.quantity !== null &&
    item.rate !== null &&
    Number.isFinite(item.quantity) &&
    Number.isFinite(item.rate)
  ) {
    const unitPart = item.unit && item.unit.trim() ? ` ${item.unit.trim()}` : '';
    quantityRateText = `${item.quantity}${unitPart} × ${formatCurrency(item.rate)}`;
  }

  let statusLabel: string | null = null;
  let statusTone: LedgerStatusTone | null = null;

  if (item.deduplicatedReason) {
    statusLabel = 'Linked';
    statusTone = 'info';
  }

  let amountPrefix: '+' | '-' | '' = '';
  let amountTone: LedgerAmountTone = 'default';

  if (item.cashImpact === 'in') {
    amountPrefix = '+';
    amountTone = 'success';
  } else if (item.cashImpact === 'out') {
    amountPrefix = '-';
    if (
      item.entryKind === 'cash_out' ||
      item.entryKind === 'payment_out' ||
      item.entryKind === 'supplier_payment' ||
      item.entryKind === 'labour_advance' ||
      item.entryKind === 'labour_settlement'
    ) {
      amountTone = 'error';
    }
  }

  return {
    iconKind,
    typeLabel: ENTRY_TYPE_LABELS[item.entryKind] ?? 'Expense',
    quantityRateText,
    statusLabel,
    statusTone,
    amountPrefix,
    amountTone,
    isEditable: item.source === 'expenses',
  };
}

export type LedgerExpenseTypeFilter = 'all' | 'labour' | 'other';
/** @deprecated Use LedgerExpenseTypeFilter */
export type LedgerTransactionTypeFilter = LedgerExpenseTypeFilter;

export type LedgerDateRangeFilter = 'all' | 'today' | 'this_week' | 'this_month' | 'custom';

export interface SiteAccountLedgerFilters {
  query: string;
  transactionType: LedgerExpenseTypeFilter;
  dateRange: LedgerDateRangeFilter;
  customStartDate: string | null;
  customEndDate: string | null;
}

export const DEFAULT_SITE_ACCOUNT_LEDGER_FILTERS: SiteAccountLedgerFilters = {
  query: '',
  transactionType: 'all',
  dateRange: 'all',
  customStartDate: null,
  customEndDate: null,
};

export interface QuantityUnitTotal {
  unit: string;
  totalQuantity: number;
}

export interface FilteredLedgerSummary {
  matchingCount: number;
  paymentIn: number;
  paymentOut: number;
  balance: number;
  expensesTotal: number;
  quantityTotalsByUnit: QuantityUnitTotal[];
}

const LABOUR_FILTER_KINDS: ReadonlySet<UnifiedLedgerEntryKind> = new Set([
  'labour_wages',
]);

const OTHER_EXPENSE_FILTER_KINDS: ReadonlySet<UnifiedLedgerEntryKind> = new Set([
  'expense',
  'material_purchase',
  'material_legacy',
]);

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
    }

    expensesTotalPaise += toPaise(item.costImpact);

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

export function getLedgerExpenseTypeLabel(type: LedgerExpenseTypeFilter): string {
  switch (type) {
    case 'labour':
      return 'Labour';
    case 'other':
      return 'Other Expenses';
    case 'all':
    default:
      return 'All Expenses';
  }
}

export const getLedgerTransactionTypeLabel = getLedgerExpenseTypeLabel;

export function getLedgerDateRangeLabel(
  dateRange: LedgerDateRangeFilter,
  customStartDate?: string | null,
  customEndDate?: string | null,
): string {
  switch (dateRange) {
    case 'today':
      return 'Today';
    case 'this_week':
      return 'This Week';
    case 'this_month':
      return 'This Month';
    case 'custom': {
      const start = customStartDate ? formatDate(customStartDate, 'dd MMM') : null;
      const end = customEndDate ? formatDate(customEndDate, 'dd MMM') : null;
      if (start && end) return `${start} – ${end}`;
      if (start) return `From ${start}`;
      if (end) return `Until ${end}`;
      return 'Custom Date Range';
    }
    case 'all':
    default:
      return 'All Dates';
  }
}

export { getToday };
