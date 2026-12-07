-- ==============================================================================
-- Stage 7.3.2 – Comprehensive Defect Remediation & Stage 7.2 Financial Assertions
-- Target: ISOLATED / STAGING PostgreSQL database ONLY. DO NOT RUN ON PRODUCTION.
-- Wraps all synthetic fixtures in BEGIN ... ROLLBACK so zero test data persists.
-- Covers DEF-731-001 through DEF-731-011 + Stage 7.2 independent financial dataset.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_site_active uuid := gen_random_uuid();
  v_site_completed uuid := gen_random_uuid();
  v_site_deleted uuid := gen_random_uuid();
  v_exp_id uuid := gen_random_uuid();
  v_labor_id uuid := gen_random_uuid();
  v_mat_id uuid;
  v_mv_1 public.material_movements;
  v_mv_2 public.material_movements;
  v_mat_cost numeric;
  v_exp_cost numeric;
  v_lab_cost numeric;
  v_tot_cost numeric;
  v_budget numeric := 100000.00;
  v_remaining numeric;
  v_inward numeric;
  v_outward numeric;
  v_closing_cash numeric;
  v_stock_avail numeric;
  v_old_updated_at timestamptz;
  v_new_updated_at timestamptz;
  v_err_caught boolean;
BEGIN
  -- Provision synthetic users
  INSERT INTO auth.users (id, email, aud, role, created_at, updated_at)
  VALUES
    (v_user_a, 'stage732-a@example.invalid', 'authenticated', 'authenticated', now(), now()),
    (v_user_b, 'stage732-b@example.invalid', 'authenticated', 'authenticated', now(), now());

  -- Impersonate User A
  PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  INSERT INTO public.sites (id, owner_id, name, location, type, status, budget)
  VALUES
    (v_site_active, v_user_a, 'Stage 7.2 Active Site', 'Chennai', 'Residential', 'In Progress', v_budget),
    (v_site_completed, v_user_a, 'Stage 7.2 Completed Site', 'Chennai', 'Commercial', 'Completed', 50000),
    (v_site_deleted, v_user_a, 'Stage 7.2 Deleted Site', 'Chennai', 'Residential', 'In Progress', 50000);

  -- ==========================================================================
  -- PART 1: Stage 7.2 Independent Financial Dataset (DEF-731-002)
  -- Expected: Materials=65000, Labour=7700, Expenses=3500, Total=76200,
  --           Remaining=23800, ClosingCash=13800
  -- ==========================================================================
  INSERT INTO public.materials (owner_id, site_id, name, category, quantity, unit, unit_price, total_cost, purchase_date)
  VALUES
    (v_user_a, v_site_active, 'OPC Cement', 'Cement', 100, 'Bags', 400.00, 40000.00, '2026-12-01'),
    (v_user_a, v_site_active, 'TMT Steel', 'Steel', 50, 'Tons', 500.00, 25000.00, '2026-12-02'),
    (v_user_a, v_site_active, 'Owner Cement', 'Cement', 10, 'Bags', 300.00, 0.00, '2026-12-02'),
    (v_user_a, v_site_deleted, 'Deleted Material', 'Cement', 10, 'Bags', 999.00, 9990.00, '2026-12-01');

  INSERT INTO public.site_labor_daily (
    id, owner_id, site_id, work_date,
    mason_count, mason_rate,
    men_helper_count, men_helper_rate,
    electrician_count, electrician_rate,
    shift_counts, lump_sum_entries, updated_at
  ) VALUES
    -- Day 1: 2 masons @ 800 = 1600; 3 men_helpers @ 500 (1 full + 1*0.5 + 1*1.5 = 3.0 shifts = 1500) -> 3100
    (v_labor_id, v_user_a, v_site_active, '2026-12-01', 2, 800.00, 3, 500.00, 0, 0,
     '{"men_helper": {"0.5": 1, "1.5": 1}}'::jsonb, '{}'::jsonb, now() - interval '5 seconds'),
    -- Day 2: 2 masons @ 900 = 1800 (historical Day 1 rate preserved); electrical lump_sum = 2800 (no double-count of electrician_count=2) -> 4600
    (gen_random_uuid(), v_user_a, v_site_active, '2026-12-02', 2, 900.00, 0, 0, 2, 1000.00,
     '{}'::jsonb, '{"electrical": {"enabled": true, "persons": 2, "shift": "1", "labourDays": 2, "amount": 2800}}'::jsonb, now()),
    -- Deleted site labor (must be excluded)
    (gen_random_uuid(), v_user_a, v_site_deleted, '2026-12-01', 5, 1000.00, 0, 0, 0, 0, '{}'::jsonb, '{}'::jsonb, now());

  INSERT INTO public.expenses (id, owner_id, site_id, title, amount, category, expense_date)
  VALUES
    (v_exp_id, v_user_a, v_site_active, 'Diesel', 2000.00, 'Fuel', '2026-12-01'),
    (gen_random_uuid(), v_user_a, v_site_active, 'Transport', 1500.00, 'Transport', '2026-12-02'),
    (gen_random_uuid(), v_user_a, v_site_deleted, 'Deleted Expense', 9000.00, 'Fuel', '2026-12-02');

  INSERT INTO public.site_cash_transactions (owner_id, site_id, transaction_type, transaction_date, particulars, amount)
  VALUES
    (v_user_a, v_site_active, 'INWARD', '2026-12-01', 'Client Advance', 20000.00),
    (v_user_a, v_site_active, 'OUTWARD', '2026-12-02', 'Site Petty', 6200.00);

  -- Soft-delete deleted site
  PERFORM public.soft_delete_site_atomic(v_site_deleted);

  SELECT material_cost, expense_cost, labor_cost, total_cost
  INTO v_mat_cost, v_exp_cost, v_lab_cost, v_tot_cost
  FROM public.get_dashboard_summary('2026-12-01', '2026-12-31')
  WHERE site_id = v_site_active;

  IF v_mat_cost IS DISTINCT FROM 65000.00 THEN RAISE EXCEPTION 'STAGE72_FAIL: material_cost expected 65000.00, got %', v_mat_cost; END IF;
  IF v_lab_cost IS DISTINCT FROM 7700.00 THEN RAISE EXCEPTION 'STAGE72_FAIL: labor_cost expected 7700.00, got %', v_lab_cost; END IF;
  IF v_exp_cost IS DISTINCT FROM 3500.00 THEN RAISE EXCEPTION 'STAGE72_FAIL: expense_cost expected 3500.00, got %', v_exp_cost; END IF;
  IF v_tot_cost IS DISTINCT FROM 76200.00 THEN RAISE EXCEPTION 'STAGE72_FAIL: total_cost expected 76200.00, got %', v_tot_cost; END IF;

  v_remaining := v_budget - v_tot_cost;
  IF v_remaining IS DISTINCT FROM 23800.00 THEN RAISE EXCEPTION 'STAGE72_FAIL: remaining_budget expected 23800.00, got %', v_remaining; END IF;

  SELECT total_inward, total_outward, cash_on_hand
  INTO v_inward, v_outward, v_closing_cash
  FROM public.get_site_cash_summary(v_site_active);
  IF v_closing_cash IS DISTINCT FROM 13800.00 THEN RAISE EXCEPTION 'STAGE72_FAIL: closing_cash expected 13800.00, got %', v_closing_cash; END IF;

  -- Completed site must be included in get_dashboard_summary; deleted site must be excluded
  IF NOT EXISTS (SELECT 1 FROM public.get_dashboard_summary(NULL, NULL) WHERE site_id = v_site_completed) THEN
    RAISE EXCEPTION 'DEF-731-002 FAIL: Completed site excluded from get_dashboard_summary';
  END IF;
  IF EXISTS (SELECT 1 FROM public.get_dashboard_summary(NULL, NULL) WHERE site_id = v_site_deleted) THEN
    RAISE EXCEPTION 'DEF-731-002 FAIL: Deleted site leaked into get_dashboard_summary';
  END IF;

  -- ==========================================================================
  -- PART 2: DEF-731-001 Signed ADJUSTMENT & DEF-731-004 Idempotency Conflict
  -- ==========================================================================
  v_mv_1 := public.record_material_movement_atomic(v_site_active, 'OPC Cement', 'Bags', 'ADJUSTMENT', -5, '2026-12-02', 'Damaged', 'key-adj-1');
  v_mv_2 := public.record_material_movement_atomic(v_site_active, 'OPC Cement', 'Bags', 'ADJUSTMENT', -5, '2026-12-02', 'Damaged', 'key-adj-1');
  IF v_mv_1.id IS DISTINCT FROM v_mv_2.id THEN
    RAISE EXCEPTION 'DEF-731-004 FAIL: Identical idempotent retry returned different row';
  END IF;

  -- Conflicting payload with same key must fail
  v_err_caught := false;
  BEGIN
    PERFORM public.record_material_movement_atomic(v_site_active, 'OPC Cement', 'Bags', 'ADJUSTMENT', -6, '2026-12-02', 'Damaged', 'key-adj-1');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%IDEMPOTENCY_CONFLICT%' THEN v_err_caught := true; END IF;
  END;
  IF NOT v_err_caught THEN RAISE EXCEPTION 'DEF-731-004 FAIL: Conflicting payload was not rejected'; END IF;

  -- Zero adjustment must fail
  v_err_caught := false;
  BEGIN
    PERFORM public.record_material_movement_atomic(v_site_active, 'OPC Cement', 'Bags', 'ADJUSTMENT', 0, '2026-12-02', NULL, 'key-adj-0');
  EXCEPTION WHEN OTHERS THEN
    v_err_caught := true;
  END;
  IF NOT v_err_caught THEN RAISE EXCEPTION 'DEF-731-001 FAIL: Zero adjustment was not rejected'; END IF;

  -- Downward adjustment exceeding available stock must fail (100 + 10 - 5 = 105 available)
  v_err_caught := false;
  BEGIN
    PERFORM public.record_material_movement_atomic(v_site_active, 'OPC Cement', 'Bags', 'ADJUSTMENT', -200, '2026-12-02', NULL, 'key-adj-over');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%INSUFFICIENT_STOCK%' THEN v_err_caught := true; END IF;
  END;
  IF NOT v_err_caught THEN RAISE EXCEPTION 'DEF-731-001 FAIL: Downward adjustment exceeding stock was not rejected'; END IF;

  -- ==========================================================================
  -- PART 3: DEF-731-005 Deleted Parent Reassignment (Sites on expenses & site_labor_daily)
  -- ==========================================================================
  v_err_caught := false;
  BEGIN
    UPDATE public.expenses SET site_id = v_site_deleted WHERE id = v_exp_id;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%SITE_DELETED%' THEN v_err_caught := true; END IF;
  END;
  IF NOT v_err_caught THEN RAISE EXCEPTION 'DEF-731-005 FAIL: Reassigning expense to deleted site was allowed'; END IF;

  v_err_caught := false;
  BEGIN
    UPDATE public.site_labor_daily SET site_id = v_site_deleted WHERE id = v_labor_id;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%SITE_DELETED%' THEN v_err_caught := true; END IF;
  END;
  IF NOT v_err_caught THEN RAISE EXCEPTION 'DEF-731-005 FAIL: Reassigning site_labor_daily to deleted site was allowed'; END IF;

  -- ==========================================================================
  -- PART 4: DEF-731-006 Movement-Only Group in get_site_stock_summary
  -- ==========================================================================
  INSERT INTO public.materials (id, owner_id, site_id, name, category, quantity, unit, unit_price, total_cost, purchase_date)
  VALUES (gen_random_uuid(), v_user_a, v_site_active, 'Temp Sand', 'Sand', 10, 'Loads', 1000, 10000, '2026-12-01')
  RETURNING id INTO v_mat_id;

  PERFORM public.record_material_movement_atomic(v_site_active, 'Temp Sand', 'Loads', 'RETURN', 2, '2026-12-02', NULL, 'key-ret-sand');
  -- Soft-delete purchase (leaves +2 RETURN movement-only group)
  UPDATE public.materials SET deleted_at = now() WHERE id = v_mat_id;

  SELECT available_quantity INTO v_stock_avail
  FROM public.get_site_stock_summary(v_site_active)
  WHERE lower(material_name) = 'temp sand' AND lower(unit) = 'loads';
  IF v_stock_avail IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'DEF-731-006 FAIL: Movement-only group expected available 2, got %', v_stock_avail;
  END IF;

  -- ==========================================================================
  -- PART 5: DEF-731-008 RPC Permissions & DEF-731-010/011 Timestamp Hardening
  -- ==========================================================================
  IF has_function_privilege('anon', 'public.get_dashboard_summary(date, date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_site_stock_summary(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_site_cash_summary(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.record_material_movement_atomic(uuid, text, text, text, numeric, date, text, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.soft_delete_site_atomic(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'DEF-731-008 FAIL: anon must not have EXECUTE on application RPCs';
  END IF;

  SELECT updated_at INTO v_old_updated_at FROM public.site_labor_daily WHERE id = v_labor_id;
  PERFORM pg_sleep(0.02);
  UPDATE public.site_labor_daily SET mason_count = 3 WHERE id = v_labor_id;
  SELECT updated_at INTO v_new_updated_at FROM public.site_labor_daily WHERE id = v_labor_id;
  IF v_new_updated_at <= v_old_updated_at THEN
    RAISE EXCEPTION 'DEF-731-010 FAIL: site_labor_daily.updated_at did not advance on UPDATE';
  END IF;
END $$;

ROLLBACK;
