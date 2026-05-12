
-- Ensure the trigger that auto-creates profile + studio + role exists on auth.users.
-- Without this, Google/email signups do not create a public.studios row, which
-- causes "Studio not found for current user" everywhere downstream.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- Backfill: create profile/role/studio for any existing auth user that is missing them.
INSERT INTO public.profiles (id, email, full_name, avatar_url)
SELECT
  u.id,
  u.email,
  COALESCE(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(u.email, '@', 1)
  ),
  u.raw_user_meta_data->>'avatar_url'
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'owner'::app_role
FROM auth.users u
LEFT JOIN public.user_roles r ON r.user_id = u.id AND r.role = 'owner'::app_role
WHERE r.id IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.studios (owner_id, name)
SELECT
  u.id,
  COALESCE(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(u.email, '@', 1),
    'My'
  ) || ' Studio'
FROM auth.users u
LEFT JOIN public.studios s ON s.owner_id = u.id
WHERE s.id IS NULL
ON CONFLICT (owner_id) DO NOTHING;
