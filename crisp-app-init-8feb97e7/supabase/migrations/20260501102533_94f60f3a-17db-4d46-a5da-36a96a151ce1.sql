
-- 1) Singleton config table for the Rekognition collection name
CREATE TABLE IF NOT EXISTS public.rekognition_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rekognition_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "rekognition_config: no client access"
  ON public.rekognition_config
  FOR ALL TO authenticated, anon
  USING (false) WITH CHECK (false);

-- 2) photo_faces table (one row per Rekognition-indexed face)
CREATE TABLE IF NOT EXISTS public.photo_faces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL,
  event_id uuid NOT NULL,
  studio_id uuid NOT NULL,
  face_index integer NOT NULL DEFAULT 0,
  rk_face_id text,
  rk_external_id text,
  rk_image_id text,
  box_x real,
  box_y real,
  box_width real,
  box_height real,
  confidence_score real,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_photo_faces_rk_face_id ON public.photo_faces(rk_face_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_photo_id   ON public.photo_faces(photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_event_id   ON public.photo_faces(event_id);

ALTER TABLE public.photo_faces ENABLE ROW LEVEL SECURITY;
CREATE POLICY "photo_faces: studio owner full"
  ON public.photo_faces
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

-- 3) processing_status column on event_photos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='event_photos' AND column_name='processing_status'
  ) THEN
    ALTER TABLE public.event_photos
      ADD COLUMN processing_status text NOT NULL DEFAULT 'pending';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_event_photos_processing_status
  ON public.event_photos(processing_status);

-- 4) RPC: given an event id and a list of Rekognition face ids,
-- return the best (max similarity per photo) matches scoped to that event.
CREATE OR REPLACE FUNCTION public.match_event_photos_by_face_ids(
  _event_id uuid,
  _face_ids text[],
  _similarities real[]
)
RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH inputs AS (
    SELECT unnest(_face_ids) AS face_id, unnest(_similarities) AS sim
  ),
  joined AS (
    SELECT pf.photo_id, MAX(i.sim)::real AS sim
    FROM inputs i
    JOIN public.photo_faces pf ON pf.rk_face_id = i.face_id
    JOIN public.event_photos p ON p.id = pf.photo_id AND p.hidden = false
    WHERE pf.event_id = _event_id
    GROUP BY pf.photo_id
  )
  SELECT photo_id, sim AS similarity FROM joined ORDER BY sim DESC;
$$;
