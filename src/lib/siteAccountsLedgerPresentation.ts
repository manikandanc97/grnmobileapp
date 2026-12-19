import {
  formatDate,
  getTodayLocalDateStr,
  getYesterdayLocalDateStr,
  parseSafeDate,
} from '@/lib/dateUtils';
import { formatCurrency, roundCurrency } from '@/lib/finance';
import type { UnifiedLedgerEntryKind, UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  formatSalaryPeriodLabel,
  formatWorkGroupListDisplay,
  resolveWorkGroupDisplayName,
} from '@/lib/weeklySalaryCalculations';
import type { WeeklyLabourSettlementRow } from '@/types/database';
import type {
  LedgerAmountTone,
  LedgerDateRangeFilter,
  LedgerEntryPresentation,
  LedgerExpenseTypeFilter,
  LedgerIconKind,
  LedgerListRow,
  LedgerRowDisplay,
  LedgerStatusTone,
  WeeklySalaryDisplayMetadata,
} from './siteAccountsLedgerTypes';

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
      quantityRateText = [workerPart, shiftPart, 'Fixed Amount'].filter(Boolean).join(' · ') || 'Fixed Amount';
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
