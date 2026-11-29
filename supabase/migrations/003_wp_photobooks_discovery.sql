-- 第 25 章：系統虛擬寫真集；第 24 章：探索任務控制
create or replace function public.wp_photobooks(pid bigint default null, lim int default 100) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x order by x.updated_at desc), '[]') from (
    select v.id, v.series_key, v.title, v.person_id, v.theme, v.vol, v.mode, v.target_count, v.updated_at, v.last_new_at, v.created_at,
      p.name_zh as person_name, true as is_virtual,
      (select count(*) from public.wp_virtual_album_items i where i.album_id = v.id) as photo_count,
      (select count(*) from public.wp_virtual_album_items i where i.album_id = v.id and i.photo_id not in (select photo_id from public.wp_photo_views)) as unseen,
      (select count(*) from public.wp_virtual_album_items i where i.album_id = v.id and i.added_at > coalesce(rp.last_opened_at, v.created_at)) as new_count,
      coalesce((select coalesce(nullif(ph.thumb_url,''), ph.image_url) from public.wp_photos ph where ph.id = v.cover_photo_id), '') as cover_url,
      rp.position as progress
    from public.wp_virtual_albums v left join public.wp_people p on p.id = v.person_id
      left join public.wp_reading_progress rp on rp.target_type = 'photobook' and rp.target_id = v.id
    where pid is null or v.person_id = pid
    order by v.updated_at desc limit lim) x $$;

create or replace function public.wp_eligible_photos(r public.wp_album_rules) returns setof public.wp_photos language sql stable as $$
  select ph.* from public.wp_photos ph
  where ph.status = 'active' and ph.display_allowed
    and (r.person_id is null or (ph.person_id = r.person_id and ph.person_confirmed))
    and least(coalesce(ph.width,0), coalesce(ph.height,0)) >= coalesce(r.min_short_side, 600)
    and coalesce(ph.quality_score, 0) >= coalesce(r.min_quality, 40)
    and (coalesce(r.country,'') = '' or ph.country = any(public.wp_country_codes(array[r.country])))
    and (r.year is null or left(ph.published_at, 4) = r.year::text)
    and (r.source_id is null or ph.source_id = r.source_id or exists(select 1 from public.wp_photo_sources s where s.photo_id = ph.id and s.source_id = r.source_id))
    and (coalesce(r.event,'') = '' or ph.event ilike '%' || r.event || '%')
    and (coalesce(r.category,'') = '' or ph.categories ? r.category)
    and (r.tags is null or r.tags = '[]'::jsonb or ph.tags ?| array(select jsonb_array_elements_text(r.tags)))
  order by nullif(ph.published_at,'') nulls last, ph.created_at, ph.id $$;

create or replace function public.wp_pick_cover(vid bigint) returns bigint language sql stable as $$
  select ph.id from public.wp_virtual_album_items i join public.wp_photos ph on ph.id = i.photo_id where i.album_id = vid
  order by (ph.height > ph.width) desc, coalesce(ph.quality_score,0) desc, coalesce(ph.width,0)*coalesce(ph.height,0) desc limit 1 $$;

create or replace function public.wp_vol_title(person text, theme text, vol int) returns text language sql immutable as $$
  select concat_ws('－', nullif(person,''), coalesce(nullif(theme,''), '精選寫真'), 'Vol.' || lpad(vol::text, 2, '0')) $$;

-- 依條件建立虛擬寫真集（自動分冊、依活動／年份分章、時間排序、自動封面）
create or replace function public.wp_build_photobooks(p jsonb) returns jsonb language plpgsql as $$
declare r public.wp_album_rules; tgt int := nullif((p->>'target_count')::int, 0); md text := coalesce(nullif(p->>'mode',''), 'fixed');
  pname text := ''; skey text; vol int := 0; vid bigint; cnt int := 0; n int := 0; ids bigint[] := '{}'; ph record; total int;
  diag jsonb;
