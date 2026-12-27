-- Allow the Telegram Edge Function's service-role client to manage admin quote sessions.
-- RLS remains enabled; service_role bypasses RLS but still needs table privileges.
grant select, insert, update, delete
on table public.telegram_valuation_sessions
to service_role;
