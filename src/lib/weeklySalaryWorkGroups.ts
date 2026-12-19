import type { SiteLaborDailyRow } from '@/types/database';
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
} from '@/lib/laborShifts';
import { roundCurrency, sumCurrency } from '@/lib/finance';
import type {
  DailyCategoryBreakdownItem,
  DailyWageBreakdownItem,
  TradeFilter,
  WeekDayInfo,
  WorkGroupSummaryItem,
} from './weeklySalaryTypes';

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
          label: `${trade.label} (Fixed Amount)`,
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
