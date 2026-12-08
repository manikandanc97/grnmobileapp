-- ==============================================================================
-- Stage 8.6: Final Production Trigger Function Permission Correction
-- Target: Production (cagynfodmhcpjxyruuuh)
--
-- Cause:
--   Supabase default function privileges (ALTER DEFAULT PRIVILEGES ... FOR ROLE
--   postgres/supabase_admin GRANT EXECUTE ON FUNCTIONS TO authenticated)
--   explicitly grant EXECUTE to `authenticated` on newly created functions.
--   Earlier REVOKE statements only revoked from `PUBLIC, anon`, leaving the
--   explicit `authenticated` grant intact on these 7 trigger-only functions.
--
-- Safety:
--   - All 7 functions return `trigger` and take 0 arguments; none are called
--     directly by client code or RPCs.
--   - PostgreSQL invokes triggers via the table DML executor without requiring
--     the DML caller to hold EXECUTE on the trigger function.
--   - Preserves EXECUTE for `authenticated` on all 8 callable RPCs/helpers.
--   - Single atomic transaction with pre/post assertions.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_fn text;
  v_oid oid;
  v_ret regtype;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.bind_notification_owner()',
    'public.update_updated_at_column()',
    'public.enforce_authenticated_owner()',
    'public.enforce_active_owned_site()',
    'public.validate_material_movement_stock()',
    'public.validate_material_stock_mutation()',
    'public.normalize_material_category()'
  ] LOOP
    v_oid := to_regprocedure(v_fn);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'ABORT_PERMS: Expected trigger function % not found.', v_fn;
    END IF;
    SELECT prorettype INTO v_ret FROM pg_proc WHERE oid = v_oid;
    IF v_ret <> 'trigger'::regtype THEN
      RAISE EXCEPTION 'ABORT_PERMS: Function % does not return trigger (got %).', v_fn, v_ret;
    END IF;
  END LOOP;
END $$;

-- 1. Revoke direct EXECUTE from PUBLIC, anon, and authenticated on all 7 trigger-only functions
REVOKE ALL ON FUNCTION public.bind_notification_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_authenticated_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_active_owned_site() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_material_movement_stock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_material_stock_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_material_category() FROM PUBLIC, anon, authenticated;

-- 2. Re-assert least-privilege grants on all 8 callable RPCs / inventory & labor helpers
REVOKE ALL ON FUNCTION public.acquire_material_group_locks(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_material_group_locks(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_material_group_net_stock(uuid, uuid, text, text, uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.soft_delete_site_atomic(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_site_atomic(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_site_cash_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_cash_summary(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_site_stock_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_stock_summary(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_dashboard_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(date, date) TO authenticated;

-- 3. Post-change assertion: verify all 15 functions match expected anon/authenticated privileges
DO $$
DECLARE
  v_bad bigint;
BEGIN
  WITH expected(proname, exp_auth) AS (
    VALUES
      ('bind_notification_owner', false),
      ('update_updated_at_column', false),
      ('enforce_authenticated_owner', false),
      ('enforce_active_owned_site', false),
      ('validate_material_movement_stock', false),
      ('validate_material_stock_mutation', false),
      ('normalize_material_category', false),
      ('acquire_material_group_locks', true),
      ('compute_material_group_net_stock', true),
      ('record_material_movement_atomic', true),
      ('soft_delete_site_atomic', true),
      ('compute_labor_role_shifts', true),
      ('get_site_cash_summary', true),
      ('get_site_stock_summary', true),
      ('get_dashboard_summary', true)
  )
  SELECT count(*) INTO v_bad
  FROM expected e
  JOIN pg_proc p ON p.proname = e.proname
  JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
  WHERE has_function_privilege('anon', p.oid, 'EXECUTE') IS DISTINCT FROM false
     OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM e.exp_auth;

  IF v_bad > 0 THEN
    RAISE EXCEPTION 'ABORT_PERMS: % function(s) failed post-revoke privilege assertion.', v_bad;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
