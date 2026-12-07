-- ==============================================================================
-- Migration 019: Server-Side Financial Aggregation & Composite Index Optimization
-- Prepared locally for Stage 7.3.2. Do NOT apply to production without staging verification.
-- Resolves: DEF-731-002, DEF-731-006, DEF-731-008, DEF-731-009
--
-- PRODUCTION INDEX DEPLOYMENT NOTE (DEF-731-009):
--   For live production databases with active traffic, run
--   `supabase/verification/stage732_concurrent_indexes.sql` (CREATE INDEX CONCURRENTLY)
--   OUTSIDE a transaction block BEFORE applying this migration. The `CREATE INDEX IF NOT EXISTS`
--   statements below will then be instantaneous no-ops inside the migration transaction.
-- ==============================================================================

BEGIN;

-- ============================================================================
-- 1. Composite & Partial Indexes (redundant idx_site_labor_owner_site_date removed)
-- ============================================================================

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

-- Partial index for unread notifications (001/011 already index (user_id, read) and (created_at DESC))
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, created_at DESC, id DESC)
  WHERE read = false;

-- ============================================================================
-- 2. Labor Shift Helper (exact parity with src/lib/laborShifts.ts)
-- ============================================================================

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

-- ============================================================================
-- 3. Server-Side Financial Aggregation RPCs (SECURITY INVOKER + auth.uid())
-- ============================================================================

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
    SELECT
      lr.site_id,
      COALESCE(SUM(lr.row_paise), 0)::bigint AS paise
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

-- ============================================================================
-- 4. Least-Privilege RPC Permissions (DEF-731-008)
-- ============================================================================

REVOKE ALL ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_labor_role_shifts(integer, jsonb, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_site_cash_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_cash_summary(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_site_stock_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_site_stock_summary(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_dashboard_summary(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
