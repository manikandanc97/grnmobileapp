import {
  ExpenseRow,
  SalaryWeekPreset,
  SiteLaborDailyRow,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import {
  ALL_LABOR_TRADES,
  LEGACY_LABOR_TRADES,
  WORKER_ROLES,
  TradeKey,
  calculateRecordLaborCost,
  calculateRecordLaborCount,
  calculateRecordLaborShifts,
  calculateTradeCost,
  getCustomWorkShifts,
  getRecordRoleCount,
  getRecordRoleRawRate,
  getRecordRoleShifts,
  getRecordWorkSummary,
  readCustomWorkEntries,
  readLumpSumEntries,
  resolveWorkGroupDisplayName,
  formatWorkGroupListDisplay,
} from '@/lib/laborShifts';
import { formatCurrency, fromPaise, roundCurrency, sumCurrency, toPaise } from '@/lib/finance';
import { formatLocalDateStr, normalizeExpenseDateStr } from '@/lib/dateUtils';
import { GRN_LOGO_BASE64 } from '@/constants/logoDataUri';
import {
  REPORT_PDF_THEME,
  buildSharedReportPdfHeaderHtml,
  escapeHtml,
  formatReportDateLabel,
  getSharedReportPdfStyles,
} from '@/lib/exportUtils';

export { resolveWorkGroupDisplayName, formatWorkGroupListDisplay };

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_FULL_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export type TradeFilter = 'all' | TradeKey | `custom:${string}`;

export interface WeekDayInfo {
  ymd: string;
  dayIndex: number;
  dayName: string;
  displayDate: string;
}

export interface SalaryWeekConfig {
  weekPreset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
}

export interface WorkGroupSummaryItem {
  key: string;
  label: string;
  kind: 'trade' | 'custom';
  daysWorked: number;
  persons: number;
  shifts: number;
  amount: number;
  isLumpSum: boolean;
  grossWages?: number;
  advancesDeducted?: number;
  salaryPayment?: number;
}

export interface DailyWageBreakdownItem extends WeekDayInfo {
  totalCost: number;
  totalPersons: number;
  totalShifts: number;
  workSummary: string;
  byWorkGroup: Record<string, number>;
}

export interface AdvanceDeductionItem {
  expenseId: string;
  date: string;
  description: string;
  vendor: string | null;
  workGroup: string;
  originalAmount: number;
  previouslyDeducted: number;
  availableAmount: number;
  deductedAmount: number;
  remainingAfter: number;
}

export interface WorkGroupDeductionSummary {
  key: string;
  label: string;
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
  deductions: AdvanceDeductionItem[];
  newAdvancesDeducted: number;
  newDeductions: AdvanceDeductionItem[];
}

export interface AdvanceDeductionSummary {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
  deductions: AdvanceDeductionItem[];
  newDeductions: AdvanceDeductionItem[];
  availableAdvances: AdvanceDeductionItem[];
  byWorkGroup: Record<string, WorkGroupDeductionSummary>;
}

export interface DailyCategoryBreakdownItem {
  key: string;
  workGroupKey: string;
  label: string;
  count: number;
  rate: number;
  shifts: number;
  wages: number;
  isLumpSum: boolean;
  isCustom: boolean;
}

export interface MonthWeekOption {
  weekNumber: number;
  label: string;
  weekStartYmd: string;
  weekEndYmd: string;
  dates: WeekDayInfo[];
}

export function getPresetWeekConfig(preset: SalaryWeekPreset, customStart = 1, customEnd = 6): SalaryWeekConfig {
  if (preset === 'sunday_saturday') {
    return { weekPreset: 'sunday_saturday', startWeekday: 0, endWeekday: 6 };
  }
  if (preset === 'monday_saturday') {
    return { weekPreset: 'monday_saturday', startWeekday: 1, endWeekday: 6 };
  }
  if (preset === 'date_based') {
    return { weekPreset: 'date_based', startWeekday: 0, endWeekday: 6 };
  }
  const start = Math.trunc(Number(customStart));
  const end = Math.trunc(Number(customEnd));
  return {
    weekPreset: 'custom',
    startWeekday: Number.isInteger(start) && start >= 0 && start <= 6 ? start : 1,
    endWeekday: Number.isInteger(end) && end >= 0 && end <= 6 ? end : 6,
  };
}

export function validateSalaryWeekConfig(config: SalaryWeekConfig): string | null {
  if (!['sunday_saturday', 'monday_saturday', 'date_based', 'custom'].includes(config.weekPreset)) {
    return 'Select a valid weekly salary cycle.';
  }
  if (config.weekPreset === 'date_based') {
    return null;
  }
  if (!Number.isInteger(config.startWeekday) || config.startWeekday < 0 || config.startWeekday > 6) {
    return 'Start weekday must be between Sunday and Saturday.';
  }
  if (!Number.isInteger(config.endWeekday) || config.endWeekday < 0 || config.endWeekday > 6) {
    return 'End weekday must be between Sunday and Saturday.';
  }
  if (config.weekPreset === 'sunday_saturday' && (config.startWeekday !== 0 || config.endWeekday !== 6)) {
    return 'Sunday–Saturday preset must run from Sunday to Saturday.';
  }
  if (config.weekPreset === 'monday_saturday' && (config.startWeekday !== 1 || config.endWeekday !== 6)) {
    return 'Monday–Saturday preset must run from Monday to Saturday.';
  }
  return null;
}

export function getWeekDayCount(startWeekday: number, endWeekday: number): number {
  return ((endWeekday - startWeekday + 7) % 7) + 1;
}

export function formatWeekPresetLabel(
  setting: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>
): string {
  const days = getWeekDayCount(setting.startWeekday, setting.endWeekday);
  if (setting.weekPreset === 'sunday_saturday') {
    return 'Sunday – Saturday (7 days)';
  }
  if (setting.weekPreset === 'monday_saturday') {
    return 'Monday – Saturday (6 days)';
  }
  if (setting.weekPreset === 'date_based') {
    return 'Date-based weeks (1–7, 8–14, 15–21, 22–28, 29–end)';
  }
  return `Custom: ${WEEKDAYS[setting.startWeekday]} – ${WEEKDAYS[setting.endWeekday]} (${days} day${days === 1 ? '' : 's'})`;
}

export function getWeekStartForDate(d: Date, startWeekday: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = (day - startWeekday + 7) % 7;
  copy.setDate(copy.getDate() - diff);
  return copy;
}

export function getMondayOfWeek(d: Date): Date {
  return getWeekStartForDate(d, 1);
}

export function shiftWeekStart(weekStart: Date, deltaWeeks: number): Date {
  return new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + deltaWeeks * 7);
}

