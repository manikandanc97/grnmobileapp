-- ==============================================================================
-- Stage 8.4 (Step 4): Finalized Production Additive Migrations (016, 017, 018, 019, 021)
-- Target: Production (cagynfodmhcpjxyruuuh) after 03_concurrent_indexes.sql
--
-- Design guarantees:
--   1. Single atomic transaction with bounded lock_timeout ('5s') and deterministic
--      SHARE ROW EXCLUSIVE lock ordering.
--   2. Reconciles 016 & 017 idempotently while preserving:
--        - notifications UPDATE(read) column-level grant & Realtime config
--        - private site-images bucket & storage.objects policies (untouched)
--        - all 27 historical transaction records on soft-deleted sites
--        - the 1 historical deleted-site negative-stock group (untouched)
--        - the 1 existing zero-cost material record (total_cost = 0)
--   3. Fixes the 017 vs 018 site_labor_daily RLS policy-name mismatch atomically.
--   4. Applies 018 (idempotency_key, owner_id defaults, signed ADJUSTMENT,
--      concurrency-safe triggers, atomic RPCs), 019 (financial aggregation RPCs),
--      and 021 (custom material categories + least-privilege trigger function).
--   5. Keeps migration 020 separate (legacy tables preserved in this step).
--   6. Does NOT fabricate supabase_migrations.schema_migrations history.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

LOCK TABLE
  public.profiles,
  public.sites,
  public.materials,
  public.material_movements,
  public.site_labor_daily,
  public.expenses,
  public.site_cash_transactions,
  public.workers,
  public.attendance,
  public.payroll_records,
  public.notifications
IN SHARE ROW EXCLUSIVE MODE;

-- ==============================================================================
-- PART 1: Precondition Checks (abort atomically on any unexpected state)
-- ==============================================================================
DO $$
DECLARE
  t text;
  missing text[] := '{}';
  v_count bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'sites', 'materials', 'material_movements', 'site_labor_daily',
    'expenses', 'site_cash_transactions', 'profiles',
    'workers', 'attendance', 'payroll_records', 'notifications'
  ] LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      missing := array_append(missing, t);
    END IF;
  END LOOP;

  IF array_length(missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Missing required tables: %', array_to_string(missing, ', ');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sites' AND column_name = 'deleted_at'
  ) THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: public.sites.deleted_at does not exist.';
  END IF;

  SELECT count(*) INTO v_count
  FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id
  WHERE p.id IS NULL;
  IF v_count > 0 THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Found % auth.users row(s) missing public.profiles.', v_count;
  END IF;

  SELECT
    (SELECT count(*) FROM public.sites WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.materials WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.material_movements WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.site_labor_daily WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.expenses WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.site_cash_transactions WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.workers WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.attendance WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.payroll_records WHERE owner_id IS NULL)
    + (SELECT count(*) FROM public.notifications WHERE user_id IS NULL)
  INTO v_count;
  IF v_count > 0 THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Found % row(s) with NULL owner_id/user_id.', v_count;
  END IF;

  SELECT
    (SELECT count(*) FROM public.materials m LEFT JOIN public.sites s ON s.id = m.site_id WHERE s.id IS NULL OR m.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.material_movements mm LEFT JOIN public.sites s ON s.id = mm.site_id WHERE s.id IS NULL OR mm.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.site_labor_daily l LEFT JOIN public.sites s ON s.id = l.site_id WHERE s.id IS NULL OR l.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.expenses e LEFT JOIN public.sites s ON s.id = e.site_id WHERE s.id IS NULL OR e.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.site_cash_transactions c LEFT JOIN public.sites s ON s.id = c.site_id WHERE s.id IS NULL OR c.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.workers w LEFT JOIN public.sites s ON s.id = w.site_id WHERE s.id IS NULL OR w.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.attendance a LEFT JOIN public.sites s ON s.id = a.site_id WHERE s.id IS NULL OR a.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.attendance a LEFT JOIN public.workers w ON w.id = a.worker_id WHERE w.id IS NULL OR a.owner_id IS DISTINCT FROM w.owner_id)
    + (SELECT count(*) FROM public.payroll_records p LEFT JOIN public.sites s ON s.id = p.site_id WHERE s.id IS NULL OR p.owner_id IS DISTINCT FROM s.owner_id)
    + (SELECT count(*) FROM public.payroll_records p LEFT JOIN public.workers w ON w.id = p.worker_id WHERE w.id IS NULL OR p.owner_id IS DISTINCT FROM w.owner_id)
    + (SELECT count(*) FROM public.notifications n LEFT JOIN public.sites s ON s.id = n.site_id WHERE n.site_id IS NOT NULL AND (s.id IS NULL OR n.user_id IS DISTINCT FROM s.owner_id))
  INTO v_count;
  IF v_count > 0 THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Found % row(s) with orphaned or mismatched ownership.', v_count;
  END IF;
