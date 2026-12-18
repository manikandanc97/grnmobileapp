import { formatDate } from '@/lib/dateUtils';
import { sanitizeExportFilenameBase } from '@/lib/exportUtils';
import { roundCurrency } from '@/lib/finance';
import type { UnifiedLedgerItem } from '@/lib/siteAccounts';
import {
  computeFilteredLedgerSummary,
  formatLedgerEntryTitle,
  getLedgerDateRangeLabel,
  getLedgerEntryPresentation,
  getLedgerTransactionTypeLabel,
  getWeeklySalaryDisplayMetadata,
  type FilteredLedgerSummary,
  type SiteAccountLedgerFilters,
} from '@/lib/siteAccountsLedger';

export type SiteAccountsExportScope = 'full' | 'filtered';
export type SiteAccountsExportFormat = 'pdf' | 'csv';

export interface SiteAccountsReportOptions {
  siteName: string;
  siteId?: string;
  scope: SiteAccountsExportScope;
  filters: SiteAccountLedgerFilters;
  entries: readonly UnifiedLedgerItem[];
  totalBudget?: number | null;
  generatedAt?: Date;
}

export interface SiteAccountsReportData {
  siteName: string;
  scopeLabel: string;
  dateRangeLabel: string;
  activeFilterSummary: string | null;
  generatedAtLabel: string;
  entries: UnifiedLedgerItem[];
  summary: FilteredLedgerSummary;
  totalBudget: number | null;
}

export const SITE_ACCOUNTS_CSV_HEADERS: string[] = [
  'Date',
  'Transaction Type',
  'Description',
  'Supplier',
  'Quantity',
  'Unit',
  'Rate',
  'Amount',
];

