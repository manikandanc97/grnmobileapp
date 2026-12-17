import type { SiteItem } from '@/types/dashboard';
import type {
  ExpenseRow,
  MaterialRow,
  SiteLaborDailyRow,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import {
  buildUnifiedLedgerEntries,
  computeSiteAccountSummary,
  type UnifiedLedgerItem,
} from '@/lib/siteAccounts';
import {
  ALL_LABOR_TRADES,
  calculateRecordLaborCount,
  calculateRecordLaborShifts,
  calculateTradeCost,
  getCustomWorkShifts,
  readCustomWorkEntries,
} from '@/lib/laborShifts';
import { formatCurrency, fromPaise, roundCurrency, toPaise } from '@/lib/finance';
import { normalizeExpenseDateStr } from '@/lib/dateUtils';
import { isDateStrInRange, type ReportDateRange } from '@/lib/reportsCalculations';
import { escapeHtml } from '@/lib/exportUtils';
import type { SupplierDirectoryItem } from '@/lib/supplierAccounts';
import {
  buildWeekDatesForSetting,
  computeWeeklyAdvanceDeductions,
  computeWeeklyWorkBreakdown,
  formatShortDate,
  formatWeekPresetLabel,
  getPresetWeekConfig,
  getWeekStartForDate,
} from '@/lib/weeklySalaryCalculations';

/**
 * Parses a formatted or numeric budget string into a non-negative number.
 */
export function parseSiteBudgetAmount(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? roundCurrency(raw) : 0;
  }
  if (!raw || typeof raw !== 'string') return 0;
  const clean = raw.replace(/[₹,\s]/g, '').toLowerCase();
  const match = clean.match(/^([+-]?\d+(?:\.\d+)?)(cr|lakh|l|k)?$/);
  if (!match) return 0;
  const base = Number(match[1]);
  if (!Number.isFinite(base) || base < 0) return 0;

  const suffix = match[2];
  let multiplier = 1;
  if (suffix === 'cr') multiplier = 10000000;
  else if (suffix === 'l' || suffix === 'lakh') multiplier = 100000;
  else if (suffix === 'k') multiplier = 1000;

  const result = base * multiplier;
  return Number.isFinite(result) && result >= 0 ? roundCurrency(result) : 0;
}

function filterMaterialsByDateRange(
  materials: readonly MaterialRow[],
  dateRange: ReportDateRange,
): MaterialRow[] {
  if (dateRange.isAllTime) return materials.slice();
  return materials.filter((m) => {
    const effectiveDate =
      normalizeExpenseDateStr(m.purchase_date) || normalizeExpenseDateStr(m.created_at);
    return isDateStrInRange(effectiveDate, dateRange);
  });
}

function filterExpensesByDateRange(
  expenses: readonly ExpenseRow[],
  dateRange: ReportDateRange,
): ExpenseRow[] {
  if (dateRange.isAllTime) return expenses.slice();
  return expenses.filter((e) => isDateStrInRange(e.expense_date, dateRange));
}

function filterLaborByDateRange(
  laborRows: readonly SiteLaborDailyRow[],
  dateRange: ReportDateRange,
): SiteLaborDailyRow[] {
  if (dateRange.isAllTime) return laborRows.slice();
  return laborRows.filter((r) => isDateStrInRange(r.work_date, dateRange));
}

function buildSiteNameMap(sites: readonly Pick<SiteItem, 'id' | 'name'>[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const s of sites) {
    map.set(s.id, s.name);
  }
  return map;
}

/* ─── 1. Site-wise Report ──────────────────────────────────────────────────── */

export interface SiteWiseReportRow {
  siteId: string;
  siteName: string;
  location: string;
  budget: number;
  totalExpense: number;
  remainingBudget: number;
  utilizationPercent: number;
  periodExpense: number;
}

export interface SiteWiseReportResult {
  rows: SiteWiseReportRow[];
  matchingSiteCount: number;
  isPeriodFiltered: boolean;
  summary: {
    totalBudget: number;
    totalExpense: number;
    remainingBudget: number;
    utilizationPercent: number;
    periodExpense: number;
  };
}

