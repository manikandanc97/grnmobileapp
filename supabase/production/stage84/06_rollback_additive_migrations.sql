-- ==============================================================================
-- Stage 8.4 (Step 6): Complete Rollback Script for Additive Migrations
-- Target: Production (cagynfodmhcpjxyruuuh) ONLY if Step 4 must be reverted.
--
-- Post-migration record compatibility:
--   - Does NOT delete any new records created after migration (e.g. custom
--     material categories or signed ADJUSTMENT movements).
--   - Restores legacy CHECK constraints using NOT VALID if any post-migration
--     records exist that do not match legacy rules, so new rows remain intact.
--   - Preserves material_movements.idempotency_key column if any non-null keys
--     were written (drops only the unique index); drops column only if all NULL.
--   - Preserves notifications UPDATE(read) and private site-images policies.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Drop triggers added by 018 and 021
DROP TRIGGER IF EXISTS trg_normalize_material_category ON public.materials;
DROP TRIGGER IF EXISTS trg_40_site_labor_daily_updated_at ON public.site_labor_daily;
DROP TRIGGER IF EXISTS trg_30_materials_validate_stock ON public.materials;
DROP TRIGGER IF EXISTS trg_30_material_movements_validate_stock ON public.material_movements;
DROP TRIGGER IF EXISTS trg_25_payroll_records_active_worker ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_25_attendance_active_worker ON public.attendance;
DROP TRIGGER IF EXISTS trg_20_payroll_records_active_site ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_20_attendance_active_site ON public.attendance;
DROP TRIGGER IF EXISTS trg_20_workers_active_site ON public.workers;
DROP TRIGGER IF EXISTS trg_20_site_labor_daily_active_site ON public.site_labor_daily;
DROP TRIGGER IF EXISTS trg_20_site_cash_active_site ON public.site_cash_transactions;
DROP TRIGGER IF EXISTS trg_20_expenses_active_site ON public.expenses;
DROP TRIGGER IF EXISTS trg_20_material_movements_active_site ON public.material_movements;
DROP TRIGGER IF EXISTS trg_20_materials_active_site ON public.materials;
DROP TRIGGER IF EXISTS trg_10_payroll_records_enforce_owner ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_10_attendance_enforce_owner ON public.attendance;
DROP TRIGGER IF EXISTS trg_10_workers_enforce_owner ON public.workers;
DROP TRIGGER IF EXISTS trg_10_site_labor_daily_enforce_owner ON public.site_labor_daily;
DROP TRIGGER IF EXISTS trg_10_site_cash_enforce_owner ON public.site_cash_transactions;
DROP TRIGGER IF EXISTS trg_10_expenses_enforce_owner ON public.expenses;
DROP TRIGGER IF EXISTS trg_10_material_movements_enforce_owner ON public.material_movements;
DROP TRIGGER IF EXISTS trg_10_materials_enforce_owner ON public.materials;
DROP TRIGGER IF EXISTS trg_10_sites_enforce_owner ON public.sites;

-- Restore pre-018 site_labor_daily updated_at trigger
DROP TRIGGER IF EXISTS trg_site_labor_daily_updated_at ON public.site_labor_daily;
CREATE TRIGGER trg_site_labor_daily_updated_at
  BEFORE UPDATE ON public.site_labor_daily
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Revoke & drop RPCs and trigger functions added by 018, 019, 021
REVOKE ALL ON FUNCTION public.get_dashboard_summary(date, date) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.get_dashboard_summary(date, date);

REVOKE ALL ON FUNCTION public.get_site_stock_summary(uuid) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.get_site_stock_summary(uuid);

REVOKE ALL ON FUNCTION public.get_site_cash_summary(uuid) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.get_site_cash_summary(uuid);

REVOKE ALL ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.compute_labor_role_shifts(integer, jsonb, text);

REVOKE ALL ON FUNCTION public.soft_delete_site_atomic(uuid) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.soft_delete_site_atomic(uuid);

REVOKE ALL ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text);

REVOKE ALL ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid);

