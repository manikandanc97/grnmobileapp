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
} from '@/lib/laborShifts';
import { formatCurrency, fromPaise, roundCurrency, sumCurrency, toPaise } from '@/lib/finance';
import { formatLocalDateStr, normalizeExpenseDateStr } from '@/lib/dateUtils';
import { escapeHtml } from '@/lib/exportUtils';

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

export interface AdvanceDeductionSummary {
  grossWages: number;
  advancesDeducted: number;
  netSalary: number;
  excessAdvance: number;
  deductions: AdvanceDeductionItem[];
  availableAdvances: AdvanceDeductionItem[];
}

export function getPresetWeekConfig(preset: SalaryWeekPreset, customStart = 1, customEnd = 6): SalaryWeekConfig {
  if (preset === 'sunday_saturday') {
    return { weekPreset: 'sunday_saturday', startWeekday: 0, endWeekday: 6 };
  }
  if (preset === 'monday_saturday') {
    return { weekPreset: 'monday_saturday', startWeekday: 1, endWeekday: 6 };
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
  if (!['sunday_saturday', 'monday_saturday', 'custom'].includes(config.weekPreset)) {
    return 'Select a valid weekly salary cycle.';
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

export function computeWeeklyAdvanceDeductions(params: {
  siteId: string;
  weekEnd: string;
  expenses: readonly ExpenseRow[];
  priorSettlements: readonly WeeklyLabourSettlementRow[];
  workGroups: readonly WorkGroupSummaryItem[];
  selectedWorkGroup?: TradeFilter;
}): AdvanceDeductionSummary {
  const {
    siteId,
    weekEnd,
    expenses,
    priorSettlements,
    workGroups,
    selectedWorkGroup = 'all',
  } = params;

  const alreadyDeductedMap = getSettledAdvanceDeductionsMap(priorSettlements, siteId);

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

  const remainingWagesByGroupPaise = new Map<string, number>();
  for (const wg of workGroups) {
    if (selectedWorkGroup !== 'all' && wg.key !== selectedWorkGroup) continue;
    remainingWagesByGroupPaise.set(wg.key, toPaise(wg.amount));
  }

  const grossWagesPaise = Array.from(remainingWagesByGroupPaise.values()).reduce((s, v) => s + v, 0);

  const workingItems: {
    expense: ExpenseRow;
    date: string;
    workGroup: string;
    originalPaise: number;
    prevDeductedPaise: number;
    availablePaise: number;
    deductedPaise: number;
  }[] = [];

  for (const exp of eligibleAdvances) {
    const originalPaise = toPaise(exp.amount);
    const prevDeductedPaise = alreadyDeductedMap.get(exp.id) ?? 0;
    const availablePaise = Math.max(0, originalPaise - prevDeductedPaise);
    if (availablePaise <= 0) continue;

    const workGroup = matchAdvanceWorkGroup(exp, workGroups);
    if (selectedWorkGroup !== 'all' && workGroup !== selectedWorkGroup && workGroup !== 'general') {
      continue;
    }

    workingItems.push({
      expense: exp,
      date: normalizeExpenseDateStr(exp.expense_date) || exp.expense_date,
      workGroup,
      originalPaise,
      prevDeductedPaise,
      availablePaise,
      deductedPaise: 0,
    });
  }

  // Pass 1: Match work-group-specific advances to their work group's wages
  for (const item of workingItems) {
    if (item.workGroup === 'general') continue;
    const groupRemaining = remainingWagesByGroupPaise.get(item.workGroup) ?? 0;
    if (groupRemaining <= 0) continue;
    const deduct = Math.min(item.availablePaise, groupRemaining);
    item.deductedPaise += deduct;
    remainingWagesByGroupPaise.set(item.workGroup, groupRemaining - deduct);
  }

  // Pass 2: Match general (site-wide) advances against any remaining wages
  let remainingTotalPaise = Array.from(remainingWagesByGroupPaise.values()).reduce((s, v) => s + v, 0);
  for (const item of workingItems) {
    if (item.workGroup !== 'general') continue;
    if (remainingTotalPaise <= 0) break;
    const unapplied = item.availablePaise - item.deductedPaise;
    if (unapplied <= 0) continue;
    const deduct = Math.min(unapplied, remainingTotalPaise);
    item.deductedPaise += deduct;
    remainingTotalPaise -= deduct;
  }

  let totalDeductedPaise = 0;
  let totalAvailablePaise = 0;

  const availableAdvances: AdvanceDeductionItem[] = workingItems.map((item) => {
    totalDeductedPaise += item.deductedPaise;
    totalAvailablePaise += item.availablePaise;
    return {
      expenseId: item.expense.id,
      date: item.date,
      description: item.expense.title,
      vendor: item.expense.vendor ?? null,
      workGroup: item.workGroup,
      originalAmount: fromPaise(item.originalPaise),
      previouslyDeducted: fromPaise(item.prevDeductedPaise),
      availableAmount: fromPaise(item.availablePaise),
      deductedAmount: fromPaise(item.deductedPaise),
      remainingAfter: fromPaise(item.availablePaise - item.deductedPaise),
    };
  });

  const deductions = availableAdvances.filter((d) => d.deductedAmount > 0);
  const netSalaryPaise = Math.max(0, grossWagesPaise - totalDeductedPaise);
  const excessAdvancePaise = Math.max(0, totalAvailablePaise - totalDeductedPaise);

  return {
    grossWages: fromPaise(grossWagesPaise),
    advancesDeducted: fromPaise(totalDeductedPaise),
    netSalary: fromPaise(netSalaryPaise),
    excessAdvance: fromPaise(excessAdvancePaise),
    deductions,
    availableAdvances,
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

  const customHtml = filteredCustom
    .map(
      (c) => `<tr>
        <td>${escapeHtml(c.label)}</td>
        <td style="text-align:right;">${c.persons}</td>
        <td style="text-align:right;">${c.shifts}</td>
        <td style="text-align:right;">${c.daysWorked}</td>
        <td style="text-align:right;font-weight:bold;">${escapeHtml(formatCurrency(c.amount))}</td>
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
          .summary { background: #E7F0F2; padding: 12px; border-radius: 6px; font-weight: bold; font-size: 15px; color: #0F5D71; }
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
        ${filteredCustom.length > 0 ? `
        <h3>Custom Works</h3>
        <table>
          <thead><tr><th>Work</th><th>Persons</th><th>Shifts</th><th>Days</th><th>Amount</th></tr></thead>
          <tbody>${customHtml}</tbody>
        </table>` : ''}
        <div class="summary">
          Gross Wages: ${escapeHtml(formatCurrency(grandTotalCost))} |
          Advances Deducted: ${escapeHtml(formatCurrency(advancesDeducted))} |
          Net Salary: ${escapeHtml(formatCurrency(netSalary))}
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
