import { SiteLaborDailyRow } from '@/types/database';
import {
  LABOR_TRADES,
  TradeKey,
  calculateTradeCost,
  getRecordRoleShifts,
  readLumpSumEntries,
} from '@/lib/laborShifts';
import { formatCurrency, roundCurrency, sumCurrency } from '@/lib/finance';
import { formatLocalDateStr } from '@/lib/dateUtils';
import { escapeHtml } from '@/lib/exportUtils';

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type TradeFilter = 'all' | TradeKey;

export interface WeekDayInfo {
  ymd: string;
  dayIndex: number;
  dayName: string;
  displayDate: string;
}

export function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

export function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function buildWeekDates(weekStart: Date): WeekDayInfo[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
    const ymd = formatLocalDateStr(d);
    return {
      ymd,
      dayIndex: d.getDay(),
      dayName: WEEKDAYS[d.getDay()],
      displayDate: formatShortDate(ymd),
    };
  });
}

export function computeMasonryWeeklySummary(
  weekDates: WeekDayInfo[],
  recordByDate: Map<string, SiteLaborDailyRow>,
  holidayDay: number
) {
  let workingDays = 0;
  let totalMasonShifts = 0;
  let totalMaleHelperShifts = 0;
  let totalFemaleHelperShifts = 0;
  let totalMasonryCost = 0;

  const rows = weekDates.map((day) => {
    const rec = recordByDate.get(day.ymd);
    const isHoliday = day.dayIndex === holidayDay;
    const masonCount = Number(rec?.mason_count || 0);
    const maleCount = Number(rec?.men_helper_count || 0);
    const femaleCount = Number(rec?.women_helper_count || 0);
    const cost = calculateTradeCost(rec, 'masonry');

    const hasMasonryWork = masonCount > 0 || maleCount > 0 || femaleCount > 0 || cost > 0;
    if (hasMasonryWork) {
      workingDays += 1;
      totalMasonShifts += getRecordRoleShifts(rec, 'mason');
      totalMaleHelperShifts += getRecordRoleShifts(rec, 'men_helper');
      totalFemaleHelperShifts += getRecordRoleShifts(rec, 'women_helper');
      totalMasonryCost += cost;
    }

    return {
      ...day,
      isHoliday,
      hasMasonryWork,
      masonCount,
      maleCount,
      femaleCount,
      cost,
    };
  });

  return {
    rows,
    workingDays,
    totalMasonShifts,
    totalMaleHelperShifts,
    totalFemaleHelperShifts,
    totalMasonryCost: roundCurrency(totalMasonryCost),
  };
}

export function computePaintingWeeklySummary(
  weekDates: WeekDayInfo[],
  recordByDate: Map<string, SiteLaborDailyRow>
) {
  let totalPainterShifts = 0;
  let daysWorked = 0;
  let totalCost = 0;
  let latestRate = 0;
  let totalPersons = 0;

  weekDates.forEach((day) => {
    const rec = recordByDate.get(day.ymd);
    if (!rec) return;
    const count = Number(rec.painter_count || 0);
    const shifts = getRecordRoleShifts(rec, 'painter');
    const cost = calculateTradeCost(rec, 'painting');
    if (count > 0 || cost > 0) {
      daysWorked += 1;
      totalPersons += count;
      totalPainterShifts += shifts;
      totalCost += cost;
      latestRate = Number(rec.painter_rate || latestRate);
    }
  });

  return {
    daysWorked,
    totalPersons,
    totalPainterShifts,
    avgRate: latestRate,
    totalCost: roundCurrency(totalCost),
  };
}

