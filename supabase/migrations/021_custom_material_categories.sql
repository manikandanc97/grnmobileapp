-- ==============================================================================
-- GRN Construction Mobile App - Migration 021
-- Description: Support custom material categories (English & Tamil) with
--              whitespace normalization, length bounds, and control-char rejection.
-- Defect:      DEF-735-002
-- ==============================================================================

-- 1. Normalize any existing material category values in place (safe no-op if clean)
UPDATE public.materials
SET category = btrim(regexp_replace(regexp_replace(category, '[\x00-\x1F\x7F]', '', 'g'), '\s+', ' ', 'g'))
WHERE category IS DISTINCT FROM btrim(regexp_replace(regexp_replace(category, '[\x00-\x1F\x7F]', '', 'g'), '\s+', ' ', 'g'));

-- 2. Replace restrictive static enum CHECK constraint with bounded text validation
ALTER TABLE public.materials
  DROP CONSTRAINT IF EXISTS materials_category_check;

ALTER TABLE public.materials
  ADD CONSTRAINT materials_category_check CHECK (
    char_length(btrim(category)) BETWEEN 2 AND 40
    AND btrim(category) = category
    AND category !~ '[\x00-\x1F\x7F]'
  );

-- 3. Trigger to normalize leading/trailing and repeated whitespace on INSERT/UPDATE
CREATE OR REPLACE FUNCTION public.normalize_material_category()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.category IS NOT NULL THEN
    NEW.category := btrim(
      regexp_replace(
        regexp_replace(NEW.category, '[\x00-\x1F\x7F]', '', 'g'),
        '\s+',
        ' ',
        'g'
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_material_category ON public.materials;
CREATE TRIGGER trg_normalize_material_category
  BEFORE INSERT OR UPDATE OF category ON public.materials
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_material_category();

-- 4. Refresh PostgREST schema cache
NOTIFY pgrst, 'reload schema';