begin
  insert into public.wp_album_rules(person_id, country, year, source_id, event, category, tags, theme, min_quality, min_short_side)
  values (nullif(p->>'person_id','')::bigint, coalesce(p->>'country',''), nullif(p->>'year','')::int, nullif(p->>'source_id','')::bigint,
          coalesce(p->>'event',''), coalesce(p->>'category',''), coalesce(p->'tags','[]'), coalesce(p->>'theme',''),
          coalesce((p->>'min_quality')::int, 40), coalesce((p->>'min_short_side')::int, 600))
  returning * into r;
  if r.person_id is not null then select coalesce(nullif(name_zh,''), name_original) into pname from public.wp_people where id = r.person_id; end if;
  select count(*) into total from public.wp_eligible_photos(r);
  if total = 0 then
    diag := jsonb_build_object(
      'person_photos', (select count(*) from public.wp_photos where r.person_id is null or person_id = r.person_id),
      'unconfirmed', (select count(*) from public.wp_photos where r.person_id is not null and person_id = r.person_id and not person_confirmed),
      'no_display', (select count(*) from public.wp_photos where (r.person_id is null or person_id = r.person_id) and not display_allowed),
      'pending_analysis', (select count(*) from public.wp_photos where (r.person_id is null or person_id = r.person_id) and status = 'pending_analysis'),
      'low_quality', (select count(*) from public.wp_photos where (r.person_id is null or person_id = r.person_id) and status in ('active','low_quality') and (coalesce(quality_score,0) < r.min_quality or least(coalesce(width,0),coalesce(height,0)) < r.min_short_side)),
      'duplicates', (select count(*) from public.wp_photos where (r.person_id is null or person_id = r.person_id) and status = 'duplicate'));
    delete from public.wp_album_rules where id = r.id;
    return jsonb_build_object('created', 0, 'eligible', 0, 'diagnostics', diag);
  end if;
  skey := md5(r.id::text || now()::text);
  for ph in select * from public.wp_eligible_photos(r) loop
    if vid is null or (tgt is not null and cnt >= tgt) then
      vol := vol + 1; cnt := 0;
      insert into public.wp_virtual_albums(series_key, title, person_id, theme, vol, mode, rule_id, target_count, description)
      values (skey, coalesce(nullif(p->>'title',''), public.wp_vol_title(pname, r.theme, vol)) || case when nullif(p->>'title','') is not null and vol > 1 then ' Vol.' || lpad(vol::text,2,'0') else '' end,
              r.person_id, r.theme, vol, md, r.id, tgt, '本寫真集由世界寫真館依公開授權攝影作品自動整理，非官方出版品。')
      returning id into vid;
      ids := ids || vid;
    end if;
    cnt := cnt + 1; n := n + 1;
    insert into public.wp_virtual_album_items(album_id, photo_id, position, chapter)
    values (vid, ph.id, cnt, coalesce(nullif(ph.event,''), nullif(left(ph.published_at,4),''), '未分類'));
  end loop;
  update public.wp_virtual_albums v set cover_photo_id = public.wp_pick_cover(v.id),
    chapters = coalesce((select jsonb_agg(distinct chapter) from public.wp_virtual_album_items where album_id = v.id), '[]')
  where v.id = any(ids);
  return jsonb_build_object('created', array_length(ids,1), 'ids', to_jsonb(ids), 'photos', n, 'eligible', total);
end $$;

-- 動態寫真集：加入新的合格照片（附加在最後，不影響既有閱讀進度；滿冊自動開新一冊）
create or replace function public.wp_refresh_photobooks(only_id bigint default null) returns jsonb language plpgsql as $$
declare s record; r public.wp_album_rules; last public.wp_virtual_albums; ph record; cnt int; added int := 0; pname text; newvol bigint;
begin
  for s in select series_key, max(vol) mv from public.wp_virtual_albums where mode = 'dynamic' and rule_id is not null
           and (only_id is null or series_key = (select series_key from public.wp_virtual_albums where id = only_id)) group by series_key loop
    select * into last from public.wp_virtual_albums where series_key = s.series_key and vol = s.mv;
    select * into r from public.wp_album_rules where id = last.rule_id;
    select coalesce(nullif(name_zh,''), name_original) into pname from public.wp_people where id = r.person_id;
    select count(*) into cnt from public.wp_virtual_album_items where album_id = last.id;
    for ph in select e.* from public.wp_eligible_photos(r) e
              where not exists(select 1 from public.wp_virtual_album_items i join public.wp_virtual_albums v on v.id = i.album_id
                               where v.series_key = s.series_key and i.photo_id = e.id) loop
      if last.target_count is not null and cnt >= last.target_count then
        insert into public.wp_virtual_albums(series_key, title, person_id, theme, vol, mode, rule_id, target_count, description)
        values (s.series_key, public.wp_vol_title(pname, r.theme, last.vol + 1), r.person_id, r.theme, last.vol + 1, 'dynamic', r.id, last.target_count, last.description)
        returning * into last;
        cnt := 0;
      end if;
      cnt := cnt + 1; added := added + 1;
      insert into public.wp_virtual_album_items(album_id, photo_id, position, chapter)
      values (last.id, ph.id, coalesce((select max(position) from public.wp_virtual_album_items where album_id = last.id), 0) + 1,
              coalesce(nullif(ph.event,''), nullif(left(ph.published_at,4),''), '未分類'));
      update public.wp_virtual_albums set last_new_at = now(), updated_at = now(),
        cover_photo_id = coalesce(cover_photo_id, public.wp_pick_cover(last.id)),
        chapters = coalesce((select jsonb_agg(distinct chapter) from public.wp_virtual_album_items where album_id = last.id), '[]')
      where id = last.id;
    end loop;
  end loop;
  return jsonb_build_object('added', added);
