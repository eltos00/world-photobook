begin;
create table public.wp_search_memory (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_key text not null check (length(item_key) between 1 and 2200),
  revision bigint not null check (revision >= 0),
  payload jsonb check (payload is null or octet_length(payload::text) <= 1500000),
  primary key(owner_id,item_key)
);
alter table public.wp_search_memory enable row level security;
create policy wp_search_memory_owner on public.wp_search_memory for select to authenticated
  using (owner_id=auth.uid() and public.wp_is_owner());
revoke all on public.wp_search_memory from public, anon, authenticated;
grant select on public.wp_search_memory to authenticated;

-- 空 payload 作為刪除標記，防止較舊的離線工作階段復活已刪除的資料。
create function public.wp_write_search_memory(expected_owner uuid, records jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
  if expected_owner is distinct from auth.uid() or not public.wp_is_owner() then raise exception '未授權'; end if;
  if jsonb_typeof(records) is distinct from 'array' or jsonb_array_length(records) not between 1 and 250 then
    raise exception '同步資料格式不正確';
  end if;
  insert into wp_search_memory(owner_id,item_key,revision,payload)
    select auth.uid(),item.item_key,item.revision,item.payload
    from jsonb_to_recordset(records) as item(item_key text,revision bigint,payload jsonb)
    on conflict(owner_id,item_key) do update set revision=excluded.revision,payload=excluded.payload
      where wp_search_memory.revision < excluded.revision;
end $$;
revoke execute on function public.wp_write_search_memory(uuid,jsonb) from public,anon;
grant execute on function public.wp_write_search_memory(uuid,jsonb) to authenticated;

-- 停用舊版會跨工作階段繼續外部探索的佇列，保留原有結果與游標。
update public.wp_discovery_jobs set status='paused' where status in ('queued','running');
create or replace function public.wp_photo_visible(p public.wp_photos) returns boolean language sql immutable as $$
  select p.status not in ('duplicate','excluded_nsfw')
    and (p.review_state in ('none','approved') or
      (p.review_state='queued' and p.review_reason='scenery' and p.display_allowed))
    and p.age_review in ('n/a','ok')
$$;
commit;
