// V2.5 Brave 圖片搜尋：官方 API（GET /res/v1/images/search），金鑰只在雲端後端讀取，不回傳前端、不寫入日誌
// Brave 圖片搜尋沒有 offset 分頁：超過單次上限的目標改用不同的關鍵字組合，不假裝有下一頁
import { db } from "./db.ts";
import { dictionary, themesOf } from "./text.ts";

const ENDPOINT = "https://api.search.brave.com/res/v1/images/search";
const UA = "WorldPhotobook/2.1 (https://eltos00.github.io/world-photobook/; private personal photo index)";

export class BraveError extends Error {
  status: number; kind: string;
  constructor(status: number, kind: string, message: string) { super(message); this.status = status; this.kind = kind; }
}

// 國家參數只是搜尋地區偏好，不代表照片人物的真實國籍
export const REGIONS: Record<string, { country: string; lang: string; label: string; langs: string[] }> = {
  global: { country: "ALL", lang: "en", label: "全球", langs: ["en"] },
  jp: { country: "JP", lang: "jp", label: "日本", langs: ["ja", "en"] },
  kr: { country: "KR", lang: "ko", label: "韓國", langs: ["ko", "en"] },
  tw: { country: "TW", lang: "zh-hant", label: "台灣", langs: ["zh", "en"] },
  us: { country: "US", lang: "en", label: "美國", langs: ["en"] },
  th: { country: "ALL", lang: "th", label: "泰國", langs: ["th", "en"] },
  br: { country: "BR", lang: "pt-br", label: "巴西", langs: ["pt", "en"] },
  fr: { country: "FR", lang: "fr", label: "法國", langs: ["fr", "en"] },
  gb: { country: "GB", lang: "en-gb", label: "英國", langs: ["en"] },
  de: { country: "DE", lang: "de", label: "德國", langs: ["en"] },
  es: { country: "ES", lang: "es", label: "西班牙", langs: ["es", "en"] },
  mx: { country: "MX", lang: "es", label: "墨西哥", langs: ["es", "en"] },
  au: { country: "AU", lang: "en", label: "澳洲", langs: ["en"] },
  hk: { country: "HK", lang: "zh-hant", label: "香港", langs: ["zh", "en"] },
};
const LANG_PARAM: Record<string, string> = { ja: "jp", ko: "ko", zh: "zh-hant", en: "en", th: "th", pt: "pt-br", fr: "fr", es: "es" };

