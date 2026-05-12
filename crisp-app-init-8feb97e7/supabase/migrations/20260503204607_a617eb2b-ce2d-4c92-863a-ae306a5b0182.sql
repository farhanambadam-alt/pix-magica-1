
-- Tighten prize-images storage policies (require {studioId}/... path)
DROP POLICY IF EXISTS "Authenticated can upload prize images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can update prize images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated can delete prize images" ON storage.objects;

CREATE POLICY "Prize images: studio owner insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'prize-images'
  AND EXISTS (
    SELECT 1 FROM public.studios s
    WHERE s.owner_id = auth.uid()
      AND (storage.foldername(storage.objects.name))[1] = s.id::text
  )
);

CREATE POLICY "Prize images: studio owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'prize-images'
  AND EXISTS (
    SELECT 1 FROM public.studios s
    WHERE s.owner_id = auth.uid()
      AND (storage.foldername(storage.objects.name))[1] = s.id::text
  )
);

CREATE POLICY "Prize images: studio owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'prize-images'
  AND EXISTS (
    SELECT 1 FROM public.studios s
    WHERE s.owner_id = auth.uid()
      AND (storage.foldername(storage.objects.name))[1] = s.id::text
  )
);

-- Fix portfolio storage ownership check (was comparing s.id to folder of s.name)
DROP POLICY IF EXISTS "Portfolio storage: owner insert" ON storage.objects;
DROP POLICY IF EXISTS "Portfolio storage: owner update" ON storage.objects;
DROP POLICY IF EXISTS "Portfolio storage: owner delete" ON storage.objects;

CREATE POLICY "Portfolio storage: owner insert"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'studio-portfolio'
  AND EXISTS (
    SELECT 1 FROM public.studios s
    WHERE s.owner_id = auth.uid()
      AND (storage.foldername(storage.objects.name))[1] = s.id::text
  )
);

CREATE POLICY "Portfolio storage: owner update"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'studio-portfolio'
  AND EXISTS (
    SELECT 1 FROM public.studios s
    WHERE s.owner_id = auth.uid()
      AND (storage.foldername(storage.objects.name))[1] = s.id::text
  )
);

CREATE POLICY "Portfolio storage: owner delete"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'studio-portfolio'
  AND EXISTS (
    SELECT 1 FROM public.studios s
    WHERE s.owner_id = auth.uid()
      AND (storage.foldername(storage.objects.name))[1] = s.id::text
  )
);

-- Restrict audit_log reads to studio-scoped rows only
DROP POLICY IF EXISTS "Audit: studio read" ON public.audit_log;
CREATE POLICY "Audit: studio read"
ON public.audit_log FOR SELECT TO authenticated
USING (studio_id IS NOT NULL AND public.is_studio_owner(studio_id));
