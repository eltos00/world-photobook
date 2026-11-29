-- 世界寫真館：查詢與操作函式（security invoker，皆受 RLS 限制為擁有者）
create or replace function public.wp_country_codes(arr text[]) returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct c), '{}') from (
    select unnest(case g
      when 'east_asia' then array['jp','kr','tw','hk','cn']
      when 'sea' then array['th','vn','ph','my','sg','id']
      when 'south_asia' then array['in']
      when 'western' then array['us','ca','gb','fr','de','it','es','ru','ua','br','mx','au']
      else array[g] end) c from unnest(coalesce(arr, '{}')) g) x $$;

create or replace function public.wp_free_rank(s text) returns int language sql immutable as $$
  select case s when 'full_free' then 0 when 'free_preview' then 1 when 'free_registration' then 2
  when 'unconfirmed' then 3 when 'partial_paid' then 4 else 5 end $$;

create or replace view public.wp_album_cards with (security_invoker = true) as
select a.id, a.title, a.title_zh, a.person_id, a.person_name, a.country, a.shoot_location, a.categories,
  case when a.cover_allowed then a.cover_url else '' end as cover_url, a.photo_count, a.free_status, a.published_at,
  a.collected_at, a.display_allowed, a.link_status, a.age_status, a.review_status, a.source_id, s.name as source_name,
  exists(select 1 from public.wp_favorites f where f.target_type='album' and f.target_id=a.id) as fav,
  h.last_index, a.search_text, a.url, a.discovered_by
from public.wp_albums a left join public.wp_sources s on s.id = a.source_id left join public.wp_history h on h.album_id = a.id;

create or replace function public.wp_cards(ids bigint[]) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(to_jsonb(c) - 'search_text' order by array_position(ids, c.id)), '[]'::jsonb)
  from public.wp_album_cards c where c.id = any(ids) $$;

-- 搜尋（第一層）：關鍵字群組由前端多語言字典展開後傳入
create or replace function public.wp_search(p jsonb) returns jsonb language plpgsql stable as $$
declare
  w text[] := array['true'];
  base text[];
  kw text[] := '{}';
  g jsonb; pats text[]; cond text; ord text; total int; ids bigint[]; fuzzy boolean := false;
  pg int := greatest(coalesce((p->>'page')::int, 1), 1);
  ps int := least(greatest(coalesce((p->>'page_size')::int, 30), 1), 100);
  srt text := coalesce(nullif(p->>'sort',''), 'relevance');
  cats text[] := array(select jsonb_array_elements_text(coalesce(p->'categories','[]')));
  ctr text[] := public.wp_country_codes(array(select jsonb_array_elements_text(coalesce(p->'countries','[]'))));
