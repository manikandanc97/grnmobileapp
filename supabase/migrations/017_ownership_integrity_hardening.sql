-- ==============================================================================
-- GRN Construction Mobile App - Migration 017
-- Description: Permanent Ownership Integrity Hardening
--   1. Bounded lock_timeout + deterministic table locks before validation
--   2. Comprehensive NULL-safe (IS DISTINCT FROM) ownership preconditions
--   3. Verify trg_notifications_bind_owner BEFORE INSERT trigger & function body
--   4. Enforce NOT NULL on owner_id (6 tables) and notifications.user_id
--   5. Harden site_labor_daily RLS policies (authenticated-only + site ownership)
--   6. Catalog-based post-migration assertions (atomic rollback on any failure)
-- Safe for fresh installations (001-017) and the hardened live database.
-- ==============================================================================

BEGIN;

-- 1. Bounded lock timeout and deterministic table lock order to prevent concurrent writes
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

-- 2. Precondition checks: abort on missing tables/triggers, missing profiles, NULL owners, or mismatches
DO $$
DECLARE
  v_count bigint;
  v_fn_def text;
BEGIN
  IF to_regclass('public.profiles') IS NULL
     OR to_regclass('public.sites') IS NULL
     OR to_regclass('public.materials') IS NULL
     OR to_regclass('public.material_movements') IS NULL
     OR to_regclass('public.site_labor_daily') IS NULL
     OR to_regclass('public.expenses') IS NULL
     OR to_regclass('public.site_cash_transactions') IS NULL
     OR to_regclass('public.workers') IS NULL
     OR to_regclass('public.attendance') IS NULL
     OR to_regclass('public.payroll_records') IS NULL
     OR to_regclass('public.notifications') IS NULL THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: One or more required public tables are missing.';
  END IF;

  -- Verify trg_notifications_bind_owner exists, is enabled, row-level, BEFORE INSERT,
  -- and inspect the attached trigger function body for authenticated owner binding
  SELECT lower(regexp_replace(pg_get_functiondef(t.tgfoid), '\s+', ' ', 'g'))
  INTO v_fn_def
  FROM pg_trigger t
  WHERE t.tgrelid = 'public.notifications'::regclass
    AND t.tgname = 'trg_notifications_bind_owner'
    AND NOT t.tgisinternal
    AND t.tgenabled IN ('O', 'A')
    AND (t.tgtype & 1) = 1
    AND (t.tgtype & 2) = 2
    AND (t.tgtype & 4) = 4;

  IF v_fn_def IS NULL THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: trg_notifications_bind_owner must exist, be enabled, row-level, and execute BEFORE INSERT.';
  END IF;

  IF v_fn_def NOT LIKE '%new.user_id := auth.uid()%'
     OR v_fn_def NOT LIKE '%auth.uid() is not null%' THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: trg_notifications_bind_owner function does not bind authenticated owner safely.';
  END IF;

  -- Check missing auth profiles
  SELECT count(*) INTO v_count
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE p.id IS NULL;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Found % auth.users row(s) missing a public.profiles row.', v_count;
  END IF;

  -- Check NULL ownership across all 9 owner_id tables + notifications.user_id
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

  -- Check all owner_id / user_id values exist in auth.users
  SELECT
    (SELECT count(*) FROM public.sites r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.materials r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.material_movements r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.site_labor_daily r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.expenses r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.site_cash_transactions r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.workers r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.attendance r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.payroll_records r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.owner_id))
    + (SELECT count(*) FROM public.notifications r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.user_id))
  INTO v_count;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: Found % row(s) referencing non-existent auth.users.', v_count;
  END IF;

  -- Check NULL-safe cross-table site & worker ownership consistency
  -- (Preserves worker site transfers: attendance/payroll site_id may differ from worker's current site_id,
  --  as long as owner_id matches both the site owner and the worker owner.)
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
    RAISE EXCEPTION 'PRECONDITION_FAILED: Found % row(s) with orphaned or mismatched site/worker ownership.', v_count;
  END IF;
END $$;

-- 3. Enforce NOT NULL ownership (preserves existing DEFAULT auth.uid() and FKs)
ALTER TABLE public.sites ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.materials ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.expenses ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.workers ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.attendance ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.payroll_records ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.notifications ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.site_labor_daily ALTER COLUMN owner_id SET DEFAULT auth.uid();

