-- ==============================================================================
-- Stage 8.4 (Deferred Phase): Legacy Table Removal (Migration 020)
-- Target: Production (cagynfodmhcpjxyruuuh) ONLY AFTER separate explicit approval
--         and confirmation that no older APKs query these tables.
--
-- Safety guarantees:
--   1. Locked transaction (ACCESS EXCLUSIVE) with bounded lock_timeout ('5s').
--   2. Immediate zero-record assertions before any DROP.
--   3. Dependency check on pg_depend (aborts if any view, FK, or function
--      outside the tables' own triggers/indexes still depends on them).
--   4. Leaf-to-root DROP TABLE without CASCADE.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

LOCK TABLE
  public.payroll_records,
  public.attendance,
  public.workers
IN ACCESS EXCLUSIVE MODE;

-- 1. Immediate zero-record & dependency assertions
DO $$
DECLARE
  v_workers bigint;
  v_attendance bigint;
  v_payroll bigint;
  v_ext_deps bigint;
BEGIN
  IF to_regclass('public.workers') IS NOT NULL THEN
    SELECT count(*) INTO v_workers FROM public.workers;
    IF v_workers > 0 THEN
      RAISE EXCEPTION 'ABORT_020: public.workers contains % row(s); export/archive before dropping.', v_workers;
    END IF;
  END IF;

  IF to_regclass('public.attendance') IS NOT NULL THEN
    SELECT count(*) INTO v_attendance FROM public.attendance;
    IF v_attendance > 0 THEN
      RAISE EXCEPTION 'ABORT_020: public.attendance contains % row(s); export/archive before dropping.', v_attendance;
    END IF;
  END IF;

  IF to_regclass('public.payroll_records') IS NOT NULL THEN
    SELECT count(*) INTO v_payroll FROM public.payroll_records;
    IF v_payroll > 0 THEN
      RAISE EXCEPTION 'ABORT_020: public.payroll_records contains % row(s); export/archive before dropping.', v_payroll;
    END IF;
  END IF;

  -- Check for external dependencies (e.g. views or FKs from other tables)
  SELECT count(*) INTO v_ext_deps
  FROM pg_depend d
  JOIN pg_class c ON c.oid = d.refobjid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('workers', 'attendance', 'payroll_records')
    AND d.classid = 'pg_class'::regclass
    AND d.objid NOT IN (
      SELECT oid FROM pg_class
      WHERE relnamespace = n.oid
        AND relname IN ('workers', 'attendance', 'payroll_records')
    )
    AND d.deptype = 'n';

  IF v_ext_deps > 0 THEN
    RAISE EXCEPTION 'ABORT_020: Found % external pg_depend object(s) referencing legacy tables.', v_ext_deps;
  END IF;
END $$;

-- 2. Drop triggers on legacy tables
DROP TRIGGER IF EXISTS trg_25_payroll_records_active_worker ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_20_payroll_records_active_site ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_10_payroll_records_enforce_owner ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_payroll_records_updated_at ON public.payroll_records;

DROP TRIGGER IF EXISTS trg_25_attendance_active_worker ON public.attendance;
DROP TRIGGER IF EXISTS trg_20_attendance_active_site ON public.attendance;
DROP TRIGGER IF EXISTS trg_10_attendance_enforce_owner ON public.attendance;
DROP TRIGGER IF EXISTS trg_attendance_updated_at ON public.attendance;

DROP TRIGGER IF EXISTS trg_20_workers_active_site ON public.workers;
DROP TRIGGER IF EXISTS trg_10_workers_enforce_owner ON public.workers;
DROP TRIGGER IF EXISTS trg_workers_updated_at ON public.workers;

-- 3. Drop legacy tables in leaf-to-root FK order (NEVER use CASCADE)
DROP TABLE IF EXISTS public.payroll_records;
DROP TABLE IF EXISTS public.attendance;
DROP TABLE IF EXISTS public.workers;

-- 4. Drop legacy worker helper function
DROP FUNCTION IF EXISTS public.enforce_active_owned_worker();

-- 5. Drop strict-prefix redundant indexes on active tables
DROP INDEX IF EXISTS public.idx_cash_txn_owner_site_date;
DROP INDEX IF EXISTS public.idx_material_movements_owner_site;

NOTIFY pgrst, 'reload schema';

COMMIT;
