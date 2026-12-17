-- ==============================================================================
-- GRN Construction Mobile App - Migration 023
-- Description: Phase 11 Site-specific Weekly Labour Salary (additive)
--   1. Adds public.site_salary_settings for per-site weekly salary cycle
--      configuration (sunday_saturday, monday_saturday, custom) with owner/site
--      isolation and RLS.
--   2. Adds public.weekly_labour_settlements for immutable settlement snapshots,
--      advance deduction tracking, duplicate prevention, and idempotency.
--   3. Adds atomic, idempotent RPC public.record_weekly_labour_settlement(...)
--      that writes both the expenses (entry_kind = 'labour_settlement') row
--      (when net_paid > 0) and the settlement snapshot in one transaction.
--   4. Adds trigger trg_25_site_labor_daily_protect_settled to prevent edits to
--      daily attendance dates already covered by a full-week settlement.
--   5. Preserves all existing records, tables, and RLS policies.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Per-site weekly salary settings
CREATE TABLE IF NOT EXISTS public.site_salary_settings (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  week_preset text NOT NULL,
  start_weekday smallint NOT NULL,
  end_weekday smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_salary_settings_preset_check CHECK (
    week_preset IN ('sunday_saturday', 'monday_saturday', 'custom')
  ),
  CONSTRAINT site_salary_settings_weekday_range_check CHECK (
    start_weekday BETWEEN 0 AND 6
    AND end_weekday BETWEEN 0 AND 6
  ),
  CONSTRAINT site_salary_settings_preset_consistency_check CHECK (
    (week_preset = 'sunday_saturday' AND start_weekday = 0 AND end_weekday = 6)
    OR (week_preset = 'monday_saturday' AND start_weekday = 1 AND end_weekday = 6)
    OR (week_preset = 'custom')
  )
);

CREATE INDEX IF NOT EXISTS idx_site_salary_settings_owner_id
  ON public.site_salary_settings(owner_id);

ALTER TABLE public.site_salary_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS site_salary_settings_select_own ON public.site_salary_settings;
CREATE POLICY site_salary_settings_select_own ON public.site_salary_settings
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_salary_settings.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS site_salary_settings_insert_own ON public.site_salary_settings;
CREATE POLICY site_salary_settings_insert_own ON public.site_salary_settings
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_salary_settings.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS site_salary_settings_update_own ON public.site_salary_settings;
CREATE POLICY site_salary_settings_update_own ON public.site_salary_settings
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = owner_id)
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = site_salary_settings.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS site_salary_settings_delete_own ON public.site_salary_settings;
CREATE POLICY site_salary_settings_delete_own ON public.site_salary_settings
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = owner_id);

DROP TRIGGER IF EXISTS trg_40_site_salary_settings_updated_at ON public.site_salary_settings;
CREATE TRIGGER trg_40_site_salary_settings_updated_at
  BEFORE UPDATE ON public.site_salary_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Weekly labour settlements (immutable historical snapshots)
