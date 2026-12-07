-- ==============================================================================
-- GRN Construction Mobile App - Migration 018 (LOCAL ONLY - DO NOT APPLY TO LIVE)
-- Description: Atomic Inventory Operations, Concurrency Locking, & Site/Owner Integrity
--   Resolves: DEF-P3-002, DEF-P7-003, DEF-P7-002, DEF-P2-016,
--             DEF-731-001, DEF-731-004, DEF-731-005, DEF-731-007,
--             DEF-731-008, DEF-731-010, DEF-731-011
--   1. Idempotency key on material_movements + DEFAULT auth.uid() consistency
--   2. Signed ADJUSTMENT support + finite/non-zero quantity CHECK constraint
--   3. Hardened update_updated_at_column() + missing site_labor_daily trigger
--   4. Deterministic trigger ordering (trg_10 -> trg_20 -> trg_25 -> trg_30 -> trg_40)
--   5. Active-site & active-worker FOR SHARE locks on INSERT and UPDATE reassignment
--   6. 64-bit hashtextextended advisory locks acquired in deterministic order
--   7. Payload-conflict-aware idempotent record_material_movement_atomic RPC
--   8. Least-privilege REVOKE PUBLIC/anon + GRANT authenticated on RPCs
--   9. RLS INSERT & UPDATE hardening across all child tables
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

LOCK TABLE
  public.sites,
  public.materials,
  public.material_movements,
  public.site_labor_daily,
  public.expenses,
  public.site_cash_transactions,
  public.workers,
  public.attendance,
  public.payroll_records
IN SHARE ROW EXCLUSIVE MODE;

-- 1. Preconditions: verify required tables exist
DO $$
BEGIN
  IF to_regclass('public.sites') IS NULL
     OR to_regclass('public.materials') IS NULL
     OR to_regclass('public.material_movements') IS NULL
     OR to_regclass('public.expenses') IS NULL
     OR to_regclass('public.site_cash_transactions') IS NULL
     OR to_regclass('public.site_labor_daily') IS NULL
     OR to_regclass('public.workers') IS NULL
     OR to_regclass('public.attendance') IS NULL
     OR to_regclass('public.payroll_records') IS NULL THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Required public tables are missing.';
  END IF;
END
$$;

-- 2. Idempotency key on material_movements + owner_id defaults + signed ADJUSTMENT constraint
ALTER TABLE public.material_movements
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.material_movements
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

ALTER TABLE public.site_cash_transactions
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

