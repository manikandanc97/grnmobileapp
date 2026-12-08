-- ==============================================================================
-- Stage 8.6: Final Production Legacy Table Removal (Migration 020)
-- Target: Production (cagynfodmhcpjxyruuuh)
--
-- Preconditions:
--   - Additive migrations (016, 017, 018, 019, 021) applied and verified.
--   - chk_material_movements_quantity_by_type validated.
--   - workers, attendance, payroll_records each contain 0 rows.
--   - Owner explicitly approved removing these three unused legacy tables.
--   - Owner waived full data backup (test data only); confirm schema recovery
--     snapshot is available before executing.
--
-- Safety guarantees:
--   1. Single atomic transaction with bounded lock_timeout ('5s').
--   2. ACCESS EXCLUSIVE lock on payroll_records, attendance, workers.
--   3. Immediate zero-record assertions & all 8 active tables existence check.
--   4. Exact definition & validity verification for replacement indexes BEFORE
--      dropping superseded redundant indexes.
--   5. Cross-schema dependency checks (FKs, views, policies, triggers, functions,
--      publications, and pg_depend filtered by refclassid) — aborts on any
--      external dependency.
--   6. Leaf-to-root DROP TABLE without CASCADE.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

LOCK TABLE
  public.payroll_records,
  public.attendance,
  public.workers
IN ACCESS EXCLUSIVE MODE;

-- 1. Zero-record, active-table, replacement-index, and cross-schema dependency assertions
DO $$
DECLARE
  v_active_tbl text;
  v_workers bigint;
  v_attendance bigint;
  v_payroll bigint;
  v_cash_idx_def text;
  v_cash_idx_valid boolean;
  v_mv_idx_def text;
  v_mv_idx_valid boolean;
  v_ext_fks bigint;
  v_ext_views bigint;
  v_ext_policies bigint;
  v_ext_triggers bigint;
  v_ext_funcs bigint;
  v_pub_tables bigint;
  v_ext_proc_deps bigint;
  v_ext_class_deps bigint;