CREATE TABLE IF NOT EXISTS public.weekly_labour_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  week_end date NOT NULL,
  week_preset text NOT NULL,
  start_weekday smallint NOT NULL,
  end_weekday smallint NOT NULL,
  work_group text NOT NULL DEFAULT 'all',
  gross_wages numeric NOT NULL,
  advances_deducted numeric NOT NULL DEFAULT 0,
  net_paid numeric NOT NULL DEFAULT 0,
  excess_advance numeric NOT NULL DEFAULT 0,
  settlement_date date NOT NULL,
  payment_method text NOT NULL DEFAULT 'Cash',
  notes text NULL,
  expense_id uuid NULL REFERENCES public.expenses(id) ON DELETE SET NULL,
  advance_deductions jsonb NOT NULL DEFAULT '[]'::jsonb,
  work_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  daily_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL,
  CONSTRAINT weekly_labour_settlements_dates_check CHECK (week_end >= week_start),
  CONSTRAINT weekly_labour_settlements_preset_check CHECK (
    week_preset IN ('sunday_saturday', 'monday_saturday', 'custom')
  ),
  CONSTRAINT weekly_labour_settlements_weekday_range_check CHECK (
    start_weekday BETWEEN 0 AND 6
    AND end_weekday BETWEEN 0 AND 6
  ),
  CONSTRAINT weekly_labour_settlements_work_group_check CHECK (
    char_length(btrim(work_group)) BETWEEN 1 AND 80
  ),
  CONSTRAINT weekly_labour_settlements_amounts_check CHECK (
    gross_wages >= 0
    AND advances_deducted >= 0
    AND net_paid >= 0
    AND excess_advance >= 0
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_weekly_settlement_active
  ON public.weekly_labour_settlements(site_id, week_start, week_end, work_group)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_weekly_settlement_idempotency
  ON public.weekly_labour_settlements(owner_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_weekly_settlement_site_dates
  ON public.weekly_labour_settlements(site_id, week_start DESC, week_end DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_weekly_settlement_owner_id
  ON public.weekly_labour_settlements(owner_id)
  WHERE deleted_at IS NULL;

ALTER TABLE public.weekly_labour_settlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS weekly_labour_settlements_select_own ON public.weekly_labour_settlements;
CREATE POLICY weekly_labour_settlements_select_own ON public.weekly_labour_settlements
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weekly_labour_settlements.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS weekly_labour_settlements_insert_own ON public.weekly_labour_settlements;
CREATE POLICY weekly_labour_settlements_insert_own ON public.weekly_labour_settlements
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weekly_labour_settlements.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS weekly_labour_settlements_update_own ON public.weekly_labour_settlements;
CREATE POLICY weekly_labour_settlements_update_own ON public.weekly_labour_settlements
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = owner_id)
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weekly_labour_settlements.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS weekly_labour_settlements_delete_own ON public.weekly_labour_settlements;
CREATE POLICY weekly_labour_settlements_delete_own ON public.weekly_labour_settlements
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = owner_id);

DROP TRIGGER IF EXISTS trg_40_weekly_labour_settlements_updated_at ON public.weekly_labour_settlements;
CREATE TRIGGER trg_40_weekly_labour_settlements_updated_at
  BEFORE UPDATE ON public.weekly_labour_settlements
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Protect settled attendance dates against inconsistent edits
CREATE OR REPLACE FUNCTION public.protect_settled_site_labor_daily()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_site_id uuid := COALESCE(NEW.site_id, OLD.site_id);
  v_work_date date := COALESCE(NEW.work_date, OLD.work_date);
  v_locked boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.weekly_labour_settlements s
    WHERE s.site_id = v_site_id
      AND s.deleted_at IS NULL
      AND s.work_group = 'all'
      AND v_work_date BETWEEN s.week_start AND s.week_end
  )
  INTO v_locked;

  IF v_locked THEN
    RAISE EXCEPTION 'SETTLED_WEEK_LOCKED: Attendance for % is locked because weekly salary has already been settled.', v_work_date;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_25_site_labor_daily_protect_settled ON public.site_labor_daily;
CREATE TRIGGER trg_25_site_labor_daily_protect_settled
  BEFORE INSERT OR UPDATE OR DELETE ON public.site_labor_daily
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_settled_site_labor_daily();

