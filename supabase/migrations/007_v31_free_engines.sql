-- V3.1：修正 wp_search 陣列串接錯誤（malformed array literal）＋免費圖片引擎（Unsplash、Pixabay、Pexels 預留）＋24 小時快取＋限流紀錄
-- wp_search：條件改用 array_append 加入（實際函式內容見資料庫 migration fix_wp_search_array_append）
insert into public.wp_engines (key, name, needs_key, paid, free_quota, enabled, auto_search, inline_preview, config, notes, sort) values
 ('unsplash', 'Unsplash API', true, 'free', '示範模式每小時 50 次；正式核准後每小時 5,000 次', true, true, 'full', '{"hourly_cap":50,"daily_cap":500,"monthly_cap":10000}', '圖片必須使用 Unsplash 提供的網址直接顯示（hotlink），並標示攝影師與 Unsplash 連結', 5),
 ('pixabay', 'Pixabay API', true, 'free', '每 60 秒 100 次；查詢結果需快取 24 小時', true, true, 'temporary', '{"minute_cap":90,"daily_cap":2000,"monthly_cap":50000}', '搜尋結果可暫時顯示；不得永久外連，長期收錄只保留 Pixabay 原頁連結', 6),
 ('pexels', 'Pexels API（預留）', true, 'free', '官方目前暫停新金鑰申請', false, false, 'full', '{}', '預留欄位，非必要功能', 90)
on conflict (key) do update set name = excluded.name, free_quota = excluded.free_quota, inline_preview = excluded.inline_preview, notes = excluded.notes;
update public.wp_engines set enabled = false, auto_search = false, notes = 'V3.1 起停用：Flickr API 金鑰需要付費會員' where key = 'flickr';
create table if not exists public.wp_api_cache (key text primary key, engine text not null, data jsonb not null, created_at timestamptz not null default now());
create index if not exists wp_api_cache_created on public.wp_api_cache(created_at);
create table if not exists public.wp_api_hits (id bigserial primary key, engine text not null, ok boolean not null default true, ms int not null default 0, at timestamptz not null default now());
create index if not exists wp_api_hits_engine_at on public.wp_api_hits(engine, at);
alter table public.wp_api_cache enable row level security;
alter table public.wp_api_hits enable row level security;
