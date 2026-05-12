-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- ===========================================================================
-- ENUMS
-- ===========================================================================
CREATE TYPE public.app_role AS ENUM ('owner', 'admin');
CREATE TYPE public.event_status AS ENUM ('upcoming', 'live', 'processing', 'completed');
CREATE TYPE public.purchase_plan AS ENUM ('single', 'bundle', 'all');
CREATE TYPE public.purchase_status AS ENUM ('pending', 'paid', 'failed');

-- ===========================================================================
-- PROFILES
-- ===========================================================================
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Profiles: owner can read" ON public.profiles; CREATE POLICY "Profiles: owner can read" ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid());
DROP POLICY IF EXISTS "Profiles: owner can update" ON public.profiles; CREATE POLICY "Profiles: owner can update" ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid());

-- ===========================================================================
-- USER ROLES (separate table to avoid privilege escalation)
-- ===========================================================================
CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Roles: user can read own" ON public.user_roles; CREATE POLICY "Roles: user can read own" ON public.user_roles
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Security-definer helper to check role without recursion
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
  )
$$;

-- ===========================================================================
-- STUDIOS
-- ===========================================================================
CREATE TABLE public.studios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
  name text NOT NULL,
  brand_color text NOT NULL DEFAULT '#7C3AED',
  logo_url text,
  default_pricing jsonb NOT NULL DEFAULT '{"single": 99, "bundle": 499, "all": 999}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.studios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Studios: owner can read" ON public.studios; CREATE POLICY "Studios: owner can read" ON public.studios
  FOR SELECT TO authenticated USING (owner_id = auth.uid());
DROP POLICY IF EXISTS "Studios: owner can update" ON public.studios; CREATE POLICY "Studios: owner can update" ON public.studios
  FOR UPDATE TO authenticated USING (owner_id = auth.uid());
-- Studios are publicly readable for guest landing pages (only name, brand_color, logo)
DROP POLICY IF EXISTS "Studios: anon can read for guest" ON public.studios; CREATE POLICY "Studios: anon can read for guest" ON public.studios
  FOR SELECT TO anon USING (true);

-- Helper: is current user the owner of this studio?
CREATE OR REPLACE FUNCTION public.is_studio_owner(_studio_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.studios WHERE id = _studio_id AND owner_id = auth.uid()
  )
$$;

