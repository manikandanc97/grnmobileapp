export type SuggestionField = 'description' | 'supplier';

export type SuggestionSource = 'expense' | 'material';

export interface UnitRateSnapshot {
  unit?: string;
  rate?: number;
  usedAt: string;
}

export interface SuggestionEntry {
  key: string;
  value: string;
  count: number;
  lastUsedAt: string;
  siteIds: string[];
  sources: SuggestionSource[];
  lastUnit?: string;
  lastRate?: number;
  lastRateUsedAt?: string;
  siteUnitRates?: Record<string, UnitRateSnapshot>;
}

export interface AccountSuggestionIndex {
  descriptions: SuggestionEntry[];
  suppliers: SuggestionEntry[];
  cachedAt: string;
}

export type SuggestionMatchType = 'recent' | 'prefix' | 'partial';

export interface RankedSuggestion extends SuggestionEntry {
  isCurrentSite: boolean;
  matchType: SuggestionMatchType;
}

export interface RawExpenseSuggestionRow {
  title?: string | null;
  vendor?: string | null;
  site_id?: string | null;
  expense_date?: string | null;
  created_at?: string | null;
  entry_mode?: string | null;
  unit?: string | null;
  rate?: number | null;
}

export interface RawMaterialSuggestionRow {
  name?: string | null;
  supplier?: string | null;
  site_id?: string | null;
  purchase_date?: string | null;
  created_at?: string | null;
  unit?: string | null;
  unit_price?: number | null;
}

export const DEFAULT_SUGGESTION_LIMIT = 6;

/**
 * Normalizes whitespace and case for suggestion deduplication and matching only.
 * Never use this value as the displayed/saved wording.
 */
export function normalizeSuggestionKey(raw: string): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Trims outer whitespace while preserving the original saved wording and internal spacing.
 */
export function cleanSuggestionWording(raw: string): string {
  return (raw ?? '').trim();
}

function resolveRecencyTimestamp(primary?: string | null, fallback?: string | null): string {
  const p = (primary ?? '').trim();
  if (p) return p;
  const f = (fallback ?? '').trim();
  if (f) return f;
  return '';
}

function normalizeUnitValue(raw?: string | null): string | undefined {
  const trimmed = (raw ?? '').trim();
  return trimmed ? trimmed : undefined;
}

function normalizeRateValue(raw?: number | null): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function applyUnitRateToEntry(
  entry: SuggestionEntry,
  siteId: string,
  usedAt: string,
  unit?: string,
  rate?: number,
): void {
  if (!unit && rate === undefined) return;
  if (usedAt && (!entry.lastRateUsedAt || usedAt >= entry.lastRateUsedAt)) {
    entry.lastRateUsedAt = usedAt;
    if (unit) entry.lastUnit = unit;
    if (rate !== undefined) entry.lastRate = rate;
  } else {
    if (!entry.lastUnit && unit) entry.lastUnit = unit;
    if (entry.lastRate === undefined && rate !== undefined) entry.lastRate = rate;
  }

  if (siteId) {
    if (!entry.siteUnitRates) entry.siteUnitRates = {};
    const prevSite = entry.siteUnitRates[siteId];
    if (!prevSite || (usedAt && (!prevSite.usedAt || usedAt >= prevSite.usedAt))) {
      entry.siteUnitRates[siteId] = {
        unit: unit ?? prevSite?.unit,
        rate: rate ?? prevSite?.rate,
        usedAt,
      };
    }
  }
}

function upsertMapEntry(
  map: Map<string, SuggestionEntry>,
  rawValue: string | null | undefined,
  siteId: string | null | undefined,
  usedAt: string,
  source: SuggestionSource,
  increment = 1,
  unitRate?: { unit?: string; rate?: number },
): void {
  const cleaned = cleanSuggestionWording(rawValue ?? '');
  if (!cleaned) return;
  const key = normalizeSuggestionKey(cleaned);
  if (!key) return;

  const cleanSiteId = (siteId ?? '').trim();
  const unit = normalizeUnitValue(unitRate?.unit);
  const rate = normalizeRateValue(unitRate?.rate);
  const existing = map.get(key);

  if (!existing) {
    const entry: SuggestionEntry = {
      key,
      value: cleaned,
      count: Math.max(1, increment),
      lastUsedAt: usedAt,
      siteIds: cleanSiteId ? [cleanSiteId] : [],
      sources: [source],
    };
    applyUnitRateToEntry(entry, cleanSiteId, usedAt, unit, rate);
    map.set(key, entry);
    return;
  }

  existing.count += Math.max(1, increment);

  // Preserve the most recently saved original wording for this normalized key
  if (usedAt && (!existing.lastUsedAt || usedAt >= existing.lastUsedAt)) {
    existing.lastUsedAt = usedAt;
    existing.value = cleaned;
  }

  if (cleanSiteId && !existing.siteIds.includes(cleanSiteId)) {
    existing.siteIds.push(cleanSiteId);
  }
  if (!existing.sources.includes(source)) {
    existing.sources.push(source);
  }
  applyUnitRateToEntry(existing, cleanSiteId, usedAt, unit, rate);
}

