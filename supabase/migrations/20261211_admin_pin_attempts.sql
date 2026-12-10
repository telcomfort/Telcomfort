create table if not exists public.admin_pin_attempts (
  ip_hash text primary key,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz
);

alter table public.admin_pin_attempts enable row level security;

revoke all on table public.admin_pin_attempts from anon, authenticated;
grant all on table public.admin_pin_attempts to service_role;
