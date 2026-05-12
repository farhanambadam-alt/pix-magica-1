-- Add tagline to studios for branding
ALTER TABLE public.studios ADD COLUMN IF NOT EXISTS tagline text;

-- Add watermark toggle per event (moved out of global settings)
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS watermark_enabled boolean NOT NULL DEFAULT true;

-- Create public bucket for studio logos
INSERT INTO storage.buckets (id, name, public)
VALUES ('studio-logos', 'studio-logos', true)
ON CONFLICT (id) DO NOTHING;

-- Public read of logos
DROP POLICY IF EXISTS "Studio logos: public read" ON storage.objects;
CREATE POLICY "Studio logos: public read"
ON storage.objects FOR SELECT
USING (bucket_id = 'studio-logos');

-- Owners may upload/update/delete logos under their studio_id folder
DROP POLICY IF EXISTS "Studio logos: owner write" ON storage.objects;
CREATE POLICY "Studio logos: owner write"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'studio-logos'
  AND public.is_studio_owner(((storage.foldername(name))[1])::uuid)
);

DROP POLICY IF EXISTS "Studio logos: owner update" ON storage.objects;
CREATE POLICY "Studio logos: owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'studio-logos'
  AND public.is_studio_owner(((storage.foldername(name))[1])::uuid)
);

DROP POLICY IF EXISTS "Studio logos: owner delete" ON storage.objects;
CREATE POLICY "Studio logos: owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'studio-logos'
  AND public.is_studio_owner(((storage.foldername(name))[1])::uuid)
);