// 預設攝影關鍵字字典（可在網站上編輯，存於 wp_settings.brave_terms）
export const DEFAULT_TERMS: Record<string, Record<string, string[]>> = {
  bikini: { en: ["bikini fashion photoshoot", "bikini model campaign", "bikini brand lookbook"], ja: ["ビキニ ファッション 撮影", "ビキニ モデル"], ko: ["비키니 화보", "비키니 패션 화보"],
    zh: ["比基尼 時尚寫真", "比基尼 模特兒"], pt: ["biquíni moda praia ensaio", "moda praia campanha biquíni"], th: ["บิกินี่ นางแบบ ถ่ายแบบ"], fr: ["bikini mode shooting"], es: ["bikini moda sesión"] },
  swimwear: { en: ["swimwear campaign", "swimwear brand photoshoot", "swimsuit fashion editorial"], ja: ["水着 ファッション", "水着 モデル 撮影"], ko: ["수영복 화보", "수영복 패션 화보"],
    zh: ["泳裝 時尚寫真", "泳裝 品牌 形象"], pt: ["moda praia campanha", "moda praia ensaio"], th: ["ชุดว่ายน้ำ นางแบบ แฟชั่น"], fr: ["maillot de bain campagne mode"], es: ["moda baño campaña"] },
  lingerie: { en: ["lingerie brand campaign", "lingerie fashion show runway", "lingerie editorial photoshoot"], ja: ["ランジェリー ブランド モデル", "ランジェリー ファッションショー"], ko: ["란제리 화보", "란제리 브랜드 화보"],
    zh: ["內衣 品牌 形象照", "內衣 時裝秀"], pt: ["lingerie campanha moda", "desfile lingerie"], th: ["ชุดชั้นใน แบรนด์ นางแบบ"], fr: ["lingerie campagne mode", "défilé lingerie"], es: ["lencería campaña moda"] },
  fashion: { en: ["fashion editorial photoshoot", "runway fashion week model", "fashion campaign model"], ja: ["ファッション 撮影 モデル", "ファッションショー モデル"], ko: ["패션 화보", "패션 화보 모델"],
    zh: ["時尚寫真", "時裝週 模特兒"], pt: ["editorial de moda ensaio"], th: ["แฟชั่น ถ่ายแบบ นางแบบ"], fr: ["éditorial mode shooting"], es: ["editorial de moda sesión"] },
  beach: { en: ["beach fashion photoshoot", "beach swimwear editorial"], ja: ["ビーチ 水着 撮影"], ko: ["해변 화보"], zh: ["海灘 寫真"], pt: ["ensaio praia moda"], th: ["ชายหาด ถ่ายแบบ แฟชั่น"], fr: ["plage shooting mode"], es: ["playa sesión moda"] },
  resort: { en: ["resort wear campaign", "vacation swimwear photoshoot"], ja: ["リゾート 水着 撮影"], ko: ["휴양지 화보"], zh: ["度假 寫真"], pt: ["moda resort ensaio"], th: ["รีสอร์ท ถ่ายแบบ"], fr: ["mode resort shooting"], es: ["moda resort sesión"] },
  portfolio: { en: ["professional model portfolio photoshoot", "model test shoot editorial"], ja: ["モデル 宣材写真"], ko: ["모델 프로필 화보"], zh: ["專業模特兒 作品集"], pt: ["book fotográfico modelo"], th: ["พอร์ตโฟลิโอ นางแบบ"], fr: ["book photo mannequin"], es: ["book fotográfico modelo"] },
  magazine: { en: ["magazine cover shoot model", "magazine fashion editorial"], ja: ["雑誌 グラビア 撮影"], ko: ["잡지 화보"], zh: ["雜誌 寫真 封面"], pt: ["ensaio revista moda"], th: ["นิตยสาร ถ่ายแบบ"], fr: ["magazine shooting mode"], es: ["revista sesión moda"] },
};
export const THEME_LABEL: Record<string, string> = { bikini: "比基尼", swimwear: "泳裝", lingerie: "內衣品牌攝影", fashion: "時尚攝影", beach: "海灘攝影", resort: "度假攝影",
  portfolio: "成年專業模特兒作品集", magazine: "雜誌攝影", custom: "自訂關鍵字" };

async function terms() {
  const { data } = await db().from("wp_settings").select("value").eq("key", "brave_terms").maybeSingle();
  const user = data?.value || {};
  const out: Record<string, Record<string, string[]>> = structuredClone(DEFAULT_TERMS);
  for (const [t, langs] of Object.entries<any>(user)) out[t] = { ...(out[t] || {}), ...langs };
  return out;
}
export async function termsDict() { return await terms(); }

async function apiKey(): Promise<string> {
  const { data } = await db().from("wp_private").select("value").eq("key", "brave_key").maybeSingle();
  return data?.value || "";
}
async function engineRow() {
  const { data } = await db().from("wp_engines").select("*").eq("key", "brave_images").single();
  return data;
}

// ------------------------------------------------------------ 用量與預算（Brave 不提供即時剩餘額度查詢，改以本地請求紀錄估算）
const today = () => new Date().toISOString().slice(0, 10);
export async function usage() {
  const month = today().slice(0, 7);
  const { data } = await db().from("wp_api_usage").select("*").eq("engine", "brave_images").gte("day", `${month}-01`);
  const rows = data || [];
  const day = rows.find((r: any) => r.day === today());
  const e = await engineRow();
  const cfg = e?.config || {};
  const monthCalls = rows.reduce((a: number, r: any) => a + r.calls, 0);
  return {
    enabled: !!e?.enabled, key_set: !!(await apiKey()), monthly_cap: Number(cfg.monthly_cap ?? 500), daily_cap: Number(cfg.daily_cap ?? 100),
    today_calls: day?.calls || 0, month_calls: monthCalls, month_results: rows.reduce((a: number, r: any) => a + r.results, 0),
    month_errors: rows.reduce((a: number, r: any) => a + r.errors, 0),
    remaining_by_cap: Math.max(0, Number(cfg.monthly_cap ?? 500) - monthCalls),
    est_free_remaining: Math.max(0, 1000 - monthCalls), est_note: "以本站請求紀錄估算（每月 5 美元免費額度約 1,000 次）；Brave 未提供即時剩餘額度查詢，實際以 Brave 後台為準。",
    key_status: e?.config?.key_status || "untested", last_error: e?.last_error || "", last_ok_at: e?.last_ok_at || null,
  };
}
async function bump(calls: number, results: number, errors: number) {
  const d = today();
  const { data } = await db().from("wp_api_usage").select("*").eq("day", d).eq("engine", "brave_images").maybeSingle();
  if (data) await db().from("wp_api_usage").update({ calls: data.calls + calls, results: data.results + results, errors: data.errors + errors }).eq("day", d).eq("engine", "brave_images");
  else await db().from("wp_api_usage").insert({ day: d, engine: "brave_images", calls, results, errors });
}
async function logError(status: number, kind: string, message: string, q: string) {
  await db().from("wp_api_errors").insert({ engine: "brave_images", status, kind, message: message.slice(0, 300), query: q.slice(0, 200) });
  await db().from("wp_engines").update({ last_error: message.slice(0, 300) }).eq("key", "brave_images");
}
export async function errors(limit = 30) {
  const { data } = await db().from("wp_api_errors").select("*").eq("engine", "brave_images").order("id", { ascending: false }).limit(limit);
  return data || [];
}

