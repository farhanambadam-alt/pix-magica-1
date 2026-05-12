-- 1) profiles: allow user to insert/update own row
CREATE POLICY "Profiles: owner can insert"
ON public.profiles
FOR INSERT
TO authenticated
WITH CHECK (id = auth.uid());

-- 2) Allow service_role to bypass is_studio_owner check inside the R2 RPCs
CREATE OR REPLACE FUNCTION public.decrypt_r2_secret(_studio_id uuid, _key text)
 RETURNS TABLE(account_id text, access_key_id text, secret_access_key text, bucket text, region text, public_base_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_studio_owner(_studio_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY SELECT c.account_id, c.access_key_id,
    extensions.pgp_sym_decrypt(c.secret_access_key_encrypted, _key)::text,
    c.bucket, c.region, c.public_base_url
  FROM public.studio_r2_credentials c WHERE c.studio_id = _studio_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.upsert_r2_credentials(_studio_id uuid, _account_id text, _access_key_id text, _secret_access_key text, _bucket text, _region text, _public_base_url text, _key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_studio_owner(_studio_id) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  INSERT INTO public.studio_r2_credentials (studio_id, account_id, access_key_id, secret_access_key_encrypted, bucket, region, public_base_url)
  VALUES (_studio_id, _account_id, _access_key_id, extensions.pgp_sym_encrypt(_secret_access_key, _key), _bucket, COALESCE(_region, 'auto'), _public_base_url)
  ON CONFLICT (studio_id) DO UPDATE SET account_id = EXCLUDED.account_id, access_key_id = EXCLUDED.access_key_id,
    secret_access_key_encrypted = EXCLUDED.secret_access_key_encrypted, bucket = EXCLUDED.bucket,
    region = EXCLUDED.region, public_base_url = EXCLUDED.public_base_url, updated_at = now();
END; $function$;
