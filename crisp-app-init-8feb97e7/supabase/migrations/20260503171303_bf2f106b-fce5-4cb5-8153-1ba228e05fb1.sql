
ALTER TABLE public.event_photos
  ADD COLUMN IF NOT EXISTS searchable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS no_face boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS process_error text,
  ADD COLUMN IF NOT EXISTS process_attempts smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'pending';

CREATE INDEX IF NOT EXISTS event_photos_searchable_idx ON public.event_photos (event_id, searchable);
CREATE INDEX IF NOT EXISTS event_photos_pending_idx ON public.event_photos (event_id) WHERE searchable = false AND no_face = false;
CREATE INDEX IF NOT EXISTS idx_event_photos_processing_status ON public.event_photos(processing_status);

CREATE OR REPLACE FUNCTION public.match_event_faces_multi(
  _event_id uuid, _descriptors vector[], _threshold real DEFAULT 0.62
) RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH per AS (
    SELECT d.photo_id, MAX(1 - (d.descriptor <=> u.q))::real AS similarity
    FROM public.photo_face_descriptors d
    JOIN public.event_photos p ON p.id = d.photo_id AND p.hidden = false
    CROSS JOIN LATERAL unnest(_descriptors) AS u(q)
    WHERE d.event_id = _event_id
    GROUP BY d.photo_id
  )
  SELECT photo_id, similarity FROM per WHERE similarity >= _threshold ORDER BY similarity DESC;
$$;
GRANT EXECUTE ON FUNCTION public.match_event_faces_multi(uuid, vector[], real) TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.rekognition_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id uuid,
  collection_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS rekognition_config_studio_id_key ON public.rekognition_config(studio_id) WHERE studio_id IS NOT NULL;
ALTER TABLE public.rekognition_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rekognition_config: no client access" ON public.rekognition_config;
DROP POLICY IF EXISTS "rekognition_config: no client access" ON public.rekognition_config; CREATE POLICY "rekognition_config: no client access" ON public.rekognition_config
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

CREATE TABLE IF NOT EXISTS public.photo_faces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL,
  event_id uuid NOT NULL,
  studio_id uuid NOT NULL,
  face_index integer NOT NULL DEFAULT 0,
  rk_face_id text,
  rk_external_id text,
  rk_image_id text,
  box_x real, box_y real, box_width real, box_height real,
  confidence_score real,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_photo_faces_rk_face_id ON public.photo_faces(rk_face_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_photo_id ON public.photo_faces(photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_event_id ON public.photo_faces(event_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_event_face ON public.photo_faces(event_id, rk_face_id) WHERE rk_face_id IS NOT NULL;
ALTER TABLE public.photo_faces ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "photo_faces: studio owner full" ON public.photo_faces;
DROP POLICY IF EXISTS "photo_faces: studio owner full" ON public.photo_faces; CREATE POLICY "photo_faces: studio owner full" ON public.photo_faces FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id)) WITH CHECK (public.is_studio_owner(studio_id));

CREATE OR REPLACE FUNCTION public.match_event_photos_by_face_ids(
  _event_id uuid, _face_ids text[], _similarities real[]
) RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH inputs AS (SELECT unnest(_face_ids) AS face_id, unnest(_similarities) AS sim),
  joined AS (
    SELECT pf.photo_id, MAX(i.sim)::real AS sim
    FROM inputs i
    JOIN public.photo_faces pf ON pf.rk_face_id = i.face_id
    JOIN public.event_photos p ON p.id = pf.photo_id AND p.hidden = false
    WHERE pf.event_id = _event_id GROUP BY pf.photo_id
  )
  SELECT photo_id, sim AS similarity FROM joined ORDER BY sim DESC;
$$;
GRANT EXECUTE ON FUNCTION public.match_event_photos_by_face_ids(uuid, text[], real[]) TO authenticated;
