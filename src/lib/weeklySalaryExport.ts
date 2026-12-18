import { formatCurrency, roundCurrency, sumCurrency } from '@/lib/finance';
import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
} from '@/lib/exportUtils';
import { WEEKDAYS, formatShortDate } from './weeklySalaryCalendar';
import {
  computeMasonryWeeklySummary,
  computeOtherTradesWeeklySummary,
  computePaintingWeeklySummary,
} from './weeklySalaryWorkGroups';
import type {
  AdvanceDeductionItem,
  DailyCategoryBreakdownItem,
  TradeFilter,
  WorkGroupDeductionSummary,
  WorkGroupSummaryItem,
} from './weeklySalaryTypes';

export function buildWeeklySalaryPdfHtml(params: {
  siteName: string;
  fromDate: string;
  toDate: string;
  holidayDay: number;
  masonryRows: ReturnType<typeof computeMasonryWeeklySummary>;
  paintingSummary: ReturnType<typeof computePaintingWeeklySummary>;
  otherTradesSummary: ReturnType<typeof computeOtherTradesWeeklySummary>;
  customWorksSummary?: WorkGroupSummaryItem[];
  grandTotalCost: number;
  advancesDeducted?: number;
  netSalary?: number;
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
    customWorksSummary = [],
    grandTotalCost,
    advancesDeducted = 0,
    netSalary = grandTotalCost,
    tradeFilter = 'all',
  } = params;

  const includeMasonry = tradeFilter === 'all' || tradeFilter === 'masonry';
  const includePainting = tradeFilter === 'all' || tradeFilter === 'painting';
  const filteredOthers =
    tradeFilter === 'all'
      ? otherTradesSummary
      : otherTradesSummary.filter((t) => t.key === tradeFilter);
  const includeOthers = filteredOthers.length > 0;
  const filteredCustom =
    tradeFilter === 'all'
      ? customWorksSummary
      : customWorksSummary.filter((c) => c.key === tradeFilter);

  const styles =
    typeof getSharedReportPdfStyles === 'function' ? getSharedReportPdfStyles() : '';
  const secondaryTextColor = REPORT_PDF_THEME?.textSecondary ?? '#607376';

  const masonryHtml = masonryRows.rows
    .map((r) => {
      if (r.isHoliday && !r.hasMasonryWork) {
        return `<tr><td>${escapeHtml(r.dayName)} (${escapeHtml(r.displayDate)})</td><td colspan="4" style="text-align:center;color:${secondaryTextColor};">Holiday (${escapeHtml(WEEKDAYS[holidayDay])} Off)</td></tr>`;
      }
      return `<tr>
        <td>${escapeHtml(r.dayName)} (${escapeHtml(r.displayDate)})</td>
        <td class="num">${r.masonCount}</td>
        <td class="num">${r.maleCount}</td>
        <td class="num">${r.femaleCount}</td>
        <td class="num amount">${escapeHtml(formatCurrency(r.cost))}</td>
      </tr>`;
    })
    .join('');

  const othersHtml = filteredOthers
    .map(
      (t) => `<tr>
        <td>${escapeHtml(t.label)} (${t.isLumpSum ? 'Lump Sum' : 'Wage'})</td>
        <td class="num">${t.persons}</td>
        <td class="num">${escapeHtml(t.shiftLabel)}</td>
        <td class="num">${t.labourDays}</td>
        <td class="num amount">${escapeHtml(formatCurrency(t.amount))}</td>
      </tr>`
    )
    .join('');

  const customHtml = filteredCustom
    .map(
      (c) => `<tr>
        <td>${escapeHtml(c.label)}</td>
        <td class="num">${c.persons}</td>
        <td class="num">${c.shifts}</td>
        <td class="num">${c.daysWorked}</td>
        <td class="num amount">${escapeHtml(formatCurrency(c.amount))}</td>
      </tr>`
    )
    .join('');

  const legacyRecordCount =
    (includeMasonry ? masonryRows.rows.length : 0) +
    (includePainting && paintingSummary.daysWorked > 0 ? 1 : 0) +
    (includeOthers ? filteredOthers.length : 0) +
    filteredCustom.length;
  const legacyHeaderHtml =
    typeof buildSharedReportPdfHeaderHtml === 'function'
      ? buildSharedReportPdfHeaderHtml({
          reportTitle: 'Weekly Labour Salary',
          logoSrc: GRN_LOGO_BASE64,
          recordCount: legacyRecordCount,
          recordLabel: 'Entries',
        })
      : '';

  return `<!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>${styles}</style>
      </head>
      <body>
        ${legacyHeaderHtml}
        <div class="meta-box">
          <strong>Site:</strong> ${escapeHtml(siteName)} &nbsp;|&nbsp;
          <strong>Period:</strong> ${escapeHtml(formatShortDate(fromDate))} to ${escapeHtml(formatShortDate(toDate))}${tradeFilter !== 'all' ? ` &nbsp;|&nbsp; <strong>Filter:</strong> ${escapeHtml(tradeFilter.toUpperCase())}` : ''}
        </div>
        ${includeMasonry ? `
        <div class="section-title">Masonry Weekly Attendance</div>
        <table>
          <thead><tr><th>Day</th><th class="num">Mason</th><th class="num">Male Helper</th><th class="num">Female Helper</th><th class="num">Cost</th></tr></thead>
          <tbody>${masonryHtml}</tbody>
        </table>
        <p><strong>Masonry Working Days:</strong> ${masonryRows.workingDays} | <strong>Masonry Total:</strong> ${escapeHtml(formatCurrency(masonryRows.totalMasonryCost))}</p>` : ''}
        ${includePainting ? `
        <div class="section-title">Painting Labour</div>
        <p>Days Worked: ${paintingSummary.daysWorked} | Worker-Shifts: ${paintingSummary.totalPainterShifts} | Total: <strong>${escapeHtml(formatCurrency(paintingSummary.totalCost))}</strong></p>` : ''}
        ${includeOthers ? `
        <div class="section-title">Other Trades</div>
        <table>
          <thead><tr><th>Trade</th><th class="num">Persons</th><th class="num">Shift</th><th class="num">Labour Days</th><th class="num">Amount</th></tr></thead>
          <tbody>${othersHtml}</tbody>
        </table>` : ''}
        ${filteredCustom.length > 0 ? `
        <div class="section-title">Custom Works</div>
        <table>
          <thead><tr><th>Work</th><th class="num">Persons</th><th class="num">Shifts</th><th class="num">Days</th><th class="num">Amount</th></tr></thead>
          <tbody>${customHtml}</tbody>
        </table>` : ''}
        <div class="summary-box">
          <div class="summary-row"><span>Gross Wages</span><span>${escapeHtml(formatCurrency(grandTotalCost))}</span></div>
          <div class="summary-row"><span>Advances Deducted</span><span class="amt-out">${escapeHtml(formatCurrency(advancesDeducted))}</span></div>
          <div class="summary-row summary-total"><span>Net Salary</span><span>${escapeHtml(formatCurrency(netSalary))}</span></div>
        </div>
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
  customWorksSummary?: WorkGroupSummaryItem[];
  grandTotalCost: number;
  advancesDeducted?: number;
  netSalary?: number;
  tradeFilter?: TradeFilter;
}): { headers: string[]; rows: (string | number)[][] } {
  const {
    siteName,
    fromDate,
    toDate,
    masonryRows,
    paintingSummary,
    otherTradesSummary,
    customWorksSummary = [],
    advancesDeducted = 0,
    netSalary,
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

  const filteredCustom =
    tradeFilter === 'all'
      ? customWorksSummary
      : customWorksSummary.filter((c) => c.key === tradeFilter);

  for (const c of filteredCustom) {
    rows.push([
      'Custom Work',
      c.label,
      `${c.shifts} shifts`,
      c.persons,
      c.daysWorked,
      0,
      c.amount,
    ]);
    rowTotals.push(c.amount);
  }

  const reconciledTotal = sumCurrency(rowTotals);
  rows.push(['GROSS TOTAL', siteName, `${fromDate} to ${toDate}`, '', '', '', reconciledTotal]);
  if (advancesDeducted > 0 || netSalary !== undefined) {
    rows.push(['ADVANCES DEDUCTED', siteName, `${fromDate} to ${toDate}`, '', '', '', advancesDeducted]);
    rows.push(['NET SALARY', siteName, `${fromDate} to ${toDate}`, '', '', '', netSalary ?? Math.max(0, roundCurrency(reconciledTotal - advancesDeducted))]);
  }
  return { headers, rows };
}

export interface WeeklySalaryReportDayExportRow {
  ymd: string;
  dayFullName: string;
  dateLabel: string;
  wages: number;
  hasAttendance: boolean;
  isFuture: boolean;
  categories: DailyCategoryBreakdownItem[];
}

export function buildWeeklySalaryReportPdfHtml(params: {
  siteName: string;
  siteLocation?: string | null;
  weekLabel: string;
  fromDate: string;
  toDate: string;
  workFilterLabel: string;
  days: WeeklySalaryReportDayExportRow[];
  totalWages: number;
  advancesDeducted: number;
  previouslyPaid?: number;
  excessAdvance: number;
  salaryToPay: number;
  deductions?: AdvanceDeductionItem[];
  workGroups?: WorkGroupDeductionSummary[];
  generatedAtLabel?: string;
}): string {
  const {
    siteName,
    siteLocation,
    weekLabel,
    fromDate,
    toDate,
    workFilterLabel,
    days,
    totalWages,
    advancesDeducted,
    previouslyPaid = 0,
    excessAdvance,
    salaryToPay,
    deductions = [],
    workGroups = [],
    generatedAtLabel,
  } = params;

  const styles =
    typeof getSharedReportPdfStyles === 'function' ? getSharedReportPdfStyles() : '';
  const secondaryTextColor = REPORT_PDF_THEME?.textSecondary ?? '#607376';
  const amountInColor = REPORT_PDF_THEME?.amountIn ?? '#247252';
  const amountOutColor = REPORT_PDF_THEME?.amountOut ?? '#B8413D';
  const fmtDate = (d: string) =>
    typeof formatReportDateLabel === 'function'
      ? formatReportDateLabel(d)
      : formatShortDate(d);

  const dayRowsHtml = days
    .map((d) => {
      const statusText = d.hasAttendance
        ? d.categories
            .map(
              (c) =>
                `${escapeHtml(c.label)}: ${c.count} (${c.shifts} shifts × ${escapeHtml(formatCurrency(c.rate))})`,
            )
            .join('<br/>')
        : d.isFuture
          ? `<span style="color:${secondaryTextColor};">Upcoming</span>`
          : `<span style="color:${secondaryTextColor};">No attendance</span>`;
      return `<tr>
        <td style="white-space:nowrap;"><strong>${escapeHtml(d.dayFullName)}</strong><br/><span style="color:${secondaryTextColor};">${escapeHtml(fmtDate(d.ymd))}</span></td>
        <td>${statusText}</td>
        <td class="num amount">${escapeHtml(formatCurrency(d.wages))}</td>
      </tr>`;
    })
    .join('');

  const advancesHtml =
    deductions.length > 0
      ? `<div class="section-title">Applicable Advances Deducted</div>
        <table>
          <thead><tr><th>Date</th><th>Description</th><th>Work Group</th><th class="num">Deducted</th></tr></thead>
          <tbody>
            ${deductions
              .map(
                (adv) => `<tr>
                  <td style="white-space:nowrap;">${escapeHtml(fmtDate(adv.date))}</td>
                  <td>${escapeHtml(adv.description)}</td>
                  <td>${escapeHtml(adv.workGroup)}</td>
                  <td class="num amt-out">-${escapeHtml(formatCurrency(adv.deductedAmount))}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  const workGroupsHtml =
    workGroups.length > 0
      ? `<div class="section-title">Work-Group Breakdown</div>
        <table>
          <thead><tr><th>Work Group</th><th class="num">Total Wages</th><th class="num">Advance Given</th><th class="num">Already Paid</th><th class="num">Salary to Pay</th></tr></thead>
          <tbody>
            ${workGroups
              .map(
                (wg) => `<tr>
                  <td><strong>${escapeHtml(wg.label)}</strong></td>
                  <td class="num">${escapeHtml(formatCurrency(wg.grossWages))}</td>
                  <td class="num amt-out">-${escapeHtml(formatCurrency(wg.advancesDeducted))}</td>
                  <td class="num">${escapeHtml(formatCurrency(wg.previouslyPaid ?? 0))}</td>
                  <td class="num amt-in">${escapeHtml(formatCurrency(wg.netSalary))}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  const reportHeaderHtml =
    typeof buildSharedReportPdfHeaderHtml === 'function'
      ? buildSharedReportPdfHeaderHtml({
          reportTitle: 'Weekly Salary Report',
          logoSrc: GRN_LOGO_BASE64,
          generatedAtLabel,
          recordCount: days.length,
          recordLabel: 'Entries',
        })
      : '';

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>${styles}</style>
  </head>
  <body>
    ${reportHeaderHtml}

    <div class="meta-box">
      <strong>Site:</strong> ${escapeHtml(siteName)}${siteLocation ? ` (${escapeHtml(siteLocation)})` : ''} &nbsp;|&nbsp;
      <strong>Period:</strong> ${escapeHtml(weekLabel)} (${escapeHtml(fmtDate(fromDate))} to ${escapeHtml(fmtDate(toDate))}) &nbsp;|&nbsp;
      <strong>Work Filter:</strong> ${escapeHtml(workFilterLabel)}
    </div>

    <div class="summary-grid">
      <div class="summary-card">
        <div class="summary-label">Total Wages</div>
        <div class="summary-value">${escapeHtml(formatCurrency(totalWages))}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Advance Given</div>
        <div class="summary-value" style="color:${amountOutColor};">${escapeHtml(formatCurrency(advancesDeducted))}</div>
      </div>
      ${
        previouslyPaid > 0
          ? `<div class="summary-card">
              <div class="summary-label">Already Paid</div>
              <div class="summary-value">${escapeHtml(formatCurrency(previouslyPaid))}</div>
            </div>`
          : ''
      }
      <div class="summary-card">
        <div class="summary-label">Salary to Pay</div>
        <div class="summary-value" style="color:${amountInColor};">${escapeHtml(formatCurrency(salaryToPay))}</div>
      </div>
    </div>

    ${workGroupsHtml}

    <div class="section-title">Daily Attendance Breakdown</div>
    <table>
      <thead><tr><th>Day &amp; Date</th><th>Attendance Breakdown</th><th class="num">Daily Wages</th></tr></thead>
      <tbody>${dayRowsHtml}</tbody>
    </table>

    ${advancesHtml}

    <div class="summary-box">
      <div class="summary-row"><span>Total Wages</span><span>${escapeHtml(formatCurrency(totalWages))}</span></div>
      <div class="summary-row"><span>Advance Given</span><span class="amt-out">- ${escapeHtml(formatCurrency(advancesDeducted))}</span></div>
      ${previouslyPaid > 0 ? `<div class="summary-row"><span>Recorded Salary Payments</span><span class="amt-out">- ${escapeHtml(formatCurrency(previouslyPaid))}</span></div>` : ''}
      ${excessAdvance > 0 ? `<div class="summary-row" style="color:${secondaryTextColor};font-size:10.5px;"><span>Carry-Forward Advance</span><span>${escapeHtml(formatCurrency(excessAdvance))}</span></div>` : ''}
      <div class="summary-row summary-total"><span>Salary to Pay</span><span>${escapeHtml(formatCurrency(salaryToPay))}</span></div>
    </div>

    <div class="footer">GRN Construction · Weekly Salary Report</div>
  </body>
</html>`;
}

export function buildWeeklySalaryReportCsvRows(params: {
  siteName: string;
  siteLocation?: string | null;
  weekLabel: string;
  fromDate: string;
  toDate: string;
  workFilterLabel: string;
  days: WeeklySalaryReportDayExportRow[];
  totalWages: number;
  advancesDeducted: number;
  previouslyPaid?: number;
  excessAdvance: number;
  salaryToPay: number;
  workGroups?: WorkGroupDeductionSummary[];
}): { headers: string[]; rows: (string | number)[][] } {
  const {
    siteName,
    siteLocation,
    weekLabel,
    fromDate,
    toDate,
    workFilterLabel,
    days,
    totalWages,
    advancesDeducted,
    previouslyPaid = 0,
    excessAdvance,
    salaryToPay,
    workGroups = [],
  } = params;

  const headers = [
    'Site',
    'Location',
    'Week',
    'Work Filter',
    'Day',
    'Date',
    'Category',
    'Workers',
    'Shifts',
    'Daily Rate (INR)',
    'Wages (INR)',
  ];

  const rows: (string | number)[][] = [];
  const siteLoc = siteLocation || '';
  const weekRange = `${weekLabel} (${fromDate} to ${toDate})`;

  for (const d of days) {
    if (!d.hasAttendance || d.categories.length === 0) {
      rows.push([
        siteName,
        siteLoc,
        weekRange,
        workFilterLabel,
        d.dayFullName,
        d.ymd,
        d.isFuture ? 'Upcoming' : 'No attendance',
        0,
        0,
        0,
        0,
      ]);
      continue;
    }

    for (const cat of d.categories) {
      rows.push([
        siteName,
        siteLoc,
        weekRange,
        workFilterLabel,
        d.dayFullName,
        d.ymd,
        cat.label,
        cat.count,
        cat.shifts,
        cat.rate,
        cat.wages,
      ]);
    }
  }

  for (const wg of workGroups) {
    rows.push([
      siteName,
      siteLoc,
      weekRange,
      wg.label,
      'WORK GROUP SUMMARY',
      '',
      `Wages: ${wg.grossWages} | Advance: ${wg.advancesDeducted} | Paid: ${wg.previouslyPaid ?? 0}`,
      '',
      '',
      '',
      wg.netSalary,
    ]);
  }

  rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'TOTAL WAGES', '', '', '', '', '', totalWages]);
  rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'ADVANCE GIVEN', '', '', '', '', '', advancesDeducted]);
  if (previouslyPaid > 0) {
    rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'RECORDED SALARY PAYMENTS', '', '', '', '', '', previouslyPaid]);
  }
  if (excessAdvance > 0) {
    rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'CARRY-FORWARD ADVANCE', '', '', '', '', '', excessAdvance]);
  }
  rows.push([siteName, siteLoc, weekRange, workFilterLabel, 'SALARY TO PAY', '', '', '', '', '', salaryToPay]);

  return { headers, rows };
}

