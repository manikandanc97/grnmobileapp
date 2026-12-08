-- ==============================================================================
-- Stage 8.4 (Step 1): Production Preflight Checks (READ-ONLY)
-- Target: Production (cagynfodmhcpjxyruuuh)
-- Purpose: Verify schema, permissions, storage, data integrity, negative-stock
--          groups, and financial baseline BEFORE taking backup / applying DDL.
-- Safe: 100% READ-ONLY. Does NOT modify any data or schema.
-- ==============================================================================

-- 1. Verify all 11 application tables exist & RLS is enabled on every one
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;

-- 2. Verify legacy table row counts (must be 0) & total application row counts
SELECT 'sites' AS tbl, count(*) AS row_count FROM public.sites
UNION ALL SELECT 'materials', count(*) FROM public.materials
UNION ALL SELECT 'material_movements', count(*) FROM public.material_movements
UNION ALL SELECT 'site_labor_daily', count(*) FROM public.site_labor_daily
UNION ALL SELECT 'expenses', count(*) FROM public.expenses
UNION ALL SELECT 'site_cash_transactions', count(*) FROM public.site_cash_transactions
UNION ALL SELECT 'profiles', count(*) FROM public.profiles
UNION ALL SELECT 'notifications', count(*) FROM public.notifications
UNION ALL SELECT 'workers', count(*) FROM public.workers
UNION ALL SELECT 'attendance', count(*) FROM public.attendance
UNION ALL SELECT 'payroll_records', count(*) FROM public.payroll_records
ORDER BY tbl;

-- 3. Verify financial baseline & preserved special records
SELECT
  (SELECT COALESCE(SUM(budget), 0) FROM public.sites) AS site_budgets,
  (SELECT COALESCE(SUM(total_cost), 0) FROM public.materials) AS material_purchase_costs,
  (SELECT count(*) FROM public.materials WHERE total_cost = 0) AS zero_cost_material_records,
  (SELECT COALESCE(SUM(amount), 0) FROM public.expenses) AS expenses_total,
  (SELECT COALESCE(SUM(amount), 0) FROM public.site_cash_transactions) AS cash_transactions_total;

-- 4. Verify deleted-site transaction record count (expected: 27)
SELECT
  (SELECT count(*) FROM public.materials m JOIN public.sites s ON s.id = m.site_id WHERE s.deleted_at IS NOT NULL) AS deleted_site_materials,
  (SELECT count(*) FROM public.material_movements mm JOIN public.sites s ON s.id = mm.site_id WHERE s.deleted_at IS NOT NULL) AS deleted_site_movements,
  (SELECT count(*) FROM public.site_labor_daily l JOIN public.sites s ON s.id = l.site_id WHERE s.deleted_at IS NOT NULL) AS deleted_site_labor,
  (SELECT count(*) FROM public.expenses e JOIN public.sites s ON s.id = e.site_id WHERE s.deleted_at IS NOT NULL) AS deleted_site_expenses,
  (SELECT count(*) FROM public.site_cash_transactions c JOIN public.sites s ON s.id = c.site_id WHERE s.deleted_at IS NOT NULL) AS deleted_site_cash;

-- 5. Verify 0 missing profiles, 0 NULL owners, 0 orphan/mismatched owners
SELECT 'missing_profiles' AS check_name, count(*) AS anomaly_count
FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE p.id IS NULL
UNION ALL SELECT 'null_sites_owner', count(*) FROM public.sites WHERE owner_id IS NULL
UNION ALL SELECT 'null_materials_owner', count(*) FROM public.materials WHERE owner_id IS NULL
UNION ALL SELECT 'null_movements_owner', count(*) FROM public.material_movements WHERE owner_id IS NULL
UNION ALL SELECT 'null_labor_owner', count(*) FROM public.site_labor_daily WHERE owner_id IS NULL
UNION ALL SELECT 'null_expenses_owner', count(*) FROM public.expenses WHERE owner_id IS NULL
UNION ALL SELECT 'null_cash_owner', count(*) FROM public.site_cash_transactions WHERE owner_id IS NULL
UNION ALL SELECT 'null_notifications_user', count(*) FROM public.notifications WHERE user_id IS NULL
UNION ALL SELECT 'materials_site_mismatch', count(*) FROM public.materials m LEFT JOIN public.sites s ON s.id = m.site_id WHERE s.id IS NULL OR m.owner_id IS DISTINCT FROM s.owner_id
UNION ALL SELECT 'movements_site_mismatch', count(*) FROM public.material_movements mm LEFT JOIN public.sites s ON s.id = mm.site_id WHERE s.id IS NULL OR mm.owner_id IS DISTINCT FROM s.owner_id
UNION ALL SELECT 'labor_site_mismatch', count(*) FROM public.site_labor_daily l LEFT JOIN public.sites s ON s.id = l.site_id WHERE s.id IS NULL OR l.owner_id IS DISTINCT FROM s.owner_id
UNION ALL SELECT 'expenses_site_mismatch', count(*) FROM public.expenses e LEFT JOIN public.sites s ON s.id = e.site_id WHERE s.id IS NULL OR e.owner_id IS DISTINCT FROM s.owner_id
UNION ALL SELECT 'cash_site_mismatch', count(*) FROM public.site_cash_transactions c LEFT JOIN public.sites s ON s.id = c.site_id WHERE s.id IS NULL OR c.owner_id IS DISTINCT FROM s.owner_id
UNION ALL SELECT 'notifications_site_mismatch', count(*) FROM public.notifications n LEFT JOIN public.sites s ON s.id = n.site_id WHERE n.site_id IS NOT NULL AND (s.id IS NULL OR n.user_id IS DISTINCT FROM s.owner_id);

