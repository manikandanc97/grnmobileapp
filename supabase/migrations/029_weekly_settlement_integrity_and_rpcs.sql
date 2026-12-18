-- ==============================================================================
-- GRN Construction Mobile App - Migration 029
-- Description: Forward-only Weekly Salary RPC & Settlement Integrity Hardening
--   1. Idempotently ensures public.weekly_labour_settlement_allocations,
--      indexes, RLS policies, and backfill from active settlements (from 025).
--   2. Idempotently drops uq_weekly_settlement_active and
--      trg_25_site_labor_daily_protect_settled (from 025).
--   3. Deploys public.compute_site_work_group_wages(...),
--      public.record_weekly_labour_settlement(...),
--      public.reverse_weekly_labour_settlement(...), and
--      public.correct_weekly_labour_settlement(...) with explicit
--      REVOKE/GRANT EXECUTE to authenticated only.
--   4. Adds transaction-scoped RPC guard triggers so direct table mutations
--      on weekly_labour_settlements, weekly_labour_settlement_allocations,
--      and linked labour_settlement / allocated labour_advance expenses
--      cannot bypass atomic settlement invariants.
--   5. Preserves get_dashboard_summary_v2 (026) and earlier migrations.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Normalized per-work-group allocations within a weekly salary payment batch
CREATE TABLE IF NOT EXISTS public.weekly_labour_settlement_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES public.weekly_labour_settlements(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  week_end date NOT NULL,
  work_group_key text NOT NULL,
  work_group_label text NOT NULL,
  gross_wages numeric NOT NULL DEFAULT 0,
  advances_deducted numeric NOT NULL DEFAULT 0,
  paid_amount numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL,
  CONSTRAINT weekly_labour_allocations_dates_check CHECK (week_end >= week_start),
  CONSTRAINT weekly_labour_allocations_key_check CHECK (char_length(btrim(work_group_key)) BETWEEN 1 AND 80),
  CONSTRAINT weekly_labour_allocations_label_check CHECK (char_length(btrim(work_group_label)) BETWEEN 1 AND 120),
  CONSTRAINT weekly_labour_allocations_amounts_check CHECK (
    gross_wages >= 0
    AND advances_deducted >= 0
    AND paid_amount >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_weekly_allocations_settlement_id
  ON public.weekly_labour_settlement_allocations(settlement_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_weekly_allocations_site_week_group
  ON public.weekly_labour_settlement_allocations(site_id, week_start, week_end, work_group_key)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_weekly_allocations_owner_id
  ON public.weekly_labour_settlement_allocations(owner_id)
  WHERE deleted_at IS NULL;

ALTER TABLE public.weekly_labour_settlement_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS weekly_labour_allocations_select_own ON public.weekly_labour_settlement_allocations;
CREATE POLICY weekly_labour_allocations_select_own ON public.weekly_labour_settlement_allocations
  FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weekly_labour_settlement_allocations.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS weekly_labour_allocations_insert_own ON public.weekly_labour_settlement_allocations;
CREATE POLICY weekly_labour_allocations_insert_own ON public.weekly_labour_settlement_allocations
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weekly_labour_settlement_allocations.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS weekly_labour_allocations_update_own ON public.weekly_labour_settlement_allocations;
CREATE POLICY weekly_labour_allocations_update_own ON public.weekly_labour_settlement_allocations
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = owner_id)
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id = weekly_labour_settlement_allocations.site_id
        AND s.owner_id = (SELECT auth.uid())
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS weekly_labour_allocations_delete_own ON public.weekly_labour_settlement_allocations;
CREATE POLICY weekly_labour_allocations_delete_own ON public.weekly_labour_settlement_allocations
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = owner_id);

DROP TRIGGER IF EXISTS trg_40_weekly_labour_allocations_updated_at ON public.weekly_labour_settlement_allocations;
CREATE TRIGGER trg_40_weekly_labour_allocations_updated_at
  BEFORE UPDATE ON public.weekly_labour_settlement_allocations
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Backfill allocations from existing active settlements (idempotent)
INSERT INTO public.weekly_labour_settlement_allocations (
  settlement_id,
  owner_id,
  site_id,
  week_start,
  week_end,
  work_group_key,
  work_group_label,
  gross_wages,
  advances_deducted,
  paid_amount,
  created_at,
  updated_at
)
SELECT
  s.id,
  s.owner_id,
  s.site_id,
  s.week_start,
  s.week_end,
  COALESCE(NULLIF(btrim(elem->>'key'), ''), s.work_group),
  COALESCE(NULLIF(btrim(elem->>'label'), ''), NULLIF(btrim(elem->>'key'), ''), s.work_group),
  GREATEST(0, COALESCE(NULLIF(elem->>'grossWages', '')::numeric, NULLIF(elem->>'amount', '')::numeric, 0)),
  GREATEST(0, COALESCE(NULLIF(elem->>'advancesDeducted', '')::numeric, 0)),
  GREATEST(0, COALESCE(NULLIF(elem->>'salaryPayment', '')::numeric, NULLIF(elem->>'netPaid', '')::numeric, NULLIF(elem->>'amount', '')::numeric, 0)),
  s.created_at,
  s.updated_at
FROM public.weekly_labour_settlements s
CROSS JOIN LATERAL jsonb_array_elements(
  CASE
    WHEN jsonb_typeof(s.work_breakdown) = 'array' AND jsonb_array_length(s.work_breakdown) > 0
      THEN s.work_breakdown
    ELSE jsonb_build_array(
      jsonb_build_object(
        'key', s.work_group,
        'label', s.work_group,
        'grossWages', s.gross_wages,
        'advancesDeducted', s.advances_deducted,
        'salaryPayment', s.net_paid
      )
    )
  END
) AS elem
WHERE s.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.weekly_labour_settlement_allocations a
    WHERE a.settlement_id = s.id
      AND a.deleted_at IS NULL
  );

