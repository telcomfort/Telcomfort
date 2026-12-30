-- TELCOMFORT customer Telegram order notifications.
-- Existing website tracking remains authoritative and unchanged.
alter table public.telcomfort_orders
  add column if not exists telegram_chat_id text,
  add column if not exists telegram_last_notified_key text,
  add column if not exists telegram_last_notified_at timestamptz;

comment on column public.telcomfort_orders.telegram_chat_id is
  'Telegram chat ID linked by the customer through the order tracking token.';
comment on column public.telcomfort_orders.telegram_last_notified_key is
  'Last order status key successfully sent to the customer Telegram chat.';

-- Telegram assistant reads and links orders using the server-side service role key.
grant select, update on table public.telcomfort_orders to service_role;
