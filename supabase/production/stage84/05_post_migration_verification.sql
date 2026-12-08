-- ==============================================================================
-- Stage 8.4 (Step 5): Post-Migration Verification (READ-ONLY)
-- Target: Production (cagynfodmhcpjxyruuuh) after Step 4
-- Safe: 100% READ-ONLY. Verifies financial baseline, record preservation,
--       RLS policies, permissions, triggers, functions, and indexes.
-- ==============================================================================

-- 1. Verify financial baseline & preserved special records
SELECT
  (SELECT COALESCE(SUM(budget), 0) FROM public.sites) AS site_budgets,               -- expect 18770000
  (SELECT COALESCE(SUM(total_cost), 0) FROM public.materials) AS material_costs,    -- expect 245920
  (SELECT count(*) FROM public.materials WHERE total_cost = 0) AS zero_cost_mats,   -- expect 1
  (SELECT COALESCE(SUM(amount), 0) FROM public.expenses) AS expenses_total,         -- expect 17250
  (SELECT COALESCE(SUM(amount), 0) FROM public.site_cash_transactions) AS cash_total; -- expect 15000

-- 2. Verify record counts (expect 122 total, 27 on deleted sites, 0 in legacy tables)
SELECT
  (SELECT count(*) FROM public.sites)
  + (SELECT count(*) FROM public.materials)
  + (SELECT count(*) FROM public.material_movements)
  + (SELECT count(*) FROM public.site_labor_daily)
  + (SELECT count(*) FROM public.expenses)
  + (SELECT count(*) FROM public.site_cash_transactions)
  + (SELECT count(*) FROM public.profiles)
  + (SELECT count(*) FROM public.notifications)
  + (SELECT count(*) FROM public.workers)
  + (SELECT count(*) FROM public.attendance)
  + (SELECT count(*) FROM public.payroll_records) AS total_records,
  (SELECT count(*) FROM public.workers) AS workers_count,
  (SELECT count(*) FROM public.attendance) AS attendance_count,
  (SELECT count(*) FROM public.payroll_records) AS payroll_count;

-- 3. Verify notifications UPDATE(read) only, Realtime, and private site-images bucket preserved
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

-- 4. Verify site_labor_daily has exactly 4 clean policies (no duplicate 017/018 names)
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'site_labor_daily'
ORDER BY cmd, policyname;

-- 5. Verify new columns, defaults, and constraints
SELECT
  (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='material_movements' AND column_name='owner_id') AS mm_owner_default,
  (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='site_cash_transactions' AND column_name='owner_id') AS cash_owner_default,
  (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='site_labor_daily' AND column_name='owner_id') AS labor_owner_default,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='material_movements' AND column_name='idempotency_key') AS has_idempotency_key,
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.material_movements'::regclass AND conname='chk_material_movements_quantity_by_type') AS mv_qty_check,
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.materials'::regclass AND conname='materials_category_check') AS mat_cat_check;

-- 6. Verify all 018/019/021 functions: SECURITY INVOKER, search_path, and least-privilege grants
SELECT
  p.proname,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_params,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'bind_notification_owner', 'update_updated_at_column',
    'enforce_authenticated_owner', 'enforce_active_owned_site',
    'enforce_active_owned_worker', 'acquire_material_group_locks',
    'compute_material_group_net_stock', 'validate_material_movement_stock',
    'validate_material_stock_mutation', 'record_material_movement_atomic',
    'soft_delete_site_atomic', 'compute_labor_role_shifts',
    'get_site_cash_summary', 'get_site_stock_summary',
    'get_dashboard_summary', 'normalize_material_category'
  )
ORDER BY p.proname;

-- 7. Verify all 10 new indexes exist and are valid
SELECT
  i.relname AS index_name,
  t.relname AS table_name,
  ix.indisvalid,
  ix.indisready
FROM pg_index ix
JOIN pg_class i ON i.oid = ix.indexrelid
JOIN pg_class t ON t.oid = ix.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND i.relname IN (
    'uq_material_movements_owner_idempotency',
    'idx_sites_owner_active_created',
    'idx_materials_owner_site_active_created',
    'idx_materials_stock_grouping',
    'idx_material_movements_owner_site_date',
    'idx_material_movements_stock_grouping',
    'idx_expenses_owner_site_active_date',
    'idx_expenses_owner_active_date',
    'idx_site_cash_owner_site_date',
    'idx_notifications_user_unread_created'
  )
ORDER BY i.relname;