-- 4. Atomic, idempotent weekly labour settlement RPC
CREATE OR REPLACE FUNCTION public.record_weekly_labour_settlement(
  p_settlement_id uuid,
  p_expense_id uuid,
  p_site_id uuid,
  p_week_start date,
  p_week_end date,
  p_week_preset text,
  p_start_weekday smallint,
  p_end_weekday smallint,
  p_work_group text,
  p_gross_wages numeric,
  p_advances_deducted numeric,
  p_net_paid numeric,
  p_excess_advance numeric,
  p_settlement_date date,
  p_payment_method text,
  p_notes text,
  p_advance_deductions jsonb,
  p_work_breakdown jsonb,
  p_daily_snapshot jsonb,
  p_idempotency_key text
)
RETURNS public.weekly_labour_settlements
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_site_owner uuid;
  v_site_deleted timestamptz;
  v_existing public.weekly_labour_settlements;
  v_inserted public.weekly_labour_settlements;
  v_work_group text := COALESCE(NULLIF(btrim(p_work_group), ''), 'all');
  v_expense_id uuid := NULL;
  v_title text;
  v_gross_wages numeric;
  v_advances_deducted numeric;
  v_net_paid numeric;
  v_excess_advance numeric;
  v_deductions jsonb := COALESCE(p_advance_deductions, '[]'::jsonb);
  v_deduction_item jsonb;
  v_adv_expense_id uuid;
  v_adv_deducted numeric;
  v_adv_sum numeric := 0;
  v_adv_amount numeric;
  v_adv_owner uuid;
  v_adv_site uuid;
  v_adv_kind text;
  v_adv_date date;
  v_adv_deleted timestamptz;
  v_prior_deducted numeric;
  v_seen_expense_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required.';
  END IF;

  IF p_week_start IS NULL OR p_week_end IS NULL OR p_settlement_date IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_DATES: week_start, week_end, and settlement_date are required.';
  END IF;

  IF p_week_end < p_week_start THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_DATES: week_end cannot be before week_start.';
  END IF;

  IF p_gross_wages IS NULL OR p_advances_deducted IS NULL OR p_net_paid IS NULL OR p_excess_advance IS NULL THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNTS: Financial amounts are required.';
  END IF;

  v_gross_wages := ROUND(p_gross_wages, 2);
  v_advances_deducted := ROUND(p_advances_deducted, 2);
  v_net_paid := ROUND(p_net_paid, 2);
  v_excess_advance := ROUND(p_excess_advance, 2);

  IF v_gross_wages < 0 OR v_advances_deducted < 0 OR v_net_paid < 0 OR v_excess_advance < 0 THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNTS: Financial amounts cannot be negative.';
  END IF;

  IF v_advances_deducted > v_gross_wages THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNTS: advances_deducted (%) cannot exceed gross_wages (%).',
      v_advances_deducted, v_gross_wages;
  END IF;

  IF ABS(v_net_paid - ROUND(v_gross_wages - v_advances_deducted, 2)) > 0.01 THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNTS: net_paid (%) must equal gross_wages (%) minus advances_deducted (%).',
      v_net_paid, v_gross_wages, v_advances_deducted;
  END IF;

  IF jsonb_typeof(v_deductions) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: advance_deductions must be a JSON array.';
  END IF;

  -- Lock site row FOR UPDATE to serialize concurrent settlements and advance allocations per site
  SELECT owner_id, deleted_at
  INTO v_site_owner, v_site_deleted
  FROM public.sites
  WHERE id = p_site_id
  FOR UPDATE;

  IF v_site_owner IS NULL OR v_site_deleted IS NOT NULL OR v_site_owner <> v_uid THEN
    RAISE EXCEPTION 'OWNERSHIP_VERIFICATION_FAILED: Site not found or access denied.';
  END IF;

  -- Idempotency check
  SELECT *
  INTO v_existing
  FROM public.weekly_labour_settlements
  WHERE owner_id = v_uid
    AND idempotency_key = p_idempotency_key
    AND deleted_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    RETURN v_existing;
  END IF;

  -- Duplicate / overlapping settlement check for the same site and period
  IF EXISTS (
    SELECT 1
    FROM public.weekly_labour_settlements s
    WHERE s.site_id = p_site_id
      AND s.week_start <= p_week_end
      AND s.week_end >= p_week_start
      AND s.deleted_at IS NULL
      AND (
        v_work_group = 'all'
        OR s.work_group = 'all'
        OR s.work_group = v_work_group
      )
  ) THEN
    RAISE EXCEPTION 'DUPLICATE_SETTLEMENT: Weekly salary for this site and period has already been settled.';
  END IF;

  -- Server-side validation of advance allocations against owned, active labour_advance expenses
  FOR v_deduction_item IN SELECT value FROM jsonb_array_elements(v_deductions)
  LOOP
    IF jsonb_typeof(v_deduction_item) <> 'object'
       OR NULLIF(btrim(COALESCE(v_deduction_item->>'expenseId', '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(v_deduction_item->>'deductedAmount', '')), '') IS NULL THEN
      RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: Each advance deduction requires expenseId and deductedAmount.';
    END IF;

    BEGIN
      v_adv_expense_id := (v_deduction_item->>'expenseId')::uuid;
      v_adv_deducted := ROUND((v_deduction_item->>'deductedAmount')::numeric, 2);
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: Malformed expenseId or deductedAmount.';
    END;

    IF v_adv_deducted <= 0 THEN
      RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: deductedAmount must be greater than zero.';
    END IF;

    IF v_adv_expense_id = ANY(v_seen_expense_ids) THEN
      RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: Duplicate expenseId % in advance_deductions.', v_adv_expense_id;
    END IF;
    v_seen_expense_ids := array_append(v_seen_expense_ids, v_adv_expense_id);

    SELECT owner_id, site_id, entry_kind, expense_date, deleted_at, ROUND(amount, 2)
    INTO v_adv_owner, v_adv_site, v_adv_kind, v_adv_date, v_adv_deleted, v_adv_amount
    FROM public.expenses
    WHERE id = v_adv_expense_id
    FOR SHARE;

    IF v_adv_owner IS NULL
       OR v_adv_deleted IS NOT NULL
       OR v_adv_owner <> v_uid
       OR v_adv_site <> p_site_id
       OR v_adv_kind <> 'labour_advance' THEN
      RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: Advance expense % not found or not eligible for this site.', v_adv_expense_id;
    END IF;

    IF v_adv_date > p_week_end THEN
      RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: Advance expense % dated % is after week_end %.',
        v_adv_expense_id, v_adv_date, p_week_end;
    END IF;

    SELECT COALESCE(SUM(ROUND((elem->>'deductedAmount')::numeric, 2)), 0)
    INTO v_prior_deducted
    FROM public.weekly_labour_settlements s,
         LATERAL jsonb_array_elements(s.advance_deductions) AS elem
    WHERE s.site_id = p_site_id
      AND s.deleted_at IS NULL
      AND elem->>'expenseId' = v_adv_expense_id::text;

    IF v_prior_deducted + v_adv_deducted > v_adv_amount + 0.01 THEN
      RAISE EXCEPTION 'ADVANCE_OVER_ALLOCATION: Advance % has only % available (requested %).',
        v_adv_expense_id, GREATEST(0, v_adv_amount - v_prior_deducted), v_adv_deducted;
    END IF;

    v_adv_sum := v_adv_sum + v_adv_deducted;
  END LOOP;

  IF ABS(v_adv_sum - v_advances_deducted) > 0.01 THEN
    RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: Sum of advance_deductions (%) must equal advances_deducted (%).',
      v_adv_sum, v_advances_deducted;
  END IF;

  -- Create unified Site Accounts labour_settlement entry only when net_paid > 0
  IF v_net_paid > 0 THEN
    v_expense_id := COALESCE(p_expense_id, gen_random_uuid());
    v_title := CASE
      WHEN v_work_group = 'all' THEN
        format('Weekly Labour Settlement (%s to %s)', p_week_start, p_week_end)
      ELSE
        format('Weekly Labour Settlement - %s (%s to %s)', v_work_group, p_week_start, p_week_end)
    END;

    INSERT INTO public.expenses (
      id,
      owner_id,
      site_id,
      title,
      amount,
      category,
      expense_date,
      vendor,
      payment_method,
      payment_status,
      notes,
      entry_kind,
      entry_mode
    )
    VALUES (
      v_expense_id,
      v_uid,
      p_site_id,
      v_title,
      v_net_paid,
      'Labor',
      p_settlement_date,
      CASE WHEN v_work_group = 'all' THEN 'Weekly Labour' ELSE v_work_group END,
      COALESCE(NULLIF(btrim(p_payment_method), ''), 'Cash'),
      'Paid',
      NULLIF(btrim(COALESCE(p_notes, '')), ''),
      'labour_settlement',
      'lump_sum'
    );
  END IF;

  INSERT INTO public.weekly_labour_settlements (
    id,
    owner_id,
    site_id,
    week_start,
    week_end,
    week_preset,
    start_weekday,
    end_weekday,
    work_group,
    gross_wages,
    advances_deducted,
    net_paid,
    excess_advance,
    settlement_date,
    payment_method,
    notes,
    expense_id,
    advance_deductions,
    work_breakdown,
    daily_snapshot,
    idempotency_key
  )
  VALUES (
    COALESCE(p_settlement_id, gen_random_uuid()),
    v_uid,
    p_site_id,
    p_week_start,
    p_week_end,
    p_week_preset,
    p_start_weekday,
    p_end_weekday,
    v_work_group,
    v_gross_wages,
    v_advances_deducted,
    v_net_paid,
    v_excess_advance,
    p_settlement_date,
    COALESCE(NULLIF(btrim(p_payment_method), ''), 'Cash'),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    v_expense_id,
    v_deductions,
    COALESCE(p_work_breakdown, '[]'::jsonb),
    COALESCE(p_daily_snapshot, '[]'::jsonb),
    p_idempotency_key
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON TABLE public.site_salary_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_salary_settings TO authenticated;

REVOKE ALL ON TABLE public.weekly_labour_settlements FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.weekly_labour_settlements TO authenticated;

REVOKE ALL ON FUNCTION public.record_weekly_labour_settlement(
  uuid, uuid, uuid, date, date, text, smallint, smallint, text,
  numeric, numeric, numeric, numeric, date, text, text,
  jsonb, jsonb, jsonb, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.record_weekly_labour_settlement(
  uuid, uuid, uuid, date, date, text, smallint, smallint, text,
  numeric, numeric, numeric, numeric, date, text, text,
  jsonb, jsonb, jsonb, text
) TO authenticated;

COMMIT;
