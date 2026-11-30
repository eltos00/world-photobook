// V2.0 可插拔圖片搜尋引擎：統一介面、額度與成功率統計、搜尋紀錄（診斷中心）
// 只使用各平台官方 API；不抓取搜尋引擎結果網頁（Google、Bing、IG 等禁止程式抓取）
import { db } from "./db.ts";
import { FetchError, safeFetch } from "./net.ts";
import { dictionary, SENSITIVE, themesOf } from "./text.ts";

async function commonsApi(params: Record<string, string>) {
  const r = await safeFetch("https://commons.wikimedia.org/w/api.php", { params: { ...params, format: "json", formatversion: "2", maxlag: "5" }, robots: false, minIntervalMs: 500 });
  const j = r.json();
  if (j.error) throw new FetchError("http", `Commons API：${j.error.info || j.error.code}`);
  return j;
}
const TRACKING = /^(utm_|fbclid|gclid|mc_|ref$|ref_src|igshid|spm)/i;
function canonicalize(url: string): string {
  try {
    const u = new URL(url.trim());
    const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort();
    const q = new URLSearchParams(params).toString();
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "") || "/"}${q ? "?" + q : ""}`;
  } catch { return url.trim(); }
}
function licenseName(raw: string): string {
  const s = (raw || "").toLowerCase();
  if (!s) return "未授權／僅供原站觀看";
  if (/cc0|publicdomain\/zero/.test(s)) return "CC0";
  if (/public domain|^pd\b|pdm|publicdomain\/mark/.test(s)) return "Public domain";
  if (/(cc|creative ?commons)[ -]?by|creativecommons\.org\/licenses\/by/.test(s) || /^by(-|$| )/.test(s)) {
    const nc = /\bnc\b|-nc/.test(s), sa = /\bsa\b|-sa/.test(s), nd = /\bnd\b|-nd/.test(s);
    if (nc && sa) return "CC BY-NC-SA";
    if (nc && nd) return "CC BY-NC-ND";
    if (nc) return "CC BY-NC";
    if (sa) return "CC BY-SA";
    if (nd) return "CC BY-ND";
    return "CC BY";
  }
  return "未授權／僅供原站觀看";
}

export interface Hit {
  engine: string; image_url: string; thumb_url: string; preview_url?: string; page_url: string;
  width?: number; height?: number; title?: string; description?: string; author?: string; license?: string;
  tags?: string[]; published_at?: string; fmt?: string; sha1?: string;
  grade: "A" | "B" | "C"; // A 站內完整展示、B 授權縮圖＋原站、C 僅資訊與連結（縮圖來自搜尋服務）
}
export interface EngineResult { hits: Hit[]; calls: number; exhausted: boolean; note?: string }

const strip = (s: string) => (s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
const ext = (u: string) => (u.match(/\.(jpe?g|png|webp|gif|tiff?|avif)(?:$|\?)/i)?.[1] || "").toLowerCase().replace("jpeg", "jpg");

// ------------------------------------------------------------ 各引擎
async function commons(q: string, page: number, cfg: any): Promise<EngineResult> {
  const per = 50;
  const j = await commonsApi({ action: "query", generator: "search", gsrsearch: `${q} filetype:bitmap`, gsrnamespace: "6", gsrlimit: String(per),
    gsroffset: String(page * per), prop: "imageinfo", iiprop: "url|size|sha1|extmetadata|mime", iiurlwidth: "400",
    iiextmetadatafilter: "LicenseShortName|Artist|DateTimeOriginal|Categories|ImageDescription" });
  const hits: Hit[] = [];
  for (const p of j.query?.pages || []) {
    const ii = (p.imageinfo || [{}])[0];
    if (!String(ii.mime || "").startsWith("image/") || /svg|gif/i.test(ii.mime || "")) continue;
    const m = ii.extmetadata || {};
    const v = (k: string) => strip(m[k]?.value || "");
    const d = v("DateTimeOriginal").slice(0, 10);
    hits.push({ engine: "commons", image_url: ii.url, thumb_url: ii.thumburl || "", preview_url: (ii.thumburl || "").replace(/\/400px-/, "/1280px-"),
      page_url: ii.descriptionurl || "", width: ii.width, height: ii.height, title: String(p.title || "").replace(/^File:/, "").replace(/\.[a-z]+$/i, ""),
      description: v("ImageDescription").slice(0, 500), author: v("Artist").slice(0, 160), license: v("LicenseShortName"),
      tags: v("Categories").split("|").filter(Boolean).slice(0, 40), published_at: /^\d{4}/.test(d) ? d : "", fmt: ext(ii.url), sha1: ii.sha1 || "", grade: "A" });
  }
  return { hits, calls: 1, exhausted: !j.continue };
}

async function openverse(q: string, page: number, cfg: any): Promise<EngineResult> {
  if (page >= 12) return { hits: [], calls: 0, exhausted: true, note: "Openverse 匿名搜尋最多約 240 筆" };
  const r = await safeFetch("https://api.openverse.org/v1/images/", { robots: false, minIntervalMs: 3100, retries: 1,
    params: { q, page_size: "20", page: String(page + 1), mature: "false" }, headers: cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {} });
  const j = r.json();
  const hits: Hit[] = (j.results || []).map((x: any) => ({ engine: "openverse", image_url: x.url, thumb_url: x.thumbnail || "", page_url: x.foreign_landing_url || "",
    width: x.width || undefined, height: x.height || undefined, title: x.title || "", author: x.creator || "", license: `CC ${String(x.license || "").toUpperCase()} ${x.license_version || ""}`.trim(),
    tags: (x.tags || []).map((t: any) => t.name).slice(0, 30), fmt: (x.filetype || ext(x.url || "")).toLowerCase(), grade: "A" as const }));
  return { hits, calls: 1, exhausted: page + 1 >= (j.page_count || 0) };
}

async function internetArchive(q: string, page: number): Promise<EngineResult> {
  const rows = 50;
  const r = await safeFetch("https://archive.org/advancedsearch.php", { robots: false, params: { q: `(${q}) AND mediatype:image`, rows: String(rows), page: String(page + 1),
    output: "json", "fl[]": ["identifier", "title", "date", "creator", "licenseurl", "description", "subject"] } });
  const first = (v: any) => (Array.isArray(v) ? v[0] : v);
  const docs = r.json().response?.docs || [];
  const hits: Hit[] = docs.map((d: any) => {
    const lic = String(first(d.licenseurl) || "");
    const open = /creativecommons\.org|publicdomain/i.test(lic);
    return { engine: "internet_archive", image_url: `https://archive.org/download/${encodeURIComponent(d.identifier)}`, thumb_url: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
      page_url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`, title: String(first(d.title) || d.identifier), description: String(first(d.description) || "").slice(0, 400),
      author: String(first(d.creator) || "").slice(0, 120), license: lic, tags: [].concat(d.subject || []).map(String).slice(0, 20),
      published_at: String(first(d.date) || "").slice(0, 10), grade: open ? "B" : "C" } as Hit;
  });
  return { hits, calls: 1, exhausted: docs.length < rows };
}

const FLICKR_LIC: Record<string, string> = { "1": "CC BY-NC-SA", "2": "CC BY-NC", "3": "CC BY-NC-ND", "4": "CC BY", "5": "CC BY-SA", "6": "CC BY-ND",
  "7": "Public domain", "8": "Public domain", "9": "CC0", "10": "Public domain" };
async function flickr(q: string, page: number, cfg: any): Promise<EngineResult> {
  if (!cfg.key) throw new FetchError("blocked", "尚未設定 Flickr API 金鑰");
  const r = await safeFetch("https://api.flickr.com/services/rest/", { robots: false, minIntervalMs: 1100, retries: 1, params: {
    method: "flickr.photos.search", api_key: cfg.key, text: q, per_page: "100", page: String(page + 1), media: "photos", content_type: "1", safe_search: "2",
    sort: "relevance", extras: "url_q,url_z,url_b,url_k,url_o,o_dims,license,owner_name,date_taken,tags,description", format: "json", nojsoncallback: "1" } });
  const j = r.json();
  if (j.stat !== "ok") throw new FetchError("http", `Flickr：${j.message || j.code}`);
  const hits: Hit[] = (j.photos?.photo || []).map((p: any) => {
    const best = ["o", "k", "b", "z"].find((s) => p[`url_${s}`]) || "z";
    return { engine: "flickr", image_url: p[`url_${best}`] || "", thumb_url: p.url_q || p.url_z || "", preview_url: p.url_b || p.url_z || "",
      page_url: `https://www.flickr.com/photos/${p.owner}/${p.id}`, width: Number(p[`width_${best}`]) || undefined, height: Number(p[`height_${best}`]) || undefined,
      title: p.title || "", description: strip(p.description?._content || "").slice(0, 400), author: p.ownername || "",
      license: FLICKR_LIC[String(p.license)] || "All rights reserved",
      tags: String(p.tags || "").split(" ").filter(Boolean).slice(0, 30), published_at: String(p.datetaken || "").slice(0, 10), fmt: ext(p[`url_${best}`] || ""),
      grade: FLICKR_LIC[String(p.license)] ? "A" : "B" } as Hit;
  }).filter((h: Hit) => h.image_url);
  return { hits, calls: 1, exhausted: page + 1 >= (j.photos?.pages || 0) };
}