export function computeOtherTradesWeeklySummary(
  weekDates: WeekDayInfo[],
  recordByDate: Map<string, SiteLaborDailyRow>
) {
  const keys: TradeKey[] = ['electrical', 'plumbing', 'carpenter', 'others'];
  return keys.map((key) => {
    const config = LABOR_TRADES.find((t) => t.key === key)!;
    let persons = 0;
    let labourDays = 0;
    let amount = 0;
    let isLumpSum = false;
    let shiftLabel = '1';

    weekDates.forEach((day) => {
      const rec = recordByDate.get(day.ymd);
      if (!rec) return;
      const lumpSums = readLumpSumEntries(rec);
      const ls = lumpSums[key];
      if (ls?.enabled) {
        isLumpSum = true;
        persons += ls.persons;
        labourDays += ls.labourDays || (ls.persons > 0 ? 1 : 0);
        amount += ls.amount;
        shiftLabel = ls.shift || '1';
      } else {
        const tradeCost = calculateTradeCost(rec, key);
        const tradePersons = config.roleKeys.reduce(
          (sum, rk) => sum + Number((rec as Record<string, unknown>)[`${rk}_count`] || 0),
          0
        );
        const tradeShifts = config.roleKeys.reduce(
          (sum, rk) => sum + getRecordRoleShifts(rec, rk),
          0
        );
        if (tradePersons > 0 || tradeCost > 0) {
          persons += tradePersons;
          labourDays += tradeShifts;
          amount += tradeCost;
        }
      }
    });

    return {
      key,
      label: config.label,
      persons,
      shiftLabel,
      labourDays,
      amount: Math.round((amount + Number.EPSILON) * 100) / 100,
      isLumpSum,
    };
  });
}

export function buildWeeklySalaryPdfHtml(params: {
  siteName: string;
  fromDate: string;
  toDate: string;
  holidayDay: number;
  masonryRows: ReturnType<typeof computeMasonryWeeklySummary>;
  paintingSummary: ReturnType<typeof computePaintingWeeklySummary>;
  otherTradesSummary: ReturnType<typeof computeOtherTradesWeeklySummary>;
  grandTotalCost: number;
  tradeFilter?: TradeFilter;
}): string {
  const {
    siteName,
    fromDate,
    toDate,
    holidayDay,
    masonryRows,
    paintingSummary,
    otherTradesSummary,
    grandTotalCost,
    tradeFilter = 'all',
  } = params;

  const includeMasonry = tradeFilter === 'all' || tradeFilter === 'masonry';
  const includePainting = tradeFilter === 'all' || tradeFilter === 'painting';
  const filteredOthers =
    tradeFilter === 'all'
      ? otherTradesSummary
      : otherTradesSummary.filter((t) => t.key === tradeFilter);
  const includeOthers = filteredOthers.length > 0;

  const masonryHtml = masonryRows.rows
    .map((r) => {
      if (r.isHoliday && !r.hasMasonryWork) {
        return `<tr><td>${escapeHtml(r.dayName)} (${escapeHtml(r.displayDate)})</td><td colspan="4" style="text-align:center;color:#607376;">Holiday (${escapeHtml(WEEKDAYS[holidayDay])} Off)</td></tr>`;
      }
      return `<tr>
        <td>${escapeHtml(r.dayName)} (${escapeHtml(r.displayDate)})</td>
        <td style="text-align:right;">${r.masonCount}</td>
        <td style="text-align:right;">${r.maleCount}</td>
        <td style="text-align:right;">${r.femaleCount}</td>
        <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(r.cost))}</td>
      </tr>`;
    })
    .join('');

  const othersHtml = filteredOthers
    .map(
      (t) => `<tr>
        <td>${escapeHtml(t.label)} (${t.isLumpSum ? 'Lump Sum' : 'Wage'})</td>
        <td style="text-align:right;">${t.persons}</td>
        <td style="text-align:right;">${escapeHtml(t.shiftLabel)}</td>
        <td style="text-align:right;">${t.labourDays}</td>
        <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(t.amount))}</td>
      </tr>`
    )
    .join('');

  return `
    <html>
      <head>
        <style>
          body { font-family: sans-serif; padding: 20px; color: #173C43; }
          h1 { color: #07566A; margin-bottom: 4px; }
          .meta { color: #607376; font-size: 13px; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 12px; }
          th, td { border: 1px solid #DFE7E3; padding: 8px; }
          th { background: #07566A; color: #FFFFFF; text-align: left; }
          .summary { background: #E8F2F2; padding: 12px; border-radius: 6px; font-weight: bold; font-size: 15px; color: #07566A; }
        </style>
      </head>
      <body>
        <h1>GRN Construction — Weekly Labour Salary</h1>
        <div class="meta">Site: ${escapeHtml(siteName)} | Period: ${escapeHtml(formatShortDate(fromDate))} to ${escapeHtml(formatShortDate(toDate))}${tradeFilter !== 'all' ? ` | Filter: ${escapeHtml(tradeFilter.toUpperCase())}` : ''}</div>
        ${includeMasonry ? `
        <h3>Masonry Weekly Attendance</h3>
        <table>
          <thead><tr><th>Day</th><th>Mason</th><th>Male Helper</th><th>Female Helper</th><th>Cost</th></tr></thead>
          <tbody>${masonryHtml}</tbody>
        </table>
        <p><strong>Masonry Working Days:</strong> ${masonryRows.workingDays} | <strong>Masonry Total:</strong> ${escapeHtml(formatCurrency(masonryRows.totalMasonryCost))}</p>` : ''}
        ${includePainting ? `
        <h3>Painting Labour</h3>
        <p>Days Worked: ${paintingSummary.daysWorked} | Worker-Shifts: ${paintingSummary.totalPainterShifts} | Total: <strong>${escapeHtml(formatCurrency(paintingSummary.totalCost))}</strong></p>` : ''}
        ${includeOthers ? `
        <h3>Other Trades</h3>
        <table>
          <thead><tr><th>Trade</th><th>Persons</th><th>Shift</th><th>Labour Days</th><th>Amount</th></tr></thead>
          <tbody>${othersHtml}</tbody>
        </table>` : ''}
        <div class="summary">Total Weekly Labour Cost: ${escapeHtml(formatCurrency(grandTotalCost))} (Calculated — Unpaid until settled)</div>
      </body>
    </html>
  `;
}

