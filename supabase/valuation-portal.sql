-- TELCOMFORT: mijozga baho va Telegram xabari
alter table public.customer_phone_valuations
  add column if not exists telegram_chat_id text;

-- request_token mavjud ustun bo‘lsa, noyobligini ta’minlaymiz.
create unique index if not exists customer_phone_valuations_request_token_uidx
  on public.customer_phone_valuations (request_token)
  where request_token is not null;

grant select, insert, update on public.customer_phone_valuations to service_role;