async function braveImages(q: string, page: number, cfg: any): Promise<EngineResult> {
  if (!cfg.key) throw new FetchError("blocked", "尚未設定 Brave Search API 金鑰");
  if (page > 0) return { hits: [], calls: 0, exhausted: true, note: "Brave 圖片搜尋每個關鍵字只取一頁" };
  const r = await safeFetch("https://api.search.brave.com/res/v1/images/search", { robots: false, retries: 0, minIntervalMs: 1100,
    params: { q, count: "100", safesearch: "strict" }, headers: { "X-Subscription-Token": cfg.key, Accept: "application/json" } });
  const hits: Hit[] = (r.json().results || []).map((x: any) => ({ engine: "brave_images", image_url: x.properties?.url || "", thumb_url: x.thumbnail?.src || "",
    page_url: x.url || "", width: Number(x.properties?.width) || undefined, height: Number(x.properties?.height) || undefined, title: x.title || "",
    author: x.source || "", license: "", fmt: ext(x.properties?.url || ""), grade: "C" as const })).filter((h: Hit) => h.page_url);
  return { hits, calls: 1, exhausted: true };
}

async function searxng(q: string, page: number, cfg: any): Promise<EngineResult> {
  if (!cfg.url) throw new FetchError("blocked", "尚未設定 SearXNG 實例網址");
  const r = await safeFetch(String(cfg.url).replace(/\/$/, "") + "/search", { robots: false, retries: 0,
    params: { q, format: "json", categories: "images", safesearch: "1", pageno: String(page + 1) } });
  const res = r.json().results || [];
  const hits: Hit[] = res.map((x: any) => {
    const [w, h] = String(x.resolution || "").split(/\s*[x×]\s*/).map(Number);
    return { engine: "searxng", image_url: x.img_src || "", thumb_url: x.thumbnail_src || "", page_url: x.url || "", width: w || undefined, height: h || undefined,
      title: x.title || "", author: x.source || x.engine || "", license: "", fmt: ext(x.img_src || ""), grade: "C" as const };
  }).filter((h: Hit) => h.page_url);
  return { hits, calls: 1, exhausted: res.length === 0 };
}

