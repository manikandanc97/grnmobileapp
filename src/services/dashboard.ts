import { supabase } from '@/lib/supabase';
import { calculateRecordLaborCount } from '@/services/siteLabor';
import { fromPaise, toPaise } from '@/lib/finance';
import { mapExpenseToLedgerItem } from '@/lib/siteAccounts';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import { formatDatabaseError, getSitesWithCache } from './sites';
import { dataSync } from '@/lib/dataSync';
import { fetchAllSupabasePages, getWithShortTtl } from '@/lib/requestCache';
import { resolveUserId } from '@/lib/supabaseHelpers';
import { getRecentActivity } from './dashboardActivity';
import {
  type BudgetCoverageStatus,
  computeLifetimeBudgetOverview,
  computeSiteStatusCounts,
  type DashboardMetrics,
  type DashboardMetricsResult,
  type DashboardPeriod,
  getPeriodRange,
  type LifetimeBudgetOverview,
  normalizeBusinessDateStr,
  type SiteCostBreakdownItem,
  type SiteStatusCountItem,
} from '@/lib/dashboardCalculations';

export {
  type BudgetCoverageStatus,
  computeLifetimeBudgetOverview,
  computeSiteStatusCounts,
  type DashboardMetrics,
  type DashboardMetricsResult,
  type DashboardPeriod,
  getPeriodRange,
  getRecentActivity,
  type LifetimeBudgetOverview,
  normalizeBusinessDateStr,
  type SiteCostBreakdownItem,
  type SiteStatusCountItem,
};

export function normalizeCachedDashboardMetrics(metrics: DashboardMetrics): DashboardMetrics {
  const totalBudgetPaise = toPaise(metrics.totalBudget);
  const totalExpensePaise = toPaise(metrics.totalExpense);
  if (totalBudgetPaise <= 0 || metrics.remainingBudget !== null) {
    return metrics;
  }
  const resolvedBudget = fromPaise(totalBudgetPaise);
  const resolvedExpense = fromPaise(totalExpensePaise);
  return {
    ...metrics,
    remainingBudget: fromPaise(totalBudgetPaise - totalExpensePaise),
    utilizationPercent:
      metrics.utilizationPercent ??
      Math.round(((resolvedExpense / resolvedBudget) * 100) * 10) / 10,
    isOverBudget: totalExpensePaise > totalBudgetPaise,
  };
}