END $$;

-- ==============================================================================
-- PART 2: 016 & 017 Security, Ownership & Notifications Reconciliation
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bind_notification_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.user_id IS NULL AND auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bind_notification_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notifications_bind_owner ON public.notifications;
CREATE TRIGGER trg_notifications_bind_owner
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.bind_notification_owner();

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notifications'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.notifications', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Users can view own notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can insert own notifications"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
    AND (
      notifications.site_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.sites s
        WHERE s.id = notifications.site_id
          AND s.owner_id = auth.uid()
          AND s.deleted_at IS NULL
      )
    )
  );

CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete own notifications"
  ON public.notifications FOR DELETE TO authenticated
  USING (user_id = auth.uid());

ALTER TABLE public.notifications REPLICA IDENTITY DEFAULT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'notifications'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Enforce minimum table & column privileges (preserves notifications UPDATE(read))
REVOKE ALL ON TABLE
  public.sites,
  public.materials,
  public.material_movements,
  public.site_labor_daily,
  public.expenses,
  public.site_cash_transactions,
  public.profiles,
  public.workers,
  public.attendance,
  public.payroll_records,
  public.notifications
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.sites,
  public.site_cash_transactions
TO authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.materials,
  public.expenses,
  public.site_labor_daily,
  public.profiles,
  public.workers,
  public.attendance,
  public.payroll_records
TO authenticated;

GRANT SELECT, INSERT ON TABLE
  public.material_movements
TO authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE
  public.notifications
TO authenticated;

GRANT UPDATE (read) ON TABLE
  public.notifications
TO authenticated;

-- Enforce NOT NULL ownership & missing defaults
ALTER TABLE public.sites ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.materials ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.expenses ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.workers ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.attendance ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.payroll_records ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.notifications ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.site_labor_daily ALTER COLUMN owner_id SET DEFAULT auth.uid();

-- ==============================================================================
-- PART 3: Migration 018 - Atomic Inventory, Idempotency & Integrity Hardening
-- ==============================================================================
ALTER TABLE public.material_movements
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.material_movements
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

ALTER TABLE public.site_cash_transactions
  ALTER COLUMN owner_id SET DEFAULT auth.uid();

