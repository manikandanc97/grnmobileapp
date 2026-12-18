-- Migration 024: Atomic weekly labour settlement reversal & correction RPCs
-- Preserves audit history via soft-delete (deleted_at) and owner/site FOR UPDATE locking.

BEGIN;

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
  v_existing public.weekly_labour_settlements;
  v_site_owner uuid;
  v_site_deleted timestamptz;
  v_now timestamptz := now();
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_updated public.weekly_labour_settlements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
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

  IF v_existing.expense_id IS NOT NULL THEN
    UPDATE public.expenses
    SET
      deleted_at = v_now,
      updated_at = v_now
    WHERE id = v_existing.expense_id
      AND owner_id = v_uid
      AND deleted_at IS NULL;
  END IF;

  RETURN v_updated;
END;
$$;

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
  v_old public.weekly_labour_settlements;
  v_existing_idem public.weekly_labour_settlements;
  v_inserted public.weekly_labour_settlements;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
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
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SETTLEMENT_NOT_FOUND: Active weekly settlement not found or access denied.';
  END IF;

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

  RETURN v_inserted;
END;
$$;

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

COMMIT;
