-- ==============================================================================
-- GRN Construction Mobile App - Migration 030
-- Description: Forward-only Settled Attendance Integrity Protection
--   Restores server-side protection on public.site_labor_daily so editing,
--   reducing, moving, or deleting attendance cannot reduce settled work-group
--   wages or total week wages below active recorded salary settlements, while
--   preserving legitimate edits to unsettled work groups in the same week/row.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.protect_settled_site_labor_wages()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_active boolean := false;
  v_week record;
  v_alloc record;
  v_new_group_wages numeric;
  v_total_settled numeric;
  v_total_week_wages numeric;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.weekly_labour_settlements s
    WHERE s.site_id = OLD.site_id
      AND s.deleted_at IS NULL
      AND OLD.work_date BETWEEN s.week_start AND s.week_end
  )
  INTO v_has_active;

  IF NOT v_has_active THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  -- Serialize against concurrent settlement/reversal RPCs on the same site
  PERFORM 1
  FROM public.sites
  WHERE id = OLD.site_id
  FOR UPDATE;

  FOR v_week IN
    SELECT DISTINCT s.week_start, s.week_end
    FROM public.weekly_labour_settlements s
    WHERE s.site_id = OLD.site_id
      AND s.deleted_at IS NULL
      AND OLD.work_date BETWEEN s.week_start AND s.week_end
  LOOP
    -- 1. Check each settled work-group allocation in this week
    FOR v_alloc IN
      SELECT
        a.work_group_key,
        ROUND(COALESCE(SUM(a.paid_amount + a.advances_deducted), 0), 2) AS settled_amount
      FROM public.weekly_labour_settlement_allocations a
      WHERE a.site_id = OLD.site_id
        AND a.week_start = v_week.week_start
        AND a.week_end = v_week.week_end
        AND a.deleted_at IS NULL
        AND a.work_group_key <> 'all'
      GROUP BY a.work_group_key
      HAVING COALESCE(SUM(a.paid_amount + a.advances_deducted), 0) > 0
    LOOP
      v_new_group_wages := public.compute_site_work_group_wages(
        OLD.site_id,
        v_week.week_start,
        v_week.week_end,
        v_alloc.work_group_key
      );

      IF v_new_group_wages + 0.01 < v_alloc.settled_amount THEN
        RAISE EXCEPTION 'SETTLED_ATTENDANCE_PROTECTED: Cannot modify or delete attendance for % (% to %) because wages (%) would fall below settled amount (%). Reverse the settlement first.',
          v_alloc.work_group_key,
          v_week.week_start,
          v_week.week_end,
          v_new_group_wages,
          v_alloc.settled_amount
          USING ERRCODE = '42501';
      END IF;
    END LOOP;

    -- 2. Check overall week total (covers legacy work_group='all' and combined batches)
    SELECT ROUND(COALESCE(SUM(s.net_paid + s.advances_deducted), 0), 2)
    INTO v_total_settled
    FROM public.weekly_labour_settlements s
    WHERE s.site_id = OLD.site_id
      AND s.week_start = v_week.week_start
      AND s.week_end = v_week.week_end
      AND s.deleted_at IS NULL;

    SELECT ROUND(COALESCE(SUM(public._compute_labor_record_cost_paise(l)), 0)::numeric / 100.0, 2)
    INTO v_total_week_wages
    FROM public.site_labor_daily l
    WHERE l.site_id = OLD.site_id
      AND l.work_date BETWEEN v_week.week_start AND v_week.week_end;

    IF v_total_week_wages + 0.01 < v_total_settled THEN
      RAISE EXCEPTION 'SETTLED_ATTENDANCE_PROTECTED: Cannot modify or delete attendance for % to % because total week wages (%) would fall below settled amount (%). Reverse the settlement first.',
        v_week.week_start,
        v_week.week_end,
        v_total_week_wages,
        v_total_settled
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_25_site_labor_daily_protect_settled_wages ON public.site_labor_daily;
CREATE TRIGGER trg_25_site_labor_daily_protect_settled_wages
  AFTER UPDATE OR DELETE ON public.site_labor_daily
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_settled_site_labor_wages();

REVOKE ALL ON FUNCTION public.protect_settled_site_labor_wages() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