function explain(status: number, body: string): BraveError {
  let detail = "";
  try { const j = JSON.parse(body); detail = j?.error?.detail || j?.error?.code || j?.message || ""; } catch { /* 非 JSON */ }
  if (status === 401) return new BraveError(status, "invalid_key", "API 金鑰無效或已撤銷，請到 Brave 後台確認金鑰後重新貼上。");
  if (status === 403) return new BraveError(status, "forbidden", "此金鑰的方案沒有圖片搜尋權限，或請求被拒絕。" + (detail ? `（${detail}）` : ""));
  if (status === 402) return new BraveError(status, "quota", "額度已用完或付款問題，請到 Brave 後台查看帳單與額度。");
  if (status === 429) return new BraveError(status, "rate_limit", "請求太頻繁或已達方案額度上限（429），已停止本次搜尋以免浪費額度。");
  if (status === 422 || status === 400) return new BraveError(status, "bad_request", "搜尋參數不被接受。" + (detail ? `（${detail}）` : ""));
  if (status >= 500) return new BraveError(status, "server", "Brave 伺服器暫時錯誤，請稍後再試。");
  return new BraveError(status, "http", `Brave 回應錯誤 ${status}` + (detail ? `：${detail}` : ""));
}

// 單次 API 請求：檢查啟用狀態與每日／每月上限；429 只退避重試一次，5xx 重試一次
export async function braveCall(q: string, opt: { country?: string; lang?: string; count?: number; spellcheck?: boolean }) {
  const e = await engineRow();
  if (!e?.enabled) throw new BraveError(0, "disabled", "Brave 圖片搜尋已手動停用（可在 API 管理中心重新啟用）。");
  const key = await apiKey();
  if (!key) throw new BraveError(0, "no_key", "尚未設定 Brave Search API 金鑰，請到設定頁貼上並儲存。");
  const u = await usage();
  if (u.today_calls >= u.daily_cap) throw new BraveError(0, "daily_cap", `已達本日請求上限 ${u.daily_cap} 次（可在 API 管理中心調整）。`);
  if (u.month_calls >= u.monthly_cap) throw new BraveError(0, "monthly_cap", `已達本月請求上限 ${u.monthly_cap} 次（可在 API 管理中心調整）。`);
  const params = new URLSearchParams({ q, count: String(Math.min(200, Math.max(1, opt.count || 50))), safesearch: "strict", spellcheck: opt.spellcheck === false ? "0" : "1" });
  if (opt.country) params.set("country", opt.country);
  if (opt.lang) params.set("search_lang", opt.lang);
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    let r: Response;
    try {
      r = await fetch(`${ENDPOINT}?${params}`, { headers: { Accept: "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": key, "User-Agent": UA } });
    } catch (err) {
      await bump(0, 0, 1);
      await logError(0, "network", "連線 Brave 失敗：" + (err as Error).message, q);
      throw new BraveError(0, "network", "無法連線到 Brave，請稍後再試。");
    }
    const body = await r.text();
    await bump(1, 0, r.ok ? 0 : 1);
    if (r.ok) {
      const j = JSON.parse(body);
      const results = j.results || [];
      await bump(0, results.length, 0);
      await db().from("wp_engines").update({ last_ok_at: new Date().toISOString(), config: { ...(e.config || {}), key_status: "valid" },
        calls_total: (e.calls_total || 0) + 1, calls_ok: (e.calls_ok || 0) + 1, results_total: (e.results_total || 0) + results.length }).eq("key", "brave_images");
      return { results, ms: Date.now() - t0, altered: j.query?.altered || "" };
    }
    const be = explain(r.status, body);
    await logError(r.status, be.kind, be.message, q);
    if (r.status === 401) await db().from("wp_engines").update({ config: { ...(e.config || {}), key_status: "invalid" } }).eq("key", "brave_images");
    if (attempt === 0 && (r.status === 429 || r.status >= 500)) {
      const wait = Math.min(5000, Number(r.headers.get("retry-after") || 0) * 1000 || 2000);
      await new Promise((res) => setTimeout(res, wait));
      continue;
    }
    throw be;
  }
  throw new BraveError(429, "rate_limit", "請求太頻繁（429），重試一次仍失敗，已停止。");
}

