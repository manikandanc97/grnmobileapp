-- ==============================================================================
-- GRN Construction Mobile App - Migration 022
-- Description: Phase 2 Unified Site Accounts database foundation (additive)
--   1. Extends public.expenses with notebook-style site account fields:
--      entry_kind, entry_mode ('lump_sum' | 'quantity_rate'),
--      optional quantity, unit, rate, and optional deduplication links
--      (linked_material_id, linked_expense_id, linked_cash_transaction_id).
--   2. Makes category optional (nullable with default 'Miscellaneous') so
--      notebook-style entries do not require mandatory category selection.
--   3. Enforces paise-consistent quantity * rate validation and payment
--      movement status invariants via CHECK constraints.
--   4. Enforces same-owner & same-site isolation on optional link FKs via
--      SECURITY INVOKER trigger trg_30_expenses_validate_links.
--   5. Preserves all existing data, RLS policies, ownership triggers, and
--      existing tables/RPCs without destructive changes.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. Additive columns on public.expenses (safe defaults preserve all historical rows)
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS entry_kind text NOT NULL DEFAULT 'expense',
  ADD COLUMN IF NOT EXISTS entry_mode text NOT NULL DEFAULT 'lump_sum',
  ADD COLUMN IF NOT EXISTS quantity numeric NULL,
  ADD COLUMN IF NOT EXISTS unit text NULL,
  ADD COLUMN IF NOT EXISTS rate numeric NULL,
  ADD COLUMN IF NOT EXISTS linked_material_id uuid NULL REFERENCES public.materials(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_expense_id uuid NULL REFERENCES public.expenses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_cash_transaction_id uuid NULL REFERENCES public.site_cash_transactions(id) ON DELETE SET NULL;

-- 2. Make category optional for notebook-style entries while preserving existing values
ALTER TABLE public.expenses
  ALTER COLUMN category DROP NOT NULL,
  ALTER COLUMN category SET DEFAULT 'Miscellaneous';

ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_category_check;

ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_category_check CHECK (
    category IS NULL OR category IN (
      'Transport', 'Fuel', 'Vehicle', 'Equipment Rental', 'Machine Rental',
      'Tools', 'Electricity', 'Water', 'Site Accommodation', 'Food / Refreshments',
      'Travel', 'Loading / Unloading', 'Delivery Charges', 'Permit / Approval',
      'Waste Removal', 'Repair / Maintenance', 'Safety Equipment', 'Communication',
      'Office / Site Administration', 'Miscellaneous',
      'Materials', 'Labor', 'Equipment', 'Other'
    )
  );

-- 3. Validation constraints for entry_kind, entry_mode, quantity/unit/rate, and links
ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_entry_kind_check,
  DROP CONSTRAINT IF EXISTS expenses_entry_mode_check,
  DROP CONSTRAINT IF EXISTS expenses_quantity_non_negative_check,
  DROP CONSTRAINT IF EXISTS expenses_rate_non_negative_check,
  DROP CONSTRAINT IF EXISTS expenses_unit_length_check,
  DROP CONSTRAINT IF EXISTS expenses_entry_mode_consistency_check,
  DROP CONSTRAINT IF EXISTS expenses_payment_movement_status_check,
  DROP CONSTRAINT IF EXISTS expenses_no_self_link_check;

ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_entry_kind_check CHECK (
    entry_kind IN (
      'expense',
      'material_purchase',
      'labour_advance',
      'labour_settlement',
      'supplier_payment',
      'payment_out',
      'payment_in'
    )
  ),
  ADD CONSTRAINT expenses_entry_mode_check CHECK (
    entry_mode IN ('lump_sum', 'quantity_rate')
  ),
  ADD CONSTRAINT expenses_quantity_non_negative_check CHECK (
    quantity IS NULL OR quantity >= 0
  ),
  ADD CONSTRAINT expenses_rate_non_negative_check CHECK (
    rate IS NULL OR rate >= 0
  ),
  ADD CONSTRAINT expenses_unit_length_check CHECK (
    unit IS NULL OR (
      char_length(btrim(unit)) BETWEEN 1 AND 30
      AND unit !~ '[\x00-\x1F\x7F]'
    )
  ),
  ADD CONSTRAINT expenses_entry_mode_consistency_check CHECK (
    (
      entry_mode = 'lump_sum'
      AND quantity IS NULL
      AND rate IS NULL
    )
    OR (
      entry_mode = 'quantity_rate'
      AND quantity IS NOT NULL
      AND rate IS NOT NULL
      AND ABS(amount - ROUND(quantity * rate, 2)) <= 0.01
    )
  ),
  ADD CONSTRAINT expenses_payment_movement_status_check CHECK (
    entry_kind NOT IN (
      'payment_in',
      'payment_out',
      'supplier_payment',
      'labour_advance',
      'labour_settlement'
    )
    OR payment_status = 'Paid'
  ),
  ADD CONSTRAINT expenses_no_self_link_check CHECK (
    linked_expense_id IS NULL OR linked_expense_id <> id
  );

-- 4. Trigger to normalize unit and enforce same-owner & same-site isolation on optional links
CREATE OR REPLACE FUNCTION public.validate_expense_account_links()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ref_owner uuid;
  v_ref_site uuid;
  v_ref_deleted_at timestamptz;
  v_cursor uuid;
  v_hop integer := 0;
BEGIN
  IF NEW.unit IS NOT NULL THEN
    NEW.unit := NULLIF(
      btrim(
        regexp_replace(
          regexp_replace(NEW.unit, '[\x00-\x1F\x7F]', '', 'g'),
          '\s+',
          ' ',
          'g'
        )
      ),
      ''
    );
  END IF;

  IF NEW.linked_material_id IS NOT NULL THEN
    SELECT owner_id, site_id, deleted_at
    INTO v_ref_owner, v_ref_site, v_ref_deleted_at
    FROM public.materials
    WHERE id = NEW.linked_material_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'LINKED_MATERIAL_NOT_FOUND: Target material record does not exist.'
        USING ERRCODE = '23503';
    END IF;

    IF v_ref_deleted_at IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.linked_material_id IS DISTINCT FROM OLD.linked_material_id) THEN
      RAISE EXCEPTION 'LINKED_MATERIAL_DELETED: Cannot link to a deleted material record.'
        USING ERRCODE = '23503';
    END IF;

    IF v_ref_owner IS DISTINCT FROM NEW.owner_id OR v_ref_site IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED_LINK: linked_material_id must belong to the same owner and site.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.linked_expense_id IS NOT NULL THEN
    SELECT owner_id, site_id, deleted_at
    INTO v_ref_owner, v_ref_site, v_ref_deleted_at
    FROM public.expenses
    WHERE id = NEW.linked_expense_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'LINKED_EXPENSE_NOT_FOUND: Target expense record does not exist.'
        USING ERRCODE = '23503';
    END IF;

    IF v_ref_deleted_at IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.linked_expense_id IS DISTINCT FROM OLD.linked_expense_id) THEN
      RAISE EXCEPTION 'LINKED_EXPENSE_DELETED: Cannot link to a deleted expense record.'
        USING ERRCODE = '23503';
    END IF;

    IF v_ref_owner IS DISTINCT FROM NEW.owner_id OR v_ref_site IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED_LINK: linked_expense_id must belong to the same owner and site.'
        USING ERRCODE = '42501';
    END IF;

    -- Prevent circular linked_expense_id chains (A -> B -> ... -> A)
    v_cursor := NEW.linked_expense_id;
    WHILE v_cursor IS NOT NULL AND v_hop < 50 LOOP
      IF v_cursor = NEW.id THEN
        RAISE EXCEPTION 'CIRCULAR_LINK: linked_expense_id cannot form a circular reference.'
          USING ERRCODE = '23514';
      END IF;
      SELECT linked_expense_id
      INTO v_cursor
      FROM public.expenses
      WHERE id = v_cursor;
      v_hop := v_hop + 1;
    END LOOP;
  END IF;

  IF NEW.linked_cash_transaction_id IS NOT NULL THEN
    SELECT owner_id, site_id
    INTO v_ref_owner, v_ref_site
    FROM public.site_cash_transactions
    WHERE id = NEW.linked_cash_transaction_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'LINKED_CASH_TX_NOT_FOUND: Target cash transaction record does not exist.'
        USING ERRCODE = '23503';
    END IF;

    IF v_ref_owner IS DISTINCT FROM NEW.owner_id OR v_ref_site IS DISTINCT FROM NEW.site_id THEN
      RAISE EXCEPTION 'UNAUTHORIZED_LINK: linked_cash_transaction_id must belong to the same owner and site.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_30_expenses_validate_links ON public.expenses;
