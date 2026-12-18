import type {
  ExpenseRow,
  SiteLaborDailyRow,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import { ALL_LABOR_TRADES } from '@/lib/laborShifts';
import { fromPaise, toPaise } from '@/lib/finance';
import { normalizeExpenseDateStr } from '@/lib/dateUtils';
import { getWeeksForMonth, validateSalaryWeekConfig } from './weeklySalaryCalendar';
import { computeWeeklyWorkBreakdown } from './weeklySalaryWorkGroups';
import type {
  AdvanceDeductionItem,
  AdvanceDeductionSummary,
  SalaryWeekConfig,
  TradeFilter,
  WorkGroupDeductionSummary,
  WorkGroupSummaryItem,
} from './weeklySalaryTypes';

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

          // Skip weeks already covered by a legacy whole-week ('all') settlement
          const legacyAllSettled = relevantSettlements.some(
            (s) =>
              s.site_id === siteId &&
              s.week_start === w.weekStartYmd &&
              s.week_end === w.weekEndYmd &&
              s.work_group === 'all',
          );
          if (legacyAllSettled) continue;

          const hasLaborInWeek = w.dates.some((d) => recordByDate.has(d.ymd));
          if (!hasLaborInWeek) continue;

          const wSettlementAlloc = getSameWeekSettlementAllocations(
            relevantSettlements,
            siteId,
            w.weekStartYmd,
            w.weekEndYmd,
          );
          const wBreakdown = computeWeeklyWorkBreakdown(w.dates, recordByDate, 0);
          const simResult = allocateAdvancesForWorkGroups({
            workGroups: wBreakdown.workGroups,
            eligibleAdvances,
            consumedPaiseMap,
            weekEnd: w.weekEndYmd,
            selectedWorkGroup: 'all',
            alreadyPaidByGroupPaise: wSettlementAlloc.paidByGroupPaise,
            alreadyAdvByGroupPaise: wSettlementAlloc.advByGroupPaise,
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
