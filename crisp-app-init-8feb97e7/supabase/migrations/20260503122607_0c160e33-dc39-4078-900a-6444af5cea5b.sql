-- Add precise start/end timestamps to events
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz;

-- Validation trigger: ends_at must be on/after starts_at
CREATE OR REPLACE FUNCTION public.events_validate_time_range()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.starts_at IS NOT NULL AND NEW.ends_at IS NOT NULL
     AND NEW.ends_at < NEW.starts_at THEN
    RAISE EXCEPTION 'ends_at must be on or after starts_at';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_events_validate_time_range ON public.events;
CREATE TRIGGER trg_events_validate_time_range
BEFORE INSERT OR UPDATE ON public.events
FOR EACH ROW EXECUTE FUNCTION public.events_validate_time_range();

-- Public bucket for contest prize images
INSERT INTO storage.buckets (id, name, public)
VALUES ('prize-images', 'prize-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Prize images are publicly readable" ON storage.objects;
CREATE POLICY "Prize images are publicly readable"
ON storage.objects FOR SELECT
USING (bucket_id = 'prize-images');

DROP POLICY IF EXISTS "Authenticated can upload prize images" ON storage.objects;
CREATE POLICY "Authenticated can upload prize images"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'prize-images');

DROP POLICY IF EXISTS "Authenticated can update prize images" ON storage.objects;
CREATE POLICY "Authenticated can update prize images"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'prize-images');

DROP POLICY IF EXISTS "Authenticated can delete prize images" ON storage.objects;
CREATE POLICY "Authenticated can delete prize images"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'prize-images');