-- 4. Harden site_labor_daily RLS policies (authenticated-only + site ownership check)
ALTER TABLE public.site_labor_daily ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'site_labor_daily'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.site_labor_daily', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "Users can view own site labor daily records"
  ON public.site_labor_daily FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "Users can insert own site labor daily records"
  ON public.site_labor_daily FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_labor_daily.site_id
        AND s.owner_id = auth.uid()
        AND s.deleted_at IS NULL
    )
  );

CREATE POLICY "Users can update own site labor daily records"
  ON public.site_labor_daily FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_labor_daily.site_id
        AND s.owner_id = auth.uid()
        AND s.deleted_at IS NULL
    )
  );

CREATE POLICY "Users can delete own site labor daily records"
  ON public.site_labor_daily FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- 5. Strengthened catalog-based post-migration assertions
DO $$
DECLARE
  tbl text;
  priv text;
  col text;
  v_nullable text;
  v_auth_oid oid;
  v_pol_count integer;
  v_qual text;
  v_with_check text;
  v_fn_def text;
  v_expected_upd boolean;
  v_expected_del boolean;
BEGIN
  -- 5a. Verify all 10 required ownership columns EXIST and are NOT NULL
  FOREACH tbl IN ARRAY ARRAY[
    'sites','materials','material_movements','site_labor_daily',
    'expenses','site_cash_transactions','workers','attendance','payroll_records'
  ] LOOP
    SELECT is_nullable INTO v_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'owner_id';

    IF v_nullable IS DISTINCT FROM 'NO' THEN
      RAISE EXCEPTION 'ASSERTION_FAILED: public.%.owner_id missing or nullable (is_nullable=%).', tbl, COALESCE(v_nullable, 'MISSING');
    END IF;
  END LOOP;

  SELECT is_nullable INTO v_nullable
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'user_id';

  IF v_nullable IS DISTINCT FROM 'NO' THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: public.notifications.user_id missing or nullable (is_nullable=%).', COALESCE(v_nullable, 'MISSING');
  END IF;

  -- 5b. Catalog-based validation of site_labor_daily RLS policies (schema-qualification agnostic)
  SELECT oid INTO v_auth_oid FROM pg_roles WHERE rolname = 'authenticated';

  SELECT count(*) INTO v_pol_count
  FROM pg_policy
  WHERE polrelid = 'public.site_labor_daily'::regclass;

  IF v_pol_count <> 4 THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: Expected 4 policies on public.site_labor_daily, found %.', v_pol_count;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.site_labor_daily'::regclass
      AND polroles IS DISTINCT FROM ARRAY[v_auth_oid]
  ) THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: public.site_labor_daily has a policy not scoped strictly to authenticated.';
  END IF;

  -- Validate SELECT policy (polcmd = 'r')
  SELECT lower(regexp_replace(pg_get_expr(polqual, polrelid), '\s+', ' ', 'g'))
  INTO v_qual
  FROM pg_policy
  WHERE polrelid = 'public.site_labor_daily'::regclass AND polcmd = 'r';

  IF v_qual IS NULL OR v_qual NOT LIKE '%owner_id = auth.uid()%' THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: site_labor_daily SELECT policy missing owner_id = auth.uid().';
  END IF;

  -- Validate INSERT policy (polcmd = 'a')
  SELECT lower(regexp_replace(pg_get_expr(polwithcheck, polrelid), '\s+', ' ', 'g'))
  INTO v_with_check
  FROM pg_policy
  WHERE polrelid = 'public.site_labor_daily'::regclass AND polcmd = 'a';

  IF v_with_check IS NULL
     OR v_with_check NOT LIKE '%owner_id = auth.uid()%'
     OR v_with_check NOT LIKE '%exists (%'
     OR v_with_check NOT LIKE '%sites s%'
     OR v_with_check NOT LIKE '%s.owner_id = auth.uid()%'
     OR v_with_check NOT LIKE '%s.deleted_at is null%' THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: site_labor_daily INSERT policy failed owner/active-site validation (expr=%).', COALESCE(v_with_check, 'NULL');
  END IF;

  -- Validate UPDATE policy (polcmd = 'w')
  SELECT
    lower(regexp_replace(pg_get_expr(polqual, polrelid), '\s+', ' ', 'g')),
    lower(regexp_replace(pg_get_expr(polwithcheck, polrelid), '\s+', ' ', 'g'))
  INTO v_qual, v_with_check
  FROM pg_policy
  WHERE polrelid = 'public.site_labor_daily'::regclass AND polcmd = 'w';

  IF v_qual IS NULL OR v_qual NOT LIKE '%owner_id = auth.uid()%'
     OR v_with_check IS NULL
     OR v_with_check NOT LIKE '%owner_id = auth.uid()%'
     OR v_with_check NOT LIKE '%exists (%'
     OR v_with_check NOT LIKE '%sites s%'
     OR v_with_check NOT LIKE '%s.owner_id = auth.uid()%'
     OR v_with_check NOT LIKE '%s.deleted_at is null%' THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: site_labor_daily UPDATE policy failed owner/active-site validation.';
  END IF;

  -- Validate DELETE policy (polcmd = 'd')
  SELECT lower(regexp_replace(pg_get_expr(polqual, polrelid), '\s+', ' ', 'g'))
  INTO v_qual
  FROM pg_policy
  WHERE polrelid = 'public.site_labor_daily'::regclass AND polcmd = 'd';

  IF v_qual IS NULL OR v_qual NOT LIKE '%owner_id = auth.uid()%' THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: site_labor_daily DELETE policy missing owner_id = auth.uid().';
  END IF;

  -- 5c. Inspect trg_notifications_bind_owner & attached function definition
  SELECT lower(regexp_replace(pg_get_functiondef(t.tgfoid), '\s+', ' ', 'g'))
  INTO v_fn_def
  FROM pg_trigger t
  WHERE t.tgrelid = 'public.notifications'::regclass
    AND t.tgname = 'trg_notifications_bind_owner'
    AND NOT t.tgisinternal
    AND t.tgenabled IN ('O', 'A')
    AND (t.tgtype & 1) = 1
    AND (t.tgtype & 2) = 2
    AND (t.tgtype & 4) = 4;

  IF v_fn_def IS NULL
     OR v_fn_def NOT LIKE '%new.user_id := auth.uid()%'
     OR v_fn_def NOT LIKE '%auth.uid() is not null%' THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: trg_notifications_bind_owner trigger or function definition invalid.';
  END IF;

  -- 5d. Verify anon has ZERO table-level & column-level privileges across all 11 tables,
  --     and authenticated matches exact 016 minimum CRUD matrix
  FOREACH tbl IN ARRAY ARRAY[
    'sites', 'materials', 'material_movements', 'site_labor_daily',
    'expenses', 'site_cash_transactions', 'profiles',
    'workers', 'attendance', 'payroll_records', 'notifications'
  ] LOOP
    FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege('anon', 'public.' || tbl, priv) THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: anon has table privilege % on public.%.', priv, tbl;
      END IF;
    END LOOP;

    FOR col IN
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = tbl
    LOOP
      FOREACH priv IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_column_privilege('anon', 'public.' || tbl, col, priv) THEN
          RAISE EXCEPTION 'ASSERTION_FAILED: anon has column privilege %(%) on public.%.', priv, col, tbl;
        END IF;
      END LOOP;
    END LOOP;

    FOREACH priv IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege('authenticated', 'public.' || tbl, priv) THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: authenticated has prohibited privilege % on public.%.', priv, tbl;
      END IF;
    END LOOP;

    IF NOT has_table_privilege('authenticated', 'public.' || tbl, 'SELECT')
       OR NOT has_table_privilege('authenticated', 'public.' || tbl, 'INSERT') THEN
      RAISE EXCEPTION 'ASSERTION_FAILED: authenticated missing SELECT/INSERT on public.%.', tbl;
    END IF;

    IF tbl <> 'notifications' THEN
      v_expected_upd := tbl <> 'material_movements';
      v_expected_del := tbl IN ('sites', 'site_cash_transactions');

      IF has_table_privilege('authenticated', 'public.' || tbl, 'UPDATE') <> v_expected_upd THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: authenticated UPDATE mismatch on public.%.', tbl;
      END IF;
      IF has_table_privilege('authenticated', 'public.' || tbl, 'DELETE') <> v_expected_del THEN
        RAISE EXCEPTION 'ASSERTION_FAILED: authenticated DELETE mismatch on public.%.', tbl;
      END IF;
    END IF;
  END LOOP;

  -- 5e. Verify notifications permits UPDATE on read column ONLY (check every column dynamically)
  IF NOT has_table_privilege('authenticated', 'public.notifications', 'DELETE') THEN
    RAISE EXCEPTION 'ASSERTION_FAILED: authenticated missing DELETE on public.notifications.';
  END IF;

  FOR col IN
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications'
  LOOP
    IF has_column_privilege('authenticated', 'public.notifications', col, 'UPDATE') <> (col = 'read') THEN
      RAISE EXCEPTION 'ASSERTION_FAILED: authenticated UPDATE privilege mismatch on public.notifications.%.', col;
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