export function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function buildWeekDatesForSetting(
  weekStart: Date,
  startWeekday: number,
  endWeekday: number
): WeekDayInfo[] {
  const count = getWeekDayCount(startWeekday, endWeekday);
  return Array.from({ length: count }, (_, i) => {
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

export function buildWeekDates(weekStart: Date): WeekDayInfo[] {
  return buildWeekDatesForSetting(weekStart, weekStart.getDay(), (weekStart.getDay() + 6) % 7);
}

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatMonthYearLabel(year: number, monthIndex: number): string {
  return `${MONTH_FULL_NAMES[monthIndex] || ''} ${year}`.trim();
}

export function formatDayDateLabel(ymd: string): string {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
  const [, m, d] = parts;
  return `${String(d).padStart(2, '0')} ${MONTH_SHORT_NAMES[m - 1] || ''}`.trim();
}

/**
 * Formats a compact week date range label such as "13–19 Dec" or "28 Nov–04 Dec".
 */
export function formatCompactWeekRangeLabel(weekStart: string, weekEnd: string): string {
  const sParts = weekStart.split('-').map(Number);
  const eParts = weekEnd.split('-').map(Number);
  if (
    sParts.length !== 3 ||
    eParts.length !== 3 ||
    sParts.some((n) => !Number.isFinite(n)) ||
    eParts.some((n) => !Number.isFinite(n))
  ) {
    return `${weekStart}–${weekEnd}`;
  }
  const [sy, sm, sd] = sParts;
  const [ey, em, ed] = eParts;
  const sMon = MONTH_SHORT_NAMES[sm - 1] || '';
  const eMon = MONTH_SHORT_NAMES[em - 1] || '';
  if (sy === ey && sm === em) {
    return `${String(sd).padStart(2, '0')}–${String(ed).padStart(2, '0')} ${eMon}`.trim();
  }
  return `${String(sd).padStart(2, '0')} ${sMon}–${String(ed).padStart(2, '0')} ${eMon}`.trim();
}

/**
 * Formats a full human-readable salary period label such as
 * "6 – 12 Dec 2026", "28 Nov – 4 Dec 2026", or "28 Dec 2026 – 3 Jan 2027".
 */
export function formatSalaryPeriodLabel(weekStart: string, weekEnd: string): string {
  const sParts = weekStart.split('-').map(Number);
  const eParts = weekEnd.split('-').map(Number);
  if (
    sParts.length !== 3 ||
    eParts.length !== 3 ||
    sParts.some((n) => !Number.isFinite(n)) ||
    eParts.some((n) => !Number.isFinite(n))
  ) {
    return `${weekStart} – ${weekEnd}`;
  }
  const [sy, sm, sd] = sParts;
  const [ey, em, ed] = eParts;
  const sMon = MONTH_SHORT_NAMES[sm - 1] || '';
  const eMon = MONTH_SHORT_NAMES[em - 1] || '';
  if (sy === ey && sm === em) {
    return `${sd} – ${ed} ${eMon} ${ey}`.trim();
  }
  if (sy === ey) {
    return `${sd} ${sMon} – ${ed} ${eMon} ${ey}`.trim();
  }
  return `${sd} ${sMon} ${sy} – ${ed} ${eMon} ${ey}`.trim();
}

export function getWeeksForMonth(
  year: number,
  monthIndex: number,
  config: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>
): MonthWeekOption[] {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  if (config.weekPreset === 'date_based') {
    const ranges: [number, number][] = [
      [1, 7],
      [8, 14],
      [15, 21],
      [22, 28],
    ];
    if (daysInMonth >= 29) {
      ranges.push([29, daysInMonth]);
    }
    return ranges.map(([startDay, endDay], idx) => {
      const dates: WeekDayInfo[] = [];
      for (let dayNum = startDay; dayNum <= endDay; dayNum += 1) {
        const dt = new Date(year, monthIndex, dayNum);
        const ymd = formatLocalDateStr(dt);
        dates.push({
          ymd,
          dayIndex: dt.getDay(),
          dayName: WEEKDAYS[dt.getDay()],
          displayDate: formatShortDate(ymd),
        });
      }
      return {
        weekNumber: idx + 1,
        label: `Week ${idx + 1}`,
        weekStartYmd: dates[0]?.ymd || '',
        weekEndYmd: dates[dates.length - 1]?.ymd || '',
        dates,
      };
    });
  }

  // Weekday-based cycles: all weeks whose start_weekday falls within this calendar month.
  const weeks: MonthWeekOption[] = [];
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
    const dt = new Date(year, monthIndex, dayNum);
    if (dt.getDay() !== config.startWeekday) continue;
    const dates = buildWeekDatesForSetting(dt, config.startWeekday, config.endWeekday);
    const weekNumber = weeks.length + 1;
    weeks.push({
      weekNumber,
      label: `Week ${weekNumber}`,
      weekStartYmd: dates[0]?.ymd || '',
      weekEndYmd: dates[dates.length - 1]?.ymd || '',
      dates,
    });
  }
  return weeks;
}

export function findCurrentWeekInMonthSystem(
  referenceDate: Date,
  config: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>
): { year: number; monthIndex: number; weekNumber: number } {
  const localRef = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  if (config.weekPreset === 'date_based') {
    const day = localRef.getDate();
    const weekNumber = day <= 7 ? 1 : day <= 14 ? 2 : day <= 21 ? 3 : day <= 28 ? 4 : 5;
    return {
      year: localRef.getFullYear(),
      monthIndex: localRef.getMonth(),
      weekNumber,
    };
  }

  const weekStart = getWeekStartForDate(localRef, config.startWeekday);
  const year = weekStart.getFullYear();
  const monthIndex = weekStart.getMonth();
  const targetYmd = formatLocalDateStr(weekStart);
  const weeks = getWeeksForMonth(year, monthIndex, config);
  const matched = weeks.find((w) => w.weekStartYmd === targetYmd);
  return {
    year,
    monthIndex,
    weekNumber: matched?.weekNumber ?? 1,
  };
}

export function getDailyCategoryBreakdowns(
  record: SiteLaborDailyRow | undefined,
  workFilter: TradeFilter = 'all'
): DailyCategoryBreakdownItem[] {
  if (!record) return [];
  const items: DailyCategoryBreakdownItem[] = [];
  const lumpSums = readLumpSumEntries(record);

  for (const trade of ALL_LABOR_TRADES) {
    if (workFilter !== 'all' && workFilter !== trade.key) continue;
    const ls = trade.supportsLumpSum ? lumpSums[trade.key] : undefined;
    if (ls?.enabled) {
      if (ls.persons > 0 || ls.amount > 0) {
        items.push({
          key: `lump:${trade.key}`,
          workGroupKey: trade.key,
          label: `${trade.label} (Lump Sum)`,
          count: ls.persons,
          rate: ls.persons > 0 ? roundCurrency(ls.amount / ls.persons) : ls.amount,
          shifts: ls.labourDays || ls.persons,
          wages: roundCurrency(ls.amount),
          isLumpSum: true,
          isCustom: false,
        });
      }
      continue;
    }

    for (const roleKey of trade.roleKeys) {
      const role = WORKER_ROLES.find((r) => r.key === roleKey);
      if (!role) continue;
      const count = getRecordRoleCount(record, roleKey);
      const rate = getRecordRoleRawRate(record, roleKey);
      const shifts = roundCurrency(getRecordRoleShifts(record, roleKey));
      const wages = roundCurrency(shifts * rate);
      if (count > 0 || wages > 0) {
        items.push({
          key: roleKey,
          workGroupKey: trade.key,
          label: role.label,
          count,
          rate,
          shifts,
          wages,
          isLumpSum: false,
          isCustom: false,
        });
      }
    }
  }

  for (const cw of readCustomWorkEntries(record)) {
    if (workFilter !== 'all' && workFilter !== cw.key) continue;
    const shifts = roundCurrency(getCustomWorkShifts(cw));
    const wages = roundCurrency(shifts * cw.rate);
    if (cw.count > 0 || wages > 0) {
      items.push({
        key: cw.key,
        workGroupKey: cw.key,
        label: cw.name,
        count: cw.count,
        rate: cw.rate,
        shifts,
        wages,
        isLumpSum: false,
        isCustom: true,
      });
    }
  }

  return items;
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
  let totalPainterOnlyShifts = 0;
  let totalHelperShifts = 0;
  let daysWorked = 0;
  let totalCost = 0;
  let latestRate = 0;
  let latestHelperRate = 0;
  let totalPersons = 0;
  let totalPainterPersons = 0;
  let totalHelperPersons = 0;

  weekDates.forEach((day) => {
    const rec = recordByDate.get(day.ymd);
    if (!rec) return;
    const painterCount = getRecordRoleCount(rec, 'painter');
    const helperCount = getRecordRoleCount(rec, 'painter_helper');
    const count = painterCount + helperCount;
    const painterShifts = getRecordRoleShifts(rec, 'painter');
    const helperShifts = getRecordRoleShifts(rec, 'painter_helper');
    const shifts = painterShifts + helperShifts;
    const cost = calculateTradeCost(rec, 'painting');
    if (count > 0 || cost > 0) {
      daysWorked += 1;
      totalPersons += count;
      totalPainterPersons += painterCount;
      totalHelperPersons += helperCount;
      totalPainterShifts += shifts;
      totalPainterOnlyShifts += painterShifts;
      totalHelperShifts += helperShifts;
      totalCost += cost;
      const pRate = getRecordRoleRawRate(rec, 'painter');
      if (pRate > 0) latestRate = pRate;
      const hRate = getRecordRoleRawRate(rec, 'painter_helper');
      if (hRate > 0) latestHelperRate = hRate;
    }
  });

  return {
    daysWorked,
    totalPersons,
    totalPainterPersons,
    totalHelperPersons,
    totalPainterShifts,
    totalPainterOnlyShifts,
    totalHelperShifts,
    avgRate: latestRate,
    avgHelperRate: latestHelperRate,
    totalCost: roundCurrency(totalCost),
  };
}

export function computeOtherTradesWeeklySummary(
  weekDates: WeekDayInfo[],
  recordByDate: Map<string, SiteLaborDailyRow>
) {
  const keys: TradeKey[] = LEGACY_LABOR_TRADES.map((t) => t.key);
  return keys.map((key) => {
    const config = ALL_LABOR_TRADES.find((t) => t.key === key)!;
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
      amount: roundCurrency(amount),
      isLumpSum,
    };
  });
}

export function computeCustomWorksWeeklySummary(
  weekDates: WeekDayInfo[],
  recordByDate: Map<string, SiteLaborDailyRow>
): WorkGroupSummaryItem[] {
  const map = new Map<string, WorkGroupSummaryItem>();

  weekDates.forEach((day) => {
    const rec = recordByDate.get(day.ymd);
    if (!rec) return;
    const customWorks = readCustomWorkEntries(rec);
    for (const cw of customWorks) {
      const shifts = getCustomWorkShifts(cw);
      const cost = roundCurrency(shifts * cw.rate);
      if (cw.count <= 0 && cost <= 0) continue;

      const existing = map.get(cw.key);
      if (!existing) {
        map.set(cw.key, {
          key: cw.key,
          label: cw.name,
          kind: 'custom',
          daysWorked: 1,
          persons: cw.count,
          shifts,
          amount: cost,
          isLumpSum: false,
        });
      } else {
        existing.daysWorked += 1;
        existing.persons += cw.count;
        existing.shifts = roundCurrency(existing.shifts + shifts);
        existing.amount = roundCurrency(existing.amount + cost);
      }
    }
  });

  return Array.from(map.values());
}

export function computeWeeklyWorkBreakdown(
  weekDates: WeekDayInfo[],
  recordByDate: Map<string, SiteLaborDailyRow>,
  holidayDay: number
): {
  workGroups: WorkGroupSummaryItem[];
  dailyBreakdown: DailyWageBreakdownItem[];
  totalGrossWages: number;
} {
  const masonry = computeMasonryWeeklySummary(weekDates, recordByDate, holidayDay);
  const painting = computePaintingWeeklySummary(weekDates, recordByDate);
  const others = computeOtherTradesWeeklySummary(weekDates, recordByDate);
  const customWorks = computeCustomWorksWeeklySummary(weekDates, recordByDate);

  const masonryPersons = masonry.rows.reduce(
    (sum, r) => sum + r.masonCount + r.maleCount + r.femaleCount,
    0
  );
  const masonryShifts = roundCurrency(
    masonry.totalMasonShifts + masonry.totalMaleHelperShifts + masonry.totalFemaleHelperShifts
  );

  const workGroups: WorkGroupSummaryItem[] = [
    {
      key: 'masonry',
      label: 'Masonry',
      kind: 'trade',
      daysWorked: masonry.workingDays,
      persons: masonryPersons,
      shifts: masonryShifts,
      amount: masonry.totalMasonryCost,
      isLumpSum: false,
    },
    {
      key: 'painting',
      label: 'Painting',
      kind: 'trade',
      daysWorked: painting.daysWorked,
      persons: painting.totalPersons,
      shifts: roundCurrency(painting.totalPainterShifts),
      amount: painting.totalCost,
      isLumpSum: false,
    },
    ...others.map((o) => ({
      key: o.key,
      label: o.label,
      kind: 'trade' as const,
      daysWorked: o.persons > 0 || o.amount > 0 ? Math.max(1, Math.round(o.labourDays)) : 0,
      persons: o.persons,
      shifts: roundCurrency(o.labourDays),
      amount: o.amount,
      isLumpSum: o.isLumpSum,
    })),
    ...customWorks,
  ];

  const dailyBreakdown: DailyWageBreakdownItem[] = weekDates.map((day) => {
    const rec = recordByDate.get(day.ymd);
    const byWorkGroup: Record<string, number> = {};
    if (rec) {
      for (const trade of ALL_LABOR_TRADES) {
        const c = calculateTradeCost(rec, trade.key);
        if (c > 0) byWorkGroup[trade.key] = c;
      }
      for (const cw of readCustomWorkEntries(rec)) {
        const c = roundCurrency(getCustomWorkShifts(cw) * cw.rate);
        if (c > 0) byWorkGroup[cw.key] = c;
      }
    }

    return {
      ...day,
      totalCost: rec ? calculateRecordLaborCost(rec) : 0,
      totalPersons: rec ? calculateRecordLaborCount(rec) : 0,
      totalShifts: rec ? roundCurrency(calculateRecordLaborShifts(rec)) : 0,
      workSummary: rec ? getRecordWorkSummary(rec) : '',
      byWorkGroup,
    };
  });

  const totalGrossWages = sumCurrency(dailyBreakdown.map((d) => d.totalCost));
  return { workGroups, dailyBreakdown, totalGrossWages };
}

export function matchAdvanceWorkGroup(
  expense: Pick<ExpenseRow, 'title' | 'vendor' | 'notes' | 'category'>,
  workGroups: readonly Pick<WorkGroupSummaryItem, 'key' | 'label'>[]
): string {
  const notes = String(expense.notes ?? '');
  const tagMatch = notes.match(/\[work_group:([^\]]+)\]/i);
  if (tagMatch?.[1]) {
    const tagged = tagMatch[1].trim().toLowerCase();
    const matched = workGroups.find((wg) => wg.key.toLowerCase() === tagged || wg.label.toLowerCase() === tagged);
    if (matched) return matched.key;
    if (tagged.startsWith('custom:') || ALL_LABOR_TRADES.some((t) => t.key === tagged)) {
      return tagged;
    }
  }

  const vendorNorm = String(expense.vendor ?? '').trim().toLowerCase();
  if (vendorNorm) {
    const matchedByVendor = workGroups.find(
      (wg) => wg.key.toLowerCase() === vendorNorm || wg.label.toLowerCase() === vendorNorm
    );
    if (matchedByVendor) return matchedByVendor.key;
    const tradeByVendor = ALL_LABOR_TRADES.find(
      (t) => t.key.toLowerCase() === vendorNorm || t.label.toLowerCase() === vendorNorm
    );
    if (tradeByVendor) return tradeByVendor.key;
  }

  const titleNorm = String(expense.title ?? '').trim().toLowerCase();
  if (titleNorm) {
    for (const wg of workGroups) {
      const label = wg.label.toLowerCase();
      if (label && titleNorm.includes(label)) {
        return wg.key;
      }
    }
    for (const trade of ALL_LABOR_TRADES) {
      if (titleNorm.includes(trade.label.toLowerCase())) {
        return trade.key;
      }
    }
  }

  return 'general';
}

