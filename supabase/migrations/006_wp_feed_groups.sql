-- V2.4：照片瀑布流、自動寫真集分組、成年依據（具名成年人物／標記來源／專業商業攝影情境），姓名非必要
alter table public.wp_photos
  add column if not exists age_basis text not null default '',
  add column if not exists group_key text not null default '',
  add column if not exists group_title text not null default '';
create index if not exists wp_photos_group_key_idx on public.wp_photos(group_key);

create or replace function public.wp_minor_hint(t text) returns boolean language sql immutable as $$
  select coalesce(t,'') ~* '(\m(teens?|teenage|teenagers?|preteens?|tweens?|junior|kids?|child|children|schoolgirls?|school ?girls?|students?|high ?school|middle ?school|elementary|youth|under ?18|minors?|u-?1[0-7])\M)|少女|女子高生|女子中学生|中学生|高校生|小学生|ジュニア|ＪＫ|여고생|중학생|고등학생|미성년|청소년|學生|中學|高中|國中|國小|未成年'
$$;
create or replace function public.wp_professional_context(t text) returns boolean language sql immutable as $$
  select coalesce(t,'') ~* '(\m(fashion ?shows?|runway|catwalk|fashion ?week|swim ?week|lingerie ?shows?|d[ée]fil[ée]|desfile|pasarela|brand ?campaign|ad ?campaign|lookbook|collection ?launch|motor ?shows?|auto ?shows?|auto ?salon|race ?queens?|grid ?girls?|promo(tional)? ?models?)\M)|ファッションショー|ランウェイ|コレクション|モーターショー|オートサロン|レースクイーン|패션쇼|런웨이|모터쇼|레이싱모델|레이싱걸|時裝秀|走秀|時裝週|車展|賽車女郎|showgirl'
$$;

create or replace function public.wp_event_tag(tags jsonb) returns text language sql immutable as $$
  select t from jsonb_array_elements_text(coalesce(tags,'[]'::jsonb)) t
  where t !~* '^(files?|images?|media|pages|items|photographs (taken|by)|taken with|uploaded|flickr|cc-|creative commons|license|self-published|quality|supported|glam|information field|artworks|pd |cc |public domain|all media|young women|women |people |black |white |red |blue |portrait photographs|female |unidentified)'
    and (t ~ '(19|20)\d\d' or t ~* '(show|festival|week|expo|salon|campaign|collection|photoshoot|session|shoot|gala|award|premiere|convention|event|撮影会|ショー|패션쇼|화보)')
  order by length(t) limit 1
$$;

create or replace function public.wp_set_group() returns trigger language plpgsql as $$
declare ev text; th text; txt text;
begin
  ev := public.wp_event_tag(new.tags);
  th := coalesce((select x from unnest(coalesce(new.themes,'{}'::text[])) x where x in ('lingerie','bikini','swimsuit','gravure','fashion','race_queen','cheerleader','fitness','magazine') limit 1), 'photo');
  if ev is not null then
    new.group_key := 'ev:' || md5(ev); new.group_title := ev;
  elsif coalesce(new.photographer,'') <> '' and new.engine in ('openverse','flickr') then
    new.group_key := 'ph:' || md5(lower(new.photographer) || '|' || th); new.group_title := new.photographer;
  else
    new.group_key := 'th:' || th || ':' || coalesce(nullif(new.country,''),'global'); new.group_title := '';
  end if;
  txt := concat_ws(' ', new.title, new.description, new.tags::text, ev);
  if public.wp_minor_hint(txt) and not (new.person_confirmed and new.person_id is not null) then
    new.age_review := 'rejected'; new.age_basis := 'minor_hint';
  elsif new.age_review = 'pending' and public.wp_professional_context(txt) then
    new.age_review := 'ok'; new.age_basis := 'professional_context';
  end if;
  return new;
end $$;
drop trigger if exists wp_photos_set_group on public.wp_photos;
create trigger wp_photos_set_group before insert or update of tags, themes, title, photographer on public.wp_photos
  for each row execute function public.wp_set_group();

update public.wp_photos set tags = tags where id is not null;

create or replace function public.wp_photo_feed(q text default '', theme text default '', ctry text default '', min_edge int default 0,
  sort text default 'relevance', lim int default 60, off int default 0, gkey text default '')
returns jsonb language sql stable security invoker as $$
  with base as (
    select p.*, greatest(coalesce(p.width,0), coalesce(p.height,0)) as edge,
      count(*) over (partition by p.group_key) as gsize
    from public.wp_photos p
    where p.status not in ('excluded_nsfw','excluded_scenery','duplicate')
      and p.age_review in ('n/a','ok')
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
    'pending_age', (select count(*) from public.wp_photos p where p.age_review = 'pending' and p.status not in ('excluded_nsfw','excluded_scenery','duplicate')
                     and (coalesce(theme,'') = '' or theme = any(p.themes))),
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
    select jsonb_build_object('group_key', p.group_key, 'kind', left(p.group_key, 2),
      'title', max(p.group_title), 'count', count(*),
      'hires', count(*) filter (where greatest(coalesce(p.width,0), coalesce(p.height,0)) >= 1920),
      'cover', (array_agg(coalesce(nullif(p.thumb_url,''), p.image_url) order by greatest(coalesce(p.width,0),coalesce(p.height,0)) desc))[1],
      'theme', max(p.themes[1]), 'country', max(p.country)) as g
    from public.wp_photos p
    where p.status not in ('excluded_nsfw','excluded_scenery','duplicate') and p.age_review in ('n/a','ok') and p.group_key <> ''
      and (coalesce(theme,'') = '' or theme = any(p.themes)) and (coalesce(ctry,'') = '' or p.country = ctry)
    group by p.group_key having count(*) >= 3
    order by count(*) desc limit lim) x
$$;
grant execute on function public.wp_photo_feed(text,text,text,int,text,int,int,text) to authenticated;
grant execute on function public.wp_photo_groups(text,text,int) to authenticated;