export function buildWeeklySalaryCsvRows(params: {
  siteName: string;
  fromDate: string;
  toDate: string;
  masonryRows: ReturnType<typeof computeMasonryWeeklySummary>;
  paintingSummary: ReturnType<typeof computePaintingWeeklySummary>;
  otherTradesSummary: ReturnType<typeof computeOtherTradesWeeklySummary>;
  grandTotalCost: number;
  tradeFilter?: TradeFilter;
}): { headers: string[]; rows: (string | number)[][] } {
  const {
    siteName,
    fromDate,
    toDate,
    masonryRows,
    paintingSummary,
    otherTradesSummary,
    tradeFilter = 'all',
  } = params;
  const headers = [
    'Section',
    'Day / Trade',
    'Date / Shift',
    'Mason / Persons',
    'Male Helper / Days',
    'Female Helper',
    'Cost (INR)',
  ];
  const rows: (string | number)[][] = [];
  const rowTotals: number[] = [];

  if (tradeFilter === 'all' || tradeFilter === 'masonry') {
    for (const r of masonryRows.rows) {
      rows.push([
        'Masonry',
        r.dayName,
        r.displayDate,
        r.masonCount,
        r.maleCount,
        r.femaleCount,
        r.cost,
      ]);
      rowTotals.push(r.cost);
    }
  }

  if (tradeFilter === 'all' || tradeFilter === 'painting') {
    rows.push([
      'Painting',
      'Painters',
      `${paintingSummary.daysWorked} days`,
      paintingSummary.totalPersons,
      paintingSummary.totalPainterShifts,
      0,
      paintingSummary.totalCost,
    ]);
    rowTotals.push(paintingSummary.totalCost);
  }

  const filteredOthers =
    tradeFilter === 'all'
      ? otherTradesSummary
      : otherTradesSummary.filter((t) => t.key === tradeFilter);

  for (const t of filteredOthers) {
    rows.push([
      t.isLumpSum ? 'Lump Sum' : 'Trade',
      t.label,
      t.shiftLabel,
      t.persons,
      t.labourDays,
      0,
      t.amount,
    ]);
    rowTotals.push(t.amount);
  }

  const reconciledTotal = sumCurrency(rowTotals);
  rows.push(['TOTAL', siteName, `${fromDate} to ${toDate}`, '', '', '', reconciledTotal]);
  return { headers, rows };
}
