CREATE OR REPLACE FUNCTION public.leaderboard_for_event(_event_id uuid, _scope text DEFAULT 'all'::text)
RETURNS TABLE(participant_id uuid, guest_session_id uuid, display_name text, like_count bigint, first_like_at timestamp with time zone, rank integer)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH window_start AS (
    SELECT CASE WHEN _scope = 'week' THEN now() - interval '7 days' ELSE 'epoch'::timestamptz END AS s
  ),
  session_groups AS (
    SELECT id AS session_id, COALESCE(identity_id, id) AS group_id
    FROM public.guest_sessions
    WHERE event_id = _event_id
  ),
  participants AS (
    SELECT DISTINCT ON (sg.group_id)
      cp.id AS participant_id,
      cp.guest_session_id,
      cp.display_name,
      sg.group_id,
      cp.joined_at
    FROM public.contest_participants cp
    JOIN session_groups sg ON sg.session_id = cp.guest_session_id
    WHERE cp.event_id = _event_id AND cp.left_at IS NULL
    ORDER BY sg.group_id, cp.joined_at DESC
  ),
  shares AS (
    SELECT sp.id AS shared_photo_id, sg.group_id AS sharer_group_id
    FROM public.shared_photos sp
    JOIN session_groups sg ON sg.session_id = sp.sharer_session_id
    WHERE sp.event_id = _event_id AND sp.hidden = false
  ),
  dedup_likes AS (
    SELECT DISTINCT
      s.sharer_group_id,
      pl.shared_photo_id,
      COALESCE(liker_sg.group_id, pl.liker_session_id) AS liker_group_id,
      pl.liked_at
    FROM shares s
    JOIN public.photo_likes pl ON pl.shared_photo_id = s.shared_photo_id
    LEFT JOIN session_groups liker_sg ON liker_sg.session_id = pl.liker_session_id
    WHERE pl.event_id = _event_id
      AND pl.liked_at >= (SELECT s FROM window_start)
  ),
  agg AS (
    SELECT
      p.participant_id,
      p.guest_session_id,
      p.display_name,
      COUNT(DISTINCT (dl.shared_photo_id::text || ':' || dl.liker_group_id::text)) AS like_count,
      MIN(dl.liked_at) AS first_like_at
    FROM participants p
    LEFT JOIN dedup_likes dl ON dl.sharer_group_id = p.group_id
    GROUP BY p.participant_id, p.guest_session_id, p.display_name
  )
  SELECT participant_id, guest_session_id, display_name, like_count, first_like_at,
    (RANK() OVER (ORDER BY like_count DESC, COALESCE(first_like_at, 'infinity'::timestamptz) ASC))::int AS rank
  FROM agg
  ORDER BY rank ASC, display_name ASC;
$function$;

CREATE OR REPLACE FUNCTION public.finalize_contest_winner(_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE ev record; winner record; cash_pool integer := 0; out_status text; payout_id uuid;
BEGIN
  SELECT id, studio_id, monetization_mode, contest_pool_percent, prize_title, prize_image_url
    INTO ev FROM events WHERE id = _event_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'event not found'; END IF;
  IF NOT public.is_studio_owner(ev.studio_id) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF ev.monetization_mode <> 'social_contest' THEN RAISE EXCEPTION 'event is not in social contest mode'; END IF;

  SELECT COALESCE(SUM(amount_inr * ev.contest_pool_percent / 100), 0)::int INTO cash_pool
    FROM purchases WHERE event_id = _event_id AND status = 'paid';

  WITH session_groups AS (
    SELECT id AS session_id, COALESCE(identity_id, id) AS group_id
    FROM guest_sessions
    WHERE event_id = _event_id
  ),
  participants AS (
    SELECT DISTINCT ON (sg.group_id)
      cp.guest_session_id,
      cp.display_name,
      cp.upi_id,
      sg.group_id,
      cp.joined_at
    FROM contest_participants cp
    JOIN session_groups sg ON sg.session_id = cp.guest_session_id
    WHERE cp.event_id = _event_id AND cp.left_at IS NULL
    ORDER BY sg.group_id, cp.joined_at DESC
  ),
  shares AS (
    SELECT sp.id AS shared_photo_id, sg.group_id AS sharer_group_id
    FROM shared_photos sp
    JOIN session_groups sg ON sg.session_id = sp.sharer_session_id
    WHERE sp.event_id = _event_id AND sp.hidden = false
  ),
  dedup_likes AS (
    SELECT DISTINCT
      s.sharer_group_id,
      pl.shared_photo_id,
      COALESCE(liker_sg.group_id, pl.liker_session_id) AS liker_group_id,
      pl.liked_at
    FROM shares s
    JOIN photo_likes pl ON pl.shared_photo_id = s.shared_photo_id
    LEFT JOIN session_groups liker_sg ON liker_sg.session_id = pl.liker_session_id
    WHERE pl.event_id = _event_id
  ),
  scores AS (
    SELECT
      p.guest_session_id,
      p.display_name,
      p.upi_id,
      COUNT(DISTINCT (dl.shared_photo_id::text || ':' || dl.liker_group_id::text)) AS like_count,
      MIN(dl.liked_at) AS first_like_at
    FROM participants p
    LEFT JOIN dedup_likes dl ON dl.sharer_group_id = p.group_id
    GROUP BY p.guest_session_id, p.display_name, p.upi_id
  )
  SELECT guest_session_id, display_name, upi_id INTO winner
  FROM scores
  ORDER BY like_count DESC, COALESCE(first_like_at, 'infinity'::timestamptz) ASC
  LIMIT 1;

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
END;
$function$;