-- 3. Allow multiple payment batches per site/week and attendance edits after partial/group payment
DROP INDEX IF EXISTS public.uq_weekly_settlement_active;
DROP TRIGGER IF EXISTS trg_25_site_labor_daily_protect_settled ON public.site_labor_daily;

-- 4. Server-side work-group gross wage calculation helper (called by record_weekly_labour_settlement)
CREATE OR REPLACE FUNCTION public.compute_site_work_group_wages(
  p_site_id uuid,
  p_week_start date,
  p_week_end date,
  p_work_group_key text
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH rows_in_week AS (
    SELECT l.*
    FROM public.site_labor_daily l
    WHERE l.site_id = p_site_id
      AND l.work_date BETWEEN p_week_start AND p_week_end
  ),
  per_row AS (
    SELECT
      CASE
        WHEN p_work_group_key = 'masonry' THEN
          public.compute_labor_role_shifts(l.mason_count, l.shift_counts, 'mason') * GREATEST(0, COALESCE(l.mason_rate, 0))
          + public.compute_labor_role_shifts(l.men_helper_count, l.shift_counts, 'men_helper') * GREATEST(0, COALESCE(l.men_helper_rate, 0))
          + public.compute_labor_role_shifts(l.women_helper_count, l.shift_counts, 'women_helper') * GREATEST(0, COALESCE(l.women_helper_rate, 0))
        WHEN p_work_group_key = 'painting' THEN
          public.compute_labor_role_shifts(l.painter_count, l.shift_counts, 'painter') * GREATEST(0, COALESCE(l.painter_rate, 0))
          + (
            WITH ph AS (
              SELECT l.lump_sum_entries -> '_extra_roles' -> 'painter_helper' AS obj
            )
            SELECT
              (
                GREATEST(0::numeric, COALESCE(NULLIF(ph.obj ->> 'count', '')::numeric, 0) - (
                  GREATEST(0::numeric, COALESCE(NULLIF(ph.obj -> 'shifts' ->> '0.5', '')::numeric, 0))
                  + GREATEST(0::numeric, COALESCE(NULLIF(ph.obj -> 'shifts' ->> '1.5', '')::numeric, 0))
                  + GREATEST(0::numeric, COALESCE(NULLIF(ph.obj -> 'shifts' ->> '2', '')::numeric, 0))
                ))
                + GREATEST(0::numeric, COALESCE(NULLIF(ph.obj -> 'shifts' ->> '0.5', '')::numeric, 0)) * 0.5
                + GREATEST(0::numeric, COALESCE(NULLIF(ph.obj -> 'shifts' ->> '1.5', '')::numeric, 0)) * 1.5
                + GREATEST(0::numeric, COALESCE(NULLIF(ph.obj -> 'shifts' ->> '2', '')::numeric, 0)) * 2.0
              ) * GREATEST(0::numeric, COALESCE(NULLIF(ph.obj ->> 'rate', '')::numeric, 0))
            FROM ph
          )
        WHEN p_work_group_key = 'electrical' THEN
          CASE
            WHEN COALESCE((l.lump_sum_entries -> 'electrical' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'electrical' ->> 'amount', '')::numeric, 0))
            ELSE public.compute_labor_role_shifts(l.electrician_count, l.shift_counts, 'electrician') * GREATEST(0, COALESCE(l.electrician_rate, 0))
          END
        WHEN p_work_group_key = 'plumbing' THEN
          CASE
            WHEN COALESCE((l.lump_sum_entries -> 'plumbing' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'plumbing' ->> 'amount', '')::numeric, 0))
            ELSE public.compute_labor_role_shifts(l.plumber_count, l.shift_counts, 'plumber') * GREATEST(0, COALESCE(l.plumber_rate, 0))
          END
        WHEN p_work_group_key = 'carpenter' THEN
          CASE
            WHEN COALESCE((l.lump_sum_entries -> 'carpenter' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'carpenter' ->> 'amount', '')::numeric, 0))
            ELSE public.compute_labor_role_shifts(l.carpenter_count, l.shift_counts, 'carpenter') * GREATEST(0, COALESCE(l.carpenter_rate, 0))
          END
        WHEN p_work_group_key = 'others' THEN
          CASE
            WHEN COALESCE((l.lump_sum_entries -> 'others' ->> 'enabled')::boolean, false)
              THEN GREATEST(0::numeric, COALESCE(NULLIF(l.lump_sum_entries -> 'others' ->> 'amount', '')::numeric, 0))
            ELSE (
              public.compute_labor_role_shifts(l.bar_bender_count, l.shift_counts, 'bar_bender') * GREATEST(0, COALESCE(l.bar_bender_rate, 0))
              + public.compute_labor_role_shifts(l.welder_count, l.shift_counts, 'welder') * GREATEST(0, COALESCE(l.welder_rate, 0))
              + public.compute_labor_role_shifts(l.flooring_count, l.shift_counts, 'flooring') * GREATEST(0, COALESCE(l.flooring_rate, 0))
            )
          END
        WHEN p_work_group_key LIKE 'custom:%' THEN
          COALESCE((
            SELECT SUM(
              (
                GREATEST(0::numeric, COALESCE(NULLIF(cw ->> 'count', '')::numeric, 0) - (
                  GREATEST(0::numeric, COALESCE(NULLIF(cw -> 'shifts' ->> '0.5', '')::numeric, 0))
                  + GREATEST(0::numeric, COALESCE(NULLIF(cw -> 'shifts' ->> '1.5', '')::numeric, 0))
                  + GREATEST(0::numeric, COALESCE(NULLIF(cw -> 'shifts' ->> '2', '')::numeric, 0))
                ))
                + GREATEST(0::numeric, COALESCE(NULLIF(cw -> 'shifts' ->> '0.5', '')::numeric, 0)) * 0.5
                + GREATEST(0::numeric, COALESCE(NULLIF(cw -> 'shifts' ->> '1.5', '')::numeric, 0)) * 1.5
                + GREATEST(0::numeric, COALESCE(NULLIF(cw -> 'shifts' ->> '2', '')::numeric, 0)) * 2.0
              ) * GREATEST(0::numeric, COALESCE(NULLIF(cw ->> 'rate', '')::numeric, 0))
            )
            FROM jsonb_array_elements(
              CASE
                WHEN jsonb_typeof(l.lump_sum_entries -> '_custom_works') = 'array'
                  THEN l.lump_sum_entries -> '_custom_works'
                ELSE '[]'::jsonb
              END
            ) AS cw
            WHERE COALESCE(
              NULLIF(btrim(cw ->> 'key'), ''),
              'custom:' || lower(regexp_replace(btrim(COALESCE(cw ->> 'name', '')), '\s+', ' ', 'g'))
            ) = p_work_group_key
          ), 0::numeric)
        ELSE 0::numeric
      END AS row_wages
    FROM rows_in_week l
  )
  SELECT ROUND(COALESCE(SUM(row_wages), 0), 2)
  FROM per_row;