export function buildSiteWiseReport(params: {
  sites: readonly SiteItem[];
  selectedSiteId: string;
  dateRange: ReportDateRange;
  searchQuery?: string;
  expenses: readonly ExpenseRow[];
  materials: readonly MaterialRow[];
  laborRows: readonly SiteLaborDailyRow[];
}): SiteWiseReportResult {
  const {
    sites,
    selectedSiteId,
    dateRange,
    searchQuery = '',
    expenses,
    materials,
    laborRows,
  } = params;

  const isPeriodFiltered = !dateRange.isAllTime;
  const query = searchQuery.trim().toLowerCase();

  const matchingSites = sites.filter((s) => {
    if (selectedSiteId !== 'all' && s.id !== selectedSiteId) return false;
    if (query) {
      const nameMatch = s.name.toLowerCase().includes(query);
      const locMatch = (s.location || '').toLowerCase().includes(query);
      if (!nameMatch && !locMatch) return false;
    }
    return true;
  });

  const periodExpenses = isPeriodFiltered ? filterExpensesByDateRange(expenses, dateRange) : expenses;
  const periodMaterials = isPeriodFiltered ? filterMaterialsByDateRange(materials, dateRange) : materials;
  const periodLabor = isPeriodFiltered ? filterLaborByDateRange(laborRows, dateRange) : laborRows;

  let totalBudgetPaise = 0;
  let totalExpensePaise = 0;
  let periodExpensePaise = 0;

  const rows: SiteWiseReportRow[] = matchingSites.map((site) => {
    const budget = parseSiteBudgetAmount(site.budget);
    const lifetime = computeSiteAccountSummary({
      siteId: site.id,
      projectBudget: budget,
      expenses,
      materials,
      laborRows,
    });

    const periodCost = isPeriodFiltered
      ? computeSiteAccountSummary({
          siteId: site.id,
          projectBudget: budget,
          expenses: periodExpenses,
          materials: periodMaterials,
          laborRows: periodLabor,
        }).projectCost.total
      : lifetime.projectCost.total;

    const totalExpense = lifetime.projectCost.total;
    const remainingBudget = lifetime.budget.remainingBudget;
    const utilizationPercent =
      budget > 0 ? Math.round(((totalExpense / budget) * 100) * 10) / 10 : 0;

    totalBudgetPaise += toPaise(budget);
    totalExpensePaise += toPaise(totalExpense);
    periodExpensePaise += toPaise(periodCost);

    return {
      siteId: site.id,
      siteName: site.name,
      location: site.location || '',
      budget,
      totalExpense,
      remainingBudget,
      utilizationPercent,
      periodExpense: periodCost,
    };
  });

  rows.sort((a, b) => {
    if (b.totalExpense !== a.totalExpense) return b.totalExpense - a.totalExpense;
    return a.siteName.localeCompare(b.siteName);
  });

  const totalBudget = fromPaise(totalBudgetPaise);
  const totalExpense = fromPaise(totalExpensePaise);
  const remainingBudget = fromPaise(totalBudgetPaise - totalExpensePaise);
  const periodExpense = fromPaise(periodExpensePaise);
  const utilizationPercent =
    totalBudget > 0 ? Math.round(((totalExpense / totalBudget) * 100) * 10) / 10 : 0;

  return {
    rows,
    matchingSiteCount: rows.length,
    isPeriodFiltered,
    summary: {
      totalBudget,
      totalExpense,
      remainingBudget,
      utilizationPercent,
      periodExpense,
    },
  };
}

/* ─── 2. Expenses Report ───────────────────────────────────────────────────── */

export interface ExpenseReportEntry {
  id: string;
  date: string;
  siteId: string;
  siteName: string;
  description: string;
  entryKind: UnifiedLedgerItem['entryKind'];
  typeLabel: string;
  supplierName: string | null;
  quantity: number | null;
  unit: string | null;
  rate: number | null;
  quantityRateText: string | null;
  amount: number;
}

export interface ExpensesReportResult {
  entries: ExpenseReportEntry[];
  matchingCount: number;
  totalAmount: number;
}

