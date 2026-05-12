
REVOKE EXECUTE ON FUNCTION public.upsert_r2_credentials(uuid, text, text, text, text, text, text, text) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.decrypt_r2_secret(uuid, text) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.studio_overview(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.event_analytics(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.studio_overview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.event_analytics(uuid) TO authenticated;
