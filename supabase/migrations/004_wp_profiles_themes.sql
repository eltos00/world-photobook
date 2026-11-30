-- 世界寫真館：人物詳細資料（公開介紹、公開身材數據）、出版寫真集書目、照片主題證據
alter table public.wp_people
  add column if not exists intro text not null default '',
  add column if not exists intro_lang text not null default '',
  add column if not exists intro_source text not null default '',
  add column if not exists intro_url text not null default '',
  add column if not exists intro_zh_ai text not null default '',
  add column if not exists measurements jsonb not null default '{}'::jsonb,
  add column if not exists labels jsonb not null default '{}'::jsonb,
  add column if not exists profile_fetched_at timestamptz,
  add column if not exists profile_error text not null default '';

alter table public.wp_photos
  add column if not exists tags text[] not null default '{}',
  add column if not exists themes text[] not null default '{}';
create index if not exists wp_photos_themes_idx on public.wp_photos using gin (themes);

create table if not exists public.wp_person_photobooks (
  id bigint generated always as identity primary key,
  person_id bigint not null references public.wp_people(id) on delete cascade,
  title text not null,
  title_norm text not null,
  title_original text not null default '',
  publisher text not null default '',
  published_at text not null default '',
  isbn text not null default '',
  photographer text not null default '',
  cover_url text not null default '',
  sources text[] not null default '{}',
  source_url text not null default '',
  preview_url text not null default '',
  free_status text not null default 'unconfirmed',
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, title_norm)
);
create index if not exists wp_person_photobooks_person_idx on public.wp_person_photobooks(person_id);
create index if not exists wp_person_photobooks_trgm on public.wp_person_photobooks using gin (search_text extensions.gin_trgm_ops);
alter table public.wp_person_photobooks enable row level security;
drop policy if exists wp_owner_all on public.wp_person_photobooks;
create policy wp_owner_all on public.wp_person_photobooks for all to authenticated using (public.wp_is_owner()) with check (public.wp_is_owner());

-- 人物詳細頁：加入介紹、公開身材數據與出版寫真集
create or replace function public.wp_person_detail(pid bigint)
returns jsonb language plpgsql stable set search_path = public, extensions, pg_temp as $$
declare real_id bigint; c jsonb; p record;
begin
  if not public.wp_is_owner() then return null; end if;
  select coalesce(merged_into, id) into real_id from public.wp_people where id = pid;
  if real_id is null then return null; end if;
  select * into p from public.wp_people where id = real_id;
  c := public.wp_people_cards(array[real_id])->0;
  return c || jsonb_build_object(
    'albums', public.wp_cards(array(select id from public.wp_albums where person_id = real_id and review_status='visible' order by coalesce(nullif(published_at,''), collected_at::text) desc limit 200)),
    'album_total', (select count(*) from public.wp_albums where person_id = real_id and review_status='visible'),
    'photobooks', public.wp_photobooks(real_id, 100),
    'profile', jsonb_build_object('intro', p.intro, 'intro_lang', p.intro_lang, 'intro_source', p.intro_source, 'intro_url', p.intro_url,
       'intro_zh_ai', p.intro_zh_ai, 'measurements', p.measurements, 'labels', p.labels, 'fetched_at', p.profile_fetched_at,
       'wikipedia_url', p.wikipedia_url, 'birth_date', p.birth_date, 'wikidata_id', p.wikidata_id),
    'bibliography', coalesce((select jsonb_agg(to_jsonb(b) - 'search_text' - 'title_norm' order by nullif(b.published_at,'') desc nulls last, b.id)
       from public.wp_person_photobooks b where b.person_id = real_id), '[]'),
    'theme_counts', coalesce((select jsonb_object_agg(t, n) from (select unnest(themes) t, count(*) n from public.wp_photos
       where person_id = real_id and person_confirmed and status = 'active' group by 1) x), '{}'),
    'same_name', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name_zh', o.name_zh, 'name_original', o.name_original, 'nationality', o.nationality))
       from public.wp_people o where o.id <> real_id and o.merged_into is null and
       ((p.name_zh <> '' and o.name_zh = p.name_zh) or (p.name_original <> '' and o.name_original = p.name_original) or (p.name_en <> '' and o.name_en = p.name_en))), '[]'));
end $$;