end $$;

create or replace function public.wp_photobook_detail(vid bigint) returns jsonb language sql stable as $$
  select to_jsonb(v) || jsonb_build_object(
    'person', case when v.person_id is null then null else public.wp_people_cards(array[v.person_id])->0 end,
    'series', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'vol', o.vol, 'title', o.title) order by o.vol) from public.wp_virtual_albums o where o.series_key = v.series_key), '[]'),
    'rule', (select to_jsonb(r) from public.wp_album_rules r where r.id = v.rule_id),
    'progress', (select to_jsonb(rp) from public.wp_reading_progress rp where rp.target_type='photobook' and rp.target_id = v.id),
    'favorite', exists(select 1 from public.wp_favorites f where f.target_type='photobook' and f.target_id = v.id),
    'new_count', (select count(*) from public.wp_virtual_album_items i where i.album_id = v.id and i.added_at > coalesce((select last_opened_at from public.wp_reading_progress where target_type='photobook' and target_id=v.id), v.created_at)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('photo_id', ph.id, 'position', i.position, 'chapter', i.chapter, 'added_at', i.added_at,
        'image_url', ph.image_url, 'thumb_url', ph.thumb_url, 'page_url', ph.page_url, 'width', ph.width, 'height', ph.height,
        'photographer', ph.photographer, 'license', ph.license_name, 'published_at', ph.published_at, 'title', ph.title,
        'quality_score', ph.quality_score, 'scene', ph.scene, 'viewed', exists(select 1 from public.wp_photo_views pv where pv.photo_id = ph.id)) order by i.position)
      from public.wp_virtual_album_items i join public.wp_photos ph on ph.id = i.photo_id where i.album_id = v.id and ph.display_allowed), '[]'))
  from public.wp_virtual_albums v where v.id = vid $$;

create or replace function public.wp_photobook_open(vid bigint) returns jsonb language plpgsql as $$
declare d jsonb;
begin
  d := public.wp_photobook_detail(vid);
  insert into public.wp_reading_progress(target_type, target_id, position, last_opened_at) values ('photobook', vid, 0, now())
  on conflict (target_type, target_id) do update set last_opened_at = now();
  return d;
end $$;

create or replace function public.wp_photobook_progress(vid bigint, pid bigint, pos int) returns void language sql as $$
  insert into public.wp_reading_progress(target_type, target_id, photo_id, position, updated_at) values ('photobook', vid, pid, pos, now())
  on conflict (target_type, target_id) do update set photo_id = pid, position = pos, updated_at = now();
  insert into public.wp_photo_views(photo_id) values (pid) on conflict do nothing $$;

create or replace function public.wp_photobook_reorder(vid bigint, ids bigint[]) returns void language sql as $$
  update public.wp_virtual_album_items i set position = array_position(ids, i.photo_id) where i.album_id = vid and i.photo_id = any(ids);
  update public.wp_virtual_albums set mode = 'fixed', updated_at = now() where id = vid $$;

create or replace function public.wp_photobook_update(vid bigint, p jsonb) returns jsonb language sql as $$
  update public.wp_virtual_albums set title = coalesce(p->>'title', title), mode = coalesce(p->>'mode', mode),
    cover_photo_id = coalesce(nullif(p->>'cover_photo_id','')::bigint, cover_photo_id), layout = coalesce(p->>'layout', layout), updated_at = now()
  where id = vid;
  update public.wp_virtual_album_items set chapter = p->'rename_chapter'->>'to'
  where album_id = vid and p ? 'rename_chapter' and chapter = p->'rename_chapter'->>'from';
  select public.wp_photobook_detail(vid) $$;

