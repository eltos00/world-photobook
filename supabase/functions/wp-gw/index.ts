import { BRAVE_IMAGES_ENDPOINT, parseBraveImages } from '../_shared/brave-image-response.ts';
import { providerWebEvidence, type EvidenceHit, type ProviderHits } from './web-search-evidence.ts'
import { commonsSearch } from './commons-search.ts';
import { researchPerson } from './person-research.ts';
import { lookupPerson } from './person-profile.ts';
import { readSourceIdentity } from './profile-article.ts';
// 世界寫真館 V3.2：搜尋閘道（多搜尋引擎自動切換＋原子化額度管理）
// 所有網頁／圖片搜尋都經過這裡：先以資料庫原子化預留額度（並行也不會超出上限），額度不足、未設定或失敗時自動改用下一個來源。
// 規則：只使用各服務的免費額度（上限預設低於官方免費量，且不可調高到需付費的程度）；不自動重試付費請求；
// Brave 結果不保存（方案沒有儲存權）；SerpApi 相同查詢 1 小時內由 SerpApi 自己的快取回應（官方不計次）。
import { db } from "./db.ts";
import { bad, hostOf, sourceType } from "./filters.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const CANDID = /偷拍|盜拍|非自願|paparazzi|creepshot|hidden camera|voyeur|candid stranger/i;
const UA = "WorldPhotobook/3.2 (https://eltos00.github.io/world-photobook/; private personal photo index)";

class GwErr extends Error { constructor(readonly kind: string, message: string, readonly status?:number) { super(message); } }
async function cfg() { return (await db().from("wp_config").select("owner_id,worker_secret").eq("id", 1).single()).data; }
async function authorize(req: Request) {
  const c = await cfg();
  const w = req.headers.get("x-wp-worker");
  if (w && c?.worker_secret && w === c.worker_secret) return true;
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data } = await db().auth.getUser(tok);
  return !!(data?.user && c?.owner_id && data.user.id === c.owner_id);
}

// ── 搜尋來源定義（官方免費額度＝不可超過的硬上限）──
interface Prov { key: string; engine: string; name: string; keyName: string; web: boolean; images: boolean; context: boolean; hard: { daily?: number; monthly?: number; total?: number }; official: string; reset: string }
const PROVIDERS: Prov[] = [
  { key: "brave", engine: "brave_images", name: "Brave Search", keyName: "brave_key", web: true, images: true, context: true, hard: { monthly: 1000 },
    official: "每月 $5 免費點數，約 1,000 次搜尋（網頁＋圖片＋LLM Context 合計）；請在 Brave 後台把月用量上限設為 $0，避免超額扣款", reset: "每月（Brave 帳單週期）" },
  { key: "serper", engine: "serper", name: "Google Serper", keyName: "serper_key", web: true, images: true, context: false, hard: { total: 2500 },
    official: "註冊送一次性 2,500 次免費查詢（不需信用卡、不會重置）；每次最多取 10 筆以維持 1 點", reset: "不重置（一次性）" },
  { key: "serpapi", engine: "serpapi", name: "SerpApi", keyName: "serpapi_key", web: true, images: true, context: false, hard: { monthly: 250 },
    official: "免費方案每月 250 次、每小時 50 次；1 小時內相同查詢由 SerpApi 快取回應", reset: "每月" },
  { key: "gemini", engine: "gemini_grounding", name: "Gemini Grounding", keyName: "gemini_key", web: true, images: false, context: false, hard: { daily: 50, monthly: 500 },
    official: "Gemini 3 的 Google 搜尋接地不提供免費層；付費專案每月 5,000 次後每 1,000 次 $14。只在確認為未綁定帳單的免費專案時啟用", reset: "每日／每月" },
];
const P = Object.fromEntries(PROVIDERS.map((p) => [p.key, p]));
const ORDER = { web: ["brave", "serper", "serpapi", "gemini"], images: ["brave", "serpapi", "serper"], context: ["brave"] } as const;