function getExpenseEntryTypeLabel(kind: UnifiedLedgerItem['entryKind']): string {
  if (kind === 'labour_wages') return 'Daily Labour';
  if (kind === 'material_purchase' || kind === 'material_legacy') return 'Material Purchase';
  return 'Expense';
}

function formatExpenseQtyRateText(item: UnifiedLedgerItem): string | null {
  if (
    item.entryMode === 'quantity_rate' &&
    item.quantity !== null &&
    item.rate !== null &&
    Number.isFinite(item.quantity) &&
    Number.isFinite(item.rate)
  ) {
    const unitPart = item.unit && item.unit.trim() ? ` ${item.unit.trim()}` : '';
    return `${item.quantity}${unitPart} × ${formatCurrency(item.rate)}`;
  }
  return null;
}

export function buildExpensesReport(params: {
  sites: readonly Pick<SiteItem, 'id' | 'name'>[];
  selectedSiteId: string;
  dateRange: ReportDateRange;
  searchQuery?: string;
  expenses: readonly ExpenseRow[];
  materials: readonly MaterialRow[];
  laborRows: readonly SiteLaborDailyRow[];
}): ExpensesReportResult {
  const {
    sites,
    selectedSiteId,
    dateRange,
    searchQuery = '',
    expenses,
    materials,
    laborRows,
  } = params;

  const siteFilter = selectedSiteId === 'all' ? undefined : selectedSiteId;
  const siteNameById = buildSiteNameMap(sites);
  const allowedSiteIds = new Set(sites.map((s) => s.id));
  const query = searchQuery.trim().toLowerCase();

  const unified = buildUnifiedLedgerEntries({
    siteId: siteFilter,
    expenses,
    materials,
    laborRows,
  });

  const entries: ExpenseReportEntry[] = [];
  let totalPaise = 0;

  for (const item of unified) {
    if (allowedSiteIds.size > 0 && !allowedSiteIds.has(item.siteId)) continue;
    if (item.costImpact <= 0) continue;
    if (!dateRange.isAllTime && !isDateStrInRange(item.date, dateRange)) continue;

    const siteName = siteNameById.get(item.siteId) || 'Unknown Site';
    const supplierName = item.supplierName?.trim() || null;

    if (query) {
      const descMatch = item.description.toLowerCase().includes(query);
      const supplierMatch = supplierName ? supplierName.toLowerCase().includes(query) : false;
      const siteMatch = siteName.toLowerCase().includes(query);
      if (!descMatch && !supplierMatch && !siteMatch) continue;
    }

    const amount = roundCurrency(item.costImpact);
    totalPaise += toPaise(amount);

    entries.push({
      id: item.id,
      date: item.date,
      siteId: item.siteId,
      siteName,
      description: item.description,
      entryKind: item.entryKind,
      typeLabel: getExpenseEntryTypeLabel(item.entryKind),
      supplierName,
      quantity: item.quantity,
      unit: item.unit,
      rate: item.rate,
      quantityRateText: formatExpenseQtyRateText(item),
      amount,
    });
  }

  return {
    entries,
    matchingCount: entries.length,
    totalAmount: fromPaise(totalPaise),
  };
}

/* ─── 3. Labour Report ─────────────────────────────────────────────────────── */

export interface LabourWorkBreakdownItem {
  key: string;
  label: string;
  amount: number;
  shifts: number;
}

export interface LabourSiteWeeklySummary {
  weekLabel: string;
  weekStart: string;
  weekEnd: string;
  cycleLabel: string;
  grossWages: number;
  advancesDeducted: number;
  netSalary: number;
}

export interface LabourSettlementSummaryItem {
  id: string;
  workGroup: string;
  weekStart: string;
  weekEnd: string;
  grossWages: number;
  advancesDeducted: number;
  netPaid: number;
  settlementDate: string;
}

export interface SiteLabourReportRow {
  siteId: string;
  siteName: string;
  totalWages: number;
  workerDays: number;
  totalShifts: number;
  advancesPaid: number;
  settlementsPaid: number;
  netBalance: number;
  workBreakdown: LabourWorkBreakdownItem[];
  weeklySummary: LabourSiteWeeklySummary;
  settlements: LabourSettlementSummaryItem[];
}