-- ===========================================================================
-- STUDIO R2 CREDENTIALS (encrypted secret)
-- ===========================================================================
CREATE TABLE public.studio_r2_credentials (
  studio_id uuid PRIMARY KEY REFERENCES public.studios(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  access_key_id text NOT NULL,
  secret_access_key_encrypted bytea NOT NULL,
  bucket text NOT NULL,
  region text NOT NULL DEFAULT 'auto',
  public_base_url text,
  last_tested_at timestamptz,
  last_test_ok boolean,
  last_test_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.studio_r2_credentials ENABLE ROW LEVEL SECURITY;

-- Owner can see metadata only; clients should never select the encrypted bytea directly
-- (server functions return a sanitized projection). Policy allows owner SELECT, but the
-- studio settings page reads through a server function that explicitly omits the secret.
DROP POLICY IF EXISTS "R2 creds: owner read meta" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner read meta" ON public.studio_r2_credentials
  FOR SELECT TO authenticated USING (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "R2 creds: owner write" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner write" ON public.studio_r2_credentials
  FOR INSERT TO authenticated WITH CHECK (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "R2 creds: owner update" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner update" ON public.studio_r2_credentials
  FOR UPDATE TO authenticated USING (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "R2 creds: owner delete" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner delete" ON public.studio_r2_credentials
  FOR DELETE TO authenticated USING (public.is_studio_owner(studio_id));

-- ===========================================================================
-- EVENTS
-- ===========================================================================
CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id uuid NOT NULL REFERENCES public.studios(id) ON DELETE CASCADE,
  name text NOT NULL,
  client_name text,
  event_date date,
  venue text,
  city text,
  status public.event_status NOT NULL DEFAULT 'upcoming',
  cover_url text,
  tagline text,
  pricing jsonb NOT NULL DEFAULT '{"single": 99, "bundle": 499, "all": 999}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
CREATE INDEX events_studio_idx ON public.events(studio_id, event_date DESC);

DROP POLICY IF EXISTS "Events: owner full" ON public.events; CREATE POLICY "Events: owner full" ON public.events
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

-- Anon guests can read non-sensitive event info (for the landing page) for any event id they have.
-- We don't expose a list endpoint; guests must know the event id.
DROP POLICY IF EXISTS "Events: anon read by id" ON public.events; CREATE POLICY "Events: anon read by id" ON public.events
  FOR SELECT TO anon USING (true);

-- ===========================================================================
-- EVENT PHOTOS
-- ===========================================================================
CREATE TABLE public.event_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  studio_id uuid NOT NULL REFERENCES public.studios(id) ON DELETE CASCADE,
  r2_key text NOT NULL,
  thumb_r2_key text,
  width int,
  height int,
  ratio numeric,
  hidden boolean NOT NULL DEFAULT false,
  featured boolean NOT NULL DEFAULT false,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.event_photos ENABLE ROW LEVEL SECURITY;
CREATE INDEX event_photos_event_idx ON public.event_photos(event_id, uploaded_at DESC);
CREATE INDEX event_photos_studio_idx ON public.event_photos(studio_id, uploaded_at DESC);

DROP POLICY IF EXISTS "Photos: owner full" ON public.event_photos; CREATE POLICY "Photos: owner full" ON public.event_photos
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));
-- Guests never read event_photos directly — they receive matched ids via server functions.

-- ===========================================================================
-- PHOTO FACE DESCRIPTORS (pgvector)
-- ===========================================================================
CREATE TABLE public.photo_face_descriptors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL REFERENCES public.event_photos(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  studio_id uuid NOT NULL REFERENCES public.studios(id) ON DELETE CASCADE,
  descriptor vector(128) NOT NULL,
  bbox jsonb,
  face_index int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.photo_face_descriptors ENABLE ROW LEVEL SECURITY;
CREATE INDEX photo_descriptors_event_idx ON public.photo_face_descriptors(event_id);
CREATE INDEX photo_descriptors_vec_idx
  ON public.photo_face_descriptors
  USING ivfflat (descriptor vector_cosine_ops) WITH (lists = 100);

DROP POLICY IF EXISTS "Descriptors: owner full" ON public.photo_face_descriptors; CREATE POLICY "Descriptors: owner full" ON public.photo_face_descriptors
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

-- ===========================================================================
-- GUEST SESSIONS (device-cookie based, no phone)
-- ===========================================================================
CREATE TABLE public.guest_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  device_cookie text NOT NULL,
  display_name text,
  selfie_descriptor vector(128),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id, device_cookie)
);
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;
CREATE INDEX guest_sessions_device_idx ON public.guest_sessions(device_cookie);

-- Studios can read guest sessions for their own events
DROP POLICY IF EXISTS "Guest sessions: studio read" ON public.guest_sessions; CREATE POLICY "Guest sessions: studio read" ON public.guest_sessions
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = guest_sessions.event_id
      AND public.is_studio_owner(e.studio_id)
  ));
-- Anon guests cannot read/write directly; all access is via server functions
-- (which use the service role and validate the device cookie).

-- ===========================================================================
-- GUEST FACE MATCHES
-- ===========================================================================
CREATE TABLE public.guest_face_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_session_id uuid NOT NULL REFERENCES public.guest_sessions(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  photo_id uuid NOT NULL REFERENCES public.event_photos(id) ON DELETE CASCADE,
  similarity real NOT NULL,
  matched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(guest_session_id, photo_id)
);
ALTER TABLE public.guest_face_matches ENABLE ROW LEVEL SECURITY;
CREATE INDEX guest_matches_session_idx ON public.guest_face_matches(guest_session_id);
CREATE INDEX guest_matches_event_idx ON public.guest_face_matches(event_id);

DROP POLICY IF EXISTS "Matches: studio read" ON public.guest_face_matches; CREATE POLICY "Matches: studio read" ON public.guest_face_matches
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = guest_face_matches.event_id
      AND public.is_studio_owner(e.studio_id)
  ));

