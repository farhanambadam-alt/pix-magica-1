alter table public.cleanup_runs
  add column if not exists skipped boolean not null default false;