CREATE UNIQUE INDEX IF NOT EXISTS uq_material_movements_owner_idempotency
  ON public.material_movements(owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Drop legacy non-negative constraint (014) and replace with type-aware signed constraint
-- NOT VALID preserves any historical rows while enforcing on all future INSERT/UPDATE.
ALTER TABLE public.material_movements
  DROP CONSTRAINT IF EXISTS material_movements_quantity_check;

ALTER TABLE public.material_movements
  DROP CONSTRAINT IF EXISTS chk_material_movements_quantity_by_type;

ALTER TABLE public.material_movements
  ADD CONSTRAINT chk_material_movements_quantity_by_type CHECK (
    quantity IS NOT NULL
    AND quantity > '-Infinity'::numeric
    AND quantity < 'Infinity'::numeric
    AND (
      (movement_type IN ('USAGE', 'RETURN') AND quantity > 0)
      OR (movement_type = 'ADJUSTMENT' AND quantity <> 0)
    )
  ) NOT VALID;

-- 3. Harden update_updated_at_column (DEF-731-011) & add missing trigger on site_labor_daily (DEF-731-010)
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_site_labor_daily_updated_at ON public.site_labor_daily;
DROP TRIGGER IF EXISTS trg_40_site_labor_daily_updated_at ON public.site_labor_daily;
CREATE TRIGGER trg_40_site_labor_daily_updated_at
  BEFORE UPDATE ON public.site_labor_daily
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4. Authenticated owner enforcement trigger (trg_10_* runs FIRST in alphabetical order)
CREATE OR REPLACE FUNCTION public.enforce_authenticated_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.owner_id IS NULL THEN
        NEW.owner_id := v_uid;
      ELSIF NEW.owner_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'UNAUTHORIZED_OWNER: owner_id must match authenticated user.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.owner_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'UNAUTHORIZED_OWNER: owner_id cannot be reassigned.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sites_enforce_owner ON public.sites;
DROP TRIGGER IF EXISTS trg_10_sites_enforce_owner ON public.sites;
CREATE TRIGGER trg_10_sites_enforce_owner
  BEFORE INSERT OR UPDATE ON public.sites
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_materials_enforce_owner ON public.materials;
DROP TRIGGER IF EXISTS trg_10_materials_enforce_owner ON public.materials;
CREATE TRIGGER trg_10_materials_enforce_owner
  BEFORE INSERT OR UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_material_movements_enforce_owner ON public.material_movements;
DROP TRIGGER IF EXISTS trg_10_material_movements_enforce_owner ON public.material_movements;
CREATE TRIGGER trg_10_material_movements_enforce_owner
  BEFORE INSERT OR UPDATE ON public.material_movements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_expenses_enforce_owner ON public.expenses;
DROP TRIGGER IF EXISTS trg_10_expenses_enforce_owner ON public.expenses;
CREATE TRIGGER trg_10_expenses_enforce_owner
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_site_cash_enforce_owner ON public.site_cash_transactions;
DROP TRIGGER IF EXISTS trg_10_site_cash_enforce_owner ON public.site_cash_transactions;
CREATE TRIGGER trg_10_site_cash_enforce_owner
  BEFORE INSERT OR UPDATE ON public.site_cash_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_site_labor_daily_enforce_owner ON public.site_labor_daily;
DROP TRIGGER IF EXISTS trg_10_site_labor_daily_enforce_owner ON public.site_labor_daily;
CREATE TRIGGER trg_10_site_labor_daily_enforce_owner
  BEFORE INSERT OR UPDATE ON public.site_labor_daily
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_workers_enforce_owner ON public.workers;
DROP TRIGGER IF EXISTS trg_10_workers_enforce_owner ON public.workers;
CREATE TRIGGER trg_10_workers_enforce_owner
  BEFORE INSERT OR UPDATE ON public.workers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_attendance_enforce_owner ON public.attendance;
DROP TRIGGER IF EXISTS trg_10_attendance_enforce_owner ON public.attendance;
CREATE TRIGGER trg_10_attendance_enforce_owner
  BEFORE INSERT OR UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_payroll_records_enforce_owner ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_10_payroll_records_enforce_owner ON public.payroll_records;
CREATE TRIGGER trg_10_payroll_records_enforce_owner
  BEFORE INSERT OR UPDATE ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

-- 5. Concurrency-safe active-site lock (FOR SHARE) on child INSERT & UPDATE (trg_20_*)
CREATE OR REPLACE FUNCTION public.enforce_active_owned_site()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_site_owner uuid;
  v_deleted_at timestamptz;
  v_require_active boolean;
BEGIN
  SELECT owner_id, deleted_at
  INTO v_site_owner, v_deleted_at
  FROM public.sites
  WHERE id = NEW.site_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SITE_NOT_FOUND: Target site does not exist.'
      USING ERRCODE = '23503';
  END IF;

  IF v_site_owner IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED_SITE: Target site belongs to a different owner.'
      USING ERRCODE = '42501';
  END IF;

  -- Require active (non-deleted) site on INSERT or when reassigning site_id on UPDATE.
  -- Preserves authorized soft-delete cleanup on existing records under already-deleted sites.
  v_require_active := (TG_OP = 'INSERT') OR (NEW.site_id IS DISTINCT FROM OLD.site_id);

  IF v_require_active AND v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'SITE_DELETED: Cannot attach or reassign records to a deleted site.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_materials_active_site ON public.materials;
DROP TRIGGER IF EXISTS trg_20_materials_active_site ON public.materials;
CREATE TRIGGER trg_20_materials_active_site
  BEFORE INSERT OR UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_material_movements_active_site ON public.material_movements;
DROP TRIGGER IF EXISTS trg_20_material_movements_active_site ON public.material_movements;
CREATE TRIGGER trg_20_material_movements_active_site
  BEFORE INSERT OR UPDATE ON public.material_movements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_expenses_active_site ON public.expenses;
DROP TRIGGER IF EXISTS trg_20_expenses_active_site ON public.expenses;
CREATE TRIGGER trg_20_expenses_active_site
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_site_cash_active_site ON public.site_cash_transactions;
DROP TRIGGER IF EXISTS trg_20_site_cash_active_site ON public.site_cash_transactions;
CREATE TRIGGER trg_20_site_cash_active_site
  BEFORE INSERT OR UPDATE ON public.site_cash_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_site_labor_daily_active_site ON public.site_labor_daily;
DROP TRIGGER IF EXISTS trg_20_site_labor_daily_active_site ON public.site_labor_daily;
CREATE TRIGGER trg_20_site_labor_daily_active_site
  BEFORE INSERT OR UPDATE ON public.site_labor_daily
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_workers_active_site ON public.workers;
DROP TRIGGER IF EXISTS trg_20_workers_active_site ON public.workers;
CREATE TRIGGER trg_20_workers_active_site
  BEFORE INSERT OR UPDATE ON public.workers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_attendance_active_site ON public.attendance;
DROP TRIGGER IF EXISTS trg_20_attendance_active_site ON public.attendance;
CREATE TRIGGER trg_20_attendance_active_site
  BEFORE INSERT OR UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_payroll_records_active_site ON public.payroll_records;
DROP TRIGGER IF EXISTS trg_20_payroll_records_active_site ON public.payroll_records;
CREATE TRIGGER trg_20_payroll_records_active_site
  BEFORE INSERT OR UPDATE ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

-- 5b. Concurrency-safe active-worker lock (FOR SHARE) on attendance & payroll_records (trg_25_*)
CREATE OR REPLACE FUNCTION public.enforce_active_owned_worker()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_worker_owner uuid;
  v_deleted_at timestamptz;
  v_require_active boolean;
BEGIN
  SELECT owner_id, deleted_at
  INTO v_worker_owner, v_deleted_at
  FROM public.workers
  WHERE id = NEW.worker_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WORKER_NOT_FOUND: Target worker does not exist.'
      USING ERRCODE = '23503';
  END IF;

  IF v_worker_owner IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'UNAUTHORIZED_WORKER: Target worker belongs to a different owner.'
      USING ERRCODE = '42501';
  END IF;

  v_require_active := (TG_OP = 'INSERT') OR (NEW.worker_id IS DISTINCT FROM OLD.worker_id);

  IF v_require_active AND v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'WORKER_DELETED: Cannot attach or reassign records to a deleted worker.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_25_attendance_active_worker ON public.attendance;
CREATE TRIGGER trg_25_attendance_active_worker
  BEFORE INSERT OR UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_worker();

DROP TRIGGER IF EXISTS trg_25_payroll_records_active_worker ON public.payroll_records;
CREATE TRIGGER trg_25_payroll_records_active_worker
  BEFORE INSERT OR UPDATE ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_worker();

-- 6. Deterministic 64-bit advisory lock helper & atomic material group net stock
-- Uses hashtextextended(key, 0) -> 64-bit bigint, acquired in ascending order to prevent deadlocks.
-- Under PostgreSQL READ COMMITTED isolation, acquiring the lock before querying
-- compute_material_group_net_stock() guarantees each query sees the latest committed snapshot.
CREATE OR REPLACE FUNCTION public.acquire_material_group_locks(
  p_key_a text,
  p_key_b text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lock_a bigint;
  v_lock_b bigint;
BEGIN
  v_lock_a := hashtextextended(COALESCE(p_key_a, ''), 0);
  IF p_key_b IS NULL OR p_key_b = p_key_a THEN
    PERFORM pg_advisory_xact_lock(v_lock_a);
    RETURN;
  END IF;

  v_lock_b := hashtextextended(p_key_b, 0);
  IF v_lock_a <= v_lock_b THEN
    PERFORM pg_advisory_xact_lock(v_lock_a);
    IF v_lock_b <> v_lock_a THEN
      PERFORM pg_advisory_xact_lock(v_lock_b);
    END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(v_lock_b);
    PERFORM pg_advisory_xact_lock(v_lock_a);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.compute_material_group_net_stock(
  p_owner_id uuid,
  p_site_id uuid,
  p_name text,
  p_unit text,
  p_exclude_material_id uuid DEFAULT NULL,
  p_exclude_movement_id uuid DEFAULT NULL
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH mat_sum AS (
    SELECT COALESCE(SUM(COALESCE(quantity, received, 0) - COALESCE(used, 0)), 0) AS net
    FROM public.materials
    WHERE owner_id = p_owner_id
      AND site_id = p_site_id
      AND deleted_at IS NULL
      AND lower(trim(name)) = lower(trim(p_name))
      AND lower(trim(unit)) = lower(trim(p_unit))
      AND (p_exclude_material_id IS NULL OR id <> p_exclude_material_id)
  ),
  mv_sum AS (
    SELECT COALESCE(SUM(
      CASE
        WHEN movement_type = 'USAGE' THEN -quantity
        WHEN movement_type IN ('RETURN', 'ADJUSTMENT') THEN quantity
        ELSE 0
      END
    ), 0) AS net
    FROM public.material_movements
    WHERE owner_id = p_owner_id
      AND site_id = p_site_id
      AND lower(trim(material_name)) = lower(trim(p_name))
      AND lower(trim(unit)) = lower(trim(p_unit))
      AND (p_exclude_movement_id IS NULL OR id <> p_exclude_movement_id)
  )
  SELECT (SELECT net FROM mat_sum) + (SELECT net FROM mv_sum);
$$;

CREATE OR REPLACE FUNCTION public.validate_material_movement_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_key text;
  v_old_key text;
  v_available numeric;
  v_old_available numeric;
  v_delta numeric;
  v_old_delta numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_old_key := OLD.owner_id::text || '::' || OLD.site_id::text || '::' || lower(trim(OLD.material_name)) || '::' || lower(trim(OLD.unit));
    PERFORM public.acquire_material_group_locks(v_old_key, NULL);

    v_old_delta := CASE
      WHEN OLD.movement_type = 'USAGE' THEN -OLD.quantity
      WHEN OLD.movement_type IN ('RETURN', 'ADJUSTMENT') THEN OLD.quantity
      ELSE 0
    END;

    IF v_old_delta > 0 THEN
      v_old_available := public.compute_material_group_net_stock(
        OLD.owner_id, OLD.site_id, OLD.material_name, OLD.unit, NULL, OLD.id
      );
      IF v_old_available < 0 THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK: Cannot delete movement because remaining stock would drop to % %.',
          v_old_available, trim(OLD.unit)
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  -- Reject NULL, NaN, Infinity, -Infinity
  IF NEW.quantity IS NULL OR NOT (NEW.quantity > '-Infinity'::numeric AND NEW.quantity < 'Infinity'::numeric) THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: Movement quantity must be a finite number.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.movement_type IN ('USAGE', 'RETURN') THEN
    IF NEW.quantity <= 0 THEN
      RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: % quantity must be greater than 0.', NEW.movement_type
        USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.movement_type = 'ADJUSTMENT' THEN
    IF NEW.quantity = 0 THEN
      RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: ADJUSTMENT quantity must not be zero.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_MOVEMENT_TYPE: Unsupported movement type "%".', NEW.movement_type
      USING ERRCODE = '22023';
  END IF;

  v_new_key := NEW.owner_id::text || '::' || NEW.site_id::text || '::' || lower(trim(NEW.material_name)) || '::' || lower(trim(NEW.unit));
  IF TG_OP = 'UPDATE' THEN
    v_old_key := OLD.owner_id::text || '::' || OLD.site_id::text || '::' || lower(trim(OLD.material_name)) || '::' || lower(trim(OLD.unit));
  ELSE
    v_old_key := NULL;
  END IF;

  -- Acquire deterministic 64-bit advisory locks BEFORE reading committed stock state
  PERFORM public.acquire_material_group_locks(v_new_key, v_old_key);

  v_delta := CASE
    WHEN NEW.movement_type = 'USAGE' THEN -NEW.quantity
    ELSE NEW.quantity
  END;

  -- Check NEW group whenever movement reduces stock (USAGE or negative ADJUSTMENT)
  IF v_delta < 0 THEN
    v_available := public.compute_material_group_net_stock(
      NEW.owner_id,
      NEW.site_id,
      NEW.material_name,
      NEW.unit,
      NULL,
      CASE WHEN TG_OP = 'UPDATE' THEN OLD.id ELSE NULL END
    );

    IF v_available + v_delta < 0 THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: Requested movement (% %) exceeds available stock (% %).',
        abs(v_delta), trim(NEW.unit), v_available, trim(NEW.unit)
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- On UPDATE, if group changed and OLD movement added stock, verify OLD group doesn't drop negative
  IF TG_OP = 'UPDATE' AND v_old_key IS DISTINCT FROM v_new_key THEN
    v_old_delta := CASE
      WHEN OLD.movement_type = 'USAGE' THEN -OLD.quantity
      WHEN OLD.movement_type IN ('RETURN', 'ADJUSTMENT') THEN OLD.quantity
      ELSE 0
    END;
    IF v_old_delta > 0 THEN
      v_old_available := public.compute_material_group_net_stock(
        OLD.owner_id, OLD.site_id, OLD.material_name, OLD.unit, NULL, OLD.id
      );
      IF v_old_available < 0 THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK: Cannot move/rename movement because existing group depends on it (deficit % %).',
          abs(v_old_available), trim(OLD.unit)
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_material_movements_validate_stock ON public.material_movements;
DROP TRIGGER IF EXISTS trg_30_material_movements_validate_stock ON public.material_movements;
CREATE TRIGGER trg_30_material_movements_validate_stock
  BEFORE INSERT OR UPDATE OR DELETE ON public.material_movements
  FOR EACH ROW EXECUTE FUNCTION public.validate_material_movement_stock();

CREATE OR REPLACE FUNCTION public.validate_material_stock_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_key text;
  v_old_key text;
  v_other_net numeric;
  v_new_other_net numeric;
  v_same_group boolean;
BEGIN
  IF NEW.quantity IS NULL OR NOT (NEW.quantity > '-Infinity'::numeric AND NEW.quantity < 'Infinity'::numeric) OR NEW.quantity < 0
     OR NEW.used IS NULL OR NOT (NEW.used > '-Infinity'::numeric AND NEW.used < 'Infinity'::numeric) OR NEW.used < 0
     OR NEW.unit_price IS NULL OR NOT (NEW.unit_price > '-Infinity'::numeric AND NEW.unit_price < 'Infinity'::numeric) OR NEW.unit_price < 0
     OR NEW.total_cost IS NULL OR NOT (NEW.total_cost > '-Infinity'::numeric AND NEW.total_cost < 'Infinity'::numeric) OR NEW.total_cost < 0 THEN
    RAISE EXCEPTION 'INVALID_MATERIAL_VALUES: Material quantities and costs must be finite non-negative numbers.'
      USING ERRCODE = '22023';
  END IF;

  v_new_key := NEW.owner_id::text || '::' || NEW.site_id::text || '::' || lower(trim(NEW.name)) || '::' || lower(trim(NEW.unit));
  IF TG_OP = 'UPDATE' THEN
    v_old_key := OLD.owner_id::text || '::' || OLD.site_id::text || '::' || lower(trim(OLD.name)) || '::' || lower(trim(OLD.unit));
  ELSE
    v_old_key := NULL;
  END IF;

  -- Lock BOTH OLD and NEW groups in deterministic ascending 64-bit key order
  PERFORM public.acquire_material_group_locks(v_new_key, v_old_key);

  IF TG_OP = 'UPDATE' THEN
    v_same_group := (v_old_key = v_new_key);

    IF (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL)
       OR NEW.quantity < OLD.quantity
       OR NEW.used > OLD.used
       OR NOT v_same_group THEN
      v_other_net := public.compute_material_group_net_stock(
        OLD.owner_id,
        OLD.site_id,
        OLD.name,
        OLD.unit,
        OLD.id,
        NULL
      );

      IF NEW.deleted_at IS NOT NULL THEN
        IF v_other_net < 0 THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK: Cannot delete purchase because recorded usage exceeds remaining stock by % %.',
            abs(v_other_net), trim(OLD.unit)
            USING ERRCODE = 'P0001';
        END IF;
      ELSIF v_same_group THEN
        IF v_other_net + (NEW.quantity - NEW.used) < 0 THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK: Cannot reduce stock below recorded usage (deficit % %).',
            abs(v_other_net + (NEW.quantity - NEW.used)), trim(NEW.unit)
            USING ERRCODE = 'P0001';
        END IF;
      ELSE
        IF OLD.deleted_at IS NULL AND v_other_net < 0 THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK: Cannot move/rename material while existing group has recorded usage depending on it.'
            USING ERRCODE = 'P0001';
        END IF;
        v_new_other_net := public.compute_material_group_net_stock(
          NEW.owner_id, NEW.site_id, NEW.name, NEW.unit, OLD.id, NULL
        );
        IF v_new_other_net + (NEW.quantity - NEW.used) < 0 THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK: Target material group would have negative stock (deficit % %).',
            abs(v_new_other_net + (NEW.quantity - NEW.used)), trim(NEW.unit)
            USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_materials_validate_stock ON public.materials;
DROP TRIGGER IF EXISTS trg_30_materials_validate_stock ON public.materials;
CREATE TRIGGER trg_30_materials_validate_stock
  BEFORE INSERT OR UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.validate_material_stock_mutation();

-- 7. Atomic RPCs (SECURITY INVOKER, pinned search_path, payload-conflict idempotency)
CREATE OR REPLACE FUNCTION public.record_material_movement_atomic(
  p_site_id uuid,
  p_material_name text,
  p_unit text,
  p_movement_type text,
  p_quantity numeric,
  p_movement_date date DEFAULT CURRENT_DATE,
  p_remarks text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.material_movements
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := NULLIF(trim(COALESCE(p_material_name, '')), '');
  v_unit text := NULLIF(trim(COALESCE(p_unit, '')), '');
  v_type text := upper(trim(COALESCE(p_movement_type, '')));
  v_date date := COALESCE(p_movement_date, CURRENT_DATE);
  v_remarks text := NULLIF(trim(COALESCE(p_remarks, '')), '');
  v_idemp_key text := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_existing public.material_movements;
  v_inserted public.material_movements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;

  IF p_site_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PARAMETER: site_id is required.' USING ERRCODE = '22023';
  END IF;
  IF v_name IS NULL OR v_unit IS NULL THEN
    RAISE EXCEPTION 'INVALID_PARAMETER: material_name and unit are required.' USING ERRCODE = '22023';
  END IF;
  IF v_type NOT IN ('USAGE', 'RETURN', 'ADJUSTMENT') THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_TYPE: Unsupported movement type "%".', v_type USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR NOT (p_quantity > '-Infinity'::numeric AND p_quantity < 'Infinity'::numeric) THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: Quantity must be a finite number.' USING ERRCODE = '22023';
  END IF;
  IF v_type IN ('USAGE', 'RETURN') AND p_quantity <= 0 THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: % quantity must be greater than 0.', v_type USING ERRCODE = '22023';
  END IF;
  IF v_type = 'ADJUSTMENT' AND p_quantity = 0 THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: ADJUSTMENT quantity must not be zero.' USING ERRCODE = '22023';
  END IF;

  IF v_idemp_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.material_movements
    WHERE owner_id = v_uid AND idempotency_key = v_idemp_key
    LIMIT 1;

    IF FOUND THEN
      IF v_existing.site_id IS DISTINCT FROM p_site_id
         OR lower(trim(v_existing.material_name)) IS DISTINCT FROM lower(v_name)
         OR lower(trim(v_existing.unit)) IS DISTINCT FROM lower(v_unit)
         OR v_existing.movement_type IS DISTINCT FROM v_type
         OR v_existing.quantity IS DISTINCT FROM p_quantity
         OR v_existing.movement_date IS DISTINCT FROM v_date
         OR COALESCE(NULLIF(trim(COALESCE(v_existing.remarks, '')), ''), '') IS DISTINCT FROM COALESCE(v_remarks, '') THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Idempotency key "%" already exists with a different payload.', v_idemp_key
          USING ERRCODE = 'P0001';
      END IF;
      RETURN v_existing;
    END IF;
  END IF;

  INSERT INTO public.material_movements (
    owner_id,
    site_id,
    material_name,
    unit,
    movement_type,
    quantity,
    movement_date,
    remarks,
    idempotency_key
  ) VALUES (
    v_uid,
    p_site_id,
    v_name,
    v_unit,
    v_type,
    p_quantity,
    v_date,
    v_remarks,
    v_idemp_key
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
EXCEPTION
  WHEN unique_violation THEN
    IF v_idemp_key IS NOT NULL THEN
      SELECT * INTO v_existing
      FROM public.material_movements
      WHERE owner_id = v_uid AND idempotency_key = v_idemp_key
      LIMIT 1;
      IF FOUND THEN
        IF v_existing.site_id IS DISTINCT FROM p_site_id
           OR lower(trim(v_existing.material_name)) IS DISTINCT FROM lower(v_name)
           OR lower(trim(v_existing.unit)) IS DISTINCT FROM lower(v_unit)
           OR v_existing.movement_type IS DISTINCT FROM v_type
           OR v_existing.quantity IS DISTINCT FROM p_quantity
           OR v_existing.movement_date IS DISTINCT FROM v_date
           OR COALESCE(NULLIF(trim(COALESCE(v_existing.remarks, '')), ''), '') IS DISTINCT FROM COALESCE(v_remarks, '') THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Idempotency key "%" already exists with a different payload.', v_idemp_key
            USING ERRCODE = 'P0001';
        END IF;
        RETURN v_existing;
      END IF;
    END IF;
    RAISE;
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_site_atomic(p_site_id uuid)
RETURNS public.sites
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_site public.sites;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;

  IF p_site_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PARAMETER: site_id is required.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_site
  FROM public.sites
  WHERE id = p_site_id AND owner_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SITE_NOT_FOUND: Site does not exist or access denied.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.sites
  SET deleted_at = COALESCE(deleted_at, now()),
      updated_at = now()
  WHERE id = p_site_id AND owner_id = v_uid
  RETURNING * INTO v_site;

  RETURN v_site;
END;
$$;

-- Least-privilege execution permissions (DEF-731-008)
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_authenticated_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_active_owned_site() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_active_owned_worker() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.acquire_material_group_locks(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_material_group_locks(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.validate_material_movement_stock() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.validate_material_stock_mutation() FROM PUBLIC, anon;

REVOKE ALL ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.soft_delete_site_atomic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_site_atomic(uuid) TO authenticated;

-- 8. Harden child table RLS INSERT & UPDATE policies (DEF-731-005)
-- INSERT requires active (non-deleted) owned parent(s).
-- UPDATE requires owned parent(s), while triggers enforce active-parent on site_id/worker_id reassignment
-- without blocking authorized soft-delete cleanup on existing rows.

-- materials
DROP POLICY IF EXISTS "Authenticated users can insert materials" ON public.materials;
CREATE POLICY "Authenticated users can insert materials"
  ON public.materials FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Authenticated users can update materials" ON public.materials;
CREATE POLICY "Authenticated users can update materials"
  ON public.materials FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
  );

-- material_movements
DROP POLICY IF EXISTS "Users can insert own material movements" ON public.material_movements;
CREATE POLICY "Users can insert own material movements"
  ON public.material_movements FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Users can update own material movements" ON public.material_movements;
CREATE POLICY "Users can update own material movements"
  ON public.material_movements FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
  );

-- expenses
DROP POLICY IF EXISTS "Authenticated users can insert expenses" ON public.expenses;
CREATE POLICY "Authenticated users can insert expenses"
  ON public.expenses FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Authenticated users can update expenses" ON public.expenses;
CREATE POLICY "Authenticated users can update expenses"
  ON public.expenses FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
  );

-- site_cash_transactions
DROP POLICY IF EXISTS "Users can insert own cash transactions" ON public.site_cash_transactions;
CREATE POLICY "Users can insert own cash transactions"
  ON public.site_cash_transactions FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Users can update own cash transactions" ON public.site_cash_transactions;
CREATE POLICY "Users can update own cash transactions"
  ON public.site_cash_transactions FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
  );

-- site_labor_daily
DROP POLICY IF EXISTS "Users can insert their own site labor daily records" ON public.site_labor_daily;
CREATE POLICY "Users can insert their own site labor daily records"
  ON public.site_labor_daily FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Users can update their own site labor daily records" ON public.site_labor_daily;
CREATE POLICY "Users can update their own site labor daily records"
  ON public.site_labor_daily FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
  );

-- workers
DROP POLICY IF EXISTS "Authenticated users can insert workers" ON public.workers;
CREATE POLICY "Authenticated users can insert workers"
  ON public.workers FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Authenticated users can update workers" ON public.workers;
CREATE POLICY "Authenticated users can update workers"
  ON public.workers FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
  );

-- attendance
DROP POLICY IF EXISTS "Authenticated users can insert attendance" ON public.attendance;
CREATE POLICY "Authenticated users can insert attendance"
  ON public.attendance FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM public.workers w
      WHERE w.id = worker_id AND w.owner_id = auth.uid() AND w.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Authenticated users can update attendance" ON public.attendance;
CREATE POLICY "Authenticated users can update attendance"
  ON public.attendance FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.workers w
      WHERE w.id = worker_id AND w.owner_id = auth.uid()
    )
  );

-- payroll_records
DROP POLICY IF EXISTS "Authenticated users can insert payroll_records" ON public.payroll_records;
CREATE POLICY "Authenticated users can insert payroll_records"
  ON public.payroll_records FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM public.workers w
      WHERE w.id = worker_id AND w.owner_id = auth.uid() AND w.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Authenticated users can update payroll_records" ON public.payroll_records;
CREATE POLICY "Authenticated users can update payroll_records"
  ON public.payroll_records FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.workers w
      WHERE w.id = worker_id AND w.owner_id = auth.uid()
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
