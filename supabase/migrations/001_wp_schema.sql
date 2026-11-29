-- 世界寫真館 World Photobook 雲端版：資料表（全部以 wp_ 開頭，與同專案其他應用程式分開）
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists public.wp_config(
  id int primary key default 1 check (id = 1),
  owner_id uuid,
  worker_secret text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  worker_lock_until timestamptz,
  first_run_done boolean not null default false,
  created_at timestamptz not null default now()
);
insert into public.wp_config(id) values (1) on conflict do nothing;

create table if not exists public.wp_settings(key text primary key, value jsonb);

create table if not exists public.wp_sources(
  id bigserial primary key, name text not null, adapter text not null, base_url text default '',
  config jsonb not null default '{}', keywords jsonb not null default '[]', enabled boolean not null default false,
  status text not null default 'pending', interval_hours real not null default 12,
  auto_collect_allowed boolean not null default false, display_allowed boolean not null default false,
  cover_hotlink boolean not null default true, adult_verified_source boolean not null default false,
  robots_checked_at timestamptz, terms_note text default '', last_run_at timestamptz, next_run_at timestamptz,
  last_success_at timestamptz, last_error text default '', item_count int not null default 0, created_at timestamptz default now()
);
create table if not exists public.wp_source_logs(id bigserial primary key, source_id bigint, at timestamptz default now(), level text, message text);
create index if not exists wp_source_logs_src on public.wp_source_logs(source_id, id desc);

create table if not exists public.wp_people(
  id bigserial primary key, name_zh text default '', name_zh_source text default 'original', name_original text default '',
  name_en text default '', aliases jsonb not null default '[]', nationality text default '', active_region text default '',
  profession text default '', bio text default '', cover_url text default '', wikidata_id text, wikipedia_url text default '',
  birth_date text default '', age_status text not null default 'unknown', needs_review boolean not null default false,
  merged_into bigint, key text unique, discovered_by text default '', occupations jsonb default '[]',
  search_text text default '', created_at timestamptz default now(), updated_at timestamptz default now()
);
create unique index if not exists wp_people_wd on public.wp_people(wikidata_id) where wikidata_id is not null and wikidata_id <> '';
create index if not exists wp_people_trgm on public.wp_people using gin (search_text extensions.gin_trgm_ops);
create index if not exists wp_people_nat on public.wp_people(nationality);

create table if not exists public.wp_albums(
  id bigserial primary key, title text not null, title_original text default '', title_zh text default '',
  title_zh_pending boolean default false, description text default '', person_id bigint references public.wp_people(id) on delete set null,
  person_name text default '', country text default '', shoot_location text default '', categories jsonb not null default '[]',
  published_at text default '', collected_at timestamptz default now(), cover_url text default '', photo_count int,
  url text not null, canonical_url text unique, source_id bigint, source_album_id text default '', photographer text default '',
  license text default '', license_url text default '', free_status text not null default 'unconfirmed',
  age_status text not null default 'unknown', display_allowed boolean not null default false, cover_allowed boolean not null default false,
  link_status text not null default 'unchecked', last_verified_at timestamptz, review_status text not null default 'visible',
  title_norm text default '', search_text text default '', discovered_by text default '', updated_at timestamptz default now()
);
create index if not exists wp_albums_trgm on public.wp_albums using gin (search_text extensions.gin_trgm_ops);
create index if not exists wp_albums_src on public.wp_albums(source_id, source_album_id);
create index if not exists wp_albums_person on public.wp_albums(person_id);
create index if not exists wp_albums_col on public.wp_albums(collected_at desc);
create index if not exists wp_albums_country on public.wp_albums(country);
create index if not exists wp_albums_review on public.wp_albums(review_status);

create table if not exists public.wp_album_categories(album_id bigint references public.wp_albums(id) on delete cascade, category text, primary key(album_id, category));
create index if not exists wp_album_cat on public.wp_album_categories(category, album_id);
create table if not exists public.wp_album_links(id bigserial primary key, album_id bigint references public.wp_albums(id) on delete cascade,
  source_id bigint, url text, source_album_id text default '', unique(url, source_id));
