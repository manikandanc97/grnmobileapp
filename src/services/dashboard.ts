import { supabase } from '@/lib/supabase';
import { ActivityItem } from '@/types/dashboard';
import { calculateRecordLaborCount } from '@/services/siteLabor';
import { fromPaise, toPaise } from '@/lib/finance';
import { mapExpenseToLedgerItem } from '@/lib/siteAccounts';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import { formatDatabaseError, getSitesWithCache, parseBudgetInput } from './sites';
import { normalizeSiteStatus } from '@/lib/siteStatus';
import { dataSync } from '@/lib/dataSync';
import { fetchAllSupabasePages, getWithShortTtl } from '@/lib/requestCache';

export type DashboardPeriod = 'today' | 'week' | 'month' | 'all';

export type BudgetCoverageStatus = 'none' | 'partial' | 'complete';

export interface SiteStatusCountItem {
  status: string;
  count: number;
}

export interface LifetimeBudgetOverview {
  totalBudget: number;
  totalExpense: number;
  remainingBudget: number | null;
  utilizationPercent: number | null;
  isOverBudget: boolean;
  budgetCoverage: BudgetCoverageStatus;
  sitesWithBudgetCount: number;
  missingBudgetCount: number;
  zeroBudgetCount: number;
}

export interface SiteCostBreakdownItem {
  siteId: string;
  siteName: string;
  laborCost: number;
  materialCost: number;
  expenseCost: number;
  totalCost: number;
}

export interface DashboardMetrics {
  period: DashboardPeriod;
  activeSites: number;
  totalProjects: number;
  totalActiveLabor: number; // Headcount (today or latest)
  laborWorkerDays: number;  // Sum of worker-days in period
  laborCost: number;        // Total labour cost in period
  materialCost: number;     // Total material purchase cost in period
  thisMonthExpenses: number; // Other expenses in period
  siteBreakdown: SiteCostBreakdownItem[];
  totalBudget: number;
  totalExpense: number;
  remainingBudget: number | null;
  utilizationPercent: number | null;
  isOverBudget: boolean;
  budgetCoverage: BudgetCoverageStatus;
  sitesWithBudgetCount: number;
  missingBudgetCount: number;
  zeroBudgetCount: number;
  statusCounts: SiteStatusCountItem[];
}

async function resolveUserId(userId?: string): Promise<string> {
  try {
    const { data } = await supabase.auth.getSession();
    const sessionUserId = data.session?.user?.id || '';
    if (userId && sessionUserId && userId !== sessionUserId) {
      return '';
    }
    return sessionUserId || userId || '';
  } catch {
    return '';
  }
}

export interface DashboardMetricsResult {
  data: DashboardMetrics;
  isCached: boolean;
  cachedAt: string | null;
}

function isValidCalendarDateIst(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function getTodayIstString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function normalizeBusinessDateStr(dateStr?: string | null): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const exactMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (exactMatch) {
    const year = parseInt(exactMatch[1], 10);
    const month = parseInt(exactMatch[2], 10);
    const day = parseInt(exactMatch[3], 10);
    return isValidCalendarDateIst(year, month, day) ? `${exactMatch[1]}-${exactMatch[2]}-${exactMatch[3]}` : null;
  }
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
}

export function getPeriodRange(period: DashboardPeriod): { startDate: string | null; endDate: string | null; todayStr: string } {
  const todayStr = getTodayIstString();
  const [y, m, d] = todayStr.split('-').map(Number);

  if (period === 'today') {
    return { startDate: todayStr, endDate: todayStr, todayStr };
  }
  if (period === 'week') {
    const istMiddayUtc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const dayOfWeek = istMiddayUtc.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    istMiddayUtc.setUTCDate(istMiddayUtc.getUTCDate() - diffToMon);
    const startStr = `${istMiddayUtc.getUTCFullYear()}-${String(istMiddayUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(istMiddayUtc.getUTCDate()).padStart(2, '0')}`;
    return { startDate: startStr, endDate: todayStr, todayStr };
  }
  if (period === 'month') {
    return { startDate: `${y}-${String(m).padStart(2, '0')}-01`, endDate: todayStr, todayStr };
  }
  return { startDate: null, endDate: null, todayStr };
}

const STATUS_DISPLAY_ORDER: Record<string, number> = {
  'In Progress': 1,
  Completed: 2,
  'On Hold': 3,
};

function resolveNumericBudget(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? fromPaise(toPaise(raw)) : null;
  }
  if (typeof raw === 'string') {
    return parseBudgetInput(raw);
  }
  return null;
}

export function computeLifetimeBudgetOverview(
  sites: readonly { budget?: number | string | null; deleted_at?: string | null }[],
  totalExpense: number,
): LifetimeBudgetOverview {
  const accessibleSites = sites.filter((s) => !s.deleted_at);
  let totalBudgetPaise = 0;
  let sitesWithBudgetCount = 0;
  let missingBudgetCount = 0;
  let zeroBudgetCount = 0;

  for (const site of accessibleSites) {
    const budget = resolveNumericBudget(site.budget);
    if (budget === null) {
      missingBudgetCount += 1;
      continue;
    }
    if (budget === 0) {
      zeroBudgetCount += 1;
      continue;
    }
    sitesWithBudgetCount += 1;
    totalBudgetPaise += toPaise(budget);
  }

  const totalBudget = fromPaise(totalBudgetPaise);
  const expensePaise = toPaise(totalExpense);
  const resolvedExpense = fromPaise(expensePaise);

  let budgetCoverage: BudgetCoverageStatus = 'none';
  if (accessibleSites.length > 0 && sitesWithBudgetCount === accessibleSites.length) {
    budgetCoverage = 'complete';
  } else if (sitesWithBudgetCount > 0) {
    budgetCoverage = 'partial';
  }

  // Do not present incomplete or missing budget coverage as an accurate remaining balance
  const hasCompleteBudget = budgetCoverage === 'complete' && totalBudgetPaise > 0;
  const remainingBudget = hasCompleteBudget
    ? fromPaise(totalBudgetPaise - expensePaise)
    : null;
  const utilizationPercent =
    totalBudget > 0
      ? Math.round(((resolvedExpense / totalBudget) * 100) * 10) / 10
      : null;
  const isOverBudget = totalBudget > 0 && resolvedExpense > totalBudget;

  return {
    totalBudget,
    totalExpense: resolvedExpense,
    remainingBudget,
    utilizationPercent,
    isOverBudget,
    budgetCoverage,
    sitesWithBudgetCount,
    missingBudgetCount,
    zeroBudgetCount,
  };
}

