import { supabase } from '@/lib/supabase';
import { MaterialRow, SiteLaborDailyRow } from '@/types/database';
import type { ExpenseWithSite, SiteItem } from '@/types/dashboard';
import { getWithShortTtl, fetchAllSupabasePages, invalidateRequestCache } from '@/lib/requestCache';
import { networkStatus } from '@/services/networkStatus';
import { offlineStorage } from '@/services/offlineStorage';
import { offlineQueue } from '@/services/offlineQueue';
import { ReportDateRange } from '@/lib/reportsCalculations';
import { buildSmartSearchResults, type SmartSearchEntry, type SmartSearchResult } from '@/lib/smartSearch';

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

const REPORT_LABOR_COLUMNS =
  'id, owner_id, site_id, work_date, mason_count, mason_rate, men_helper_count, men_helper_rate, women_helper_count, women_helper_rate, painter_count, painter_rate, carpenter_count, carpenter_rate, plumber_count, plumber_rate, electrician_count, electrician_rate, bar_bender_count, bar_bender_rate, welder_count, welder_rate, flooring_count, flooring_rate, shift_counts, lump_sum_entries, created_at, updated_at';

const REPORT_EXPENSE_COLUMNS =
  'id, owner_id, site_id, title, amount, category, expense_date, payment_method, payment_status, vendor, notes, reference, entry_kind, entry_mode, quantity, unit, rate, linked_material_id, linked_expense_id, linked_cash_transaction_id, created_at, updated_at, deleted_at';

const REPORT_MATERIAL_COLUMNS =
  'id, owner_id, site_id, name, category, quantity, unit, status, used, received, unit_price, total_cost, supplier, remarks, purchase_date, last_updated, created_at, updated_at, deleted_at';

function dedupeLaborRowsById(rows: SiteLaborDailyRow[]): SiteLaborDailyRow[] {
  if (rows.length <= 1) return rows;
  const seen = new Set<string>();
  const out: SiteLaborDailyRow[] = [];
  for (const row of rows) {
    if (row.id && seen.has(row.id)) continue;
    if (row.id) seen.add(row.id);
    out.push(row);
  }
  return out;
}

/**
 * Fetches daily labour rows across the owner's active sites with server-side
 * owner, site, and date-range filtering, bounded pagination, short-TTL, and offline cache fallback.
 */
