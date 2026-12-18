-- TELCOMFORT buyurtma va yetkazib berishni kuzatish
create extension if not exists pgcrypto;

create table if not exists public.telcomfort_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  tracking_token text not null unique,
  product_id text,
  product_name text not null,
  product_price text,
  price_uzs bigint,
  usd_rate numeric,
  customer_phone text not null,
  region text not null,
  district text not null,
  street text not null,
  delivery text not null,
  payment_confirmed boolean not null default false,
  cancelled boolean not null default false,
  stage smallint not null default 1 check (stage between 1 and 7)
);

alter table public.telcomfort_orders add column if not exists cancelled boolean not null default false;

alter table public.telcomfort_orders enable row level security;

drop policy if exists "public can create pending TELCOMFORT orders" on public.telcomfort_orders;
create policy "public can create pending TELCOMFORT orders"
on public.telcomfort_orders for insert to anon, authenticated
with check (
  stage = 1 and payment_confirmed = false
  and length(tracking_token) >= 32
  and length(customer_phone) between 5 and 30
);

drop policy if exists "admins can read TELCOMFORT orders" on public.telcomfort_orders;
create policy "admins can read TELCOMFORT orders"
on public.telcomfort_orders for select to authenticated
using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

drop policy if exists "admins can update TELCOMFORT orders" on public.telcomfort_orders;
create policy "admins can update TELCOMFORT orders"
on public.telcomfort_orders for update to authenticated
using (exists (select 1 from public.admins a where a.user_id = auth.uid()))
with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

revoke all on public.telcomfort_orders from anon, authenticated;
grant insert on public.telcomfort_orders to anon, authenticated;
grant select, update on public.telcomfort_orders to authenticated;

drop function if exists public.get_telcomfort_order_status(text);

create function public.get_telcomfort_order_status(p_token text)
returns table (
  product_name text,
  product_price text,
  price_uzs bigint,
  delivery text,
  payment_confirmed boolean,
  cancelled boolean,
  stage smallint,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select o.product_name, o.product_price, o.price_uzs, o.delivery,
         o.payment_confirmed, o.cancelled, o.stage, o.created_at, o.updated_at
  from public.telcomfort_orders o
  where o.tracking_token = p_token
  limit 1;
$$;

revoke all on function public.get_telcomfort_order_status(text) from public;
grant execute on function public.get_telcomfort_order_status(text) to anon, authenticated;