CREATE UNIQUE INDEX IF NOT EXISTS uq_material_movements_owner_idempotency
  ON public.material_movements(owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- NOT VALID preserves historical rows while enforcing signed rules on future writes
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

-- trg_10_*: Authenticated owner enforcement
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

-- trg_20_*: Concurrency-safe active-site lock (preserves existing deleted-site rows)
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

-- trg_25_*: Concurrency-safe active-worker lock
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

-- Advisory lock & net stock calculation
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

  PERFORM public.acquire_material_group_locks(v_new_key, v_old_key);

  v_delta := CASE
    WHEN NEW.movement_type = 'USAGE' THEN -NEW.quantity
    ELSE NEW.quantity
  END;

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

  PERFORM public.acquire_material_group_locks(v_new_key, v_old_key);

  IF TG_OP = 'UPDATE' THEN
    v_same_group := (v_old_key = v_new_key);

    IF (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL)
       OR NEW.quantity < OLD.quantity
       OR NEW.used > OLD.used
       OR NOT v_same_group THEN
      v_other_net := public.compute_material_group_net_stock(
        OLD.owner_id, OLD.site_id, OLD.name, OLD.unit, OLD.id, NULL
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
    owner_id, site_id, material_name, unit, movement_type,
    quantity, movement_date, remarks, idempotency_key
  ) VALUES (
    v_uid, p_site_id, v_name, v_unit, v_type,
    p_quantity, v_date, v_remarks, v_idemp_key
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

REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_authenticated_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_active_owned_site() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_active_owned_worker() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.acquire_material_group_locks(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_material_group_locks(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.validate_material_movement_stock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_material_stock_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.soft_delete_site_atomic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_site_atomic(uuid) TO authenticated;

-- Child table RLS hardening (including atomic cleanup of 017 vs 018 Labour policy names)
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

-- Labour RLS policy-name mismatch fix: drop ALL legacy/017/018 variants and recreate 4 clean policies
ALTER TABLE public.site_labor_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can view their own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can insert own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can insert their own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can update own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can update their own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can delete own site labor daily records" ON public.site_labor_daily;
DROP POLICY IF EXISTS "Users can delete their own site labor daily records" ON public.site_labor_daily;

CREATE POLICY "Users can view their own site labor daily records"
  ON public.site_labor_daily FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "Users can insert their own site labor daily records"
  ON public.site_labor_daily FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_id AND s.owner_id = auth.uid() AND s.deleted_at IS NULL
    )
  );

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

CREATE POLICY "Users can delete their own site labor daily records"
  ON public.site_labor_daily FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- workers, attendance, payroll_records (kept intact until separate 020 approval)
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

-- ==============================================================================
-- PART 4: Migration 019 - Composite Indexes (no-ops if Step 3 ran) & Aggregation RPCs
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_sites_owner_active_created
  ON public.sites (owner_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_materials_owner_site_active_created
  ON public.materials (owner_id, site_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_materials_stock_grouping
  ON public.materials (owner_id, site_id, lower(trim(name)), lower(trim(unit)))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_material_movements_owner_site_date
  ON public.material_movements (owner_id, site_id, movement_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_material_movements_stock_grouping
  ON public.material_movements (owner_id, site_id, lower(trim(material_name)), lower(trim(unit)));

CREATE INDEX IF NOT EXISTS idx_expenses_owner_site_active_date
  ON public.expenses (owner_id, site_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_owner_active_date
  ON public.expenses (owner_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_site_cash_owner_site_date
  ON public.site_cash_transactions (owner_id, site_id, transaction_date DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, created_at DESC, id DESC)
  WHERE read = false;

CREATE OR REPLACE FUNCTION public.compute_labor_role_shifts(
  p_count integer,
  p_shift_counts jsonb,
  p_role text
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    GREATEST(
      0::numeric,
      GREATEST(0, COALESCE(p_count, 0))::numeric - (
        GREATEST(0::numeric, COALESCE(NULLIF(p_shift_counts -> p_role ->> '0.5', '')::numeric, 0))
        + GREATEST(0::numeric, COALESCE(NULLIF(p_shift_counts -> p_role ->> '1.5', '')::numeric, 0))
        + GREATEST(0::numeric, COALESCE(NULLIF(p_shift_counts -> p_role ->> '2', '')::numeric, 0))
      )
    )
    + GREATEST(0::numeric, COALESCE(NULLIF(p_shift_counts -> p_role ->> '0.5', '')::numeric, 0)) * 0.5
    + GREATEST(0::numeric, COALESCE(NULLIF(p_shift_counts -> p_role ->> '1.5', '')::numeric, 0)) * 1.5
    + GREATEST(0::numeric, COALESCE(NULLIF(p_shift_counts -> p_role ->> '2', '')::numeric, 0)) * 2.0;
$$;

CREATE OR REPLACE FUNCTION public.get_site_cash_summary(p_site_id uuid)
RETURNS TABLE (
  total_inward numeric,
  total_outward numeric,
  cash_on_hand numeric
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;
  IF p_site_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PARAMETER: p_site_id is required.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    ROUND(COALESCE(SUM(CASE WHEN t.transaction_type = 'INWARD' THEN ROUND(GREATEST(0, t.amount) * 100)::bigint ELSE 0 END), 0)::numeric / 100.0, 2) AS total_inward,
    ROUND(COALESCE(SUM(CASE WHEN t.transaction_type = 'OUTWARD' THEN ROUND(GREATEST(0, t.amount) * 100)::bigint ELSE 0 END), 0)::numeric / 100.0, 2) AS total_outward,
    ROUND(
      COALESCE(
        SUM(
          CASE
            WHEN t.transaction_type = 'INWARD' THEN ROUND(GREATEST(0, t.amount) * 100)::bigint
            WHEN t.transaction_type = 'OUTWARD' THEN -ROUND(GREATEST(0, t.amount) * 100)::bigint
            ELSE 0
          END
        ),
        0
      )::numeric / 100.0,
      2
    ) AS cash_on_hand
  FROM public.site_cash_transactions t
  JOIN public.sites s ON s.id = t.site_id AND s.owner_id = v_uid AND s.deleted_at IS NULL
  WHERE t.owner_id = v_uid
    AND t.site_id = p_site_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_site_stock_summary(p_site_id uuid DEFAULT NULL)
RETURNS TABLE (
  site_id uuid,
  material_name text,
  unit text,
  total_purchased numeric,
  total_used numeric,
  available_quantity numeric,
  total_purchase_cost numeric
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH mat_agg AS (
    SELECT
      m.site_id,
      lower(trim(m.name)) AS norm_name,
      lower(trim(m.unit)) AS norm_unit,
      MIN(trim(m.name)) AS display_name,
      MIN(trim(m.unit)) AS display_unit,
      COALESCE(SUM(COALESCE(m.quantity, m.received, 0)), 0) AS purchased_qty,
      COALESCE(SUM(COALESCE(m.used, 0)), 0) AS legacy_used_qty,
      ROUND(
        COALESCE(
          SUM(
            CASE
              WHEN m.total_cost IS NOT NULL THEN ROUND(GREATEST(0, m.total_cost) * 100)::bigint
              ELSE ROUND(GREATEST(0, COALESCE(m.quantity, 0)) * GREATEST(0, COALESCE(m.unit_price, 0)) * 100)::bigint
            END
          ),
          0
        )::numeric / 100.0,
        2
      ) AS purchase_cost
    FROM public.materials m
    JOIN public.sites s ON s.id = m.site_id AND s.owner_id = v_uid AND s.deleted_at IS NULL
    WHERE m.owner_id = v_uid
      AND m.deleted_at IS NULL
      AND (p_site_id IS NULL OR m.site_id = p_site_id)
    GROUP BY m.site_id, lower(trim(m.name)), lower(trim(m.unit))
  ),
  mv_agg AS (
    SELECT
      mv.site_id,
      lower(trim(mv.material_name)) AS norm_name,
      lower(trim(mv.unit)) AS norm_unit,
      MIN(trim(mv.material_name)) AS display_name,
      MIN(trim(mv.unit)) AS display_unit,
      COALESCE(SUM(CASE WHEN mv.movement_type = 'USAGE' THEN mv.quantity ELSE 0 END), 0) AS mv_used,
      COALESCE(SUM(CASE WHEN mv.movement_type IN ('RETURN', 'ADJUSTMENT') THEN mv.quantity ELSE 0 END), 0) AS mv_added
    FROM public.material_movements mv
    JOIN public.sites s ON s.id = mv.site_id AND s.owner_id = v_uid AND s.deleted_at IS NULL
    WHERE mv.owner_id = v_uid
      AND (p_site_id IS NULL OR mv.site_id = p_site_id)
    GROUP BY mv.site_id, lower(trim(mv.material_name)), lower(trim(mv.unit))
  )
  SELECT
    COALESCE(ma.site_id, mv.site_id) AS site_id,
    COALESCE(ma.display_name, mv.display_name) AS material_name,
    COALESCE(ma.display_unit, mv.display_unit) AS unit,
    ROUND((COALESCE(ma.purchased_qty, 0) + COALESCE(mv.mv_added, 0))::numeric, 4) AS total_purchased,
    ROUND((COALESCE(ma.legacy_used_qty, 0) + COALESCE(mv.mv_used, 0))::numeric, 4) AS total_used,
    ROUND((COALESCE(ma.purchased_qty, 0) + COALESCE(mv.mv_added, 0) - COALESCE(ma.legacy_used_qty, 0) - COALESCE(mv.mv_used, 0))::numeric, 4) AS available_quantity,
    COALESCE(ma.purchase_cost, 0.00) AS total_purchase_cost
  FROM mat_agg ma
  FULL OUTER JOIN mv_agg mv
    ON mv.site_id = ma.site_id
   AND mv.norm_name = ma.norm_name
   AND mv.norm_unit = ma.norm_unit;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_dashboard_summary(
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL
)
RETURNS TABLE (
  site_id uuid,
  site_name text,
  site_status text,
  material_cost numeric,
  expense_cost numeric,
  labor_cost numeric,
  total_cost numeric
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;
  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
    RAISE EXCEPTION 'INVALID_DATE_RANGE: Start date cannot be after end date.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH active_sites AS (
    SELECT s.id, s.name, s.status
    FROM public.sites s
    WHERE s.owner_id = v_uid
      AND s.deleted_at IS NULL
  ),
  mat_totals AS (
    SELECT
      m.site_id,
      COALESCE(
        SUM(
          CASE
            WHEN m.total_cost IS NOT NULL THEN ROUND(GREATEST(0, m.total_cost) * 100)::bigint
            ELSE ROUND(GREATEST(0, COALESCE(m.quantity, 0)) * GREATEST(0, COALESCE(m.unit_price, 0)) * 100)::bigint
          END
        ),
        0
      )::bigint AS paise
    FROM public.materials m
    WHERE m.owner_id = v_uid
      AND m.deleted_at IS NULL
      AND (p_start_date IS NULL OR COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date) >= p_start_date)
      AND (p_end_date IS NULL OR COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date) <= p_end_date)
    GROUP BY m.site_id
  ),
  exp_totals AS (
    SELECT
      e.site_id,
      COALESCE(SUM(ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint), 0)::bigint AS paise
    FROM public.expenses e
    WHERE e.owner_id = v_uid
      AND e.deleted_at IS NULL
      AND (p_start_date IS NULL OR e.expense_date >= p_start_date)
      AND (p_end_date IS NULL OR e.expense_date <= p_end_date)
    GROUP BY e.site_id
  ),
  lab_rows AS (
    SELECT
      l.site_id,
      ROUND((
        public.compute_labor_role_shifts(l.mason_count, l.shift_counts, 'mason') * GREATEST(0, COALESCE(l.mason_rate, 0))
        + public.compute_labor_role_shifts(l.men_helper_count, l.shift_counts, 'men_helper') * GREATEST(0, COALESCE(l.men_helper_rate, 0))
        + public.compute_labor_role_shifts(l.women_helper_count, l.shift_counts, 'women_helper') * GREATEST(0, COALESCE(l.women_helper_rate, 0))
        + public.compute_labor_role_shifts(l.painter_count, l.shift_counts, 'painter') * GREATEST(0, COALESCE(l.painter_rate, 0))
        + CASE
            WHEN COALESCE((l.lump_sum_entries -> 'electrical' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'electrical' ->> 'amount', '')::numeric, 0))
            ELSE public.compute_labor_role_shifts(l.electrician_count, l.shift_counts, 'electrician') * GREATEST(0, COALESCE(l.electrician_rate, 0))
          END
        + CASE
            WHEN COALESCE((l.lump_sum_entries -> 'plumbing' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'plumbing' ->> 'amount', '')::numeric, 0))
            ELSE public.compute_labor_role_shifts(l.plumber_count, l.shift_counts, 'plumber') * GREATEST(0, COALESCE(l.plumber_rate, 0))
          END
        + CASE
            WHEN COALESCE((l.lump_sum_entries -> 'carpenter' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'carpenter' ->> 'amount', '')::numeric, 0))
            ELSE public.compute_labor_role_shifts(l.carpenter_count, l.shift_counts, 'carpenter') * GREATEST(0, COALESCE(l.carpenter_rate, 0))
          END
        + CASE
            WHEN COALESCE((l.lump_sum_entries -> 'others' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'others' ->> 'amount', '')::numeric, 0))
            ELSE (
              public.compute_labor_role_shifts(l.bar_bender_count, l.shift_counts, 'bar_bender') * GREATEST(0, COALESCE(l.bar_bender_rate, 0))
              + public.compute_labor_role_shifts(l.welder_count, l.shift_counts, 'welder') * GREATEST(0, COALESCE(l.welder_rate, 0))
              + public.compute_labor_role_shifts(l.flooring_count, l.shift_counts, 'flooring') * GREATEST(0, COALESCE(l.flooring_rate, 0))
            )
          END
      ) * 100)::bigint AS row_paise
    FROM public.site_labor_daily l
    WHERE l.owner_id = v_uid
      AND (p_start_date IS NULL OR l.work_date >= p_start_date)
      AND (p_end_date IS NULL OR l.work_date <= p_end_date)
  ),
  lab_totals AS (
    SELECT lr.site_id, COALESCE(SUM(lr.row_paise), 0)::bigint AS paise
    FROM lab_rows lr
    GROUP BY lr.site_id
  )
  SELECT
    s.id AS site_id,
    s.name AS site_name,
    s.status AS site_status,
    ROUND(COALESCE(mt.paise, 0)::numeric / 100.0, 2) AS material_cost,
    ROUND(COALESCE(et.paise, 0)::numeric / 100.0, 2) AS expense_cost,
    ROUND(COALESCE(lt.paise, 0)::numeric / 100.0, 2) AS labor_cost,
    ROUND((COALESCE(mt.paise, 0) + COALESCE(et.paise, 0) + COALESCE(lt.paise, 0))::numeric / 100.0, 2) AS total_cost
  FROM active_sites s
  LEFT JOIN mat_totals mt ON mt.site_id = s.id
  LEFT JOIN exp_totals et ON et.site_id = s.id
  LEFT JOIN lab_totals lt ON lt.site_id = s.id;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) TO authenticated;
REVOKE ALL ON FUNCTION public.get_site_cash_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_cash_summary(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_site_stock_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_stock_summary(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_dashboard_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(date, date) TO authenticated;

-- ==============================================================================
-- PART 5: Migration 021 - Custom Material Categories (English & Tamil)
-- ==============================================================================
UPDATE public.materials
SET category = btrim(regexp_replace(regexp_replace(category, '[\x00-\x1F\x7F]', '', 'g'), '\s+', ' ', 'g'))
WHERE category IS DISTINCT FROM btrim(regexp_replace(regexp_replace(category, '[\x00-\x1F\x7F]', '', 'g'), '\s+', ' ', 'g'));

ALTER TABLE public.materials
  DROP CONSTRAINT IF EXISTS materials_category_check;

ALTER TABLE public.materials
  ADD CONSTRAINT materials_category_check CHECK (
    char_length(btrim(category)) BETWEEN 2 AND 40
    AND btrim(category) = category
    AND category !~ '[\x00-\x1F\x7F]'
  );

CREATE OR REPLACE FUNCTION public.normalize_material_category()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.category IS NOT NULL THEN
    NEW.category := btrim(
      regexp_replace(
        regexp_replace(NEW.category, '[\x00-\x1F\x7F]', '', 'g'),
        '\s+',
        ' ',
        'g'
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_material_category() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_normalize_material_category ON public.materials;
CREATE TRIGGER trg_normalize_material_category
  BEFORE INSERT OR UPDATE OF category ON public.materials
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_material_category();

NOTIFY pgrst, 'reload schema';

COMMIT;
