-- Add description to portfolio albums + video/media support to portfolio images
ALTER TABLE public.studio_portfolio_albums
  ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.studio_portfolio_images
  ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT 'image',
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.studio_portfolio_images
  DROP CONSTRAINT IF EXISTS studio_portfolio_images_media_type_check;
ALTER TABLE public.studio_portfolio_images
  ADD CONSTRAINT studio_portfolio_images_media_type_check
  CHECK (media_type IN ('image', 'video'));
