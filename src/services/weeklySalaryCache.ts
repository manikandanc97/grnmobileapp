import {
  ExpenseRow,
  SalaryWeekPreset,
  SiteLaborDailyRow,
  SiteSalarySettingRow,
  WeeklyLabourSettlementRow,
} from '@/types/database';
import {
  WorkGroupSummaryItem,
  formatSalaryPeriodLabel,
  formatWorkGroupListDisplay,
  resolveWorkGroupDisplayName,
} from '@/lib/weeklySalaryCalculations';
import { dataSync } from '@/lib/dataSync';
import { bumpMutationEpoch, getMutationEpoch, invalidateRequestCache } from '@/lib/requestCache';
import { offlineStorage } from './offlineStorage';
import { upsertExpenseInOfflineCaches, type ExpenseWithSite } from './expenses';

export interface WeeklySalaryViewSnapshot {
  userId: string;
  siteId: string;
  weekStart: string;
  weekEnd: string;
  weekPreset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
  mutationEpoch: number;
  setting: SiteSalarySettingRow | null;
  records: SiteLaborDailyRow[];
  expenses: ExpenseRow[];
  settlements: WeeklyLabourSettlementRow[];
  cachedAt: string;
}

export function buildWeeklySalaryCacheKey(params: {
  userId: string;
  siteId: string;
  weekStart: string;
  weekEnd: string;
  weekPreset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
}): string {
  const safeUser = (params.userId || '').trim() || 'anonymous';
  const safeSite = (params.siteId || '').trim();
  const safeStart = (params.weekStart || 'none').trim();
  const safeEnd = (params.weekEnd || 'none').trim();
  return `weekly_salary_view_${safeUser}_${safeSite}_${safeStart}_${safeEnd}_${params.weekPreset}_${params.startWeekday}_${params.endWeekday}`;
}

export function getWeeklySalarySnapshot(params: {
  userId: string;
  siteId: string;
  weekStart: string;
  weekEnd: string;
  weekPreset: SalaryWeekPreset;
  startWeekday: number;
  endWeekday: number;
}): WeeklySalaryViewSnapshot | null {
  if (!params.userId || !params.siteId || !params.weekStart || !params.weekEnd) return null;
  const key = buildWeeklySalaryCacheKey(params);
  const mem = offlineStorage.getMemory<WeeklySalaryViewSnapshot>(params.userId, key);
  const data = mem?.data;
  if (!data) return null;
  const currentEpoch = getMutationEpoch(params.userId, `weekly_salary_${params.siteId}`);
  if (
    mem.ownerId !== params.userId ||
    data.userId !== params.userId ||
    data.siteId !== params.siteId ||
    data.weekStart !== params.weekStart ||
    data.weekEnd !== params.weekEnd ||
    data.weekPreset !== params.weekPreset ||
    data.startWeekday !== params.startWeekday ||
    data.endWeekday !== params.endWeekday ||
    data.mutationEpoch !== currentEpoch
  ) {
    return null;
  }
  return data;
}

export function setWeeklySalarySnapshot(
  snapshot: Omit<WeeklySalaryViewSnapshot, 'mutationEpoch'>,
): void {
  if (!snapshot.userId || !snapshot.siteId || !snapshot.weekStart || !snapshot.weekEnd) return;
  const key = buildWeeklySalaryCacheKey(snapshot);
  const currentEpoch = getMutationEpoch(snapshot.userId, `weekly_salary_${snapshot.siteId}`);
  void offlineStorage.set(snapshot.userId, key, {
    ...snapshot,
    mutationEpoch: currentEpoch,
  });
}

export function invalidateWeeklySalaryViewCaches(userId: string, siteId: string): void {
  if (!userId || !siteId) return;
  bumpMutationEpoch(userId, `weekly_salary_${siteId}`);
  invalidateRequestCache(`weekly_salary_view_${userId}_${siteId}_`, userId);
  invalidateRequestCache(`weekly_settlements_ttl_${siteId}`, userId);
  invalidateRequestCache(`site_labor_history_${siteId}`, userId);
  invalidateRequestCache(`expenses_labour_advances_${siteId}`, userId);
  invalidateRequestCache(`salary_setting_${siteId}`, userId);
}

export function formatBatchVendorLabel(
  breakdown: readonly WorkGroupSummaryItem[],
  wg: string,
  wStart: string,
  wEnd: string,
): string {
  const labels = breakdown
    .filter(
      (item) =>
        item &&
        typeof item.label === 'string' &&
        ((item.salaryPayment ?? item.amount ?? 0) > 0 || (item.advancesDeducted ?? 0) > 0),
    )
    .map((item) => resolveWorkGroupDisplayName(item.label || item.key))
    .filter(Boolean);
  const weekStr = formatSalaryPeriodLabel(wStart, wEnd);
  if (labels.length > 0) {
    return `${formatWorkGroupListDisplay(labels)} · ${weekStr}`;
  }
  return wg === 'all'
    ? `Weekly Labour · ${weekStr}`
    : `${formatWorkGroupListDisplay(wg) || 'Weekly Labour'} · ${weekStr}`;
}