const utcDay = () => new Date().toISOString().slice(0, 10);
function resets() {
  const n = new Date();
  const day = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1));
  const month = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1));
  return { daily_reset_at: day.toISOString(), monthly_reset_at: month.toISOString() };
}
async function engineRow(p: Prov) { return (await db().from("wp_engines").select("enabled,config").eq("key", p.engine).maybeSingle()).data; }
async function keyOf(p: Prov) { return (await db().from("wp_private").select("value").eq("key", p.keyName).maybeSingle()).data?.value || ""; }
// 使用者自訂上限一律不得超過官方免費額度
function caps(p: Prov, c: any) {
  const lim = (v: any, hard?: number) => { const n = Math.max(0, Number(v) || 0); return hard ? (n ? Math.min(n, hard) : hard) : n; };
  return { daily: lim(c?.daily_cap, p.hard.daily), monthly: lim(c?.monthly_cap, p.hard.monthly), total: lim(c?.total_cap, p.hard.total) };
}
async function usage(p: Prov) {
  const month = utcDay().slice(0, 7);
  const { data } = await db().from("wp_api_usage").select("day,calls,errors").eq("engine", p.engine);
  const r = data || [];
  const sum = (f: (x: any) => boolean, k = "calls") => r.filter(f).reduce((a: number, x: any) => a + (x[k] || 0), 0);
  return { today: sum((x) => x.day === utcDay()), month: sum((x) => String(x.day).startsWith(month)), total: sum(() => true), errors_month: sum((x) => String(x.day).startsWith(month), "errors") };
}
// 檢查來源是否可用；可用時原子化預留 1 次額度
async function reserve(p: Prov): Promise<{ ok: true; key: string } | { ok: false; reason: string; message: string }> {
  const row = await engineRow(p);
  if (!row) return { ok: false, reason: "missing", message: "尚未建立設定" };
  if (!row.enabled) return { ok: false, reason: "disabled", message: "已在 API 設定中心停用" };
  const key = await keyOf(p);
  if (!key) return { ok: false, reason: "no_key", message: "尚未設定金鑰" };
  if (p.key === "gemini" && !row.config?.confirm_free) return { ok: false, reason: "not_confirmed", message: "尚未確認為未綁定帳單的免費專案（避免產生費用）" };
  const c = caps(p, row.config);
  const { data, error } = await db().rpc("wp_quota_reserve", { p_engine: p.engine, p_n: 1, p_daily: c.daily, p_monthly: c.monthly, p_total: c.total });
  if (error) return { ok: false, reason: "db", message: error.message };
  if (!data?.ok) {
    const msg: Record<string, string> = { daily_cap: `已達今日上限 ${c.daily} 次`, monthly_cap: `已達本月上限 ${c.monthly} 次`, total_cap: `免費額度 ${c.total} 次已用完` };
    return { ok: false, reason: data?.reason || "cap", message: msg[data?.reason] || "額度不足" };
  }
  return { ok: true, key };
}
async function record(p: Prov, ok: boolean, results: number, ms: number, err = "") {
  const d = utcDay();
  const { data } = await db().from("wp_api_usage").select("results,errors").eq("day", d).eq("engine", p.engine).maybeSingle();
  if (data) await db().from("wp_api_usage").update({ results: data.results + results, errors: data.errors + (ok ? 0 : 1) }).eq("day", d).eq("engine", p.engine);
  await db().from("wp_api_hits").insert({ engine: p.engine, ok, ms });
  if (!ok) await db().from("wp_engines").update({ last_error: err.slice(0, 300) }).eq("key", p.engine);
  else await db().from("wp_engines").update({ last_ok_at: new Date().toISOString() }).eq("key", p.engine);
}
async function fetchJson(url: string, init: RequestInit, name: string, timeout = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal, headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers || {}) } });
    const body = await r.text();
    if (!r.ok) {
      const m: Record<number, string> = { 400: "參數不被接受", 401: "金鑰無效", 402: "額度已用完", 403: "金鑰沒有權限或額度不足", 429: "請求太頻繁或額度已用完" };
      let detail = ""; let code=""; try { const j = JSON.parse(body); code=String(j?.error?.code || j?.code || ""); detail = j?.error?.detail || j?.error?.message || j?.message || j?.error || ""; } catch { /* 非 JSON */ }
      if (url.startsWith(BRAVE_IMAGES_ENDPOINT) && (code==='OPTION_NOT_IN_PLAN' || /OPTION_NOT_IN_PLAN/i.test(body) || r.status===403)) {
        throw new GwErr('image_permission','Brave 金鑰或方案未獲准使用圖片搜尋（HTTP '+r.status+'）',r.status);
      }
      throw new GwErr(r.status === 429 || r.status === 402 ? "quota" : r.status === 401 || r.status === 403 ? "auth" : "http", `${name} ${m[r.status] || "回應錯誤 " + r.status}${detail ? `（${String(detail).slice(0, 120)}）` : ""}`,r.status);
    }
    return JSON.parse(body);
  } catch (e) {
    if (e instanceof GwErr) throw e;
    throw new GwErr("network", `${name} 連線失敗：${(e as Error).message}`);
  } finally { clearTimeout(t); }
}