const RUNNERS: Record<string, (q: string, page: number, cfg: any) => Promise<EngineResult>> = {
  commons, openverse, internet_archive: (q, p) => internetArchive(q, p), flickr, brave_images: braveImages, searxng,
};

// ------------------------------------------------------------ 多語言搜尋矩陣（零輸入：國家 × 攝影類型）
const THEME_TERMS: Record<string, Record<string, string[]>> = {
  swimsuit: { en: ["swimsuit model", "swimwear photoshoot", "bikini model"], ja: ["水着 グラビア", "水着 モデル"], ko: ["수영복 화보", "비키니 화보"], zh: ["泳裝寫真", "比基尼 模特兒"], th: ["ชุดว่ายน้ำ นางแบบ"], pt: ["moda praia", "biquíni modelo"], es: ["traje de baño modelo"] },
  bikini: { en: ["bikini model", "bikini photoshoot", "bikini brand"], ja: ["ビキニ モデル"], ko: ["비키니 화보"], zh: ["比基尼寫真"], th: ["บิกินี่ นางแบบ"], pt: ["biquíni", "moda praia desfile"], es: ["bikini modelo"] },
  lingerie: { en: ["lingerie campaign", "lingerie fashion show", "lingerie runway"], ja: ["ランジェリー ショー"], ko: ["란제리 화보"], zh: ["內衣 時裝秀"], pt: ["lingerie desfile"], es: ["lencería desfile"] },
  fashion: { en: ["fashion model photoshoot", "runway model", "fashion week model"], ja: ["ファッションモデル"], ko: ["패션 화보 모델", "모델 화보"], zh: ["時尚模特兒"], th: ["นางแบบ แฟชั่น"], pt: ["modelo desfile moda"], es: ["modelo pasarela"] },
  resort: { en: ["beach resort swimsuit", "vacation bikini beach", "travel swimwear"], ja: ["リゾート 水着"], ko: ["휴양지 수영복"], zh: ["度假 泳裝"], th: ["ชุดว่ายน้ำ ชายหาด"], pt: ["praia biquíni"] },
  portfolio: { en: ["model portfolio photoshoot", "model test shoot"], ja: ["モデル 撮影会"], ko: ["모델 촬영회"], zh: ["模特兒 外拍"] },
};
const COUNTRY_LANGS: Record<string, string[]> = { jp: ["ja", "en"], kr: ["ko", "en"], tw: ["zh", "en"], th: ["th", "en"], br: ["pt", "en"], us: ["en"], gb: ["en"], fr: ["en"], de: ["en"], es: ["es", "en"], mx: ["es", "en"], western: ["en"], global: ["en"] };
const COUNTRY_WORD: Record<string, Record<string, string>> = {
  jp: { en: "japanese", ja: "", }, kr: { en: "korean", ko: "" }, tw: { en: "taiwanese", zh: "台灣" }, th: { en: "thailand", th: "" }, br: { en: "brazilian", pt: "brasil" },
  us: { en: "american" }, gb: { en: "british" }, es: { en: "spanish", es: "" }, mx: { en: "mexican", es: "méxico" }, western: { en: "" }, global: { en: "" },
};

