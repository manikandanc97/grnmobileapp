-- Migration 019: Server-Side Financial Aggregation & Composite Index Optimization
-- Prepared locally for Batch 5. Do NOT apply to production without staging verification.

-- ============================================================================
-- 1. Composite & Partial Indexes (scoped to active records & pagination keys)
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

CREATE INDEX IF NOT EXISTS idx_expenses_owner_site_active_date
  ON public.expenses (owner_id, site_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_owner_active_date
  ON public.expenses (owner_id, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_site_cash_owner_site_date
  ON public.site_cash_transactions (owner_id, site_id, transaction_date DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_site_labor_owner_site_date
  ON public.site_labor_daily (owner_id, site_id, work_date DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_created
  ON public.notifications (user_id, read, created_at DESC, id DESC);

-- ============================================================================
-- 2. Server-Side Financial Aggregation RPCs (SECURITY INVOKER + auth.uid())
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_site_cash_summary(p_site_id uuid)
RETURNS TABLE (
  total_inward numeric,
  total_outward numeric,
  cash_on_hand numeric
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    ROUND(COALESCE(SUM(CASE WHEN t.transaction_type = 'INWARD' THEN t.amount ELSE 0 END), 0), 2) AS total_inward,
    ROUND(COALESCE(SUM(CASE WHEN t.transaction_type = 'OUTWARD' THEN t.amount ELSE 0 END), 0), 2) AS total_outward,
    ROUND(
      COALESCE(SUM(CASE WHEN t.transaction_type = 'INWARD' THEN t.amount WHEN t.transaction_type = 'OUTWARD' THEN -t.amount ELSE 0 END), 0),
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
SET search_path = public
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
      COALESCE(SUM(COALESCE(m.quantity, 0)), 0) AS purchased_qty,
      COALESCE(SUM(COALESCE(m.used, 0)), 0) AS legacy_used_qty,
      ROUND(
        COALESCE(
          SUM(
            CASE
              WHEN m.total_cost IS NOT NULL THEN ROUND(m.total_cost, 2)
              ELSE ROUND(COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0), 2)
            END
          ),
          0
        ),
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
      COALESCE(SUM(CASE WHEN mv.movement_type = 'USAGE' THEN mv.quantity ELSE 0 END), 0) AS mv_used,
      COALESCE(SUM(CASE WHEN mv.movement_type IN ('RETURN', 'ADJUSTMENT') THEN mv.quantity ELSE 0 END), 0) AS mv_added
    FROM public.material_movements mv
    JOIN public.sites s ON s.id = mv.site_id AND s.owner_id = v_uid AND s.deleted_at IS NULL
    WHERE mv.owner_id = v_uid
      AND (p_site_id IS NULL OR mv.site_id = p_site_id)
    GROUP BY mv.site_id, lower(trim(mv.material_name)), lower(trim(mv.unit))
  )
  SELECT
    ma.site_id,
    ma.display_name AS material_name,
    ma.display_unit AS unit,
    ma.purchased_qty AS total_purchased,
    (ma.legacy_used_qty + COALESCE(mv.mv_used, 0)) AS total_used,
    (ma.purchased_qty + COALESCE(mv.mv_added, 0) - ma.legacy_used_qty - COALESCE(mv.mv_used, 0)) AS available_quantity,
    ma.purchase_cost AS total_purchase_cost
  FROM mat_agg ma
  LEFT JOIN mv_agg mv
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
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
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
      ROUND(
        COALESCE(
          SUM(
            CASE
              WHEN m.total_cost IS NOT NULL THEN ROUND(m.total_cost, 2)
              ELSE ROUND(COALESCE(m.quantity, 0) * COALESCE(m.unit_price, 0), 2)
            END
          ),
          0
        ),
        2
      ) AS cost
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
      ROUND(COALESCE(SUM(COALESCE(e.amount, 0)), 0), 2) AS cost
    FROM public.expenses e
    WHERE e.owner_id = v_uid
      AND e.deleted_at IS NULL
      AND (p_start_date IS NULL OR e.expense_date >= p_start_date)
      AND (p_end_date IS NULL OR e.expense_date <= p_end_date)
    GROUP BY e.site_id
  ),
  lab_totals AS (
    SELECT
      l.site_id,
      ROUND(
        COALESCE(
          SUM(
            COALESCE(l.mason_count, 0) * COALESCE(l.mason_rate, 0)
            + COALESCE(l.men_helper_count, 0) * COALESCE(l.men_helper_rate, 0)
            + COALESCE(l.women_helper_count, 0) * COALESCE(l.women_helper_rate, 0)
            + COALESCE(l.painter_count, 0) * COALESCE(l.painter_rate, 0)
            + COALESCE(l.carpenter_count, 0) * COALESCE(l.carpenter_rate, 0)
            + COALESCE(l.plumber_count, 0) * COALESCE(l.plumber_rate, 0)
            + COALESCE(l.electrician_count, 0) * COALESCE(l.electrician_rate, 0)
            + COALESCE(l.bar_bender_count, 0) * COALESCE(l.bar_bender_rate, 0)
            + COALESCE(l.welder_count, 0) * COALESCE(l.welder_rate, 0)
            + COALESCE(l.flooring_count, 0) * COALESCE(l.flooring_rate, 0)
          ),
          0
        ),
        2
      ) AS cost
    FROM public.site_labor_daily l
    WHERE l.owner_id = v_uid
      AND (p_start_date IS NULL OR l.work_date >= p_start_date)
      AND (p_end_date IS NULL OR l.work_date <= p_end_date)
    GROUP BY l.site_id
  )
  SELECT
    s.id AS site_id,
    s.name AS site_name,
    s.status AS site_status,
    COALESCE(mt.cost, 0) AS material_cost,
    COALESCE(et.cost, 0) AS expense_cost,
    COALESCE(lt.cost, 0) AS labor_cost,
    ROUND(COALESCE(mt.cost, 0) + COALESCE(et.cost, 0) + COALESCE(lt.cost, 0), 2) AS total_cost
  FROM active_sites s
  LEFT JOIN mat_totals mt ON mt.site_id = s.id
  LEFT JOIN exp_totals et ON et.site_id = s.id
  LEFT JOIN lab_totals lt ON lt.site_id = s.id;
END;
$$;
