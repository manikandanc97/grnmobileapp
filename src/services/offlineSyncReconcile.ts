import type { SiteRow } from '@/types/database';

export function getOfflineStorageSafe(): typeof import('./offlineStorage').offlineStorage | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('./offlineStorage').offlineStorage ?? null;
  } catch {
    return null;
  }
}

export function getRequestCacheSafe(): typeof import('@/lib/requestCache') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/requestCache') ?? null;
  } catch {
    return null;
  }
}

function getFinanceSafe(): typeof import('@/lib/finance') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@/lib/finance') ?? null;
  } catch {
    return null;
  }
}

export async function reconcileSiteCache(userId: string, action: 'upsert' | 'delete', siteOrId: SiteRow | string): Promise<void> {
  try {
    const storage = getOfflineStorageSafe();
    const cache = getRequestCacheSafe();
    cache?.bumpMutationEpoch?.(userId, 'sites');
    if (!storage) return;
    if (action === 'delete' && typeof siteOrId === 'string') {
      await storage.remove(userId, `site_${siteOrId}`);
      const listCached = await storage.get<SiteRow[]>(userId, 'sites_list');
      if (listCached?.data) {
        await storage.set(userId, 'sites_list', listCached.data.filter((s) => s.id !== siteOrId));
      }
      await storage.remove(userId, `expenses_${siteOrId}`);
      await storage.remove(userId, `materials_${siteOrId}`);
      await storage.remove(userId, `cash_summary_${siteOrId}`);
      await storage.removeByPrefix?.(userId, `cash_tx_${siteOrId}_`);
      cache?.invalidateRequestCache?.('sites_', userId);
      cache?.invalidateRequestCache?.(`site_${siteOrId}`, userId);
      cache?.invalidateRequestCache?.('dashboard_', userId);
      return;
    }

    if (action === 'upsert' && typeof siteOrId === 'object') {
      await storage.set(userId, `site_${siteOrId.id}`, siteOrId);
      const listCached = await storage.get<SiteRow[]>(userId, 'sites_list');
      if (listCached?.data) {
        const exists = listCached.data.some((s) => s.id === siteOrId.id);
        const next = exists
          ? listCached.data.map((s) => (s.id === siteOrId.id ? siteOrId : s))
          : [siteOrId, ...listCached.data];
        await storage.set(userId, 'sites_list', next);
      }
      cache?.invalidateRequestCache?.('sites_', userId);
      cache?.invalidateRequestCache?.(`site_${siteOrId.id}`, userId);
      cache?.invalidateRequestCache?.('dashboard_', userId);
    }
  } catch {
    // Non-fatal cache reconciliation
  }
}

export async function reconcileExpenseCache(userId: string, action: 'upsert' | 'delete', rowOrId: any, siteId?: string): Promise<void> {
  try {
    const storage = getOfflineStorageSafe();
    const cache = getRequestCacheSafe();
    cache?.bumpMutationEpoch?.(userId, 'expenses');
    if (!storage) return;
    if (action === 'delete') {
      const id = String(rowOrId);
      await storage.remove(userId, `expense_${id}`);
      const keys = ['expenses_all', ...(siteId ? [`expenses_${siteId}`] : [])];
      await Promise.all(
        keys.map(async (key) => {
          const cached = await storage.get<any[]>(userId, key);
          if (cached?.data) {
            await storage.set(userId, key, cached.data.filter((e) => e.id !== id));
          }
        }),
      );
    } else if (rowOrId?.id) {
      await storage.set(userId, `expense_${rowOrId.id}`, rowOrId);
      const keys = ['expenses_all', ...(rowOrId.site_id ? [`expenses_${rowOrId.site_id}`] : [])];
      await Promise.all(
        keys.map(async (key) => {
          const cached = await storage.get<any[]>(userId, key);
          const list = cached?.data ?? [];
          const exists = list.some((e) => e.id === rowOrId.id);
          const next = exists
            ? list.map((e) => (e.id === rowOrId.id ? { ...e, ...rowOrId } : e))
            : [rowOrId, ...list];
          await storage.set(userId, key, next);
        }),
      );
    }
    cache?.invalidateRequestCache?.('expenses_', userId);
    cache?.invalidateRequestCache?.('dashboard_', userId);
  } catch {
    // Non-fatal cache reconciliation
  }
}

export async function reconcileCashCache(userId: string, action: 'upsert' | 'delete', rowOrId: any, siteId?: string): Promise<void> {
  try {
    const storage = getOfflineStorageSafe();
    const cache = getRequestCacheSafe();
    const finance = getFinanceSafe();
    cache?.bumpMutationEpoch?.(userId, 'site_cash');
    const resolvedSiteId = siteId || rowOrId?.site_id;
    if (!storage || !resolvedSiteId) return;

    const allKey = `cash_tx_${resolvedSiteId}_all_all_all`;
    const cached = await storage.get<any[]>(userId, allKey);
    let nextList = Array.isArray(cached?.data) ? [...cached.data] : [];

    if (action === 'delete') {
      nextList = nextList.filter((t) => t.id !== String(rowOrId));
    } else if (rowOrId?.id) {
      const exists = nextList.some((t) => t.id === rowOrId.id);
      nextList = exists
        ? nextList.map((t) => (t.id === rowOrId.id ? rowOrId : t))
        : [rowOrId, ...nextList];
    }

    await storage.set(userId, allKey, nextList);
    await storage.removeByPrefix?.(userId, `cash_tx_${resolvedSiteId}_`, [allKey]);

    let inwardPaise = 0;
    let outwardPaise = 0;
    const toP = finance?.toPaise ?? ((n: any) => Math.round((Number(n) || 0) * 100));
    const fromP = finance?.fromPaise ?? ((p: number) => Math.round(p) / 100);
    for (const row of nextList) {
      const amtPaise = toP(row.amount);
      if (row.transaction_type === 'INWARD') inwardPaise += amtPaise;
      else if (row.transaction_type === 'OUTWARD') outwardPaise += amtPaise;
    }
    await storage.set(userId, `cash_summary_${resolvedSiteId}`, {
      totalInward: fromP(inwardPaise),
      totalOutward: fromP(outwardPaise),
      cashOnHand: fromP(inwardPaise - outwardPaise),
    });
    cache?.invalidateRequestCache?.(`cash_tx_${resolvedSiteId}`, userId);
    cache?.invalidateRequestCache?.(`cash_summary_${resolvedSiteId}`, userId);
  } catch {
    // Non-fatal cache reconciliation
  }
}
