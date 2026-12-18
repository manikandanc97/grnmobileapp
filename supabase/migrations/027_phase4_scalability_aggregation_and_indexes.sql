-- ============================================================================
-- Migration 027 (PREPARED FOR STAGING/ISOLATED VERIFICATION — DO NOT APPLY TO PRODUCTION):
-- Phase 4: Server-Side Labor Aggregation RPC & Composite Query Indexes
-- ============================================================================

BEGIN;

-- 1. Composite indexes matching Phase 4 filtered & keyset-paginated queries
CREATE INDEX IF NOT EXISTS idx_expenses_owner_site_kind_date
  ON public.expenses (owner_id, site_id, entry_kind, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_weekly_settlements_owner_site_week
  ON public.weekly_labour_settlements (owner_id, site_id, week_start DESC, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_materials_owner_purchase_date
  ON public.materials (owner_id, purchase_date DESC, id DESC)
  WHERE deleted_at IS NULL;

-- 2. Server-side Dashboard Labor Summary RPC (SECURITY INVOKER + auth.uid())
-- Replaces transferring all site_labor_daily rows to the client for Dashboard worker-days & today's headcount.
CREATE OR REPLACE FUNCTION public.get_dashboard_labor_summary(
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_today_date date DEFAULT NULL
)
RETURNS TABLE (
  total_worker_days numeric,
  today_active_labor numeric
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := COALESCE(p_today_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Must be signed in.' USING ERRCODE = '42501';
  END IF;

  IF p_start_date IS NOT NULL AND p_end_date IS NOT NULL AND p_start_date > p_end_date THEN
    RAISE EXCEPTION 'INVALID_DATE_RANGE: Start date cannot be after end date.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH active_site_ids AS (
    SELECT s.id
    FROM public.sites s
    WHERE s.owner_id = v_uid
      AND s.deleted_at IS NULL
  ),
  row_counts AS (
    SELECT
      l.work_date,
      (
        GREATEST(0, COALESCE(l.mason_count, 0))
        + GREATEST(0, COALESCE(l.men_helper_count, 0))
        + GREATEST(0, COALESCE(l.women_helper_count, 0))
        + GREATEST(0, COALESCE(l.painter_count, 0))
        + GREATEST(0, COALESCE(l.carpenter_count, 0))
        + GREATEST(0, COALESCE(l.plumber_count, 0))
        + GREATEST(0, COALESCE(l.electrician_count, 0))
        + GREATEST(0, COALESCE(l.bar_bender_count, 0))
        + GREATEST(0, COALESCE(l.welder_count, 0))
        + GREATEST(0, COALESCE(l.flooring_count, 0))
        + COALESCE((
          SELECT SUM(GREATEST(0, COALESCE((elem ->> 'count')::numeric, 0)))
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(l.shift_counts -> '_extra_roles') = 'array'
              THEN l.shift_counts -> '_extra_roles'
              ELSE '[]'::jsonb
            END
          ) AS elem
        ), 0)
        + COALESCE((
          SELECT SUM(GREATEST(0, COALESCE((elem ->> 'count')::numeric, 0)))
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(l.shift_counts -> '_custom_works') = 'array'
              THEN l.shift_counts -> '_custom_works'
              ELSE '[]'::jsonb
            END
          ) AS elem
        ), 0)
        + COALESCE((
          SELECT SUM(GREATEST(0, COALESCE((elem ->> 'count')::numeric, 0)))
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(l.lump_sum_entries) = 'array'
              THEN l.lump_sum_entries
              ELSE '[]'::jsonb
            END
          ) AS elem
        ), 0)
      )::numeric AS worker_count
    FROM public.site_labor_daily l
    INNER JOIN active_site_ids s ON s.id = l.site_id
    WHERE l.owner_id = v_uid
      AND (p_start_date IS NULL OR l.work_date >= p_start_date)
      AND (p_end_date IS NULL OR l.work_date <= p_end_date)
  )
  SELECT
    COALESCE(SUM(rc.worker_count), 0)::numeric AS total_worker_days,
    COALESCE(SUM(CASE WHEN rc.work_date = v_today THEN rc.worker_count ELSE 0 END), 0)::numeric AS today_active_labor
  FROM row_counts rc;
END;
$$;

REVOKE ALL ON FUNCTION public.get_dashboard_labor_summary(date, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_labor_summary(date, date, date) TO authenticated;

COMMIT;
