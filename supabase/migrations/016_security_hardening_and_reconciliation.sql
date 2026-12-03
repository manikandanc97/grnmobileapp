-- ==============================================================================
-- GRN Construction Mobile App - Migration 016
-- Description: Forward-only security hardening & schema reconciliation
--   1. Strict owner-only notifications RLS + bind_notification_owner() trigger
--   2. Notifications Realtime (REPLICA IDENTITY DEFAULT + supabase_realtime)
--   3. Strict owner-only profiles RLS (auth.uid() = id)
--   4. Minimum privilege hardening across all 11 public tables (zero anon access,
--      no TRUNCATE/REFERENCES/TRIGGER, column-level UPDATE(read) on notifications)
-- Safe for both fresh installations (001-016) and already-corrected live DBs.
-- ==============================================================================

BEGIN;

-- 1. Precondition checks
DO $$
DECLARE
  t text;
  missing text[] := '{}';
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
    RAISE EXCEPTION 'PRECONDITION_FAILED: Missing tables: %', array_to_string(missing, ', ');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sites' AND column_name = 'deleted_at'
  ) THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: public.sites.deleted_at does not exist.';
  END IF;
END $$;

-- 2. Safe backfill for any legacy NULL-owner notifications with a verified site owner
UPDATE public.notifications AS n
SET user_id = s.owner_id
FROM public.sites AS s
WHERE n.user_id IS NULL
  AND n.site_id = s.id
  AND s.owner_id IS NOT NULL;

-- 3. Notification owner-binding trigger for client calls omitting user_id
CREATE OR REPLACE FUNCTION public.bind_notification_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS NULL AND auth.uid() IS NOT NULL THEN
    NEW.user_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_bind_owner ON public.notifications;
CREATE TRIGGER trg_notifications_bind_owner
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.bind_notification_owner();

-- 4. Strict owner-only RLS on public.notifications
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
  ON public.notifications
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "Users can insert own notifications"
  ON public.notifications
  FOR INSERT
  TO authenticated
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
  ON public.notifications
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete own notifications"
  ON public.notifications
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- 5. Notifications Realtime configuration (REPLICA IDENTITY DEFAULT)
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

-- 6. Strict owner-only RLS on public.profiles (preserves handle_new_user trigger)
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
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 7. Revoke all inherited, PUBLIC, anon, and excessive authenticated grants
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

-- 8. Grant exact minimum authenticated CRUD privileges per table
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

-- 9. Pre-COMMIT effective privilege & policy assertions
DO $$
DECLARE
  t text;
  p text;
  c text;
  expected_upd boolean;
  expected_del boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'sites', 'materials', 'material_movements', 'site_labor_daily',
    'expenses', 'site_cash_transactions', 'profiles',
    'workers', 'attendance', 'payroll_records', 'notifications'
  ] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege('anon', 'public.' || t, p) THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: anon still has % on public.%', p, t;
      END IF;
    END LOOP;

    FOREACH p IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege('authenticated', 'public.' || t, p) THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: authenticated still has % on public.%', p, t;
      END IF;
    END LOOP;

    IF NOT has_table_privilege('authenticated', 'public.' || t, 'SELECT')
       OR NOT has_table_privilege('authenticated', 'public.' || t, 'INSERT') THEN
      RAISE EXCEPTION 'ASSERTION_FAILED: authenticated missing SELECT/INSERT on public.%', t;
    END IF;

    IF t <> 'notifications' THEN
      expected_upd := t <> 'material_movements';
      expected_del := t IN ('sites', 'site_cash_transactions');

      IF has_table_privilege('authenticated', 'public.' || t, 'UPDATE') <> expected_upd THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: authenticated UPDATE mismatch on public.%', t;
      END IF;
      IF has_table_privilege('authenticated', 'public.' || t, 'DELETE') <> expected_del THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: authenticated DELETE mismatch on public.%', t;
      END IF;
    END IF;
  END LOOP;

  -- Column-level UPDATE check on notifications
  IF NOT has_column_privilege('authenticated', 'public.notifications', 'read', 'UPDATE') THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: authenticated missing UPDATE(read) on public.notifications';
  END IF;

  FOR c IN
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name <> 'read'
  LOOP
    IF has_column_privilege('authenticated', 'public.notifications', c, 'UPDATE') THEN
      RAISE EXCEPTION 'ASSERTION_FAILED: authenticated still has UPDATE(%) on public.notifications', c;
    END IF;
  END LOOP;

  IF NOT has_table_privilege('authenticated', 'public.notifications', 'DELETE') THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: authenticated missing DELETE on public.notifications';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='profiles') <> 3 THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: Expected 3 policies on public.profiles';
  END IF;

  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='notifications') <> 4 THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: Expected 4 policies on public.notifications';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
