-- Make Rekognition collections studio-scoped while preserving existing data.
ALTER TABLE public.rekognition_config
  ADD COLUMN IF NOT EXISTS studio_id uuid;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'studios'
  ) THEN
    UPDATE public.rekognition_config rc
    SET studio_id = s.id
    FROM (
      SELECT id FROM public.studios ORDER BY created_at ASC LIMIT 1
    ) s
    WHERE rc.studio_id IS NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS rekognition_config_studio_id_key
  ON public.rekognition_config(studio_id)
  WHERE studio_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_photo_faces_event_face
  ON public.photo_faces(event_id, rk_face_id)
  WHERE rk_face_id IS NOT NULL;

-- Allow trusted backend jobs (service role) to decrypt R2 credentials, while
-- keeping normal authenticated users limited to their own studio.
CREATE OR REPLACE FUNCTION public.decrypt_r2_secret(
  _studio_id uuid,
  _key text
) RETURNS TABLE (
  account_id text,
  access_key_id text,
  secret_access_key text,
  bucket text,
  region text,
  public_base_url text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.is_studio_owner(_studio_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT
    c.account_id,
    c.access_key_id,
    extensions.pgp_sym_decrypt(c.secret_access_key_encrypted, _key)::text,
    c.bucket,
    c.region,
    c.public_base_url
  FROM public.studio_r2_credentials c
  WHERE c.studio_id = _studio_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.decrypt_r2_secret(uuid, text) FROM anon, authenticated, public;

-- Keep Rekognition config invisible to browser clients.
DROP POLICY IF EXISTS "rekognition_config: no client access" ON public.rekognition_config;
CREATE POLICY "rekognition_config: no client access"
  ON public.rekognition_config
  FOR ALL TO authenticated, anon
  USING (false)
  WITH CHECK (false);