/**
 * Builds a deduplicated, account-scoped suggestion index from bounded expense and material rows.
 */
export function buildSuggestionIndexFromRows(params: {
  expenses?: RawExpenseSuggestionRow[];
  materials?: RawMaterialSuggestionRow[];
  cachedAt?: string;
}): AccountSuggestionIndex {
  const descriptionMap = new Map<string, SuggestionEntry>();
  const supplierMap = new Map<string, SuggestionEntry>();

  for (const row of params.expenses ?? []) {
    const usedAt = resolveRecencyTimestamp(row.expense_date, row.created_at);
    const hasQuantityRate = row.entry_mode === 'quantity_rate' || Boolean(row.unit) || (row.rate ?? 0) > 0;
    upsertMapEntry(
      descriptionMap,
      row.title,
      row.site_id,
      usedAt,
      'expense',
      1,
      hasQuantityRate ? { unit: row.unit ?? undefined, rate: row.rate ?? undefined } : undefined,
    );
    upsertMapEntry(supplierMap, row.vendor, row.site_id, usedAt, 'expense');
  }

  for (const row of params.materials ?? []) {
    const usedAt = resolveRecencyTimestamp(row.purchase_date, row.created_at);
    upsertMapEntry(
      descriptionMap,
      row.name,
      row.site_id,
      usedAt,
      'material',
      1,
      { unit: row.unit ?? undefined, rate: row.unit_price ?? undefined },
    );
    upsertMapEntry(supplierMap, row.supplier, row.site_id, usedAt, 'material');
  }

  return {
    descriptions: Array.from(descriptionMap.values()),
    suppliers: Array.from(supplierMap.values()),
    cachedAt: params.cachedAt ?? new Date().toISOString(),
  };
}

/**
 * Merges a newly saved or remotely fetched set of suggestions into an existing index.
 */
export function mergeSuggestionIndexes(
  base: AccountSuggestionIndex,
  incoming: AccountSuggestionIndex,
): AccountSuggestionIndex {
  const descMap = new Map<string, SuggestionEntry>();
  const supMap = new Map<string, SuggestionEntry>();

  const seed = (target: Map<string, SuggestionEntry>, list: SuggestionEntry[]) => {
    for (const item of list) {
      target.set(item.key, {
        ...item,
        siteIds: [...item.siteIds],
        sources: [...item.sources],
      });
    }
  };

  const mergeInto = (target: Map<string, SuggestionEntry>, list: SuggestionEntry[]) => {
    for (const item of list) {
      const existing = target.get(item.key);
      if (!existing) {
        target.set(item.key, {
          ...item,
          siteIds: [...item.siteIds],
          sources: [...item.sources],
        });
        continue;
      }
      existing.count = Math.max(existing.count, item.count);
      if (item.lastUsedAt && (!existing.lastUsedAt || item.lastUsedAt >= existing.lastUsedAt)) {
        existing.lastUsedAt = item.lastUsedAt;
        existing.value = item.value;
      }
      for (const sid of item.siteIds) {
        if (sid && !existing.siteIds.includes(sid)) {
          existing.siteIds.push(sid);
        }
      }
      for (const src of item.sources) {
        if (!existing.sources.includes(src)) {
          existing.sources.push(src);
        }
      }
      if (item.lastUnit || item.lastRate !== undefined) {
        applyUnitRateToEntry(
          existing,
          '',
          item.lastRateUsedAt ?? item.lastUsedAt,
          item.lastUnit,
          item.lastRate,
        );
      }
      if (item.siteUnitRates) {
        for (const [sid, snap] of Object.entries(item.siteUnitRates)) {
          applyUnitRateToEntry(existing, sid, snap.usedAt, snap.unit, snap.rate);
        }
      }
    }
  };

  seed(descMap, base.descriptions);
  seed(supMap, base.suppliers);
  mergeInto(descMap, incoming.descriptions);
  mergeInto(supMap, incoming.suppliers);

  return {
    descriptions: Array.from(descMap.values()),
    suppliers: Array.from(supMap.values()),
    cachedAt: incoming.cachedAt || base.cachedAt,
  };
}

/**
 * Updates an account suggestion index immediately after a Quick Expense is saved,
 * ensuring newly entered custom descriptions and suppliers appear in subsequent suggestions.
 */
