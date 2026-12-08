# Production Migration Procedure (Stage 8.4 → Stage 8.6)

**Target Production Project:** `cagynfodmhcpjxyruuuh`

---

## Stage 8.4 — Additive Hardening & Performance Migrations (Completed)

1. **Preflight Checks (Read-Only):**
   Run [`01_production_preflight_checks.sql`](./01_production_preflight_checks.sql) in Supabase SQL Editor.
2. **Backup & Restore Verification:**
   Follow [`02_backup_and_restore_verification.md`](./02_backup_and_restore_verification.md) to take a PITR/logical backup + `site-images` storage backup and verify restore parity on an isolated instance.
3. **Concurrent Index Creation (Autocommit / Outside Transaction):**
   Run [`03_concurrent_indexes.sql`](./03_concurrent_indexes.sql) outside any transaction block and confirm all 9 indexes report `indisvalid = true` and `indisready = true`.
4. **Additive Migrations (`016`, `017`, `018`, `019`, `021`):**
   Run [`04_additive_migrations_016_017_018_019_021.sql`](./04_additive_migrations_016_017_018_019_021.sql) inside its single atomic transaction.
   > **Note:** This step creates `public.material_movements` constraint `chk_material_movements_quantity_by_type` with `NOT VALID` so historical rows are preserved while enforcing signed rules on future writes.
5. **Additional Movement Quantity Constraint Validation (Completed in Production):**
   After Step 4 succeeds and preflight/audit confirms `0` invalid movement quantities, validate the constraint so PostgreSQL marks `convalidated = true`:
   ```sql
   ALTER TABLE public.material_movements
     VALIDATE CONSTRAINT chk_material_movements_quantity_by_type;
   ```
   Verify `convalidated = true` in `pg_constraint` for `chk_material_movements_quantity_by_type`.
6. **Post-Migration Verification (Read-Only):**
   Run [`05_post_migration_verification.sql`](./05_post_migration_verification.sql) and confirm all 37 checks pass.

---

## Stage 8.6 — Deferred Legacy Table Removal (Migration 020)

> **Backup Note:** The owner previously waived the full data backup for Stage 8.6 because all existing records are test data. Confirm a **schema recovery snapshot** (e.g., Supabase Dashboard/PITR schema snapshot or `pg_dump --schema-only`) is available before executing.

Execute **only after** explicit owner approval, confirmation of 0 rows in `workers`, `attendance`, and `payroll_records`, confirmation that no installed physical-device APK queries those tables, and confirmation of schema recovery snapshot availability:

1. **Legacy Table & Redundant Index Removal:**
   Run [`../stage86/01_cleanup_legacy_tables_020.sql`](../stage86/01_cleanup_legacy_tables_020.sql) in Supabase SQL Editor.
   - Locks `payroll_records`, `attendance`, and `workers` in `ACCESS EXCLUSIVE` mode (`lock_timeout = '5s'`).
   - Asserts all 8 active tables exist and the 3 legacy tables have `0` rows.
   - Verifies exact replacement index definitions (`idx_site_cash_owner_site_date`, `idx_material_movements_owner_site_date`) and `indisvalid`/`indisready` before dropping superseded indexes.
   - Verifies zero cross-schema external FKs, views, policies, triggers, functions, publications, or `pg_depend` references (filtered by `refclassid`).
   - Drops legacy triggers, drops `payroll_records` -> `attendance` -> `workers` without `CASCADE`, drops `enforce_active_owned_worker()`, and drops the 2 superseded indexes (`idx_cash_txn_owner_site_date`, `idx_material_movements_owner_site`).
2. **Trigger Function Permission Correction (if `authenticated` inherited default `EXECUTE`):**
   Supabase `ALTER DEFAULT PRIVILEGES` grants `EXECUTE` to `authenticated` on newly created functions in `public`. Always revoke `EXECUTE` from `PUBLIC, anon, authenticated` on trigger-only functions (`04_additive_migrations_016_017_018_019_021.sql` is updated accordingly). If upgrading an environment where only `PUBLIC, anon` was revoked, run [`../stage86/03_fix_trigger_function_permissions.sql`](../stage86/03_fix_trigger_function_permissions.sql).
3. **Post-Cleanup Verification (Read-Only):**
   Run [`../stage86/02_post_cleanup_verification.sql`](../stage86/02_post_cleanup_verification.sql) and confirm all rows—including `OVERALL_STAGE_86_VERIFICATION`—return `status = 'PASS'`.