export function buildQueries(country: string, theme: string, depth: string): string[] {
  const langs = COUNTRY_LANGS[country] || ["en"];
  const t = THEME_TERMS[theme] || THEME_TERMS.swimsuit;
  const out: string[] = [];
  for (const l of langs) for (const term of t[l] || []) {
    const cw = COUNTRY_WORD[country]?.[l] ?? (l === "en" ? country : "");
    out.push(`${term}${cw ? " " + cw : ""}`.trim());
  }
  const n = depth === "quick" ? 2 : depth === "deep" ? 8 : 12;
  return [...new Set(out)].slice(0, n);
}

// ------------------------------------------------------------ 引擎設定與統計
export async function engineConfigs() {
  const { data: rows } = await db().from("wp_engines").select("*").order("sort");
  const { data: priv } = await db().from("wp_private").select("key,value").in("key", ["flickr_key", "brave_key", "openverse_token"]);
  const { data: disc } = await db().from("wp_settings").select("value").eq("key", "discovery").maybeSingle();
  const secret = Object.fromEntries((priv || []).map((p: any) => [p.key, p.value]));
  const cfg: Record<string, any> = { flickr: { key: secret.flickr_key || "" }, brave_images: { key: secret.brave_key || "" },
    openverse: { token: secret.openverse_token || "" }, searxng: { url: disc?.value?.searxng_url || "" }, commons: {}, internet_archive: {} };
  return (rows || []).map((r: any) => ({ ...r, cfg: cfg[r.key] || {}, ready: !r.needs_key || !!(cfg[r.key]?.key || cfg[r.key]?.url) }));
}

async function recordEngine(key: string, ok: boolean, results: number, edges: number[], err = "") {
  const { data: e } = await db().from("wp_engines").select("*").eq("key", key).single();
  if (!e) return;
  const month = new Date().toISOString().slice(0, 7);
  await db().from("wp_engines").update({
    calls_total: e.calls_total + 1, calls_ok: e.calls_ok + (ok ? 1 : 0), month, calls_month: (e.month === month ? e.calls_month : 0) + 1,
    results_total: e.results_total + results, long_edge_sum: e.long_edge_sum + edges.reduce((a, b) => a + b, 0), long_edge_n: e.long_edge_n + edges.length,
    last_error: ok ? e.last_error : err.slice(0, 300), ...(ok ? { last_ok_at: new Date().toISOString() } : {}),
  }).eq("key", key);
}

