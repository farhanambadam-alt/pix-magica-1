-- Add lifecycle columns to events
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS cleanup_completed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_events_cleanup_pending
  ON public.events (ends_at)
  WHERE cleanup_completed_at IS NULL;

-- Per-event cleanup audit log
CREATE TABLE IF NOT EXISTS public.event_cleanup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  studio_id uuid,
  ran_at timestamptz NOT NULL DEFAULT now(),
  deleted_files_count integer NOT NULL DEFAULT 0,
  deleted_records_count integer NOT NULL DEFAULT 0,
  rekognition_faces_deleted integer NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  ok boolean NOT NULL DEFAULT true,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_event_cleanup_runs_event_id
  ON public.event_cleanup_runs (event_id, ran_at DESC);

ALTER TABLE public.event_cleanup_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "event_cleanup_runs: no client access"
  ON public.event_cleanup_runs
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
