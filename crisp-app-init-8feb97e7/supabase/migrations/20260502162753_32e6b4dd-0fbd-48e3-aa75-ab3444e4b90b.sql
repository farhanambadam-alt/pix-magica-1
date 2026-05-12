ALTER TABLE public.event_photos ADD COLUMN IF NOT EXISTS file_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS event_photos_event_hash_unique ON public.event_photos(event_id, file_hash) WHERE file_hash IS NOT NULL;