REVOKE ALL ON FUNCTION public.acquire_material_group_locks(text, text) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.acquire_material_group_locks(text, text);

DROP FUNCTION IF EXISTS public.validate_material_stock_mutation();
DROP FUNCTION IF EXISTS public.validate_material_movement_stock();
DROP FUNCTION IF EXISTS public.enforce_active_owned_worker();
DROP FUNCTION IF EXISTS public.enforce_active_owned_site();
DROP FUNCTION IF EXISTS public.enforce_authenticated_owner();
DROP FUNCTION IF EXISTS public.normalize_material_category();

-- 3. Restore constraints safely (NOT VALID preserves any post-migration records)
ALTER TABLE public.material_movements
  DROP CONSTRAINT IF EXISTS chk_material_movements_quantity_by_type;

ALTER TABLE public.material_movements
  DROP CONSTRAINT IF EXISTS material_movements_quantity_check;

ALTER TABLE public.material_movements
  ADD CONSTRAINT material_movements_quantity_check
  CHECK (quantity >= 0) NOT VALID;

ALTER TABLE public.materials
  DROP CONSTRAINT IF EXISTS materials_category_check;

ALTER TABLE public.materials
  ADD CONSTRAINT materials_category_check
  CHECK (category IN ('Cement', 'Sand', 'Bricks', 'Steel', 'Other')) NOT VALID;

-- 4. Drop new indexes & idempotency_key (only drop column if no post-migration rows used it)
DROP INDEX IF EXISTS public.uq_material_movements_owner_idempotency;
DROP INDEX IF EXISTS public.idx_sites_owner_active_created;
DROP INDEX IF EXISTS public.idx_materials_owner_site_active_created;
DROP INDEX IF EXISTS public.idx_materials_stock_grouping;
DROP INDEX IF EXISTS public.idx_material_movements_owner_site_date;
DROP INDEX IF EXISTS public.idx_material_movements_stock_grouping;
DROP INDEX IF EXISTS public.idx_expenses_owner_site_active_date;
DROP INDEX IF EXISTS public.idx_expenses_owner_active_date;
DROP INDEX IF EXISTS public.idx_site_cash_owner_site_date;
DROP INDEX IF EXISTS public.idx_notifications_user_unread_created;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'material_movements' AND column_name = 'idempotency_key'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.material_movements WHERE idempotency_key IS NOT NULL
  ) THEN
    ALTER TABLE public.material_movements DROP COLUMN idempotency_key;
  END IF;
END $$;

-- 5. Restore pre-018 defaults on owner_id (optional; safe if client passes owner_id)
ALTER TABLE public.material_movements ALTER COLUMN owner_id DROP DEFAULT;
ALTER TABLE public.site_cash_transactions ALTER COLUMN owner_id DROP DEFAULT;

-- 6. Restore pre-018 RLS policies on child tables (without active-site check)
DROP POLICY IF EXISTS "Authenticated users can insert materials" ON public.materials;
CREATE POLICY "Authenticated users can insert materials"
  ON public.materials FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.sites s WHERE s.id = site_id AND s.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can insert own material movements" ON public.material_movements;
CREATE POLICY "Users can insert own material movements"
  ON public.material_movements FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.sites s WHERE s.id = site_id AND s.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Authenticated users can insert expenses" ON public.expenses;
CREATE POLICY "Authenticated users can insert expenses"
  ON public.expenses FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.sites s WHERE s.id = site_id AND s.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can insert own cash transactions" ON public.site_cash_transactions;
CREATE POLICY "Users can insert own cash transactions"
  ON public.site_cash_transactions FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.sites s WHERE s.id = site_id AND s.owner_id = auth.uid())
  );

DROP POLICY IF EXISTS "Users can insert their own site labor daily records" ON public.site_labor_daily;
CREATE POLICY "Users can insert their own site labor daily records"
  ON public.site_labor_daily FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.sites s WHERE s.id = site_id AND s.owner_id = auth.uid())
  );

-- 7. Re-assert least-privilege grants preserved
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC;
GRANT UPDATE (read) ON TABLE public.notifications TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
