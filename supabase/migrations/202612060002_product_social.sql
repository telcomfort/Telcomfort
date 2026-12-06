-- TELCOMFORT: ommaviy mahsulot yoqtirishlari va ko‘rganlar soni
create table if not exists public.product_likes (
  product_id text not null,
  visitor_id text not null,
  created_at timestamptz not null default now(),
  primary key (product_id, visitor_id),
  constraint product_likes_visitor_id_length check (char_length(visitor_id) between 8 and 100)
);
alter table public.product_likes enable row level security;
revoke all on public.product_likes from anon, authenticated;

create or replace function public.get_product_social_stats(
  p_product_ids text[],
  p_visitor_id text
)
returns table(product_id text, viewer_count bigint, like_count bigint, viewer_liked boolean)
language sql stable security definer set search_path = public
as $$
  select ids.product_id,
    (select count(distinct v.visitor_id) from public.visitor_events v
      where v.event_type='product_view' and v.product_id=ids.product_id) as viewer_count,
    (select count(*) from public.product_likes l where l.product_id=ids.product_id) as like_count,
    exists(select 1 from public.product_likes l
      where l.product_id=ids.product_id and l.visitor_id=p_visitor_id) as viewer_liked
  from unnest(coalesce(p_product_ids,array[]::text[])) as ids(product_id);
$$;

create or replace function public.toggle_product_like(p_product_id text,p_visitor_id text)
returns table(liked boolean,like_count bigint)
language plpgsql security definer set search_path = public
as $$
begin
  if p_product_id is null or char_length(p_product_id)=0 or p_visitor_id is null
     or char_length(p_visitor_id)<8 or char_length(p_visitor_id)>100 then
    raise exception 'Noto‘g‘ri so‘rov';
  end if;
  if exists(select 1 from public.product_likes where product_id=p_product_id and visitor_id=p_visitor_id) then
    delete from public.product_likes where product_id=p_product_id and visitor_id=p_visitor_id;
    return query select false,(select count(*) from public.product_likes where product_id=p_product_id);
  else
    insert into public.product_likes(product_id,visitor_id) values(p_product_id,p_visitor_id)
    on conflict(product_id,visitor_id) do nothing;
    return query select true,(select count(*) from public.product_likes where product_id=p_product_id);
  end if;
end;
$$;
grant execute on function public.get_product_social_stats(text[],text) to anon,authenticated;
grant execute on function public.toggle_product_like(text,text) to anon,authenticated;
