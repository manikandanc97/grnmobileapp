import { supabase } from '@/lib/supabase';
import { ActivityItem } from '@/types/dashboard';
import { calculateRecordLaborCount } from '@/services/siteLabor';
import { offlineStorage } from './offlineStorage';
import { networkStatus } from './networkStatus';
import { resolveUserId } from '@/lib/supabaseHelpers';

export async function getRecentActivity(userId?: string): Promise<ActivityItem[]> {
  const currentUserId = await resolveUserId(userId);
  const isConnected = networkStatus.getNetworkState().isConnected;

  if (isConnected) {
    try {
      const RECENT_LABOR_COLUMNS =
        'id, site_id, work_date, updated_at, mason_count, men_helper_count, women_helper_count, painter_count, carpenter_count, plumber_count, electrician_count, bar_bender_count, welder_count, flooring_count, shift_counts, lump_sum_entries';

      const [materialsResult, expensesResult, laborResult] = await Promise.all([
        supabase
          .from('materials')
          .select('id, name, created_at, sites!inner(name, deleted_at)')
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(3),
        supabase
          .from('expenses')
          .select('id, title, created_at, sites!inner(name, deleted_at)')
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(3),
        supabase
          .from('site_labor_daily')
          .select(`${RECENT_LABOR_COLUMNS}, sites!inner(name, deleted_at)`)
          .is('sites.deleted_at', null)
          .order('updated_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(3),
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
