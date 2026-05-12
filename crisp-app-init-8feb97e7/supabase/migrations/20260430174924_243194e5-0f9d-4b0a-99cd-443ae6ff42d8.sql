
-- Add searchability tracking to event_photos
ALTER TABLE public.event_photos
  ADD COLUMN IF NOT EXISTS searchable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS no_face boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS process_error text,
  ADD COLUMN IF NOT EXISTS process_attempts smallint NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS event_photos_searchable_idx
  ON public.event_photos (event_id, searchable);
CREATE INDEX IF NOT EXISTS event_photos_pending_idx
  ON public.event_photos (event_id) WHERE searchable = false AND no_face = false;

-- Backfill existing rows: a photo is searchable if it has descriptors
UPDATE public.event_photos p
SET searchable = true
WHERE EXISTS (SELECT 1 FROM public.photo_face_descriptors d WHERE d.photo_id = p.id)
  AND p.searchable = false;

-- Multi-descriptor matcher: take an array of selfie descriptors (one per angle)
-- and return the best match per photo across all angles.
CREATE OR REPLACE FUNCTION public.match_event_faces_multi(
  _event_id uuid,
  _descriptors vector[],
  _threshold real DEFAULT 0.62
)
RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH per AS (
    SELECT d.photo_id,
           MAX(1 - (d.descriptor <=> u.q))::real AS similarity
    FROM public.photo_face_descriptors d
    JOIN public.event_photos p ON p.id = d.photo_id AND p.hidden = false
    CROSS JOIN LATERAL unnest(_descriptors) AS u(q)
    WHERE d.event_id = _event_id
    GROUP BY d.photo_id
  )
  SELECT photo_id, similarity
  FROM per
  WHERE similarity >= _threshold
  ORDER BY similarity DESC;
$$;
