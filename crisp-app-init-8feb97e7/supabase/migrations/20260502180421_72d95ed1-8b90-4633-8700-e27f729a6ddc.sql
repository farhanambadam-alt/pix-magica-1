create or replace function public.try_lock(key bigint)
returns boolean
language sql
volatile
security definer
set search_path = public
as $$
  select pg_try_advisory_lock(key);
$$;

create or replace function public.try_unlock(key bigint)
returns boolean
language sql
volatile
security definer
set search_path = public
as $$
  select pg_advisory_unlock(key);
$$;

revoke all on function public.try_lock(bigint) from public, anon, authenticated;
revoke all on function public.try_unlock(bigint) from public, anon, authenticated;
grant execute on function public.try_lock(bigint) to service_role;
grant execute on function public.try_unlock(bigint) to service_role;
