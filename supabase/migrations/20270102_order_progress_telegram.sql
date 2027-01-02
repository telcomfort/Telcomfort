-- Expose Telegram-link state to the customer's order progress indicator.
-- The bot writes telegram_chat_id when /start order_<token> is received.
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
  updated_at timestamptz,
  telegram_linked boolean
)
language sql
security definer
set search_path = public
as $$
  select o.product_name, o.product_price, o.price_uzs, o.delivery,
         o.payment_confirmed, o.cancelled, o.stage, o.created_at, o.updated_at,
         (o.telegram_chat_id is not null and length(trim(o.telegram_chat_id)) > 0)
  from public.telcomfort_orders o
  where o.tracking_token = p_token
  limit 1;
$$;

revoke all on function public.get_telcomfort_order_status(text) from public;
grant execute on function public.get_telcomfort_order_status(text) to anon, authenticated;