CREATE TRIGGER trg_30_expenses_validate_links
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_expense_account_links();

-- Prevent subsequent updates on target tables from invalidating existing active links
CREATE OR REPLACE FUNCTION public.protect_linked_account_targets()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'materials' THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      IF EXISTS (
        SELECT 1 FROM public.expenses e
        WHERE e.linked_material_id = OLD.id
          AND e.deleted_at IS NULL
          AND (e.owner_id IS DISTINCT FROM NEW.owner_id OR e.site_id IS DISTINCT FROM NEW.site_id)
      ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED_LINK: Cannot change owner/site of material with active account links.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'expenses' THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      IF EXISTS (
        SELECT 1 FROM public.expenses e
        WHERE e.linked_expense_id = OLD.id
          AND e.deleted_at IS NULL
          AND (e.owner_id IS DISTINCT FROM NEW.owner_id OR e.site_id IS DISTINCT FROM NEW.site_id)
      ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED_LINK: Cannot change owner/site of expense with active account links.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'site_cash_transactions' THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.site_id IS DISTINCT FROM OLD.site_id THEN
      IF EXISTS (
        SELECT 1 FROM public.expenses e
        WHERE e.linked_cash_transaction_id = OLD.id
          AND e.deleted_at IS NULL
          AND (e.owner_id IS DISTINCT FROM NEW.owner_id OR e.site_id IS DISTINCT FROM NEW.site_id)
      ) THEN
        RAISE EXCEPTION 'UNAUTHORIZED_LINK: Cannot change owner/site of cash transaction with active account links.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_30_materials_protect_links ON public.materials;
CREATE TRIGGER trg_30_materials_protect_links
  BEFORE UPDATE ON public.materials
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_linked_account_targets();

DROP TRIGGER IF EXISTS trg_30_expenses_protect_target_links ON public.expenses;
CREATE TRIGGER trg_30_expenses_protect_target_links
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_linked_account_targets();

DROP TRIGGER IF EXISTS trg_30_site_cash_protect_links ON public.site_cash_transactions;
CREATE TRIGGER trg_30_site_cash_protect_links
  BEFORE UPDATE ON public.site_cash_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_linked_account_targets();

-- 5. Indexes for site account ledger queries & deduplication lookups
CREATE INDEX IF NOT EXISTS idx_expenses_owner_site_kind_date
  ON public.expenses (owner_id, site_id, entry_kind, expense_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_linked_material
  ON public.expenses (linked_material_id)
  WHERE linked_material_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_linked_expense
  ON public.expenses (linked_expense_id)
  WHERE linked_expense_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_expenses_linked_cash_tx
  ON public.expenses (linked_cash_transaction_id)
  WHERE linked_cash_transaction_id IS NOT NULL;

-- Prevent duplicate source mappings on active rows
CREATE UNIQUE INDEX IF NOT EXISTS uq_expenses_linked_cash_tx_active
  ON public.expenses (linked_cash_transaction_id)
  WHERE linked_cash_transaction_id IS NOT NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_expenses_linked_material_cost_active
  ON public.expenses (linked_material_id)
  WHERE linked_material_id IS NOT NULL
    AND deleted_at IS NULL
    AND entry_kind IN ('expense', 'material_purchase');

CREATE UNIQUE INDEX IF NOT EXISTS uq_expenses_linked_expense_cost_active
  ON public.expenses (linked_expense_id)
  WHERE linked_expense_id IS NOT NULL
    AND deleted_at IS NULL
    AND entry_kind IN ('expense', 'material_purchase');

-- 6. Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';

COMMIT;