export function getSettledAdvanceDeductionsMap(
  priorSettlements: readonly WeeklyLabourSettlementRow[],
  siteId: string
): Map<string, number> {
  const deductedPaiseMap = new Map<string, number>();
  for (const s of priorSettlements) {
    if (s.deleted_at || s.site_id !== siteId) continue;
    const items = Array.isArray(s.advance_deductions) ? s.advance_deductions : [];
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const expenseId = typeof obj.expenseId === 'string' ? obj.expenseId : '';
      const deducted = Number(obj.deductedAmount ?? 0);
      if (!expenseId || !Number.isFinite(deducted) || deducted <= 0) continue;
      deductedPaiseMap.set(expenseId, (deductedPaiseMap.get(expenseId) ?? 0) + toPaise(deducted));
    }
  }
  return deductedPaiseMap;
}

function getSameWeekSettlementAllocations(
  settlements: readonly WeeklyLabourSettlementRow[],
  siteId: string,
  weekStart?: string,
  weekEnd?: string
): {
  paidByGroupPaise: Map<string, number>;
  advByGroupPaise: Map<string, number>;
  consumedAdvanceIdsPaise: Map<string, number>;
} {
  const paidByGroupPaise = new Map<string, number>();
  const advByGroupPaise = new Map<string, number>();
  const consumedAdvanceIdsPaise = new Map<string, number>();

  if (!weekStart || !weekEnd) {
    return { paidByGroupPaise, advByGroupPaise, consumedAdvanceIdsPaise };
  }

  for (const s of settlements) {
    if (
      s.deleted_at ||
      s.site_id !== siteId ||
      s.week_start !== weekStart ||
      s.week_end !== weekEnd
    ) {
      continue;
    }

    const advItems = Array.isArray(s.advance_deductions) ? s.advance_deductions : [];
    for (const item of advItems) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const expenseId = typeof obj.expenseId === 'string' ? obj.expenseId : '';
      const deducted = Number(obj.deductedAmount ?? 0);
      if (!expenseId || !Number.isFinite(deducted) || deducted <= 0) continue;
      consumedAdvanceIdsPaise.set(
        expenseId,
        (consumedAdvanceIdsPaise.get(expenseId) ?? 0) + toPaise(deducted)
      );
    }

    const breakdown = Array.isArray(s.work_breakdown) ? s.work_breakdown : [];
    if (breakdown.length > 0) {
      for (const rawItem of breakdown) {
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
        const item = rawItem as Record<string, unknown>;
        const key = typeof item.key === 'string' ? item.key.trim() : '';
        if (!key) continue;

        const hasExplicitPayment =
          item.salaryPayment !== undefined || item.netPaid !== undefined;
        const paidVal = hasExplicitPayment
          ? Number(item.salaryPayment ?? item.netPaid ?? 0)
          : s.work_group !== 'all'
            ? Number(s.net_paid ?? 0)
            : Math.max(0, Number(item.amount ?? 0) - Number(item.advancesDeducted ?? 0));
        const advVal = Number(item.advancesDeducted ?? 0);

        if (Number.isFinite(paidVal) && paidVal > 0) {
          paidByGroupPaise.set(key, (paidByGroupPaise.get(key) ?? 0) + toPaise(paidVal));
        }
        if (Number.isFinite(advVal) && advVal > 0) {
          advByGroupPaise.set(key, (advByGroupPaise.get(key) ?? 0) + toPaise(advVal));
        }
      }
    } else if (s.work_group && s.work_group !== 'all') {
      const paidPaise = toPaise(s.net_paid);
      const advPaise = toPaise(s.advances_deducted);
      if (paidPaise > 0) {
        paidByGroupPaise.set(
          s.work_group,
          (paidByGroupPaise.get(s.work_group) ?? 0) + paidPaise
        );
      }
      if (advPaise > 0) {
        advByGroupPaise.set(
          s.work_group,
          (advByGroupPaise.get(s.work_group) ?? 0) + advPaise
        );
      }
    }
  }

  return { paidByGroupPaise, advByGroupPaise, consumedAdvanceIdsPaise };
}