export function buildSettlementExpenseRow(params: {
  expenseId: string;
  userId: string;
  siteId: string;
  siteName?: string;
  netPaid: number;
  settlementDate: string;
  paymentMethod?: string | null;
  notes?: string | null;
  weekStart: string;
  weekEnd: string;
  workGroup: string;
  workBreakdown: readonly WorkGroupSummaryItem[];
  createdAt: string;
  updatedAt: string;
}): ExpenseWithSite {
  return {
    id: params.expenseId,
    owner_id: params.userId,
    site_id: params.siteId,
    title: 'Weekly Salary',
    amount: params.netPaid,
    category: 'Labor',
    expense_date: params.settlementDate,
    vendor: formatBatchVendorLabel(
      params.workBreakdown,
      params.workGroup,
      params.weekStart,
      params.weekEnd,
    ),
    payment_method: params.paymentMethod || 'Cash',
    payment_status: 'Paid',
    reference: null,
    notes: params.notes ?? null,
    entry_kind: 'labour_settlement',
    entry_mode: 'lump_sum',
    quantity: null,
    unit: null,
    rate: null,
    linked_material_id: null,
    linked_expense_id: null,
    linked_cash_transaction_id: null,
    created_at: params.createdAt,
    updated_at: params.updatedAt,
    deleted_at: null,
    sites: { name: params.siteName || 'Site' },
  };
}

export async function reconcileRecordedSettlementCaches(params: {
  userId: string;
  siteId: string;
  saved: WeeklyLabourSettlementRow;
  siteName?: string;
  workBreakdown?: readonly WorkGroupSummaryItem[];
  excludeSettlementId?: string;
}): Promise<void> {
  const { userId, siteId, saved, siteName, workBreakdown, excludeSettlementId } = params;
  if (!userId) return;

  const cacheKey = `weekly_settlements_${siteId}`;
  const prev = await offlineStorage.get<WeeklyLabourSettlementRow[]>(userId, cacheKey);
  const prevList = Array.isArray(prev?.data) ? prev.data : [];
  const nextList = [
    saved,
    ...prevList.filter((s) => s.id !== saved.id && s.id !== excludeSettlementId),
  ];
  await offlineStorage.set(userId, cacheKey, nextList);
  invalidateWeeklySalaryViewCaches(userId, siteId);

  if (saved.net_paid > 0 && saved.expense_id) {
    bumpMutationEpoch(userId, 'expenses');
    const breakdown =
      workBreakdown ??
      (Array.isArray(saved.work_breakdown)
        ? (saved.work_breakdown as unknown as WorkGroupSummaryItem[])
        : []);
    const expRow = buildSettlementExpenseRow({
      expenseId: saved.expense_id,
      userId,
      siteId: saved.site_id,
      siteName,
      netPaid: saved.net_paid,
      settlementDate: saved.settlement_date,
      paymentMethod: saved.payment_method,
      notes: saved.notes,
      weekStart: saved.week_start,
      weekEnd: saved.week_end,
      workGroup: saved.work_group,
      workBreakdown: breakdown,
      createdAt: saved.created_at,
      updatedAt: saved.updated_at,
    });
    await upsertExpenseInOfflineCaches(userId, expRow);
    invalidateRequestCache('expenses_', userId);
    invalidateRequestCache('dashboard_', userId);
    dataSync.notify({ entity: 'expenses', action: 'create', payload: expRow });
  }
  dataSync.notify({ entity: 'site_labor', action: 'update', payload: saved });
}

export async function reconcileReversedSettlementCaches(params: {
  userId: string;
  siteId: string;
  settlementId: string;
  expenseId?: string | null;
}): Promise<void> {
  const { userId, siteId, settlementId, expenseId } = params;
  const cacheKey = `weekly_settlements_${siteId}`;
  const prev = await offlineStorage.get<WeeklyLabourSettlementRow[]>(userId, cacheKey);
  const prevList = Array.isArray(prev?.data) ? prev.data : [];
  await offlineStorage.set(
    userId,
    cacheKey,
    prevList.filter((s) => s.id !== settlementId),
  );
  invalidateWeeklySalaryViewCaches(userId, siteId);

  if (expenseId) {
    bumpMutationEpoch(userId, 'expenses');
    const allCached = await offlineStorage.get<ExpenseWithSite[]>(userId, 'expenses_all');
    if (Array.isArray(allCached?.data)) {
      await offlineStorage.set(
        userId,
        'expenses_all',
        allCached.data.filter((e) => e.id !== expenseId),
      );
    }
    const siteCached = await offlineStorage.get<ExpenseWithSite[]>(userId, `expenses_${siteId}`);
    if (Array.isArray(siteCached?.data)) {
      await offlineStorage.set(
        userId,
        `expenses_${siteId}`,
        siteCached.data.filter((e) => e.id !== expenseId),
      );
    }
    await offlineStorage.remove(userId, `expense_${expenseId}`);
    invalidateRequestCache('expenses_', userId);
    invalidateRequestCache('dashboard_', userId);
    dataSync.notify({ entity: 'expenses', action: 'delete', payload: { id: expenseId } });
  }

  dataSync.notify({ entity: 'site_labor', action: 'invalidate' });
}