create index if not exists wp_album_links_url on public.wp_album_links(url);
create table if not exists public.wp_album_photos(id bigserial primary key, album_id bigint references public.wp_albums(id) on delete cascade,
  idx int, image_url text, thumb_url text default '', page_url text default '', width int, height int, author text default '',
  license text default '', sha1 text default '');
create index if not exists wp_album_photos_a on public.wp_album_photos(album_id, idx);

-- 第 25 章：單張照片
create table if not exists public.wp_photo_licenses(id bigserial primary key, name text unique not null, url text default '',
  display_allowed boolean not null default false, download_allowed boolean not null default false,
  attribution_required boolean not null default true, notes text default '');
create table if not exists public.wp_photos(
  id bigserial primary key, canonical_key text unique not null, image_url text not null, thumb_url text default '', page_url text default '',
  sha256 text default '', sha256_of text default '', phash text default '', dhash text default '', width int, height int, ratio real,
  title text default '', description text default '', person_id bigint references public.wp_people(id) on delete set null,
  person_confirmed boolean not null default false, identity_basis text default '', published_at text default '',
  photographer text default '', source_id bigint, album_id bigint references public.wp_albums(id) on delete set null,
  license_id bigint references public.wp_photo_licenses(id), license_name text default '', display_allowed boolean not null default false,
  download_allowed boolean not null default false, quality_score int, quality_flags jsonb default '[]', scene jsonb default '{}',
  categories jsonb not null default '[]', country text default '', event text default '', magazine text default '',
  tags jsonb not null default '[]', status text not null default 'pending_analysis', duplicate_of bigint,
  analyzed_at timestamptz, last_verified_at timestamptz, created_at timestamptz default now()
);
create index if not exists wp_photos_person on public.wp_photos(person_id, status);
create index if not exists wp_photos_status on public.wp_photos(status, created_at);
create index if not exists wp_photos_sha on public.wp_photos(sha256);
create index if not exists wp_photos_dhash on public.wp_photos(dhash);
create table if not exists public.wp_photo_sources(id bigserial primary key, photo_id bigint references public.wp_photos(id) on delete cascade,
  source_id bigint, url text, page_url text default '', first_seen timestamptz default now(), unique(photo_id, url));
create table if not exists public.wp_album_rules(id bigserial primary key, person_id bigint, country text default '', year int,
  source_id bigint, event text default '', category text default '', tags jsonb default '[]', theme text default '',
  min_quality int default 40, min_short_side int default 600, created_at timestamptz default now());
create table if not exists public.wp_virtual_albums(
  id bigserial primary key, series_key text not null, title text not null, person_id bigint references public.wp_people(id) on delete cascade,
  theme text default '', vol int not null default 1, mode text not null default 'fixed', rule_id bigint references public.wp_album_rules(id) on delete set null,
  target_count int, cover_photo_id bigint, description text default '', layout text default 'single', chapters jsonb default '[]',
  created_at timestamptz default now(), updated_at timestamptz default now(), last_new_at timestamptz
);
create table if not exists public.wp_virtual_album_items(album_id bigint references public.wp_virtual_albums(id) on delete cascade,
  photo_id bigint references public.wp_photos(id) on delete cascade, position double precision not null, chapter text default '',
  added_at timestamptz default now(), primary key(album_id, photo_id));
create index if not exists wp_vai_pos on public.wp_virtual_album_items(album_id, position);
create table if not exists public.wp_reading_progress(target_type text, target_id bigint, photo_id bigint, position int default 0,
  last_opened_at timestamptz, updated_at timestamptz default now(), primary key(target_type, target_id));
create table if not exists public.wp_photo_views(photo_id bigint primary key, viewed_at timestamptz default now());
create table if not exists public.wp_photo_review_queue(id bigserial primary key, photo_id bigint unique references public.wp_photos(id) on delete cascade,
  reason text, suggested_person_id bigint, created_at timestamptz default now(), resolved_at timestamptz, resolution text);

