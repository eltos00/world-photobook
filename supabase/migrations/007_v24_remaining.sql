-- 世界寫真館 V2.4 剩餘資料庫變更（第 1 部分已套用）：審核規則、分類觸發器、照片瀑布流、自動寫真集、待審核區
-- 審核規則：擁有者判定後可選「以後同類自動套用」
create table if not exists public.wp_review_rules (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  reason text not null,                 -- scenery / nsfw_keyword / archive / age_unconfirmed / minor_hint
  kind text not null,                   -- group / keyword / all
  match text not null default '',       -- group_key 或關鍵字
  label text not null default '',       -- 顯示用（活動名稱等）
  decision text not null,               -- approve / reject
  basis text not null default '',
  enabled boolean not null default true,
  applied int not null default 0
);
alter table public.wp_review_rules enable row level security;
drop policy if exists wp_owner_all on public.wp_review_rules;
create policy wp_owner_all on public.wp_review_rules for all using (public.wp_is_owner()) with check (public.wp_is_owner());

-- 安全限制：核准規則不能整類放行「待確認成年」「裸露關鍵字」；未成年線索的泳裝／內衣類不能核准
create or replace function public.wp_review_rule_guard() returns trigger language plpgsql as $$
begin
  if new.decision = 'approve' and new.kind = 'all' and new.reason in ('age_unconfirmed','nsfw_keyword','minor_hint') then
    raise exception '此類型只能針對特定活動或關鍵字建立核准規則';
  end if;
  if new.decision = 'approve' and new.reason = 'age_unconfirmed' and coalesce(new.basis,'') = '' then
    raise exception '核准待確認成年的規則需要填寫依據';
  end if;
  if new.kind = 'keyword' and length(coalesce(new.match,'')) < 2 then raise exception '關鍵字至少 2 個字'; end if;
  return new;
end $$;
drop trigger if exists wp_review_rule_guard on public.wp_review_rules;
create trigger wp_review_rule_guard before insert or update on public.wp_review_rules for each row execute function public.wp_review_rule_guard();

create or replace function public.wp_match_rule(p_reason text, p_gkey text, p_txt text) returns public.wp_review_rules language sql stable as $$
  select r.* from public.wp_review_rules r
  where r.enabled and r.reason = p_reason
    and ((r.kind = 'group' and r.match = p_gkey) or (r.kind = 'keyword' and p_txt ilike '%' || r.match || '%') or r.kind = 'all')
  order by (r.decision = 'reject') desc, case r.kind when 'group' then 0 when 'keyword' then 1 else 2 end, r.id desc
  limit 1
$$;