$$;

-- 5. Atomic, idempotent weekly labour settlement RPC supporting combined & separate batches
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
  v_prev_rpc_flag text := current_setting('app.settlement_rpc_active', true);
  v_site_owner uuid;
  v_site_deleted timestamptz;
  v_existing public.weekly_labour_settlements;
  v_inserted public.weekly_labour_settlements;
  v_work_group text := COALESCE(NULLIF(btrim(p_work_group), ''), 'all');
  v_expense_id uuid := NULL;
  v_settlement_id uuid := COALESCE(p_settlement_id, gen_random_uuid());
  v_title text;
  v_vendor text;
  v_gross_wages numeric;
  v_advances_deducted numeric;
  v_net_paid numeric;
  v_excess_advance numeric;
  v_deductions jsonb := COALESCE(p_advance_deductions, '[]'::jsonb);
  v_breakdown jsonb := COALESCE(p_work_breakdown, '[]'::jsonb);
  v_deduction_item jsonb;
  v_group_item jsonb;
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
  v_seen_group_keys text[] := ARRAY[]::text[];
  v_group_key text;
  v_group_label text;
  v_group_gross numeric;
  v_group_adv numeric;
  v_group_paid numeric;
  v_server_gross numeric;
  v_prior_group_paid numeric;
  v_prior_group_adv numeric;
  v_server_remaining numeric;
  v_sum_group_paid numeric := 0;
  v_group_labels text[] := ARRAY[]::text[];
  v_week_label text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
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

  IF v_advances_deducted <= 0 AND v_net_paid <= 0 THEN
    RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNTS: Settlement must record a positive payment or advance deduction.';
  END IF;

  IF jsonb_typeof(v_deductions) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ADVANCE_DEDUCTIONS: advance_deductions must be a JSON array.';
  END IF;

  IF jsonb_typeof(v_breakdown) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_WORK_BREAKDOWN: work_breakdown must be a JSON array.';
  END IF;

  -- Lock site row FOR UPDATE to serialize concurrent payments and advance allocations per site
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

  -- Server-side revalidation of each work-group allocation in the batch
  IF jsonb_array_length(v_breakdown) > 0 THEN
    FOR v_group_item IN SELECT value FROM jsonb_array_elements(v_breakdown)
    LOOP
      v_group_key := NULLIF(btrim(COALESCE(v_group_item->>'key', '')), '');
      IF v_group_key IS NULL THEN
        RAISE EXCEPTION 'INVALID_WORK_BREAKDOWN: Each work-group allocation requires a key.';
      END IF;

      IF v_group_key = ANY(v_seen_group_keys) THEN
        RAISE EXCEPTION 'INVALID_WORK_BREAKDOWN: Duplicate work-group key % in batch.', v_group_key;
      END IF;
      v_seen_group_keys := array_append(v_seen_group_keys, v_group_key);

      v_group_label := COALESCE(NULLIF(btrim(COALESCE(v_group_item->>'label', '')), ''), v_group_key);
      v_group_gross := ROUND(GREATEST(0, COALESCE(NULLIF(v_group_item->>'grossWages', '')::numeric, NULLIF(v_group_item->>'amount', '')::numeric, 0)), 2);
      v_group_adv := ROUND(GREATEST(0, COALESCE(NULLIF(v_group_item->>'advancesDeducted', '')::numeric, 0)), 2);
      v_group_paid := ROUND(GREATEST(0, COALESCE(NULLIF(v_group_item->>'salaryPayment', '')::numeric, NULLIF(v_group_item->>'netPaid', '')::numeric, NULLIF(v_group_item->>'amount', '')::numeric, 0)), 2);

      v_server_gross := public.compute_site_work_group_wages(p_site_id, p_week_start, p_week_end, v_group_key);

      SELECT
        COALESCE(SUM(a.paid_amount), 0),
        COALESCE(SUM(a.advances_deducted), 0)
      INTO v_prior_group_paid, v_prior_group_adv
      FROM public.weekly_labour_settlement_allocations a
      WHERE a.site_id = p_site_id
        AND a.week_start = p_week_start
        AND a.week_end = p_week_end
        AND a.work_group_key = v_group_key
        AND a.deleted_at IS NULL;

      v_server_remaining := GREATEST(0, ROUND(v_server_gross - v_prior_group_adv - v_prior_group_paid, 2));

      IF v_group_adv + v_group_paid > v_server_remaining + 0.01 THEN
        RAISE EXCEPTION 'STALE_OR_OVERPAYMENT: Payment (%) + advance (%) for % exceeds remaining salary (%).',
          v_group_paid, v_group_adv, v_group_label, v_server_remaining;
      END IF;

      v_sum_group_paid := v_sum_group_paid + v_group_paid;
      IF v_group_paid > 0 OR v_group_adv > 0 THEN
        v_group_labels := array_append(v_group_labels, v_group_label);
      END IF;
    END LOOP;

    IF ABS(v_sum_group_paid - v_net_paid) > 0.05 THEN
      RAISE EXCEPTION 'INVALID_SETTLEMENT_AMOUNTS: Combined net_paid (%) does not match sum of work-group payments (%).',
        v_net_paid, v_sum_group_paid;
    END IF;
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

  -- Format compact week label for ledger display (e.g. "13–19 Dec" or "28 Nov–04 Dec")
  IF to_char(p_week_start, 'MM-YYYY') = to_char(p_week_end, 'MM-YYYY') THEN
    v_week_label := format('%s–%s %s', to_char(p_week_start, 'DD'), to_char(p_week_end, 'DD'), to_char(p_week_end, 'Mon'));
  ELSE
    v_week_label := format('%s %s–%s %s', to_char(p_week_start, 'DD'), to_char(p_week_start, 'Mon'), to_char(p_week_end, 'DD'), to_char(p_week_end, 'Mon'));
  END IF;

  PERFORM set_config('app.settlement_rpc_active', '1', true);

  -- Create ONE unified Site Accounts labour_settlement entry for the batch when net_paid > 0
  IF v_net_paid > 0 THEN
    v_expense_id := COALESCE(p_expense_id, gen_random_uuid());
    v_title := 'Weekly Salary';
    IF array_length(v_group_labels, 1) > 0 THEN
      v_vendor := format('%s · %s', array_to_string(v_group_labels, ' & '), v_week_label);
    ELSIF v_work_group <> 'all' THEN
      v_vendor := format('%s · %s', v_work_group, v_week_label);
    ELSE
      v_vendor := format('Weekly Labour · %s', v_week_label);
    END IF;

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
      v_vendor,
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
    v_settlement_id,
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
    v_breakdown,
    COALESCE(p_daily_snapshot, '[]'::jsonb),
    p_idempotency_key
  )
  RETURNING * INTO v_inserted;

  -- Insert individual work-group allocations atomically
  IF jsonb_array_length(v_breakdown) > 0 THEN
    INSERT INTO public.weekly_labour_settlement_allocations (
      settlement_id,
      owner_id,
      site_id,
      week_start,
      week_end,
      work_group_key,
      work_group_label,
      gross_wages,
      advances_deducted,
      paid_amount
    )
    SELECT
      v_inserted.id,
      v_uid,
      p_site_id,
      p_week_start,
      p_week_end,
      NULLIF(btrim(elem->>'key'), ''),
      COALESCE(NULLIF(btrim(elem->>'label'), ''), NULLIF(btrim(elem->>'key'), '')),
      ROUND(GREATEST(0, COALESCE(NULLIF(elem->>'grossWages', '')::numeric, NULLIF(elem->>'amount', '')::numeric, 0)), 2),
      ROUND(GREATEST(0, COALESCE(NULLIF(elem->>'advancesDeducted', '')::numeric, 0)), 2),
      ROUND(GREATEST(0, COALESCE(NULLIF(elem->>'salaryPayment', '')::numeric, NULLIF(elem->>'netPaid', '')::numeric, NULLIF(elem->>'amount', '')::numeric, 0)), 2)
    FROM jsonb_array_elements(v_breakdown) AS elem;
  END IF;

  PERFORM set_config('app.settlement_rpc_active', COALESCE(v_prev_rpc_flag, ''), true);
  RETURN v_inserted;
