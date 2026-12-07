-- ==============================================================================
-- Migration 020: Drop Unused Legacy Worker/Attendance/Payroll Tables & Redundant Indexes
-- Stage 7.3.4 – Database Cleanup and Final Schema Optimization
--
-- Forward-only cleanup migration; preserves deployed migrations 001-019.
--
-- IMPORTANT PRODUCTION ARCHIVAL GUARD:
--   Before applying to production, verify row counts in public.workers,
--   public.attendance, and public.payroll_records. If any table is non-empty,
--   export/archive historical rows before executing this migration.
-- ==============================================================================

-- 1. Drop triggers on legacy tables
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

-- 2. Drop legacy tables in leaf-to-root FK order (no CASCADE)
DROP TABLE IF EXISTS public.payroll_records;
DROP TABLE IF EXISTS public.attendance;
DROP TABLE IF EXISTS public.workers;

-- 3. Drop legacy worker helper function (only referenced by attendance/payroll_records)
DROP FUNCTION IF EXISTS public.enforce_active_owned_worker();

-- 4. Drop strict-prefix redundant indexes on active tables
DROP INDEX IF EXISTS public.idx_cash_txn_owner_site_date;
DROP INDEX IF EXISTS public.idx_material_movements_owner_site;