-- 6. Negative-stock audit using exact 018/019 inventory calculation logic
--    (Expected: 0 active-site negative groups; 1 deleted-site negative group preserved)
WITH mat_sum AS (
  SELECT
    m.owner_id,
    m.site_id,
    lower(trim(m.name)) AS norm_name,
    lower(trim(m.unit)) AS norm_unit,
    SUM(COALESCE(m.quantity, m.received, 0)) AS purchased_qty,
    SUM(COALESCE(m.used, 0)) AS legacy_used_qty,
    SUM(COALESCE(m.quantity, m.received, 0) - COALESCE(m.used, 0)) AS net
  FROM public.materials m
  WHERE m.deleted_at IS NULL
  GROUP BY 1, 2, 3, 4
),
mv_sum AS (
  SELECT
    mv.owner_id,
    mv.site_id,
    lower(trim(mv.material_name)) AS norm_name,
    lower(trim(mv.unit)) AS norm_unit,
    SUM(CASE WHEN mv.movement_type IN ('RETURN', 'ADJUSTMENT') THEN mv.quantity ELSE 0 END) AS mv_added,
    SUM(CASE WHEN mv.movement_type = 'USAGE' THEN mv.quantity ELSE 0 END) AS mv_used,
    SUM(
      CASE
        WHEN mv.movement_type = 'USAGE' THEN -mv.quantity
        WHEN mv.movement_type IN ('RETURN', 'ADJUSTMENT') THEN mv.quantity
        ELSE 0
      END
    ) AS net
  FROM public.material_movements mv
  GROUP BY 1, 2, 3, 4
),
combined AS (
  SELECT
    COALESCE(m.owner_id, mv.owner_id) AS owner_id,
    COALESCE(m.site_id, mv.site_id) AS site_id,
    (s.deleted_at IS NOT NULL) AS is_site_deleted,
    COALESCE(m.norm_name, mv.norm_name) AS material_name,
    COALESCE(m.norm_unit, mv.norm_unit) AS unit,
    COALESCE(m.net, 0) + COALESCE(mv.net, 0) AS net_available
  FROM mat_sum m
  FULL OUTER JOIN mv_sum mv
    ON mv.owner_id = m.owner_id
   AND mv.site_id = m.site_id
   AND mv.norm_name = m.norm_name
   AND mv.norm_unit = m.norm_unit
  LEFT JOIN public.sites s
    ON s.id = COALESCE(m.site_id, mv.site_id)
)
SELECT
  count(*) AS total_stock_groups,
  count(*) FILTER (WHERE net_available < 0 AND NOT is_site_deleted) AS active_site_negative_groups,
  count(*) FILTER (WHERE net_available < 0 AND is_site_deleted) AS deleted_site_negative_groups
FROM combined;

-- 7. Verify notifications column-level permissions, Realtime, and private site-images bucket
SELECT
  has_column_privilege('authenticated', 'public.notifications', 'read', 'UPDATE') AS auth_can_update_read,
  has_column_privilege('authenticated', 'public.notifications', 'title', 'UPDATE') AS auth_can_update_title,
  (SELECT relreplident FROM pg_class WHERE oid = 'public.notifications'::regclass) AS notifications_replident,
  EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) AS notifications_in_realtime,
  (SELECT public FROM storage.buckets WHERE id = 'site-images') AS site_images_is_public,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) LIKE '%site-images%') AS site_images_policy_count;

-- 8. Verify invalid movement quantities (0) & invalid material categories (0)
SELECT
  (SELECT count(*) FROM public.material_movements
   WHERE quantity IS NULL
      OR NOT (quantity > '-Infinity'::numeric AND quantity < 'Infinity'::numeric)
      OR (movement_type IN ('USAGE', 'RETURN') AND quantity <= 0)
      OR (movement_type = 'ADJUSTMENT' AND quantity = 0)) AS invalid_movement_quantities,
  (SELECT count(*) FROM public.materials
   WHERE char_length(btrim(regexp_replace(regexp_replace(category, '[\x00-\x1F\x7F]', '', 'g'), '\s+', ' ', 'g'))) NOT BETWEEN 2 AND 40) AS invalid_material_categories;
