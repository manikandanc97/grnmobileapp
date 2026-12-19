-- ==============================================================================
-- GRN Construction Mobile App - Migration 032
-- Description: Release metadata table & private APK storage bucket
-- Bucket: app-releases (private, APK-only, short-lived signed URLs)
-- ==============================================================================

BEGIN;

-- 1. Create app_releases table
CREATE TABLE IF NOT EXISTS public.app_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL CHECK (platform IN ('android')),
  channel text NOT NULL CHECK (length(trim(channel)) > 0),
  package_name text NOT NULL CHECK (length(trim(package_name)) > 0),
  version_name text NOT NULL CHECK (length(trim(version_name)) > 0),
  version_code integer NOT NULL CHECK (version_code > 0),
  runtime_version text NOT NULL CHECK (length(trim(runtime_version)) > 0),
  release_notes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(release_notes) = 'array'),
  apk_storage_path text NOT NULL CHECK (
    length(trim(apk_storage_path)) > 0
    AND apk_storage_path NOT LIKE '/%'
    AND apk_storage_path NOT LIKE '%..%'
  ),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-fA-F0-9]{64}$'),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0),
  is_mandatory boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT false,
  released_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_releases_unique_target_version
    UNIQUE (platform, channel, package_name, version_code)
);

-- Partial index for fast latest active release lookup
CREATE INDEX IF NOT EXISTS idx_app_releases_active_lookup
  ON public.app_releases (platform, channel, package_name, version_code DESC)
  WHERE is_active = true;

-- 2. Row Level Security: authenticated read of active releases only
ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_releases FROM anon, authenticated;
GRANT SELECT ON TABLE public.app_releases TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can read active releases" ON public.app_releases;
CREATE POLICY "Authenticated users can read active releases"
  ON public.app_releases
  FOR SELECT
  TO authenticated
  USING (is_active = true);

-- 3. Create dedicated private Storage bucket 'app-releases' (150 MB limit, APK only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'app-releases',
  'app-releases',
  false,
  157286400,
  ARRAY['application/vnd.android.package-archive']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 157286400,
  allowed_mime_types = ARRAY['application/vnd.android.package-archive'];

-- 4. Storage RLS: authenticated users can read/sign only objects referenced by active releases
DROP POLICY IF EXISTS "Authenticated users can read active app release APKs" ON storage.objects;
CREATE POLICY "Authenticated users can read active app release APKs"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'app-releases'
    AND EXISTS (
      SELECT 1
      FROM public.app_releases r
      WHERE r.apk_storage_path = storage.objects.name
        AND r.is_active = true
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
