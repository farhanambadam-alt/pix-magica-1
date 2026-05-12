
ALTER TABLE public.studios ADD COLUMN IF NOT EXISTS tagline text;
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS end_date date;

CREATE TABLE IF NOT EXISTS public.cleanup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ran_at timestamptz NOT NULL DEFAULT now(),
  scanned integer NOT NULL DEFAULT 0,
  deleted integer NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  skipped boolean NOT NULL DEFAULT false,
  duration_ms integer NOT NULL DEFAULT 0
);

ALTER TABLE public.cleanup_runs ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS cleanup_runs_ran_at_idx ON public.cleanup_runs (ran_at DESC);

CREATE OR REPLACE FUNCTION public.try_lock(key bigint)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public
AS $$ SELECT pg_try_advisory_lock(key); $$;

CREATE OR REPLACE FUNCTION public.release_lock(key bigint)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public
AS $$ SELECT pg_advisory_unlock(key); $$;