export interface LabourReportResult {
  sites: SiteLabourReportRow[];
  matchingSiteCount: number;
  totals: {
    totalWages: number;
    totalWorkerDays: number;
    totalShifts: number;
    advancesPaid: number;
    settlementsPaid: number;
    netBalance: number;
  };
}

function aggregateSiteWorkBreakdown(rows: readonly SiteLaborDailyRow[]): LabourWorkBreakdownItem[] {
  const byKey = new Map<string, { label: string; paise: number; shifts: number }>();

  for (const row of rows) {
    for (const trade of ALL_LABOR_TRADES) {
      const cost = calculateTradeCost(row, trade.key);
      if (cost <= 0) continue;
      const existing = byKey.get(trade.key);
      if (existing) {
        existing.paise += toPaise(cost);
      } else {
        byKey.set(trade.key, { label: trade.label, paise: toPaise(cost), shifts: 0 });
      }
    }

    for (const cw of readCustomWorkEntries(row)) {
      const shifts = getCustomWorkShifts(cw);
      const cost = roundCurrency(shifts * (Number(cw.rate) || 0));
      if (cost <= 0 && shifts <= 0) continue;
      const key = `custom:${cw.key}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.paise += toPaise(cost);
        existing.shifts = roundCurrency(existing.shifts + shifts);
      } else {
        byKey.set(key, { label: cw.name, paise: toPaise(cost), shifts: roundCurrency(shifts) });
      }
    }
  }

  return Array.from(byKey.entries())
    .map(([key, val]) => ({
      key,
      label: val.label,
      amount: fromPaise(val.paise),
      shifts: val.shifts,
    }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
}

export function buildLabourReport(params: {
  sites: readonly SiteItem[];
  selectedSiteId: string;
  dateRange: ReportDateRange;
  searchQuery?: string;
  laborRows: readonly SiteLaborDailyRow[];
  expenses: readonly ExpenseRow[];
  salarySettingsBySite?: Readonly<Record<string, SiteSalarySettingRow | null>>;
  settlements?: readonly WeeklyLabourSettlementRow[];
  now?: Date;
}): LabourReportResult {
  const {
    sites,
    selectedSiteId,
    dateRange,
    searchQuery = '',
    laborRows,
    expenses,
    salarySettingsBySite = {},
    settlements = [],
    now = new Date(),
  } = params;

  const query = searchQuery.trim().toLowerCase();
  const filteredLabor = filterLaborByDateRange(laborRows, dateRange);
  const filteredExpenses = filterExpensesByDateRange(expenses, dateRange);

  const matchingSites = sites.filter((s) => selectedSiteId === 'all' || s.id === selectedSiteId);

  const siteRows: SiteLabourReportRow[] = [];
  let totalWagesPaise = 0;
  let totalWorkerDays = 0;
  let totalShifts = 0;
  let totalAdvancesPaise = 0;
  let totalSettlementsPaise = 0;

  for (const site of matchingSites) {
    const siteLaborPeriod = filteredLabor.filter((r) => r.site_id === site.id);
    const siteLaborAll = laborRows.filter((r) => r.site_id === site.id);
    const siteExpensesPeriod = filteredExpenses.filter((e) => e.site_id === site.id);
    const siteSettlementsAll = settlements.filter((st) => !st.deleted_at && st.site_id === site.id);

    const siteSettlementsPeriod = siteSettlementsAll.filter((st) => {
      if (dateRange.isAllTime) return true;
      return (
        isDateStrInRange(st.settlement_date, dateRange) ||
        isDateStrInRange(st.week_end, dateRange)
      );
    });

    // Period labour summary using canonical Site Accounts rules (no double counting)
    const accountSummary = computeSiteAccountSummary({
      siteId: site.id,
      expenses: siteExpensesPeriod,
      laborRows: siteLaborPeriod,
    });

    const workerDays = siteLaborPeriod.reduce((s, r) => s + calculateRecordLaborCount(r), 0);
    const shifts = roundCurrency(
      siteLaborPeriod.reduce((s, r) => s + calculateRecordLaborShifts(r), 0),
    );
    const workBreakdown = aggregateSiteWorkBreakdown(siteLaborPeriod);

    // Read-only current week salary summary with advance deductions
    const setting = salarySettingsBySite[site.id] ?? null;
    const weekConfig = setting
      ? getPresetWeekConfig(setting.week_preset, setting.start_weekday, setting.end_weekday)
      : getPresetWeekConfig('monday_saturday');
    const weekStartDate = getWeekStartForDate(now, weekConfig.startWeekday);
    const weekDates = buildWeekDatesForSetting(
      weekStartDate,
      weekConfig.startWeekday,
      weekConfig.endWeekday,
    );
    const weekStartStr = weekDates[0]?.ymd || '';
    const weekEndStr = weekDates[weekDates.length - 1]?.ymd || weekStartStr;

    const recordByDate = new Map<string, SiteLaborDailyRow>();
    for (const r of siteLaborAll) {
      const d = normalizeExpenseDateStr(r.work_date) || r.work_date;
      if (d) recordByDate.set(d, r);
    }

    const { workGroups, totalGrossWages } = computeWeeklyWorkBreakdown(
      weekDates,
      recordByDate,
      0,
    );
    const advanceSummary = computeWeeklyAdvanceDeductions({
      siteId: site.id,
      weekEnd: weekEndStr,
      expenses,
      priorSettlements: siteSettlementsAll,
      workGroups,
    });

    const weeklySummary: LabourSiteWeeklySummary = {
      weekLabel: `${formatShortDate(weekStartStr)} – ${formatShortDate(weekEndStr)}`,
      weekStart: weekStartStr,
      weekEnd: weekEndStr,
      cycleLabel: formatWeekPresetLabel(weekConfig),
      grossWages: totalGrossWages,
      advancesDeducted: advanceSummary.advancesDeducted,
      netSalary: advanceSummary.netSalary,
    };

    const settlementItems: LabourSettlementSummaryItem[] = siteSettlementsPeriod
      .slice()
      .sort((a, b) => (b.settlement_date > a.settlement_date ? 1 : -1))
      .map((st) => ({
        id: st.id,
        workGroup: st.work_group,
        weekStart: st.week_start,
        weekEnd: st.week_end,
        grossWages: roundCurrency(st.gross_wages),
        advancesDeducted: roundCurrency(st.advances_deducted),
        netPaid: roundCurrency(st.net_paid),
        settlementDate: st.settlement_date,
      }));

    if (query) {
      const siteMatch = site.name.toLowerCase().includes(query);
      const workMatch = workBreakdown.some((w) => w.label.toLowerCase().includes(query));
      const settlementMatch = settlementItems.some((st) =>
        st.workGroup.toLowerCase().includes(query),
      );
      if (!siteMatch && !workMatch && !settlementMatch) continue;
    }

    const wages = accountSummary.labour.calculatedWages;
    const advancesPaid = accountSummary.labour.advancesPaid;
    const settlementsPaid = accountSummary.labour.settlementsPaid;
    const netBalance = accountSummary.labour.netBalance;

    totalWagesPaise += toPaise(wages);
    totalWorkerDays += workerDays;
    totalShifts = roundCurrency(totalShifts + shifts);
    totalAdvancesPaise += toPaise(advancesPaid);
    totalSettlementsPaise += toPaise(settlementsPaid);

    siteRows.push({
      siteId: site.id,
      siteName: site.name,
      totalWages: wages,
      workerDays,
      totalShifts: shifts,
      advancesPaid,
      settlementsPaid,
      netBalance,
      workBreakdown,
      weeklySummary,
      settlements: settlementItems,
    });
  }

  siteRows.sort((a, b) => b.totalWages - a.totalWages || a.siteName.localeCompare(b.siteName));

  return {
    sites: siteRows,
    matchingSiteCount: siteRows.length,
    totals: {
      totalWages: fromPaise(totalWagesPaise),
      totalWorkerDays,
      totalShifts,
      advancesPaid: fromPaise(totalAdvancesPaise),
      settlementsPaid: fromPaise(totalSettlementsPaise),
      netBalance: fromPaise(totalWagesPaise - totalAdvancesPaise - totalSettlementsPaise),
    },
  };
}

/* ─── 4. Export Helpers (CSV & PDF HTML) ───────────────────────────────────── */

function formatPeriodText(dateRange: ReportDateRange): string {
  return dateRange.isAllTime ? 'All Time' : `${dateRange.start} to ${dateRange.end}`;
}

export function buildSiteWiseCsv(report: SiteWiseReportResult): {
  headers: string[];
  rows: (string | number)[][];
} {
  const headers = report.isPeriodFiltered
    ? [
        'Site',
        'Project Budget',
        'Lifetime Expense',
        'Remaining Budget',
        'Utilization (%)',
        'Period Expense',
      ]
    : ['Site', 'Project Budget', 'Total Expense', 'Remaining Budget', 'Utilization (%)'];

  const rows: (string | number)[][] = report.rows.map((r) =>
    report.isPeriodFiltered
      ? [
          r.siteName,
          r.budget,
          r.totalExpense,
          r.remainingBudget,
          r.utilizationPercent,
          r.periodExpense,
        ]
      : [r.siteName, r.budget, r.totalExpense, r.remainingBudget, r.utilizationPercent],
  );

  rows.push(
    report.isPeriodFiltered
      ? [
          'TOTAL',
          report.summary.totalBudget,
          report.summary.totalExpense,
          report.summary.remainingBudget,
          report.summary.utilizationPercent,
          report.summary.periodExpense,
        ]
      : [
          'TOTAL',
          report.summary.totalBudget,
          report.summary.totalExpense,
          report.summary.remainingBudget,
          report.summary.utilizationPercent,
        ],
  );

  return { headers, rows };
}

export function buildSiteWisePdfHtml(
  report: SiteWiseReportResult,
  dateRange: ReportDateRange,
  siteLabel: string,
): string {
  const rowsHtml = report.rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.siteName)}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(r.budget))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(r.totalExpense))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(r.remainingBudget))}</td>
        <td style="text-align:right;">${r.utilizationPercent}%</td>
        ${report.isPeriodFiltered ? `<td style="text-align:right;">${escapeHtml(formatCurrency(r.periodExpense))}</td>` : ''}
      </tr>`,
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; }
          h1 { color: #0F5D71; margin-bottom: 4px; font-size: 20px; }
          .meta { color: #607376; font-size: 12px; margin-bottom: 14px; }
          .summary { display: flex; gap: 16px; margin-bottom: 16px; font-size: 13px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th, td { border: 1px solid #DFE7E3; padding: 8px; }
          th { background: #0F5D71; color: #FFFFFF; text-align: left; }
          tfoot td { font-weight: bold; background: #F0F4F1; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Site-wise Report</h1>
        <div class="meta">Site: ${escapeHtml(siteLabel)} | Period: ${escapeHtml(formatPeriodText(dateRange))} | Sites: ${report.matchingSiteCount}</div>
        <table>
          <thead>
            <tr>
              <th>Site</th>
              <th style="text-align:right;">Project Budget</th>
              <th style="text-align:right;">${report.isPeriodFiltered ? 'Lifetime Expense' : 'Total Expense'}</th>
              <th style="text-align:right;">Remaining Budget</th>
              <th style="text-align:right;">Utilization</th>
              ${report.isPeriodFiltered ? '<th style="text-align:right;">Period Expense</th>' : ''}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td>TOTAL</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.summary.totalBudget))}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.summary.totalExpense))}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.summary.remainingBudget))}</td>
              <td style="text-align:right;">${report.summary.utilizationPercent}%</td>
              ${report.isPeriodFiltered ? `<td style="text-align:right;">${escapeHtml(formatCurrency(report.summary.periodExpense))}</td>` : ''}
            </tr>
          </tfoot>
        </table>
      </body>
    </html>
  `;
}

export function buildExpensesReportCsv(report: ExpensesReportResult): {
  headers: string[];
  rows: (string | number | null)[][];
} {
  const headers = [
    'Date',
    'Site',
    'Type',
    'Description',
    'Supplier',
    'Quantity',
    'Unit',
    'Rate',
    'Amount',
  ];
  const rows: (string | number | null)[][] = report.entries.map((e) => [
    e.date,
    e.siteName,
    e.typeLabel,
    e.description,
    e.supplierName ?? '',
    e.quantity,
    e.unit ?? '',
    e.rate,
    e.amount,
  ]);
  rows.push(['TOTAL', '', '', `${report.matchingCount} entries`, '', null, '', null, report.totalAmount]);
  return { headers, rows };
}

export function buildExpensesReportPdfHtml(
  report: ExpensesReportResult,
  dateRange: ReportDateRange,
  siteLabel: string,
): string {
  const rowsHtml = report.entries
    .map(
      (e) => `<tr>
        <td>${escapeHtml(e.date)}</td>
        <td>${escapeHtml(e.siteName)}</td>
        <td>${escapeHtml(e.description)}</td>
        <td>${escapeHtml(e.supplierName || '—')}</td>
        <td>${escapeHtml(e.quantityRateText || '—')}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(e.amount))}</td>
      </tr>`,
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; }
          h1 { color: #0F5D71; margin-bottom: 4px; font-size: 20px; }
          .meta { color: #607376; font-size: 12px; margin-bottom: 14px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #DFE7E3; padding: 7px; }
          th { background: #0F5D71; color: #FFFFFF; text-align: left; }
          tfoot td { font-weight: bold; background: #F0F4F1; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Expenses Report</h1>
        <div class="meta">Site: ${escapeHtml(siteLabel)} | Period: ${escapeHtml(formatPeriodText(dateRange))} | Entries: ${report.matchingCount}</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Site</th>
              <th>Description</th>
              <th>Supplier</th>
              <th>Qty × Rate</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td colspan="5">TOTAL (${report.matchingCount} entries)</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.totalAmount))}</td>
            </tr>
          </tfoot>
        </table>
      </body>
    </html>
  `;
}

