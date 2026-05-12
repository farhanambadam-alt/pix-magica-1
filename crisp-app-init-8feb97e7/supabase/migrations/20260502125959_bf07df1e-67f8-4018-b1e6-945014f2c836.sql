-- Contest enum
DO $$ BEGIN CREATE TYPE public.monetization_mode AS ENUM ('pay_per_image','social_contest','free');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Events extra columns
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS monetization_mode public.monetization_mode NOT NULL DEFAULT 'pay_per_image',
  ADD COLUMN IF NOT EXISTS contest_pool_percent integer NOT NULL DEFAULT 20 CHECK (contest_pool_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS contest_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS prize_title text,
  ADD COLUMN IF NOT EXISTS prize_image_url text,
  ADD COLUMN IF NOT EXISTS contest_frozen boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS contest_frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS end_date date;

-- contest_participants
CREATE TABLE IF NOT EXISTS public.contest_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  guest_session_id uuid NOT NULL,
  display_name text NOT NULL,
  upi_id text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  UNIQUE (event_id, guest_session_id)
);
CREATE INDEX IF NOT EXISTS contest_participants_event_idx ON public.contest_participants(event_id);
ALTER TABLE public.contest_participants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Participants: studio read" ON public.contest_participants; CREATE POLICY "Participants: studio read" ON public.contest_participants FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = contest_participants.event_id AND public.is_studio_owner(e.studio_id)));

-- shared_photos
CREATE TABLE IF NOT EXISTS public.shared_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  photo_id uuid NOT NULL,
  sharer_session_id uuid NOT NULL,
  caption text,
  shared_at timestamptz NOT NULL DEFAULT now(),
  hidden boolean NOT NULL DEFAULT false,
  UNIQUE (event_id, photo_id, sharer_session_id)
);
CREATE INDEX IF NOT EXISTS shared_photos_event_idx ON public.shared_photos(event_id, hidden, shared_at DESC);
CREATE INDEX IF NOT EXISTS shared_photos_sharer_idx ON public.shared_photos(sharer_session_id);
ALTER TABLE public.shared_photos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Shared photos: studio read" ON public.shared_photos; CREATE POLICY "Shared photos: studio read" ON public.shared_photos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = shared_photos.event_id AND public.is_studio_owner(e.studio_id)));

-- photo_likes
CREATE TABLE IF NOT EXISTS public.photo_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  shared_photo_id uuid NOT NULL,
  liker_session_id uuid NOT NULL,
  liked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shared_photo_id, liker_session_id)
);
CREATE INDEX IF NOT EXISTS photo_likes_event_idx ON public.photo_likes(event_id);
CREATE INDEX IF NOT EXISTS photo_likes_shared_idx ON public.photo_likes(shared_photo_id);
ALTER TABLE public.photo_likes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Likes: studio read" ON public.photo_likes; CREATE POLICY "Likes: studio read" ON public.photo_likes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = photo_likes.event_id AND public.is_studio_owner(e.studio_id)));

-- prize_payouts
CREATE TABLE IF NOT EXISTS public.prize_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL UNIQUE,
  studio_id uuid NOT NULL,
  winner_session_id uuid,
  winner_display_name text,
  winner_upi_id text,
  cash_amount_inr integer NOT NULL DEFAULT 0,
  prize_title text,
  prize_image_url text,
  status text NOT NULL DEFAULT 'pending',
  finalized_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
ALTER TABLE public.prize_payouts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Payouts: studio read" ON public.prize_payouts; CREATE POLICY "Payouts: studio read" ON public.prize_payouts FOR SELECT TO authenticated
  USING (public.is_studio_owner(studio_id));

DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.shared_photos;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.photo_likes;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- contest_status_for_event
CREATE OR REPLACE FUNCTION public.contest_status_for_event(_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE ev record; cash_pool integer := 0; payout record;
BEGIN
  SELECT id, monetization_mode, contest_pool_percent, contest_ends_at, prize_title, prize_image_url,
         contest_frozen, contest_frozen_at, event_date
  INTO ev FROM events WHERE id = _event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'event not found'; END IF;
  IF ev.monetization_mode = 'social_contest' THEN
    SELECT COALESCE(SUM(amount_inr * ev.contest_pool_percent / 100), 0)::int INTO cash_pool
      FROM purchases WHERE event_id = _event_id AND status = 'paid';
  END IF;
  SELECT * INTO payout FROM prize_payouts WHERE event_id = _event_id;
  RETURN jsonb_build_object(
    'mode', ev.monetization_mode, 'pool_percent', ev.contest_pool_percent, 'cash_pool_inr', cash_pool,
    'prize_title', ev.prize_title, 'prize_image_url', ev.prize_image_url, 'ends_at', ev.contest_ends_at,
    'frozen', ev.contest_frozen, 'frozen_at', ev.contest_frozen_at,
    'payout', CASE WHEN payout.id IS NULL THEN NULL ELSE jsonb_build_object(
      'status', payout.status, 'winner_display_name', payout.winner_display_name,
      'cash_amount_inr', payout.cash_amount_inr, 'prize_title', payout.prize_title, 'paid_at', payout.paid_at
    ) END
  );
END $$;
GRANT EXECUTE ON FUNCTION public.contest_status_for_event(uuid) TO anon, authenticated;

-- leaderboard_for_event
CREATE OR REPLACE FUNCTION public.leaderboard_for_event(_event_id uuid, _scope text DEFAULT 'all')
RETURNS TABLE(participant_id uuid, guest_session_id uuid, display_name text, like_count bigint, first_like_at timestamptz, rank integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH window_start AS (SELECT CASE WHEN _scope = 'week' THEN now() - interval '7 days' ELSE 'epoch'::timestamptz END AS s),
  per_share AS (
    SELECT sp.sharer_session_id, pl.liked_at FROM shared_photos sp
    LEFT JOIN photo_likes pl ON pl.shared_photo_id = sp.id AND pl.liked_at >= (SELECT s FROM window_start)
    WHERE sp.event_id = _event_id AND sp.hidden = false
  ),
  agg AS (
    SELECT cp.id AS participant_id, cp.guest_session_id, cp.display_name,
           COUNT(ps.liked_at) AS like_count, MIN(ps.liked_at) AS first_like_at
    FROM contest_participants cp LEFT JOIN per_share ps ON ps.sharer_session_id = cp.guest_session_id
    WHERE cp.event_id = _event_id AND cp.left_at IS NULL
    GROUP BY cp.id, cp.guest_session_id, cp.display_name
  )
  SELECT participant_id, guest_session_id, display_name, like_count, first_like_at,
    (RANK() OVER (ORDER BY like_count DESC, COALESCE(first_like_at, 'infinity'::timestamptz) ASC))::int AS rank
  FROM agg ORDER BY rank ASC, display_name ASC;
$$;
GRANT EXECUTE ON FUNCTION public.leaderboard_for_event(uuid, text) TO anon, authenticated;

-- finalize_contest_winner
CREATE OR REPLACE FUNCTION public.finalize_contest_winner(_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ev record; winner record; cash_pool integer := 0; out_status text; payout_id uuid;
BEGIN
  SELECT id, studio_id, monetization_mode, contest_pool_percent, prize_title, prize_image_url
    INTO ev FROM events WHERE id = _event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'event not found'; END IF;
  IF NOT public.is_studio_owner(ev.studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF ev.monetization_mode <> 'social_contest' THEN RAISE EXCEPTION 'event is not in social contest mode'; END IF;
  SELECT COALESCE(SUM(amount_inr * ev.contest_pool_percent / 100), 0)::int INTO cash_pool
    FROM purchases WHERE event_id = _event_id AND status = 'paid';
  SELECT cp.guest_session_id, cp.display_name, cp.upi_id INTO winner
    FROM contest_participants cp
    LEFT JOIN (
      SELECT sp.sharer_session_id, COUNT(pl.id) AS like_count, MIN(pl.liked_at) AS first_like_at
      FROM shared_photos sp LEFT JOIN photo_likes pl ON pl.shared_photo_id = sp.id
      WHERE sp.event_id = _event_id AND sp.hidden = false GROUP BY sp.sharer_session_id
    ) s ON s.sharer_session_id = cp.guest_session_id
    WHERE cp.event_id = _event_id AND cp.left_at IS NULL
    ORDER BY COALESCE(s.like_count,0) DESC, COALESCE(s.first_like_at, 'infinity'::timestamptz) ASC LIMIT 1;
  IF winner IS NULL THEN out_status := 'pending';
  ELSIF winner.upi_id IS NULL OR length(trim(winner.upi_id)) = 0 THEN out_status := 'awaiting_upi';
  ELSE out_status := 'pending'; END IF;
  INSERT INTO prize_payouts (event_id, studio_id, winner_session_id, winner_display_name, winner_upi_id, cash_amount_inr, prize_title, prize_image_url, status)
  VALUES (_event_id, ev.studio_id, winner.guest_session_id, winner.display_name, winner.upi_id, cash_pool, ev.prize_title, ev.prize_image_url, out_status)
  ON CONFLICT (event_id) DO UPDATE SET
    winner_session_id = EXCLUDED.winner_session_id, winner_display_name = EXCLUDED.winner_display_name,
    winner_upi_id = EXCLUDED.winner_upi_id, cash_amount_inr = EXCLUDED.cash_amount_inr,
    prize_title = EXCLUDED.prize_title, prize_image_url = EXCLUDED.prize_image_url,
    status = CASE WHEN prize_payouts.status = 'paid' THEN prize_payouts.status ELSE EXCLUDED.status END,
    finalized_at = now()
  RETURNING id INTO payout_id;
  UPDATE events SET contest_frozen = true, contest_frozen_at = COALESCE(contest_frozen_at, now()) WHERE id = _event_id;
  RETURN jsonb_build_object('payout_id', payout_id, 'status', (SELECT status FROM prize_payouts WHERE id = payout_id),
    'winner_display_name', winner.display_name, 'winner_upi_id', winner.upi_id, 'cash_amount_inr', cash_pool);
END $$;
GRANT EXECUTE ON FUNCTION public.finalize_contest_winner(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_prize_paid(_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _studio_id uuid;
BEGIN
  SELECT studio_id INTO _studio_id FROM events WHERE id = _event_id;
  IF NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  UPDATE prize_payouts SET status = 'paid', paid_at = now() WHERE event_id = _event_id;
END $$;
GRANT EXECUTE ON FUNCTION public.mark_prize_paid(uuid) TO authenticated;

-- event_photos extra cols
ALTER TABLE public.event_photos
  ADD COLUMN IF NOT EXISTS searchable boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS no_face boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS process_error text,
  ADD COLUMN IF NOT EXISTS process_attempts smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'pending';
CREATE INDEX IF NOT EXISTS event_photos_searchable_idx ON public.event_photos (event_id, searchable);
CREATE INDEX IF NOT EXISTS event_photos_pending_idx ON public.event_photos (event_id) WHERE searchable = false AND no_face = false;
CREATE INDEX IF NOT EXISTS idx_event_photos_processing_status ON public.event_photos(processing_status);

CREATE OR REPLACE FUNCTION public.match_event_faces_multi(_event_id uuid, _descriptors vector[], _threshold real DEFAULT 0.62)
RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH per AS (
    SELECT d.photo_id, MAX(1 - (d.descriptor <=> u.q))::real AS similarity
    FROM public.photo_face_descriptors d
    JOIN public.event_photos p ON p.id = d.photo_id AND p.hidden = false
    CROSS JOIN LATERAL unnest(_descriptors) AS u(q)
    WHERE d.event_id = _event_id GROUP BY d.photo_id
  )
  SELECT photo_id, similarity FROM per WHERE similarity >= _threshold ORDER BY similarity DESC;
$$;
GRANT EXECUTE ON FUNCTION public.match_event_faces_multi(uuid, vector[], real) TO anon, authenticated;

-- Rekognition config + photo_faces
CREATE TABLE IF NOT EXISTS public.rekognition_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id text NOT NULL,
  studio_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rekognition_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rekognition_config: no client access" ON public.rekognition_config; CREATE POLICY "rekognition_config: no client access" ON public.rekognition_config
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);
CREATE UNIQUE INDEX IF NOT EXISTS rekognition_config_studio_id_key ON public.rekognition_config(studio_id) WHERE studio_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.photo_faces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id uuid NOT NULL,
  event_id uuid NOT NULL,
  studio_id uuid NOT NULL,
  face_index integer NOT NULL DEFAULT 0,
  rk_face_id text,
  rk_external_id text,
  rk_image_id text,
  box_x real, box_y real, box_width real, box_height real,
  confidence_score real,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_photo_faces_rk_face_id ON public.photo_faces(rk_face_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_photo_id ON public.photo_faces(photo_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_event_id ON public.photo_faces(event_id);
CREATE INDEX IF NOT EXISTS idx_photo_faces_event_face ON public.photo_faces(event_id, rk_face_id) WHERE rk_face_id IS NOT NULL;
ALTER TABLE public.photo_faces ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "photo_faces: studio owner full" ON public.photo_faces; CREATE POLICY "photo_faces: studio owner full" ON public.photo_faces FOR ALL TO authenticated
  USING (public.is_studio_owner(studio_id)) WITH CHECK (public.is_studio_owner(studio_id));

CREATE OR REPLACE FUNCTION public.match_event_photos_by_face_ids(_event_id uuid, _face_ids text[], _similarities real[])
RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH inputs AS (SELECT unnest(_face_ids) AS face_id, unnest(_similarities) AS sim),
  joined AS (
    SELECT pf.photo_id, MAX(i.sim)::real AS sim
    FROM inputs i JOIN public.photo_faces pf ON pf.rk_face_id = i.face_id
    JOIN public.event_photos p ON p.id = pf.photo_id AND p.hidden = false
    WHERE pf.event_id = _event_id GROUP BY pf.photo_id
  )
  SELECT photo_id, sim AS similarity FROM joined ORDER BY sim DESC;
$$;
GRANT EXECUTE ON FUNCTION public.match_event_photos_by_face_ids(uuid, text[], real[]) TO authenticated;

-- Update R2 functions to allow service_role
CREATE OR REPLACE FUNCTION public.decrypt_r2_secret(_studio_id uuid, _key text)
RETURNS TABLE (account_id text, access_key_id text, secret_access_key text, bucket text, region text, public_base_url text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT c.account_id, c.access_key_id, extensions.pgp_sym_decrypt(c.secret_access_key_encrypted, _key)::text,
    c.bucket, c.region, c.public_base_url
  FROM public.studio_r2_credentials c WHERE c.studio_id = _studio_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.decrypt_r2_secret(uuid, text) FROM anon, authenticated, public;

CREATE OR REPLACE FUNCTION public.upsert_r2_credentials(
  _studio_id uuid, _account_id text, _access_key_id text, _secret_access_key text,
  _bucket text, _region text, _public_base_url text, _key text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.is_studio_owner(_studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  INSERT INTO public.studio_r2_credentials (studio_id, account_id, access_key_id, secret_access_key_encrypted, bucket, region, public_base_url)
  VALUES (_studio_id, _account_id, _access_key_id, extensions.pgp_sym_encrypt(_secret_access_key, _key), _bucket, COALESCE(NULLIF(_region, ''), 'auto'), _public_base_url)
  ON CONFLICT (studio_id) DO UPDATE SET
    account_id = EXCLUDED.account_id, access_key_id = EXCLUDED.access_key_id,
    secret_access_key_encrypted = EXCLUDED.secret_access_key_encrypted,
    bucket = EXCLUDED.bucket, region = EXCLUDED.region,
    public_base_url = EXCLUDED.public_base_url, updated_at = now();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.upsert_r2_credentials(uuid, text, text, text, text, text, text, text) FROM anon, authenticated, public;