export async function fetchReportAllLaborRows(params: {
  userId?: string;
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  startDate?: string;
  endDate?: string;
  forceRefresh?: boolean;
  pageSize?: number;
}): Promise<{ data: SiteLaborDailyRow[]; isCached: boolean }> {
  const {
    userId = '',
    siteId,
    activeSiteIds,
    dateRange,
    startDate,
    endDate,
    forceRefresh = false,
    pageSize,
  } = params;
  const resolvedSiteId = siteId && siteId !== 'all' ? siteId : undefined;
  const startParam = dateRange ? (dateRange.isAllTime ? null : dateRange.start) : startDate ?? null;
  const endParam = dateRange ? (dateRange.isAllTime ? null : dateRange.end) : endDate ?? null;
  const cacheKey = `report_all_labor_rows_${resolvedSiteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;
  const legacyFullCacheKey = 'report_all_labor_rows';
  const isConnected = networkStatus.getNetworkState().isConnected;

  const filterRows = (rows: SiteLaborDailyRow[]) =>
    rows.filter((r) => {
      if (resolvedSiteId && r.site_id !== resolvedSiteId) return false;
      if (activeSiteIds && !activeSiteIds.has(r.site_id)) return false;
      if (startParam && r.work_date < startParam) return false;
      if (endParam && r.work_date > endParam) return false;
      return true;
    });

  const readOfflineFallback = async (): Promise<SiteLaborDailyRow[] | null> => {
    if (!userId) return null;
    const scopedCached = await offlineStorage.get<SiteLaborDailyRow[]>(userId, cacheKey);
    if (scopedCached?.data) return filterRows(scopedCached.data);
    if (cacheKey !== legacyFullCacheKey) {
      const fullCached = await offlineStorage.get<SiteLaborDailyRow[]>(userId, legacyFullCacheKey);
      if (fullCached?.data) return filterRows(fullCached.data);
    }
    return null;
  };

  if (!isConnected) {
    const fallback = await readOfflineFallback();
    if (fallback) return { data: fallback, isCached: true };
    return { data: [], isCached: true };
  }

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      try {
        const rows = await fetchAllSupabasePages<SiteLaborDailyRow>(() => {
          let q = supabase
            .from('site_labor_daily')
            .select(REPORT_LABOR_COLUMNS);

          if (userId) {
            q = q.eq('owner_id', userId);
          }
          if (resolvedSiteId) {
            q = q.eq('site_id', resolvedSiteId);
          } else if (activeSiteIds && activeSiteIds.size === 1) {
            q = q.eq('site_id', Array.from(activeSiteIds)[0]);
          } else if (activeSiteIds && activeSiteIds.size > 1 && typeof (q as any).in === 'function') {
            q = (q as any).in('site_id', Array.from(activeSiteIds));
          }
          if (startParam) {
            q = q.gte('work_date', startParam);
          }
          if (endParam) {
            q = q.lte('work_date', endParam);
          }

          return q
            .order('work_date', { ascending: false })
            .order('id', { ascending: false });
        }, pageSize);

        const deduped = dedupeLaborRowsById(rows);
        if (userId) {
          await offlineStorage.set(userId, cacheKey, deduped);
        }
        return { data: filterRows(deduped), isCached: false };
      } catch (err) {
        const fallback = await readOfflineFallback();
        if (fallback) return { data: fallback, isCached: true };
        throw err;
      }
    },
    forceRefresh,
  );
}

/**
 * Fetches expenses for Reports/SmartSearch with server-side owner, site, and date-range
 * filtering, deterministic ordering, short-TTL, and offline cache fallback.
 */
export async function fetchReportExpenses(params: {
  userId?: string;
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  forceRefresh?: boolean;
  pageSize?: number;
}): Promise<{ data: ExpenseWithSite[]; isCached: boolean }> {
  const { userId = '', siteId, activeSiteIds, dateRange, forceRefresh = false, pageSize } = params;
  const resolvedSiteId = siteId && siteId !== 'all' ? siteId : undefined;
  const startParam = dateRange && !dateRange.isAllTime ? dateRange.start : null;
  const endParam = dateRange && !dateRange.isAllTime ? dateRange.end : null;
  const cacheKey = `report_expenses_${resolvedSiteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  const filterRows = (rows: ExpenseWithSite[]) =>
    rows.filter((e) => {
      if (e.deleted_at) return false;
      if (resolvedSiteId && e.site_id !== resolvedSiteId) return false;
      if (activeSiteIds && !activeSiteIds.has(e.site_id)) return false;
      if (startParam && e.expense_date < startParam) return false;
      if (endParam && e.expense_date > endParam) return false;
      return true;
    });

  const readOfflineFallback = async (): Promise<ExpenseWithSite[] | null> => {
    if (!userId) return null;
    const scoped = await offlineStorage.get<ExpenseWithSite[]>(userId, cacheKey);
    if (scoped?.data) return filterRows(scoped.data);
    if (resolvedSiteId) {
      const siteCached = await offlineStorage.get<ExpenseWithSite[]>(userId, `expenses_${resolvedSiteId}`);
      if (siteCached?.data) return filterRows(siteCached.data);
    }
    const allCached = await offlineStorage.get<ExpenseWithSite[]>(userId, 'expenses_all');
    if (allCached?.data) return filterRows(allCached.data);
    return null;
  };

  if (!isConnected) {
    return { data: (await readOfflineFallback()) ?? [], isCached: true };
  }

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      try {
        const rows = await fetchAllSupabasePages<ExpenseWithSite>(() => {
          let q = supabase
            .from('expenses')
            .select(`${REPORT_EXPENSE_COLUMNS}, sites!inner(name, deleted_at)`)
            .is('deleted_at', null)
            .is('sites.deleted_at', null);

          if (userId) q = q.eq('owner_id', userId);
          if (resolvedSiteId) {
            q = q.eq('site_id', resolvedSiteId);
          } else if (activeSiteIds && activeSiteIds.size === 1) {
            q = q.eq('site_id', Array.from(activeSiteIds)[0]);
          } else if (activeSiteIds && activeSiteIds.size > 1 && typeof (q as any).in === 'function') {
            q = (q as any).in('site_id', Array.from(activeSiteIds));
          }
          if (startParam) q = q.gte('expense_date', startParam);
          if (endParam) q = q.lte('expense_date', endParam);

          return q.order('expense_date', { ascending: false }).order('id', { ascending: false });
        }, pageSize);

        const filtered = filterRows(rows);
        if (userId) {
          await offlineStorage.set(userId, cacheKey, filtered);
        }
        return { data: filtered, isCached: false };
      } catch (err) {
        const fallback = await readOfflineFallback();
        if (fallback) return { data: fallback, isCached: true };
        throw err;
      }
    },
    forceRefresh,
  );
}