// ── 各來源的實際呼叫（只取官方 API 回傳的公開資料）──
const LANG_HL: Record<string, string> = { jp: "ja", ja: "ja", ko: "ko", zh: "zh-tw", "zh-hant": "zh-tw", "zh-hans": "zh-cn", de: "de", en: "en", th: "th", pt: "pt-br", "pt-br": "pt-br", es: "es", fr: "fr" };
const glOf = (country: string) => (country && country !== "ALL" ? country.toLowerCase() : "");
type WebHit = EvidenceHit
interface ImgHit { page_url: string; image_url: string; thumb: string; title: string; desc?: string; alt_text?: string; article_title?: string; site_name?: string; width: number | null; height: number | null }

async function braveWeb(key: string, a: any): Promise<WebHit[]> {
  const p = new URLSearchParams({ q: a.q, count: String(Math.min(20, a.count || 20)), safesearch: "moderate", text_decorations: "0" });
  if (a.country && a.country !== "ALL") p.set("country", a.country);
  if (a.lang) p.set("search_lang", a.lang);
  if (a.personEvidence === true) p.set("extra_snippets", "true");
  const j = await fetchJson(`https://api.search.brave.com/res/v1/web/search?${p}`, { headers: { "X-Subscription-Token": key, "Accept-Encoding": "gzip" } }, "Brave");
  return providerWebEvidence(j,"brave",a.personEvidence===true);
}
async function braveImages(key: string, a: any): Promise<ImgHit[]> {
  const p = new URLSearchParams({ q: a.q, count: String(Math.max(1,Math.min(200,Math.floor(Number(a.count) || 50)))), safesearch: "strict" });
  if (a.country && a.country !== "ALL") p.set("country", a.country);
  const language=({jp:'ja',zh:'zh-hant','zh-tw':'zh-hant','pt-br':'pt'} as Record<string,string>)[a.lang] || a.lang;
  if (language) p.set("search_lang", language);
  const payload = await fetchJson(BRAVE_IMAGES_ENDPOINT+'?'+p, { headers: { "X-Subscription-Token": key, "Accept-Encoding": "gzip" } }, "Brave 圖片搜尋");
  const parsed = parseBraveImages(payload);
  if (!parsed) throw new GwErr('image_payload','Brave 圖片回應缺少頂層 results 陣列',200);
  return Object.assign(parsed.items,{rawCount:parsed.raw});
}
async function braveContext(key: string, a: any) {
  const p = new URLSearchParams({ q: a.q, count: "10", maximum_number_of_urls: String(Math.min(10, a.urls || 5)), maximum_number_of_tokens: "4096", maximum_number_of_snippets_per_url: "6" });
  if (a.country && a.country !== "ALL") p.set("country", a.country);
  const j = await fetchJson(`https://api.search.brave.com/res/v1/llm/context?${p}`, { headers: { "X-Subscription-Token": key, "Accept-Encoding": "gzip" } }, "Brave");
  return (j.grounding?.generic || []).filter((x: any) => !bad(`${x.title} ${x.url}`))
    .map((x: any) => ({ url: x.url, title: x.title, host: hostOf(x.url), snippets: (x.snippets || []).map((s: string) => String(s).slice(0, 400)).slice(0, 6) }));
}
async function serperWeb(key: string, a: any): Promise<WebHit[]> {
  // num 最多 10：超過 10 筆會消耗 2 點
  const body: any = { q: a.q, num: 10 };
  if (glOf(a.country)) body.gl = glOf(a.country);
  if (LANG_HL[a.lang]) body.hl = LANG_HL[a.lang];
  const j = await fetchJson("https://google.serper.dev/search", { method: "POST", headers: { "X-API-KEY": key, "Content-Type": "application/json" }, body: JSON.stringify(body) }, "Serper");
  return providerWebEvidence(j,"serper",a.personEvidence===true);
}
async function serperImages(key: string, a: any): Promise<ImgHit[]> {
  const body: any = { q: a.q, num: 10 };
  const page = Math.min(5, Math.max(1, Math.floor(Number(a.page) || 1)));
  if (page > 1) body.page = page; // 每頁 10 張＝1 點
  if (glOf(a.country)) body.gl = glOf(a.country);
  if (LANG_HL[a.lang]) body.hl = LANG_HL[a.lang];
  const j = await fetchJson("https://google.serper.dev/images", { method: "POST", headers: { "X-API-KEY": key, "Content-Type": "application/json" }, body: JSON.stringify(body) }, "Serper");
  return (j.images || []).map((x: any) => ({ page_url: x.link, image_url: x.imageUrl, thumb: x.thumbnailUrl || "", title: x.title || "", site_name: String(x.source || "").slice(0,160), article_title: String(x.title || "").slice(0,400), width: x.imageWidth || null, height: x.imageHeight || null }));
}
async function serpapiWeb(key: string, a: any): Promise<WebHit[]> {
  const p = new URLSearchParams({ engine: "google", q: a.q, api_key: key, num: "10", safe: "active" });
  if (glOf(a.country)) p.set("gl", glOf(a.country));
  if (LANG_HL[a.lang]) p.set("hl", LANG_HL[a.lang]);
  const j = await fetchJson(`https://serpapi.com/search.json?${p}`, {}, "SerpApi");
  if (j.error && !/hasn't returned any results/i.test(j.error)) throw new GwErr("http", `SerpApi：${j.error}`);
  return (j.organic_results || []).map((x: any) => ({ url: x.link, title: x.title, desc: x.snippet || "", age: x.date || "" }));
}
async function serpapiImages(key: string, a: any): Promise<ImgHit[]> {
  const p = new URLSearchParams({ engine: "google_images", q: a.q, api_key: key, safe: "active" });
  const page = Math.min(5, Math.max(1, Math.floor(Number(a.page) || 1)));
  if (page > 1) p.set("ijn", String(page - 1));
  if (glOf(a.country)) p.set("gl", glOf(a.country));
  if (LANG_HL[a.lang]) p.set("hl", LANG_HL[a.lang]);
  const j = await fetchJson(`https://serpapi.com/search.json?${p}`, {}, "SerpApi");
  if (j.error && !/hasn't returned any results/i.test(j.error)) throw new GwErr("http", `SerpApi：${j.error}`);
  return (j.images_results || []).map((x: any) => ({ page_url: x.link, image_url: x.original || "", thumb: x.thumbnail || "", title: x.title || "", width: x.original_width || null, height: x.original_height || null }));
}
async function geminiWeb(key: string, a: any): Promise<WebHit[]> {
  const prompt = `Use Google Search to find up to 10 publicly accessible web pages (official brand lookbooks, photographer portfolios, magazine photo galleries, public photo albums) for: "${a.q}". Adult professional photography only. Exclude anime, cosplay, leaked or adult content. Reply with one line per page: title | url.`;
  const j = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }) }, "Gemini", 40000);
  // 只採用 Google 搜尋實際回傳的來源（groundingChunks），不使用模型自行生成的網址
  const chunks = j.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const out: WebHit[] = [];
  for (const c of chunks.slice(0, 10)) {
    let url = c.web?.uri || "";
    if (/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect/.test(url)) {
      try { const r = await fetch(url, { redirect: "manual" }); url = r.headers.get("location") || ""; await r.body?.cancel(); } catch { url = ""; }
    }
    if (url) out.push({ url, title: c.web?.title || hostOf(url), desc: "" });
  }
  return out;
}

