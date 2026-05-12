
-- Portfolio albums (one per completed event the studio wants to showcase)
CREATE TABLE public.studio_portfolio_albums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id uuid NOT NULL REFERENCES public.studios(id) ON DELETE CASCADE,
  title text NOT NULL,
  event_date date,
  cover_url text,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_portfolio_albums_studio ON public.studio_portfolio_albums(studio_id);

-- Portfolio images (belong to an album)
CREATE TABLE public.studio_portfolio_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id uuid NOT NULL REFERENCES public.studio_portfolio_albums(id) ON DELETE CASCADE,
  studio_id uuid NOT NULL REFERENCES public.studios(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_portfolio_images_album ON public.studio_portfolio_images(album_id);
CREATE INDEX idx_portfolio_images_studio ON public.studio_portfolio_images(studio_id);

-- Updated-at trigger for albums
CREATE TRIGGER trg_portfolio_albums_updated
BEFORE UPDATE ON public.studio_portfolio_albums
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- RLS
ALTER TABLE public.studio_portfolio_albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_portfolio_images ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Portfolio albums: public read"
  ON public.studio_portfolio_albums FOR SELECT
  TO anon, authenticated USING (true);

CREATE POLICY "Portfolio albums: owner full"
  ON public.studio_portfolio_albums FOR ALL
  TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

CREATE POLICY "Portfolio images: public read"
  ON public.studio_portfolio_images FOR SELECT
  TO anon, authenticated USING (true);

CREATE POLICY "Portfolio images: owner full"
  ON public.studio_portfolio_images FOR ALL
  TO authenticated
  USING (public.is_studio_owner(studio_id))
  WITH CHECK (public.is_studio_owner(studio_id));

-- Storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('studio-portfolio', 'studio-portfolio', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies: public read; owner-only write within their studioId folder
CREATE POLICY "Portfolio storage: public read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'studio-portfolio');

CREATE POLICY "Portfolio storage: owner insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'studio-portfolio'
    AND EXISTS (
      SELECT 1 FROM public.studios s
      WHERE s.id::text = (storage.foldername(name))[1]
        AND s.owner_id = auth.uid()
    )
  );

CREATE POLICY "Portfolio storage: owner update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'studio-portfolio'
    AND EXISTS (
      SELECT 1 FROM public.studios s
      WHERE s.id::text = (storage.foldername(name))[1]
        AND s.owner_id = auth.uid()
    )
  );

CREATE POLICY "Portfolio storage: owner delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'studio-portfolio'
    AND EXISTS (
      SELECT 1 FROM public.studios s
      WHERE s.id::text = (storage.foldername(name))[1]
        AND s.owner_id = auth.uid()
    )
  );
