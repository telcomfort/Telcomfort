alter table public.customer_phone_valuations
  add column if not exists quote_note text;

create table if not exists public.telegram_valuation_sessions (
  admin_chat_id text primary key,
  valuation_id uuid not null,
  step text not null check (step in ('range','note')),
  price_min numeric,
  price_max numeric,
  updated_at timestamptz not null default now()
);

alter table public.telegram_valuation_sessions enable row level security;
revoke all on public.telegram_valuation_sessions from anon, authenticated;