export function buildLabourReportCsv(report: LabourReportResult): {
  headers: string[];
  rows: (string | number)[][];
} {
  const headers = [
    'Site',
    'Worker-Days',
    'Total Shifts',
    'Total Wages',
    'Advances Paid',
    'Settlements Paid',
    'Net Balance',
    'Current Week',
    'Weekly Gross',
    'Weekly Advance Deducted',
    'Weekly Net Salary',
  ];
  const rows: (string | number)[][] = report.sites.map((s) => [
    s.siteName,
    s.workerDays,
    s.totalShifts,
    s.totalWages,
    s.advancesPaid,
    s.settlementsPaid,
    s.netBalance,
    s.weeklySummary.weekLabel,
    s.weeklySummary.grossWages,
    s.weeklySummary.advancesDeducted,
    s.weeklySummary.netSalary,
  ]);
  rows.push([
    'TOTAL',
    report.totals.totalWorkerDays,
    report.totals.totalShifts,
    report.totals.totalWages,
    report.totals.advancesPaid,
    report.totals.settlementsPaid,
    report.totals.netBalance,
    '',
    '',
    '',
    '',
  ]);
  return { headers, rows };
}

export function buildLabourReportPdfHtml(
  report: LabourReportResult,
  dateRange: ReportDateRange,
  siteLabel: string,
): string {
  const rowsHtml = report.sites
    .map(
      (s) => `<tr>
        <td>${escapeHtml(s.siteName)}</td>
        <td style="text-align:right;">${s.workerDays}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.totalWages))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.advancesPaid))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.settlementsPaid))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.netBalance))}</td>
        <td>${escapeHtml(s.weeklySummary.weekLabel)}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.weeklySummary.advancesDeducted))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.weeklySummary.netSalary))}</td>
      </tr>`,
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; }
          h1 { color: #0F5D71; margin-bottom: 4px; font-size: 20px; }
          .meta { color: #607376; font-size: 12px; margin-bottom: 14px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #DFE7E3; padding: 7px; }
          th { background: #0F5D71; color: #FFFFFF; text-align: left; }
          tfoot td { font-weight: bold; background: #F0F4F1; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Labour Report</h1>
        <div class="meta">Site: ${escapeHtml(siteLabel)} | Period: ${escapeHtml(formatPeriodText(dateRange))} | Sites: ${report.matchingSiteCount}</div>
        <table>
          <thead>
            <tr>
              <th>Site</th>
              <th style="text-align:right;">Worker-Days</th>
              <th style="text-align:right;">Total Wages</th>
              <th style="text-align:right;">Advances</th>
              <th style="text-align:right;">Settlements</th>
              <th style="text-align:right;">Net Balance</th>
              <th>Current Week</th>
              <th style="text-align:right;">Adv. Deducted</th>
              <th style="text-align:right;">Weekly Net</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td>TOTAL</td>
              <td style="text-align:right;">${report.totals.totalWorkerDays}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.totals.totalWages))}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.totals.advancesPaid))}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.totals.settlementsPaid))}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(report.totals.netBalance))}</td>
              <td colspan="3"></td>
            </tr>
          </tfoot>
        </table>
      </body>
    </html>
  `;
}

export function buildSupplierDirectoryCsv(directory: readonly SupplierDirectoryItem[]): {
  headers: string[];
  rows: (string | number)[][];
} {
  const totalExpense = fromPaise(
    directory.reduce((s, item) => s + toPaise(item.purchaseExpenseTotal), 0),
  );
  const totalPaid = fromPaise(directory.reduce((s, item) => s + toPaise(item.cashOutTotal), 0));
  const totalEntries = directory.reduce((s, item) => s + item.transactionCount, 0);

  const headers = ['Supplier', 'Sites', 'Entries', 'Total Expense', 'Cash Paid', 'Last Date'];
  const rows: (string | number)[][] = directory.map((sup) => [
    sup.displayName,
    sup.siteCount,
    sup.transactionCount,
    sup.purchaseExpenseTotal,
    sup.cashOutTotal,
    sup.lastTransactionDate || '',
  ]);
  rows.push(['TOTAL', '', totalEntries, totalExpense, totalPaid, '']);
  return { headers, rows };
}

export function buildSupplierDirectoryPdfHtml(
  directory: readonly SupplierDirectoryItem[],
  dateRange: ReportDateRange,
  siteLabel: string,
): string {
  const totalExpense = fromPaise(
    directory.reduce((s, item) => s + toPaise(item.purchaseExpenseTotal), 0),
  );
  const totalPaid = fromPaise(directory.reduce((s, item) => s + toPaise(item.cashOutTotal), 0));
  const totalEntries = directory.reduce((s, item) => s + item.transactionCount, 0);

  const rowsHtml = directory
    .map(
      (sup) => `<tr>
        <td>${escapeHtml(sup.displayName)}</td>
        <td style="text-align:right;">${sup.siteCount}</td>
        <td style="text-align:right;">${sup.transactionCount}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(sup.purchaseExpenseTotal))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(sup.cashOutTotal))}</td>
        <td>${escapeHtml(sup.lastTransactionDate || '—')}</td>
      </tr>`,
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; }
          h1 { color: #0F5D71; margin-bottom: 4px; font-size: 20px; }
          .meta { color: #607376; font-size: 12px; margin-bottom: 14px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #DFE7E3; padding: 7px; }
          th { background: #0F5D71; color: #FFFFFF; text-align: left; }
          tfoot td { font-weight: bold; background: #F0F4F1; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Suppliers Report</h1>
        <div class="meta">Site: ${escapeHtml(siteLabel)} | Period: ${escapeHtml(formatPeriodText(dateRange))} | Suppliers: ${directory.length}</div>
        <table>
          <thead>
            <tr>
              <th>Supplier</th>
              <th style="text-align:right;">Sites</th>
              <th style="text-align:right;">Entries</th>
              <th style="text-align:right;">Total Expense</th>
              <th style="text-align:right;">Cash Paid</th>
              <th>Last Date</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr>
              <td>TOTAL</td>
              <td></td>
              <td style="text-align:right;">${totalEntries}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(totalExpense))}</td>
              <td style="text-align:right;">${escapeHtml(formatCurrency(totalPaid))}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </body>
    </html>
  `;
}
