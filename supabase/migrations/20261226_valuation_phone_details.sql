alter table public.customer_phone_valuations
  add column if not exists box_status text,
  add column if not exists color text,
  add column if not exists sim_count text,
  add column if not exists credit_status text,
  add column if not exists repair_required boolean not null default false,
  add column if not exists repair_note text;
