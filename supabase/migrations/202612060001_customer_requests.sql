create extension if not exists pgcrypto;

create table if not exists public.customer_requests (
  id uuid primary key default gen_random_uuid(),
  access_code text not null unique default encode(gen_random_bytes(6), 'hex'),
  model text not null check (char_length(model) between 1 and 500),
  contact text,
  status text not null default 'new' check (status in ('new','answered','closed')),
  admin_reply text,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

alter table public.customer_requests enable row level security;
grant select, update on public.customer_requests to authenticated;

drop policy if exists "Visitors can submit phone requests" on public.customer_requests;
drop policy if exists "Admins can read phone requests" on public.customer_requests;
create policy "Admins can read phone requests"
on public.customer_requests for select to authenticated
using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "Admins can update phone requests" on public.customer_requests;
create policy "Admins can update phone requests"
on public.customer_requests for update to authenticated
using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

create or replace function public.submit_customer_request(p_model text, p_contact text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  new_code text;
begin
  if p_model is null or char_length(trim(p_model)) < 1 or char_length(p_model) > 500 then
    raise exception 'Telefon modeli 1 dan 500 belgigacha bo‘lishi kerak';
  end if;
  insert into public.customer_requests(model, contact)
  values (trim(p_model), nullif(trim(coalesce(p_contact, '')), ''))
  returning id, access_code into new_id, new_code;
  return jsonb_build_object('id', new_id, 'access_code', new_code);
end;
$$;

create or replace function public.check_customer_request(p_access_code text)
returns table(model text, status text, admin_reply text, created_at timestamptz)
language sql
security definer
set search_path = public
stable
as $$
  select r.model, r.status, r.admin_reply, r.created_at
  from public.customer_requests r
  where r.access_code = lower(trim(coalesce(p_access_code, '')))
  limit 1;
$$;

revoke all on function public.submit_customer_request(text, text) from public;
revoke all on function public.check_customer_request(text) from public;
grant execute on function public.submit_customer_request(text, text) to anon, authenticated;
grant execute on function public.check_customer_request(text) to anon, authenticated;
