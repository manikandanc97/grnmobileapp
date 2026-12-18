-- ============================================================================
-- Migration 026 (DRAFT FOR APPROVAL — DO NOT APPLY WITHOUT REVIEW):
-- Backward-compatible extended dashboard summary RPC: get_dashboard_summary_v2
-- Preserves public.get_dashboard_summary(date, date) unchanged.
-- Adds:
--   - site_budget
--   - owner_receipts (payment_in + site_cash_transactions INWARD)
--   - recorded_expenses (expense + payment_out + legacy OUTWARD)
--   - labour_advances (labour_advance)
--   - labour_settlements (labour_settlement / actual weekly salary payments)
--   - historical_material_cost (non-deleted materials total)
--   - available_balance (owner_receipts - total_cost)
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_dashboard_summary_v2(
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL
)
RETURNS TABLE (
  site_id uuid,
  site_name text,
  site_status text,
  site_budget numeric,
  owner_receipts numeric,
  recorded_expenses numeric,
  labour_advances numeric,
  labour_settlements numeric,
  material_cost numeric,
  expense_cost numeric,
  labor_cost numeric,
  total_cost numeric,
  available_balance numeric,
  historical_material_cost numeric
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
    SELECT s.id, s.name, s.status, COALESCE(s.budget, 0)::numeric AS budget
    FROM public.sites s
    WHERE s.owner_id = v_uid
      AND s.deleted_at IS NULL
  ),
  expense_cash AS (
    SELECT
      e.site_id,
      COALESCE(SUM(CASE
        WHEN e.entry_kind = 'payment_in'
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS receipt_paise,
      COALESCE(SUM(CASE
        WHEN e.entry_kind IN ('material_purchase', 'supplier_payment')
          AND (e.entry_kind = 'supplier_payment' OR COALESCE(e.payment_status, 'Paid') <> 'Pending')
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS material_paise,
      COALESCE(SUM(CASE
        WHEN e.entry_kind = 'labour_advance'
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS advance_paise,
      COALESCE(SUM(CASE
        WHEN e.entry_kind = 'labour_settlement'
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS settlement_paise,
      COALESCE(SUM(CASE
        WHEN (e.entry_kind IN ('expense', 'payment_out') OR e.entry_kind IS NULL)
          AND (e.entry_kind = 'payment_out' OR COALESCE(e.payment_status, 'Paid') <> 'Pending')
          THEN ROUND(GREATEST(0, COALESCE(e.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS expense_paise
    FROM public.expenses e
    WHERE e.owner_id = v_uid
      AND e.deleted_at IS NULL
      AND e.linked_cash_transaction_id IS NULL
      AND (p_start_date IS NULL OR e.expense_date >= p_start_date)
      AND (p_end_date IS NULL OR e.expense_date <= p_end_date)
    GROUP BY e.site_id
  ),
  legacy_cash AS (
    SELECT
      c.site_id,
      COALESCE(SUM(CASE
        WHEN c.transaction_type = 'INWARD'
          THEN ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS inward_paise,
      COALESCE(SUM(CASE
        WHEN c.transaction_type = 'OUTWARD'
          THEN ROUND(GREATEST(0, COALESCE(c.amount, 0)) * 100)::bigint
        ELSE 0
      END), 0)::bigint AS outward_paise
    FROM public.site_cash_transactions c
    WHERE c.owner_id = v_uid
      AND (p_start_date IS NULL OR c.transaction_date >= p_start_date)
      AND (p_end_date IS NULL OR c.transaction_date <= p_end_date)
    GROUP BY c.site_id
  ),
  historical_materials AS (
    SELECT
      m.site_id,
      COALESCE(SUM(ROUND(GREATEST(0, COALESCE(m.total_cost, COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0))) * 100)::bigint), 0)::bigint AS hist_mat_paise
    FROM public.materials m
    WHERE m.owner_id = v_uid
      AND m.deleted_at IS NULL
      AND (
        p_start_date IS NULL
        OR COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date) >= p_start_date
      )
      AND (
        p_end_date IS NULL
        OR COALESCE(m.purchase_date, (m.created_at AT TIME ZONE 'Asia/Kolkata')::date) <= p_end_date
      )
    GROUP BY m.site_id
  ),
  site_totals AS (
    SELECT
      s.id AS site_id,
      s.name AS site_name,
      s.status AS site_status,
      s.budget AS site_budget,
      (COALESCE(ec.receipt_paise, 0) + COALESCE(lc.inward_paise, 0))::bigint AS receipt_paise,
      (COALESCE(ec.expense_paise, 0) + COALESCE(lc.outward_paise, 0))::bigint AS expense_paise,
      COALESCE(ec.advance_paise, 0)::bigint AS advance_paise,
      COALESCE(ec.settlement_paise, 0)::bigint AS settlement_paise,
      COALESCE(ec.material_paise, 0)::bigint AS material_paise,
      (COALESCE(ec.advance_paise, 0) + COALESCE(ec.settlement_paise, 0))::bigint AS labor_paise,
      COALESCE(hm.hist_mat_paise, 0)::bigint AS hist_mat_paise
    FROM active_sites s
    LEFT JOIN expense_cash ec ON ec.site_id = s.id
    LEFT JOIN legacy_cash lc ON lc.site_id = s.id
    LEFT JOIN historical_materials hm ON hm.site_id = s.id
  )
  SELECT
    st.site_id,
    st.site_name,
    st.site_status,
    ROUND(st.site_budget, 2) AS site_budget,
    ROUND(st.receipt_paise::numeric / 100.0, 2) AS owner_receipts,
    ROUND(st.expense_paise::numeric / 100.0, 2) AS recorded_expenses,
    ROUND(st.advance_paise::numeric / 100.0, 2) AS labour_advances,
    ROUND(st.settlement_paise::numeric / 100.0, 2) AS labour_settlements,
    ROUND(st.material_paise::numeric / 100.0, 2) AS material_cost,
    ROUND(st.expense_paise::numeric / 100.0, 2) AS expense_cost,
    ROUND(st.labor_paise::numeric / 100.0, 2) AS labor_cost,
    ROUND((st.material_paise + st.expense_paise + st.labor_paise)::numeric / 100.0, 2) AS total_cost,
    ROUND((st.receipt_paise - (st.material_paise + st.expense_paise + st.labor_paise))::numeric / 100.0, 2) AS available_balance,
    ROUND(st.hist_mat_paise::numeric / 100.0, 2) AS historical_material_cost
  FROM site_totals st;
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_summary_v2(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary_v2(date, date) TO authenticated;

COMMIT;
