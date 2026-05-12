
-- ===== match_event_faces RPC =====
CREATE OR REPLACE FUNCTION public.match_event_faces(
  _event_id uuid, _descriptor vector, _threshold real DEFAULT 0.62
) RETURNS TABLE(photo_id uuid, similarity real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT ON (d.photo_id) d.photo_id,
    (1 - (d.descriptor <=> _descriptor))::real AS similarity
  FROM public.photo_face_descriptors d
  JOIN public.event_photos p ON p.id = d.photo_id AND p.hidden = false
  WHERE d.event_id = _event_id AND (1 - (d.descriptor <=> _descriptor)) >= _threshold
  ORDER BY d.photo_id, similarity DESC;
$$;
GRANT EXECUTE ON FUNCTION public.match_event_faces(uuid, vector, real) TO anon, authenticated;

-- ===== Monetization enum + event columns =====
DO $$ BEGIN
  CREATE TYPE public.monetization_mode AS ENUM ('pay_per_image','social_contest','free');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS monetization_mode public.monetization_mode NOT NULL DEFAULT 'pay_per_image',
  ADD COLUMN IF NOT EXISTS contest_pool_percent integer NOT NULL DEFAULT 20 CHECK (contest_pool_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS contest_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS prize_title text,
  ADD COLUMN IF NOT EXISTS prize_image_url text,
  ADD COLUMN IF NOT EXISTS contest_frozen boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS contest_frozen_at timestamptz,
  ADD COLUMN IF NOT EXISTS watermark_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz;

-- Validation trigger: ends_at must be on/after starts_at
CREATE OR REPLACE FUNCTION public.events_validate_time_range()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.starts_at IS NOT NULL AND NEW.ends_at IS NOT NULL AND NEW.ends_at < NEW.starts_at THEN
    RAISE EXCEPTION 'ends_at must be on or after starts_at';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_events_validate_time_range ON public.events;
CREATE TRIGGER trg_events_validate_time_range BEFORE INSERT OR UPDATE ON public.events
FOR EACH ROW EXECUTE FUNCTION public.events_validate_time_range();

-- ===== contest_participants =====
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
DROP POLICY IF EXISTS "Participants: studio read" ON public.contest_participants;
DROP POLICY IF EXISTS "Participants: studio read" ON public.contest_participants; CREATE POLICY "Participants: studio read" ON public.contest_participants FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = contest_participants.event_id AND public.is_studio_owner(e.studio_id)));

-- ===== shared_photos =====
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
DROP POLICY IF EXISTS "Shared photos: studio read" ON public.shared_photos;
DROP POLICY IF EXISTS "Shared photos: studio read" ON public.shared_photos; CREATE POLICY "Shared photos: studio read" ON public.shared_photos FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = shared_photos.event_id AND public.is_studio_owner(e.studio_id)));

-- ===== photo_likes =====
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
DROP POLICY IF EXISTS "Likes: studio read" ON public.photo_likes;
DROP POLICY IF EXISTS "Likes: studio read" ON public.photo_likes; CREATE POLICY "Likes: studio read" ON public.photo_likes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = photo_likes.event_id AND public.is_studio_owner(e.studio_id)));

-- ===== prize_payouts =====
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
DROP POLICY IF EXISTS "Payouts: studio read" ON public.prize_payouts;
DROP POLICY IF EXISTS "Payouts: studio read" ON public.prize_payouts; CREATE POLICY "Payouts: studio read" ON public.prize_payouts FOR SELECT TO authenticated
  USING (public.is_studio_owner(studio_id));

