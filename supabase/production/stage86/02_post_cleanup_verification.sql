-- ==============================================================================
-- Stage 8.6: Combined Post-Cleanup Verification Query (READ-ONLY)
-- Target: Production (cagynfodmhcpjxyruuuh) after 01_cleanup_legacy_tables_020.sql
-- Safe: 100% READ-ONLY. Returns PASS/FAIL rows + OVERALL_STAGE_86_VERIFICATION.
--
-- Confirmed Production Baseline Overrides (cagynfodmhcpjxyruuuh):
--   Exact pre-cleanup counts for all 8 active tables (sum = 122), auth.users (7),
--   and storage.objects in 'site-images' (0). Fail-closed if any value is NULL.
-- ==============================================================================

WITH
  baseline_overrides AS (
    SELECT
      7::bigint AS exp_profiles,
      12::bigint AS exp_sites,
      21::bigint AS exp_materials,
      10::bigint AS exp_material_movements,
      16::bigint AS exp_site_labor_daily,
      15::bigint AS exp_expenses,
      2::bigint AS exp_site_cash_transactions,
      39::bigint AS exp_notifications,
      7::bigint AS exp_auth_users,
      0::bigint AS exp_storage_objects
  ),
  legacy_tables AS (
    SELECT count(*) AS cnt
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname IN ('workers', 'attendance', 'payroll_records')
  ),
  legacy_fn AS (
    SELECT count(*) AS cnt
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'enforce_active_owned_worker'
  ),
  redundant_indexes AS (
    SELECT count(*) AS cnt
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'i'
      AND c.relname IN ('idx_cash_txn_owner_site_date', 'idx_material_movements_owner_site')
  ),
  active_tables_expected(tbl_name) AS (
    VALUES
      ('profiles'),
      ('sites'),
      ('materials'),
      ('material_movements'),
      ('site_labor_daily'),
      ('expenses'),
      ('site_cash_transactions'),
      ('notifications')
  ),
  active_tables_status AS (
    SELECT
      e.tbl_name,
      c.oid IS NOT NULL AS tbl_exists,
      COALESCE(c.relrowsecurity, false) AS rls_enabled,
      (
        SELECT count(*)
        FROM pg_policies pol
        WHERE pol.schemaname = 'public' AND pol.tablename = e.tbl_name
      ) AS policy_count
    FROM active_tables_expected e
    LEFT JOIN pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = e.tbl_name AND c.relkind = 'r'
  ),
  labor_policies_expected(policyname, cmd) AS (
    VALUES
      ('Users can view their own site labor daily records', 'SELECT'),
      ('Users can insert their own site labor daily records', 'INSERT'),
      ('Users can update their own site labor daily records', 'UPDATE'),
      ('Users can delete their own site labor daily records', 'DELETE')
  ),
  labor_policies_status AS (
    SELECT
      (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'site_labor_daily') AS total_count,
      count(p.policyname) AS matched_count
    FROM labor_policies_expected e
    LEFT JOIN pg_policies p
      ON p.schemaname = 'public'
     AND p.tablename = 'site_labor_daily'
     AND p.policyname = e.policyname
     AND p.cmd = e.cmd
     AND 'authenticated' = ANY(p.roles)
  ),
  per_table_counts AS (
    SELECT
      (SELECT count(*) FROM public.profiles) AS cnt_profiles,
      (SELECT count(*) FROM public.sites) AS cnt_sites,
      (SELECT count(*) FROM public.materials) AS cnt_materials,
      (SELECT count(*) FROM public.material_movements) AS cnt_material_movements,
      (SELECT count(*) FROM public.site_labor_daily) AS cnt_site_labor_daily,
      (SELECT count(*) FROM public.expenses) AS cnt_expenses,
      (SELECT count(*) FROM public.site_cash_transactions) AS cnt_site_cash_transactions,
      (SELECT count(*) FROM public.notifications) AS cnt_notifications,
      (SELECT count(*) FROM public.materials m JOIN public.sites s ON s.id = m.site_id WHERE s.deleted_at IS NOT NULL)
      + (SELECT count(*) FROM public.material_movements mm JOIN public.sites s ON s.id = mm.site_id WHERE s.deleted_at IS NOT NULL)
      + (SELECT count(*) FROM public.site_labor_daily l JOIN public.sites s ON s.id = l.site_id WHERE s.deleted_at IS NOT NULL)
      + (SELECT count(*) FROM public.expenses e JOIN public.sites s ON s.id = e.site_id WHERE s.deleted_at IS NOT NULL)
      + (SELECT count(*) FROM public.site_cash_transactions c JOIN public.sites s ON s.id = c.site_id WHERE s.deleted_at IS NOT NULL) AS deleted_site_records
  ),
  financials AS (
    SELECT
      (SELECT COALESCE(SUM(budget), 0) FROM public.sites) AS site_budgets,
      (SELECT COALESCE(SUM(total_cost), 0) FROM public.materials) AS material_costs,
      (SELECT count(*) FROM public.materials WHERE total_cost = 0) AS zero_cost_mats,
      (SELECT COALESCE(SUM(amount), 0) FROM public.expenses) AS expenses_total,
      (SELECT COALESCE(SUM(amount), 0) FROM public.site_cash_transactions) AS cash_total
  ),
  ownership_anomalies AS (
    SELECT
      (SELECT count(*) FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE p.id IS NULL)
      + (SELECT count(*) FROM public.sites WHERE owner_id IS NULL)
      + (SELECT count(*) FROM public.materials WHERE owner_id IS NULL)
      + (SELECT count(*) FROM public.material_movements WHERE owner_id IS NULL)
      + (SELECT count(*) FROM public.site_labor_daily WHERE owner_id IS NULL)
      + (SELECT count(*) FROM public.expenses WHERE owner_id IS NULL)
      + (SELECT count(*) FROM public.site_cash_transactions WHERE owner_id IS NULL)
      + (SELECT count(*) FROM public.notifications WHERE user_id IS NULL)
      + (SELECT count(*) FROM public.materials m LEFT JOIN public.sites s ON s.id = m.site_id WHERE s.id IS NULL OR m.owner_id IS DISTINCT FROM s.owner_id)
      + (SELECT count(*) FROM public.material_movements mm LEFT JOIN public.sites s ON s.id = mm.site_id WHERE s.id IS NULL OR mm.owner_id IS DISTINCT FROM s.owner_id)
      + (SELECT count(*) FROM public.site_labor_daily l LEFT JOIN public.sites s ON s.id = l.site_id WHERE s.id IS NULL OR l.owner_id IS DISTINCT FROM s.owner_id)
      + (SELECT count(*) FROM public.expenses e LEFT JOIN public.sites s ON s.id = e.site_id WHERE s.id IS NULL OR e.owner_id IS DISTINCT FROM s.owner_id)
      + (SELECT count(*) FROM public.site_cash_transactions c LEFT JOIN public.sites s ON s.id = c.site_id WHERE s.id IS NULL OR c.owner_id IS DISTINCT FROM s.owner_id)
      + (SELECT count(*) FROM public.notifications n LEFT JOIN public.sites s ON s.id = n.site_id WHERE n.site_id IS NOT NULL AND (s.id IS NULL OR n.user_id IS DISTINCT FROM s.owner_id)) AS cnt
  ),
  mat_sum AS (
    SELECT
      m.owner_id,
      m.site_id,
      lower(trim(m.name)) AS norm_name,
      lower(trim(m.unit)) AS norm_unit,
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
  stock_audit AS (
    SELECT
      count(*) FILTER (
        WHERE (COALESCE(m.net, 0) + COALESCE(mv.net, 0)) < 0
          AND s.deleted_at IS NULL
      ) AS active_neg_groups,
      count(*) FILTER (
        WHERE (COALESCE(m.net, 0) + COALESCE(mv.net, 0)) < 0
          AND s.deleted_at IS NOT NULL
      ) AS deleted_neg_groups
    FROM mat_sum m
    FULL OUTER JOIN mv_sum mv
      ON mv.owner_id = m.owner_id
     AND mv.site_id = m.site_id
     AND mv.norm_name = m.norm_name
     AND mv.norm_unit = m.norm_unit
    LEFT JOIN public.sites s
      ON s.id = COALESCE(m.site_id, mv.site_id)
  ),
  constraints_check AS (
    SELECT
      COALESCE((SELECT convalidated FROM pg_constraint WHERE conrelid = 'public.material_movements'::regclass AND conname = 'chk_material_movements_quantity_by_type'), false) AS mv_qty_valid,
      COALESCE((SELECT convalidated FROM pg_constraint WHERE conrelid = 'public.materials'::regclass AND conname = 'materials_category_check'), false) AS mat_cat_valid
  ),
  expected_functions(ord, proname, exp_auth_exec) AS (
    VALUES
      (101, 'bind_notification_owner', false),
      (102, 'update_updated_at_column', false),
      (103, 'enforce_authenticated_owner', false),
      (104, 'enforce_active_owned_site', false),
      (105, 'validate_material_movement_stock', false),
      (106, 'validate_material_stock_mutation', false),
      (107, 'normalize_material_category', false),
      (108, 'acquire_material_group_locks', true),
      (109, 'compute_material_group_net_stock', true),
      (110, 'record_material_movement_atomic', true),
      (111, 'soft_delete_site_atomic', true),
      (112, 'compute_labor_role_shifts', true),
      (113, 'get_site_cash_summary', true),
      (114, 'get_site_stock_summary', true),
      (115, 'get_dashboard_summary', true)
  ),
  functions_status AS (
    SELECT
      ef.ord,
      ef.proname,
      ef.exp_auth_exec,
      p.oid IS NOT NULL AS fn_exists,
      COALESCE(NOT p.prosecdef, false) AS is_sec_invoker,
      EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}'::text[])) cfg
        WHERE cfg LIKE 'search_path=public, pg_temp%'
      ) AS has_search_path,
      CASE WHEN p.oid IS NOT NULL THEN has_function_privilege('anon', p.oid, 'EXECUTE') ELSE NULL END AS anon_exec,
      CASE WHEN p.oid IS NOT NULL THEN has_function_privilege('authenticated', p.oid, 'EXECUTE') ELSE NULL END AS auth_exec
    FROM expected_functions ef
    LEFT JOIN pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_proc p ON p.pronamespace = n.oid AND p.proname = ef.proname
  ),
  indexes_check AS (
    SELECT count(*) AS valid_count
    FROM pg_index ix
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND ix.indisvalid
      AND ix.indisready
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
  ),
  security_storage AS (
    SELECT
      has_column_privilege('authenticated', 'public.notifications', 'read', 'UPDATE') AS can_update_read,
      has_column_privilege('authenticated', 'public.notifications', 'title', 'UPDATE') AS can_update_title,
      EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
      ) AS in_realtime,
      (SELECT public FROM storage.buckets WHERE id = 'site-images') AS bucket_public,
      (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) LIKE '%site-images%') AS bucket_policies,
      (SELECT count(*) FROM auth.users) AS auth_users_cnt,
      (SELECT count(*) FROM storage.objects WHERE bucket_id = 'site-images') AS storage_objects_cnt
  ),
  checks AS (
    SELECT 1 AS ord, 'legacy_tables_removed' AS check_name, '0' AS expected, cnt::text AS actual,
           CASE WHEN cnt = 0 THEN 'PASS' ELSE 'FAIL' END AS status FROM legacy_tables
    UNION ALL
    SELECT 2, 'legacy_function_removed', '0', cnt::text,
           CASE WHEN cnt = 0 THEN 'PASS' ELSE 'FAIL' END FROM legacy_fn
    UNION ALL
    SELECT 3, 'redundant_indexes_removed', '0', cnt::text,
           CASE WHEN cnt = 0 THEN 'PASS' ELSE 'FAIL' END FROM redundant_indexes
    UNION ALL
    SELECT 4 + row_number() OVER (ORDER BY tbl_name),
           'active_table_rls_' || tbl_name,
           'exists=true, rls=true, policies>=1',
           'exists=' || tbl_exists || ', rls=' || rls_enabled || ', policies=' || policy_count,
           CASE WHEN tbl_exists AND rls_enabled AND policy_count >= 1 THEN 'PASS' ELSE 'FAIL' END
    FROM active_tables_status
    UNION ALL
    SELECT 13, 'labor_rls_4_policies_intact', '4 total / 4 matched',
           total_count || ' total / ' || matched_count || ' matched',
           CASE WHEN total_count = 4 AND matched_count = 4 THEN 'PASS' ELSE 'FAIL' END
    FROM labor_policies_status
    UNION ALL
    SELECT 14, 'total_active_records_preserved', '122',
           (cnt_profiles + cnt_sites + cnt_materials + cnt_material_movements + cnt_site_labor_daily + cnt_expenses + cnt_site_cash_transactions + cnt_notifications)::text,
           CASE WHEN (cnt_profiles + cnt_sites + cnt_materials + cnt_material_movements + cnt_site_labor_daily + cnt_expenses + cnt_site_cash_transactions + cnt_notifications) = 122 THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts
    UNION ALL
    SELECT 15, 'per_table_count_profiles', COALESCE(bo.exp_profiles::text, 'BASELINE_REQUIRED'), ptc.cnt_profiles::text,
           CASE WHEN bo.exp_profiles IS NOT NULL AND ptc.cnt_profiles = bo.exp_profiles AND ptc.cnt_profiles >= 1 AND ptc.cnt_profiles = ss.auth_users_cnt THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo, security_storage ss
    UNION ALL
    SELECT 16, 'per_table_count_sites', COALESCE(bo.exp_sites::text, 'BASELINE_REQUIRED'), ptc.cnt_sites::text,
           CASE WHEN bo.exp_sites IS NOT NULL AND ptc.cnt_sites = bo.exp_sites THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 17, 'per_table_count_materials', COALESCE(bo.exp_materials::text, 'BASELINE_REQUIRED'), ptc.cnt_materials::text,
           CASE WHEN bo.exp_materials IS NOT NULL AND ptc.cnt_materials = bo.exp_materials THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 18, 'per_table_count_material_movements', COALESCE(bo.exp_material_movements::text, 'BASELINE_REQUIRED'), ptc.cnt_material_movements::text,
           CASE WHEN bo.exp_material_movements IS NOT NULL AND ptc.cnt_material_movements = bo.exp_material_movements THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 19, 'per_table_count_site_labor_daily', COALESCE(bo.exp_site_labor_daily::text, 'BASELINE_REQUIRED'), ptc.cnt_site_labor_daily::text,
           CASE WHEN bo.exp_site_labor_daily IS NOT NULL AND ptc.cnt_site_labor_daily = bo.exp_site_labor_daily THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 20, 'per_table_count_expenses', COALESCE(bo.exp_expenses::text, 'BASELINE_REQUIRED'), ptc.cnt_expenses::text,
           CASE WHEN bo.exp_expenses IS NOT NULL AND ptc.cnt_expenses = bo.exp_expenses THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 21, 'per_table_count_site_cash_transactions', COALESCE(bo.exp_site_cash_transactions::text, 'BASELINE_REQUIRED'), ptc.cnt_site_cash_transactions::text,
           CASE WHEN bo.exp_site_cash_transactions IS NOT NULL AND ptc.cnt_site_cash_transactions = bo.exp_site_cash_transactions THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 22, 'per_table_count_notifications', COALESCE(bo.exp_notifications::text, 'BASELINE_REQUIRED'), ptc.cnt_notifications::text,
           CASE WHEN bo.exp_notifications IS NOT NULL AND ptc.cnt_notifications = bo.exp_notifications THEN 'PASS' ELSE 'FAIL' END
    FROM per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 23, 'deleted_site_records_preserved', '27', deleted_site_records::text,
           CASE WHEN deleted_site_records = 27 THEN 'PASS' ELSE 'FAIL' END FROM per_table_counts
    UNION ALL
    SELECT 24, 'financial_site_budgets', '18770000', site_budgets::text,
           CASE WHEN site_budgets = 18770000 THEN 'PASS' ELSE 'FAIL' END FROM financials
    UNION ALL
    SELECT 25, 'financial_material_costs', '245920', material_costs::text,
           CASE WHEN material_costs = 245920 THEN 'PASS' ELSE 'FAIL' END FROM financials
    UNION ALL
    SELECT 26, 'financial_zero_cost_materials', '1', zero_cost_mats::text,
           CASE WHEN zero_cost_mats = 1 THEN 'PASS' ELSE 'FAIL' END FROM financials
    UNION ALL
    SELECT 27, 'financial_expenses_total', '17250', expenses_total::text,
           CASE WHEN expenses_total = 17250 THEN 'PASS' ELSE 'FAIL' END FROM financials
    UNION ALL
    SELECT 28, 'financial_cash_total', '15000', cash_total::text,
           CASE WHEN cash_total = 15000 THEN 'PASS' ELSE 'FAIL' END FROM financials
    UNION ALL
    SELECT 29, 'ownership_anomalies_zero', '0', cnt::text,
           CASE WHEN cnt = 0 THEN 'PASS' ELSE 'FAIL' END FROM ownership_anomalies
    UNION ALL
    SELECT 30, 'active_site_negative_stock_groups', '0', active_neg_groups::text,
           CASE WHEN active_neg_groups = 0 THEN 'PASS' ELSE 'FAIL' END FROM stock_audit
    UNION ALL
    SELECT 31, 'deleted_site_negative_stock_group_preserved', '1', deleted_neg_groups::text,
           CASE WHEN deleted_neg_groups = 1 THEN 'PASS' ELSE 'FAIL' END FROM stock_audit
    UNION ALL
    SELECT 32, 'movement_qty_constraint_validated', 'true', mv_qty_valid::text,
           CASE WHEN mv_qty_valid THEN 'PASS' ELSE 'FAIL' END FROM constraints_check
    UNION ALL
    SELECT 33, 'material_category_constraint_validated', 'true', mat_cat_valid::text,
           CASE WHEN mat_cat_valid THEN 'PASS' ELSE 'FAIL' END FROM constraints_check
    UNION ALL
    SELECT 34, 'active_indexes_valid_and_ready', '10', valid_count::text,
           CASE WHEN valid_count = 10 THEN 'PASS' ELSE 'FAIL' END FROM indexes_check
    UNION ALL
    SELECT 35, 'notifications_column_grants_and_realtime', 'read=true, title=false, rt=true',
           'read=' || can_update_read || ', title=' || can_update_title || ', rt=' || in_realtime,
           CASE WHEN can_update_read AND NOT can_update_title AND in_realtime THEN 'PASS' ELSE 'FAIL' END FROM security_storage
    UNION ALL
    SELECT 36, 'storage_site_images_private_and_4_policies', 'public=false, policies=4',
           'public=' || COALESCE(bucket_public::text, 'NULL') || ', policies=' || bucket_policies,
           CASE WHEN bucket_public IS FALSE AND bucket_policies = 4 THEN 'PASS' ELSE 'FAIL' END FROM security_storage
    UNION ALL
    SELECT 37, 'auth_users_count_preserved', COALESCE(bo.exp_auth_users::text, 'BASELINE_REQUIRED'),
           ss.auth_users_cnt::text,
           CASE WHEN bo.exp_auth_users IS NOT NULL AND ss.auth_users_cnt > 0 AND ss.auth_users_cnt = ptc.cnt_profiles AND ss.auth_users_cnt = bo.exp_auth_users THEN 'PASS' ELSE 'FAIL' END
    FROM security_storage ss, per_table_counts ptc, baseline_overrides bo
    UNION ALL
    SELECT 38, 'storage_objects_count_preserved', COALESCE(bo.exp_storage_objects::text, 'BASELINE_REQUIRED'),
           ss.storage_objects_cnt::text,
           CASE WHEN bo.exp_storage_objects IS NOT NULL AND ss.storage_objects_cnt = bo.exp_storage_objects THEN 'PASS' ELSE 'FAIL' END
    FROM security_storage ss, baseline_overrides bo
    UNION ALL
    SELECT fs.ord,
           'fn_' || fs.proname,
           'exists=true, invoker=true, search_path=true, anon=false, auth=' || fs.exp_auth_exec,
           'exists=' || fs.fn_exists || ', invoker=' || fs.is_sec_invoker || ', search_path=' || fs.has_search_path || ', anon=' || COALESCE(fs.anon_exec::text, 'NULL') || ', auth=' || COALESCE(fs.auth_exec::text, 'NULL'),
           CASE WHEN fs.fn_exists
                 AND fs.is_sec_invoker
                 AND fs.has_search_path
                 AND fs.anon_exec IS FALSE
                 AND fs.auth_exec IS NOT DISTINCT FROM fs.exp_auth_exec
                THEN 'PASS' ELSE 'FAIL' END
    FROM functions_status fs
  )
SELECT check_name, expected, actual, status
FROM (
  SELECT ord, check_name, expected, actual, status FROM checks
  UNION ALL
  SELECT
    999 AS ord,
    'OVERALL_STAGE_86_VERIFICATION' AS check_name,
    '0 FAIL rows' AS expected,
    count(*) FILTER (WHERE status = 'FAIL') || ' FAIL(s) / ' || count(*) || ' total' AS actual,
    CASE WHEN count(*) FILTER (WHERE status = 'FAIL') = 0 THEN 'PASS' ELSE 'FAIL' END AS status
  FROM checks
) all_rows
ORDER BY ord;