export function computeSiteStatusCounts(
  sites: readonly { status?: string | null; deleted_at?: string | null }[],
): SiteStatusCountItem[] {
  const counts = new Map<string, number>();
  for (const site of sites) {
    if (site.deleted_at) continue;
    const status = normalizeSiteStatus(site.status);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => {
      const orderA = STATUS_DISPLAY_ORDER[a.status] ?? 99;
      const orderB = STATUS_DISPLAY_ORDER[b.status] ?? 99;
      if (orderA !== orderB) return orderA - orderB;
      if (b.count !== a.count) return b.count - a.count;
      return a.status.localeCompare(b.status);
    });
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
            const rpcFn = (supabase as unknown as { rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> }).rpc;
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
            const rpcFn = (supabase as unknown as { rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> }).rpc;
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
              const row = data[0] as { total_worker_days?: number | string; today_active_labor?: number | string } | undefined;
              return {
                totalWorkerDays: Number(row?.total_worker_days || 0),
                todayActiveLabor: Number(row?.today_active_labor || 0),
              };
            } catch {
              return null;
            }
          };

          const [
            sitesResult,
            rpcSummaryRows,
            rpcLaborSummary,
          ] = await Promise.all([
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

          const laborRows = rpcLaborSummary === null
            ? await fetchAllSupabasePages<any>(buildLaborQuery)
            : [];
          const laborResult = { data: laborRows };

          const sitesList = sitesResult.data || [];
          const totalProjects = sitesList.length;
          const activeSites = sitesList.filter((s) => s.status !== 'Completed' && s.status !== 'On Hold').length;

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
              return { data: cached.data, isCached: true, cachedAt: cached.cachedAt };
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
      return { data: cached.data, isCached: true, cachedAt: cached.cachedAt };
    }
  }

  throw new Error('Unable to connect. No cached dashboard metrics available.');
}

export async function getDashboardMetrics(userId?: string, period: DashboardPeriod = 'all'): Promise<DashboardMetrics> {
  const res = await getDashboardMetricsWithCache(userId, period);
  return res.data;
}

export async function getRecentActivity(userId?: string): Promise<ActivityItem[]> {
  const currentUserId = await resolveUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    try {
      const RECENT_LABOR_COLUMNS =
        'id, site_id, work_date, updated_at, mason_count, men_helper_count, women_helper_count, painter_count, carpenter_count, plumber_count, electrician_count, bar_bender_count, welder_count, flooring_count, shift_counts, lump_sum_entries';

      const [
        materialsResult,
        expensesResult,
        laborResult,
      ] = await Promise.all([
        supabase.from('materials').select('id, name, created_at, sites!inner(name, deleted_at)').is('deleted_at', null).is('sites.deleted_at', null).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(3),
        supabase.from('expenses').select('id, title, created_at, sites!inner(name, deleted_at)').is('deleted_at', null).is('sites.deleted_at', null).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(3),
        supabase.from('site_labor_daily').select(`${RECENT_LABOR_COLUMNS}, sites!inner(name, deleted_at)`).is('sites.deleted_at', null).order('updated_at', { ascending: false }).order('id', { ascending: false }).limit(3),
      ]);

      const activities: ActivityItem[] = [];

      if (materialsResult.data) {
        materialsResult.data.forEach((m) => {
          activities.push({
            id: `mat-${m.id}`,
            title: `Material added: ${m.name}`,
            siteName: (m.sites as any)?.name || 'Unknown Site',
            timestamp: m.created_at,
            type: 'material',
          });
        });
      }

      if (expensesResult.data) {
        expensesResult.data.forEach((e) => {
          activities.push({
            id: `exp-${e.id}`,
            title: `Expense logged: ${e.title}`,
            siteName: (e.sites as any)?.name || 'Unknown Site',
            timestamp: e.created_at,
            type: 'progress',
          });
        });
      }

      if (laborResult.data) {
        laborResult.data.forEach((l) => {
          const totalWorkers = calculateRecordLaborCount(l);
          activities.push({
            id: `lab-${l.id}`,
            title: `${totalWorkers} Workers present`,
            siteName: (l.sites as any)?.name || 'Unknown Site',
            timestamp: l.updated_at,
            type: 'labor',
          });
        });
      }

      const sorted = activities
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 5);

      if (currentUserId) {
        await offlineStorage.set(currentUserId, 'recent_activity', sorted);
      }

      return sorted;
    } catch (err) {
      if (__DEV__) {
        console.warn('[dashboard] Recent activity fetch failed, trying cache:', err);
      }
      if (currentUserId) {
        const cached = await offlineStorage.get<ActivityItem[]>(currentUserId, 'recent_activity');
        if (cached && cached.data) return cached.data;
      }
      return [];
    }
  }

  if (currentUserId) {
    const cached = await offlineStorage.get<ActivityItem[]>(currentUserId, 'recent_activity');
    if (cached && cached.data) return cached.data;
  }

  return [];
}