export function recordSuggestionUsageInIndex(
  index: AccountSuggestionIndex,
  params: {
    siteId?: string | null;
    description?: string | null;
    supplierName?: string | null;
    date?: string | null;
    unit?: string | null;
    rate?: number | null;
  },
): AccountSuggestionIndex {
  const descMap = new Map<string, SuggestionEntry>(
    index.descriptions.map((item) => [
      item.key,
      {
        ...item,
        siteIds: [...item.siteIds],
        sources: [...item.sources],
        siteUnitRates: item.siteUnitRates ? { ...item.siteUnitRates } : undefined,
      },
    ]),
  );
  const supMap = new Map<string, SuggestionEntry>(
    index.suppliers.map((item) => [
      item.key,
      { ...item, siteIds: [...item.siteIds], sources: [...item.sources] },
    ]),
  );

  const usedAt = resolveRecencyTimestamp(params.date, new Date().toISOString());
  upsertMapEntry(
    descMap,
    params.description,
    params.siteId,
    usedAt,
    'expense',
    1,
    { unit: params.unit ?? undefined, rate: params.rate ?? undefined },
  );
  upsertMapEntry(supMap, params.supplierName, params.siteId, usedAt, 'expense', 1);

  return {
    descriptions: Array.from(descMap.values()),
    suppliers: Array.from(supMap.values()),
    cachedAt: new Date().toISOString(),
  };
}

export interface MaterialUnitRateSuggestion {
  unit?: string;
  rate?: number;
  isCurrentSite: boolean;
}

/**
 * Returns the most recent relevant unit and rate for an exact description match
 * (preferring the active site's history when available, within the same owner's accessible sites).
 */
export function getExactMaterialRateSuggestion(
  entries: SuggestionEntry[],
  description: string,
  currentSiteId?: string | null,
): MaterialUnitRateSuggestion | null {
  const key = normalizeSuggestionKey(description);
  if (!key) return null;

  const entry = entries.find((item) => item.key === key);
  if (!entry) return null;

  const siteId = (currentSiteId ?? '').trim();
  const siteSnap = siteId ? entry.siteUnitRates?.[siteId] : undefined;
  if (siteSnap && (siteSnap.unit || (siteSnap.rate !== undefined && siteSnap.rate > 0))) {
    return {
      unit: siteSnap.unit,
      rate: siteSnap.rate,
      isCurrentSite: true,
    };
  }

  if (entry.lastUnit || (entry.lastRate !== undefined && entry.lastRate > 0)) {
    return {
      unit: entry.lastUnit,
      rate: entry.lastRate,
      isCurrentSite: false,
    };
  }

  return null;
}

/**
 * Ranks suggestions for a field:
 * 1. Prefix matches before partial substring matches (or recent/frequent when query is empty)
 * 2. Current site history before other accessible sites
 * 3. Higher usage frequency
 * 4. More recent usage
 * 5. Alphabetical tie-breaker
 */
export function rankSuggestions(
  entries: SuggestionEntry[],
  query: string,
  currentSiteId?: string | null,
  limit = DEFAULT_SUGGESTION_LIMIT,
): RankedSuggestion[] {
  const normalizedQuery = normalizeSuggestionKey(query);
  const activeSiteId = (currentSiteId ?? '').trim();
  const maxItems = Math.max(1, limit);

  const ranked: RankedSuggestion[] = [];

  for (const entry of entries) {
    const isCurrentSite = Boolean(activeSiteId && entry.siteIds.includes(activeSiteId));

    if (!normalizedQuery) {
      ranked.push({
        ...entry,
        isCurrentSite,
        matchType: 'recent',
      });
      continue;
    }

    if (entry.key.startsWith(normalizedQuery)) {
      ranked.push({
        ...entry,
        isCurrentSite,
        matchType: 'prefix',
      });
    } else if (entry.key.includes(normalizedQuery)) {
      ranked.push({
        ...entry,
        isCurrentSite,
        matchType: 'partial',
      });
    }
  }

  const matchTier = (m: SuggestionMatchType): number => {
    if (m === 'prefix') return 0;
    if (m === 'recent') return 0;
    return 1;
  };

  ranked.sort((a, b) => {
    const tierDiff = matchTier(a.matchType) - matchTier(b.matchType);
    if (tierDiff !== 0) return tierDiff;

    if (a.isCurrentSite !== b.isCurrentSite) {
      return a.isCurrentSite ? -1 : 1;
    }

    if (a.count !== b.count) {
      return b.count - a.count;
    }

    if (a.lastUsedAt !== b.lastUsedAt) {
      return b.lastUsedAt.localeCompare(a.lastUsedAt);
    }

    return a.value.localeCompare(b.value);
  });

  return ranked.slice(0, maxItems);
}
