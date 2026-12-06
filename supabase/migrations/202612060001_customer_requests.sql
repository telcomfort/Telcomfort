create table if not exists public.customer_requests (
  id uuid primary key default gen_random_uuid(),
  model text not null check (char_length(model) between 1 and 500),
  contact text,
  status text not null default 'new' check (status in ('new','answered','closed')),
  admin_reply text,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

alter table public.customer_requests enable row level security;

grant insert on public.customer_requests to anon;
grant select, update on public.customer_requests to authenticated;

drop policy if exists "Visitors can submit phone requests" on public.customer_requests;
create policy "Visitors can submit phone requests"
on public.customer_requests for insert to anon
with check (char_length(model) between 1 and 500);

drop policy if exists "Admins can read phone requests" on public.customer_requests;
create policy "Admins can read phone requests"
on public.customer_requests for select to authenticated
using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "Admins can update phone requests" on public.customer_requests;
create policy "Admins can update phone requests"
on public.customer_requests for update to authenticated
using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));
