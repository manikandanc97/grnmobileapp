-- ==============================================================================
-- GRN Construction Mobile App - Migration 018 (LOCAL ONLY - DO NOT APPLY TO LIVE)
-- Description: Atomic Inventory Operations, Concurrency Locking, & Site/Owner Integrity
--   Resolves: DEF-P3-002, DEF-P7-003, DEF-P7-002, DEF-P2-016 (backend validation)
--   1. Idempotency key on material_movements + DEFAULT auth.uid() consistency
--   2. Authenticated owner enforcement trigger across all owner-scoped tables
--   3. Concurrency-safe active-site lock (FOR SHARE) preventing child inserts on deleted sites
--   4. Deterministic advisory-locked stock validation triggers (prevents client bypass)
--   5. SECURITY INVOKER atomic RPCs (record_material_movement_atomic, soft_delete_site_atomic)
--   6. RLS WITH CHECK hardening (s.deleted_at IS NULL) across all child tables
-- Rollback / Forward-Recovery:
--   All DDL/DML runs in a single atomic transaction with bounded lock_timeout.
--   Backward-compatible with installed production APK (triggers enforce rules on direct DML too).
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

-- 2. Idempotency key on material_movements + owner_id defaults
ALTER TABLE public.material_movements
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.material_movements
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

ALTER TABLE public.site_cash_transactions
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

