import {
  formatDate,
  formatDateDisplay,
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
import { formatCurrency, fromPaise, roundCurrency, toPaise } from '@/lib/finance';
import type { UnifiedLedgerEntryKind, UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  formatSalaryPeriodLabel,
  formatWorkGroupListDisplay,
  isDateLockedBySettlement,
  resolveWorkGroupDisplayName,
} from '@/lib/weeklySalaryCalculations';
import type { WeeklyLabourSettlementRow } from '@/types/database';

export type LedgerIconKind =
  | 'receipt'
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
  payment_in: 'Owner Receipt',
  cash_in: 'Cash In',
  cash_out: 'Cash Out',
};

/**
 * Derives compact visual presentation metadata for a unified ledger row
 * without mutating or assuming unknown historical payment statuses.
 */
export function getLedgerEntryPresentation(item: UnifiedLedgerItem): LedgerEntryPresentation {
  let iconKind: LedgerIconKind = 'expense';
  if (item.entryKind === 'payment_in') {
    iconKind = 'receipt';
  } else if (item.entryKind === 'cash_in') {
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

  const absAmount = roundCurrency(Math.abs(item.amount ?? 0));
  if (absAmount > 0) {
    if (item.cashImpact === 'in') {
      amountPrefix = '+';
      amountTone = 'success';
    } else if (item.cashImpact === 'out') {
      amountPrefix = '-';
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

export interface WeeklySalaryDisplayMetadata {
  title: string;
  workGroupsLabel: string;
  salaryPeriodLabel: string | null;
}

/**
 * Formats a Weekly Salary ledger entry into clean human-readable display fields,
 * stripping internal identifiers (`custom:`, raw trade keys, legacy prefixes) for
 * both historical and newly created settlement records.
 */
export function getWeeklySalaryDisplayMetadata(
  item: Pick<UnifiedLedgerItem, 'entryKind' | 'description' | 'supplierName'>,
  linkedSettlement?: WeeklyLabourSettlementRow | null,
): WeeklySalaryDisplayMetadata {
  let workGroupsLabel = '';
  let salaryPeriodLabel: string | null = null;

  if (linkedSettlement) {
    if (linkedSettlement.week_start && linkedSettlement.week_end) {
      salaryPeriodLabel = formatSalaryPeriodLabel(
        linkedSettlement.week_start,
        linkedSettlement.week_end,
      );
    }

    const breakdown = Array.isArray(linkedSettlement.work_breakdown)
      ? (linkedSettlement.work_breakdown as unknown[])
      : [];
    const breakdownObjects = breakdown.filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)),
    );
    const activeEntries = breakdownObjects.filter(
      (entry) =>
        (Number(entry.salaryPayment ?? entry.netPaid ?? entry.amount ?? 0) || 0) > 0 ||
        (Number(entry.advancesDeducted ?? 0) || 0) > 0,
    );
    const targetEntries = activeEntries.length > 0 ? activeEntries : breakdownObjects;

    if (targetEntries.length > 0) {
      const names = targetEntries.map((entry) => {
        const rawLabel = typeof entry.label === 'string' ? entry.label.trim() : '';
        const rawKey = typeof entry.key === 'string' ? entry.key.trim() : '';
        return rawLabel
          ? resolveWorkGroupDisplayName(rawLabel)
          : resolveWorkGroupDisplayName(rawKey);
      });
      workGroupsLabel = formatWorkGroupListDisplay(names);
    }

    if (!workGroupsLabel && linkedSettlement.work_group && linkedSettlement.work_group !== 'all') {
      workGroupsLabel = formatWorkGroupListDisplay(linkedSettlement.work_group);
    }
  }

  if (!workGroupsLabel || !salaryPeriodLabel) {
    const rawSupplier = (item.supplierName ?? '').trim();
    const rawDesc = (item.description ?? '').trim();
    const combinedRaw = [rawSupplier, rawDesc].filter(Boolean).join(' ');

    if (!salaryPeriodLabel) {
      const isoRangeMatch = combinedRaw.match(
        /(\d{4}-\d{2}-\d{2})\s*(?:to|–|-)\s*(\d{4}-\d{2}-\d{2})/i,
      );
      if (isoRangeMatch) {
        salaryPeriodLabel = formatSalaryPeriodLabel(isoRangeMatch[1], isoRangeMatch[2]);
      } else if (rawSupplier.includes('·')) {
        const parts = rawSupplier.split('·').map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          salaryPeriodLabel = parts[parts.length - 1];
        }
      }
    }

    if (!workGroupsLabel) {
      const candidateSource = rawSupplier.includes('·')
        ? rawSupplier.split('·')[0].trim()
        : rawSupplier || rawDesc;

      const cleaned = candidateSource
        .replace(/^weekly\s+labour\s+settlement\s*[-–:]?\s*/i, '')
        .replace(/^weekly\s+salary\s*[-–:]?\s*/i, '')
        .replace(/\(\s*\d{4}-\d{2}-\d{2}\s*(?:to|–|-)\s*\d{4}-\d{2}-\d{2}\s*\)/gi, '')
        .replace(/\d{4}-\d{2}-\d{2}\s*(?:to|–|-)\s*\d{4}-\d{2}-\d{2}/gi, '')
        .replace(/\.{3}$/g, '')
        .trim();

      if (cleaned && cleaned.toLowerCase() !== 'all') {
        const tokens = cleaned
          .split(/[,&]/)
          .map((t) => t.trim())
          .filter(Boolean);
        workGroupsLabel = formatWorkGroupListDisplay(tokens);
      }
    }
  }

  if (!workGroupsLabel || workGroupsLabel === 'All Work Groups') {
    workGroupsLabel = 'Weekly Labour';
  }

  return {
    title: 'Weekly Salary',
    workGroupsLabel,
    salaryPeriodLabel,
  };
}

