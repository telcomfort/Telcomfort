create table if not exists public.telegram_product_suggestion_sessions (
  chat_id text primary key,
  query_key text not null,
  shown_product_ids text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.telegram_product_suggestion_sessions enable row level security;
revoke all on public.telegram_product_suggestion_sessions from anon, authenticated;
grant select, insert, update, delete on public.telegram_product_suggestion_sessions to service_role;
