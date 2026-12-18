import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import { SiteItem, MaterialItem } from '@/types/dashboard';
import { SiteLaborDailyRow } from '@/types/database';
import { ExpenseWithSite } from '@/services/expenses';
import {
  ALL_LABOR_TRADES,
  calculateTradeCost,
} from '@/lib/laborShifts';
import { formatCurrency, fromPaise, toPaise } from '@/lib/finance';
import { mapExpenseToLedgerItem } from '@/lib/siteAccounts';
import { formatLocalDateStr, normalizeExpenseDateStr } from '@/lib/dateUtils';
import {
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  getSharedReportPdfStyles,
} from '@/lib/exportUtils';

export type PeriodFilter = 'daily' | 'weekly' | 'monthly' | 'all' | 'custom';

export interface ReportDateRange {
  start: string;
  end: string;
  isAllTime?: boolean;
}

export function isDateStrInRange(
  dateStr: string | null | undefined,
  range: ReportDateRange
): boolean {
  if (range.isAllTime) return true;
  const norm = normalizeExpenseDateStr(dateStr);
  if (!norm) return false;
  return norm >= range.start && norm <= range.end;
}

export function isMaterialInReportRange(
  material: Pick<MaterialItem, 'purchaseDate' | 'createdAt'>,
  range: ReportDateRange
): boolean {
  if (range.isAllTime) return true;
  const effectiveDate =
    normalizeExpenseDateStr(material.purchaseDate) ||
    normalizeExpenseDateStr(material.createdAt);
  if (!effectiveDate) return false;
  return effectiveDate >= range.start && effectiveDate <= range.end;
}

export const REPORT_CHART_COLORS = [
  '#0F5D71',
  '#CB863F',
  '#247252',
  '#607376',
  '#94601E',
  '#173C43',
];

export function validateReportDateRange(
  start: string,
  end: string,
): { valid: boolean; error?: string } {
  if (!start || !end) {
    return { valid: false, error: 'Both start and end dates are required.' };
  }
  if (start > end) {
    return { valid: false, error: 'Start date cannot be after end date.' };
  }
  return { valid: true };
}

