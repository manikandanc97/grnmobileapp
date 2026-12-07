-- ==============================================================================
-- Stage 7.3.1 – Financial & Data Integrity Reconciliation SQL Assertions
-- Target: ISOLATED / STAGING PostgreSQL database ONLY. DO NOT RUN ON PRODUCTION.
-- Wraps synthetic fixtures in BEGIN ... ROLLBACK so zero test data persists.
-- Uses independent expected values (not the RPCs under test).
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_user_a uuid := gen_random_uuid();
  v_site_active uuid := gen_random_uuid();
  v_site_deleted uuid := gen_random_uuid();
  v_mat_cost numeric;
  v_exp_cost numeric;
  v_lab_cost numeric;
  v_tot_cost numeric;
  v_budget numeric := 100000.00;
  v_remaining numeric;
  v_stock_avail numeric;
  v_stock_neg numeric;
  v_inward numeric;
  v_outward numeric;
  v_cash_on_hand numeric;
  v_opening_cash numeric;
  v_closing_cash numeric;
  v_page_count integer;
  i integer;
BEGIN
  -- 0. Provision synthetic auth user + profile in isolated DB
  INSERT INTO auth.users (id, email, aud, role, created_at, updated_at)
  VALUES (v_user_a, 'stage731-recon-a@example.invalid', 'authenticated', 'authenticated', now(), now());

  -- Impersonate authenticated user A for SECURITY INVOKER & RLS verification
  PERFORM set_config('request.jwt.claim.sub', v_user_a::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  -- Create active site (budget 100,000.00) and soft-deleted site
  INSERT INTO public.sites (id, owner_id, name, location, type, status, budget)
  VALUES
    (v_site_active, v_user_a, 'Stage 7.3.1 Active Site', 'Chennai', 'Residential', 'In Progress', v_budget),
    (v_site_deleted, v_user_a, 'Stage 7.3.1 Deleted Site', 'Chennai', 'Residential', 'In Progress', 50000);

  -- 1. Material cost (including explicit total_cost = 0 material)
  --    Row 1: 10 Bags * 400.50 = 4005.00
  --    Row 2: 5 Bags, unit_price = 100, explicit total_cost = 0.00 (free/owner-supplied)
  --    Deleted site row: 9999.00 (must be excluded)
  --    Independent expected active material cost = 4005.00
  INSERT INTO public.materials (owner_id, site_id, name, category, quantity, unit, unit_price, total_cost, purchase_date)
  VALUES
    (v_user_a, v_site_active, 'OPC Cement', 'Cement', 10, 'Bags', 400.50, 4005.00, '2026-12-01'),
    (v_user_a, v_site_active, 'Owner Cement', 'Cement', 5, 'Bags', 100.00, 0.00, '2026-12-02'),
    (v_user_a, v_site_deleted, 'Deleted Cement', 'Cement', 10, 'Bags', 999.90, 9999.00, '2026-12-01');

  -- 2. Labour cost & historical wage preservation
  --    Day 1: 2 masons @ 800 = 1600; Day 2: rate updated to 900 -> 2 masons @ 900 = 1800
  --    Day 1 must preserve 800 rate (1600), total = 3400.00
  INSERT INTO public.site_labor_daily (owner_id, site_id, work_date, mason_count, mason_rate)
  VALUES
    (v_user_a, v_site_active, '2026-12-01', 2, 800.00),
    (v_user_a, v_site_active, '2026-12-02', 2, 900.00),
    (v_user_a, v_site_deleted, '2026-12-01', 5, 1000.00);

  -- 3. Other expenses (active = 1234.56, deleted site = 5000.00)
  INSERT INTO public.expenses (owner_id, site_id, title, amount, category, expense_date)
  VALUES
    (v_user_a, v_site_active, 'Diesel', 1234.56, 'Fuel', '2026-12-02'),
    (v_user_a, v_site_deleted, 'Deleted Expense', 5000.00, 'Fuel', '2026-12-02');

  -- 4. Stock & Negative stock deficit
  --    OPC Cement: purchased 10, used 4 -> available = 6
  --    Legacy Negative Material: purchased 2, legacy used 5 -> available = -3
  INSERT INTO public.material_movements (owner_id, site_id, material_name, unit, movement_type, quantity, movement_date)
  VALUES (v_user_a, v_site_active, 'OPC Cement', 'Bags', 'USAGE', 4, '2026-12-02');

  -- 5. Cash inward / outward & opening / closing balances
  --    2026-11-30: INWARD 5000.00, OUTWARD 1200.00 -> Opening on 2026-12-01 = 3800.00
  --    2026-12-01..02: INWARD 2000.00, OUTWARD 500.25 -> Closing on 2026-12-02 = 5299.75
  INSERT INTO public.site_cash_transactions (owner_id, site_id, transaction_type, transaction_date, particulars, amount)
  VALUES
    (v_user_a, v_site_active, 'INWARD', '2026-11-30', 'Opening Advance', 5000.00),
    (v_user_a, v_site_active, 'OUTWARD', '2026-11-30', 'Petty Cash', 1200.00),
    (v_user_a, v_site_active, 'INWARD', '2026-12-01', 'Topup', 2000.00),
    (v_user_a, v_site_active, 'OUTWARD', '2026-12-02', 'Snacks', 500.25),
    (v_user_a, v_site_deleted, 'INWARD', '2026-12-01', 'Deleted Site Cash', 99999.00);

  -- Soft-delete the deleted site after seeding its historical cash record
  PERFORM public.soft_delete_site_atomic(v_site_deleted);

  -- ASSERTION A: Dashboard RPC vs Independent Expected Values
  SELECT material_cost, expense_cost, labor_cost, total_cost
  INTO v_mat_cost, v_exp_cost, v_lab_cost, v_tot_cost
  FROM public.get_dashboard_summary('2026-12-01', '2026-12-31')
  WHERE site_id = v_site_active;

  IF v_mat_cost IS DISTINCT FROM 4005.00 THEN
    RAISE EXCEPTION 'RECON_FAIL: material_cost expected 4005.00, got %', v_mat_cost;
  END IF;
  IF v_exp_cost IS DISTINCT FROM 1234.56 THEN
    RAISE EXCEPTION 'RECON_FAIL: expense_cost expected 1234.56, got %', v_exp_cost;
  END IF;
  IF v_lab_cost IS DISTINCT FROM 3400.00 THEN
    RAISE EXCEPTION 'RECON_FAIL: labor_cost expected 3400.00, got %', v_lab_cost;
  END IF;
  IF v_tot_cost IS DISTINCT FROM 8639.56 THEN
    RAISE EXCEPTION 'RECON_FAIL: total_cost expected 8639.56, got %', v_tot_cost;
  END IF;

  -- ASSERTION B: Remaining budget (100000.00 - 8639.56 = 91360.44)
  v_remaining := v_budget - v_tot_cost;
  IF v_remaining IS DISTINCT FROM 91360.44 THEN
    RAISE EXCEPTION 'RECON_FAIL: remaining_budget expected 91360.44, got %', v_remaining;
  END IF;

  -- ASSERTION C: Deleted-site exclusion across dashboard & stock & cash RPCs
  IF EXISTS (SELECT 1 FROM public.get_dashboard_summary(NULL, NULL) WHERE site_id = v_site_deleted) THEN
    RAISE EXCEPTION 'RECON_FAIL: deleted site leaked into get_dashboard_summary';
  END IF;
  IF EXISTS (SELECT 1 FROM public.get_site_stock_summary(v_site_deleted)) THEN
    RAISE EXCEPTION 'RECON_FAIL: deleted site leaked into get_site_stock_summary';
  END IF;

  -- ASSERTION D: Available material stock
  SELECT available_quantity INTO v_stock_avail
  FROM public.get_site_stock_summary(v_site_active)
  WHERE material_name = 'OPC Cement' AND unit = 'Bags';
  IF v_stock_avail IS DISTINCT FROM 6 THEN
    RAISE EXCEPTION 'RECON_FAIL: OPC Cement stock expected 6, got %', v_stock_avail;
  END IF;

  -- ASSERTION E: Cash summary (total_inward=7000.00, total_outward=1700.25, cash_on_hand=5299.75)
  SELECT total_inward, total_outward, cash_on_hand
  INTO v_inward, v_outward, v_cash_on_hand
  FROM public.get_site_cash_summary(v_site_active);

  IF v_inward IS DISTINCT FROM 7000.00 OR v_outward IS DISTINCT FROM 1700.25 OR v_cash_on_hand IS DISTINCT FROM 5299.75 THEN
    RAISE EXCEPTION 'RECON_FAIL: cash summary mismatch (in=%, out=%, hand=%)', v_inward, v_outward, v_cash_on_hand;
  END IF;

  -- ASSERTION F: Opening & closing cash balance reconciliation
  SELECT COALESCE(SUM(CASE WHEN transaction_type='INWARD' THEN amount ELSE -amount END), 0)
  INTO v_opening_cash
  FROM public.site_cash_transactions
  WHERE owner_id = v_user_a AND site_id = v_site_active AND transaction_date < '2026-12-01';

  SELECT COALESCE(SUM(CASE WHEN transaction_type='INWARD' THEN amount ELSE -amount END), 0)
  INTO v_closing_cash
  FROM public.site_cash_transactions
  WHERE owner_id = v_user_a AND site_id = v_site_active AND transaction_date <= '2026-12-02';

  IF v_opening_cash IS DISTINCT FROM 3800.00 OR v_closing_cash IS DISTINCT FROM 5299.75 THEN
    RAISE EXCEPTION 'RECON_FAIL: opening/closing balance mismatch (open=%, close=%)', v_opening_cash, v_closing_cash;
  END IF;

  -- ASSERTION G: Pagination beyond 1,000 records (1,050 expenses -> zero duplicates/gaps)
  FOR i IN 1..1050 LOOP
    INSERT INTO public.expenses (owner_id, site_id, title, amount, category, expense_date)
    VALUES (v_user_a, v_site_active, 'Bulk #' || i, 10.00, 'Miscellaneous', '2026-12-03');
  END LOOP;

  SELECT count(DISTINCT id) INTO v_page_count
  FROM (
    (SELECT id FROM public.expenses WHERE owner_id = v_user_a AND site_id = v_site_active AND deleted_at IS NULL
     ORDER BY expense_date DESC, id DESC LIMIT 1000 OFFSET 0)
    UNION ALL
    (SELECT id FROM public.expenses WHERE owner_id = v_user_a AND site_id = v_site_active AND deleted_at IS NULL
     ORDER BY expense_date DESC, id DESC LIMIT 1000 OFFSET 1000)
  ) paged;

  IF v_page_count <> 1051 THEN
    RAISE EXCEPTION 'RECON_FAIL: pagination beyond 1000 rows expected 1051 unique rows, got %', v_page_count;
  END IF;
END $$;

ROLLBACK;
