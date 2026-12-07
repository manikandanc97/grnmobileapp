-- ==============================================================================
-- Stage 7.3.1 – Pre-Migration & Post-Migration Validation Queries (READ-ONLY)
-- Safe to inspect schema & data integrity without mutating any records.
-- Do NOT execute migrations 018/019 until Pre-Migration checks return 0 anomalies.
-- ==============================================================================

-- ============================================================================
-- PART A: READ-ONLY PRE-MIGRATION VALIDATION QUERIES (Run BEFORE 018 / 019)
-- ============================================================================

-- A1. Check which tables & columns exist (detect schema drift vs repo 001-017)
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'profiles','sites','materials','material_movements','site_labor_daily',
    'expenses','site_cash_transactions','workers','attendance','payroll_records','notifications'
  )
ORDER BY table_name, ordinal_position;

-- A2. Check existing constraints (especially material_movements.quantity CHECK)
SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY conrelid::regclass::text, conname;

-- A3. Check NULL owner_id / user_id rows (must be 0 before 017/018)
SELECT 'sites' AS tbl, count(*) AS null_owners FROM public.sites WHERE owner_id IS NULL
UNION ALL SELECT 'materials', count(*) FROM public.materials WHERE owner_id IS NULL
UNION ALL SELECT 'material_movements', count(*) FROM public.material_movements WHERE owner_id IS NULL
UNION ALL SELECT 'site_labor_daily', count(*) FROM public.site_labor_daily WHERE owner_id IS NULL
UNION ALL SELECT 'expenses', count(*) FROM public.expenses WHERE owner_id IS NULL
UNION ALL SELECT 'site_cash_transactions', count(*) FROM public.site_cash_transactions WHERE owner_id IS NULL
UNION ALL SELECT 'workers', count(*) FROM public.workers WHERE owner_id IS NULL
UNION ALL SELECT 'attendance', count(*) FROM public.attendance WHERE owner_id IS NULL
UNION ALL SELECT 'payroll_records', count(*) FROM public.payroll_records WHERE owner_id IS NULL
UNION ALL SELECT 'notifications', count(*) FROM public.notifications WHERE user_id IS NULL;

-- A4. Check cross-table owner_id mismatches (parent site/worker vs child)
SELECT 'materials_vs_sites' AS check_name, count(*) AS mismatches
FROM public.materials m LEFT JOIN public.sites s ON s.id = m.site_id
WHERE s.id IS NULL OR m.owner_id IS DISTINCT FROM s.owner_id
UNION ALL
SELECT 'material_movements_vs_sites', count(*)
FROM public.material_movements mm LEFT JOIN public.sites s ON s.id = mm.site_id
WHERE s.id IS NULL OR mm.owner_id IS DISTINCT FROM s.owner_id
UNION ALL
SELECT 'expenses_vs_sites', count(*)
FROM public.expenses e LEFT JOIN public.sites s ON s.id = e.site_id
WHERE s.id IS NULL OR e.owner_id IS DISTINCT FROM s.owner_id
UNION ALL
SELECT 'cash_vs_sites', count(*)
FROM public.site_cash_transactions c LEFT JOIN public.sites s ON s.id = c.site_id
WHERE s.id IS NULL OR c.owner_id IS DISTINCT FROM s.owner_id
UNION ALL
SELECT 'labor_vs_sites', count(*)
FROM public.site_labor_daily l LEFT JOIN public.sites s ON s.id = l.site_id
WHERE s.id IS NULL OR l.owner_id IS DISTINCT FROM s.owner_id;

-- A5. Check historical negative-stock material groups (pre-018 baseline)
WITH mat_sum AS (
  SELECT owner_id, site_id, lower(trim(name)) AS norm_name, lower(trim(unit)) AS norm_unit,
         SUM(COALESCE(quantity, received, 0) - COALESCE(used, 0)) AS net
  FROM public.materials
  WHERE deleted_at IS NULL
  GROUP BY 1, 2, 3, 4
),
mv_sum AS (
  SELECT owner_id, site_id, lower(trim(material_name)) AS norm_name, lower(trim(unit)) AS norm_unit,
         SUM(CASE WHEN movement_type = 'USAGE' THEN -quantity
                  WHEN movement_type IN ('RETURN', 'ADJUSTMENT') THEN quantity ELSE 0 END) AS net
  FROM public.material_movements
  GROUP BY 1, 2, 3, 4
)
SELECT COALESCE(m.owner_id, mv.owner_id) AS owner_id,
       COALESCE(m.site_id, mv.site_id) AS site_id,
       COALESCE(m.norm_name, mv.norm_name) AS material_name,
       COALESCE(m.norm_unit, mv.norm_unit) AS unit,
       COALESCE(m.net, 0) + COALESCE(mv.net, 0) AS net_available
FROM mat_sum m
FULL OUTER JOIN mv_sum mv
  ON mv.owner_id = m.owner_id AND mv.site_id = m.site_id
 AND mv.norm_name = m.norm_name AND mv.norm_unit = m.norm_unit
WHERE COALESCE(m.net, 0) + COALESCE(mv.net, 0) < 0;

-- A6. Check existing non-positive material_movements rows (which 018 trigger would reject on future UPDATE)
SELECT id, owner_id, site_id, material_name, movement_type, quantity
FROM public.material_movements
WHERE quantity IS NULL OR quantity <= 0;

-- A7. Check site_labor_daily rows using shift_counts or lump_sum_entries (impacted by 019 get_dashboard_summary gap)
SELECT count(*) AS rows_with_nonstandard_shifts_or_lump_sum
FROM public.site_labor_daily
WHERE (shift_counts IS NOT NULL AND shift_counts <> '{}'::jsonb)
   OR (lump_sum_entries IS NOT NULL AND lump_sum_entries <> '{}'::jsonb);


-- ============================================================================
-- PART B: READ-ONLY POST-MIGRATION VERIFICATION QUERIES (Run AFTER 018 / 019)
-- ============================================================================

-- B1. Verify all 018 triggers are active and enabled
SELECT tgrelid::regclass AS table_name, tgname, tgenabled
FROM pg_trigger
WHERE NOT tgisinternal
  AND tgrelid::regclass::text LIKE 'public.%'
ORDER BY tgrelid::regclass::text, tgname;

-- B2. Verify function security attributes (SECURITY INVOKER vs DEFINER, search_path, grants)
SELECT p.proname,
       p.prosecdef AS is_security_definer,
       p.proconfig AS config_params,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'handle_new_user', 'update_updated_at_column', 'bind_notification_owner',
    'enforce_authenticated_owner', 'enforce_active_owned_site',
    'compute_material_group_net_stock', 'validate_material_movement_stock',
    'validate_material_stock_mutation', 'record_material_movement_atomic',
    'soft_delete_site_atomic', 'get_site_cash_summary',
    'get_site_stock_summary', 'get_dashboard_summary'
  )
ORDER BY p.proname;

-- B3. Verify 019 composite & partial indexes exist and are valid
SELECT i.relname AS index_name, t.relname AS table_name, ix.indisvalid, pg_get_indexdef(i.oid) AS index_def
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
    'idx_expenses_owner_site_active_date',
    'idx_expenses_owner_active_date',
    'idx_site_cash_owner_site_date',
    'idx_site_labor_owner_site_date',
    'idx_notifications_user_unread_created'
  )
ORDER BY i.relname;
