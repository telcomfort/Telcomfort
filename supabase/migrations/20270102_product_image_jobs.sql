create table if not exists public.product_image_jobs (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','running','completed','failed')),
  cursor integer not null default 0,
  total integer not null default 0,
  updated_count integer not null default 0,
  skipped_count integer not null default 0,
  failed_count integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists product_image_jobs_status_created_idx
  on public.product_image_jobs (status, created_at);

create unique index if not exists product_image_jobs_one_active
  on public.product_image_jobs ((status))
  where status in ('queued','running');

alter table public.product_image_jobs enable row level security;

drop policy if exists "Admins can create image optimization jobs" on public.product_image_jobs;
create policy "Admins can create image optimization jobs"
  on public.product_image_jobs for insert to authenticated
  with check (
    created_by = auth.uid()
    and exists (select 1 from public.admins a where a.user_id = auth.uid())
  );

drop policy if exists "Admins can read image optimization jobs" on public.product_image_jobs;
create policy "Admins can read image optimization jobs"
  on public.product_image_jobs for select to authenticated
  using (
    created_by = auth.uid()
    and exists (select 1 from public.admins a where a.user_id = auth.uid())
  );

grant select, insert on public.product_image_jobs to authenticated;
grant select, insert, update, delete on public.product_image_jobs to service_role;
