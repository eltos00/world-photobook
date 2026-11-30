-- V2.0：可插拔圖片搜尋引擎、搜尋紀錄（診斷中心）、A–E 分級、未具名照片的成年審核
alter table public.wp_photos
  add column if not exists engine text not null default '',
  add column if not exists grade text not null default '',
  add column if not exists search_query text not null default '',
  add column if not exists preview_url text not null default '',
  add column if not exists fmt text not null default '',
  add column if not exists age_review text not null default 'n/a',
  add column if not exists search_run_id bigint;
-- age_review：n/a（非敏感或已確認成年人物）、pending（敏感主題且無法確認成年，不進專輯）、ok（來源已確認成年或人工核可）、rejected
create index if not exists wp_photos_engine_idx on public.wp_photos(engine);
create index if not exists wp_photos_grade_idx on public.wp_photos(grade);
create index if not exists wp_photos_age_review_idx on public.wp_photos(age_review);

create table if not exists public.wp_engines (
  key text primary key,
  name text not null,
  needs_key boolean not null default false,
  paid text not null default 'free',          -- free / credit / paid
  free_quota text not null default '',
  enabled boolean not null default true,
  auto_search boolean not null default true,
  inline_preview text not null default 'full', -- full / thumb / none
  config jsonb not null default '{}'::jsonb,
  calls_total bigint not null default 0,
  calls_ok bigint not null default 0,
  calls_month int not null default 0,
  month text not null default '',
  results_total bigint not null default 0,
  long_edge_sum bigint not null default 0,
  long_edge_n bigint not null default 0,
  last_error text not null default '',
  last_ok_at timestamptz,
  notes text not null default '',
  sort int not null default 100
);
alter table public.wp_engines enable row level security;
drop policy if exists wp_owner_all on public.wp_engines;
create policy wp_owner_all on public.wp_engines for all using (public.wp_is_owner()) with check (public.wp_is_owner());

insert into public.wp_engines(key, name, needs_key, paid, free_quota, inline_preview, notes, sort) values
 ('commons', 'Wikimedia Commons', false, 'free', '不限（maxlag 禮貌限速）', 'full', '全部為開放授權，可站內高畫質瀏覽', 10),
 ('openverse', 'Openverse', false, 'free', '匿名：每頁 20 筆、每個搜尋最多約 240 筆、約每分鐘 20 次', 'full', '彙整 Flickr 等平台的 CC 授權圖片', 20),
 ('internet_archive', 'Internet Archive', false, 'free', '不限（禮貌限速）', 'thumb', '以典藏項目為單位；授權不一，未授權者僅原站瀏覽', 30),
 ('flickr', 'Flickr API', true, 'free', '非商業金鑰免費（每小時 3,600 次）；新申請可能需要 Flickr Pro', 'full', '含全部公開照片；未開放授權者依 Flickr API 條款附連結展示', 40),
 ('brave_images', 'Brave 圖片搜尋 API', true, 'credit', '每月 5 美元額度（約 1,000 次），需綁信用卡，超過每千次 5 美元', 'thumb', '全網圖片；站內只顯示 Brave 提供的縮圖，原圖到原站', 50),
 ('searxng', 'SearXNG（自架）', true, 'free', '自架實例不限；公開實例多半關閉 JSON 並禁止程式使用', 'thumb', '彙整多個搜尋引擎的圖片結果，需要你自己的實例網址', 60)
on conflict (key) do update set name = excluded.name, needs_key = excluded.needs_key, paid = excluded.paid,
  free_quota = excluded.free_quota, inline_preview = excluded.inline_preview, notes = excluded.notes, sort = excluded.sort;

create table if not exists public.wp_search_runs (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  label text not null default '',
  params jsonb not null default '{}'::jsonb,
  status text not null default 'running',
  elapsed_ms int,
  totals jsonb not null default '{}'::jsonb,
  per_engine jsonb not null default '{}'::jsonb,
  queries jsonb not null default '[]'::jsonb,
  excluded jsonb not null default '{}'::jsonb,
  errors jsonb not null default '[]'::jsonb
);
alter table public.wp_search_runs enable row level security;
drop policy if exists wp_owner_all on public.wp_search_runs;
create policy wp_owner_all on public.wp_search_runs for all using (public.wp_is_owner()) with check (public.wp_is_owner());

-- 專輯只收：非敏感、已確認成年人物、或已通過成年審核的照片
create or replace function public.wp_eligible_photos(r public.wp_album_rules) returns setof public.wp_photos language sql stable as $$
  select ph.* from public.wp_photos ph
  where ph.status = 'active' and ph.display_allowed
    and ph.age_review in ('n/a', 'ok')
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

delete from public.wp_settings where key = 'albums_reclassified_v2';