function allocateAdvancesForWorkGroups(params: {
  workGroups: readonly WorkGroupSummaryItem[];
  eligibleAdvances: readonly ExpenseRow[];
  consumedPaiseMap: Map<string, number>;
  weekEnd: string;
  selectedWorkGroup: TradeFilter;
  alreadyPaidByGroupPaise?: Map<string, number>;
  alreadyAdvByGroupPaise?: Map<string, number>;
}): {
  grossWagesPaise: number;
  totalDeductedPaise: number;
  totalPreviouslyPaidPaise: number;
  totalNewDeductedPaise: number;
  totalNetSalaryPaise: number;
  totalAvailablePaise: number;
  availableAdvances: AdvanceDeductionItem[];
  deductions: AdvanceDeductionItem[];
  byWorkGroup: Record<string, WorkGroupDeductionSummary>;
} {
  const {
    workGroups,
    eligibleAdvances,
    consumedPaiseMap,
    weekEnd,
    selectedWorkGroup,
    alreadyPaidByGroupPaise,
    alreadyAdvByGroupPaise,
  } = params;

  const remainingWagesByGroupPaise = new Map<string, number>();
  const grossWagesByGroupPaise = new Map<string, number>();
  const deductedByGroupPaise = new Map<string, number>();
  const groupLabelMap = new Map<string, string>();
  const deductionsByGroup = new Map<string, AdvanceDeductionItem[]>();

  for (const wg of workGroups) {
    if (selectedWorkGroup !== 'all' && wg.key !== selectedWorkGroup) continue;
    const paise = toPaise(wg.amount);
    const alreadyPaidPaise = alreadyPaidByGroupPaise?.get(wg.key) ?? 0;
    const alreadyAdvPaise = alreadyAdvByGroupPaise?.get(wg.key) ?? 0;
    const remainingBeforeNewAdv = Math.max(0, paise - alreadyAdvPaise - alreadyPaidPaise);
    remainingWagesByGroupPaise.set(wg.key, remainingBeforeNewAdv);
    grossWagesByGroupPaise.set(wg.key, paise);
    deductedByGroupPaise.set(wg.key, 0);
    groupLabelMap.set(wg.key, wg.label);
    deductionsByGroup.set(wg.key, []);
  }

  const grossWagesPaise = Array.from(grossWagesByGroupPaise.values()).reduce((s, v) => s + v, 0);

  const workingItems: {
    expense: ExpenseRow;
    date: string;
    workGroup: string;
    originalPaise: number;
    prevDeductedPaise: number;
    availablePaise: number;
    deductedPaise: number;
    appliedToGroup: Record<string, number>;
  }[] = [];

  for (const exp of eligibleAdvances) {
    const dateStr = normalizeExpenseDateStr(exp.expense_date) || exp.expense_date;
    if (dateStr > weekEnd) continue;

    const originalPaise = toPaise(exp.amount);
    const prevDeductedPaise = consumedPaiseMap.get(exp.id) ?? 0;
    const availablePaise = Math.max(0, originalPaise - prevDeductedPaise);
    if (availablePaise <= 0) continue;

    const workGroup = matchAdvanceWorkGroup(exp, workGroups);
    if (selectedWorkGroup !== 'all' && workGroup !== selectedWorkGroup && workGroup !== 'general') {
      continue;
    }

    workingItems.push({
      expense: exp,
      date: dateStr,
      workGroup,
      originalPaise,
      prevDeductedPaise,
      availablePaise,
      deductedPaise: 0,
      appliedToGroup: {},
    });
  }

  // Pass 1: Match work-group-specific advances to their work group's wages
  for (const item of workingItems) {
    if (item.workGroup === 'general') continue;
    const groupRemaining = remainingWagesByGroupPaise.get(item.workGroup) ?? 0;
    if (groupRemaining <= 0) continue;
    const deduct = Math.min(item.availablePaise, groupRemaining);
    item.deductedPaise += deduct;
    item.appliedToGroup[item.workGroup] = (item.appliedToGroup[item.workGroup] ?? 0) + deduct;
    remainingWagesByGroupPaise.set(item.workGroup, groupRemaining - deduct);
    deductedByGroupPaise.set(
      item.workGroup,
      (deductedByGroupPaise.get(item.workGroup) ?? 0) + deduct
    );
  }

  // Pass 2: Match general (site-wide) advances against any remaining wages
  for (const item of workingItems) {
    if (item.workGroup !== 'general') continue;
    let unapplied = item.availablePaise - item.deductedPaise;
    if (unapplied <= 0) continue;

    for (const [wgKey, groupRemaining] of remainingWagesByGroupPaise.entries()) {
      if (unapplied <= 0) break;
      if (groupRemaining <= 0) continue;
      const deduct = Math.min(unapplied, groupRemaining);
      item.deductedPaise += deduct;
      unapplied -= deduct;
      item.appliedToGroup[wgKey] = (item.appliedToGroup[wgKey] ?? 0) + deduct;
      remainingWagesByGroupPaise.set(wgKey, groupRemaining - deduct);
      deductedByGroupPaise.set(wgKey, (deductedByGroupPaise.get(wgKey) ?? 0) + deduct);
    }
  }

  let totalDeductedPaise = 0;
  let totalAvailablePaise = 0;
  const excessByGroupPaise = new Map<string, number>();

  const availableAdvances: AdvanceDeductionItem[] = workingItems.map((item) => {
    totalDeductedPaise += item.deductedPaise;
    totalAvailablePaise += item.availablePaise;
    const remainingAfterPaise = item.availablePaise - item.deductedPaise;
    if (item.workGroup !== 'general' && remainingAfterPaise > 0) {
      excessByGroupPaise.set(
        item.workGroup,
        (excessByGroupPaise.get(item.workGroup) ?? 0) + remainingAfterPaise
      );
    }

    const dto: AdvanceDeductionItem = {
      expenseId: item.expense.id,
      date: item.date,
      description: item.expense.title,
      vendor: item.expense.vendor ?? null,
      workGroup: item.workGroup,
      originalAmount: fromPaise(item.originalPaise),
      previouslyDeducted: fromPaise(item.prevDeductedPaise),
      availableAmount: fromPaise(item.availablePaise),
      deductedAmount: fromPaise(item.deductedPaise),
      remainingAfter: fromPaise(remainingAfterPaise),
    };

    for (const [wgKey, amtPaise] of Object.entries(item.appliedToGroup)) {
      if (amtPaise <= 0) continue;
      const list = deductionsByGroup.get(wgKey) ?? [];
      list.push({
        ...dto,
        deductedAmount: fromPaise(amtPaise),
      });
      deductionsByGroup.set(wgKey, list);
    }

    return dto;
  });

  const deductions = availableAdvances.filter((d) => d.deductedAmount > 0);
  const byWorkGroup: Record<string, WorkGroupDeductionSummary> = {};
  let totalPreviouslyPaidPaise = 0;
  let totalAllAdvancesDeductedPaise = 0;
  let totalNetSalaryPaise = 0;

  for (const [wgKey, grossPaise] of grossWagesByGroupPaise.entries()) {
    const newDeductedPaise = deductedByGroupPaise.get(wgKey) ?? 0;
    const alreadyAdvPaise = alreadyAdvByGroupPaise?.get(wgKey) ?? 0;
    const alreadyPaidPaise = alreadyPaidByGroupPaise?.get(wgKey) ?? 0;
    const totalGroupAdvPaise = alreadyAdvPaise + newDeductedPaise;
    const netSalaryPaise = Math.max(0, grossPaise - totalGroupAdvPaise - alreadyPaidPaise);
    const excessPaise = excessByGroupPaise.get(wgKey) ?? 0;
    const groupDeductions = deductionsByGroup.get(wgKey) ?? [];

    totalPreviouslyPaidPaise += alreadyPaidPaise;
    totalAllAdvancesDeductedPaise += totalGroupAdvPaise;
    totalNetSalaryPaise += netSalaryPaise;

    byWorkGroup[wgKey] = {
      key: wgKey,
      label: groupLabelMap.get(wgKey) ?? wgKey,
      grossWages: fromPaise(grossPaise),
      advancesDeducted: fromPaise(totalGroupAdvPaise),
      previouslyPaid: fromPaise(alreadyPaidPaise),
      netSalary: fromPaise(netSalaryPaise),
      excessAdvance: fromPaise(excessPaise),
      deductions: groupDeductions,
      newAdvancesDeducted: fromPaise(newDeductedPaise),
      newDeductions: groupDeductions,
    };
  }

  return {
    grossWagesPaise,
    totalDeductedPaise: totalAllAdvancesDeductedPaise,
    totalPreviouslyPaidPaise,
    totalNewDeductedPaise: totalDeductedPaise,
    totalNetSalaryPaise,
    totalAvailablePaise,
    availableAdvances,
    deductions,
    byWorkGroup,
  };
}