export function computeReportDateRange(
  period: PeriodFilter,
  customStart: string,
  customEnd: string,
  now: Date = new Date()
) {
  const end = formatLocalDateStr(now);
  if (period === 'daily') return { start: end, end };
  if (period === 'weekly') {
    const s = new Date(now);
    const day = s.getDay();
    s.setDate(s.getDate() - (day === 0 ? 6 : day - 1));
    return { start: formatLocalDateStr(s), end };
  }
  if (period === 'all') {
    return { start: '', end, isAllTime: true };
  }
  if (period === 'monthly') {
    return {
      start: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`,
      end,
    };
  }
  return {
    start: customStart <= customEnd ? customStart : customEnd,
    end: customEnd >= customStart ? customEnd : customStart,
  };
}

export function aggregateSiteCostSummary(params: {
  sites: SiteItem[];
  selectedSiteId: string;
  laborRows: SiteLaborDailyRow[];
  materials: MaterialItem[];
  expenses: ExpenseWithSite[];
}) {
  const { sites, selectedSiteId, expenses } = params;
  const map = new Map<
    string,
    { siteId: string; name: string; labor: number; material: number; expense: number; total: number }
  >();

  sites.forEach((s) => {
    if (selectedSiteId === 'all' || s.id === selectedSiteId) {
      map.set(s.id, { siteId: s.id, name: s.name, labor: 0, material: 0, expense: 0, total: 0 });
    }
  });

  expenses.forEach((e) => {
    const entry = map.get(e.site_id);
    if (entry) {
      const ledgerItem = mapExpenseToLedgerItem(e);
      if (ledgerItem.cashImpact !== 'out' || ledgerItem.cashAmount <= 0) return;
      const ep = toPaise(ledgerItem.cashAmount);
      if (
        ledgerItem.entryKind === 'material_purchase' ||
        ledgerItem.entryKind === 'supplier_payment'
      ) {
        entry.material = fromPaise(toPaise(entry.material) + ep);
      } else if (
        ledgerItem.entryKind === 'labour_advance' ||
        ledgerItem.entryKind === 'labour_settlement'
      ) {
        entry.labor = fromPaise(toPaise(entry.labor) + ep);
      } else {
        entry.expense = fromPaise(toPaise(entry.expense) + ep);
      }
      entry.total = fromPaise(toPaise(entry.total) + ep);
    }
  });

  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export function aggregateLabourByTrade(laborRows: SiteLaborDailyRow[]) {
  return ALL_LABOR_TRADES.map((t, idx) => {
    const cost = laborRows.reduce((sum, r) => sum + calculateTradeCost(r, t.key), 0);
    return {
      key: t.key,
      label: t.label,
      value: Math.round((cost + Number.EPSILON) * 100) / 100,
      color: REPORT_CHART_COLORS[idx % REPORT_CHART_COLORS.length],
      formattedValue: formatCurrency(cost),
    };
  }).filter((x) => x.value > 0);
}

export function aggregateExpensesByCategory(expenses: ExpenseWithSite[]) {
  const map = new Map<string, { label: string; value: number; paid: number; pending: number }>();
  expenses.forEach((e) => {
    const ledgerItem = mapExpenseToLedgerItem(e);
    if (ledgerItem.costImpact <= 0) return;
    const cat = e.category || (ledgerItem.entryKind === 'material_purchase' ? 'Materials' : 'Other');
    const cur = map.get(cat) || { label: cat, value: 0, paid: 0, pending: 0 };
    const amtPaise = toPaise(ledgerItem.costImpact);
    cur.value = fromPaise(toPaise(cur.value) + amtPaise);
    if (e.payment_status === 'Pending') cur.pending = fromPaise(toPaise(cur.pending) + amtPaise);
    else cur.paid = fromPaise(toPaise(cur.paid) + amtPaise);
    map.set(cat, cur);
  });

  return Array.from(map.values())
    .sort((a, b) => b.value - a.value)
    .map((item, idx) => ({
      ...item,
      color: REPORT_CHART_COLORS[idx % REPORT_CHART_COLORS.length],
      formattedValue: formatCurrency(item.value),
    }));
}

export function buildCostReportPdfHtml(params: {
  siteSummary: ReturnType<typeof aggregateSiteCostSummary>;
  dateRange: ReportDateRange;
  grandTotal: number;
  totalWorkerDays: number;
}): string {
  const { siteSummary, dateRange, grandTotal, totalWorkerDays } = params;
  const styles =
    typeof getSharedReportPdfStyles === 'function' ? getSharedReportPdfStyles() : '';
  const siteRowsHtml = siteSummary
    .map(
      (s) => `<tr>
        <td>${escapeHtml(s.name)}</td>
        <td class="num">${escapeHtml(formatCurrency(s.labor))}</td>
        <td class="num">${escapeHtml(formatCurrency(s.material))}</td>
        <td class="num">${escapeHtml(formatCurrency(s.expense))}</td>
        <td class="num amount">${escapeHtml(formatCurrency(s.total))}</td>
      </tr>`
    )
    .join('');

  const headerHtml =
    typeof buildSharedReportPdfHeaderHtml === 'function'
      ? buildSharedReportPdfHeaderHtml({
          reportTitle: 'Project Cost Report',
          logoSrc: GRN_LOGO_BASE64,
          recordCount: siteSummary.length,
          recordLabel: 'Sites',
        })
      : '';

  return `<!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>${styles}</style>
      </head>
      <body>
        ${headerHtml}
        <div class="meta-box">
          <strong>Period:</strong> ${dateRange.isAllTime ? 'All Time' : `${escapeHtml(dateRange.start)} to ${escapeHtml(dateRange.end)}`}
        </div>
        <table>
          <thead><tr><th>Site</th><th class="num">Labour</th><th class="num">Materials</th><th class="num">Expenses</th><th class="num">Total</th></tr></thead>
          <tbody>${siteRowsHtml}</tbody>
        </table>
        <div class="summary-box">
          <div class="summary-row summary-total"><span>Grand Total (Worker-Days: ${totalWorkerDays})</span><span>${escapeHtml(formatCurrency(grandTotal))}</span></div>
        </div>
      </body>
    </html>`;
}