-- ===========================================================================
-- PURCHASES (payment wiring comes next step)
-- ===========================================================================
CREATE TABLE public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_session_id uuid NOT NULL REFERENCES public.guest_sessions(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  studio_id uuid NOT NULL REFERENCES public.studios(id) ON DELETE CASCADE,
  photo_ids uuid[] NOT NULL DEFAULT '{}',
  plan public.purchase_plan NOT NULL,
  amount_inr int NOT NULL,
  status public.purchase_status NOT NULL DEFAULT 'pending',
  cashfree_order_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
CREATE INDEX purchases_session_idx ON public.purchases(guest_session_id);
CREATE INDEX purchases_studio_idx ON public.purchases(studio_id, created_at DESC);

DROP POLICY IF EXISTS "Purchases: studio read" ON public.purchases; CREATE POLICY "Purchases: studio read" ON public.purchases
  FOR SELECT TO authenticated
  USING (public.is_studio_owner(studio_id));

-- ===========================================================================
-- AUDIT LOG
-- ===========================================================================
CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id uuid REFERENCES public.studios(id) ON DELETE CASCADE,
  actor uuid,
  action text NOT NULL,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE INDEX audit_studio_idx ON public.audit_log(studio_id, created_at DESC);
DROP POLICY IF EXISTS "Audit: studio read" ON public.audit_log; CREATE POLICY "Audit: studio read" ON public.audit_log
  FOR SELECT TO authenticated
  USING (studio_id IS NULL OR public.is_studio_owner(studio_id));

-- ===========================================================================
-- TIMESTAMPS TRIGGER
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER studios_touch BEFORE UPDATE ON public.studios FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER events_touch BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE TRIGGER r2_touch BEFORE UPDATE ON public.studio_r2_credentials FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ===========================================================================
-- BOOTSTRAP NEW USER (profile + owner role + studio)
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  display_name text;
BEGIN
  display_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(NEW.email, '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    display_name,
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'owner')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.studios (owner_id, name)
  VALUES (NEW.id, COALESCE(display_name, 'My Studio') || ' Studio')
  ON CONFLICT (owner_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ===========================================================================
-- ANALYTICS FUNCTIONS (security-definer, scoped to caller's studio)
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.studio_overview(_studio_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF NOT public.is_studio_owner(_studio_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT jsonb_build_object(
    'events_total', (SELECT COUNT(*) FROM events WHERE studio_id = _studio_id),
    'events_live', (SELECT COUNT(*) FROM events WHERE studio_id = _studio_id AND status = 'live'),
    'photos_total', (SELECT COUNT(*) FROM event_photos WHERE studio_id = _studio_id),
    'guests_total', (
      SELECT COUNT(*) FROM guest_sessions gs
      JOIN events e ON e.id = gs.event_id
      WHERE e.studio_id = _studio_id
    ),
    'matches_total', (
      SELECT COUNT(*) FROM guest_face_matches m
      JOIN events e ON e.id = m.event_id
      WHERE e.studio_id = _studio_id
    ),
    'unlocks_total', (
      SELECT COALESCE(SUM(array_length(photo_ids, 1)), 0)
      FROM purchases WHERE studio_id = _studio_id AND status = 'paid'
    ),
    'revenue_inr', (
      SELECT COALESCE(SUM(amount_inr), 0)
      FROM purchases WHERE studio_id = _studio_id AND status = 'paid'
    )
  ) INTO result;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.event_analytics(_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
  _studio_id uuid;
BEGIN
  SELECT studio_id INTO _studio_id FROM events WHERE id = _event_id;
  IF _studio_id IS NULL OR NOT public.is_studio_owner(_studio_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT jsonb_build_object(
    'photos_uploaded', (SELECT COUNT(*) FROM event_photos WHERE event_id = _event_id),
    'guests_scanned', (SELECT COUNT(*) FROM guest_sessions WHERE event_id = _event_id),
    'guests_matched', (
      SELECT COUNT(DISTINCT guest_session_id) FROM guest_face_matches WHERE event_id = _event_id
    ),
    'unlocks', (
      SELECT COALESCE(SUM(array_length(photo_ids, 1)), 0)
      FROM purchases WHERE event_id = _event_id AND status = 'paid'
    ),
    'revenue_inr', (
      SELECT COALESCE(SUM(amount_inr), 0)
      FROM purchases WHERE event_id = _event_id AND status = 'paid'
    ),
    'spark', (
      SELECT COALESCE(jsonb_agg(c ORDER BY h), '[]'::jsonb) FROM (
        SELECT
          generate_series(0, 23) AS h,
          (
            SELECT COUNT(*) FROM event_photos
            WHERE event_id = _event_id
              AND uploaded_at >= now() - ((23 - g) || ' hours')::interval
              AND uploaded_at <  now() - ((22 - g) || ' hours')::interval
          ) AS c
        FROM generate_series(0, 23) g
      ) s
    )
  ) INTO result;

  RETURN result;
END;
$$;

-- ===========================================================================
-- REALTIME
-- ===========================================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.event_photos;
ALTER PUBLICATION supabase_realtime ADD TABLE public.guest_face_matches;