-- 以寫真集書名（中、日、英原文）搜尋
create or replace function public.wp_bibliography_search(q text, lim int default 30)
returns jsonb language sql stable set search_path = public, extensions, pg_temp as $$
  select case when not public.wp_is_owner() then '[]'::jsonb else coalesce((
    select jsonb_agg(r) from (
      select b.id, b.title, b.title_original, b.publisher, b.published_at, b.isbn, b.cover_url, b.source_url, b.preview_url, b.free_status, b.sources,
             b.person_id, p.name_zh as person_name, p.nationality
      from public.wp_person_photobooks b join public.wp_people p on p.id = b.person_id
      where q <> '' and (b.search_text ilike '%' || lower(q) || '%' or similarity(b.search_text, lower(q)) > 0.25)
      order by (b.search_text ilike '%' || lower(q) || '%') desc, similarity(b.search_text, lower(q)) desc
      limit greatest(1, least(lim, 100))) r), '[]'::jsonb) end
$$;

-- 依別名在本地人物中找名字（跨語言自動轉換用）
create or replace function public.wp_name_lookup(q text, lim int default 5)
returns jsonb language sql stable set search_path = public, extensions, pg_temp as $$
  select case when not public.wp_is_owner() or length(trim(q)) < 2 then '[]'::jsonb else coalesce((
    select jsonb_agg(r) from (
      select id, name_zh, name_original, name_en, nationality, wikidata_id, aliases
      from public.wp_people
      where merged_into is null and (search_text ilike '%' || lower(trim(q)) || '%' or lower(trim(q)) = any(select lower(a) from jsonb_array_elements_text(coalesce(aliases, '[]'::jsonb)) a))
      order by (lower(trim(q)) = any(select lower(a) from jsonb_array_elements_text(coalesce(aliases, '[]'::jsonb)) a)) desc, length(name_zh)
      limit greatest(1, least(lim, 20))) r), '[]'::jsonb) end
$$;

grant execute on function public.wp_bibliography_search(text, int) to authenticated;
grant execute on function public.wp_name_lookup(text, int) to authenticated;
revoke execute on function public.wp_bibliography_search(text, int) from anon, public;
revoke execute on function public.wp_name_lookup(text, int) from anon, public;

-- 人物照片：可依主題（泳裝、寫真等，依照片自身中繼資料判定）篩選
drop function if exists public.wp_person_photos(bigint, text, integer);
create or replace function public.wp_person_photos(pid bigint, sort text default 'newest', pg integer default 1, theme text default '')
returns jsonb language sql stable set search_path = public, extensions, pg_temp as $$
  select case when not public.wp_is_owner() then null else jsonb_build_object(
    'total', (select count(*) from public.wp_photos where person_id = pid and person_confirmed and display_allowed and status = 'active'
              and (theme = '' or theme = any(themes))),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id, image_url, thumb_url, page_url, width, height, photographer, license_name, published_at, quality_score, created_at, title, event, themes
      from public.wp_photos where person_id = pid and person_confirmed and display_allowed and status = 'active' and (theme = '' or theme = any(themes))
      order by case when sort = 'added' then created_at end desc nulls last, nullif(published_at,'') desc nulls last, id desc
      limit 60 offset (greatest(pg,1)-1)*60) x), '[]')) end
$$;
grant execute on function public.wp_person_photos(bigint, text, integer, text) to authenticated;
revoke execute on function public.wp_person_photos(bigint, text, integer, text) from anon, public;

-- 一鍵清除資料（只有擁有者可執行；來源設定、授權表與系統設定保留）
create or replace function public.wp_clear_data(scopes text[], restart boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare done text[] := '{}';
begin
  if not public.wp_is_owner() then raise exception '只有擁有者可以清除資料'; end if;
  if 'personal' = any(scopes) or 'collected' = any(scopes) then
    truncate public.wp_favorites, public.wp_folders, public.wp_follows, public.wp_history, public.wp_reading_progress, public.wp_photo_views restart identity cascade;
    done := array_append(done, 'personal');
  end if;
  if 'collected' = any(scopes) then
    truncate public.wp_virtual_album_items, public.wp_virtual_albums, public.wp_album_rules, public.wp_photo_review_queue, public.wp_photo_sources,
      public.wp_photos, public.wp_album_categories, public.wp_album_links, public.wp_album_photos, public.wp_albums, public.wp_person_photobooks,
      public.wp_people, public.wp_discovery_jobs, public.wp_seen, public.wp_job_runs, public.wp_source_logs, public.wp_host_hits restart identity cascade;
    update public.wp_discovery_countries set units = 0, found = 0, fail_count = 0, people_offset = 0, last_run_at = null where country is not null;
    update public.wp_sources set item_count = 0, last_error = '', next_run_at = null where id is not null;
    delete from public.wp_settings where key = 'albums_reclassified_v2';
    if restart then update public.wp_config set first_run_done = false where id = 1; end if;
    done := array_append(done, 'collected');
  end if;
  return jsonb_build_object('cleared', done, 'restart', restart);
end $$;
revoke execute on function public.wp_clear_data(text[], boolean) from anon, public;
grant execute on function public.wp_clear_data(text[], boolean) to authenticated;