create or replace function public.wp_photos_classify() returns trigger language plpgsql as $$
declare ev text; th text; txt text; reason text := ''; rule public.wp_review_rules;
begin
  ev := public.wp_event_tag(new.tags);
  th := coalesce((select x from unnest(coalesce(new.themes,'{}'::text[])) x where x in ('lingerie','bikini','swimsuit','gravure','fashion','race_queen','cheerleader','fitness','magazine') limit 1), 'photo');
  if ev is not null then new.group_key := 'ev:' || md5(ev); new.group_title := ev;
  elsif coalesce(new.photographer,'') <> '' and new.engine in ('openverse','flickr') then new.group_key := 'ph:' || md5(lower(new.photographer) || '|' || th); new.group_title := new.photographer;
  else new.group_key := 'th:' || th || ':' || coalesce(nullif(new.country,''),'global'); new.group_title := '';
  end if;
  if new.review_state in ('approved','rejected') and new.reviewed_at is not null then return new; end if;
  if new.status in ('excluded_nsfw','excluded_scenery','excluded_archive') then new.status := case when new.display_allowed then 'pending_analysis' else 'unlicensed' end; end if;
  txt := concat_ws(' ', new.title, new.description, new.tags::text, ev, new.photographer, new.page_url);
  if public.wp_is_nsfw_text(txt) then reason := 'nsfw_keyword';
  elsif public.wp_minor_hint(txt) and not (new.person_confirmed and new.person_id is not null) then reason := 'minor_hint';
  elsif public.wp_archive_hint(txt) then reason := 'archive';
  elsif new.person_id is null and not public.wp_person_centric(to_jsonb(new.categories)) and not public.wp_is_person_text(txt) then reason := 'scenery';
  elsif new.age_review = 'pending' then reason := 'age_unconfirmed';
  end if;
  new.review_reason := reason;
  new.review_hint := case when reason = 'age_unconfirmed' and public.wp_professional_context(txt) then 'professional_context' else '' end;
  new.review_state := case when reason = '' then 'none' else 'queued' end;
  if reason <> '' then
    rule := public.wp_match_rule(reason, new.group_key, txt);
    if rule.id is not null and not (rule.decision = 'approve' and reason = 'minor_hint' and new.themes && array['bikini','swimsuit','lingerie','gravure']) then
      new.review_state := case when rule.decision = 'approve' then 'approved' else 'rejected' end;
      new.review_hint := 'rule:' || rule.id;
      if rule.decision = 'approve' and reason = 'age_unconfirmed' then new.age_review := 'ok'; new.age_basis := 'rule:' || left(rule.basis, 80); end if;
      update public.wp_review_rules set applied = applied + 1 where id = rule.id;
    end if;
  end if;
  return new;
end $$;

create or replace function public.wp_review_decide(ids bigint[] default null, gkey text default '', reason text default '', decision text default 'approve',
  basis text default '', make_rule text default '', rule_match text default '', rule_label text default '')
returns jsonb language plpgsql security invoker as $$
declare n int := 0; blocked int := 0; rid bigint; extra int := 0;
begin
  if decision not in ('approve','reject') then raise exception '無效的判定'; end if;
  if decision = 'approve' and reason = 'age_unconfirmed' and coalesce(basis,'') = '' then raise exception '核准待確認成年需要選擇依據'; end if;
  if decision = 'approve' then
    select count(*) into blocked from public.wp_photos p
     where p.review_state = 'queued' and (ids is null or p.id = any(ids)) and (coalesce(gkey,'') = '' or p.group_key = gkey) and (coalesce(reason,'') = '' or p.review_reason = reason)
       and p.review_reason = 'minor_hint' and p.themes && array['bikini','swimsuit','lingerie','gravure'];
    update public.wp_photos p set review_state = 'approved', reviewed_at = now(),
      age_review = case when p.review_reason = 'age_unconfirmed' then 'ok' else p.age_review end,
      age_basis = case when p.review_reason = 'age_unconfirmed' then 'owner:' || left(basis, 80) else p.age_basis end
     where p.review_state = 'queued' and (ids is null or p.id = any(ids)) and (coalesce(gkey,'') = '' or p.group_key = gkey) and (coalesce(reason,'') = '' or p.review_reason = reason)
       and not (p.review_reason = 'minor_hint' and p.themes && array['bikini','swimsuit','lingerie','gravure'])
       and not (p.review_reason = 'age_unconfirmed' and coalesce(basis,'') = '');
  else
    update public.wp_photos p set review_state = 'rejected', reviewed_at = now()
     where p.review_state = 'queued' and (ids is null or p.id = any(ids)) and (coalesce(gkey,'') = '' or p.group_key = gkey) and (coalesce(reason,'') = '' or p.review_reason = reason);
  end if;
  get diagnostics n = row_count;
  -- 以後同類自動套用：建立規則並立即套用到目前待審的同類項目
  if coalesce(make_rule,'') in ('group','keyword','all') and coalesce(reason,'') <> '' then
    insert into public.wp_review_rules(reason, kind, match, label, decision, basis)
    values (reason, make_rule, case make_rule when 'group' then gkey when 'keyword' then rule_match else '' end, coalesce(nullif(rule_label,''), rule_match), decision, coalesce(basis,''))
    returning id into rid;
    update public.wp_photos p set reviewed_at = null, review_state = 'none' where p.review_state = 'queued' and p.review_reason = reason;
    update public.wp_photos set tags = tags where review_state = 'none' and review_reason = reason;
    select count(*) into extra from public.wp_photos where review_hint = 'rule:' || rid;
  end if;
  return jsonb_build_object('changed', n, 'blocked', blocked, 'rule_id', rid, 'rule_applied', extra);
