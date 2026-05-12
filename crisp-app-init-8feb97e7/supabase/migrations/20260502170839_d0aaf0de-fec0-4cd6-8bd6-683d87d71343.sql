
-- Cleanup run log
CREATE TABLE IF NOT EXISTS public.cleanup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ran_at timestamptz NOT NULL DEFAULT now(),
  scanned int NOT NULL DEFAULT 0,
  deleted int NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  duration_ms int NOT NULL DEFAULT 0
);

ALTER TABLE public.cleanup_runs ENABLE ROW LEVEL SECURITY;

-- No client access; service role bypasses RLS
DROP POLICY IF EXISTS "cleanup_runs: no client access" ON public.cleanup_runs;
DROP POLICY IF EXISTS "cleanup_runs: no client access" ON public.cleanup_runs; CREATE POLICY "cleanup_runs: no client access" ON public.cleanup_runs
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- Reschedule cron job with secret header
DO $$
BEGIN
  PERFORM cron.unschedule('cleanup-orphan-photos-30m');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'cleanup-orphan-photos-30m',
  '*/30 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://project--655a56ba-2a7f-4c1e-8a7f-df379c500467.lovable.app/api/public/hooks/cleanup-orphan-photos',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', current_setting('app.cron_secret', true)
    ),
    body := '{}'::jsonb
  );
  $$
);