function buildActiveFilterSummary(
  scope: SiteAccountsExportScope,
  filters: SiteAccountLedgerFilters,
): string | null {
  if (scope !== 'filtered') return null;

  const parts: string[] = [];
  if (filters.transactionType !== 'all') {
    parts.push(`Type: ${getLedgerTransactionTypeLabel(filters.transactionType)}`);
  }
  if (filters.dateRange !== 'all') {
    parts.push(
      `Period: ${getLedgerDateRangeLabel(
        filters.dateRange,
        filters.customStartDate,
        filters.customEndDate,
      )}`,
    );
  }
  if (filters.query.trim().length > 0) {
    parts.push(`Search: "${filters.query.trim()}"`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function prepareSiteAccountsReportData(
  options: SiteAccountsReportOptions,
): SiteAccountsReportData {
  const normalizedSiteId = options.siteId?.trim() ?? '';
  const scopedEntries = normalizedSiteId
    ? options.entries.filter((item) => item.siteId === normalizedSiteId)
    : options.entries.slice();

  const siteName = (options.siteName ?? '').trim() || 'Site Accounts';
  const scopeLabel =
    options.scope === 'filtered' ? 'Filtered Results' : 'Full Site Accounts';
  const dateRangeLabel =
    options.scope === 'filtered'
      ? getLedgerDateRangeLabel(
          options.filters.dateRange,
          options.filters.customStartDate,
          options.filters.customEndDate,
        )
      : 'All Dates';
  const activeFilterSummary = buildActiveFilterSummary(
    options.scope,
    options.filters,
  );

  const generatedAt = options.generatedAt ?? new Date();
  const generatedAtLabel = formatDate(generatedAt, 'dd MMM yyyy, hh:mm a');
  const summary = computeFilteredLedgerSummary(scopedEntries);

  const totalBudget =
    options.scope === 'full' &&
    options.totalBudget !== null &&
    options.totalBudget !== undefined &&
    Number.isFinite(options.totalBudget)
      ? roundCurrency(options.totalBudget)
      : null;

  return {
    siteName,
    scopeLabel,
    dateRangeLabel,
    activeFilterSummary,
    generatedAtLabel,
    entries: scopedEntries,
    summary,
    totalBudget,
  };
}

export function buildSiteAccountsExportFilename(
  siteName: string,
  scope: SiteAccountsExportScope,
  dateRangeLabel: string,
): string {
  const sitePart = sanitizeExportFilenameBase(siteName, 'Site');
  const scopePart = scope === 'filtered' ? 'Filtered' : 'Full';
  const datePart = sanitizeExportFilenameBase(dateRangeLabel, 'All_Dates');
  return sanitizeExportFilenameBase(
    `GRN_Site_Accounts_${sitePart}_${scopePart}_${datePart}`,
    'GRN_Site_Accounts_Report',
  );
}

export function buildSiteAccountsReportCsv(data: SiteAccountsReportData): {
  headers: string[];
  rows: (string | number | null | undefined)[][];
  filenameBase: string;
} {
  const rows: (string | number | null | undefined)[][] = [
    ['Site Name', data.siteName, '', '', '', '', '', ''],
    ['Report Scope', data.scopeLabel, '', '', '', '', '', ''],
    ['Date Range', data.dateRangeLabel, '', '', '', '', '', ''],
  ];

  if (data.activeFilterSummary) {
    rows.push(['Applied Filters', data.activeFilterSummary, '', '', '', '', '', '']);
  }

  rows.push(['Generated', data.generatedAtLabel, '', '', '', '', '', '']);
  rows.push([]);
  rows.push(SITE_ACCOUNTS_CSV_HEADERS);

  for (const item of data.entries) {
    const presentation = getLedgerEntryPresentation(item);
    const hasQuantity = item.quantity !== null && Number.isFinite(item.quantity);
    const hasRate = item.rate !== null && Number.isFinite(item.rate);
    const salaryDisplay =
      item.entryKind === 'labour_settlement'
        ? getWeeklySalaryDisplayMetadata(item)
        : null;
    const salaryMeta = salaryDisplay
      ? [salaryDisplay.workGroupsLabel, salaryDisplay.salaryPeriodLabel].filter(Boolean).join(' · ')
      : '';
    const desc = salaryDisplay
      ? [salaryDisplay.title, salaryMeta].filter(Boolean).join(' — ')
      : item.entryKind === 'labour_wages' && item.labourMeta && item.labourMeta.workersCount > 0
        ? `${formatLedgerEntryTitle(item)} (${item.labourMeta.workersCount} worker${item.labourMeta.workersCount === 1 ? '' : 's'})`
        : formatLedgerEntryTitle(item);
    const supplier = salaryDisplay ? '' : item.supplierName ?? '';

    rows.push([
      item.date || '',
      presentation.typeLabel,
      desc,
      supplier,
      hasQuantity ? item.quantity : '',
      item.unit ?? '',
      hasRate ? roundCurrency(item.rate as number) : '',
      roundCurrency(item.amount),
    ]);
  }

  rows.push([]);
  rows.push(['FINANCIAL TOTALS', '', '', '', '', '', '', '']);
  rows.push(['Total Records', data.summary.matchingCount, '', '', '', '', '', '']);
  rows.push(['Total Expense', roundCurrency(data.summary.expensesTotal), '', '', '', '', '', '']);
  rows.push(['Total Payment In', roundCurrency(data.summary.paymentIn), '', '', '', '', '', '']);
  rows.push(['Total Payment Out', roundCurrency(data.summary.paymentOut), '', '', '', '', '', '']);
  rows.push(['Net Balance', roundCurrency(data.summary.balance), '', '', '', '', '', '']);

  if (data.summary.quantityTotalsByUnit.length > 0) {
    rows.push([]);
    rows.push(['QUANTITY TOTALS BY UNIT', 'Total Quantity', '', '', '', '', '', '']);
    for (const unitTotal of data.summary.quantityTotalsByUnit) {
      rows.push([unitTotal.unit, unitTotal.totalQuantity, '', '', '', '', '', '']);
    }
  }

  return {
    headers: ['GRN Construction - Site Accounts Report', '', '', '', '', '', '', ''],
    rows,
    filenameBase: buildSiteAccountsExportFilename(
      data.siteName,
      data.scopeLabel === 'Filtered Results' ? 'filtered' : 'full',
      data.dateRangeLabel,
    ),
  };
}