export async function getDashboardMetricsWithCache(
  userId?: string,
  period: DashboardPeriod = 'all',
  forceRefresh = false,
): Promise<DashboardMetricsResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `dashboard_metrics_v2_${period}`;
  if (forceRefresh && !networkStatus.getNetworkState().isConnected) {
    await networkStatus.refresh();
  }
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    return getWithShortTtl(
      currentUserId,
      cacheKey,
      8_000,
      async () => {
        try {
          const { startDate, endDate, todayStr } = getPeriodRange(period);

          const buildExpensesQuery = () => {
            let q = supabase
              .from('expenses')
              .select('id, site_id, owner_id, title, amount, category, expense_date, payment_status, entry_kind, entry_mode, quantity, unit, rate, vendor, linked_material_id, linked_expense_id, linked_cash_transaction_id, deleted_at')
              .is('deleted_at', null);
            if (currentUserId && typeof (q as any).eq === 'function') {
              q = (q as any).eq('owner_id', currentUserId);
            }
            if (startDate) q = q.gte('expense_date', startDate);
            if (endDate) q = q.lte('expense_date', endDate);
            if (typeof (q as any).order === 'function') q = (q as any).order('id', { ascending: true });
            return q;
          };

          const buildCashTransactionsQuery = () => {
            let q = supabase
              .from('site_cash_transactions')
              .select('id, site_id, owner_id, transaction_type, transaction_date, amount');
            if (typeof (q as any).eq === 'function') {
              q = (q as any).eq('transaction_type', 'OUTWARD');
              if (currentUserId) {
                q = (q as any).eq('owner_id', currentUserId);
              }
            }
            if (startDate) q = q.gte('transaction_date', startDate);
            if (endDate) q = q.lte('transaction_date', endDate);
            if (typeof (q as any).order === 'function') q = (q as any).order('id', { ascending: true });
            return q;
          };

          const DASHBOARD_LABOR_COLUMNS =
            'id, site_id, work_date, mason_count, men_helper_count, women_helper_count, painter_count, carpenter_count, plumber_count, electrician_count, bar_bender_count, welder_count, flooring_count, shift_counts, lump_sum_entries';

          const buildLaborQuery = () => {
            let q = supabase.from('site_labor_daily').select(DASHBOARD_LABOR_COLUMNS);
            if (currentUserId && typeof (q as any).eq === 'function') {
              q = (q as any).eq('owner_id', currentUserId);
            }
            if (startDate) q = q.gte('work_date', startDate);
            if (endDate) q = q.lte('work_date', endDate);
            if (typeof (q as any).order === 'function') {
              q = (q as any).order('work_date', { ascending: false }).order('id', { ascending: true });
            }
            return q;
          };

          const fetchDashboardSummaryRpc = async (): Promise<any[] | null> => {
            const rpcFn = (supabase as unknown as {
              rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
            }).rpc;
            if (typeof rpcFn !== 'function') {
              return null;
            }
            for (const rpcName of ['get_dashboard_summary_v2', 'get_dashboard_summary'] as const) {
              try {
                const { data, error } = await rpcFn.call(supabase, rpcName, {
                  p_start_date: startDate,
                  p_end_date: endDate,
                });
                if (!error && Array.isArray(data)) {
                  return data;
                }
              } catch {
                // Fall back to older RPC or raw table queries
              }
            }
            return null;
          };

          const fetchDashboardLaborSummaryRpc = async (): Promise<{
            totalWorkerDays: number;
            todayActiveLabor: number;
          } | null> => {
            const rpcFn = (supabase as unknown as {
              rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
            }).rpc;
            if (typeof rpcFn !== 'function') {
              return null;
            }
            try {
              const { data, error } = await rpcFn.call(supabase, 'get_dashboard_labor_summary', {
                p_start_date: startDate,
                p_end_date: endDate,
                p_today_date: todayStr,
              });
              if (error || !Array.isArray(data)) {
                return null;
              }
              const row = data[0] as {
                total_worker_days?: number | string;
                today_active_labor?: number | string;
              } | undefined;
              return {
                totalWorkerDays: Number(row?.total_worker_days || 0),
                todayActiveLabor: Number(row?.today_active_labor || 0),
              };
            } catch {
              return null;
            }
          };

          const [sitesResult, rpcSummaryRows, rpcLaborSummary] = await Promise.all([
            typeof getSitesWithCache === 'function'
              ? getSitesWithCache(currentUserId, forceRefresh)
              : fetchAllSupabasePages<any>(() => {
                  let q = supabase.from('sites').select('id, name, status').is('deleted_at', null);
                  if (typeof (q as any).order === 'function') q = (q as any).order('id', { ascending: true });
                  return q;
                }).then((rows) => ({ data: rows, isCached: false, cachedAt: null })),
            fetchDashboardSummaryRpc(),
            fetchDashboardLaborSummaryRpc(),
          ]);

          const laborRows =
            rpcLaborSummary === null ? await fetchAllSupabasePages<any>(buildLaborQuery) : [];
          const laborResult = { data: laborRows };

          const sitesList = sitesResult.data || [];
          const totalProjects = sitesList.length;
          const activeSites = sitesList.filter(
            (s) => s.status !== 'Completed' && s.status !== 'On Hold',
          ).length;

          const siteMap = new Map<string, SiteCostBreakdownItem>();
          sitesList.forEach((s) => {
            siteMap.set(s.id, {
              siteId: s.id,
              siteName: s.name,
              laborCost: 0,
              materialCost: 0,
              expenseCost: 0,
              totalCost: 0,
            });
          });

          let expensesPaise = 0;
          let materialPaise = 0;
          let laborPaise = 0;

          if (rpcSummaryRows !== null) {
            for (const row of rpcSummaryRows) {
              const entry = siteMap.get(String(row.site_id));
              if (!entry) continue;
              const matP = toPaise(Number(row.material_cost || 0));
              const expP = toPaise(Number(row.expense_cost || 0));
              const labP = toPaise(Number(row.labor_cost || 0));
              const totP = matP + expP + labP;

              entry.materialCost = fromPaise(toPaise(entry.materialCost) + matP);
              entry.expenseCost = fromPaise(toPaise(entry.expenseCost) + expP);
              entry.laborCost = fromPaise(toPaise(entry.laborCost) + labP);
              entry.totalCost = fromPaise(toPaise(entry.totalCost) + totP);

              materialPaise += matP;
              expensesPaise += expP;
              laborPaise += labP;
            }
          } else {
            const [expensesRows, cashTxRows] = await Promise.all([
              fetchAllSupabasePages<any>(buildExpensesQuery),
              fetchAllSupabasePages<any>(buildCashTransactionsQuery),
            ]);
            for (const item of expensesRows || []) {
              if (item.deleted_at) continue;
              if (currentUserId && item.owner_id && item.owner_id !== currentUserId) continue;
              const entry = siteMap.get(item.site_id);
              if (!entry) continue;
              const ledgerItem = mapExpenseToLedgerItem(item);
              if (ledgerItem.cashImpact !== 'out' || ledgerItem.cashAmount <= 0) continue;
              const amtPaise = toPaise(ledgerItem.cashAmount);
              if (
                ledgerItem.entryKind === 'material_purchase' ||
                ledgerItem.entryKind === 'supplier_payment'
              ) {
                entry.materialCost = fromPaise(toPaise(entry.materialCost) + amtPaise);
                materialPaise += amtPaise;
              } else if (
                ledgerItem.entryKind === 'labour_advance' ||
                ledgerItem.entryKind === 'labour_settlement'
              ) {
                entry.laborCost = fromPaise(toPaise(entry.laborCost) + amtPaise);
                laborPaise += amtPaise;
              } else {
                entry.expenseCost = fromPaise(toPaise(entry.expenseCost) + amtPaise);
                expensesPaise += amtPaise;
              }
              entry.totalCost = fromPaise(toPaise(entry.totalCost) + amtPaise);
            }
            for (const tx of cashTxRows || []) {
              if (tx.transaction_type !== 'OUTWARD') continue;
              if (currentUserId && tx.owner_id && tx.owner_id !== currentUserId) continue;
              const entry = siteMap.get(tx.site_id);
              if (!entry) continue;
              const amtPaise = toPaise(Number(tx.amount || 0));
              if (amtPaise <= 0) continue;
              entry.expenseCost = fromPaise(toPaise(entry.expenseCost) + amtPaise);
              entry.totalCost = fromPaise(toPaise(entry.totalCost) + amtPaise);
              expensesPaise += amtPaise;
            }
          }
          const expensesCost = fromPaise(expensesPaise);
          const materialCost = fromPaise(materialPaise);

          let laborWorkerDays = 0;
          let totalActiveLabor = 0;
          if (rpcLaborSummary !== null) {
            laborWorkerDays = rpcLaborSummary.totalWorkerDays;
            totalActiveLabor = rpcLaborSummary.todayActiveLabor;
          } else {
            for (const item of laborResult.data || []) {
              const entry = siteMap.get(item.site_id);
              if (!entry) continue;
              const count = calculateRecordLaborCount(item);
              laborWorkerDays += count;
              if (item.work_date === todayStr) {
                totalActiveLabor += count;
              }
            }
          }
          const laborCost = fromPaise(laborPaise);

          const siteBreakdown = Array.from(siteMap.values())
            .filter((item) => item.totalCost > 0)
            .sort((a, b) => b.totalCost - a.totalCost);

          const totalExpense = fromPaise(expensesPaise + materialPaise + laborPaise);
          const budgetOverview = computeLifetimeBudgetOverview(sitesList, totalExpense);
          const statusCounts = computeSiteStatusCounts(sitesList);

          const metrics: DashboardMetrics = {
            period,
            activeSites,
            totalProjects,
            totalActiveLabor,
            laborWorkerDays,
            laborCost,
            materialCost,
            thisMonthExpenses: expensesCost,
            siteBreakdown,
            ...budgetOverview,
            statusCounts,
          };

          if (currentUserId) {
            await offlineStorage.set(currentUserId, cacheKey, metrics);
          }

          networkStatus.confirmSupabaseReachable?.();
          return { data: metrics, isCached: false, cachedAt: null };
        } catch (err) {
          if (__DEV__) {
            console.warn('[dashboard] Remote metrics fetch failed, trying cache:', err);
          }
          if (currentUserId) {
            const cached = await offlineStorage.get<DashboardMetrics>(currentUserId, cacheKey);
            if (cached && cached.data) {
              return { data: normalizeCachedDashboardMetrics(cached.data), isCached: true, cachedAt: cached.cachedAt };
            }
          }
          throw new Error(formatDatabaseError(err, 'Failed to fetch dashboard metrics.'));
        }
      },
      forceRefresh || dataSync.isStale('dashboard'),
    );
  }

  // Offline
  if (currentUserId) {
    const cached = await offlineStorage.get<DashboardMetrics>(currentUserId, cacheKey);
    if (cached && cached.data) {
      return { data: normalizeCachedDashboardMetrics(cached.data), isCached: true, cachedAt: cached.cachedAt };
    }
  }

  throw new Error('Unable to connect. No cached dashboard metrics available.');
}

export async function getDashboardMetrics(
  userId?: string,
  period: DashboardPeriod = 'all',
): Promise<DashboardMetrics> {
  const res = await getDashboardMetricsWithCache(userId, period);
  return res.data;
}
