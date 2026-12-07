import { supabase } from '@/lib/supabase';
import { MaterialItem, MaterialCategory, MaterialUnit, MaterialStatus } from '@/types/dashboard';
import { MaterialMovementRow } from '@/types/database';
import { ExpenseWithSite } from '@/services/expenses';
import { getWithShortTtl, fetchAllSupabasePages, invalidateRequestCache } from '@/lib/requestCache';
import { networkStatus } from '@/services/networkStatus';
import { offlineStorage } from '@/services/offlineStorage';
import { resolveMaterialTotalCost } from '@/lib/finance';
import { ReportDateRange } from '@/lib/reportsCalculations';

export interface SiteCostSummaryRow {
  siteId: string;
  name: string;
  labor: number;
  material: number;
  expense: number;
  total: number;
}

const REPORT_TTL_MS = 20_000;

export function invalidateReportsCache(userId?: string): void {
  invalidateRequestCache('report_', userId);
}

/**
 * Fetch pre-aggregated site cost summary via Postgres RPC `get_dashboard_summary`.
 * Returns `null` when offline or if the RPC is unavailable so callers can fall back.
 */
export async function fetchSiteSummaryViaRpc(params: {
  userId?: string;
  selectedSiteId: string;
  dateRange: ReportDateRange;
  forceRefresh?: boolean;
}): Promise<SiteCostSummaryRow[] | null> {
  const { userId = '', selectedSiteId, dateRange, forceRefresh = false } = params;
  const startParam = dateRange.isAllTime ? null : dateRange.start;
  const endParam = dateRange.isAllTime ? null : dateRange.end;
  const cacheKey = `report_site_summary_${selectedSiteId}_${startParam || 'all'}_${endParam || 'all'}`;

  if (!networkStatus.getNetworkState().isConnected) {
    if (userId) {
      const cached = await offlineStorage.get<SiteCostSummaryRow[]>(userId, cacheKey);
      if (cached?.data) return cached.data;
    }
    return null;
  }

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      try {
        const { data, error } = await (supabase.rpc as any)('get_dashboard_summary', {
          p_start_date: startParam,
          p_end_date: endParam,
        });
        if (error || !Array.isArray(data)) {
          return null;
        }
        const rows: SiteCostSummaryRow[] = data
          .filter((r: any) => selectedSiteId === 'all' || r.site_id === selectedSiteId)
          .map((r: any) => ({
            siteId: String(r.site_id),
            name: String(r.site_name || 'Unknown Site'),
            labor: Number(r.labor_cost || 0),
            material: Number(r.material_cost || 0),
            expense: Number(r.expense_cost || 0),
            total: Number(r.total_cost || 0),
          }))
          .sort((a: SiteCostSummaryRow, b: SiteCostSummaryRow) => b.total - a.total);

        if (userId) {
          await offlineStorage.set(userId, cacheKey, rows);
        }
        networkStatus.confirmSupabaseReachable?.();
        return rows;
      } catch {
        if (userId) {
          const cached = await offlineStorage.get<SiteCostSummaryRow[]>(userId, cacheKey);
          if (cached?.data) return cached.data;
        }
        return null;
      }
    },
    forceRefresh,
  );
}

/**
 * Fetch date-scoped materials for the Material Report tab (minimal columns, server-side date filter).
 */
