-- Identity table: one row per enrolled selfie per event.
CREATE TABLE IF NOT EXISTS public.guest_face_identity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  studio_id uuid NOT NULL,
  guest_session_id uuid NOT NULL,
  rk_face_id text NOT NULL,
  enroll_confidence real,
  enroll_sharpness real,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guest_face_identity_event_session_uniq UNIQUE (event_id, guest_session_id),
  CONSTRAINT guest_face_identity_event_face_uniq UNIQUE (event_id, rk_face_id)
);

CREATE INDEX IF NOT EXISTS guest_face_identity_event_idx
  ON public.guest_face_identity (event_id);
CREATE INDEX IF NOT EXISTS guest_face_identity_face_idx
  ON public.guest_face_identity (rk_face_id);

ALTER TABLE public.guest_face_identity ENABLE ROW LEVEL SECURITY;

CREATE POLICY "guest_face_identity: no client access"
  ON public.guest_face_identity
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- Link sessions to a shared identity (so a recognized guest re-scanning on
-- another device sees the same gallery & purchases).
ALTER TABLE public.guest_sessions
  ADD COLUMN IF NOT EXISTS identity_id uuid;

CREATE INDEX IF NOT EXISTS guest_sessions_identity_idx
  ON public.guest_sessions (identity_id);
