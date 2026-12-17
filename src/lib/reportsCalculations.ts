import { SiteItem, MaterialItem } from '@/types/dashboard';
import { SiteLaborDailyRow } from '@/types/database';
import { ExpenseWithSite } from '@/services/expenses';
import {
  ALL_LABOR_TRADES,
  calculateRecordLaborCost,
  calculateTradeCost,
} from '@/lib/laborShifts';
import { formatCurrency, fromPaise, toPaise } from '@/lib/finance';
import { mapExpenseToLedgerItem } from '@/lib/siteAccounts';
import { formatLocalDateStr, normalizeExpenseDateStr } from '@/lib/dateUtils';
import { escapeHtml } from '@/lib/exportUtils';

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
  const { sites, selectedSiteId, laborRows, materials, expenses } = params;
  const map = new Map<
    string,
    { siteId: string; name: string; labor: number; material: number; expense: number; total: number }
  >();

  sites.forEach((s) => {
    if (selectedSiteId === 'all' || s.id === selectedSiteId) {
      map.set(s.id, { siteId: s.id, name: s.name, labor: 0, material: 0, expense: 0, total: 0 });
    }
  });

  laborRows.forEach((r) => {
    const entry = map.get(r.site_id);
    if (entry) {
      const c = calculateRecordLaborCost(r);
      const cp = toPaise(c);
      entry.labor = fromPaise(toPaise(entry.labor) + cp);
      entry.total = fromPaise(toPaise(entry.total) + cp);
    }
  });

  materials.forEach((m) => {
    const entry = map.get(m.siteId);
    if (entry) {
      const mp = toPaise(m.totalCost);
      entry.material = fromPaise(toPaise(entry.material) + mp);
      entry.total = fromPaise(toPaise(entry.total) + mp);
    }
  });

  expenses.forEach((e) => {
    const entry = map.get(e.site_id);
    if (entry) {
      const ledgerItem = mapExpenseToLedgerItem(e);
      if (ledgerItem.costImpact <= 0) return;
      const ep = toPaise(ledgerItem.costImpact);
      if (ledgerItem.entryKind === 'material_purchase') {
        entry.material = fromPaise(toPaise(entry.material) + ep);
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
  const siteRowsHtml = siteSummary
    .map(
      (s) => `<tr>
        <td>${escapeHtml(s.name)}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.labor))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.material))}</td>
        <td style="text-align:right;">${escapeHtml(formatCurrency(s.expense))}</td>
        <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(s.total))}</td>
      </tr>`
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; }
          h1 { color: #0F5D71; margin-bottom: 4px; }
          .meta { color: #607376; font-size: 13px; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12px; }
          th, td { border: 1px solid #DFE7E3; padding: 8px; }
          th { background: #0F5D71; color: #FFFFFF; text-align: left; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Project Cost Report</h1>
        <div class="meta">Period: ${dateRange.isAllTime ? 'All Time' : `${escapeHtml(dateRange.start)} to ${escapeHtml(dateRange.end)}`}</div>
        <table>
          <thead><tr><th>Site</th><th>Labour</th><th>Materials</th><th>Expenses</th><th>Total</th></tr></thead>
          <tbody>${siteRowsHtml}</tbody>
        </table>
        <p><strong>Grand Total:</strong> ${escapeHtml(formatCurrency(grandTotal))} (Worker-Days: ${totalWorkerDays})</p>
      </body>
    </html>
  `;
}
