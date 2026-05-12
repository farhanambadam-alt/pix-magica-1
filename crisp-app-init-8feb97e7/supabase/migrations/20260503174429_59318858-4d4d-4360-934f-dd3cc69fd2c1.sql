-- Restrict direct execution of SECURITY DEFINER helpers to the roles that need them.
-- Public guest matching remains available for unauthenticated guest flows; owner-only helpers require authenticated users.

REVOKE ALL ON FUNCTION public.contest_status_for_event(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_contest_winner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leaderboard_for_event(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_prize_paid(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.try_lock(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_lock(bigint) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.contest_status_for_event(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_contest_winner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leaderboard_for_event(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_prize_paid(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.try_lock(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_lock(bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.studio_overview(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.event_analytics(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_r2_credentials(uuid, text, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decrypt_r2_secret(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.studio_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.event_analytics(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_r2_credentials(uuid, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decrypt_r2_secret(uuid, text) TO authenticated;

-- Keep guest matching RPCs public because the guest gallery flow is public by design.
GRANT EXECUTE ON FUNCTION public.match_event_faces(uuid, vector, real) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_event_faces_multi(uuid, vector[], real) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_event_photos_by_face_ids(uuid, text[], real[]) TO anon, authenticated;

-- Internal helpers are only used inside policies/triggers and should not be directly callable.
REVOKE ALL ON FUNCTION public.has_role(uuid, app_role) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_studio_owner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Explicitly document cleanup_runs as server-maintenance only.
DROP POLICY IF EXISTS "cleanup_runs: no client access" ON public.cleanup_runs;
CREATE POLICY "cleanup_runs: no client access"
ON public.cleanup_runs
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);
