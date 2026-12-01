-- 站內使用者標記與公開資料分開保存。null 人物代表使用者已解除。
create table public.wp_photo_person_tags (
  photo_key text primary key check (length(photo_key) between 1 and 2000),
  person_id bigint references public.wp_people(id) on delete set null,
  photo jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
create index wp_photo_person_tags_person on public.wp_photo_person_tags(person_id);
create table public.wp_person_field_overrides (
  person_id bigint primary key references public.wp_people(id) on delete cascade,
  fields jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
create table public.wp_person_lookup_cache (
  person_id bigint primary key references public.wp_people(id) on delete cascade,
  observations jsonb not null default '[]',
  looked_up_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.wp_photo_person_tags enable row level security;
alter table public.wp_person_field_overrides enable row level security;
alter table public.wp_person_lookup_cache enable row level security;
create policy wp_person_tags_owner on public.wp_photo_person_tags for all to authenticated using (public.wp_is_owner()) with check (public.wp_is_owner());
create policy wp_person_overrides_owner on public.wp_person_field_overrides for all to authenticated using (public.wp_is_owner()) with check (public.wp_is_owner());
create policy wp_person_cache_owner on public.wp_person_lookup_cache for select to authenticated using (public.wp_is_owner());
revoke all on public.wp_photo_person_tags, public.wp_person_field_overrides, public.wp_person_lookup_cache from anon;
grant select, insert, update, delete on public.wp_photo_person_tags, public.wp_person_field_overrides to authenticated;
grant select on public.wp_person_lookup_cache to authenticated;

-- 原子取得每人物一次搜尋資格；空結果同樣快取。等待中的舊資料仍可讀。
create function public.wp_person_lookup_claim(pid bigint, refresh boolean)
returns timestamptz language sql set search_path = public as $$
  insert into wp_person_lookup_cache (person_id, expires_at) values (pid, now() + interval '30 days')
  on conflict (person_id) do update set looked_up_at = now(), expires_at = now() + interval '30 days'
  where wp_person_lookup_cache.expires_at <= now()
    or (refresh and wp_person_lookup_cache.looked_up_at < now() - interval '1 minute')
  returning looked_up_at;
$$;
revoke execute on function public.wp_person_lookup_claim(bigint, boolean) from public, anon, authenticated;
grant execute on function public.wp_person_lookup_claim(bigint, boolean) to service_role;

-- 沿用既有人物合併。目標人物的手動欄位優先。
create function public.wp_merge_person_tags() returns trigger language plpgsql set search_path = public as $$
begin
  if new.merged_into is null or new.merged_into is not distinct from old.merged_into then return new; end if;
  update wp_photo_person_tags set person_id = new.merged_into where person_id = new.id;
  insert into wp_person_field_overrides(person_id, fields)
    select new.merged_into, fields from wp_person_field_overrides where person_id = new.id
    on conflict (person_id) do update set fields = excluded.fields || wp_person_field_overrides.fields;
  return new;
end $$;
create trigger wp_merge_person_tags_after after update of merged_into on public.wp_people
for each row execute function public.wp_merge_person_tags();

create function public.wp_save_person_override(pid bigint, "values" jsonb)
returns void language plpgsql set search_path = public as $$
declare corrected text := left(trim(coalesce("values"->>'name', '')), 80);
begin
  if not public.wp_is_owner() then raise exception '未授權'; end if;
  insert into wp_person_field_overrides(person_id, fields) values (pid, "values")
  on conflict (person_id) do update set fields = excluded.fields, updated_at = now();
  if corrected <> '' then
    update wp_people set name_original = corrected, name_zh = '', name_zh_source = 'original',
      aliases = (select coalesce(jsonb_agg(distinct alias), '[]')
        from jsonb_array_elements_text(aliases || to_jsonb(array[name_original, name_zh])) alias
        where coalesce(alias, '') <> '' and alias <> corrected),
      search_text = lower(concat_ws(' | ', corrected, search_text)), updated_at = now()
    where id = pid and merged_into is null
      and (name_original is distinct from corrected or name_zh <> '');
  end if;
end $$;
revoke execute on function public.wp_save_person_override(bigint, jsonb) from public, anon;
grant execute on function public.wp_save_person_override(bigint, jsonb) to authenticated;

create function public.wp_person_lookup_has_peers(pid bigint, them text[])
returns boolean language sql stable set search_path = public as $$
  select exists (
    select from wp_people p cross join lateral
      jsonb_array_elements_text(p.aliases || to_jsonb(array[p.name_original,p.name_zh,p.name_en])) n(name)
    where p.id <> pid and p.merged_into is null
      and lower(trim(n.name)) in (select lower(trim(their_name)) from unnest(them) their_name)
  );
$$;
revoke execute on function public.wp_person_lookup_has_peers(bigint, text[]) from public, anon, authenticated;
grant execute on function public.wp_person_lookup_has_peers(bigint, text[]) to service_role;