create or replace function public.wp_person_photos(pid bigint, sort text default 'newest', pg int default 1) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'total', (select count(*) from public.wp_photos where person_id = pid and person_confirmed and display_allowed and status = 'active'),
    'items', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id, image_url, thumb_url, page_url, width, height, photographer, license_name, published_at, quality_score, created_at, title, event
      from public.wp_photos where person_id = pid and person_confirmed and display_allowed and status = 'active'
      order by case when sort = 'added' then created_at end desc nulls last, nullif(published_at,'') desc nulls last, id desc
      limit 60 offset (greatest(pg,1)-1)*60) x), '[]')) $$;

create or replace function public.wp_photo_review_list() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'reason', q.reason, 'created_at', q.created_at, 'photo', to_jsonb(ph),
      'suggested', case when q.suggested_person_id is null then null else public.wp_people_cards(array[q.suggested_person_id])->0 end) order by q.created_at desc), '[]')
  from public.wp_photo_review_queue q join public.wp_photos ph on ph.id = q.photo_id where q.resolved_at is null $$;

create or replace function public.wp_photo_review_resolve(qid bigint, action text, pid bigint default null) returns jsonb language plpgsql as $$
declare ph bigint;
begin
  select photo_id into ph from public.wp_photo_review_queue where id = qid;
  if action = 'confirm' then
    update public.wp_photos set person_id = coalesce(pid, person_id), person_confirmed = true, identity_basis = 'manual' where id = ph;
  elsif action = 'reject' then
    update public.wp_photos set person_confirmed = false, person_id = null where id = ph;
  elsif action = 'hide' then
    update public.wp_photos set status = 'hidden' where id = ph;
  end if;
  update public.wp_photo_review_queue set resolved_at = now(), resolution = action where id = qid;
  return jsonb_build_object('ok', true);
end $$;

-- 第 24 章：探索任務
create or replace function public.wp_discovery_start(p jsonb) returns jsonb language plpgsql as $$
declare jid bigint; running boolean;
begin
  running := exists(select 1 from public.wp_discovery_jobs where status = 'running');
  insert into public.wp_discovery_jobs(mode, countries, categories, target, status, started_at, last_tick_at, stats)
  values (coalesce(nullif(p->>'mode',''), 'global'), coalesce(p->'countries','[]'), coalesce(p->'categories','[]'),
          coalesce((p->>'target')::int, 50), case when running then 'queued' else 'running' end,
          case when running then null else now() end, now(),
          '{"people_found":0,"people_new":0,"albums_found":0,"albums_new":0,"full_free":0,"free_preview":0,"duplicates":0,"pending_review":0,"failed_sources":0,"photos_new":0,"units":0}')
  returning id into jid;
  return jsonb_build_object('id', jid, 'queued', running);
end $$;

create or replace function public.wp_discovery_control(jid bigint, action text) returns jsonb language plpgsql as $$
declare j public.wp_discovery_jobs;
begin
  select * into j from public.wp_discovery_jobs where id = jid;
  if not found then raise exception '找不到探索任務'; end if;
  if action = 'pause' and j.status = 'running' then update public.wp_discovery_jobs set status = 'paused' where id = jid;
  elsif action = 'resume' and j.status in ('paused','queued') then
    update public.wp_discovery_jobs set status = 'paused' where status = 'running' and id <> jid;
    update public.wp_discovery_jobs set status = 'running', started_at = coalesce(started_at, now()), last_tick_at = now() where id = jid;
  elsif action = 'stop' then update public.wp_discovery_jobs set status = 'stopped', finished_at = now() where id = jid and status not in ('done','stopped');
  elsif action = 'restart' then return public.wp_discovery_start(jsonb_build_object('mode', j.mode, 'countries', j.countries, 'categories', j.categories, 'target', j.target));
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.wp_discovery_status() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(to_jsonb(j) order by j.id desc) from (select * from public.wp_discovery_jobs order by id desc limit 15) j), '[]'),
    'countries', coalesce((select jsonb_agg(to_jsonb(c) order by c.country) from public.wp_discovery_countries c), '[]'),
    'counts', public.wp_meta_counts(),
    'now', now()) $$;