// ------------------------------------------------------------ 收錄（只存索引與網址，不下載圖片）
let licMap: Record<string, any> | null = null;
async function licenses() {
  if (!licMap) licMap = Object.fromEntries(((await db().from("wp_photo_licenses").select("*")).data || []).map((l: any) => [l.name, l]));
  return licMap!;
}
function imageKey(url: string) {
  const m = url.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/thumb\/(.+?)\/\d+px-[^/]+$/);
  return canonicalize(m ? `${m[1]}/${m[2]}` : url);
}

async function storeHits(hits: Hit[], ctx: { run_id: number; country: string; theme: string; query: string; adult_source: boolean }) {
  const d = await dictionary();
  const lic = await licenses();
  const rows = hits.map((h) => {
    const themes = themesOf(d, h.title, h.description, (h.tags || []).join(" | "));
    const ln = h.grade === "A" ? licenseName(h.license || "") : "未授權／僅供原站觀看";
    const display = h.grade === "A" && !!lic[ln]?.display_allowed;
    const sensitive = themes.some((t) => SENSITIVE.has(t)) || SENSITIVE.has(ctx.theme);
    return {
      canonical_key: imageKey(h.image_url || h.page_url), image_url: h.image_url || h.page_url, thumb_url: h.thumb_url || "", preview_url: h.preview_url || "",
      page_url: h.page_url, width: h.width ?? null, height: h.height ?? null, ratio: h.width && h.height ? +(h.width / h.height).toFixed(4) : null,
      title: (h.title || "").slice(0, 300), description: (h.description || "").slice(0, 600), photographer: (h.author || "").slice(0, 200),
      published_at: h.published_at || "", license_id: lic[ln]?.id ?? null, license_name: ln, display_allowed: display, download_allowed: display && !!lic[ln]?.download_allowed,
      categories: themes, themes, tags: (h.tags || []).slice(0, 40), country: ctx.country.length === 2 ? ctx.country : "", fmt: h.fmt || "",
      status: display ? "pending_analysis" : "unlicensed", engine: h.engine, grade: display ? "A" : h.grade === "A" ? "B" : h.grade,
      search_query: ctx.query.slice(0, 200), search_run_id: ctx.run_id, person_id: null, person_confirmed: false, identity_basis: "",
      // 沒有具名、已確認成年人物的敏感主題照片：除非來源已由你確認為成年模特兒來源，否則先進成年審核，不進專輯
      age_review: sensitive ? (ctx.adult_source ? "ok" : "pending") : "n/a",
    };
  }).filter((r) => r.canonical_key);
  const uniq = new Map(rows.map((r) => [r.canonical_key, r]));
  const keys = [...uniq.keys()];
  const exist = new Set<string>();
  for (let i = 0; i < keys.length; i += 100) {
    const { data } = await db().from("wp_photos").select("canonical_key").in("canonical_key", keys.slice(i, i + 100));
    for (const x of data || []) exist.add(x.canonical_key);
  }
  const fresh = [...uniq.values()].filter((r) => !exist.has(r.canonical_key));
  if (fresh.length) {
    const { error } = await db().from("wp_photos").upsert(fresh, { onConflict: "canonical_key", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return { fresh: fresh.length, existing: exist.size, rows: [...uniq.values()] };
}

// ------------------------------------------------------------ 主流程：依目標數量跨引擎、跨語言搜尋，並寫入診斷紀錄
export async function engineSearch(p: { country: string; theme: string; depth?: string; target?: number; engines?: string[]; queries?: string[]; label?: string; adult_source?: boolean },
  deadline = Date.now() + 100000) {
  const t0 = Date.now();
  const depth = p.depth || "deep";
  const target = Math.min(1000, Math.max(10, Number(p.target) || 100));
  const queries = p.queries?.length ? p.queries.slice(0, 12) : buildQueries(p.country, p.theme, depth);
  const all = await engineConfigs();
  const engines = all.filter((e) => e.enabled && e.auto_search && (!p.engines?.length || p.engines.includes(e.key)));
  const run = (await db().from("wp_search_runs").insert({ label: p.label || "", params: { ...p, depth, target, queries } }).select("id").single()).data;
  const per: Record<string, any> = {};
  const excluded: Record<string, number> = {};
  const errors: any[] = [];
  const seen = new Map<string, any>();
  let candidates = 0;
  const bumpEx = (k: string, n = 1) => { excluded[k] = (excluded[k] || 0) + n; };
  for (const e of engines) {
    per[e.key] = { name: e.name, calls: 0, ok: 0, candidates: 0, new: 0, avg_long_edge: null, status: e.ready ? "used" : "not_configured", note: "" };
    if (!e.ready) per[e.key].note = "尚未設定金鑰或網址，本次未使用";
  }
  const active = engines.filter((e) => e.ready);
  const pages: Record<string, number> = {};
  const done = new Set<string>();
  // 輪流：每輪每個引擎 × 每個關鍵字取一頁，直到達到目標或全部用盡
  outer: for (let round = 0; round < 12; round++) {
    let progressed = false;
    for (const q of queries) for (const e of active) {
      if (Date.now() > deadline - 12000) { errors.push({ engine: "-", message: "已達單次執行時間上限，停止於目前進度" }); break outer; }
      if (seen.size >= target) break outer;
      const k = `${e.key}|${q}`;
      if (done.has(k)) continue;
      const pg = pages[k] || 0;
      const st = per[e.key];
      try {
        const r = await RUNNERS[e.key](q, pg, e.cfg);
        st.calls += r.calls; st.ok += r.calls ? 1 : 0;
        pages[k] = pg + 1;
        if (r.exhausted || !r.hits.length) done.add(k);
        if (r.note) st.note = r.note;
        candidates += r.hits.length; st.candidates += r.hits.length;
        const edges = r.hits.map((h) => Math.max(h.width || 0, h.height || 0)).filter(Boolean);
        if (r.calls) await recordEngine(e.key, true, r.hits.length, edges);
        const fresh = r.hits.filter((h) => { const key = imageKey(h.image_url || h.page_url); if (seen.has(key)) { bumpEx("本次搜尋內重複"); return false; } return true; });
        if (!fresh.length) continue;
        const s = await storeHits(fresh, { run_id: run!.id, country: p.country, theme: p.theme, query: q, adult_source: !!p.adult_source });
        for (const row of s.rows) seen.set(row.canonical_key, row);
        st.new += s.fresh;
        if (s.existing) bumpEx("資料庫已收錄（跨次去重）", s.existing);
        progressed = true;
      } catch (err) {
        const fe = err as FetchError;
        st.calls++; done.add(k);
        errors.push({ engine: e.key, query: q, kind: fe.kind || "error", message: fe.message.slice(0, 300) });
        await recordEngine(e.key, false, 0, [], fe.message);
        if (["blocked", "login", "denied"].includes(fe.kind) || /401|403|429/.test(fe.message)) { for (const qq of queries) done.add(`${e.key}|${qq}`); st.status = "failed"; }
      }
    }
    if (!progressed && [...active].every((e) => queries.every((q) => done.has(`${e.key}|${q}`)))) break;
  }
  const rows = [...seen.values()];
  const edge = (r: any) => Math.max(r.width || 0, r.height || 0);
  for (const e of active) {
    const mine = rows.filter((r) => r.engine === e.key && edge(r));
    per[e.key].avg_long_edge = mine.length ? Math.round(mine.reduce((a, r) => a + edge(r), 0) / mine.length) : null;
    per[e.key].kept = rows.filter((r) => r.engine === e.key).length;
  }
  const totals = {
    target, candidates, deduped: rows.length,
    inline: rows.filter((r) => r.grade === "A").length,
    thumb_link: rows.filter((r) => r.grade === "B").length,
    link_only: rows.filter((r) => r.grade === "C").length,
    embeddable: 0,
    theme_matched: rows.filter((r) => r.themes.length).length,
    age_review_pending: rows.filter((r) => r.age_review === "pending").length,
    hires_1080: rows.filter((r) => edge(r) >= 1920).length,
    hires_720: rows.filter((r) => edge(r) >= 1280).length,
    size_unknown: rows.filter((r) => !edge(r)).length,
    cost_usd: 0,
  };
  const elapsed = Date.now() - t0;
  await db().from("wp_search_runs").update({ status: "done", finished_at: new Date().toISOString(), elapsed_ms: elapsed, totals, per_engine: per, queries, excluded, errors: errors.slice(0, 50) }).eq("id", run!.id);
  return { run_id: run!.id, elapsed_ms: elapsed, totals, per_engine: per, queries, excluded, errors: errors.slice(0, 20) };
}
