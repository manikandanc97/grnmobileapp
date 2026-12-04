import { supabase } from '@/lib/supabase';
import { ActivityItem } from '@/types/dashboard';
import { calculateRecordLaborCount, calculateRecordLaborCost } from '@/services/siteLabor';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import { formatDatabaseError, getSitesWithCache } from './sites';
import { dataSync } from '@/lib/dataSync';
import { getWithShortTtl } from '@/lib/requestCache';

export type DashboardPeriod = 'today' | 'week' | 'month' | 'all';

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
}

async function resolveUserId(userId?: string): Promise<string> {
  if (userId) return userId;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id || '';
  } catch {
    return '';
  }
}

export interface DashboardMetricsResult {
  data: DashboardMetrics;
  isCached: boolean;
  cachedAt: string | null;
}

function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeBusinessDateStr(dateStr?: string | null): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match && trimmed.length === 10) {
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) {
    return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
}

export function isMaterialInPeriod(
  item: { purchase_date?: string | null; created_at?: string | null },
  startDate: string | null,
  endDate: string | null
): boolean {
  if (!startDate && !endDate) return true;
  const effectiveDate =
    normalizeBusinessDateStr(item.purchase_date) ||
    normalizeBusinessDateStr(item.created_at);
  if (!effectiveDate) return false;
  if (startDate && effectiveDate < startDate) return false;
  if (endDate && effectiveDate > endDate) return false;
  return true;
}

export function getPeriodRange(period: DashboardPeriod): { startDate: string | null; endDate: string | null; todayStr: string } {
  const now = new Date();
  const todayStr = formatLocalDate(now);

  if (period === 'today') {
    return { startDate: todayStr, endDate: todayStr, todayStr };
  }
  if (period === 'week') {
    const start = new Date(now);
    const dayOfWeek = start.getDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    start.setDate(start.getDate() - diffToMon);
    return { startDate: formatLocalDate(start), endDate: todayStr, todayStr };
  }
  if (period === 'month') {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return { startDate: `${y}-${m}-01`, endDate: todayStr, todayStr };
  }
  return { startDate: null, endDate: null, todayStr };
}

export async function getDashboardMetricsWithCache(
  userId?: string,
  period: DashboardPeriod = 'month',
  forceRefresh = false,
): Promise<DashboardMetricsResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `dashboard_metrics_${period}`;
  if (forceRefresh) {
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

          let expensesQuery = supabase
            .from('expenses')
            .select('site_id, amount, expense_date')
            .is('deleted_at', null);
          if (startDate) expensesQuery = expensesQuery.gte('expense_date', startDate);
          if (endDate) expensesQuery = expensesQuery.lte('expense_date', endDate);

          let materialsQuery = supabase
            .from('materials')
            .select('site_id, total_cost, quantity, unit_price, purchase_date, created_at')
            .is('deleted_at', null);
          if (startDate && endDate) {
            materialsQuery = materialsQuery.or(
              `and(purchase_date.gte.${startDate},purchase_date.lte.${endDate}),and(purchase_date.is.null,created_at.gte.${startDate}T00:00:00+05:30,created_at.lte.${endDate}T23:59:59.999+05:30)`
            );
          } else {
            if (startDate) materialsQuery = materialsQuery.gte('purchase_date', startDate);
            if (endDate) materialsQuery = materialsQuery.lte('purchase_date', endDate);
          }

          let laborQuery = supabase.from('site_labor_daily').select('*');
          if (startDate) laborQuery = laborQuery.gte('work_date', startDate);
          if (endDate) laborQuery = laborQuery.lte('work_date', endDate);

          const [
            sitesResult,
            expensesResult,
            materialsResult,
            laborResult,
          ] = await Promise.all([
            typeof getSitesWithCache === 'function'
              ? getSitesWithCache(currentUserId, forceRefresh)
              : supabase.from('sites').select('id, name, status').is('deleted_at', null).then((r) => {
                  if (r.error) throw r.error;
                  return { data: r.data || [], isCached: false, cachedAt: null };
                }),
            expensesQuery,
            materialsQuery,
            laborQuery,
          ]);

          if (expensesResult.error) throw expensesResult.error;
          if (materialsResult.error) throw materialsResult.error;
          if (laborResult.error) throw laborResult.error;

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

          const expensesCost = (expensesResult.data || []).reduce((sum, item) => {
            const entry = siteMap.get(item.site_id);
            if (!entry) return sum;
            const amt = Number(item.amount) || 0;
            entry.expenseCost += amt;
            entry.totalCost += amt;
            return sum + amt;
          }, 0);

          const materialCost = (materialsResult.data || []).reduce((sum, item) => {
            const entry = siteMap.get(item.site_id);
            if (!entry) return sum;
            if (!isMaterialInPeriod(item, startDate, endDate)) return sum;
            const amt = Number(item.total_cost) || (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
            entry.materialCost += amt;
            entry.totalCost += amt;
            return sum + amt;
          }, 0);

          let laborWorkerDays = 0;
          let totalActiveLabor = 0;
          const laborCost = (laborResult.data || []).reduce((sum, item) => {
            const entry = siteMap.get(item.site_id);
            if (!entry) return sum;
            const count = calculateRecordLaborCount(item);
            const cost = calculateRecordLaborCost(item);
            laborWorkerDays += count;
            if (item.work_date === todayStr) {
              totalActiveLabor += count;
            }
            entry.laborCost += cost;
            entry.totalCost += cost;
            return sum + cost;
          }, 0);

          const siteBreakdown = Array.from(siteMap.values())
            .filter((item) => item.totalCost > 0)
            .sort((a, b) => b.totalCost - a.totalCost);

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

export async function getDashboardMetrics(userId?: string, period: DashboardPeriod = 'month'): Promise<DashboardMetrics> {
  const res = await getDashboardMetricsWithCache(userId, period);
  return res.data;
}

export async function getRecentActivity(userId?: string): Promise<ActivityItem[]> {
  const currentUserId = await resolveUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    try {
      const [
        materialsResult,
        expensesResult,
        laborResult,
      ] = await Promise.all([
        supabase.from('materials').select('id, name, created_at, sites!inner(name, deleted_at)').is('deleted_at', null).is('sites.deleted_at', null).order('created_at', { ascending: false }).limit(3),
        supabase.from('expenses').select('id, title, created_at, sites!inner(name, deleted_at)').is('deleted_at', null).is('sites.deleted_at', null).order('created_at', { ascending: false }).limit(3),
        supabase.from('site_labor_daily').select('*, sites!inner(name, deleted_at)').is('sites.deleted_at', null).order('updated_at', { ascending: false }).limit(3),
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