begin
  if coalesce((p->>'include_pending')::boolean, false) then w := w || 'a.review_status in (''visible'',''pending_review'')';
  else w := w || 'a.review_status = ''visible'''; end if;
  if array_length(cats,1) > 0 then
    w := w || format('a.id in (select album_id from public.wp_album_categories where category = any(%L::text[]) group by album_id having count(distinct category) = %s)', cats, array_length(cats,1));
  end if;
  if array_length(ctr,1) > 0 then w := w || format('a.country = any(%L::text[])', ctr); end if;
  if coalesce(p->>'free','') <> '' then w := w || format('a.free_status = %L', p->>'free'); end if;
  if (p->>'person_id') is not null then w := w || format('a.person_id = %s', (p->>'person_id')::bigint); end if;
  if (p->>'source_id') is not null then w := w || format('a.id in (select album_id from public.wp_album_links where source_id = %s)', (p->>'source_id')::bigint); end if;
  if coalesce((p->>'unviewed')::boolean, false) then w := w || 'a.id not in (select album_id from public.wp_history)'; end if;
  if coalesce((p->>'adult_only')::boolean, false) then w := w || 'a.age_status = ''confirmed_adult'''; end if;
  base := w;
  for g in select * from jsonb_array_elements(coalesce(p->'groups','[]')) loop
    pats := array(select '%' || replace(replace(lower(x), '%', '\%'), '_', '\_') || '%' from jsonb_array_elements_text(g) x where length(x) > 0);
    if array_length(pats,1) > 0 then kw := kw || format('a.search_text ilike any (%L::text[])', pats); end if;
  end loop;
  if array_length(kw,1) > 0 then w := w || ('(' || array_to_string(kw, ' and ') || ')'); end if;
  ord := case srt
    when 'newest' then 'coalesce(nullif(a.published_at,''''), a.collected_at::text) desc'
    when 'collected' then 'a.collected_at desc'
    when 'photos' then 'coalesce(a.photo_count,0) desc'
    when 'random' then format('md5(a.id::text || %L)', coalesce(p->>'seed','1'))
    else 'coalesce(nullif(a.published_at,''''), a.collected_at::text) desc' end;
  if coalesce((p->>'prefer_free')::boolean, true) and srt in ('relevance','newest') then ord := 'public.wp_free_rank(a.free_status), ' || ord; end if;
  if coalesce(p->>'kwlike','') <> '' and srt = 'relevance' then
    ord := format('(a.title ilike %L or a.person_name ilike %L) desc, ', '%' || (p->>'kwlike') || '%', '%' || (p->>'kwlike') || '%') || ord;
  end if;
  cond := array_to_string(w, ' and ');
  execute format('select count(*) from public.wp_albums a where %s', cond) into total;
  if total = 0 and array_length(kw,1) > 0 then
    fuzzy := true;
    cond := array_to_string(base, ' and ') || ' and (' || array_to_string(kw, ' or ') ||
      case when coalesce(p->>'fuzzy_text','') <> '' then format(' or a.person_id in (select id from public.wp_people where extensions.word_similarity(%L, search_text) > 0.45) or extensions.word_similarity(%L, a.search_text) > 0.5', lower(p->>'fuzzy_text'), lower(p->>'fuzzy_text')) else '' end || ')';
    execute format('select count(*) from public.wp_albums a where %s', cond) into total;
  end if;
  execute format('select array(select a.id from public.wp_albums a where %s order by %s, a.id desc limit %s offset %s)', cond, ord, ps, (pg-1)*ps) into ids;
  return jsonb_build_object('total', total, 'page', pg, 'page_size', ps, 'items', public.wp_cards(ids), 'fuzzy', fuzzy);
end $$;

create or replace function public.wp_meta_counts() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'albums', (select count(*) from public.wp_albums where review_status='visible'),
    'pending', (select count(*) from public.wp_albums where review_status='pending_review'),
    'people', (select count(*) from public.wp_people where merged_into is null),
    'sources', (select count(*) from public.wp_sources where enabled),
    'photos', (select count(*) from public.wp_photos where status='active' and display_allowed),
    'photobooks', (select count(*) from public.wp_virtual_albums),
    'photo_review', (select count(*) from public.wp_photo_review_queue where resolved_at is null)) $$;