// ------------------------------------------------------------ 結果解析與排序（以照片為核心，不查人物姓名）
export const NSFW = /\b(nude|nudes|nudity|naked|topless|porn\w*|nsfw|xxx|hentai|onlyfans|leaked|voyeur\w*|upskirt|hidden ?cam\w*|spycam|creepshot)\b|ヌード|全裸|盗撮|누드|몰카|偷拍|走光|裸體|裸照|色情|露點/i;
export const MINOR = /\b(teens?|teenage\w*|preteens?|kids?|child\w*|schoolgirls?|school ?girls?|high ?school|junior idol|under ?1\d|minors?|\d{1,2} ?yrs?|age[- ]?groups?|juniors?|youth|u-?1\d)\b|女子高生|中学生|高校生|小学生|ジュニアアイドル|여고생|중학생|고등학생|미성년|中學生|高中生|國中生|未成年|國中|高中|國小|學生妹|少女/i;
export const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.com|threads\.net|x\.com|twitter\.com|pinterest\.[a-z.]+|tiktok\.com)$/i;
export const RELIABLE = /(^|\.)(vogue|harpersbazaar|elle|gq|si\.com|victoriassecret|calzedonia|intimissimi|triumph|wacoal|aerie|seafolly|wikimedia|flickr|getty|shutterstock|reuters|apnews|nikkei|yahoo|naver|daum)\./i;

export function parseResults(raw: any[], d: any, theme: string, query: string) {
  const out: any[] = [];
  let nsfw = 0, minor = 0;
  for (const x of raw) {
    const page = String(x.url || "");
    const img = String(x.properties?.url || "");
    const thumb = String(x.thumbnail?.src || "");
    if (!page || !thumb) continue;
    const title = String(x.title || "");
    const description = typeof x.description === "string" ? x.description.replace(/<[^>]+>/g, "").slice(0, 500) : "";
    const alt = x.properties?.alt || x.alt;
    const alt_text = typeof alt === "string" ? alt.replace(/<[^>]+>/g, "").slice(0, 300) : "";
    const text = `${title} ${description} ${alt_text} ${page} ${img}`;
    if (NSFW.test(text)) { nsfw++; continue; }
    if (MINOR.test(text)) { minor++; continue; }
    let host = ""; try { host = new URL(page).hostname.replace(/^www\./, ""); } catch { /* 略過 */ }
    const w = Number(x.properties?.width || x.thumbnail?.width || 0) || null;
    const h = Number(x.properties?.height || x.thumbnail?.height || 0) || null;
    const fromProps = !!(x.properties?.width && x.properties?.height);
    const themes = themesOf(d, title, page);
    const edge = fromProps ? Math.max(w || 0, h || 0) : 0;
    const score = (themes.length ? 30 : 0) + (theme && themes.includes(theme === "swimwear" ? "swimsuit" : theme) ? 15 : 0) + Math.min(edge, 4000) / 4000 * 30 + (RELIABLE.test(host) ? 10 : 0) + (SOCIAL.test(host) ? 3 : 0);
    out.push({
      id: "b:" + (img || page), engine: "brave_images", title, description, alt_text, article_title: typeof x.article_title === "string" ? x.article_title.slice(0, 500) : title, site_name: String(x.source || host).slice(0, 200), page_url: page, source: String(x.source || host), host,
      thumb_url: thumb, image_url: img, width: fromProps ? w : null, height: fromProps ? h : null, size_known: fromProps,
      // Brave 的來源圖片網址是網頁上的圖片，不一定是攝影者原始檔，只在原站觀看；站內只顯示 Brave 提供的縮圖
      display: false, grade: "C", source_kind: SOCIAL.test(host) ? "social" : "web", themes, score: Math.round(score * 10) / 10, query,
    });
  }
  return { items: out, nsfw, minor };
}

