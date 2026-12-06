-- TELCOMFORT: sotilgan telefonlar arxivi uchun bir martalik sozlama
alter table public.products
  add column if not exists sold_at timestamptz,
  add column if not exists sale_reason text;

create index if not exists products_sold_at_idx
  on public.products (sold_at desc)
  where sold_at is not null;
