export type SuggestionField = 'description' | 'supplier';

export type SuggestionSource = 'expense' | 'material';

export interface SuggestionEntry {
  key: string;
  value: string;
  count: number;
  lastUsedAt: string;
  siteIds: string[];
  sources: SuggestionSource[];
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
}

export interface RawMaterialSuggestionRow {
  name?: string | null;
  supplier?: string | null;
  site_id?: string | null;
  purchase_date?: string | null;
  created_at?: string | null;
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

function upsertMapEntry(
  map: Map<string, SuggestionEntry>,
  rawValue: string | null | undefined,
  siteId: string | null | undefined,
  usedAt: string,
  source: SuggestionSource,
  increment = 1,
): void {
  const cleaned = cleanSuggestionWording(rawValue ?? '');
  if (!cleaned) return;
  const key = normalizeSuggestionKey(cleaned);
  if (!key) return;

  const cleanSiteId = (siteId ?? '').trim();
  const existing = map.get(key);

  if (!existing) {
    map.set(key, {
      key,
      value: cleaned,
      count: Math.max(1, increment),
      lastUsedAt: usedAt,
      siteIds: cleanSiteId ? [cleanSiteId] : [],
      sources: [source],
    });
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
    upsertMapEntry(descriptionMap, row.title, row.site_id, usedAt, 'expense');
    upsertMapEntry(supplierMap, row.vendor, row.site_id, usedAt, 'expense');
  }

  for (const row of params.materials ?? []) {
    const usedAt = resolveRecencyTimestamp(row.purchase_date, row.created_at);
    upsertMapEntry(descriptionMap, row.name, row.site_id, usedAt, 'material');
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
  },
): AccountSuggestionIndex {
  const descMap = new Map<string, SuggestionEntry>(
    index.descriptions.map((item) => [
      item.key,
      { ...item, siteIds: [...item.siteIds], sources: [...item.sources] },
    ]),
  );
  const supMap = new Map<string, SuggestionEntry>(
    index.suppliers.map((item) => [
      item.key,
      { ...item, siteIds: [...item.siteIds], sources: [...item.sources] },
    ]),
  );

  const usedAt = resolveRecencyTimestamp(params.date, new Date().toISOString());
  upsertMapEntry(descMap, params.description, params.siteId, usedAt, 'expense', 1);
  upsertMapEntry(supMap, params.supplierName, params.siteId, usedAt, 'expense', 1);

  return {
    descriptions: Array.from(descMap.values()),
    suppliers: Array.from(supMap.values()),
    cachedAt: new Date().toISOString(),
  };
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