export function computeWeeklyAdvanceDeductions(params: {
  siteId: string;
  weekStart?: string;
  weekEnd: string;
  expenses: readonly ExpenseRow[];
  priorSettlements: readonly WeeklyLabourSettlementRow[];
  workGroups: readonly WorkGroupSummaryItem[];
  selectedWorkGroup?: TradeFilter;
  allSiteRecords?: readonly SiteLaborDailyRow[];
  weekConfig?: Pick<SalaryWeekConfig, 'weekPreset' | 'startWeekday' | 'endWeekday'>;
}): AdvanceDeductionSummary {
  const {
    siteId,
    weekStart,
    weekEnd,
    expenses,
    priorSettlements,
    workGroups,
    selectedWorkGroup = 'all',
    allSiteRecords,
    weekConfig,
  } = params;

  const relevantSettlements = weekStart
    ? priorSettlements.filter(
        (s) =>
          !s.deleted_at &&
          s.site_id === siteId &&
          !(s.week_start === weekStart && s.week_end === weekEnd) &&
          s.week_end < weekStart
      )
    : priorSettlements;

  const consumedPaiseMap = getSettledAdvanceDeductionsMap(relevantSettlements, siteId);

  const eligibleAdvances = expenses
    .filter((e) => {
      if (e.deleted_at || e.site_id !== siteId || e.entry_kind !== 'labour_advance') return false;
      const dateStr = normalizeExpenseDateStr(e.expense_date) || e.expense_date;
      return dateStr <= weekEnd;
    })
    .sort((a, b) => {
      const da = normalizeExpenseDateStr(a.expense_date) || a.expense_date;
      const db = normalizeExpenseDateStr(b.expense_date) || b.expense_date;
      if (da !== db) return da < db ? -1 : 1;
      if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  // Chronological carry-forward across prior unsettled weeks when full site history & config are provided
  if (weekStart && weekConfig && allSiteRecords && allSiteRecords.length > 0) {
    const recordByDate = new Map<string, SiteLaborDailyRow>();
    let earliestYmd = '';

    for (const r of allSiteRecords) {
      if (r.site_id !== siteId || !r.work_date) continue;
      recordByDate.set(r.work_date, r);
      if (!earliestYmd || r.work_date < earliestYmd) {
        earliestYmd = r.work_date;
      }
    }
    for (const adv of eligibleAdvances) {
      const advDate = normalizeExpenseDateStr(adv.expense_date) || adv.expense_date;
      if (advDate && (!earliestYmd || advDate < earliestYmd)) {
        earliestYmd = advDate;
      }
    }

    if (earliestYmd && earliestYmd < weekStart) {
      const [startY, startM] = earliestYmd.split('-').map((n) => parseInt(n, 10));
      const [endY, endM] = weekStart.split('-').map((n) => parseInt(n, 10));

      let curY = startY;
      let curM = startM - 1;
      const targetM = endM - 1;

      while (curY < endY || (curY === endY && curM <= targetM)) {
        const monthWeeks = getWeeksForMonth(curY, curM, weekConfig);
        for (const w of monthWeeks) {
          if (!w.weekStartYmd || w.weekStartYmd >= weekStart) continue;

          // Skip weeks already covered by a historical settlement
          const settledWeek = findMatchingSettlement(
            relevantSettlements,
            siteId,
            w.weekStartYmd,
            w.weekEndYmd,
            'all'
          );
          if (settledWeek) continue;

          const hasLaborInWeek = w.dates.some((d) => recordByDate.has(d.ymd));
          if (!hasLaborInWeek) continue;

          const wBreakdown = computeWeeklyWorkBreakdown(w.dates, recordByDate, 0);
          const simResult = allocateAdvancesForWorkGroups({
            workGroups: wBreakdown.workGroups,
            eligibleAdvances,
            consumedPaiseMap,
            weekEnd: w.weekEndYmd,
            selectedWorkGroup: 'all',
          });

          for (const d of simResult.deductions) {
            const amtPaise = toPaise(d.deductedAmount);
            if (amtPaise > 0) {
              consumedPaiseMap.set(d.expenseId, (consumedPaiseMap.get(d.expenseId) ?? 0) + amtPaise);
            }
          }
        }

        curM += 1;
        if (curM > 11) {
          curM = 0;
          curY += 1;
        }
      }
    }
  }

  const sameWeekAllocations = getSameWeekSettlementAllocations(
    priorSettlements,
    siteId,
    weekStart,
    weekEnd
  );
  for (const [expId, amtPaise] of sameWeekAllocations.consumedAdvanceIdsPaise.entries()) {
    consumedPaiseMap.set(expId, (consumedPaiseMap.get(expId) ?? 0) + amtPaise);
  }

  const currentResult = allocateAdvancesForWorkGroups({
    workGroups,
    eligibleAdvances,
    consumedPaiseMap,
    weekEnd,
    selectedWorkGroup,
    alreadyPaidByGroupPaise: sameWeekAllocations.paidByGroupPaise,
    alreadyAdvByGroupPaise: sameWeekAllocations.advByGroupPaise,
  });

  const excessAdvancePaise = Math.max(
    0,
    currentResult.totalAvailablePaise - currentResult.totalNewDeductedPaise
  );

  return {
    grossWages: fromPaise(currentResult.grossWagesPaise),
    advancesDeducted: fromPaise(currentResult.totalDeductedPaise),
    previouslyPaid: fromPaise(currentResult.totalPreviouslyPaidPaise),
    netSalary: fromPaise(currentResult.totalNetSalaryPaise),
    excessAdvance: fromPaise(excessAdvancePaise),
    deductions: currentResult.deductions,
    newDeductions: currentResult.deductions,
    availableAdvances: currentResult.availableAdvances,
    byWorkGroup: currentResult.byWorkGroup,
  };
}

export function findMatchingSettlement(
  settlements: readonly WeeklyLabourSettlementRow[],
  siteId: string,
  weekStart: string,
  weekEnd: string,
  workGroup: string = 'all'
): WeeklyLabourSettlementRow | null {
  return (
    settlements.find(
      (s) =>
        !s.deleted_at &&
        s.site_id === siteId &&
        s.week_start === weekStart &&
        s.week_end === weekEnd &&
        (s.work_group === 'all' || workGroup === 'all' || s.work_group === workGroup)
    ) ?? null
  );
}

export function isDateLockedBySettlement(
  settlements: readonly WeeklyLabourSettlementRow[],
  siteId: string,
  workDate: string
): WeeklyLabourSettlementRow | null {
  return (
    settlements.find(
      (s) =>
        !s.deleted_at &&
        s.site_id === siteId &&
        s.work_group === 'all' &&
        workDate >= s.week_start &&
        workDate <= s.week_end
    ) ?? null
  );
}

export function isSiteSalarySettingConfigured(
  setting: Pick<SiteSalarySettingRow, 'week_preset' | 'start_weekday' | 'end_weekday'> | null | undefined
): setting is Pick<SiteSalarySettingRow, 'week_preset' | 'start_weekday' | 'end_weekday'> {
  if (!setting) return false;
  return (
    validateSalaryWeekConfig({
      weekPreset: setting.week_preset,
      startWeekday: setting.start_weekday,
      endWeekday: setting.end_weekday,
    }) === null
  );
}

export type WeeklySalaryButtonStatus =
  | 'paying'
  | 'pay_salary'
  | 'salary_paid'
  | 'no_salary_due';

export interface WeeklySalaryButtonState {
  status: WeeklySalaryButtonStatus;
  label: string;
  disabled: boolean;
  loading: boolean;
}

/**
 * Derives the combined Weekly Salary action button state from recorded payments
 * and remaining salary calculations rather than transient local UI state.
 */
export function getWeeklySalaryButtonState(params: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  payableTotal: number;
  hasEligibleWorkGroups: boolean;
  paying: boolean;
}): WeeklySalaryButtonState {
  const { previouslyPaid, payableTotal, hasEligibleWorkGroups, paying } = params;

  if (paying) {
    return {
      status: 'paying',
      label: 'Pay Salary',
      disabled: true,
      loading: true,
    };
  }

  if (hasEligibleWorkGroups && payableTotal > 0) {
    return {
      status: 'pay_salary',
      label: 'Pay Salary',
      disabled: false,
      loading: false,
    };
  }

  if (previouslyPaid > 0 && payableTotal <= 0) {
    return {
      status: 'salary_paid',
      label: 'Salary Paid',
      disabled: true,
      loading: false,
    };
  }

  return {
    status: 'no_salary_due',
    label: 'No Salary Due',
    disabled: true,
    loading: false,
  };
}

export type WorkGroupOutcomeStatus =
  | 'unpaid'
  | 'partially_paid'
  | 'fully_paid'
  | 'covered_by_advances';

export interface WorkGroupCardDisplayState {
  status: WorkGroupOutcomeStatus;
  showAdvanceDeducted: boolean;
  outcomeLabel: 'Salary to Pay' | 'Salary Paid' | 'No Salary Due';
  outcomeAmount: number | null;
  showPartialPaidRow: boolean;
  showRemainingAdvanceRow: boolean;
}

/**
 * Derives the display rules for an individual Work-Group card so paid,
 * partially paid, advance-covered, and unpaid states never duplicate amounts.
 */
export function getWorkGroupCardDisplayState(group: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  netSalary: number;
  excessAdvance: number;
}): WorkGroupCardDisplayState {
  const showAdvanceDeducted = group.advancesDeducted > 0;
  const showRemainingAdvanceRow = group.excessAdvance > 0;

  if (group.previouslyPaid > 0 && group.netSalary <= 0) {
    return {
      status: 'fully_paid',
      showAdvanceDeducted,
      outcomeLabel: 'Salary Paid',
      outcomeAmount: group.previouslyPaid,
      showPartialPaidRow: false,
      showRemainingAdvanceRow,
    };
  }

  if (group.previouslyPaid > 0 && group.netSalary > 0) {
    return {
      status: 'partially_paid',
      showAdvanceDeducted,
      outcomeLabel: 'Salary to Pay',
      outcomeAmount: group.netSalary,
      showPartialPaidRow: true,
      showRemainingAdvanceRow,
    };
  }

  if (group.netSalary <= 0) {
    return {
      status: 'covered_by_advances',
      showAdvanceDeducted,
      outcomeLabel: 'No Salary Due',
      outcomeAmount: null,
      showPartialPaidRow: false,
      showRemainingAdvanceRow,
    };
  }

  return {
    status: 'unpaid',
    showAdvanceDeducted,
    outcomeLabel: 'Salary to Pay',
    outcomeAmount: group.netSalary,
    showPartialPaidRow: false,
    showRemainingAdvanceRow,
  };
}

