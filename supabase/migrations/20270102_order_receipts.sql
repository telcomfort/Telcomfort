alter table public.telcomfort_orders
  add column if not exists receipt_submitted_at timestamptz,
  add column if not exists receipt_file_type text;

comment on column public.telcomfort_orders.receipt_submitted_at is
  'Timestamp when the customer payment receipt was forwarded to the TELCOMFORT admin Telegram chat.';