export async function fetchReportMaterials(params: {
  userId?: string;
  siteId?: string;
  dateRange: ReportDateRange;
  forceRefresh?: boolean;
}): Promise<MaterialItem[]> {
  const { userId = '', siteId, dateRange, forceRefresh = false } = params;
  const startParam = dateRange.isAllTime ? null : dateRange.start;
  const endParam = dateRange.isAllTime ? null : dateRange.end;
  const cacheKey = `report_materials_${siteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      const rows = await fetchAllSupabasePages<any>(() => {
        let q = supabase
          .from('materials')
          .select(
            'id, site_id, name, category, quantity, unit, status, used, received, unit_price, total_cost, purchase_date, last_updated, updated_at, created_at, sites!inner(name, deleted_at)',
          )
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false });

        if (siteId) q = q.eq('site_id', siteId);
        if (startParam && endParam) {
          q = q.or(
            `and(purchase_date.gte.${startParam},purchase_date.lte.${endParam}),and(purchase_date.is.null,created_at.gte.${startParam}T00:00:00+05:30,created_at.lte.${endParam}T23:59:59.999+05:30)`,
          );
        }
        return q;
      });

      return rows.map((row: any): MaterialItem => {
        const siteName = Array.isArray(row.sites) ? row.sites[0]?.name : row.sites?.name;
        const qty = Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : 0;
        const unitPrice = Number.isFinite(Number(row.unit_price)) ? Number(row.unit_price) : 0;
        return {
          id: row.id,
          name: row.name,
          category: row.category as MaterialCategory,
          siteId: row.site_id,
          siteName: siteName || 'Unknown Site',
          quantity: qty,
          unit: row.unit as MaterialUnit,
          status: row.status as MaterialStatus,
          used: Number.isFinite(Number(row.used)) ? Number(row.used) : 0,
          received: row.received != null && Number.isFinite(Number(row.received)) ? Number(row.received) : 0,
          unitPrice,
          totalCost: resolveMaterialTotalCost(row.total_cost, qty, unitPrice),
          purchaseDate: row.purchase_date ?? undefined,
          lastUpdated: new Date(row.last_updated || row.updated_at).toLocaleDateString(),
          createdAt: row.created_at,
        };
      });
    },
    forceRefresh,
  );
}

/**
 * Fetch date-scoped material movements for the Material Report tab (server-side date filter).
 */
export async function fetchReportMovements(params: {
  userId?: string;
  siteId?: string;
  dateRange: ReportDateRange;
  forceRefresh?: boolean;
}): Promise<MaterialMovementRow[]> {
  const { userId = '', siteId, dateRange, forceRefresh = false } = params;
  const startParam = dateRange.isAllTime ? null : dateRange.start;
  const endParam = dateRange.isAllTime ? null : dateRange.end;
  const cacheKey = `report_movements_${siteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      try {
        return await fetchAllSupabasePages<MaterialMovementRow>(() => {
          let q = supabase
            .from('material_movements')
            .select('id, owner_id, site_id, material_name, unit, movement_type, quantity, movement_date, created_at, updated_at')
            .order('movement_date', { ascending: false })
            .order('id', { ascending: false });
          if (siteId) q = q.eq('site_id', siteId);
          if (startParam && endParam) {
            q = q.gte('movement_date', startParam).lte('movement_date', endParam);
          }
          return q;
        });
      } catch (err: any) {
        if (String(err?.code || '') === '42P01' || String(err?.message || '').includes('does not exist')) {
          return [];
        }
        throw err;
      }
    },
    forceRefresh,
  );
}

/**
 * Fetch date-scoped expenses for the Expense Report tab (minimal columns, server-side date filter).
 */
export async function fetchReportExpenses(params: {
  userId?: string;
  siteId?: string;
  dateRange: ReportDateRange;
  forceRefresh?: boolean;
}): Promise<ExpenseWithSite[]> {
  const { userId = '', siteId, dateRange, forceRefresh = false } = params;
  const startParam = dateRange.isAllTime ? null : dateRange.start;
  const endParam = dateRange.isAllTime ? null : dateRange.end;
  const cacheKey = `report_expenses_${siteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      return fetchAllSupabasePages<ExpenseWithSite>(() => {
        let q = supabase
          .from('expenses')
          .select('id, site_id, amount, category, payment_status, expense_date, sites!inner(name, deleted_at)')
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .order('expense_date', { ascending: false })
          .order('id', { ascending: false });
        if (siteId) q = q.eq('site_id', siteId);
        if (startParam && endParam) {
          q = q.gte('expense_date', startParam).lte('expense_date', endParam);
        }
        return q;
      });
    },
    forceRefresh,
  );
}
