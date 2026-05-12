-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- ENUMS
DO $$ BEGIN CREATE TYPE public.app_role AS ENUM ('owner', 'admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.event_status AS ENUM ('upcoming', 'live', 'processing', 'completed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.purchase_plan AS ENUM ('single', 'bundle', 'all'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.purchase_status AS ENUM ('pending', 'paid', 'failed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Profiles: owner can read" ON public.profiles; DROP POLICY IF EXISTS "Profiles: owner can read" ON public.profiles; CREATE POLICY "Profiles: owner can read" ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid());
DROP POLICY IF EXISTS "Profiles: owner can update" ON public.profiles; DROP POLICY IF EXISTS "Profiles: owner can update" ON public.profiles; CREATE POLICY "Profiles: owner can update" ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid());

-- USER ROLES
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Roles: user can read own" ON public.user_roles; DROP POLICY IF EXISTS "Roles: user can read own" ON public.user_roles; CREATE POLICY "Roles: user can read own" ON public.user_roles
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

-- STUDIOS
CREATE TABLE IF NOT EXISTS public.studios (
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
DROP POLICY IF EXISTS "Studios: owner can read" ON public.studios; DROP POLICY IF EXISTS "Studios: owner can read" ON public.studios; CREATE POLICY "Studios: owner can read" ON public.studios
  FOR SELECT TO authenticated USING (owner_id = auth.uid());
DROP POLICY IF EXISTS "Studios: owner can update" ON public.studios; DROP POLICY IF EXISTS "Studios: owner can update" ON public.studios; CREATE POLICY "Studios: owner can update" ON public.studios
  FOR UPDATE TO authenticated USING (owner_id = auth.uid());
DROP POLICY IF EXISTS "Studios: anon can read for guest" ON public.studios; DROP POLICY IF EXISTS "Studios: anon can read for guest" ON public.studios; CREATE POLICY "Studios: anon can read for guest" ON public.studios
  FOR SELECT TO anon USING (true);

CREATE OR REPLACE FUNCTION public.is_studio_owner(_studio_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.studios WHERE id = _studio_id AND owner_id = auth.uid())
$$;

-- STUDIO R2 CREDENTIALS
CREATE TABLE IF NOT EXISTS public.studio_r2_credentials (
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
DROP POLICY IF EXISTS "R2 creds: owner read meta" ON public.studio_r2_credentials; DROP POLICY IF EXISTS "R2 creds: owner read meta" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner read meta" ON public.studio_r2_credentials
  FOR SELECT TO authenticated USING (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "R2 creds: owner write" ON public.studio_r2_credentials; DROP POLICY IF EXISTS "R2 creds: owner write" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner write" ON public.studio_r2_credentials
  FOR INSERT TO authenticated WITH CHECK (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "R2 creds: owner update" ON public.studio_r2_credentials; DROP POLICY IF EXISTS "R2 creds: owner update" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner update" ON public.studio_r2_credentials
  FOR UPDATE TO authenticated USING (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "R2 creds: owner delete" ON public.studio_r2_credentials; DROP POLICY IF EXISTS "R2 creds: owner delete" ON public.studio_r2_credentials; CREATE POLICY "R2 creds: owner delete" ON public.studio_r2_credentials
  FOR DELETE TO authenticated USING (public.is_studio_owner(studio_id));

-- EVENTS
CREATE TABLE IF NOT EXISTS public.events (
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
CREATE INDEX IF NOT EXISTS events_studio_idx ON public.events(studio_id, event_date DESC);
DROP POLICY IF EXISTS "Events: owner full" ON public.events; DROP POLICY IF EXISTS "Events: owner full" ON public.events; CREATE POLICY "Events: owner full" ON public.events
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));
DROP POLICY IF EXISTS "Events: anon read by id" ON public.events; DROP POLICY IF EXISTS "Events: anon read by id" ON public.events; CREATE POLICY "Events: anon read by id" ON public.events
  FOR SELECT TO anon USING (true);

-- EVENT PHOTOS
CREATE TABLE IF NOT EXISTS public.event_photos (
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
CREATE INDEX IF NOT EXISTS event_photos_event_idx ON public.event_photos(event_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS event_photos_studio_idx ON public.event_photos(studio_id, uploaded_at DESC);
DROP POLICY IF EXISTS "Photos: owner full" ON public.event_photos; DROP POLICY IF EXISTS "Photos: owner full" ON public.event_photos; CREATE POLICY "Photos: owner full" ON public.event_photos
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

-- PHOTO FACE DESCRIPTORS
CREATE TABLE IF NOT EXISTS public.photo_face_descriptors (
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
CREATE INDEX IF NOT EXISTS photo_descriptors_event_idx ON public.photo_face_descriptors(event_id);
CREATE INDEX IF NOT EXISTS photo_descriptors_vec_idx ON public.photo_face_descriptors
  USING ivfflat (descriptor vector_cosine_ops) WITH (lists = 100);
DROP POLICY IF EXISTS "Descriptors: owner full" ON public.photo_face_descriptors; DROP POLICY IF EXISTS "Descriptors: owner full" ON public.photo_face_descriptors; CREATE POLICY "Descriptors: owner full" ON public.photo_face_descriptors
  FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

-- GUEST SESSIONS
CREATE TABLE IF NOT EXISTS public.guest_sessions (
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
CREATE INDEX IF NOT EXISTS guest_sessions_device_idx ON public.guest_sessions(device_cookie);
DROP POLICY IF EXISTS "Guest sessions: studio read" ON public.guest_sessions; DROP POLICY IF EXISTS "Guest sessions: studio read" ON public.guest_sessions; CREATE POLICY "Guest sessions: studio read" ON public.guest_sessions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.events e WHERE e.id = guest_sessions.event_id AND public.is_studio_owner(e.studio_id)));

-- GUEST FACE MATCHES
CREATE TABLE IF NOT EXISTS public.guest_face_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_session_id uuid NOT NULL REFERENCES public.guest_sessions(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  photo_id uuid NOT NULL REFERENCES public.event_photos(id) ON DELETE CASCADE,
  similarity real NOT NULL,
  matched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(guest_session_id, photo_id)
);
ALTER TABLE public.guest_face_matches ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS guest_matches_session_idx ON public.guest_face_matches(guest_session_id);
CREATE INDEX IF NOT EXISTS guest_matches_event_idx ON public.guest_face_matches(event_id);
DROP POLICY IF EXISTS "Matches: studio read" ON public.guest_face_matches; DROP POLICY IF EXISTS "Matches: studio read" ON public.guest_face_matches; CREATE POLICY "Matches: studio read" ON public.guest_face_matches
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.events e WHERE e.id = guest_face_matches.event_id AND public.is_studio_owner(e.studio_id)));

-- PURCHASES
CREATE TABLE IF NOT EXISTS public.purchases (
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
CREATE INDEX IF NOT EXISTS purchases_session_idx ON public.purchases(guest_session_id);
CREATE INDEX IF NOT EXISTS purchases_studio_idx ON public.purchases(studio_id, created_at DESC);
DROP POLICY IF EXISTS "Purchases: studio read" ON public.purchases; DROP POLICY IF EXISTS "Purchases: studio read" ON public.purchases; CREATE POLICY "Purchases: studio read" ON public.purchases
  FOR SELECT TO authenticated USING (public.is_studio_owner(studio_id));

-- AUDIT LOG
CREATE TABLE IF NOT EXISTS public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id uuid REFERENCES public.studios(id) ON DELETE CASCADE,
  actor uuid,
  action text NOT NULL,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS audit_studio_idx ON public.audit_log(studio_id, created_at DESC);
DROP POLICY IF EXISTS "Audit: studio read" ON public.audit_log; DROP POLICY IF EXISTS "Audit: studio read" ON public.audit_log; CREATE POLICY "Audit: studio read" ON public.audit_log
  FOR SELECT TO authenticated
  USING (studio_id IS NULL OR public.is_studio_owner(studio_id));

-- TIMESTAMPS TRIGGER
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;
DROP TRIGGER IF EXISTS profiles_touch ON public.profiles; CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS studios_touch ON public.studios; CREATE TRIGGER studios_touch BEFORE UPDATE ON public.studios FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS events_touch ON public.events; CREATE TRIGGER events_touch BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS r2_touch ON public.studio_r2_credentials; CREATE TRIGGER r2_touch BEFORE UPDATE ON public.studio_r2_credentials FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- BOOTSTRAP NEW USER
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE display_name text;
BEGIN
  display_name := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1));
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  VALUES (NEW.id, NEW.email, display_name, NEW.raw_user_meta_data->>'avatar_url')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'owner') ON CONFLICT DO NOTHING;
  INSERT INTO public.studios (owner_id, name) VALUES (NEW.id, COALESCE(display_name, 'My Studio') || ' Studio') ON CONFLICT (owner_id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users; CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ANALYTICS
CREATE OR REPLACE FUNCTION public.studio_overview(_studio_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT jsonb_build_object(
    'events_total', (SELECT COUNT(*) FROM events WHERE studio_id = _studio_id),
    'events_live', (SELECT COUNT(*) FROM events WHERE studio_id = _studio_id AND status = 'live'),
    'photos_total', (SELECT COUNT(*) FROM event_photos WHERE studio_id = _studio_id),
    'guests_total', (SELECT COUNT(*) FROM guest_sessions gs JOIN events e ON e.id = gs.event_id WHERE e.studio_id = _studio_id),
    'matches_total', (SELECT COUNT(*) FROM guest_face_matches m JOIN events e ON e.id = m.event_id WHERE e.studio_id = _studio_id),
    'unlocks_total', (SELECT COALESCE(SUM(array_length(photo_ids, 1)), 0) FROM purchases WHERE studio_id = _studio_id AND status = 'paid'),
    'revenue_inr', (SELECT COALESCE(SUM(amount_inr), 0) FROM purchases WHERE studio_id = _studio_id AND status = 'paid')
  ) INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.event_analytics(_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb; _studio_id uuid;
BEGIN
  SELECT studio_id INTO _studio_id FROM events WHERE id = _event_id;
  IF _studio_id IS NULL OR NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT jsonb_build_object(
    'photos_uploaded', (SELECT COUNT(*) FROM event_photos WHERE event_id = _event_id),
    'guests_scanned', (SELECT COUNT(*) FROM guest_sessions WHERE event_id = _event_id),
    'guests_matched', (SELECT COUNT(DISTINCT guest_session_id) FROM guest_face_matches WHERE event_id = _event_id),
    'unlocks', (SELECT COALESCE(SUM(array_length(photo_ids, 1)), 0) FROM purchases WHERE event_id = _event_id AND status = 'paid'),
    'revenue_inr', (SELECT COALESCE(SUM(amount_inr), 0) FROM purchases WHERE event_id = _event_id AND status = 'paid')
  ) INTO result;
  RETURN result;
END;
$$;

-- REALTIME
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.event_photos; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.guest_face_matches; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Lock down internal helpers
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.is_studio_owner(uuid) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.studio_overview(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.event_analytics(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.studio_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.event_analytics(uuid) TO authenticated;

-- R2 credential helpers
CREATE OR REPLACE FUNCTION public.upsert_r2_credentials(
  _studio_id uuid, _account_id text, _access_key_id text, _secret_access_key text,
  _bucket text, _region text, _public_base_url text, _key text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  INSERT INTO public.studio_r2_credentials (studio_id, account_id, access_key_id, secret_access_key_encrypted, bucket, region, public_base_url)
  VALUES (_studio_id, _account_id, _access_key_id, extensions.pgp_sym_encrypt(_secret_access_key, _key), _bucket, COALESCE(_region, 'auto'), _public_base_url)
  ON CONFLICT (studio_id) DO UPDATE SET
    account_id = EXCLUDED.account_id, access_key_id = EXCLUDED.access_key_id,
    secret_access_key_encrypted = EXCLUDED.secret_access_key_encrypted,
    bucket = EXCLUDED.bucket, region = EXCLUDED.region,
    public_base_url = EXCLUDED.public_base_url, updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.decrypt_r2_secret(_studio_id uuid, _key text)
RETURNS TABLE (account_id text, access_key_id text, secret_access_key text, bucket text, region text, public_base_url text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT c.account_id, c.access_key_id, extensions.pgp_sym_decrypt(c.secret_access_key_encrypted, _key)::text,
    c.bucket, c.region, c.public_base_url
  FROM public.studio_r2_credentials c WHERE c.studio_id = _studio_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.upsert_r2_credentials(uuid, text, text, text, text, text, text, text) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.decrypt_r2_secret(uuid, text) FROM anon, authenticated, public;

-- Face matching
CREATE OR REPLACE FUNCTION public.match_event_faces(_event_id uuid, _descriptor vector, _threshold real DEFAULT 0.62)
RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT ON (d.photo_id) d.photo_id, (1 - (d.descriptor <=> _descriptor))::real AS similarity
  FROM public.photo_face_descriptors d
  JOIN public.event_photos p ON p.id = d.photo_id AND p.hidden = false
  WHERE d.event_id = _event_id AND (1 - (d.descriptor <=> _descriptor)) >= _threshold
  ORDER BY d.photo_id, similarity DESC;
$$;
GRANT EXECUTE ON FUNCTION public.match_event_faces(uuid, vector, real) TO anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_am WHERE amname = 'hnsw') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS photo_face_descriptors_descriptor_hnsw
             ON public.photo_face_descriptors USING hnsw (descriptor vector_cosine_ops)';
  END IF;
END$$;
