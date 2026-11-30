-- V3.2：Brave 網頁／圖片／LLM 請求統一記在 engine='brave_images'（合計），細項另存 detail:*，避免各模組各算各的而超出上限
update public.wp_api_usage u set calls = u.calls + x.calls, results = u.results + x.results, errors = u.errors + x.errors
from (select day, sum(calls) calls, sum(results) results, sum(errors) errors from public.wp_api_usage where engine in ('brave_web','brave_llm') group by day) x
where u.engine = 'brave_images' and u.day = x.day;
insert into public.wp_api_usage (day, engine, calls, results, errors)
select day, 'brave_images', sum(calls), sum(results), sum(errors) from public.wp_api_usage where engine in ('brave_web','brave_llm')
  and day not in (select day from public.wp_api_usage where engine = 'brave_images') group by day;
update public.wp_api_usage set engine = 'detail:' || engine where engine in ('brave_web','brave_llm');

-- 原子化額度預留：同一搜尋來源以 advisory lock 排隊，檢查每日／每月／總量上限後才加計次數（並行搜尋也不會超出）
create or replace function public.wp_quota_reserve(p_engine text, p_n int, p_daily int, p_monthly int, p_total int default 0)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d date := (now() at time zone 'utc')::date; m_start date := date_trunc('month', (now() at time zone 'utc'))::date;
  used_d int; used_m int; used_t int;
begin
  perform pg_advisory_xact_lock(hashtext('wp_quota:' || p_engine));
  select coalesce(sum(calls),0) into used_d from wp_api_usage where engine = p_engine and day = d;
  select coalesce(sum(calls),0) into used_m from wp_api_usage where engine = p_engine and day >= m_start;
  select coalesce(sum(calls),0) into used_t from wp_api_usage where engine = p_engine;
  if p_daily > 0 and used_d + p_n > p_daily then return jsonb_build_object('ok', false, 'reason', 'daily_cap', 'today', used_d, 'month', used_m, 'total', used_t); end if;
  if p_monthly > 0 and used_m + p_n > p_monthly then return jsonb_build_object('ok', false, 'reason', 'monthly_cap', 'today', used_d, 'month', used_m, 'total', used_t); end if;
  if p_total > 0 and used_t + p_n > p_total then return jsonb_build_object('ok', false, 'reason', 'total_cap', 'today', used_d, 'month', used_m, 'total', used_t); end if;
  insert into wp_api_usage (day, engine, calls, results, errors) values (d, p_engine, p_n, 0, 0)
    on conflict (day, engine) do update set calls = wp_api_usage.calls + p_n;
  return jsonb_build_object('ok', true, 'today', used_d + p_n, 'month', used_m + p_n, 'total', used_t + p_n);
end $$;
revoke all on function public.wp_quota_reserve(text, int, int, int, int) from public, anon, authenticated;

-- 新搜尋來源（需金鑰；上限預設低於官方免費額度，絕不允許付費）
insert into public.wp_engines (key, name, needs_key, paid, free_quota, enabled, auto_search, inline_preview, config, notes, sort) values
 ('serper', 'Google Serper API', true, 'free', '註冊一次性 2,500 次免費查詢（不需信用卡、不會每月重置）；超過需購買點數', true, true, 'link', '{"daily_cap":50,"monthly_cap":600,"total_cap":2400}', 'Google 網頁與圖片搜尋；本專案只用免費額度，達上限自動停止', 20),
 ('serpapi', 'SerpApi（候補）', true, 'free', '免費方案每月 250 次、每小時 50 次', true, true, 'link', '{"daily_cap":15,"monthly_cap":240}', '候補 Google 搜尋來源；相同查詢 1 小時內由 SerpApi 快取回應', 30),
 ('gemini_grounding', 'Gemini Grounding（Google 搜尋）', true, 'free', 'Gemini 3 的 Google 搜尋接地在免費層不提供；付費專案每月 5,000 次後收費', false, false, 'link', '{"daily_cap":10,"monthly_cap":100}', '可能產生費用：僅在你確認金鑰屬於未綁定帳單的免費專案時啟用', 40)
on conflict (key) do update set name = excluded.name, free_quota = excluded.free_quota, notes = excluded.notes;
update public.wp_engines set free_quota = '每月 $5 免費點數（約 1,000 次搜尋）；超過會從預付點數扣款', notes = '網頁＋圖片＋LLM Context 合計；請在 Brave 後台把月用量上限設為 $0 以免超額扣款' where key = 'brave_images';
