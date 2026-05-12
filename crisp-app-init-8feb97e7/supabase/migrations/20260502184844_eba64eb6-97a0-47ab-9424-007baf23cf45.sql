create table if not exists public.request_logs (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  endpoint text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_request_logs_lookup
  on public.request_logs (identifier, endpoint, created_at desc);

alter table public.request_logs enable row level security;

create policy "request_logs: no client access"
  on public.request_logs
  for all
  to anon, authenticated
  using (false)
  with check (false);
