DROP POLICY IF EXISTS "Portfolio storage: owner insert" ON storage.objects;
DROP POLICY IF EXISTS "Portfolio storage: owner update" ON storage.objects;
DROP POLICY IF EXISTS "Portfolio storage: owner delete" ON storage.objects;

CREATE POLICY "Portfolio storage: owner insert"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'studio-portfolio'
  AND public.is_studio_owner(((storage.foldername(storage.objects.name))[1])::uuid)
);

CREATE POLICY "Portfolio storage: owner update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'studio-portfolio'
  AND public.is_studio_owner(((storage.foldername(storage.objects.name))[1])::uuid)
)
WITH CHECK (
  bucket_id = 'studio-portfolio'
  AND public.is_studio_owner(((storage.foldername(storage.objects.name))[1])::uuid)
);

CREATE POLICY "Portfolio storage: owner delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'studio-portfolio'
  AND public.is_studio_owner(((storage.foldername(storage.objects.name))[1])::uuid)
);
