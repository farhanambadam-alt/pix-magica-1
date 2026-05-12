-- Fix: touch_updated_at missing search_path
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Revoke direct EXECUTE on internal SECURITY DEFINER helpers.
-- They are still used inside RLS policies (the policy runs as table owner) and
-- inside other server functions, but cannot be called over PostgREST.
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.is_studio_owner(uuid) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, public;

-- Analytics functions ARE meant to be called by signed-in studio owners over RPC.
-- Lock them down to authenticated only (no anon).
REVOKE EXECUTE ON FUNCTION public.studio_overview(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.event_analytics(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.studio_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.event_analytics(uuid) TO authenticated;
