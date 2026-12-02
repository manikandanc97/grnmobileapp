-- ==============================================================================
-- GRN Construction Mobile App - Migration 014
-- Description: Support client-requested fields & inventory movements:
--   1. Optional site image_url
--   2. Lump sum entries JSONB on site_labor_daily
--   3. Purchase entry metadata (supplier, remarks, purchase_date) on materials
--   4. material_movements table for accurate site-specific available stock
-- ==============================================================================

BEGIN;

-- 1. Optional site image URL
ALTER TABLE public.sites
  ADD COLUMN IF NOT EXISTS image_url text;

-- 2. Lump sum entries on site_labor_daily (for Electrical, Plumbing, Carpenter, Others)
ALTER TABLE public.site_labor_daily
  ADD COLUMN IF NOT EXISTS lump_sum_entries jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3. Purchase metadata on materials
ALTER TABLE public.materials
  ADD COLUMN IF NOT EXISTS supplier text,
  ADD COLUMN IF NOT EXISTS remarks text,
  ADD COLUMN IF NOT EXISTS purchase_date date;

-- 4. Material movements table (USAGE, RETURN, ADJUSTMENT) for accurate stock
CREATE TABLE IF NOT EXISTS public.material_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE RESTRICT,
  material_name text NOT NULL,
  unit text NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('USAGE', 'RETURN', 'ADJUSTMENT')),
  quantity numeric NOT NULL CHECK (quantity >= 0),
  movement_date date NOT NULL DEFAULT CURRENT_DATE,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_material_movements_updated_at ON public.material_movements;
CREATE TRIGGER trg_material_movements_updated_at
  BEFORE UPDATE ON public.material_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_material_movements_owner_site
  ON public.material_movements(owner_id, site_id, movement_date DESC);

ALTER TABLE public.material_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own material movements" ON public.material_movements;
CREATE POLICY "Users can view own material movements"
  ON public.material_movements
  FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own material movements" ON public.material_movements;
CREATE POLICY "Users can insert own material movements"
  ON public.material_movements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites
      WHERE id = site_id
        AND owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update own material movements" ON public.material_movements;
CREATE POLICY "Users can update own material movements"
  ON public.material_movements
  FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.sites
      WHERE id = site_id
        AND owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete own material movements" ON public.material_movements;
CREATE POLICY "Users can delete own material movements"
  ON public.material_movements
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

NOTIFY pgrst, 'reload schema';

COMMIT;
