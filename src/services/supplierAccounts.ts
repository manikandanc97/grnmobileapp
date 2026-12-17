import { buildUnifiedLedgerEntries } from '@/lib/siteAccounts';
import {
  filterOwnerScopedSupplierEntries,
  type SupplierLedgerEntry,
} from '@/lib/supplierAccounts';
import { getExpensesWithCache } from '@/services/expenses';
import { getMaterialsWithCache } from '@/services/materials';
import type { MaterialItem } from '@/types/dashboard';
import type { MaterialRow } from '@/types/database';

export interface CrossSiteSupplierLedgerResult {
  entries: SupplierLedgerEntry[];
  isCached: boolean;
  cachedAt: string | null;
}

function toMaterialRow(item: MaterialItem, ownerId: string): MaterialRow {
  return {
    id: item.id,
    owner_id: ownerId,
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
  };
}

/**
 * Fetches cross-site supplier-attributed ledger entries (expenses + legacy materials)
 * across the authenticated owner's active sites using existing offline-capable caches.
 */
export async function getCrossSiteSupplierLedger(params: {
  userId?: string;
  sites: readonly { id: string; name: string }[];
  forceRefresh?: boolean;
}): Promise<CrossSiteSupplierLedgerResult> {
  const { userId, sites, forceRefresh = false } = params;

  const [expensesRes, materialsRes] = await Promise.all([
    getExpensesWithCache(undefined, userId, forceRefresh),
    getMaterialsWithCache(undefined, userId, forceRefresh),
  ]);

  const resolvedOwnerId = expensesRes.data[0]?.owner_id ?? userId ?? '';
  const materialRows: MaterialRow[] = materialsRes.data.map((item) =>
    toMaterialRow(item, resolvedOwnerId),
  );

  const unifiedEntries = buildUnifiedLedgerEntries({
    expenses: expensesRes.data,
    materials: materialRows,
  });

  const allowedSiteIds = new Set(sites.map((s) => s.id));
  const siteNameById = new Map<string, string>(sites.map((s) => [s.id, s.name]));

  // Fallback site names from joined expense/material rows if not in sites list
  for (const exp of expensesRes.data) {
    if (exp.site_id && exp.sites?.name && !siteNameById.has(exp.site_id)) {
      siteNameById.set(exp.site_id, exp.sites.name);
    }
  }
  for (const mat of materialsRes.data) {
    if (mat.siteId && mat.siteName && !siteNameById.has(mat.siteId)) {
      siteNameById.set(mat.siteId, mat.siteName);
    }
  }

  const entries = filterOwnerScopedSupplierEntries({
    entries: unifiedEntries,
    ownerId: userId,
    allowedSiteIds: sites.length > 0 ? allowedSiteIds : undefined,
    siteNameById,
  });

  const cachedTimestamps = [expensesRes.cachedAt, materialsRes.cachedAt].filter(
    (ts): ts is string => Boolean(ts),
  );

  return {
    entries,
    isCached: Boolean(expensesRes.isCached || materialsRes.isCached),
    cachedAt: cachedTimestamps[0] ?? null,
  };
}