-- 個人資料
create table if not exists public.wp_folders(id bigserial primary key, name text not null, sort int default 0, cover_album_id bigint, created_at timestamptz default now());
create table if not exists public.wp_favorites(id bigserial primary key, target_type text not null, target_id bigint not null,
  folder_id bigint, tags jsonb not null default '[]', note text default '', sort int default 0, snapshot jsonb default '{}',
  created_at timestamptz default now(), unique(target_type, target_id));
create table if not exists public.wp_follows(person_id bigint primary key, created_at timestamptz default now());
create table if not exists public.wp_history(album_id bigint primary key, last_viewed_at timestamptz default now(), last_index int default 0, view_count int default 0);

-- 排程與探索
create table if not exists public.wp_job_runs(id bigserial primary key, job text, source_id bigint, started_at timestamptz default now(),
  finished_at timestamptz, status text, added int default 0, updated int default 0, message text default '');
create table if not exists public.wp_discovery_jobs(
  id bigserial primary key, mode text not null default 'global', countries jsonb not null default '[]', categories jsonb not null default '[]',
  target int not null default 50, status text not null default 'queued', stats jsonb not null default '{}', by_country jsonb not null default '{}',
  current_country text default '', current_source text default '', started_at timestamptz, finished_at timestamptz,
  elapsed_sec int not null default 0, last_tick_at timestamptz, cursor jsonb not null default '{}', errors jsonb not null default '[]',
  created_at timestamptz default now()
);
create table if not exists public.wp_discovery_countries(country text primary key, priority int not null default 1, excluded boolean not null default false,
  people_offset int not null default 0, album_offset int not null default 0, units int not null default 0, found int not null default 0,
  fail_count int not null default 0, last_run_at timestamptz);
create table if not exists public.wp_seen(key text primary key, kind text, seen_at timestamptz default now());
create table if not exists public.wp_host_hits(host text primary key, last_at timestamptz default now());

insert into public.wp_discovery_countries(country) select unnest(array['jp','kr','tw','hk','cn','th','vn','ph','my','sg','id','in','us','ca','gb','fr','de','it','es','ru','ua','br','mx','au'])
on conflict do nothing;
insert into public.wp_photo_licenses(name, display_allowed, download_allowed, attribution_required, notes) values
 ('CC0', true, true, false, '公眾領域貢獻'), ('Public domain', true, true, false, '公有領域'),
 ('CC BY', true, true, true, '需標示作者'), ('CC BY-SA', true, true, true, '需標示作者，相同方式分享'),
 ('CC BY-NC', true, true, true, '非商業（私人用途可）'), ('CC BY-NC-SA', true, true, true, '非商業、相同方式分享'),
 ('CC BY-ND', true, false, true, '禁止改作'), ('CC BY-NC-ND', true, false, true, '非商業、禁止改作'),
 ('使用者自有', true, true, false, '使用者合法取得並自行匯入'), ('未授權／僅供原站觀看', false, false, true, '只保留原始連結')
on conflict do nothing;

-- 權限：只有擁有者帳號可存取
create or replace function public.wp_is_owner() returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from wp_config where owner_id = auth.uid()) $$;
create or replace function public.wp_owner_status() returns jsonb language sql stable security definer set search_path = public as
$$ select jsonb_build_object('has_owner', owner_id is not null, 'is_owner', owner_id = auth.uid(), 'first_run_done', first_run_done) from wp_config where id = 1 $$;
create or replace function public.wp_claim_owner() returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  update wp_config set owner_id = auth.uid() where id = 1 and owner_id is null;
  return exists(select 1 from wp_config where owner_id = auth.uid());
end $$;
revoke all on function public.wp_claim_owner() from anon;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' and tablename like 'wp\_%' loop
    execute format('alter table public.%I enable row level security', t);
    if t <> 'wp_config' and t <> 'wp_host_hits' then
      execute format('drop policy if exists wp_owner_all on public.%I', t);
      execute format('create policy wp_owner_all on public.%I for all to authenticated using (public.wp_is_owner()) with check (public.wp_is_owner())', t);
    end if;
  end loop;
end $$;