create or replace function public.wp_home() returns jsonb language plpgsql stable as $$
declare
  fo text := 'public.wp_free_rank(a.free_status), coalesce(nullif(a.published_at,''''), a.collected_at::text) desc';
  res jsonb := '[]'; hero bigint[];
  function_sections jsonb;
begin
  hero := array(select a.id from public.wp_albums a where a.review_status='visible' and a.cover_allowed and a.cover_url <> ''
     order by exists(select 1 from public.wp_favorites f where f.target_type='album' and f.target_id=a.id) desc, a.collected_at desc limit 8);
  return jsonb_build_object('hero', public.wp_cards(hero), 'sections', jsonb_build_array(
    jsonb_build_object('key','newest','title','最新收錄寫真','link',jsonb_build_object('sort','collected'),
      'items', public.wp_cards(array(select id from public.wp_albums a where review_status='visible' order by collected_at desc limit 16))),
    jsonb_build_object('key','photobooks','title','系統虛擬寫真集','link',jsonb_build_object('photobooks',true),'items','[]'::jsonb,
      'photobooks', public.wp_photobooks(null, 16)),
    jsonb_build_object('key','bikini','title','比基尼寫真專區','link',jsonb_build_object('category','bikini'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a join public.wp_album_categories c on c.album_id=a.id and c.category='bikini' where a.review_status='visible' order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','lingerie','title','內衣寫真專區','link',jsonb_build_object('category','lingerie'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a join public.wp_album_categories c on c.album_id=a.id and c.category='lingerie' where a.review_status='visible' order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','swimsuit','title','泳裝寫真專區','link',jsonb_build_object('category','swimsuit'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a join public.wp_album_categories c on c.album_id=a.id and c.category='swimsuit' where a.review_status='visible' order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','jp','title','日本寫真專區','link',jsonb_build_object('country','jp'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a where a.review_status='visible' and a.country='jp' order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','kr','title','韓國寫真專區','link',jsonb_build_object('country','kr'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a where a.review_status='visible' and a.country='kr' order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','tw','title','台灣寫真專區','link',jsonb_build_object('country','tw'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a where a.review_status='visible' and a.country='tw' order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','western','title','歐美寫真專區','link',jsonb_build_object('country','western'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a where a.review_status='visible' and a.country = any(public.wp_country_codes('{western}')) order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','sea','title','東南亞寫真專區','link',jsonb_build_object('country','sea'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a where a.review_status='visible' and a.country = any(public.wp_country_codes('{sea}')) order by public.wp_free_rank(a.free_status), a.collected_at desc limit 16))),
    jsonb_build_object('key','random','title','隨機探索','link',jsonb_build_object('explore','global'),
      'items', public.wp_cards(array(select id from public.wp_albums where review_status='visible' order by random() limit 16))),
    jsonb_build_object('key','recent','title','最近瀏覽','link',jsonb_build_object('history',true),
      'items', public.wp_cards(array(select album_id from public.wp_history order by last_viewed_at desc limit 16))),
    jsonb_build_object('key','followed','title','已追蹤女星的最新寫真','link',jsonb_build_object('explore','followed'),
      'items', public.wp_cards(array(select a.id from public.wp_albums a where a.review_status='visible' and a.person_id in (select person_id from public.wp_follows) order by coalesce(nullif(a.published_at,''), a.collected_at::text) desc limit 16)))
  ));
end $$;

create or replace function public.wp_people_cards(ids bigint[]) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by array_position(ids, x.id)), '[]') from (
    select p.id, p.name_zh, p.name_zh_source, p.name_original, p.name_en, p.aliases, p.nationality, p.active_region, p.profession,
      p.cover_url, p.wikidata_id, p.wikipedia_url, p.birth_date, p.age_status, p.needs_review, p.discovered_by,
      (select count(*) from public.wp_albums a where a.person_id=p.id and a.review_status='visible') as album_count,
      (select count(*) from public.wp_photos ph where ph.person_id=p.id and ph.person_confirmed and ph.display_allowed and ph.status='active') as photo_count,
      (select count(*) from public.wp_virtual_albums v where v.person_id=p.id) as photobook_count,
      coalesce((select a.cover_url from public.wp_albums a where a.person_id=p.id and a.review_status='visible' and a.cover_allowed and a.cover_url<>'' order by a.collected_at desc limit 1),
               (select ph.thumb_url from public.wp_photos ph where ph.person_id=p.id and ph.person_confirmed and ph.display_allowed and ph.status='active' order by ph.quality_score desc nulls last limit 1)) as latest_cover,
      exists(select 1 from public.wp_follows f where f.person_id=p.id) as following,
      exists(select 1 from public.wp_favorites f where f.target_type='person' and f.target_id=p.id) as fav
    from public.wp_people p where p.id = any(ids)) x $$;

create or replace function public.wp_people_list(q text default '', country text default '', review boolean default false, pg int default 1, sort text default 'albums') returns jsonb language sql stable as $$
  select public.wp_people_cards(array(
    select p.id from public.wp_people p
    where p.merged_into is null and (country = '' or p.nationality = country) and (not review or p.needs_review)
      and (q = '' or p.search_text ilike '%' || lower(q) || '%' or extensions.word_similarity(lower(q), p.search_text) > 0.45)
    order by case when sort = 'new' then extract(epoch from p.created_at) else 0 end desc,
      (select count(*) from public.wp_albums a where a.person_id=p.id) + (select count(*) from public.wp_photos ph where ph.person_id=p.id) desc, p.id desc
    limit 60 offset (greatest(pg,1)-1)*60)) $$;

create or replace function public.wp_album_detail(aid bigint) returns jsonb language plpgsql stable as $$
declare a record; r jsonb;
begin
  select x.*, s.name as source_name, s.adapter as source_adapter into a from public.wp_albums x left join public.wp_sources s on s.id=x.source_id where x.id = aid;
  if not found then return null; end if;
  r := to_jsonb(a) - 'search_text';
  if not a.cover_allowed then r := r || jsonb_build_object('cover_url', ''); end if;
  return r || jsonb_build_object(
    'links', coalesce((select jsonb_agg(jsonb_build_object('url', l.url, 'source_id', l.source_id, 'name', s.name)) from public.wp_album_links l left join public.wp_sources s on s.id=l.source_id where l.album_id=aid), '[]'),
    'person', case when a.person_id is null then null else public.wp_people_cards(array[a.person_id])->0 end,
    'favorite', (select to_jsonb(f) from public.wp_favorites f where f.target_type='album' and f.target_id=aid),
    'history', (select to_jsonb(h) from public.wp_history h where h.album_id=aid),
    'photo_cached', (select count(*) from public.wp_album_photos where album_id=aid));
end $$;

create or replace function public.wp_related(aid bigint, lim int default 12) returns jsonb language sql stable as $$
  with a as (select * from public.wp_albums where id = aid)
  select public.wp_cards(array(
    select x.id from public.wp_albums x, a where x.id <> aid and x.review_status='visible'
      and (x.person_id = a.person_id or x.country = a.country or x.categories ?| array(select jsonb_array_elements_text(a.categories)))
    order by (x.person_id is not distinct from a.person_id) desc, (x.country = a.country) desc, x.collected_at desc limit lim)) $$;

create or replace function public.wp_random(mode text default 'global', ctry text default '', cat text default '', lim int default 24) returns jsonb language sql volatile as $$
  select public.wp_cards(array(
    select a.id from public.wp_albums a where a.review_status='visible'
      and (mode <> 'country' or ctry = '' or a.country = any(public.wp_country_codes(array[ctry])))
      and (mode <> 'category' or cat = '' or a.id in (select album_id from public.wp_album_categories where category = cat))
      and (mode <> 'unviewed' or a.id not in (select album_id from public.wp_history))
      and (mode <> 'followed' or a.person_id in (select person_id from public.wp_follows union select target_id from public.wp_favorites where target_type='person'))
      and (mode <> 'recent' or a.collected_at >= now() - interval '14 days')
    order by random() limit least(lim, 60))) $$;

create or replace function public.wp_recommend(lim int default 24) returns jsonb language plpgsql volatile as $$
declare personal boolean := coalesce((select (value)::text::boolean from public.wp_settings where key='personalization'), true);
begin
  if not personal or not exists(select 1 from public.wp_history union all select 1 from public.wp_favorites union all select 1 from public.wp_follows) then
    return public.wp_random('global', '', '', lim);
  end if;
  return public.wp_cards(array(
    with cat_w as (
      select c.category, sum(w) w from (
        select album_id, 3 w from (select target_id album_id from public.wp_favorites where target_type='album') f
        union all select album_id, least(view_count, 3) from public.wp_history) s
      join public.wp_album_categories c on c.album_id = s.album_id group by c.category),
    ctry_w as (select a.country, count(*) w from public.wp_albums a where a.id in (select album_id from public.wp_history union select target_id from public.wp_favorites where target_type='album') group by a.country),
    ppl as (select person_id from public.wp_follows union select target_id from public.wp_favorites where target_type='person'
            union select a.person_id from public.wp_albums a join public.wp_history h on h.album_id=a.id where a.person_id is not null)
    select a.id from public.wp_albums a where a.review_status='visible' and a.id not in (select album_id from public.wp_history)
    order by coalesce((select sum(w) from cat_w where cat_w.category in (select jsonb_array_elements_text(a.categories))),0)
      + coalesce((select w*1.5 from ctry_w where ctry_w.country=a.country),0) + case when a.person_id in (select person_id from ppl) then 12 else 0 end
      + random()*2 desc limit least(lim, 60)));
end $$;

create or replace function public.wp_save_history(aid bigint, idx int, is_open boolean default false) returns jsonb language plpgsql as $$
begin
  if coalesce((select (value)::text::boolean from public.wp_settings where key='private_mode'), false) then return jsonb_build_object('saved', false, 'private', true); end if;
  insert into public.wp_history(album_id, last_viewed_at, last_index, view_count) values (aid, now(), idx, 1)
  on conflict (album_id) do update set last_viewed_at = now(), last_index = idx, view_count = public.wp_history.view_count + case when is_open then 1 else 0 end;
  return jsonb_build_object('saved', true);
end $$;

create or replace function public.wp_edit_album(aid bigint, p jsonb) returns jsonb language plpgsql as $$
declare a record; cats jsonb; age_ok boolean; sens boolean;
begin
  select * into a from public.wp_albums where id = aid;
  if not found then raise exception '找不到此寫真集'; end if;
  cats := coalesce(p->'categories', a.categories);
  sens := cats ?| array['bikini','lingerie','swimsuit','gravure'];
  age_ok := coalesce((p->>'confirm_adult')::boolean, false) or a.age_status = 'confirmed_adult';
  if p ? 'review_status' and p->>'review_status' = 'visible' and sens and not age_ok then raise exception '敏感服裝類別必須先確認人物已成年'; end if;
  update public.wp_albums set
    free_status = coalesce(p->>'free_status', free_status), title_zh = coalesce(p->>'title_zh', title_zh),
    title_zh_pending = case when p ? 'title_zh' then false else title_zh_pending end,
    country = coalesce(p->>'country', country), shoot_location = coalesce(p->>'shoot_location', shoot_location),
    published_at = coalesce(p->>'published_at', published_at), photographer = coalesce(p->>'photographer', photographer),
    age_status = case when coalesce((p->>'confirm_adult')::boolean,false) then 'confirmed_adult' else age_status end,
    categories = cats,
    review_status = case when p ? 'review_status' then p->>'review_status'
                         when p ? 'categories' and sens and not age_ok and review_status='visible' then 'pending_review' else review_status end,
    search_text = search_text || ' | ' || lower(coalesce(p->>'title_zh','') || ' ' || coalesce(p->>'shoot_location','') || ' ' || coalesce(p->>'country','')),
    updated_at = now()
  where id = aid;
  if p ? 'categories' then
    delete from public.wp_album_categories where album_id = aid;
    insert into public.wp_album_categories(album_id, category) select aid, x from jsonb_array_elements_text(cats) x on conflict do nothing;
  end if;
  if p ? 'person_id' then
    update public.wp_albums set person_id = nullif(p->>'person_id','')::bigint,
      person_name = coalesce((select coalesce(nullif(name_zh,''), name_original) from public.wp_people where id = nullif(p->>'person_id','')::bigint), '') where id = aid;
  end if;
  return public.wp_album_detail(aid);
end $$;

create or replace function public.wp_review_queue(pg int default 1) returns jsonb language sql stable as $$
  select jsonb_build_object('total', (select count(*) from public.wp_albums where review_status='pending_review'),
    'items', public.wp_cards(array(select id from public.wp_albums where review_status='pending_review' order by collected_at desc limit 50 offset (greatest(pg,1)-1)*50))) $$;

create or replace function public.wp_person_detail(pid bigint) returns jsonb language plpgsql stable as $$
declare real_id bigint; c jsonb; p record;
begin
  select coalesce(merged_into, id) into real_id from public.wp_people where id = pid;
  if real_id is null then return null; end if;
  select * into p from public.wp_people where id = real_id;
  c := public.wp_people_cards(array[real_id])->0;
  return c || jsonb_build_object(
    'albums', public.wp_cards(array(select id from public.wp_albums where person_id = real_id and review_status='visible' order by coalesce(nullif(published_at,''), collected_at::text) desc limit 200)),
    'album_total', (select count(*) from public.wp_albums where person_id = real_id and review_status='visible'),
    'photobooks', public.wp_photobooks(real_id, 100),
    'same_name', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name_zh', o.name_zh, 'name_original', o.name_original, 'nationality', o.nationality))
       from public.wp_people o where o.id <> real_id and o.merged_into is null and
       ((p.name_zh <> '' and o.name_zh = p.name_zh) or (p.name_original <> '' and o.name_original = p.name_original) or (p.name_en <> '' and o.name_en = p.name_en))), '[]'));
end $$;

create or replace function public.wp_edit_person(pid bigint, p jsonb) returns jsonb language plpgsql as $$
begin
  update public.wp_people set
    name_zh = coalesce(p->>'name_zh', name_zh), name_zh_source = case when p ? 'name_zh' then 'manual' else name_zh_source end,
    name_original = coalesce(p->>'name_original', name_original), name_en = coalesce(p->>'name_en', name_en),
    nationality = coalesce(p->>'nationality', nationality), active_region = coalesce(p->>'active_region', active_region),
    profession = coalesce(p->>'profession', profession), aliases = coalesce(p->'aliases', aliases),
    age_status = case when coalesce((p->>'confirm_adult')::boolean,false) then 'confirmed_adult' else age_status end,
    needs_review = coalesce((p->>'needs_review')::boolean, needs_review), updated_at = now()
  where id = pid;
  update public.wp_people set search_text = lower(concat_ws(' | ', name_zh, name_original, name_en, (select string_agg(x, ' ') from jsonb_array_elements_text(aliases) x))) where id = pid;
  update public.wp_albums a set person_name = coalesce(nullif(p2.name_zh,''), p2.name_original),
    search_text = a.search_text || ' | ' || p2.search_text from public.wp_people p2 where p2.id = pid and a.person_id = pid;
  if coalesce((p->>'confirm_adult')::boolean,false) then update public.wp_albums set age_status='confirmed_adult' where person_id = pid; end if;
  return public.wp_person_detail(pid);
end $$;

create or replace function public.wp_merge_people(pid bigint, other bigint) returns jsonb language plpgsql as $$
begin
  if pid = other then raise exception '合併對象不正確'; end if;
  update public.wp_people set aliases = (select to_jsonb(array(select distinct x from (
      select jsonb_array_elements_text(p1.aliases) x union select jsonb_array_elements_text(p2.aliases) union select p2.name_zh union select p2.name_original union select p2.name_en) s where x <> '')))
    from public.wp_people p1, public.wp_people p2 where p1.id = pid and p2.id = other and public.wp_people.id = pid;
  update public.wp_albums set person_id = pid where person_id = other;
  update public.wp_photos set person_id = pid where person_id = other;
  update public.wp_people set merged_into = pid where id = other;
  delete from public.wp_follows where person_id = other and exists(select 1 from public.wp_follows where person_id = pid);
  update public.wp_follows set person_id = pid where person_id = other;
  return public.wp_edit_person(pid, '{}');
end $$;

create or replace function public.wp_split_person(pid bigint, album_ids bigint[], new_name text, nat text default '') returns jsonb language plpgsql as $$
declare nid bigint; src record;
begin
  select * into src from public.wp_people where id = pid;
  insert into public.wp_people(name_zh, name_original, name_en, nationality, key, discovered_by, name_zh_source)
    values (coalesce(nullif(new_name,''), src.name_zh), src.name_original, src.name_en, nat, 'split:' || pid || ':' || extract(epoch from now()) || ':' || album_ids[1], 'manual_split', 'manual')
    returning id into nid;
  update public.wp_albums set person_id = nid where id = any(album_ids) and person_id = pid;
  update public.wp_people set needs_review = false where id = pid;
  perform public.wp_edit_person(nid, '{}');
  return jsonb_build_object('new_person_id', nid);
end $$;

-- 收藏
create or replace function public.wp_add_favorite(t text, tid bigint, folder bigint default null, tags jsonb default '[]', note text default '') returns jsonb language plpgsql as $$
declare snap jsonb;
begin
  snap := case t
    when 'album' then (select jsonb_build_object('title', title, 'person_name', person_name, 'cover_url', case when cover_allowed then cover_url else '' end, 'url', url) from public.wp_albums where id = tid)
    when 'person' then (select jsonb_build_object('title', name_zh, 'name_original', name_original) from public.wp_people where id = tid)
    when 'photobook' then (select jsonb_build_object('title', title) from public.wp_virtual_albums where id = tid)
    else (select jsonb_build_object('title', name, 'url', base_url) from public.wp_sources where id = tid) end;
  if snap is null then raise exception '收藏目標不存在'; end if;
  insert into public.wp_favorites(target_type, target_id, folder_id, tags, note, snapshot)
  values (t, tid, folder, coalesce(tags,'[]'), coalesce(note,''), snap)
  on conflict (target_type, target_id) do update set folder_id = coalesce(excluded.folder_id, public.wp_favorites.folder_id),
    tags = case when excluded.tags <> '[]'::jsonb then excluded.tags else public.wp_favorites.tags end;
  return jsonb_build_object('favorited', true);
end $$;

create or replace function public.wp_favorites_list(t text, folder bigint default null, tag text default '', q text default '') returns jsonb language sql stable as $$
  with f as (select * from public.wp_favorites where target_type = t
      and (folder is null or (folder = 0 and folder_id is null) or folder_id = folder)
      and (tag = '' or tags ? tag) and (q = '' or snapshot::text ilike '%'||q||'%' or tags::text ilike '%'||q||'%' or note ilike '%'||q||'%')
      order by sort, created_at desc)
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('favorite', to_jsonb(f),
        'album', case when t='album' then coalesce(public.wp_cards(array[f.target_id])->0, f.snapshot || jsonb_build_object('id', f.target_id, 'missing', true, 'categories', '[]'::jsonb, 'link_status', 'broken')) end,
        'person', case when t='person' then coalesce(public.wp_people_cards(array[f.target_id])->0, f.snapshot) end,
        'photobook', case when t='photobook' then coalesce((select to_jsonb(v) from public.wp_virtual_albums v where v.id = f.target_id), f.snapshot) end,
        'source', case when t='source' then coalesce((select jsonb_build_object('id', s.id, 'name', s.name, 'base_url', s.base_url, 'item_count', s.item_count, 'status', s.status) from public.wp_sources s where s.id = f.target_id), f.snapshot) end)) from f), '[]'),
    'tags', coalesce((select jsonb_agg(distinct x) from public.wp_favorites, jsonb_array_elements_text(tags) x), '[]')) $$;

create or replace function public.wp_folders_list() returns jsonb language sql stable as $$
  select jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'sort', f.sort, 'cover_album_id', f.cover_album_id,
      'count', (select count(*) from public.wp_favorites v where v.folder_id = f.id),
      'cover_url', coalesce((select a.cover_url from public.wp_albums a where a.id = f.cover_album_id and a.cover_allowed),
         (select a.cover_url from public.wp_favorites v join public.wp_albums a on a.id = v.target_id where v.folder_id = f.id and v.target_type='album' and a.cover_allowed and a.cover_url <> '' order by v.created_at desc limit 1), ''))
      order by f.sort, f.id) from public.wp_folders f), '[]'),
    'unfiled', (select count(*) from public.wp_favorites where folder_id is null and target_type='album')) $$;

create or replace function public.wp_export_user_data() returns jsonb language sql stable as $$
  select jsonb_build_object('app','WorldPhotobook','kind','favorites','version',2,'exported_at',now(),
    'folders', coalesce((select jsonb_agg(to_jsonb(f)) from public.wp_folders f),'[]'),
    'favorites', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('url', (select url from public.wp_albums where id = v.target_id and v.target_type='album'))) from public.wp_favorites v),'[]'),
    'follows', coalesce((select jsonb_agg(to_jsonb(x)) from public.wp_follows x),'[]'),
    'history', coalesce((select jsonb_agg(to_jsonb(h)) from public.wp_history h),'[]')) $$;

create or replace function public.wp_import_user_data(d jsonb) returns jsonb language plpgsql as $$
declare f jsonb; fmap jsonb := '{}'; nid bigint; tid bigint; n int := 0;
begin
  if d->>'app' <> 'WorldPhotobook' or d->>'kind' <> 'favorites' then raise exception '不是世界寫真館收藏匯出檔'; end if;
  for f in select * from jsonb_array_elements(coalesce(d->'folders','[]')) loop
    select id into nid from public.wp_folders where name = f->>'name';
    if nid is null then insert into public.wp_folders(name, sort) values (f->>'name', coalesce((f->>'sort')::int,0)) returning id into nid; end if;
    fmap := fmap || jsonb_build_object(f->>'id', nid); nid := null;
  end loop;
  for f in select * from jsonb_array_elements(coalesce(d->'favorites','[]')) loop
    tid := (f->>'target_id')::bigint;
    if f->>'target_type' = 'album' and coalesce(f->>'url','') <> '' then
      select coalesce((select id from public.wp_albums where url = f->>'url' limit 1), tid) into tid;
    end if;
    insert into public.wp_favorites(target_type, target_id, folder_id, tags, note, sort, snapshot)
    values (f->>'target_type', tid, (fmap->>(f->>'folder_id'))::bigint, coalesce(f->'tags','[]'), coalesce(f->>'note',''), coalesce((f->>'sort')::int,0), coalesce(f->'snapshot','{}'))
    on conflict do nothing;
    n := n + 1;
  end loop;
  insert into public.wp_follows(person_id) select (x->>'person_id')::bigint from jsonb_array_elements(coalesce(d->'follows','[]')) x on conflict do nothing;
  return jsonb_build_object('imported', n);
end $$;

create or replace function public.wp_history_list(lim int default 60) returns jsonb language sql stable as $$
  select public.wp_cards(array(select album_id from public.wp_history order by last_viewed_at desc limit least(lim, 500))) $$;