// ── 統一搜尋：依序嘗試可用來源，額度預留成功才發出請求；失敗不自動重試同一來源 ──
const RUNNERS: Record<string, Record<string, (key: string, a: any) => Promise<any[]>>> = {
  web: { brave: braveWeb, serper: serperWeb, serpapi: serpapiWeb, gemini: geminiWeb },
  images: { brave: braveImages, serper: serperImages, serpapi: serpapiImages },
  context: { brave: braveContext },
};
async function search(a: any) {
  const kind = (["web", "images", "context"].includes(a.kind) ? a.kind : "web") as "web" | "images" | "context";
  const q = String(a.q || "").trim().slice(0, 380);
  if (!q) throw new GwErr("args", "缺少搜尋關鍵字");
  const skip = new Set<string>(Array.isArray(a.exclude) ? a.exclude.map(String) : []);
  const order = [...ORDER[kind]].filter((k) => !skip.has(k));
  if (kind === 'web' && a.prefer === 'serper') {
    const priority = ['serper','serpapi','brave','gemini'];
    order.sort((x,y)=>priority.indexOf(x)-priority.indexOf(y));
  } else if (a.prefer && order.includes(a.prefer)) order.sort((x, y) => (x === a.prefer ? -1 : y === a.prefer ? 1 : 0));
  const switched: { provider: string; name: string; reason: string; message: string; http_status?:number }[] = [];
  let apiCalls = 0;
  for (const k of order) {
    if (a.maxCalls === 1 && apiCalls >= 1) break;
    const p = P[k];
    const r = await reserve(p);
    if (!r.ok) { switched.push({ provider: k, name: p.name, reason: r.reason, message: r.message }); continue; }
    apiCalls++;
    const t0 = Date.now();
    try {
      const raw = await RUNNERS[kind][k](r.key, { ...a, q });
      await record(p, true, raw.length, Date.now() - t0);
      const u = await usage(p);
      const row = await engineRow(p);
      const c = caps(p, row?.config);
      const quota = { provider: k, name: p.name, today: u.today, month: u.month, total: u.total, caps: c,
        remaining: { daily: c.daily ? Math.max(0, c.daily - u.today) : null, monthly: c.monthly ? Math.max(0, c.monthly - u.month) : null, total: c.total ? Math.max(0, c.total - u.total) : null }, ...resets() };
      if (kind === "context") return { ok: true, provider: k, name: p.name, sources: raw, switched, api_calls: apiCalls, quota };
      const hidden: Record<string, number> = {};
      if (kind === "web") {
        const results = [];
        for (const x of raw as WebHit[]) {
          const url = String(x.url || ""), title = String(x.title || "").replace(/<[^>]+>/g, ""), desc = String(x.desc || "").replace(/<[^>]+>/g, "");
          if (!/^https?:\/\//.test(url)) { hidden.invalid_url = (hidden.invalid_url || 0) + 1; continue; }
          const w = bad(`${title} ${desc} ${url}`); if (w) { hidden[w] = (hidden[w] || 0) + 1; continue; }
          const host = hostOf(url);
          const type = sourceType(host, `${title} ${desc}`);
          if (type === "repost") { hidden.repost = (hidden.repost || 0) + 1; continue; }
          results.push({ url, title, desc: desc.slice(0, 500), host, age: x.age || "", lang: "", thumb: x.thumb || "", type, provider: k,
            ...(a.personEvidence === true && x.snippets?.length ? { snippets: x.snippets.map(text=>text.replace(/<[^>]+>/g,"").slice(0,500)) } : {}),
            ...(a.personEvidence===true && x.leads?.length ? {leads:x.leads} : {}),
            ...(a.personEvidence===true && x.aiCitation ? {aiCitation:true} : {}) });
        }
        return { ok: true, provider: k, name: p.name, results, raw: raw.length, hidden, switched, api_calls: apiCalls, quota, response_type:'web', http_status:200, ...(a.personEvidence===true ? {shape:(raw as ProviderHits).shape} : {}) };
      }
      const items = [];
      const rawCount=(raw as ImgHit[] & {rawCount?:number}).rawCount ?? raw.length;
      if (rawCount>raw.length) hidden.invalid_image_payload=rawCount-raw.length;
      for (const x of raw as ImgHit[]) {
        if (!x.page_url || !x.thumb) { hidden.missing_image = (hidden.missing_image || 0) + 1; continue; }
        const text = `${x.title} ${x.desc || ''} ${x.alt_text || ''} ${x.article_title || ''} ${x.page_url} ${x.image_url}`;
        const w = bad(text) || (CANDID.test(text) ? 'nonconsensual_hint' : ''); if (w) { hidden[w] = (hidden[w] || 0) + 1; continue; }
        items.push({ ...x, host: hostOf(x.page_url), type: sourceType(hostOf(x.page_url), x.title), provider: k });
      }
      return { ok: true, provider: k, name: p.name, items, raw: rawCount, hidden, switched, api_calls: apiCalls, quota, response_type:"images", http_status:200, ...(k==="brave" ? {endpoint:BRAVE_IMAGES_ENDPOINT} : {}) };
    } catch (e) {
      await record(p, false, 0, Date.now() - t0, (e as Error).message);
      switched.push({ provider: k, name: p.name, reason: (e as GwErr).kind || "error", message: (e as Error).message, http_status:(e as GwErr).status });
    }
  }
  // 所有外部來源都不可用：回報原因，由前端改用本機資料庫與已驗證來源
  return { ok: false, all_unavailable: true, switched, api_calls: apiCalls, google_url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, ...resets() };
}

// ── API 設定中心：各來源狀態、金鑰、上限、測試 ──
async function status() {
  const out = [];
  const { data: priv } = await db().from("wp_private").select("key").in("key", PROVIDERS.map((p) => p.keyName));
  const has = new Set((priv || []).map((x: any) => x.key));
  for (const p of PROVIDERS) {
    const row = await engineRow(p);
    const u = await usage(p);
    const c = caps(p, row?.config);
    out.push({ key: p.key, engine: p.engine, name: p.name, enabled: !!row?.enabled, has_key: has.has(p.keyName), confirm_free: !!row?.config?.confirm_free,
      kinds: { web: p.web, images: p.images, context: p.context }, official: p.official, reset: p.reset, hard: p.hard, caps: c, usage: u,
      remaining: { daily: c.daily ? Math.max(0, c.daily - u.today) : null, monthly: c.monthly ? Math.max(0, c.monthly - u.month) : null, total: c.total ? Math.max(0, c.total - u.total) : null },
      success_rate: u.month ? Math.round((u.month - u.errors_month) / u.month * 100) : null, ...resets() });
  }
  return { providers: out, order: ORDER, server_time: new Date().toISOString() };
}

const s = (v: any, n = 200) => String(v ?? "").slice(0, n);
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await authorize(req))) return json({ error: "未授權" }, 401);
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case "search": return json(await search(b));
      case "explore_search": {
        if (!["serper","brave"].includes(b.provider) || !["web","images"].includes(b.kind)) return json({error:"搜尋引擎或類型無效"},400);
        return json(await search({ ...b, prefer:b.provider, exclude:ORDER[b.kind as "web"|"images"].filter(provider=>provider!==b.provider), maxCalls:1,
          count:b.kind==="images" ? Math.max(1,Math.min(200,Math.floor(Number(b.count) || 50))) : 10 }));
      }
      case "commons_search": return json(await commonsSearch(b));
      case "person_research": return json(await researchPerson(b, search));
      case "person_source_text": return json(await readSourceIdentity(s(b.url,1200)));
      case "person_profile": return json(await lookupPerson(b, ["gemini"], search)); // 與線上版一致：Brave 停用或用完時改用 Serper／SerpApi（只用免費額度）
      case "status": return json(await status());
      case "set_key": {
        const p = P[s(b.provider, 20)];
        if (!p || p.key === "brave") return json({ error: "此來源的金鑰請在設定頁管理" }, 400);
        const v = s(b.key, 300).trim();
        if (!v) await db().from("wp_private").delete().eq("key", p.keyName);
        else await db().from("wp_private").upsert({ key: p.keyName, value: v });
        return json({ ok: true });
      }
      case "toggle": {
        const p = P[s(b.provider, 20)];
        if (!p) return json({ error: "未知的來源" }, 400);
        await db().from("wp_engines").update({ enabled: !!b.enabled }).eq("key", p.engine);
        return json({ ok: true });
      }
      case "set_caps": {
        const p = P[s(b.provider, 20)];
        if (!p) return json({ error: "未知的來源" }, 400);
        const row = await engineRow(p);
        const c: any = { ...(row?.config || {}) };
        const n = (x: any) => Math.max(0, Math.min(1000000, Math.floor(Number(x) || 0)));
        if (b.daily_cap !== undefined) c.daily_cap = n(b.daily_cap);
        if (b.monthly_cap !== undefined) c.monthly_cap = n(b.monthly_cap);
        if (b.total_cap !== undefined) c.total_cap = n(b.total_cap);
        if (b.confirm_free !== undefined && p.key === "gemini") c.confirm_free = !!b.confirm_free;
        // 不允許超過官方免費額度（避免未經同意的費用）
        const eff = caps(p, c);
        await db().from("wp_engines").update({ config: c }).eq("key", p.engine);
        return json({ ok: true, effective: eff, clamped: (p.hard.monthly && n(b.monthly_cap) > p.hard.monthly) || (p.hard.total && n(b.total_cap) > p.hard.total) || (p.hard.daily && n(b.daily_cap) > p.hard.daily) });
      }
      case "test": {
        const p = P[s(b.provider, 20)];
        if (!p) return json({ error: "未知的來源" }, 400);
        const r = await search({ kind: "web", q: "fashion lookbook photography", prefer: p.key, exclude: PROVIDERS.filter((x) => x.key !== p.key).map((x) => x.key) });
        return json(r.ok ? { ok: true, message: `連線成功：${(r as any).results.length} 筆（${p.name}，今日已用 ${(r as any).quota.today} 次）` } : { ok: false, message: r.switched.map((x: any) => x.message).join("；") || "失敗" });
      }
      case "quota_test": {
        // 驗收用：同時送出 n 個預留請求到測試計數器（不呼叫任何外部 API），確認不會超出上限，完成後清除
        const n = Math.min(20, Math.max(2, Number(b.n) || 6)), cap = Math.min(10, Math.max(1, Number(b.cap) || 3));
        await db().from("wp_api_usage").delete().eq("engine", "quota_test");
        const rs = await Promise.all(Array.from({ length: n }, () => db().rpc("wp_quota_reserve", { p_engine: "quota_test", p_n: 1, p_daily: cap, p_monthly: 0, p_total: 0 })));
        const ok = rs.filter((r) => r.data?.ok).length;
        const { data: row } = await db().from("wp_api_usage").select("calls").eq("engine", "quota_test").maybeSingle();
        await db().from("wp_api_usage").delete().eq("engine", "quota_test");
        return json({ requested: n, cap, granted: ok, denied: n - ok, recorded_calls: row?.calls ?? 0 });
      }
      default: return json({ error: "未知的操作" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message, kind: (e as GwErr).kind || "error" }, 400);
  }
});