/**
 * Normalizes known system-generated ledger titles while preserving
 * original user-entered descriptions untouched.
 */
export function formatLedgerEntryTitle(
  item: Pick<UnifiedLedgerItem, 'entryKind' | 'description'>,
): string {
  const raw = (item.description ?? '').trim();
  if (item.entryKind === 'labour_settlement') {
    return 'Weekly Salary';
  }
  if (!raw) return '';

  if (/^weekly\s+labour\s+settlement\b/i.test(raw)) {
    return 'Weekly Salary';
  }

  if (/^supplier\s+on-account\s+payment$/i.test(raw)) {
    return 'Supplier Payment';
  }
  if (/^supplier\s+on-account\s+payment\s*[-–:]\s*/i.test(raw)) {
    return raw.replace(/^supplier\s+on-account\s+payment\s*[-–:]\s*/i, 'Supplier Payment – ');
  }

  if (item.entryKind === 'labour_advance') {
    const withoutWeekTag = raw
      .replace(/\s*\(\s*(?:current|previous|next|this|last)\s+week\s*\)\s*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (withoutWeekTag) {
      return withoutWeekTag;
    }
  }

  return raw;
}

export interface LedgerRowDisplay {
  title: string;
  subtitle: string | null;
}

/**
 * Builds the compact accounts-notebook title and optional subtitle for a ledger row.
 * - Weekly Salary: title "Weekly Salary", subtitle = salary date range only.
 * - Other entries: normalized title + relevant quantity/rate and/or non-redundant supplier name.
 */
export function getLedgerRowDisplay(
  item: UnifiedLedgerItem,
  linkedSettlement?: WeeklyLabourSettlementRow | null,
): LedgerRowDisplay {
  if (item.entryKind === 'labour_settlement') {
    const salaryMeta = getWeeklySalaryDisplayMetadata(item, linkedSettlement);
    return {
      title: salaryMeta.title,
      subtitle: salaryMeta.salaryPeriodLabel,
    };
  }

  const title = formatLedgerEntryTitle(item);
  if (item.entryKind === 'labour_wages') {
    return { title, subtitle: null };
  }

  const presentation = getLedgerEntryPresentation(item);
  const parts: string[] = [];
  if (presentation.quantityRateText) {
    parts.push(presentation.quantityRateText);
  }

  const rawSupplier = (item.supplierName ?? '').trim();
  if (rawSupplier) {
    const lowerSupplier = rawSupplier.toLowerCase();
    const isRedundant =
      lowerSupplier === title.toLowerCase() ||
      lowerSupplier === presentation.typeLabel.toLowerCase();
    if (!isRedundant) {
      parts.push(rawSupplier);
    }
  }

  return {
    title,
    subtitle: parts.length > 0 ? parts.join(' · ') : null,
  };
}

export interface LedgerEntryProtectionContext {
  isSiteReadOnly?: boolean;
  settlements?: readonly WeeklyLabourSettlementRow[];
  allocatedAdvanceIds?: ReadonlySet<string>;
}

export interface LedgerEntryCapabilities {
  canViewDetails: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isProtected: boolean;
  linkedSettlement: WeeklyLabourSettlementRow | null;
  editLabel: string;
  deleteLabel: string;
  readOnlyReason: string | null;
}

function findLinkedSettlementForExpense(
  settlements: readonly WeeklyLabourSettlementRow[],
  item: UnifiedLedgerItem,
): WeeklyLabourSettlementRow | null {
  if (item.entryKind === 'labour_settlement') {
    return (
      settlements.find(
        (s) =>
          !s.deleted_at &&
          s.site_id === item.siteId &&
          (s.expense_id === item.sourceId || s.id === item.sourceId),
      ) ?? null
    );
  }
  if (item.entryKind === 'labour_advance') {
    return (
      settlements.find((s) => {
        if (s.deleted_at || s.site_id !== item.siteId) return false;
        const items = Array.isArray(s.advance_deductions) ? s.advance_deductions : [];
        return items.some((entry) => {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
          const obj = entry as Record<string, unknown>;
          return obj.expenseId === item.sourceId && Number(obj.deductedAmount ?? 0) > 0;
        });
      }) ?? null
    );
  }
  return null;
}

/**
 * Resolves action capabilities and read-only protection explanations for a Site Accounts ledger row.
 */
export function getLedgerEntryCapabilities(
  item: UnifiedLedgerItem,
  context: LedgerEntryProtectionContext = {},
): LedgerEntryCapabilities {
  const { isSiteReadOnly = false, settlements = [], allocatedAdvanceIds } = context;

  const isDailyLabour = item.source === 'site_labor_daily';
  const defaultEditLabel = isDailyLabour ? 'Edit Attendance' : 'Edit Entry';
  const defaultDeleteLabel = isDailyLabour ? 'Delete Attendance' : 'Delete Entry';

  if (isSiteReadOnly) {
    return {
      canViewDetails: true,
      canEdit: false,
      canDelete: false,
      isProtected: true,
      linkedSettlement: null,
      editLabel: defaultEditLabel,
      deleteLabel: defaultDeleteLabel,
      readOnlyReason: 'This site is marked as Completed. Reopen the site to edit or delete entries.',
    };
  }

  if (isDailyLabour) {
    const locked = isDateLockedBySettlement(settlements, item.siteId, item.date);
    if (locked) {
      return {
        canViewDetails: true,
        canEdit: false,
        canDelete: false,
        isProtected: true,
        linkedSettlement: locked,
        editLabel: defaultEditLabel,
        deleteLabel: defaultDeleteLabel,
        readOnlyReason: `Attendance for ${formatDateDisplay(item.date)} is part of settled weekly salary (${formatDateDisplay(locked.week_start)} to ${formatDateDisplay(locked.week_end)}). Edit or reverse that settlement to modify this day.`,
      };
    }

    return {
      canViewDetails: true,
      canEdit: true,
      canDelete: true,
      isProtected: false,
      linkedSettlement: null,
      editLabel: defaultEditLabel,
      deleteLabel: defaultDeleteLabel,
      readOnlyReason: null,
    };
  }

  if (item.source === 'expenses') {
    if (item.entryKind === 'labour_settlement') {
      const linkedSettlement = findLinkedSettlementForExpense(settlements, item);
      return {
        canViewDetails: true,
        canEdit: false,
        canDelete: false,
        isProtected: false,
        linkedSettlement,
        editLabel: defaultEditLabel,
        deleteLabel: 'Delete Entry',
        readOnlyReason: null,
      };
    }

    if (item.entryKind === 'labour_advance' && allocatedAdvanceIds?.has(item.sourceId)) {
      const linkedSettlement = findLinkedSettlementForExpense(settlements, item);
      return {
        canViewDetails: true,
        canEdit: false,
        canDelete: false,
        isProtected: true,
        linkedSettlement,
        editLabel: defaultEditLabel,
        deleteLabel: defaultDeleteLabel,
        readOnlyReason: linkedSettlement
          ? `Allocated to weekly settlement (${formatDateDisplay(linkedSettlement.week_start)} to ${formatDateDisplay(linkedSettlement.week_end)}). Edit or reverse that settlement first to modify this advance.`
          : 'This labour advance has already been allocated to a weekly salary settlement.',
      };
    }

    return {
      canViewDetails: true,
      canEdit: true,
      canDelete: true,
      isProtected: false,
      linkedSettlement: null,
      editLabel: defaultEditLabel,
      deleteLabel: defaultDeleteLabel,
      readOnlyReason: null,
    };
  }

  return {
    canViewDetails: true,
    canEdit: false,
    canDelete: false,
    isProtected: true,
    linkedSettlement: null,
    editLabel: defaultEditLabel,
    deleteLabel: defaultDeleteLabel,
    readOnlyReason:
      item.source === 'materials'
        ? 'Legacy material record. Manage this item from the Materials section.'
        : 'Legacy cash book transaction. Cash book records are read-only in Site Accounts.',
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
  'labour_advance',
  'labour_settlement',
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