end $$;

create or replace function public.wp_review_rules_list() returns jsonb language sql stable security invoker as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc), '[]'::jsonb) from public.wp_review_rules r
$$;
grant execute on function public.wp_review_decide(bigint[],text,text,text,text,text,text,text) to authenticated;
grant execute on function public.wp_review_rules_list() to authenticated;


-- 相簿：沒有人物線索或關鍵字可疑者送到既有的相簿審核清單，而不是自動隱藏
create or replace function public.wp_albums_scenery_guard() returns trigger language plpgsql as $$
begin
  if new.review_status in ('hidden') and tg_op = 'UPDATE' then return new; end if;
  if public.wp_is_nsfw_text(concat_ws(' ', new.title, new.title_original, new.description))
     or (new.person_id is null and not public.wp_person_centric(to_jsonb(new.categories))
         and not public.wp_is_person_text(concat_ws(' ', new.title, new.title_original, new.description))) then
    if new.review_status = 'visible' then new.review_status := 'pending_review'; end if;
  end if;
  return new;
end $$;
update public.wp_albums set review_status = 'pending_review' where review_status = 'hidden';


-- 可見條件：沒有待審或已核准，且成年條件成立
create or replace function public.wp_photo_visible(p public.wp_photos) returns boolean language sql immutable as $$
  select p.status not in ('duplicate') and p.review_state in ('none','approved') and p.age_review in ('n/a','ok')
$$;

create or replace function public.wp_photo_feed(q text default '', theme text default '', ctry text default '', min_edge int default 0,
  sort text default 'relevance', lim int default 60, off int default 0, gkey text default '')
returns jsonb language sql stable security invoker as $$
  with base as (
    select p.*, greatest(coalesce(p.width,0), coalesce(p.height,0)) as edge, count(*) over (partition by p.group_key) as gsize
    from public.wp_photos p
    where public.wp_photo_visible(p)
      and (coalesce(theme,'') = '' or theme = any(p.themes))
      and (coalesce(ctry,'') = '' or p.country = ctry)
      and (coalesce(gkey,'') = '' or p.group_key = gkey)
      and (min_edge = 0 or (min_edge > 0 and greatest(coalesce(p.width,0), coalesce(p.height,0)) >= min_edge) or (min_edge < 0 and p.width is null))
      and (coalesce(q,'') = '' or concat_ws(' ', p.title, p.description, p.tags::text, p.group_title, p.photographer, p.search_query) ilike '%' || q || '%')
  ), scored as (
    select b.*,
      (case when coalesce(theme,'') <> '' then 30 else least(cardinality(b.themes), 2) * 10 end)
      + least(b.edge, 4000) / 4000.0 * 30
      + case b.status when 'active' then 10 when 'pending_analysis' then 5 when 'unlicensed' then 3 when 'analysis_failed' then -25 when 'low_quality' then -10 else 0 end
      + case b.engine when 'commons' then 10 when 'flickr' then 8 when 'openverse' then 6 else 4 end
      + least(b.gsize, 20) * 0.5 + coalesce(b.quality_score, 50) / 10.0 as score
    from base b
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'queued', (select count(*) from public.wp_photos p where p.review_state = 'queued' and (coalesce(theme,'') = '' or theme = any(p.themes))),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'image_url', s.image_url, 'thumb_url', s.thumb_url, 'preview_url', s.preview_url, 'page_url', s.page_url,
        'width', s.width, 'height', s.height, 'title', s.title, 'author', s.photographer, 'license', s.license_name, 'grade', s.grade, 'display', s.display_allowed,
        'engine', s.engine, 'themes', s.themes, 'group_key', s.group_key, 'group_title', s.group_title, 'person_id', s.person_id, 'score', round(s.score::numeric, 1), 'fmt', s.fmt)
        order by s.ord)
      from (select sc.*, row_number() over (order by case when sort = 'newest' then extract(epoch from sc.created_at) when sort = 'resolution' then sc.edge else sc.score end desc, sc.id desc) ord
            from scored sc order by ord limit lim offset off) s), '[]'::jsonb))
