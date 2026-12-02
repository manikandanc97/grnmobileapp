import { supabase } from '@/lib/supabase';
import { ActivityItem } from '@/types/dashboard';
import { calculateRecordLaborCount, calculateRecordLaborCost } from '@/services/siteLabor';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import { formatDatabaseError } from './sites';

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

function getPeriodRange(period: DashboardPeriod): { startDate: string | null; endDate: string | null; todayStr: string } {
  const now = new Date();
  const formatLocal = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const todayStr = formatLocal(now);

  if (period === 'today') {
    return { startDate: todayStr, endDate: todayStr, todayStr };
  }
  if (period === 'week') {
    const start = new Date(now);
    const dayOfWeek = start.getDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    start.setDate(start.getDate() - diffToMon);
    return { startDate: formatLocal(start), endDate: todayStr, todayStr };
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
  period: DashboardPeriod = 'month'
): Promise<DashboardMetricsResult> {
  const currentUserId = await resolveUserId(userId);
  const cacheKey = `dashboard_metrics_${period}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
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
        .select('site_id, total_cost, quantity, unit_price, created_at')
        .is('deleted_at', null);
      if (startDate) materialsQuery = materialsQuery.gte('created_at', `${startDate}T00:00:00`);
      if (endDate) materialsQuery = materialsQuery.lte('created_at', `${endDate}T23:59:59.999`);

      let laborQuery = supabase.from('site_labor_daily').select('*');
      if (startDate) laborQuery = laborQuery.gte('work_date', startDate);
      if (endDate) laborQuery = laborQuery.lte('work_date', endDate);

      const [
        sitesResult,
        expensesResult,
        materialsResult,
        laborResult,
        todayLaborResult,
      ] = await Promise.all([
        supabase.from('sites').select('id, name, status').is('deleted_at', null),
        expensesQuery,
        materialsQuery,
        laborQuery,
        supabase.from('site_labor_daily').select('*').eq('work_date', todayStr),
      ]);

      if (sitesResult.error) throw sitesResult.error;
      if (expensesResult.error) throw expensesResult.error;
      if (materialsResult.error) throw materialsResult.error;
      if (laborResult.error) throw laborResult.error;
      if (todayLaborResult.error) throw todayLaborResult.error;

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
        const amt = Number(item.amount) || 0;
        const entry = siteMap.get(item.site_id);
        if (entry) {
          entry.expenseCost += amt;
          entry.totalCost += amt;
        }
        return sum + amt;
      }, 0);

      const materialCost = (materialsResult.data || []).reduce((sum, item) => {
        const amt = Number(item.total_cost) || (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
        const entry = siteMap.get(item.site_id);
        if (entry) {
          entry.materialCost += amt;
          entry.totalCost += amt;
        }
        return sum + amt;
      }, 0);

      let laborWorkerDays = 0;
      const laborCost = (laborResult.data || []).reduce((sum, item) => {
        const count = calculateRecordLaborCount(item);
        const cost = calculateRecordLaborCost(item);
        laborWorkerDays += count;
        const entry = siteMap.get(item.site_id);
        if (entry) {
          entry.laborCost += cost;
          entry.totalCost += cost;
        }
        return sum + cost;
      }, 0);

      const totalActiveLabor = (todayLaborResult.data || []).reduce(
        (sum, item) => sum + calculateRecordLaborCount(item),
        0
      );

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
        supabase.from('materials').select('id, name, created_at, sites(name)').is('deleted_at', null).order('created_at', { ascending: false }).limit(3),
        supabase.from('expenses').select('id, title, created_at, sites(name)').is('deleted_at', null).order('created_at', { ascending: false }).limit(3),
        supabase.from('site_labor_daily').select('*, sites(name)').order('updated_at', { ascending: false }).limit(3),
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
