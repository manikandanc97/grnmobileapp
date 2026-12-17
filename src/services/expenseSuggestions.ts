import { supabase } from '@/lib/supabase';
import { getWithShortTtl, invalidateRequestCache } from '@/lib/requestCache';
import { offlineStorage } from '@/services/offlineStorage';
import { networkStatus } from '@/services/networkStatus';
import {
  buildSuggestionIndexFromRows,
  mergeSuggestionIndexes,
  normalizeSuggestionKey,
  recordSuggestionUsageInIndex,
  type AccountSuggestionIndex,
  type RawExpenseSuggestionRow,
  type RawMaterialSuggestionRow,
  type SuggestionField,
} from '@/lib/expenseSuggestions';
import type { SiteRow } from '@/types/database';

const SUGGESTION_CACHE_KEY = 'quick_expense_suggestions_v1';
const BASE_TTL_MS = 120_000;
const SEARCH_TTL_MS = 60_000;
const EXPENSE_BASE_LIMIT = 200;
const MATERIAL_BASE_LIMIT = 150;
const REMOTE_SEARCH_LIMIT = 25;

const EMPTY_INDEX: AccountSuggestionIndex = {
  descriptions: [],
  suppliers: [],
  cachedAt: '',
};

async function resolveUserId(userId?: string): Promise<string> {
  try {
    const authApi = (
      supabase as unknown as {
        auth?: {
          getSession?: () => Promise<{ data?: { session?: { user?: { id?: string } } } }>;
        };
      }
    )?.auth;
    if (!authApi?.getSession) return userId || '';
    const { data } = await authApi.getSession();
    const sessionUserId = data?.session?.user?.id || '';
    if (userId && sessionUserId && userId !== sessionUserId) {
      return '';
    }
    return sessionUserId || userId || '';
  } catch {
    return userId || '';
  }
}