export interface WeeklySummaryRowItem {
  key: 'total_wages' | 'advance_deducted' | 'salary_paid' | 'remaining_advance' | 'salary_to_pay';
  label: string;
  amount: number;
  tone: 'default' | 'error' | 'success' | 'warning' | 'primary';
  isNegative?: boolean;
}

/**
 * Builds the vertically aligned Weekly Salary Summary rows, omitting
 * zero-value optional rows and avoiding repeated amounts.
 */
export function getWeeklySummaryDisplayRows(summary: {
  grossWages: number;
  advancesDeducted: number;
  previouslyPaid: number;
  excessAdvance: number;
  netSalary: number;
}): WeeklySummaryRowItem[] {
  const rows: WeeklySummaryRowItem[] = [
    {
      key: 'total_wages',
      label: 'Total Wages',
      amount: summary.grossWages,
      tone: 'default',
    },
  ];

  if (summary.advancesDeducted > 0) {
    rows.push({
      key: 'advance_deducted',
      label: 'Advance Deducted',
      amount: summary.advancesDeducted,
      tone: 'error',
      isNegative: true,
    });
  }

  if (summary.previouslyPaid > 0) {
    rows.push({
      key: 'salary_paid',
      label: 'Salary Paid',
      amount: summary.previouslyPaid,
      tone: 'success',
    });
  }

  if (summary.excessAdvance > 0) {
    rows.push({
      key: 'remaining_advance',
      label: 'Remaining Advance',
      amount: summary.excessAdvance,
      tone: 'warning',
    });
  }

  if (summary.netSalary > 0) {
    rows.push({
      key: 'salary_to_pay',
      label: 'Salary to Pay',
      amount: summary.netSalary,
      tone: 'primary',
    });
  }

  return rows;
}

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
