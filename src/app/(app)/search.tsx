import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
} from 'react-native';
import { router } from 'expo-router';
import { Package, Boxes, ReceiptIndianRupee, MapPin } from 'lucide-react-native';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SearchBar } from '@/components/ui/SearchBar';
import { Money } from '@/components/ui/Money';
import { SearchResultsSkeleton } from '@/components/skeletons/DetailAndFormSkeletons';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { supabase } from '@/lib/supabase';
import { getMaterialMovements, computeSiteStockSummary, transformMaterialRow } from '@/services/materials';
import { formatCurrency } from '@/lib/finance';
import { buildPostgrestIlikeOrFilter } from '@/lib/searchFilter';
import { parseAppError } from '@/lib/errorHandler';
import { Colors, Spacing, Typography, Radius, Shadows } from '@/constants/theme';

type SearchTab = 'purchase' | 'stock' | 'expense';

interface SearchResultItem {
  id: string;
  kind: SearchTab;
  title: string;
  siteId: string;
  siteName: string;
  date: string;
  quantityText?: string;
  rateText?: string;
  amount: number;
}

const PAGE_SIZE = 20;

export default function SmartSearchScreen() {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SearchTab>('purchase');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRequestIdRef = useRef(0);
  const cursorRef = useRef<{ sortKey: string; id: string } | null>(null);
  const stockAllRef = useRef<SearchResultItem[]>([]);
  const isFetchingMoreRef = useRef(false);

  // 300ms debounce
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchSearchPage = useCallback(
    async (cursor: { sortKey: string; id: string } | null): Promise<{
      items: SearchResultItem[];
      hasMore: boolean;
      nextCursor: { sortKey: string; id: string } | null;
    }> => {
      const q = debouncedQuery;
      if (activeTab === 'purchase') {
        let req = supabase
          .from('materials')
          .select(
            'id, site_id, name, category, quantity, unit, status, used, received, unit_price, total_cost, supplier, purchase_date, last_updated, created_at, sites!inner(name, deleted_at)',
          )
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(PAGE_SIZE + 1);
        const orFilter = buildPostgrestIlikeOrFilter(['name', 'supplier', 'category'], q);
        if (orFilter) {
          req = req.or(orFilter);
        }
        if (cursor) {
          req = req.or(
            `created_at.lt.${cursor.sortKey},and(created_at.eq.${cursor.sortKey},id.lt.${cursor.id})`,
          );
        }
        const { data, error } = await req;
        if (error) throw error;
        const rows = data || [];
        const more = rows.length > PAGE_SIZE;
        const sliced = more ? rows.slice(0, PAGE_SIZE) : rows;
        const last = sliced[sliced.length - 1] as { created_at?: string; id?: string } | undefined;
        const items: SearchResultItem[] = sliced.map((row) => {
          const item = transformMaterialRow(row as any);
          return {
            id: item.id,
            kind: 'purchase',
            title: item.name,
            siteId: item.siteId,
            siteName: item.siteName,
            date: item.purchaseDate || item.lastUpdated,
            quantityText: `${item.quantity} ${item.unit}`,
            rateText: item.unitPrice > 0 ? `@ ${formatCurrency(item.unitPrice)}` : undefined,
            amount: item.totalCost,
          };
        });
        return {
          items,
          hasMore: more,
          nextCursor: more && last?.created_at && last?.id ? { sortKey: last.created_at, id: last.id } : null,
        };
      } else if (activeTab === 'stock') {
        let req = supabase
          .from('materials')
          .select('id, site_id, name, category, quantity, unit, used, received, unit_price, total_cost, sites!inner(name, deleted_at)')
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .limit(200);
        const orFilter = buildPostgrestIlikeOrFilter(['name', 'category'], q);
        if (orFilter) {
          req = req.or(orFilter);
        }
        const [matRes, movements] = await Promise.all([req, getMaterialMovements()]);
        if (matRes.error) throw matRes.error;
        const items = (matRes.data || []).map((row) => transformMaterialRow(row as any));
        const stock = computeSiteStockSummary(items, movements);
        const mapped: SearchResultItem[] = stock.map((s) => ({
          id: s.key,
          kind: 'stock',
          title: s.name,
          siteId: s.siteId,
          siteName: s.siteName,
          date: s.category,
          quantityText: `${s.availableQuantity} ${s.unit} available`,
          rateText: s.latestUnitPrice > 0 ? `Latest ${formatCurrency(s.latestUnitPrice)}` : undefined,
          amount: s.totalPurchaseCost,
        }));
        stockAllRef.current = mapped;
        return {
          items: mapped.slice(0, PAGE_SIZE),
          hasMore: mapped.length > PAGE_SIZE,
          nextCursor: null,
        };
      } else {
        let req = supabase
          .from('expenses')
          .select('id, site_id, title, category, amount, payment_status, expense_date, sites!inner(name, deleted_at)')
          .is('deleted_at', null)
          .is('sites.deleted_at', null)
          .order('expense_date', { ascending: false })
          .order('id', { ascending: false })
          .limit(PAGE_SIZE + 1);
        const orFilter = buildPostgrestIlikeOrFilter(['title', 'category', 'vendor', 'notes'], q);
        if (orFilter) {
          req = req.or(orFilter);
        }
        if (cursor) {
          req = req.or(
            `expense_date.lt.${cursor.sortKey},and(expense_date.eq.${cursor.sortKey},id.lt.${cursor.id})`,
          );
        }
        const { data, error } = await req;
        if (error) throw error;
        const rows = data || [];
        const more = rows.length > PAGE_SIZE;
        const sliced = more ? rows.slice(0, PAGE_SIZE) : rows;
        const last = sliced[sliced.length - 1] as { expense_date?: string; id?: string } | undefined;
        const items: SearchResultItem[] = sliced.map((e: any) => {
          const siteName = Array.isArray(e.sites) ? e.sites[0]?.name : e.sites?.name;
          return {
            id: e.id,
            kind: 'expense',
            title: e.title || e.category,
            siteId: e.site_id,
            siteName: siteName || 'Unknown Site',
            date: e.expense_date,
            quantityText: e.category,
            rateText: e.payment_status,
            amount: Number(e.amount || 0),
          };
        });
        return {
          items,
          hasMore: more,
          nextCursor: more && last?.expense_date && last?.id ? { sortKey: last.expense_date, id: last.id } : null,
        };
      }
    },
    [debouncedQuery, activeTab],
  );

  const runSearch = useCallback(async () => {
    const myRequestId = ++searchRequestIdRef.current;
    setLoading(true);
    setSearchError(null);
    cursorRef.current = null;
    setHasMore(false);
    try {
      const page = await fetchSearchPage(null);
      if (searchRequestIdRef.current !== myRequestId) return;
      cursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      setResults(page.items);
    } catch (err) {
      if (searchRequestIdRef.current !== myRequestId) return;
      setResults([]);
      setSearchError(parseAppError(err, 'Unable to complete search. Please try again.').message);
    } finally {
      if (searchRequestIdRef.current === myRequestId) {
        setLoading(false);
      }
    }
  }, [fetchSearchPage]);

  const loadMoreResults = useCallback(async () => {
    if (loading || loadingMore || !hasMore || isFetchingMoreRef.current) return;
    if (activeTab === 'stock') {
      const nextSlice = stockAllRef.current.slice(results.length, results.length + PAGE_SIZE);
      setResults((prev) => [...prev, ...nextSlice]);
      setHasMore(results.length + nextSlice.length < stockAllRef.current.length);
      return;
    }
    if (!cursorRef.current) return;
    const myRequestId = searchRequestIdRef.current;
    isFetchingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchSearchPage(cursorRef.current);
      if (searchRequestIdRef.current !== myRequestId) return;
      cursorRef.current = page.nextCursor;
      setHasMore(page.hasMore);
      setResults((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...page.items.filter((r) => !seen.has(r.id))];
      });
    } catch {
      // Non-fatal pagination error
    } finally {
      setLoadingMore(false);
      isFetchingMoreRef.current = false;
    }
  }, [loading, loadingMore, hasMore, activeTab, results.length, fetchSearchPage]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void runSearch();
  }, [runSearch]);

  const handlePressResult = (item: SearchResultItem) => {
    if (item.kind === 'purchase' || item.kind === 'stock') {
      router.push({ pathname: '/(app)/materials', params: { siteId: item.siteId } } as never);
    } else {
      router.push({ pathname: '/(app)/expenses/[id]', params: { id: item.id } } as never);
    }
  };

  const TabIcon = useMemo(() => {
    if (activeTab === 'purchase') return Package;
    if (activeTab === 'stock') return Boxes;
    return ReceiptIndianRupee;
  }, [activeTab]);

  return (
    <ScreenWrapper>
      <ScreenHeader title="Smart Search" subtitle="Materials, stock & expenses" showBack />

      <View style={styles.controlsWrap}>
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Search Cement, Steel, Transport..."
          onClear={() => setQuery('')}
        />

        <View style={styles.tabRow}>
          {(
            [
              { key: 'purchase', label: 'Purchase' },
              { key: 'stock', label: 'Stock' },
              { key: 'expense', label: 'Expense' },
            ] as { key: SearchTab; label: string }[]
          ).map((t) => {
            const active = activeTab === t.key;
            return (
              <Pressable
                key={t.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={t.label}
                onPress={() => {
                  if (t.key !== activeTab) {
                    setActiveTab(t.key);
                    cursorRef.current = null;
                    setHasMore(false);
                    setResults([]);
                  }
                }}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading && results.length === 0 ? (
        <SearchResultsSkeleton count={4} />
      ) : searchError ? (
        <ErrorState
          title="Search failed"
          message={searchError}
          onRetry={() => void runSearch()}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={7}
          contentContainerStyle={styles.listContent}
          onEndReached={() => {
            if (hasMore && !loadingMore) {
              void loadMoreResults();
            }
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <SearchResultsSkeleton count={2} /> : null}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => handlePressResult(item)}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <View style={styles.iconBox}>
                <TabIcon size={18} color={Colors.light.brand} />
              </View>
              <View style={styles.info}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {item.date}
                  {item.quantityText ? ` • ${item.quantityText}` : ''}
                  {item.rateText ? ` • ${item.rateText}` : ''}
                </Text>
                <View style={styles.siteRow}>
                  <MapPin size={11} color={Colors.light.textSecondary} />
                  <Text style={styles.siteText} numberOfLines={1}>
                    {item.siteName}
                  </Text>
                </View>
              </View>
              <Money amount={item.amount} style={styles.amount} />
            </Pressable>
          )}
          ListEmptyComponent={
            <EmptyState
              title="No matching records"
              description={
                debouncedQuery
                  ? `No ${activeTab} records matched "${debouncedQuery}".`
                  : `Type a material or expense name to search.`
              }
            />
          }
        />
      )}
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  controlsWrap: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
    gap: 8,
    backgroundColor: Colors.light.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  tabRow: { flexDirection: 'row', gap: 8 },
  tabBtn: {
    flex: 1,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: { backgroundColor: Colors.light.brand, borderColor: Colors.light.brand },
  tabText: { ...Typography.caption, fontWeight: '700', color: Colors.light.textSecondary },
  tabTextActive: { color: Colors.light.onPrimary },
  loadingWrap: { padding: Spacing.md, gap: 10 },
  listContent: { padding: Spacing.md, gap: 10, paddingBottom: Spacing.xl },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  pressed: { opacity: 0.78 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, gap: 2 },
  title: { ...Typography.cardTitle, fontSize: 15, color: Colors.light.text },
  meta: { ...Typography.caption, color: Colors.light.textSecondary },
  siteRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  siteText: { ...Typography.caption, fontSize: 11, color: Colors.light.brand, fontWeight: '600' },
  amount: { ...Typography.cardTitle, fontWeight: '700', color: Colors.light.brand },
});