export function queriesFor(theme: string, region: string, mode: string, dict: Record<string, Record<string, string[]>>, custom: string) {
  const r = REGIONS[region] || REGIONS.global;
  if (theme === "custom" || custom) return [{ q: custom, lang: r.lang }];
  const t = dict[theme] || dict.swimwear;
  const out: { q: string; lang: string }[] = [];
  for (const l of r.langs) for (const q of t[l] || []) out.push({ q, lang: LANG_PARAM[l] || r.lang });
  return mode === "quick" ? out.slice(0, 1) : out;
}

// 搜尋：快速＝1 次請求；深度＝多語言、多關鍵字組合，達到目標或預算上限即停止（不使用不存在的分頁參數）
export async function braveSearch(p: { theme?: string; region?: string; mode?: string; target?: number; q?: string; count?: number }) {
  const t0 = Date.now();
  const d = await dictionary();
  const dict = await terms();
  const region = p.region || "global";
  const r = REGIONS[region] || REGIONS.global;
  const mode = p.mode === "deep" ? "deep" : "quick";
  const target = Math.min(1000, Math.max(10, Number(p.target) || (mode === "quick" ? 100 : 200)));
  const per = Math.min(200, Math.max(10, Number(p.count) || (mode === "quick" ? Math.min(200, target) : 200)));
  const qs = queriesFor(p.theme || "swimwear", region, mode, dict, (p.q || "").trim());
  const seen = new Map<string, any>();
  const pages = new Set<string>();
  let calls = 0, raw = 0, dup = 0, nsfw = 0, minor = 0;
  const errs: string[] = [];
  const used: string[] = [];
  for (const { q, lang } of qs) {
    if (seen.size >= target) break;
    try {
      const res = await braveCall(q, { country: r.country, lang, count: per });
      calls++; used.push(q);
      raw += res.results.length;
      const parsed = parseResults(res.results, d, p.theme || "", q);
      nsfw += parsed.nsfw; minor += parsed.minor;
      for (const it of parsed.items) {
        const k = it.image_url || it.page_url;
        if (seen.has(k) || pages.has(it.page_url + "|" + it.title)) { dup++; continue; }
        seen.set(k, it); pages.add(it.page_url + "|" + it.title);
      }
    } catch (e) {
      const be = e as BraveError;
      errs.push(be.message);
      if (["invalid_key", "forbidden", "quota", "rate_limit", "disabled", "no_key", "daily_cap", "monthly_cap"].includes(be.kind)) break;
    }
  }
  const items = [...seen.values()].sort((a, b) => b.score - a.score);
  const edge = (x: any) => Math.max(x.width || 0, x.height || 0);
  const totals = {
    api_calls: calls, raw_results: raw, deduped: items.length, duplicates: dup, hidden_nsfw: nsfw, hidden_minor_hint: minor,
    hires_1080: items.filter((x) => edge(x) >= 1920).length, size_unknown: items.filter((x) => !x.size_known).length,
    inline_full: 0, thumb_in_site: items.length, original_site_only: items.length, social_sources: items.filter((x) => x.source_kind === "social").length,
    elapsed_ms: Date.now() - t0, cost_usd_est: Math.round(calls * 0.005 * 1000) / 1000,
  };
  await db().from("wp_search_runs").insert({ label: `Brave：${THEME_LABEL[p.theme || "custom"] || ""} ${r.label}`.trim(), params: { ...p, mode, target, per }, status: "done",
    finished_at: new Date().toISOString(), elapsed_ms: totals.elapsed_ms, totals, queries: used, errors: errs.map((m) => ({ engine: "brave_images", message: m })),
    per_engine: { brave_images: { calls, candidates: raw, kept: items.length } } });
  return { items, totals, queries: used, errors: errs, region: r, mode, target, note: "國家參數只是搜尋地區偏好，不代表照片人物國籍。Brave 結果站內只顯示縮圖，原圖請到原站觀看；搜尋結果不永久保存。" };
}

export async function braveTest() {
  const t0 = Date.now();
  const res = await braveCall("swimwear fashion editorial", { country: "ALL", lang: "en", count: 10 });
  return { ok: true, results: res.results.length, ms: Date.now() - t0, sample: res.results.slice(0, 3).map((x: any) => ({ title: x.title, source: x.source, has_thumb: !!x.thumbnail?.src, width: x.properties?.width ?? null })) };
}