-- ===== RPCs =====
CREATE OR REPLACE FUNCTION public.contest_status_for_event(_event_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE ev record; cash_pool integer := 0; payout record;
BEGIN
  SELECT id, monetization_mode, contest_pool_percent, contest_ends_at,
         prize_title, prize_image_url, contest_frozen, contest_frozen_at, event_date
  INTO ev FROM events WHERE id = _event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'event not found'; END IF;
  IF ev.monetization_mode = 'social_contest' THEN
    SELECT COALESCE(SUM(amount_inr * ev.contest_pool_percent / 100), 0)::int INTO cash_pool
      FROM purchases WHERE event_id = _event_id AND status = 'paid';
  END IF;
  SELECT * INTO payout FROM prize_payouts WHERE event_id = _event_id;
  RETURN jsonb_build_object(
    'mode', ev.monetization_mode, 'pool_percent', ev.contest_pool_percent,
    'cash_pool_inr', cash_pool, 'prize_title', ev.prize_title,
    'prize_image_url', ev.prize_image_url, 'ends_at', ev.contest_ends_at,
    'frozen', ev.contest_frozen, 'frozen_at', ev.contest_frozen_at,
    'payout', CASE WHEN payout.id IS NULL THEN NULL ELSE jsonb_build_object(
       'status', payout.status, 'winner_display_name', payout.winner_display_name,
       'cash_amount_inr', payout.cash_amount_inr, 'prize_title', payout.prize_title,
       'paid_at', payout.paid_at) END
  );
END $$;
GRANT EXECUTE ON FUNCTION public.contest_status_for_event(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.leaderboard_for_event(_event_id uuid, _scope text DEFAULT 'all')
RETURNS TABLE(participant_id uuid, guest_session_id uuid, display_name text,
  like_count bigint, first_like_at timestamptz, rank integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH window_start AS (
    SELECT CASE WHEN _scope = 'week' THEN now() - interval '7 days' ELSE 'epoch'::timestamptz END AS s
  ),
  per_share AS (
    SELECT sp.sharer_session_id, pl.liked_at
    FROM shared_photos sp
    LEFT JOIN photo_likes pl ON pl.shared_photo_id = sp.id
      AND pl.liked_at >= (SELECT s FROM window_start)
    WHERE sp.event_id = _event_id AND sp.hidden = false
  ),
  agg AS (
    SELECT cp.id AS participant_id, cp.guest_session_id, cp.display_name,
           COUNT(ps.liked_at) AS like_count, MIN(ps.liked_at) AS first_like_at
    FROM contest_participants cp
    LEFT JOIN per_share ps ON ps.sharer_session_id = cp.guest_session_id
    WHERE cp.event_id = _event_id AND cp.left_at IS NULL
    GROUP BY cp.id, cp.guest_session_id, cp.display_name
  )
  SELECT participant_id, guest_session_id, display_name, like_count, first_like_at,
    (RANK() OVER (ORDER BY like_count DESC, COALESCE(first_like_at, 'infinity'::timestamptz) ASC))::int AS rank
  FROM agg ORDER BY rank ASC, display_name ASC;
$$;
GRANT EXECUTE ON FUNCTION public.leaderboard_for_event(uuid, text) TO anon, authenticated;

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
      WHERE sp.event_id = _event_id AND sp.hidden = false
      GROUP BY sp.sharer_session_id
    ) s ON s.sharer_session_id = cp.guest_session_id
    WHERE cp.event_id = _event_id AND cp.left_at IS NULL
    ORDER BY COALESCE(s.like_count,0) DESC, COALESCE(s.first_like_at, 'infinity'::timestamptz) ASC LIMIT 1;
  IF winner IS NULL THEN out_status := 'pending';
  ELSIF winner.upi_id IS NULL OR length(trim(winner.upi_id)) = 0 THEN out_status := 'awaiting_upi';
  ELSE out_status := 'pending'; END IF;
  INSERT INTO prize_payouts (event_id, studio_id, winner_session_id, winner_display_name,
    winner_upi_id, cash_amount_inr, prize_title, prize_image_url, status)
  VALUES (_event_id, ev.studio_id, winner.guest_session_id, winner.display_name, winner.upi_id,
    cash_pool, ev.prize_title, ev.prize_image_url, out_status)
  ON CONFLICT (event_id) DO UPDATE SET
    winner_session_id = EXCLUDED.winner_session_id,
    winner_display_name = EXCLUDED.winner_display_name,
    winner_upi_id = EXCLUDED.winner_upi_id,
    cash_amount_inr = EXCLUDED.cash_amount_inr,
    prize_title = EXCLUDED.prize_title,
    prize_image_url = EXCLUDED.prize_image_url,
    status = CASE WHEN prize_payouts.status = 'paid' THEN prize_payouts.status ELSE EXCLUDED.status END,
    finalized_at = now()
  RETURNING id INTO payout_id;
  UPDATE events SET contest_frozen = true, contest_frozen_at = COALESCE(contest_frozen_at, now())
   WHERE id = _event_id;
  RETURN jsonb_build_object('payout_id', payout_id,
    'status', (SELECT status FROM prize_payouts WHERE id = payout_id),
    'winner_display_name', winner.display_name, 'winner_upi_id', winner.upi_id,
    'cash_amount_inr', cash_pool);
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

-- ===== request_logs =====
CREATE TABLE IF NOT EXISTS public.request_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier text NOT NULL,
  endpoint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_request_logs_lookup ON public.request_logs (identifier, endpoint, created_at DESC);
ALTER TABLE public.request_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "request_logs: no client access" ON public.request_logs;
DROP POLICY IF EXISTS "request_logs: no client access" ON public.request_logs; CREATE POLICY "request_logs: no client access" ON public.request_logs FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ===== event_photos extras =====
ALTER TABLE public.event_photos ADD COLUMN IF NOT EXISTS file_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS event_photos_event_hash_unique ON public.event_photos(event_id, file_hash) WHERE file_hash IS NOT NULL;

-- ===== Storage buckets =====
INSERT INTO storage.buckets (id, name, public) VALUES ('studio-logos', 'studio-logos', true) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('prize-images', 'prize-images', true) ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Studio logos: public read" ON storage.objects;
CREATE POLICY "Studio logos: public read" ON storage.objects FOR SELECT USING (bucket_id = 'studio-logos');
DROP POLICY IF EXISTS "Studio logos: owner write" ON storage.objects;
CREATE POLICY "Studio logos: owner write" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'studio-logos' AND public.is_studio_owner(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS "Studio logos: owner update" ON storage.objects;
CREATE POLICY "Studio logos: owner update" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'studio-logos' AND public.is_studio_owner(((storage.foldername(name))[1])::uuid));
DROP POLICY IF EXISTS "Studio logos: owner delete" ON storage.objects;
CREATE POLICY "Studio logos: owner delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'studio-logos' AND public.is_studio_owner(((storage.foldername(name))[1])::uuid));

DROP POLICY IF EXISTS "Prize images are publicly readable" ON storage.objects;
CREATE POLICY "Prize images are publicly readable" ON storage.objects FOR SELECT USING (bucket_id = 'prize-images');
DROP POLICY IF EXISTS "Authenticated can upload prize images" ON storage.objects;
CREATE POLICY "Authenticated can upload prize images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'prize-images');
DROP POLICY IF EXISTS "Authenticated can update prize images" ON storage.objects;
CREATE POLICY "Authenticated can update prize images" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'prize-images');
DROP POLICY IF EXISTS "Authenticated can delete prize images" ON storage.objects;
CREATE POLICY "Authenticated can delete prize images" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'prize-images');

-- Realtime
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.shared_photos; EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.photo_likes; EXCEPTION WHEN duplicate_object THEN NULL; WHEN others THEN NULL; END $$;