function sanitizeIlikeTerm(raw: string): string {
  return raw.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function loadOfflineFallbackIndex(userId: string): Promise<AccountSuggestionIndex> {
  const cachedIndex = await offlineStorage.get<AccountSuggestionIndex>(userId, SUGGESTION_CACHE_KEY);
  if (
    cachedIndex?.data &&
    Array.isArray(cachedIndex.data.descriptions) &&
    Array.isArray(cachedIndex.data.suppliers)
  ) {
    return cachedIndex.data;
  }

  const [expensesCached, materialsCached, sitesCached] = await Promise.all([
    offlineStorage.get<(RawExpenseSuggestionRow & { deleted_at?: string | null })[]>(
      userId,
      'expenses_all',
    ),
    offlineStorage.get<(RawMaterialSuggestionRow & { deleted_at?: string | null })[]>(
      userId,
      'materials_all',
    ),
    offlineStorage.get<SiteRow[]>(userId, 'sites_list'),
  ]);

  const activeSiteIds =
    sitesCached?.data && Array.isArray(sitesCached.data)
      ? new Set(sitesCached.data.filter((s) => !s.deleted_at).map((s) => s.id))
      : null;

  const expenses = (Array.isArray(expensesCached?.data) ? expensesCached.data : []).filter(
    (e) => !e.deleted_at && (!activeSiteIds || !e.site_id || activeSiteIds.has(e.site_id)),
  );
  const materials = (Array.isArray(materialsCached?.data) ? materialsCached.data : []).filter(
    (m) => !m.deleted_at && (!activeSiteIds || !m.site_id || activeSiteIds.has(m.site_id)),
  );

  if (expenses.length === 0 && materials.length === 0) {
    return EMPTY_INDEX;
  }

  return buildSuggestionIndexFromRows({ expenses, materials });
}

export interface SuggestionLoadResult {
  index: AccountSuggestionIndex;
  isCached: boolean;
}

/**
 * Loads the account-scoped suggestion index using bounded queries, short-TTL request coalescing,
 * and encrypted offline storage fallback.
 */
export async function loadAccountSuggestionIndex(params?: {
  userId?: string;
  forceRefresh?: boolean;
}): Promise<SuggestionLoadResult> {
  const currentUserId = await resolveUserId(params?.userId);
  if (!currentUserId) {
    return { index: EMPTY_INDEX, isCached: true };
  }

  const isConnected = networkStatus.getNetworkState().isConnected;
  if (!isConnected) {
    const offlineIndex = await loadOfflineFallbackIndex(currentUserId);
    return { index: offlineIndex, isCached: true };
  }

  try {
    const index = await getWithShortTtl<AccountSuggestionIndex>(
      currentUserId,
      'quick_expense_suggestions_base',
      BASE_TTL_MS,
      async () => {
        const [expensesRes, materialsRes, existingOffline] = await Promise.all([
          supabase
            .from('expenses')
            .select('title, vendor, site_id, expense_date, created_at, sites!inner(deleted_at)')
            .eq('owner_id', currentUserId)
            .is('deleted_at', null)
            .is('sites.deleted_at', null)
            .order('expense_date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(EXPENSE_BASE_LIMIT),
          supabase
            .from('materials')
            .select('name, supplier, site_id, purchase_date, created_at, sites!inner(deleted_at)')
            .eq('owner_id', currentUserId)
            .is('deleted_at', null)
            .is('sites.deleted_at', null)
            .order('created_at', { ascending: false })
            .limit(MATERIAL_BASE_LIMIT),
          offlineStorage.get<AccountSuggestionIndex>(currentUserId, SUGGESTION_CACHE_KEY),
        ]);

        if (expensesRes.error) {
          throw expensesRes.error;
        }

        const freshIndex = buildSuggestionIndexFromRows({
          expenses: (expensesRes.data ?? []) as RawExpenseSuggestionRow[],
          materials: materialsRes.error
            ? []
            : ((materialsRes.data ?? []) as RawMaterialSuggestionRow[]),
        });

        // Preserve any recently recorded offline/local entries that may not have synced yet
        const merged =
          existingOffline?.data &&
          Array.isArray(existingOffline.data.descriptions) &&
          Array.isArray(existingOffline.data.suppliers)
            ? mergeSuggestionIndexes(existingOffline.data, freshIndex)
            : freshIndex;

        await offlineStorage.set(currentUserId, SUGGESTION_CACHE_KEY, merged);
        return merged;
      },
      params?.forceRefresh ?? false,
    );

    return { index, isCached: false };
  } catch {
    const offlineIndex = await loadOfflineFallbackIndex(currentUserId);
    return { index: offlineIndex, isCached: true };
  }
}

/**
 * Runs a debounced, bounded remote search for queries >= 2 characters to surface
 * older historical matches beyond the initial 200-row base pool.
 */
export async function searchRemoteExpenseSuggestions(params: {
  field: SuggestionField;
  query: string;
  userId?: string;
}): Promise<AccountSuggestionIndex> {
  const normalizedQuery = normalizeSuggestionKey(params.query);
  if (normalizedQuery.length < 2) {
    return EMPTY_INDEX;
  }

  const currentUserId = await resolveUserId(params.userId);
  if (!currentUserId || !networkStatus.getNetworkState().isConnected) {
    return EMPTY_INDEX;
  }

  const safeTerm = sanitizeIlikeTerm(params.query);
  if (safeTerm.length < 2) {
    return EMPTY_INDEX;
  }

  try {
    return await getWithShortTtl<AccountSuggestionIndex>(
      currentUserId,
      `suggestion_search:${params.field}:${normalizedQuery}`,
      SEARCH_TTL_MS,
      async () => {
        const expCol = params.field === 'description' ? 'title' : 'vendor';
        const matCol = params.field === 'description' ? 'name' : 'supplier';

        const [expRes, matRes] = await Promise.all([
          supabase
            .from('expenses')
            .select('title, vendor, site_id, expense_date, created_at, sites!inner(deleted_at)')
            .eq('owner_id', currentUserId)
            .is('deleted_at', null)
            .is('sites.deleted_at', null)
            .ilike(expCol, `%${safeTerm}%`)
            .order('expense_date', { ascending: false })
            .limit(REMOTE_SEARCH_LIMIT),
          supabase
            .from('materials')
            .select('name, supplier, site_id, purchase_date, created_at, sites!inner(deleted_at)')
            .eq('owner_id', currentUserId)
            .is('deleted_at', null)
            .is('sites.deleted_at', null)
            .ilike(matCol, `%${safeTerm}%`)
            .order('created_at', { ascending: false })
            .limit(REMOTE_SEARCH_LIMIT),
        ]);

        if (expRes.error && matRes.error) {
          return EMPTY_INDEX;
        }

        return buildSuggestionIndexFromRows({
          expenses: expRes.error ? [] : ((expRes.data ?? []) as RawExpenseSuggestionRow[]),
          materials: matRes.error ? [] : ((matRes.data ?? []) as RawMaterialSuggestionRow[]),
        });
      },
    );
  } catch {
    return EMPTY_INDEX;
  }
}

/**
 * Updates the account-scoped suggestion cache immediately after a Quick Expense is saved,
 * so new custom descriptions and supplier names appear in future suggestions without a separate master table.
 */
export async function recordSavedExpenseSuggestions(params: {
  userId?: string;
  siteId?: string | null;
  description?: string | null;
  supplierName?: string | null;
  date?: string | null;
}): Promise<AccountSuggestionIndex> {
  const currentUserId = await resolveUserId(params.userId);
  if (!currentUserId) return EMPTY_INDEX;

  const existing = await loadOfflineFallbackIndex(currentUserId);
  const updated = recordSuggestionUsageInIndex(existing, {
    siteId: params.siteId,
    description: params.description,
    supplierName: params.supplierName,
    date: params.date,
  });

  await offlineStorage.set(currentUserId, SUGGESTION_CACHE_KEY, updated);
  invalidateRequestCache('quick_expense_suggestions_base', currentUserId);
  invalidateRequestCache('suggestion_search:', currentUserId);
  return updated;
}
