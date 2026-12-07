-- ==============================================================================
-- Stage 7.3.2 – Reproducible Fresh Database Bootstrap Runner (DEF-731-003)
-- Target: FRESH / EMPTY ISOLATED PostgreSQL / Supabase database ONLY.
-- Preserves deployed migration files 001-017 unmodified (preserving prod checksums).
--
-- Usage (psql from repo root):
--   psql "$ISOLATED_DB_URL" -v ON_ERROR_STOP=1 -f supabase/verification/stage732_fresh_bootstrap.sql
--
-- Documented Historical Replay / Retry Risks (001-017):
--   1. 004 -> 005 conflict: 004_expenses_rebuild.sql conditionally renames
--      expenses.date -> expense_date; 005_add_expense_date.sql unconditionally
--      runs `ALTER TABLE public.expenses RENAME COLUMN "date" TO expense_date;`
--      which fails on a fresh DB. This bootstrap runner handles the 004->005
--      transition safely without rewriting deployed migration 005.
--   2. 002_add_material_constraints.sql: `ADD CONSTRAINT chk_materials_used_validity`
--      is not idempotent if re-executed on an already-migrated schema.
--   3. 007_site_labor.sql: `CREATE TABLE public.site_labor`, `CREATE POLICY`, and
--      `CREATE INDEX` lack `IF NOT EXISTS` / `DROP IF EXISTS` (table is later
--      dropped by 008_site_labor_daily.sql). Not safe to re-run independently.
--   4. 013_labor_shift_counts.sql: `ADD CONSTRAINT site_labor_daily_shift_counts_check`
--      lacks `IF NOT EXISTS` and is not safe to re-run independently.
-- ==============================================================================

\ir ../migrations/001_initial_schema.sql
\ir ../migrations/002_add_material_constraints.sql
\ir ../migrations/003_financial_architecture.sql
\ir ../migrations/004_expenses_rebuild.sql

-- Compatibility shim for 005_add_expense_date.sql on fresh DBs where 004 already
-- renamed `date` -> `expense_date`. Temporarily restores `date` alias only if
-- `expense_date` already exists and `date` does not, then lets 005 rename it back
-- cleanly (or if 005 runs directly, `RENAME COLUMN "date" TO expense_date` succeeds).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'expenses' AND column_name = 'expense_date'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'expenses' AND column_name = 'date'
  ) THEN
    -- Temporarily rename back so unmodified 005_add_expense_date.sql replays cleanly
    ALTER TABLE public.expenses RENAME COLUMN expense_date TO "date";
  END IF;
END $$;

\ir ../migrations/005_add_expense_date.sql
\ir ../migrations/006_account_data_isolation.sql
\ir ../migrations/007_site_labor.sql
\ir ../migrations/008_site_labor_daily.sql
\ir ../migrations/009_site_cash_book.sql
\ir ../migrations/010_expand_site_labor_roles.sql
\ir ../migrations/011_enable_realtime_notifications.sql
\ir ../migrations/012_fix_expenses_category_constraint.sql
\ir ../migrations/013_labor_shift_counts.sql
\ir ../migrations/014_client_restructure_support.sql
\ir ../migrations/015_site_cover_image_storage.sql
\ir ../migrations/016_security_hardening_and_reconciliation.sql
\ir ../migrations/017_ownership_integrity_hardening.sql
\ir ../migrations/018_atomic_inventory_and_ownership_integrity.sql
\ir ../migrations/019_server_aggregation_and_indexes.sql
\ir ../migrations/020_drop_legacy_worker_tables.sql
