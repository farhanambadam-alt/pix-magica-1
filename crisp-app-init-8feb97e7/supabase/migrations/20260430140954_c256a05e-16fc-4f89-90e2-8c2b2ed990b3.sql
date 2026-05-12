-- Cosine-similarity match function for the guest face flow.
-- Returns photo_ids in the given event whose descriptors are within
-- (1 - similarity) cosine distance of the provided descriptor.
CREATE OR REPLACE FUNCTION public.match_event_faces(
  _event_id uuid,
  _descriptor vector,
  _threshold real DEFAULT 0.62
)
RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT ON (d.photo_id)
    d.photo_id,
    (1 - (d.descriptor <=> _descriptor))::real AS similarity
  FROM public.photo_face_descriptors d
  JOIN public.event_photos p ON p.id = d.photo_id AND p.hidden = false
  WHERE d.event_id = _event_id
    AND (1 - (d.descriptor <=> _descriptor)) >= _threshold
  ORDER BY d.photo_id, similarity DESC;
$$;

GRANT EXECUTE ON FUNCTION public.match_event_faces(uuid, vector, real) TO anon, authenticated;

-- Speed up similarity scans within an event.
CREATE INDEX IF NOT EXISTS photo_face_descriptors_event_idx
  ON public.photo_face_descriptors (event_id);

-- Optional: HNSW index for fast cosine search at scale.
-- Comment out if pgvector version doesn't support HNSW (PG15+ pgvector 0.5+).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_am WHERE amname = 'hnsw') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS photo_face_descriptors_descriptor_hnsw
             ON public.photo_face_descriptors USING hnsw (descriptor vector_cosine_ops)';
  END IF;
END$$;
