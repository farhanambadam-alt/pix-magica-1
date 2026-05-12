CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.is_studio_owner(uuid) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.studio_overview(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.event_analytics(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.studio_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.event_analytics(uuid) TO authenticated;