CREATE UNIQUE INDEX IF NOT EXISTS uq_material_movements_owner_idempotency
  ON public.material_movements(owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Authenticated owner enforcement trigger (never trust spoofed client owner_id)
CREATE OR REPLACE FUNCTION public.enforce_authenticated_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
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

-- Attach owner enforcement trigger to all 9 owner-scoped tables
DROP TRIGGER IF EXISTS trg_sites_enforce_owner ON public.sites;
CREATE TRIGGER trg_sites_enforce_owner
  BEFORE INSERT OR UPDATE ON public.sites
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_materials_enforce_owner ON public.materials;
CREATE TRIGGER trg_materials_enforce_owner
  BEFORE INSERT OR UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_material_movements_enforce_owner ON public.material_movements;
CREATE TRIGGER trg_material_movements_enforce_owner
  BEFORE INSERT OR UPDATE ON public.material_movements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_expenses_enforce_owner ON public.expenses;
CREATE TRIGGER trg_expenses_enforce_owner
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_site_cash_enforce_owner ON public.site_cash_transactions;
CREATE TRIGGER trg_site_cash_enforce_owner
  BEFORE INSERT OR UPDATE ON public.site_cash_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_site_labor_daily_enforce_owner ON public.site_labor_daily;
CREATE TRIGGER trg_site_labor_daily_enforce_owner
  BEFORE INSERT OR UPDATE ON public.site_labor_daily
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_workers_enforce_owner ON public.workers;
CREATE TRIGGER trg_workers_enforce_owner
  BEFORE INSERT OR UPDATE ON public.workers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_attendance_enforce_owner ON public.attendance;
CREATE TRIGGER trg_attendance_enforce_owner
  BEFORE INSERT OR UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

DROP TRIGGER IF EXISTS trg_payroll_records_enforce_owner ON public.payroll_records;
CREATE TRIGGER trg_payroll_records_enforce_owner
  BEFORE INSERT OR UPDATE ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_authenticated_owner();

-- 4. Concurrency-safe active-site lock (FOR SHARE) on child inserts
CREATE OR REPLACE FUNCTION public.enforce_active_owned_site()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_site_owner uuid;
  v_deleted_at timestamptz;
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

  IF v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'SITE_DELETED: Cannot create records under a deleted site.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_materials_active_site ON public.materials;
CREATE TRIGGER trg_materials_active_site
  BEFORE INSERT ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_material_movements_active_site ON public.material_movements;
CREATE TRIGGER trg_material_movements_active_site
  BEFORE INSERT ON public.material_movements
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_expenses_active_site ON public.expenses;
CREATE TRIGGER trg_expenses_active_site
  BEFORE INSERT ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_site_cash_active_site ON public.site_cash_transactions;
CREATE TRIGGER trg_site_cash_active_site
  BEFORE INSERT ON public.site_cash_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_site_labor_daily_active_site ON public.site_labor_daily;
CREATE TRIGGER trg_site_labor_daily_active_site
  BEFORE INSERT ON public.site_labor_daily
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_workers_active_site ON public.workers;
CREATE TRIGGER trg_workers_active_site
  BEFORE INSERT ON public.workers
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_attendance_active_site ON public.attendance;
CREATE TRIGGER trg_attendance_active_site
  BEFORE INSERT ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

DROP TRIGGER IF EXISTS trg_payroll_records_active_site ON public.payroll_records;
CREATE TRIGGER trg_payroll_records_active_site
  BEFORE INSERT ON public.payroll_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_active_owned_site();

-- 5. Atomic material group net stock helper & advisory-locked validation triggers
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
SET search_path = public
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
SET search_path = public
AS $$
DECLARE
  v_lock_key text;
  v_available numeric;
BEGIN
  IF NEW.quantity IS NULL OR NEW.quantity <= 0 THEN
    RAISE EXCEPTION 'INVALID_MOVEMENT_QUANTITY: Movement quantity must be greater than 0.'
      USING ERRCODE = '22023';
  END IF;

  v_lock_key := NEW.owner_id::text || '::' || NEW.site_id::text || '::' || lower(trim(NEW.material_name)) || '::' || lower(trim(NEW.unit));
  PERFORM pg_advisory_xact_lock(hashtext(v_lock_key));

  IF NEW.movement_type = 'USAGE' THEN
    v_available := public.compute_material_group_net_stock(
      NEW.owner_id,
      NEW.site_id,
      NEW.material_name,
      NEW.unit,
      NULL,
      CASE WHEN TG_OP = 'UPDATE' THEN OLD.id ELSE NULL END
    );

    IF v_available - NEW.quantity < 0 THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: Requested usage (% %) exceeds available stock (% %).',
        NEW.quantity, trim(NEW.unit), v_available, trim(NEW.unit)
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_material_movements_validate_stock ON public.material_movements;
CREATE TRIGGER trg_material_movements_validate_stock
  BEFORE INSERT OR UPDATE ON public.material_movements
  FOR EACH ROW EXECUTE FUNCTION public.validate_material_movement_stock();

CREATE OR REPLACE FUNCTION public.validate_material_stock_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_lock_key text;
  v_other_net numeric;
  v_same_group boolean;
BEGIN
  IF NEW.quantity IS NULL OR NEW.quantity < 0 OR NEW.used IS NULL OR NEW.used < 0 OR NEW.unit_price IS NULL OR NEW.unit_price < 0 OR NEW.total_cost IS NULL OR NEW.total_cost < 0 THEN
    RAISE EXCEPTION 'INVALID_MATERIAL_VALUES: Material quantities and costs must be non-negative.'
      USING ERRCODE = '22023';
  END IF;

  v_lock_key := NEW.owner_id::text || '::' || NEW.site_id::text || '::' || lower(trim(NEW.name)) || '::' || lower(trim(NEW.unit));
  PERFORM pg_advisory_xact_lock(hashtext(v_lock_key));

  IF TG_OP = 'UPDATE' THEN
    v_same_group := (
      NEW.site_id = OLD.site_id
      AND lower(trim(NEW.name)) = lower(trim(OLD.name))
      AND lower(trim(NEW.unit)) = lower(trim(OLD.unit))
    );

    -- Check if soft-delete, quantity reduction, used increase, or group move would cause negative stock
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
      ELSIF v_other_net < 0 THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK: Cannot move/rename material while existing group has recorded usage depending on it.'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_materials_validate_stock ON public.materials;
CREATE TRIGGER trg_materials_validate_stock
  BEFORE INSERT OR UPDATE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.validate_material_stock_mutation();

-- 6. Atomic RPCs (SECURITY INVOKER, search_path pinned)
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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_existing public.material_movements;
  v_inserted public.material_movements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing
    FROM public.material_movements
    WHERE owner_id = v_uid AND idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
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
    trim(p_material_name),
    trim(p_unit),
    p_movement_type,
    p_quantity,
    COALESCE(p_movement_date, CURRENT_DATE),
    NULLIF(trim(COALESCE(p_remarks, '')), ''),
    NULLIF(trim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing
      FROM public.material_movements
      WHERE owner_id = v_uid AND idempotency_key = trim(p_idempotency_key)
      LIMIT 1;
      IF FOUND THEN
        RETURN v_existing;
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE ALL ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_site_atomic(p_site_id uuid)
RETURNS public.sites
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_site public.sites;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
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

REVOKE ALL ON FUNCTION public.soft_delete_site_atomic(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.soft_delete_site_atomic(uuid) TO authenticated;

-- 7. Harden child table RLS WITH CHECK policies to require active (non-deleted) owned site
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

NOTIFY pgrst, 'reload schema';

COMMIT;
