
-- Private schema for non-user-facing config
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM anon, authenticated, public;

CREATE TABLE IF NOT EXISTS private.app_secrets (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON private.app_secrets FROM anon, authenticated, public;

-- Seed an empty cron_secret row; user updates the value via Lovable Cloud SQL.
INSERT INTO private.app_secrets (key, value)
VALUES ('cron_secret', '')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION private.get_cron_secret()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private
AS $$
  SELECT value FROM private.app_secrets WHERE key = 'cron_secret'
$$;

REVOKE ALL ON FUNCTION private.get_cron_secret() FROM anon, authenticated, public;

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
      'x-cron-secret', private.get_cron_secret()
    ),
    body := '{}'::jsonb
  );
  $$
);
