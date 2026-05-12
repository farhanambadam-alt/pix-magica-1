GRANT EXECUTE ON FUNCTION public.is_studio_owner(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_studio_owner(uuid) FROM anon;
