CREATE OR REPLACE FUNCTION public.upsert_r2_credentials(
  _studio_id uuid,
  _account_id text,
  _access_key_id text,
  _secret_access_key text,
  _bucket text,
  _region text,
  _public_base_url text,
  _key text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.is_studio_owner(_studio_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  INSERT INTO public.studio_r2_credentials (
    studio_id, account_id, access_key_id, secret_access_key_encrypted,
    bucket, region, public_base_url
  ) VALUES (
    _studio_id, _account_id, _access_key_id,
    extensions.pgp_sym_encrypt(_secret_access_key, _key),
    _bucket, COALESCE(NULLIF(_region, ''), 'auto'), _public_base_url
  )
  ON CONFLICT (studio_id) DO UPDATE SET
    account_id = EXCLUDED.account_id,
    access_key_id = EXCLUDED.access_key_id,
    secret_access_key_encrypted = EXCLUDED.secret_access_key_encrypted,
    bucket = EXCLUDED.bucket,
    region = EXCLUDED.region,
    public_base_url = EXCLUDED.public_base_url,
    updated_at = now();
END;
$$;

REVOKE EXECUTE ON FUNCTION public.upsert_r2_credentials(uuid, text, text, text, text, text, text, text) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.decrypt_r2_secret(uuid, text) FROM anon, authenticated, public;