$$;

create or replace function public.wp_photo_groups(theme text default '', ctry text default '', lim int default 60)
returns jsonb language sql stable security invoker as $$
  select coalesce(jsonb_agg(g order by (g->>'kind') desc, (g->>'count')::int desc), '[]'::jsonb) from (
    select jsonb_build_object('group_key', p.group_key, 'kind', left(p.group_key, 2), 'title', max(p.group_title), 'count', count(*),
      'hires', count(*) filter (where greatest(coalesce(p.width,0), coalesce(p.height,0)) >= 1920),
      'cover', (array_agg(coalesce(nullif(p.thumb_url,''), p.image_url) order by greatest(coalesce(p.width,0),coalesce(p.height,0)) desc))[1],
      'theme', max(p.themes[1]), 'country', max(p.country)) as g
    from public.wp_photos p
    where public.wp_photo_visible(p) and p.group_key <> ''
      and (coalesce(theme,'') = '' or theme = any(p.themes)) and (coalesce(ctry,'') = '' or p.country = ctry)
    group by p.group_key having count(*) >= 3
    order by count(*) desc limit lim) x
$$;


-- 待審核區：依原因列出；未成年線索與裸露關鍵字的項目不回傳縮圖（只給標題與原站連結）
create or replace function public.wp_review_queue(reason text default '', lim int default 60, off int default 0)
returns jsonb language sql stable security invoker as $$
  select jsonb_build_object(
    'counts', (select coalesce(jsonb_object_agg(r, n), '{}'::jsonb) from (select review_reason r, count(*) n from public.wp_photos where review_state = 'queued' group by 1) c),
    'groups', (select coalesce(jsonb_agg(x order by (x->>'count')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('group_key', group_key, 'title', coalesce(nullif(max(group_title),''), '未分組'), 'count', count(*),
          'hint', max(review_hint)) x
        from public.wp_photos where review_state = 'queued' and (coalesce(reason,'') = '' or review_reason = reason) group by group_key limit 50) g),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'page_url', p.page_url, 'reason', p.review_reason, 'hint', p.review_hint,
        'group_key', p.group_key, 'group_title', p.group_title, 'width', p.width, 'height', p.height, 'engine', p.engine, 'themes', p.themes,
        'tags', p.tags, 'thumb_url', case when p.review_reason in ('minor_hint','nsfw_keyword') then '' else p.thumb_url end) order by p.id desc)
      from (select * from public.wp_photos where review_state = 'queued' and (coalesce(reason,'') = '' or review_reason = reason) order by id desc limit lim offset off) p), '[]'::jsonb))
$$;




drop trigger if exists wp_photos_scenery_guard on public.wp_photos;
drop trigger if exists wp_photos_set_group on public.wp_photos;
drop trigger if exists wp_photos_classify on public.wp_photos;
create trigger wp_photos_classify before insert or update of tags, themes, title, description, photographer, age_review, person_id on public.wp_photos
  for each row execute function public.wp_photos_classify();
grant execute on function public.wp_photo_feed(text,text,text,int,text,int,int,text) to authenticated;
grant execute on function public.wp_photo_groups(text,text,int) to authenticated;
grant execute on function public.wp_review_queue(text,int,int) to authenticated;
update public.wp_photos set tags = tags where review_state not in ('approved','rejected');
