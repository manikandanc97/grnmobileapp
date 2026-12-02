-- ==============================================================================
-- GRN Construction Mobile App - Migration 015
-- Description: Site Cover Image support with private Supabase Storage bucket
-- Bucket: site-images
-- Storage Path: {owner_id}/{site_id}/{unique_image_id}.jpg
-- ==============================================================================

BEGIN;

-- 1. Add cover_image_path to sites (stores only the storage object path)
ALTER TABLE public.sites
  ADD COLUMN IF NOT EXISTS cover_image_path text;

-- 2. Create private Storage bucket 'site-images'
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'site-images',
  'site-images',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- 3. Storage RLS policies scoped to owner_id and owned site_id
-- Note: Explicitly qualify storage.objects.name so it never shadows public.sites.name
DROP POLICY IF EXISTS "Users can view own site cover images" ON storage.objects;
CREATE POLICY "Users can view own site cover images"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'site-images'
    AND split_part(storage.objects.name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id::text = split_part(storage.objects.name, '/', 2)
        AND s.owner_id = auth.uid()
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Users can upload own site cover images" ON storage.objects;
CREATE POLICY "Users can upload own site cover images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'site-images'
    AND split_part(storage.objects.name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id::text = split_part(storage.objects.name, '/', 2)
        AND s.owner_id = auth.uid()
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Users can update own site cover images" ON storage.objects;
CREATE POLICY "Users can update own site cover images"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'site-images'
    AND split_part(storage.objects.name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id::text = split_part(storage.objects.name, '/', 2)
        AND s.owner_id = auth.uid()
        AND s.deleted_at IS NULL
    )
  )
  WITH CHECK (
    bucket_id = 'site-images'
    AND split_part(storage.objects.name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id::text = split_part(storage.objects.name, '/', 2)
        AND s.owner_id = auth.uid()
        AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "Users can delete own site cover images" ON storage.objects;
CREATE POLICY "Users can delete own site cover images"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'site-images'
    AND split_part(storage.objects.name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.id::text = split_part(storage.objects.name, '/', 2)
        AND s.owner_id = auth.uid()
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
