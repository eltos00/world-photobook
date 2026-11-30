-- V2.6：網站來源多層探索（已於雲端套用：wp_018a、wp_018b、wp_018c）
alter table public.wp_sources
  add column if not exists site_url text not null default '', add column if not exists feed_url text not null default '',
  add column if not exists sched_hours numeric not null default 12, add column if not exists retry_count int not null default 0,
  add column if not exists next_kind text not null default 'scheduled', add column if not exists status_detail text not null default '',
  add column if not exists fix_hint text not null default '', add column if not exists methods jsonb not null default '{}'::jsonb,
  add column if not exists last_checks jsonb not null default '{}'::jsonb, add column if not exists brave_max_calls int not null default 3,
  add column if not exists last_method text not null default '', add column if not exists stats jsonb not null default '{}'::jsonb;
-- 排程改由 wp-search 的 sources_tick（pg_cron 每 15 分鐘）執行；舊引擎 interval_hours 固定 0
-- RSS／Sitemap 照片依文章分組為虛擬寫真集（wp_photos_classify 新增 art: 分組）
