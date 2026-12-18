-- ============================================================================
-- Migration 028: Phase 4A Server-Side Cursor Pagination & Aggregation for Accounts & Reports
-- ============================================================================

BEGIN;

-- 1. Composite indexes for keyset pagination and filtered aggregation
CREATE INDEX IF NOT EXISTS idx_expenses_owner_site_date_id
  ON public.expenses (owner_id, site_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_owner_date_id
  ON public.expenses (owner_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_materials_owner_site_date_id
  ON public.materials (owner_id, site_id, purchase_date DESC, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_site_cash_owner_site_date_id
  ON public.site_cash_transactions (owner_id, site_id, transaction_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_site_labor_owner_site_date_id
  ON public.site_labor_daily (owner_id, site_id, work_date DESC, id DESC);

-- 2. Helper: Compute exact integer-paise daily labour cost for a site_labor_daily row
-- Matches calculateRecordLaborCost in src/lib/laborShifts.ts
CREATE OR REPLACE FUNCTION public._compute_labor_record_cost_paise(l public.site_labor_daily)
RETURNS bigint
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lump jsonb := CASE WHEN jsonb_typeof(l.lump_sum_entries) = 'object' THEN l.lump_sum_entries ELSE '{}'::jsonb END;
  v_shifts jsonb := CASE WHEN jsonb_typeof(l.shift_counts) = 'object' THEN l.shift_counts ELSE '{}'::jsonb END;
  v_total numeric := 0;
  v_role_keys text[] := ARRAY[
    'mason', 'men_helper', 'women_helper', 'painter', 'carpenter',
    'plumber', 'electrician', 'bar_bender', 'welder', 'flooring'
  ];
  v_role_counts numeric[];
  v_role_rates numeric[];
  v_idx int;
  v_rk text;
  v_cnt numeric;
  v_rate numeric;
  v_role_shifts jsonb;
  v_half numeric;
  v_one_half numeric;
  v_double numeric;
  v_extra_workers numeric;
  v_full_workers numeric;
  v_eff_shifts numeric;
  v_lump_overridden boolean;
  v_lump_key text;
  v_lump_entry jsonb;
  v_cw jsonb;
  v_cw_shifts numeric;
BEGIN
  v_role_counts := ARRAY[
    GREATEST(0, COALESCE(l.mason_count, 0)),
    GREATEST(0, COALESCE(l.men_helper_count, 0)),
    GREATEST(0, COALESCE(l.women_helper_count, 0)),
    GREATEST(0, COALESCE(l.painter_count, 0)),
    GREATEST(0, COALESCE(l.carpenter_count, 0)),
    GREATEST(0, COALESCE(l.plumber_count, 0)),
    GREATEST(0, COALESCE(l.electrician_count, 0)),
    GREATEST(0, COALESCE(l.bar_bender_count, 0)),
    GREATEST(0, COALESCE(l.welder_count, 0)),
    GREATEST(0, COALESCE(l.flooring_count, 0))
  ];
  v_role_rates := ARRAY[
    GREATEST(0, COALESCE(l.mason_rate, 0)),
    GREATEST(0, COALESCE(l.men_helper_rate, 0)),
    GREATEST(0, COALESCE(l.women_helper_rate, 0)),
    GREATEST(0, COALESCE(l.painter_rate, 0)),
    GREATEST(0, COALESCE(l.carpenter_rate, 0)),
    GREATEST(0, COALESCE(l.plumber_rate, 0)),
    GREATEST(0, COALESCE(l.electrician_rate, 0)),
    GREATEST(0, COALESCE(l.bar_bender_rate, 0)),
    GREATEST(0, COALESCE(l.welder_rate, 0)),
    GREATEST(0, COALESCE(l.flooring_rate, 0))
  ];

  FOR v_idx IN 1..array_length(v_role_keys, 1) LOOP
    v_rk := v_role_keys[v_idx];
    v_cnt := v_role_counts[v_idx];
    v_rate := v_role_rates[v_idx];

    -- Check if role is overridden by an enabled lump-sum trade
    v_lump_overridden := false;
    IF v_rk IN ('mason', 'men_helper', 'women_helper') THEN
      v_lump_overridden := COALESCE((v_lump -> 'mason_helper' ->> 'enabled')::boolean, false);
    ELSE
      v_lump_overridden := COALESCE((v_lump -> v_rk ->> 'enabled')::boolean, false);
    END IF;

    IF NOT v_lump_overridden AND v_cnt > 0 AND v_rate > 0 THEN
      v_role_shifts := v_shifts -> v_rk;
      IF jsonb_typeof(v_role_shifts) = 'object' THEN
        v_half := GREATEST(0, COALESCE((v_role_shifts ->> '0.5')::numeric, 0));
        v_one_half := GREATEST(0, COALESCE((v_role_shifts ->> '1.5')::numeric, 0));
        v_double := GREATEST(0, COALESCE((v_role_shifts ->> '2')::numeric, 0));
        v_extra_workers := v_half + v_one_half + v_double;
        v_full_workers := GREATEST(0, v_cnt - v_extra_workers);
        v_eff_shifts := v_full_workers + (v_half * 0.5) + (v_one_half * 1.5) + (v_double * 2.0);
      ELSE
        v_eff_shifts := v_cnt;
      END IF;
      v_total := v_total + (v_eff_shifts * v_rate);
    END IF;
  END LOOP;

  -- Add enabled lump-sum entries
  FOR v_lump_key, v_lump_entry IN SELECT key, value FROM jsonb_each(v_lump) LOOP
    IF jsonb_typeof(v_lump_entry) = 'object' AND COALESCE((v_lump_entry ->> 'enabled')::boolean, false) THEN
      v_total := v_total + GREATEST(0, COALESCE((v_lump_entry ->> 'amount')::numeric, 0));
    END IF;
  END LOOP;

  -- Add custom work entries
  IF jsonb_typeof(v_shifts -> '_custom_works') = 'array' THEN
    FOR v_cw IN SELECT value FROM jsonb_array_elements(v_shifts -> '_custom_works') LOOP
      IF jsonb_typeof(v_cw) = 'object' THEN
        v_cnt := GREATEST(0, COALESCE((v_cw ->> 'count')::numeric, 0));
        v_rate := GREATEST(0, COALESCE((v_cw ->> 'rate')::numeric, 0));
        v_cw_shifts := GREATEST(0, COALESCE((v_cw ->> 'shifts')::numeric, v_cnt));
        v_total := v_total + (v_cw_shifts * v_rate);
      END IF;
    END LOOP;
  END IF;

  RETURN ROUND(GREATEST(0, v_total) * 100)::bigint;
END;
$$;

REVOKE ALL ON FUNCTION public._compute_labor_record_cost_paise(public.site_labor_daily) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._compute_labor_record_cost_paise(public.site_labor_daily) TO authenticated;

-- 3. Site Account Overall Summary RPC (independent of pagination & filters)
CREATE OR REPLACE FUNCTION public.get_site_account_summary(p_site_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_budget numeric := 0;
  v_site_exists boolean := false;
  v_payment_in_paise bigint := 0;
  v_payment_out_paise bigint := 0;
  v_cash_materials_paise bigint := 0;
  v_cash_labour_paise bigint := 0;
  v_cash_expenses_paise bigint := 0;
  v_materials_cost_paise bigint := 0;
  v_expenses_cost_paise bigint := 0;
  v_labour_wages_paise bigint := 0;
  v_labour_advances_paise bigint := 0;
  v_labour_settlements_paise bigint := 0;
  v_excluded_dup_count bigint := 0;
  v_total_labour_paid_paise bigint := 0;
  v_labour_net_balance_paise bigint := 0;
  v_unpaid_labour_wages_paise bigint := 0;
  v_total_project_cost_paise bigint := 0;
  v_budget_paise bigint := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;
  IF p_site_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_SITE_ID: site_id is required.' USING ERRCODE = '22023';
  END IF;

  SELECT true, GREATEST(0, COALESCE(s.budget, 0))
  INTO v_site_exists, v_budget
  FROM public.sites s
  WHERE s.id = p_site_id
    AND s.owner_id = v_uid
    AND s.deleted_at IS NULL;

  IF NOT COALESCE(v_site_exists, false) THEN
    RAISE EXCEPTION 'NOT_FOUND: Site not found or access denied.' USING ERRCODE = '42501';
  END IF;

  -- Expenses aggregation
  SELECT
    COALESCE(SUM(CASE
      WHEN e.entry_kind = 'payment_in' AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind IN ('labour_advance', 'labour_settlement', 'supplier_payment', 'payment_out')
        AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      WHEN (e.entry_kind IN ('expense', 'material_purchase') OR e.entry_kind IS NULL)
        AND COALESCE(e.payment_status, 'Paid') <> 'Pending'
        AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind = 'supplier_payment' AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      WHEN e.entry_kind = 'material_purchase'
        AND COALESCE(e.payment_status, 'Paid') <> 'Pending'
        AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind IN ('labour_advance', 'labour_settlement') AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind = 'payment_out' AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      WHEN (e.entry_kind = 'expense' OR e.entry_kind IS NULL)
        AND COALESCE(e.payment_status, 'Paid') <> 'Pending'
        AND e.linked_cash_transaction_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind = 'material_purchase'
        AND e.linked_material_id IS NULL
        AND e.linked_expense_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN (e.entry_kind = 'expense' OR e.entry_kind IS NULL)
        AND e.linked_material_id IS NULL
        AND e.linked_expense_id IS NULL
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind = 'labour_advance'
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COALESCE(SUM(CASE
      WHEN e.entry_kind = 'labour_settlement'
        THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
      ELSE 0
    END), 0)::bigint,
    COUNT(*) FILTER (
      WHERE e.linked_cash_transaction_id IS NOT NULL
         OR ((e.entry_kind IN ('expense', 'material_purchase', 'labour_advance', 'labour_settlement', 'supplier_payment', 'payment_out') OR e.entry_kind IS NULL)
             AND (e.linked_material_id IS NOT NULL OR e.linked_expense_id IS NOT NULL))
    )::bigint
  INTO
    v_payment_in_paise,
    v_payment_out_paise,
    v_cash_materials_paise,
    v_cash_labour_paise,
    v_cash_expenses_paise,
    v_materials_cost_paise,
    v_expenses_cost_paise,
    v_labour_advances_paise,
    v_labour_settlements_paise,
    v_excluded_dup_count
  FROM public.expenses e
  WHERE e.owner_id = v_uid
    AND e.site_id = p_site_id
    AND e.deleted_at IS NULL;

  -- Legacy site_cash_transactions
  SELECT
    v_payment_in_paise + COALESCE(SUM(CASE WHEN c.transaction_type = 'INWARD' THEN ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint ELSE 0 END), 0)::bigint,
    v_payment_out_paise + COALESCE(SUM(CASE WHEN c.transaction_type = 'OUTWARD' THEN ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint ELSE 0 END), 0)::bigint,
    v_cash_expenses_paise + COALESCE(SUM(CASE WHEN c.transaction_type = 'OUTWARD' THEN ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint ELSE 0 END), 0)::bigint
  INTO
    v_payment_in_paise,
    v_payment_out_paise,
    v_cash_expenses_paise
  FROM public.site_cash_transactions c
  WHERE c.owner_id = v_uid
    AND c.site_id = p_site_id;

  -- Historical materials
  SELECT
    v_materials_cost_paise + COALESCE(SUM(ROUND(GREATEST(0, COALESCE(m.total_cost, COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0))) * 100)::bigint), 0)::bigint
  INTO v_materials_cost_paise
  FROM public.materials m
  WHERE m.owner_id = v_uid
    AND m.site_id = p_site_id
    AND m.deleted_at IS NULL;

  -- Daily labour calculated wages
  SELECT COALESCE(SUM(public._compute_labor_record_cost_paise(l)), 0)::bigint
  INTO v_labour_wages_paise
  FROM public.site_labor_daily l
  WHERE l.owner_id = v_uid
    AND l.site_id = p_site_id;

  v_total_labour_paid_paise := v_labour_advances_paise + v_labour_settlements_paise;
  v_labour_net_balance_paise := v_labour_wages_paise - v_total_labour_paid_paise;
  v_unpaid_labour_wages_paise := GREATEST(0, v_labour_net_balance_paise);
  v_total_project_cost_paise := v_materials_cost_paise + v_expenses_cost_paise + v_labour_wages_paise;
  v_budget_paise := ROUND(v_budget * 100)::bigint;

  RETURN jsonb_build_object(
    'paymentIn', ROUND(v_payment_in_paise::numeric / 100.0, 2),
    'paymentOut', ROUND(v_payment_out_paise::numeric / 100.0, 2),
    'balance', ROUND((v_payment_in_paise - v_payment_out_paise)::numeric / 100.0, 2),
    'budget', jsonb_build_object(
      'projectBudget', ROUND(v_budget_paise::numeric / 100.0, 2),
      'remainingBudget', ROUND((v_budget_paise - v_payment_out_paise)::numeric / 100.0, 2)
    ),
    'projectCost', jsonb_build_object(
      'total', ROUND(v_total_project_cost_paise::numeric / 100.0, 2),
      'materials', ROUND(v_materials_cost_paise::numeric / 100.0, 2),
      'expenses', ROUND(v_expenses_cost_paise::numeric / 100.0, 2),
      'labourWages', ROUND(v_labour_wages_paise::numeric / 100.0, 2)
    ),
    'cashOutflows', jsonb_build_object(
      'total', ROUND(v_payment_out_paise::numeric / 100.0, 2),
      'materials', ROUND(v_cash_materials_paise::numeric / 100.0, 2),
      'labour', ROUND(v_cash_labour_paise::numeric / 100.0, 2),
      'expenses', ROUND(v_cash_expenses_paise::numeric / 100.0, 2)
    ),
    'labour', jsonb_build_object(
      'calculatedWages', ROUND(v_labour_wages_paise::numeric / 100.0, 2),
      'advancesPaid', ROUND(v_labour_advances_paise::numeric / 100.0, 2),
      'settlementsPaid', ROUND(v_labour_settlements_paise::numeric / 100.0, 2),
      'totalPaid', ROUND(v_total_labour_paid_paise::numeric / 100.0, 2),
      'netBalance', ROUND(v_labour_net_balance_paise::numeric / 100.0, 2)
    ),
    'liabilities', jsonb_build_object(
      'unpaidLabourWages', ROUND(v_unpaid_labour_wages_paise::numeric / 100.0, 2)
    ),
    'excludedDuplicateCount', v_excluded_dup_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_site_account_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_account_summary(uuid) TO authenticated;

-- 4. Site Account Ledger Cursor-Paginated & Server-Filtered RPC
CREATE OR REPLACE FUNCTION public.get_site_account_ledger_page(
  p_site_id uuid,
  p_search_query text DEFAULT NULL,
  p_transaction_type text DEFAULT 'all',
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_cursor_date text DEFAULT NULL,
  p_cursor_priority integer DEFAULT NULL,
  p_cursor_source_id text DEFAULT NULL,
  p_limit integer DEFAULT 25
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_site_exists boolean := false;
  v_limit int := LEAST(100, GREATEST(1, COALESCE(p_limit, 25)));
  v_q text := NULLIF(LOWER(BTRIM(COALESCE(p_search_query, ''))), '');
  v_type text := COALESCE(NULLIF(LOWER(BTRIM(COALESCE(p_transaction_type, 'all'))), ''), 'all');
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_matching_count bigint := 0;
  v_pay_in_paise bigint := 0;
  v_pay_out_paise bigint := 0;
  v_qty_totals jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;
  IF p_site_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_SITE_ID: site_id is required.' USING ERRCODE = '22023';
  END IF;
  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
    RAISE EXCEPTION 'INVALID_DATE_RANGE: Start date cannot be after end date.' USING ERRCODE = '22023';
  END IF;

  SELECT true INTO v_site_exists
  FROM public.sites s
  WHERE s.id = p_site_id
    AND s.owner_id = v_uid
    AND s.deleted_at IS NULL;

  IF NOT COALESCE(v_site_exists, false) THEN
    RAISE EXCEPTION 'NOT_FOUND: Site not found or access denied.' USING ERRCODE = '42501';
  END IF;

  WITH unified AS (
    SELECT
      'expenses:' || e.id::text AS id,
      'expenses'::text AS source,
      e.id::text AS source_id,
      1::int AS source_priority,
      e.site_id,
      e.owner_id,
      e.expense_date::text AS entry_date,
      e.title AS description,
      COALESCE(e.entry_kind, 'expense') AS entry_kind,
      COALESCE(e.entry_mode, 'lump_sum') AS entry_mode,
      e.quantity,
      e.unit,
      e.rate,
      ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint AS amount_paise,
      e.vendor AS supplier_name,
      e.category,
      CASE
        WHEN COALESCE(e.entry_kind, 'expense') = 'payment_in' THEN
          CASE WHEN e.linked_cash_transaction_id IS NULL THEN 'in' ELSE 'none' END
        WHEN COALESCE(e.entry_kind, 'expense') IN ('labour_advance', 'labour_settlement', 'supplier_payment', 'payment_out') THEN
          CASE WHEN e.linked_cash_transaction_id IS NULL THEN 'out' ELSE 'none' END
        ELSE
          CASE
            WHEN e.payment_status = 'Pending' OR e.linked_cash_transaction_id IS NOT NULL THEN 'none'
            ELSE 'out'
          END
      END AS cash_impact,
      CASE
        WHEN COALESCE(e.entry_kind, 'expense') = 'payment_in' AND e.linked_cash_transaction_id IS NULL
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        WHEN COALESCE(e.entry_kind, 'expense') IN ('labour_advance', 'labour_settlement', 'supplier_payment', 'payment_out') AND e.linked_cash_transaction_id IS NULL
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        WHEN COALESCE(e.entry_kind, 'expense') IN ('expense', 'material_purchase')
          AND COALESCE(e.payment_status, 'Paid') <> 'Pending'
          AND e.linked_cash_transaction_id IS NULL
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0::bigint
      END AS cash_amount_paise,
      CASE
        WHEN COALESCE(e.entry_kind, 'expense') IN ('expense', 'material_purchase')
          AND e.linked_material_id IS NULL AND e.linked_expense_id IS NULL
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0::bigint
      END AS cost_impact_paise,
      (COALESCE(e.entry_kind, 'expense') = 'expense'
        AND COALESCE(e.entry_mode, 'lump_sum') = 'lump_sum'
        AND e.linked_material_id IS NULL
        AND e.linked_expense_id IS NULL
        AND e.linked_cash_transaction_id IS NULL) AS is_historical_legacy,
      CASE
        WHEN e.linked_cash_transaction_id IS NOT NULL THEN 'linked_cash_transaction'
        WHEN COALESCE(e.entry_kind, 'expense') IN ('labour_advance', 'labour_settlement', 'supplier_payment', 'payment_out')
          AND (e.linked_material_id IS NOT NULL OR e.linked_expense_id IS NOT NULL) THEN 'linked_cost_record'
        WHEN COALESCE(e.entry_kind, 'expense') IN ('expense', 'material_purchase')
          AND e.linked_material_id IS NOT NULL THEN 'linked_material'
        WHEN COALESCE(e.entry_kind, 'expense') IN ('expense', 'material_purchase')
          AND e.linked_expense_id IS NOT NULL THEN 'linked_expense'
        ELSE NULL
      END AS deduplicated_reason
    FROM public.expenses e
    WHERE e.owner_id = v_uid
      AND e.site_id = p_site_id
      AND e.deleted_at IS NULL

    UNION ALL

    SELECT
      'site_cash_transactions:' || c.id::text AS id,
      'site_cash_transactions'::text AS source,
      c.id::text AS source_id,
      2::int AS source_priority,
      c.site_id,
      c.owner_id,
      c.transaction_date::text AS entry_date,
      c.particulars AS description,
      CASE WHEN c.transaction_type = 'INWARD' THEN 'cash_in' ELSE 'cash_out' END AS entry_kind,
      'lump_sum'::text AS entry_mode,
      NULL::numeric AS quantity,
      NULL::text AS unit,
      NULL::numeric AS rate,
      ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint AS amount_paise,
      NULL::text AS supplier_name,
      NULL::text AS category,
      CASE WHEN c.transaction_type = 'INWARD' THEN 'in' ELSE 'out' END AS cash_impact,
      ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint AS cash_amount_paise,
      0::bigint AS cost_impact_paise,
      true AS is_historical_legacy,
      NULL::text AS deduplicated_reason
    FROM public.site_cash_transactions c
    WHERE c.owner_id = v_uid
      AND c.site_id = p_site_id

    UNION ALL

    SELECT
      'materials:' || m.id::text AS id,
      'materials'::text AS source,
      m.id::text AS source_id,
      3::int AS source_priority,
      m.site_id,
      m.owner_id,
      COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text AS entry_date,
      m.name AS description,
      'material_legacy'::text AS entry_kind,
      CASE WHEN m.quantity IS NOT NULL AND m.unit_price IS NOT NULL THEN 'quantity_rate' ELSE 'lump_sum' END AS entry_mode,
      m.quantity,
      m.unit,
      m.unit_price AS rate,
      ROUND(GREATEST(0, COALESCE(m.total_cost, COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0))) * 100)::bigint AS amount_paise,
      m.supplier AS supplier_name,
      m.category,
      'none'::text AS cash_impact,
      0::bigint AS cash_amount_paise,
      ROUND(GREATEST(0, COALESCE(m.total_cost, COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0))) * 100)::bigint AS cost_impact_paise,
      true AS is_historical_legacy,
      NULL::text AS deduplicated_reason
    FROM public.materials m
    WHERE m.owner_id = v_uid
      AND m.site_id = p_site_id
      AND m.deleted_at IS NULL
  ),
  filtered AS (
    SELECT u.*
    FROM unified u
    WHERE
      (p_start_date IS NULL OR u.entry_date >= p_start_date::text)
      AND (p_end_date IS NULL OR u.entry_date <= p_end_date::text)
      AND (
        v_type = 'all'
        OR (v_type = 'labour' AND u.entry_kind IN ('labour_advance', 'labour_settlement'))
        OR (v_type = 'other' AND (u.source = 'materials' OR u.entry_kind IN ('expense', 'material_purchase', 'material_legacy')))
      )
      AND (
        v_q IS NULL
        OR LOWER(COALESCE(u.description, '')) LIKE '%' || REPLACE(REPLACE(REPLACE(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\'
        OR LOWER(COALESCE(u.supplier_name, '')) LIKE '%' || REPLACE(REPLACE(REPLACE(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\'
        OR LOWER(COALESCE(u.category, '')) LIKE '%' || REPLACE(REPLACE(REPLACE(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\'
        OR (u.entry_kind = 'labour_settlement' AND 'weekly salary' LIKE '%' || REPLACE(REPLACE(REPLACE(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\')
        OR (u.entry_kind = 'supplier_payment' AND 'supplier payment' LIKE '%' || REPLACE(REPLACE(REPLACE(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\')
      )
  ),
  totals AS (
    SELECT
      COUNT(*)::bigint AS cnt,
      COALESCE(SUM(CASE WHEN f.cash_impact = 'in' THEN f.cash_amount_paise ELSE 0 END), 0)::bigint AS in_paise,
      COALESCE(SUM(CASE WHEN f.cash_impact = 'out' THEN f.cash_amount_paise ELSE 0 END), 0)::bigint AS out_paise
    FROM filtered f
  ),
  qty_agg AS (
    SELECT
      MIN(BTRIM(f.unit)) AS display_unit,
      ROUND(SUM(f.quantity)::numeric, 3) AS total_quantity
    FROM filtered f
    WHERE f.quantity IS NOT NULL AND f.quantity > 0 AND NULLIF(BTRIM(f.unit), '') IS NOT NULL
    GROUP BY LOWER(BTRIM(f.unit))
    ORDER BY MIN(BTRIM(f.unit))
  ),
  page_plus_one AS (
    SELECT f.*
    FROM filtered f
    WHERE (
      p_cursor_date IS NULL
      OR f.entry_date < p_cursor_date
      OR (f.entry_date = p_cursor_date AND f.source_priority > COALESCE(p_cursor_priority, 0))
      OR (f.entry_date = p_cursor_date AND f.source_priority = COALESCE(p_cursor_priority, 0) AND f.source_id < COALESCE(p_cursor_source_id, ''))
    )
    ORDER BY f.entry_date DESC, f.source_priority ASC, f.source_id DESC
    LIMIT v_limit + 1
  ),
  page_rows AS (
    SELECT * FROM page_plus_one
    LIMIT v_limit
  )
  SELECT
    t.cnt,
    t.in_paise,
    t.out_paise,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('unit', q.display_unit, 'totalQuantity', q.total_quantity)) FROM qty_agg q), '[]'::jsonb),
    (SELECT COUNT(*) > v_limit FROM page_plus_one),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pr.id,
        'source', pr.source,
        'sourceId', pr.source_id,
        'sourcePriority', pr.source_priority,
        'siteId', pr.site_id,
        'ownerId', pr.owner_id,
        'date', pr.entry_date,
        'description', pr.description,
        'entryKind', pr.entry_kind,
        'entryMode', pr.entry_mode,
        'quantity', pr.quantity,
        'unit', pr.unit,
        'rate', pr.rate,
        'amount', ROUND(pr.amount_paise::numeric / 100.0, 2),
        'supplierName', pr.supplier_name,
        'category', pr.category,
        'cashImpact', pr.cash_impact,
        'cashAmount', ROUND(pr.cash_amount_paise::numeric / 100.0, 2),
        'costImpact', ROUND(pr.cost_impact_paise::numeric / 100.0, 2),
        'isHistoricalLegacy', pr.is_historical_legacy,
        'deduplicatedReason', pr.deduplicated_reason
      ) ORDER BY pr.entry_date DESC, pr.source_priority ASC, pr.source_id DESC)
      FROM page_rows pr
    ), '[]'::jsonb)
  INTO
    v_matching_count,
    v_pay_in_paise,
    v_pay_out_paise,
    v_qty_totals,
    v_has_more,
    v_rows
  FROM totals t;

  RETURN jsonb_build_object(
    'entries', v_rows,
    'hasMore', COALESCE(v_has_more, false),
    'matchingCount', COALESCE(v_matching_count, 0),
    'filteredSummary', jsonb_build_object(
      'matchingCount', COALESCE(v_matching_count, 0),
      'paymentIn', ROUND(v_pay_in_paise::numeric / 100.0, 2),
      'paymentOut', ROUND(v_pay_out_paise::numeric / 100.0, 2),
      'balance', ROUND((v_pay_in_paise - v_pay_out_paise)::numeric / 100.0, 2),
      'expensesTotal', ROUND(v_pay_out_paise::numeric / 100.0, 2),
      'quantityTotalsByUnit', v_qty_totals
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_site_account_ledger_page(uuid, text, text, date, date, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_account_ledger_page(uuid, text, text, date, date, text, integer, text, integer) TO authenticated;

-- 5. Unified Reports (Smart Search) Cursor-Paginated & Server-Filtered RPC
CREATE OR REPLACE FUNCTION public.get_reports_ledger_page(
  p_site_id uuid DEFAULT NULL,
  p_search_query text DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_cursor_date text DEFAULT NULL,
  p_cursor_priority integer DEFAULT NULL,
  p_cursor_source_id text DEFAULT NULL,
  p_limit integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_limit int := LEAST(100, GREATEST(1, COALESCE(p_limit, 20)));
  v_q text := NULLIF(LOWER(BTRIM(COALESCE(p_search_query, ''))), '');
  v_escaped_q text;
  v_rows jsonb := '[]'::jsonb;
  v_has_more boolean := false;
  v_matching_count bigint := 0;
  v_total_paise bigint := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;
  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
    RAISE EXCEPTION 'INVALID_DATE_RANGE: Start date cannot be after end date.' USING ERRCODE = '22023';
  END IF;

  v_escaped_q := CASE
    WHEN v_q IS NOT NULL THEN '%' || REPLACE(REPLACE(REPLACE(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    ELSE NULL
  END;

  WITH active_sites AS (
    SELECT s.id, s.name
    FROM public.sites s
    WHERE s.owner_id = v_uid
      AND s.deleted_at IS NULL
      AND (p_site_id IS NULL OR s.id = p_site_id)
  ),
  cost_entries AS (
    -- Expenses & Material Purchases (excluding linked duplicates)
    SELECT
      'expenses:' || e.id::text AS id,
      e.site_id,
      s.name AS site_name,
      e.owner_id,
      e.expense_date::text AS entry_date,
      1::int AS source_priority,
      e.id::text AS source_id,
      e.title AS description,
      COALESCE(e.entry_kind, 'expense') AS entry_kind,
      NULLIF(BTRIM(e.vendor), '') AS seller_name,
      e.quantity,
      e.unit,
      e.rate,
      NULLIF(BTRIM(e.notes), '') AS notes,
      ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint AS amount_paise
    FROM public.expenses e
    INNER JOIN active_sites s ON s.id = e.site_id
    WHERE e.owner_id = v_uid
      AND e.deleted_at IS NULL
      AND COALESCE(e.entry_kind, 'expense') IN ('expense', 'material_purchase')
      AND e.linked_material_id IS NULL
      AND e.linked_expense_id IS NULL
      AND COALESCE(e.amount, 0) > 0
      AND (p_start_date IS NULL OR e.expense_date >= p_start_date)
      AND (p_end_date IS NULL OR e.expense_date <= p_end_date)

    UNION ALL

    -- Historical Materials
    SELECT
      'materials:' || m.id::text AS id,
      m.site_id,
      s.name AS site_name,
      m.owner_id,
      COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text AS entry_date,
      3::int AS source_priority,
      m.id::text AS source_id,
      m.name AS description,
      'material_legacy'::text AS entry_kind,
      NULLIF(BTRIM(m.supplier), '') AS seller_name,
      m.quantity,
      m.unit,
      m.unit_price AS rate,
      NULLIF(BTRIM(m.remarks), '') AS notes,
      ROUND(GREATEST(0, COALESCE(m.total_cost, COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0))) * 100)::bigint AS amount_paise
    FROM public.materials m
    INNER JOIN active_sites s ON s.id = m.site_id
    WHERE m.owner_id = v_uid
      AND m.deleted_at IS NULL
      AND GREATEST(0, COALESCE(m.total_cost, COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0))) > 0
      AND (p_start_date IS NULL OR COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date) >= p_start_date)
      AND (p_end_date IS NULL OR COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date) <= p_end_date)

    UNION ALL

    -- Daily Labour Wages aggregated per (site_id, work_date)
    SELECT
      'site_labor_daily:' || l.site_id::text || ':' || l.work_date::text AS id,
      l.site_id,
      MIN(s.name) AS site_name,
      MIN(l.owner_id::text)::uuid AS owner_id,
      l.work_date::text AS entry_date,
      4::int AS source_priority,
      MIN(l.id::text) AS source_id,
      'Labour'::text AS description,
      'labour_wages'::text AS entry_kind,
      NULL::text AS seller_name,
      NULL::numeric AS quantity,
      NULL::text AS unit,
      NULL::numeric AS rate,
      NULL::text AS notes,
      SUM(public._compute_labor_record_cost_paise(l))::bigint AS amount_paise
    FROM public.site_labor_daily l
    INNER JOIN active_sites s ON s.id = l.site_id
    WHERE l.owner_id = v_uid
      AND (p_start_date IS NULL OR l.work_date >= p_start_date)
      AND (p_end_date IS NULL OR l.work_date <= p_end_date)
    GROUP BY l.site_id, l.work_date
    HAVING SUM(public._compute_labor_record_cost_paise(l)) > 0
  ),
  filtered AS (
    SELECT c.*
    FROM cost_entries c
    WHERE c.amount_paise > 0
      AND (
        v_escaped_q IS NULL
        OR LOWER(COALESCE(c.description, '')) LIKE v_escaped_q ESCAPE '\'
        OR LOWER(COALESCE(c.seller_name, '')) LIKE v_escaped_q ESCAPE '\'
        OR LOWER(COALESCE(c.site_name, '')) LIKE v_escaped_q ESCAPE '\'
      )
  ),
  totals AS (
    SELECT
      COUNT(*)::bigint AS cnt,
      COALESCE(SUM(f.amount_paise), 0)::bigint AS sum_paise
    FROM filtered f
  ),
  page_plus_one AS (
    SELECT f.*
    FROM filtered f
    WHERE (
      p_cursor_date IS NULL
      OR f.entry_date < p_cursor_date
      OR (f.entry_date = p_cursor_date AND f.source_priority > COALESCE(p_cursor_priority, 0))
      OR (f.entry_date = p_cursor_date AND f.source_priority = COALESCE(p_cursor_priority, 0) AND f.source_id < COALESCE(p_cursor_source_id, ''))
    )
    ORDER BY f.entry_date DESC, f.source_priority ASC, f.source_id DESC
    LIMIT v_limit + 1
  ),
  page_rows AS (
    SELECT * FROM page_plus_one
    LIMIT v_limit
  )
  SELECT
    t.cnt,
    t.sum_paise,
    (SELECT COUNT(*) > v_limit FROM page_plus_one),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pr.id,
        'siteId', pr.site_id,
        'siteName', pr.site_name,
        'ownerId', pr.owner_id,
        'date', pr.entry_date,
        'sourcePriority', pr.source_priority,
        'sourceId', pr.source_id,
        'description', pr.description,
        'entryKind', pr.entry_kind,
        'sellerName', pr.seller_name,
        'quantity', pr.quantity,
        'unit', pr.unit,
        'rate', pr.rate,
        'notes', pr.notes,
        'amount', ROUND(pr.amount_paise::numeric / 100.0, 2)
      ) ORDER BY pr.entry_date DESC, pr.source_priority ASC, pr.source_id DESC)
      FROM page_rows pr
    ), '[]'::jsonb)
  INTO
    v_matching_count,
    v_total_paise,
    v_has_more,
    v_rows
  FROM totals t;

  RETURN jsonb_build_object(
    'entries', v_rows,
    'hasMore', COALESCE(v_has_more, false),
    'matchingCount', COALESCE(v_matching_count, 0),
    'totalAmount', ROUND(v_total_paise::numeric / 100.0, 2)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_reports_ledger_page(uuid, text, date, date, text, integer, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reports_ledger_page(uuid, text, date, date, text, integer, text, integer) TO authenticated;

COMMIT;
