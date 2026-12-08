-- ==============================================================================
-- Stage 8.4 (Step 3): Non-Transactional Concurrent Index Creation & Verification
-- Target: Production (cagynfodmhcpjxyruuuh)
-- IMPORTANT: Execute OUTSIDE any transaction block (autocommit ON).
--            Do NOT wrap in BEGIN ... COMMIT.
--            Run BEFORE 04_additive_migrations_016_017_018_019_021.sql.
-- ==============================================================================

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_sites_owner_active_created
  ON public.sites (owner_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_materials_owner_site_active_created
  ON public.materials (owner_id, site_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_materials_stock_grouping
  ON public.materials (owner_id, site_id, lower(trim(name)), lower(trim(unit)))
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_material_movements_owner_site_date
  ON public.material_movements (owner_id, site_id, movement_date DESC, created_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_material_movements_stock_grouping
  ON public.material_movements (owner_id, site_id, lower(trim(material_name)), lower(trim(unit)));

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_owner_site_active_date
  ON public.expenses (owner_id, site_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_expenses_owner_active_date
  ON public.expenses (owner_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_site_cash_owner_site_date
  ON public.site_cash_transactions (owner_id, site_id, transaction_date DESC, created_at DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, created_at DESC, id DESC)
  WHERE read = false;

-- ==============================================================================
-- Index Definition & Validity Verification
-- All 9 rows must return indisvalid = true AND indisready = true.
-- ==============================================================================
SELECT
  i.relname AS index_name,
  t.relname AS table_name,
  ix.indisvalid,
  ix.indisready,
  pg_get_indexdef(i.oid) AS index_def
FROM pg_index ix
JOIN pg_class i ON i.oid = ix.indexrelid
JOIN pg_class t ON t.oid = ix.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND i.relname IN (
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