/**
 * Fetches materials for Reports/SmartSearch with server-side owner, site, and date-range
 * filtering (preserving purchase_date / created_at fallback), short-TTL, and offline cache fallback.
 */
export async function fetchReportMaterials(params: {
  userId?: string;
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  forceRefresh?: boolean;
  pageSize?: number;
}): Promise<{ data: MaterialRow[]; isCached: boolean }> {
  const { userId = '', siteId, activeSiteIds, dateRange, forceRefresh = false, pageSize } = params;
  const resolvedSiteId = siteId && siteId !== 'all' ? siteId : undefined;
  const startParam = dateRange && !dateRange.isAllTime ? dateRange.start : null;
  const endParam = dateRange && !dateRange.isAllTime ? dateRange.end : null;
  const cacheKey = `report_materials_${resolvedSiteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;
  const isConnected = networkStatus.getNetworkState().isConnected;

  const filterRows = (rows: MaterialRow[]) =>
    rows.filter((m) => {
      if (m.deleted_at) return false;
      if (resolvedSiteId && m.site_id !== resolvedSiteId) return false;
      if (activeSiteIds && !activeSiteIds.has(m.site_id)) return false;
      const effectiveDate = m.purchase_date || (m.created_at ? m.created_at.slice(0, 10) : '');
      if (startParam && effectiveDate && effectiveDate < startParam) return false;
      if (endParam && effectiveDate && effectiveDate > endParam) return false;
      return true;
    });

  const readOfflineFallback = async (): Promise<MaterialRow[] | null> => {
    if (!userId) return null;
    const scoped = await offlineStorage.get<MaterialRow[]>(userId, cacheKey);
    if (scoped?.data) return filterRows(scoped.data);
    const allCached = await offlineStorage.get<any[]>(userId, 'materials_all');
    if (allCached?.data) {
      const normalized = allCached.data.map((item: any) =>
        'site_id' in item
          ? (item as MaterialRow)
          : ({
              id: item.id,
              owner_id: userId,
              site_id: item.siteId,
              name: item.name,
              category: item.category,
              quantity: item.quantity,
              unit: item.unit,
              status: item.status,
              used: item.used,
              received: item.received,
              unit_price: item.unitPrice,
              total_cost: item.totalCost,
              supplier: item.supplier ?? null,
              remarks: item.remarks ?? null,
              purchase_date: item.purchaseDate ?? null,
              last_updated: item.createdAt ?? '',
              created_at: item.createdAt ?? '',
              updated_at: item.createdAt ?? '',
              deleted_at: null,
            } as MaterialRow),
      );
      return filterRows(normalized);
    }
    return null;
  };

  if (!isConnected) {
    return { data: (await readOfflineFallback()) ?? [], isCached: true };
  }

  return getWithShortTtl(
    userId,
    cacheKey,
    REPORT_TTL_MS,
    async () => {
      try {
        const rows = await fetchAllSupabasePages<MaterialRow>(() => {
          let q = supabase
            .from('materials')
            .select(REPORT_MATERIAL_COLUMNS)
            .is('deleted_at', null);

          if (userId) q = q.eq('owner_id', userId);
          if (resolvedSiteId) {
            q = q.eq('site_id', resolvedSiteId);
          } else if (activeSiteIds && activeSiteIds.size === 1) {
            q = q.eq('site_id', Array.from(activeSiteIds)[0]);
          } else if (activeSiteIds && activeSiteIds.size > 1 && typeof (q as any).in === 'function') {
            q = (q as any).in('site_id', Array.from(activeSiteIds));
          }
          if (startParam) {
            q = q.or(`purchase_date.gte.${startParam},and(purchase_date.is.null,created_at.gte.${startParam}T00:00:00)`);
          }
          if (endParam) {
            q = q.or(`purchase_date.lte.${endParam},and(purchase_date.is.null,created_at.lte.${endParam}T23:59:59.999Z)`);
          }

          return q.order('created_at', { ascending: false }).order('id', { ascending: false });
        }, pageSize);

        const filtered = filterRows(rows);
        if (userId) {
          await offlineStorage.set(userId, cacheKey, filtered);
        }
        return { data: filtered, isCached: false };
      } catch (err) {
        const fallback = await readOfflineFallback();
        if (fallback) return { data: fallback, isCached: true };
        throw err;
      }
    },
    forceRefresh,
  );
}

export interface ReportsLedgerCursor {
  date: string;
  sourcePriority: number;
  sourceId: string;
}

export interface ReportsLedgerPageResult {
  entries: SmartSearchEntry[];
  nextCursor: ReportsLedgerCursor | null;
  hasMore: boolean;
  matchingCount: number;
  totalAmount: number;
  isCached: boolean;
  isPartialCache: boolean;
  usedServerPagination: boolean;
}

function resolveReportEntryPriority(entry: SmartSearchEntry & { sourcePriority?: number }): number {
  if (typeof entry.sourcePriority === 'number') return entry.sourcePriority;
  if (entry.id.startsWith('expenses:')) return 1;
  if (entry.id.startsWith('site_cash_transactions:')) return 2;
  if (entry.id.startsWith('materials:')) return 3;
  return 4;
}

function resolveReportEntrySourceId(entry: SmartSearchEntry & { sourceId?: string }): string {
  if (typeof entry.sourceId === 'string' && entry.sourceId) return entry.sourceId;
  const parts = entry.id.split(':');
  return parts.length >= 2 ? parts.slice(1).join(':') : entry.id;
}

async function hasPendingReportLocalMutations(userId?: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const queue = await offlineQueue.getQueue(userId);
    return queue.some(
      (op) =>
        (op.status === 'pending' || op.status === 'syncing') &&
        (op.entity_type === 'expenses' ||
          op.entity_type === 'materials' ||
          op.entity_type === 'site_labor' ||
          op.entity_type === 'sites'),
    );
  } catch {
    return false;
  }
}

/**
 * Server-side search and cursor pagination for the unified Reports screen.
 * Falls back to local/cached aggregation when offline, when pending local mutations exist,
 * or when the server RPC is unavailable.
 */
export async function fetchReportsLedgerPage(params: {
  userId?: string;
  sites?: readonly Pick<SiteItem, 'id' | 'name'>[];
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  searchQuery?: string;
  cursor?: ReportsLedgerCursor | null;
  limit?: number;
  forceRefresh?: boolean;
}): Promise<ReportsLedgerPageResult> {
  const {
    userId = '',
    sites = [],
    siteId,
    activeSiteIds,
    dateRange,
    searchQuery = '',
    cursor = null,
    limit: rawLimit = 20,
    forceRefresh = false,
  } = params;

  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.floor(rawLimit)) : 20;
  const resolvedSiteId = siteId && siteId !== 'all' ? siteId : undefined;
  const startParam = dateRange && !dateRange.isAllTime ? dateRange.start : null;
  const endParam = dateRange && !dateRange.isAllTime ? dateRange.end : null;
  const trimmedQuery = searchQuery.trim();
  const isConnected = networkStatus.getNetworkState().isConnected;
  const rpcFn = (supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  }).rpc;

  const hasPendingLocal = await hasPendingReportLocalMutations(userId);
  const page1CacheKey = `reports_ledger_page1_${resolvedSiteId || 'all'}_${startParam || 'all'}_${endParam || 'all'}`;

  if (isConnected && typeof rpcFn === 'function' && !hasPendingLocal) {
    try {
      const { data, error } = await rpcFn.call(supabase, 'get_reports_ledger_page', {
        p_site_id: resolvedSiteId ?? null,
        p_search_query: trimmedQuery || null,
        p_start_date: startParam,
        p_end_date: endParam,
        p_cursor_date: cursor?.date ?? null,
        p_cursor_priority: cursor?.sourcePriority ?? null,
        p_cursor_source_id: cursor?.sourceId ?? null,
        p_limit: limit,
      });

      if (!error && data && typeof data === 'object') {
        const payload = data as {
          entries?: (SmartSearchEntry & { sourcePriority?: number; sourceId?: string })[];
          hasMore?: boolean;
          matchingCount?: number;
          totalAmount?: number;
        };
        const entries = Array.isArray(payload.entries) ? payload.entries : [];
        const hasMore = Boolean(payload.hasMore);
        const matchingCount = Number(payload.matchingCount ?? entries.length);
        const totalAmount = Number(payload.totalAmount ?? 0);
        const last = entries[entries.length - 1];
        const nextCursor: ReportsLedgerCursor | null =
          hasMore && last
            ? {
                date: last.date,
                sourcePriority: resolveReportEntryPriority(last),
                sourceId: resolveReportEntrySourceId(last),
              }
            : null;

        if (userId && !cursor && !trimmedQuery) {
          await offlineStorage.set(
            userId,
            page1CacheKey,
            { entries, matchingCount, totalAmount, hasMore },
            undefined,
            { coverage: hasMore ? 'partial_page' : 'full', totalCount: matchingCount },
          );
        }

        return {
          entries,
          nextCursor,
          hasMore,
          matchingCount,
          totalAmount,
          isCached: false,
          isPartialCache: false,
          usedServerPagination: true,
        };
      }
    } catch {
      // Fall back to full-table client path for older DBs or transient RPC failures
    }
  }

  // Fallback path (offline, pending local mutations, or older DB without 028 RPC)
  try {
    const [expensesRes, materialsRes, laborRes] = await Promise.all([
      fetchReportExpenses({ userId, siteId: resolvedSiteId, activeSiteIds, dateRange, forceRefresh }),
      fetchReportMaterials({ userId, siteId: resolvedSiteId, activeSiteIds, dateRange, forceRefresh }),
      fetchReportAllLaborRows({ userId, siteId: resolvedSiteId, activeSiteIds, dateRange, forceRefresh }),
    ]);

    const effectiveDateRange: ReportDateRange = dateRange ?? {
      start: '',
      end: '',
      isAllTime: true,
    };

    const fullResult = buildSmartSearchResults({
      sites,
      ownerId: userId,
      selectedSiteId: resolvedSiteId ?? 'all',
      dateRange: effectiveDateRange,
      searchQuery: trimmedQuery,
      expenses: expensesRes.data,
      materials: materialsRes.data,
      laborRows: laborRes.data,
    });

    let startIndex = 0;
    if (cursor) {
      const idx = fullResult.entries.findIndex(
        (item) =>
          item.date === cursor.date &&
          resolveReportEntryPriority(item) === cursor.sourcePriority &&
          resolveReportEntrySourceId(item) === cursor.sourceId,
      );
      startIndex = idx >= 0 ? idx + 1 : 0;
    }

    const pageEntries = fullResult.entries.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < fullResult.entries.length;
    const last = pageEntries[pageEntries.length - 1];

    return {
      entries: pageEntries,
      nextCursor:
        hasMore && last
          ? {
              date: last.date,
              sourcePriority: resolveReportEntryPriority(last),
              sourceId: resolveReportEntrySourceId(last),
            }
          : null,
      hasMore,
      matchingCount: fullResult.matchingCount,
      totalAmount: fullResult.totalAmount,
      isCached: Boolean(expensesRes.isCached || materialsRes.isCached || laborRes.isCached),
      isPartialCache: false,
      usedServerPagination: false,
    };
  } catch (err) {
    if (userId && !cursor) {
      const cached = await offlineStorage.get<{
        entries: SmartSearchEntry[];
        matchingCount: number;
        totalAmount: number;
        hasMore: boolean;
      }>(userId, page1CacheKey);
      if (cached?.data) {
        const q = trimmedQuery.toLowerCase();
        const scoped = cached.data.entries.filter((e) => {
          if (e.ownerId && e.ownerId !== userId) return false;
          if (resolvedSiteId && e.siteId !== resolvedSiteId) return false;
          if (activeSiteIds && !activeSiteIds.has(e.siteId)) return false;
          return true;
        });
        const filtered = q
          ? scoped.filter(
              (e) =>
                e.description.toLowerCase().includes(q) ||
                (e.sellerName ?? '').toLowerCase().includes(q) ||
                e.siteName.toLowerCase().includes(q),
            )
          : scoped;
        const wasScopeFiltered = scoped.length !== cached.data.entries.length;
        return {
          entries: filtered,
          nextCursor: null,
          hasMore: false,
          matchingCount: q || wasScopeFiltered ? filtered.length : cached.data.matchingCount,
          totalAmount:
            q || wasScopeFiltered
              ? filtered.reduce((acc, item) => acc + item.amount, 0)
              : cached.data.totalAmount,
          isCached: true,
          isPartialCache: cached.coverage === 'partial_page' || Boolean(cached.data.hasMore),
          usedServerPagination: false,
        };
      }
    }
    throw err;
  }
}

/**
 * Fetches the complete filtered Reports dataset for export independently of screen pagination.
 */
export async function fetchAllReportsForExport(params: {
  userId?: string;
  sites?: readonly Pick<SiteItem, 'id' | 'name'>[];
  siteId?: string;
  activeSiteIds?: ReadonlySet<string>;
  dateRange?: ReportDateRange;
  searchQuery?: string;
  maxRows?: number;
}): Promise<SmartSearchResult> {
  const maxRows = params.maxRows ?? 50_000;
  const collected: SmartSearchEntry[] = [];
  let cursor: ReportsLedgerCursor | null = null;
  let matchingCount = 0;
  let totalAmount = 0;

  while (true) {
    const page = await fetchReportsLedgerPage({
      ...params,
      cursor,
      limit: 100,
    });
    matchingCount = page.matchingCount;
    totalAmount = page.totalAmount;
    collected.push(...page.entries);

    if (collected.length >= maxRows && page.hasMore) {
      throw new Error(
        `Export exceeds the maximum supported limit of ${maxRows.toLocaleString()} records (${matchingCount.toLocaleString()} matched). Please narrow your date range or search filter and try again.`,
      );
    }
    if (!page.hasMore || !page.nextCursor) {
      break;
    }
    cursor = page.nextCursor;
  }

  return {
    entries: collected,
    matchingCount,
    totalAmount,
  };
}