END;
$$;

-- 6. Atomic weekly labour settlement reversal RPC (soft-deletes settlement, allocations, and expense)
CREATE OR REPLACE FUNCTION public.reverse_weekly_labour_settlement(
  p_settlement_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.weekly_labour_settlements
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prev_rpc_flag text := current_setting('app.settlement_rpc_active', true);
  v_existing public.weekly_labour_settlements;
  v_site_owner uuid;
  v_site_deleted timestamptz;
  v_now timestamptz := now();
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_updated public.weekly_labour_settlements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.weekly_labour_settlements
  WHERE id = p_settlement_id
    AND owner_id = v_uid
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND: Active weekly settlement not found or access denied.';
  END IF;

  SELECT owner_id, deleted_at
  INTO v_site_owner, v_site_deleted
  FROM public.sites
  WHERE id = v_existing.site_id
  FOR UPDATE;

  IF v_site_owner IS NULL OR v_site_deleted IS NOT NULL OR v_site_owner <> v_uid THEN
    RAISE EXCEPTION 'OWNERSHIP_VERIFICATION_FAILED: Site not found or access denied.';
  END IF;

  PERFORM set_config('app.settlement_rpc_active', '1', true);

  UPDATE public.weekly_labour_settlements
  SET
    deleted_at = v_now,
    notes = CASE
      WHEN v_clean_reason IS NULL THEN notes
      WHEN notes IS NULL OR btrim(notes) = '' THEN format('[Reversed: %s]', v_clean_reason)
      ELSE format('%s | [Reversed: %s]', notes, v_clean_reason)
    END,
    updated_at = v_now
  WHERE id = p_settlement_id
    AND owner_id = v_uid
    AND deleted_at IS NULL
  RETURNING * INTO v_updated;

  UPDATE public.weekly_labour_settlement_allocations
  SET
    deleted_at = v_now,
    updated_at = v_now
  WHERE settlement_id = p_settlement_id
    AND owner_id = v_uid
    AND deleted_at IS NULL;

  IF v_existing.expense_id IS NOT NULL THEN
    UPDATE public.expenses
    SET
      deleted_at = v_now,
      updated_at = v_now
    WHERE id = v_existing.expense_id
      AND owner_id = v_uid
      AND deleted_at IS NULL;
  END IF;

  PERFORM set_config('app.settlement_rpc_active', COALESCE(v_prev_rpc_flag, ''), true);
  RETURN v_updated;
END;
$$;

-- 7. Atomic weekly labour settlement correction RPC
CREATE OR REPLACE FUNCTION public.correct_weekly_labour_settlement(
  p_old_settlement_id uuid,
  p_new_settlement_id uuid,
  p_new_expense_id uuid,
  p_settlement_date date,
  p_payment_method text,
  p_notes text,
  p_gross_wages numeric,
  p_advances_deducted numeric,
  p_net_paid numeric,
  p_excess_advance numeric,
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
  v_prev_rpc_flag text := current_setting('app.settlement_rpc_active', true);
  v_old public.weekly_labour_settlements;
  v_existing_idem public.weekly_labour_settlements;
  v_inserted public.weekly_labour_settlements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required.';
  END IF;

  SELECT *
  INTO v_existing_idem
  FROM public.weekly_labour_settlements
  WHERE owner_id = v_uid
    AND idempotency_key = p_idempotency_key
    AND deleted_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    RETURN v_existing_idem;
  END IF;

  SELECT *
  INTO v_old
  FROM public.weekly_labour_settlements
  WHERE id = p_old_settlement_id
    AND owner_id = v_uid
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND: Active weekly settlement not found or access denied.';
  END IF;

  PERFORM set_config('app.settlement_rpc_active', '1', true);

  PERFORM public.reverse_weekly_labour_settlement(p_old_settlement_id, 'Superseded by settlement correction');

  v_inserted := public.record_weekly_labour_settlement(
    p_new_settlement_id,
    p_new_expense_id,
    v_old.site_id,
    v_old.week_start,
    v_old.week_end,
    v_old.week_preset,
    v_old.start_weekday,
    v_old.end_weekday,
    v_old.work_group,
    p_gross_wages,
    p_advances_deducted,
    p_net_paid,
    p_excess_advance,
    p_settlement_date,
    p_payment_method,
    p_notes,
    p_advance_deductions,
    p_work_breakdown,
    p_daily_snapshot,
    p_idempotency_key
  );

  PERFORM set_config('app.settlement_rpc_active', COALESCE(v_prev_rpc_flag, ''), true);
  RETURN v_inserted;
END;
$$;

-- 8. Direct table mutation guards so clients cannot bypass atomic settlement invariants
CREATE OR REPLACE FUNCTION public.guard_weekly_settlement_direct_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND current_setting('app.settlement_rpc_active', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'DIRECT_SETTLEMENT_MUTATION_FORBIDDEN: Weekly salary settlements and allocations can only be created or reversed through settlement RPCs.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_05_weekly_settlements_guard_direct ON public.weekly_labour_settlements;
CREATE TRIGGER trg_05_weekly_settlements_guard_direct
  BEFORE INSERT OR UPDATE OR DELETE ON public.weekly_labour_settlements
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_weekly_settlement_direct_mutation();

DROP TRIGGER IF EXISTS trg_05_weekly_allocations_guard_direct ON public.weekly_labour_settlement_allocations;
CREATE TRIGGER trg_05_weekly_allocations_guard_direct
  BEFORE INSERT OR UPDATE OR DELETE ON public.weekly_labour_settlement_allocations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_weekly_settlement_direct_mutation();

CREATE OR REPLACE FUNCTION public.guard_settlement_expense_direct_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND current_setting('app.settlement_rpc_active', true) IS DISTINCT FROM '1' THEN
    IF (TG_OP IN ('INSERT', 'UPDATE') AND NEW.entry_kind = 'labour_settlement')
       OR (TG_OP IN ('UPDATE', 'DELETE') AND OLD.entry_kind = 'labour_settlement') THEN
      RAISE EXCEPTION 'SETTLEMENT_EXPENSE_PROTECTED: Weekly salary settlement expenses can only be created or reversed through settlement RPCs.'
        USING ERRCODE = '42501';
    END IF;

    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.entry_kind = 'labour_advance' THEN
      IF TG_OP = 'DELETE'
         OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.site_id IS DISTINCT FROM OLD.site_id
         OR NEW.entry_kind IS DISTINCT FROM OLD.entry_kind THEN
        IF EXISTS (
          SELECT 1
          FROM public.weekly_labour_settlements s,
               LATERAL jsonb_array_elements(s.advance_deductions) AS elem
          WHERE s.site_id = OLD.site_id
            AND s.deleted_at IS NULL
            AND elem->>'expenseId' = OLD.id::text
        ) THEN
          RAISE EXCEPTION 'ADVANCE_ALLOCATED_PROTECTED: This labour advance is allocated to an active weekly salary settlement. Reverse the settlement first.'
            USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_05_expenses_guard_settlement_links ON public.expenses;
CREATE TRIGGER trg_05_expenses_guard_settlement_links
  BEFORE INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_settlement_expense_direct_mutation();

-- 9. Explicit function & table permissions (least privilege)
REVOKE ALL ON TABLE public.weekly_labour_settlement_allocations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.weekly_labour_settlement_allocations TO authenticated;

REVOKE ALL ON FUNCTION public.compute_site_work_group_wages(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_site_work_group_wages(uuid, date, date, text) TO authenticated;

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

REVOKE ALL ON FUNCTION public.reverse_weekly_labour_settlement(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_weekly_labour_settlement(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.correct_weekly_labour_settlement(
  uuid, uuid, uuid, date, text, text,
  numeric, numeric, numeric, numeric, jsonb, jsonb, jsonb, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_weekly_labour_settlement(
  uuid, uuid, uuid, date, text, text,
  numeric, numeric, numeric, numeric, jsonb, jsonb, jsonb, text
) TO authenticated;

REVOKE ALL ON FUNCTION public.guard_weekly_settlement_direct_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_settlement_expense_direct_mutation() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