BEGIN
  -- A. Ensure all 8 active application tables exist
  FOREACH v_active_tbl IN ARRAY ARRAY[
    'profiles',
    'sites',
    'materials',
    'material_movements',
    'site_labor_daily',
    'expenses',
    'site_cash_transactions',
    'notifications'
  ] LOOP
    IF to_regclass('public.' || v_active_tbl) IS NULL THEN
      RAISE EXCEPTION 'ABORT_86: Active table public.% is missing.', v_active_tbl;
    END IF;
  END LOOP;

  -- B. Verify exact definitions (non-unique, no predicate, exact columns) and validity of replacement indexes BEFORE dropping redundant ones
  SELECT
    pg_get_indexdef(i.oid),
    (ix.indisvalid AND ix.indisready AND NOT ix.indisunique AND ix.indpred IS NULL)
  INTO v_cash_idx_def, v_cash_idx_valid
  FROM pg_index ix
  JOIN pg_class i ON i.oid = ix.indexrelid
  JOIN pg_class t ON t.oid = ix.indrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'site_cash_transactions'
    AND i.relname = 'idx_site_cash_owner_site_date';

  IF v_cash_idx_def IS NULL OR NOT COALESCE(v_cash_idx_valid, false)
     OR v_cash_idx_def !~* '^CREATE INDEX idx_site_cash_owner_site_date ON public\.site_cash_transactions USING btree \(owner_id, site_id, transaction_date DESC, created_at DESC, id DESC\)$' THEN
    RAISE EXCEPTION 'ABORT_86: Replacement index idx_site_cash_owner_site_date missing, invalid, or mismatched: %', COALESCE(v_cash_idx_def, '<NULL>');
  END IF;

  SELECT
    pg_get_indexdef(i.oid),
    (ix.indisvalid AND ix.indisready AND NOT ix.indisunique AND ix.indpred IS NULL)
  INTO v_mv_idx_def, v_mv_idx_valid
  FROM pg_index ix
  JOIN pg_class i ON i.oid = ix.indexrelid
  JOIN pg_class t ON t.oid = ix.indrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'material_movements'
    AND i.relname = 'idx_material_movements_owner_site_date';

  IF v_mv_idx_def IS NULL OR NOT COALESCE(v_mv_idx_valid, false)
     OR v_mv_idx_def !~* '^CREATE INDEX idx_material_movements_owner_site_date ON public\.material_movements USING btree \(owner_id, site_id, movement_date DESC, created_at DESC\)$' THEN
    RAISE EXCEPTION 'ABORT_86: Replacement index idx_material_movements_owner_site_date missing, invalid, or mismatched: %', COALESCE(v_mv_idx_def, '<NULL>');
  END IF;

  -- C. Assert legacy tables contain exactly 0 rows
  IF to_regclass('public.workers') IS NOT NULL THEN
    SELECT count(*) INTO v_workers FROM public.workers;
    IF v_workers > 0 THEN
      RAISE EXCEPTION 'ABORT_86: public.workers contains % row(s); export/archive before dropping.', v_workers;
    END IF;
  END IF;

  IF to_regclass('public.attendance') IS NOT NULL THEN
    SELECT count(*) INTO v_attendance FROM public.attendance;
    IF v_attendance > 0 THEN
      RAISE EXCEPTION 'ABORT_86: public.attendance contains % row(s); export/archive before dropping.', v_attendance;
    END IF;
  END IF;

  IF to_regclass('public.payroll_records') IS NOT NULL THEN
    SELECT count(*) INTO v_payroll FROM public.payroll_records;
    IF v_payroll > 0 THEN
      RAISE EXCEPTION 'ABORT_86: public.payroll_records contains % row(s); export/archive before dropping.', v_payroll;
    END IF;
  END IF;

  -- D. Cross-schema dependency checks (with explicit refclassid filtering on pg_depend)
  -- Check 1: External foreign keys (any schema) referencing legacy tables
  SELECT count(*) INTO v_ext_fks
  FROM pg_constraint con
  JOIN pg_class src ON src.oid = con.conrelid
  JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
  JOIN pg_class tgt ON tgt.oid = con.confrelid
  JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
  WHERE con.contype = 'f'
    AND tgt_ns.nspname = 'public'
    AND tgt.relname IN ('workers', 'attendance', 'payroll_records')
    AND NOT (src_ns.nspname = 'public' AND src.relname IN ('workers', 'attendance', 'payroll_records'));

  IF v_ext_fks > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % external foreign key(s) referencing legacy tables.', v_ext_fks;
  END IF;

  -- Check 2: Views / materialized views (any schema) referencing legacy tables
  SELECT count(*) INTO v_ext_views
  FROM pg_depend d
  JOIN pg_rewrite rw ON rw.oid = d.objid
  JOIN pg_class v ON v.oid = rw.ev_class
  JOIN pg_namespace v_ns ON v_ns.oid = v.relnamespace
  JOIN pg_class tgt ON tgt.oid = d.refobjid
  JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
  WHERE d.refclassid = 'pg_class'::regclass
    AND d.classid = 'pg_rewrite'::regclass
    AND d.deptype = 'n'
    AND tgt_ns.nspname = 'public'
    AND tgt.relname IN ('workers', 'attendance', 'payroll_records')
    AND NOT (v_ns.nspname = 'public' AND v.relname IN ('workers', 'attendance', 'payroll_records'));

  IF v_ext_views > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % view(s) referencing legacy tables.', v_ext_views;
  END IF;

  -- Check 3: RLS policies on other tables (any schema) referencing legacy tables
  SELECT count(*) INTO v_ext_policies
  FROM pg_depend d
  JOIN pg_policy pol ON pol.oid = d.objid
  JOIN pg_class tbl ON tbl.oid = pol.polrelid
  JOIN pg_namespace tbl_ns ON tbl_ns.oid = tbl.relnamespace
  JOIN pg_class tgt ON tgt.oid = d.refobjid
  JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
  WHERE d.refclassid = 'pg_class'::regclass
    AND d.classid = 'pg_policy'::regclass
    AND tgt_ns.nspname = 'public'
    AND tgt.relname IN ('workers', 'attendance', 'payroll_records')
    AND NOT (tbl_ns.nspname = 'public' AND tbl.relname IN ('workers', 'attendance', 'payroll_records'));

  IF v_ext_policies > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % external RLS policy(ies) referencing legacy tables.', v_ext_policies;
  END IF;

  -- Check 4: Triggers on other tables (any schema) calling enforce_active_owned_worker()
  SELECT count(*) INTO v_ext_triggers
  FROM pg_trigger t
  JOIN pg_proc p ON p.oid = t.tgfoid
  JOIN pg_namespace pn ON pn.oid = p.pronamespace
  JOIN pg_class tbl ON tbl.oid = t.tgrelid
  JOIN pg_namespace tn ON tn.oid = tbl.relnamespace
  WHERE NOT t.tgisinternal
    AND pn.nspname = 'public'
    AND p.proname = 'enforce_active_owned_worker'
    AND NOT (tn.nspname = 'public' AND tbl.relname IN ('workers', 'attendance', 'payroll_records'));

  IF v_ext_triggers > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % external trigger(s) calling enforce_active_owned_worker().', v_ext_triggers;
  END IF;

  -- Check 5: Functions across all non-system schemas referencing legacy tables or helper function
  SELECT count(*) INTO v_ext_funcs
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND NOT (n.nspname = 'public' AND p.proname = 'enforce_active_owned_worker')
    AND regexp_replace(COALESCE(p.prosrc, ''), '--[^\n]*', '', 'g')
        ~* '(\m(payroll_records|enforce_active_owned_worker)\M|\mpublic\.(workers|attendance)\M|\m(from|join|into|update|table|references)\s+(only\s+)?(public\.)?(workers|attendance)\M)';

  IF v_ext_funcs > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % non-system function(s) referencing legacy tables or enforce_active_owned_worker.', v_ext_funcs;
  END IF;

  -- Check 6: Publications referencing legacy tables
  SELECT count(*) INTO v_pub_tables
  FROM pg_publication_tables
  WHERE schemaname = 'public'
    AND tablename IN ('workers', 'attendance', 'payroll_records');

  IF v_pub_tables > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % publication membership(s) for legacy tables.', v_pub_tables;
  END IF;

  -- Check 7: pg_depend references to public.enforce_active_owned_worker() outside legacy triggers
  IF to_regprocedure('public.enforce_active_owned_worker()') IS NOT NULL THEN
    SELECT count(*) INTO v_ext_proc_deps
    FROM pg_depend d
    WHERE d.refclassid = 'pg_proc'::regclass
      AND d.refobjid = to_regprocedure('public.enforce_active_owned_worker()')
      AND NOT (
        d.classid = 'pg_trigger'::regclass
        AND d.objid IN (
          SELECT t.oid
          FROM pg_trigger t
          JOIN pg_class tbl ON tbl.oid = t.tgrelid
          JOIN pg_namespace tn ON tn.oid = tbl.relnamespace
          WHERE tn.nspname = 'public'
            AND tbl.relname IN ('workers', 'attendance', 'payroll_records')
        )
      );

    IF v_ext_proc_deps > 0 THEN
      RAISE EXCEPTION 'ABORT_86: Found % external pg_depend reference(s) to enforce_active_owned_worker().', v_ext_proc_deps;
    END IF;
  END IF;

  -- Check 8: Any other pg_depend references to legacy tables (refclassid = pg_class)
  SELECT count(*) INTO v_ext_class_deps
  FROM pg_depend d
  JOIN pg_class tgt ON tgt.oid = d.refobjid
  JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
  WHERE d.refclassid = 'pg_class'::regclass
    AND tgt_ns.nspname = 'public'
    AND tgt.relname IN ('workers', 'attendance', 'payroll_records')
    AND d.deptype = 'n'
    AND d.classid NOT IN (
      'pg_type'::regclass,
      'pg_rewrite'::regclass,
      'pg_constraint'::regclass,
      'pg_policy'::regclass,
      'pg_trigger'::regclass,
      'pg_attrdef'::regclass
    )
    AND NOT (
      d.classid = 'pg_class'::regclass
      AND d.objid IN (
        SELECT c.oid FROM pg_class c
        WHERE c.relnamespace = tgt_ns.oid
          AND c.relname IN ('workers', 'attendance', 'payroll_records')
      )
    );

  IF v_ext_class_deps > 0 THEN
    RAISE EXCEPTION 'ABORT_86: Found % other external pg_depend object(s) referencing legacy tables.', v_ext_class_deps;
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

-- 4. Revoke & drop legacy worker helper function (no CASCADE)
DO $$
BEGIN
  IF to_regprocedure('public.enforce_active_owned_worker()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.enforce_active_owned_worker() FROM PUBLIC, anon, authenticated';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.enforce_active_owned_worker();

-- 5. Drop strict-prefix redundant indexes on active tables (replacement indexes verified above)
DROP INDEX IF EXISTS public.idx_cash_txn_owner_site_date;
DROP INDEX IF EXISTS public.idx_material_movements_owner_site;

NOTIFY pgrst, 'reload schema';

COMMIT;
