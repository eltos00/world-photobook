// V2.0 可插拔圖片搜尋引擎：統一介面、額度與成功率統計、搜尋紀錄（診斷中心）
// 只使用各平台官方 API；不抓取搜尋引擎結果網頁（Google、Bing、IG 等禁止程式抓取）
import { db } from "./db.ts";
import { FetchError, safeFetch } from "./net.ts";
import { ART, dictionary, SENSITIVE, themesOf } from "./text.ts";

async function commonsApi(params: Record<string, string>) {
  const r = await safeFetch("https://commons.wikimedia.org/w/api.php", { params: { ...params, format: "json", formatversion: "2", maxlag: "5" }, robots: false, minIntervalMs: 1000 });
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
  album_key?: string; album_title?: string; flickr_id?: string;
  grade: "A" | "B" | "C"; // A 站內完整展示、B 授權縮圖＋原站、C 僅資訊與連結（縮圖來自搜尋服務）
}
export interface EngineResult { hits: Hit[]; calls: number; exhausted: boolean; note?: string; old?: number; oldHits?: Hit[]; art?: number }

// 近期優先：只收最近 N 年的照片（0＝不限）；日期不明的照片保留但排序較後
// 時間窗：cfg.min_date（YYYY-MM-DD，多引擎逐年擴大用）優先，否則依 recent_years 年數
export function cutoffDate(cfg: any): string {
  if (cfg?.min_date) return String(cfg.min_date);
  const y = Number(cfg?.recent_years) || 0;
  return y > 0 ? `${new Date().getUTCFullYear() - y}-01-01` : "";
}
export const isOldDate = (d: string | undefined, cut: string) => !!cut && /^\d{4}/.test(d || "") &&
  (/^\d{4}-\d{2}-\d{2}/.test(d || "") ? String(d).slice(0, 10) < cut : Number(String(d).slice(0, 4)) < Number(cut.slice(0, 4)));
const isArt = (h: Hit) => ART.test([h.title, h.description, (h.tags || []).join(" "), h.page_url].join(" | "));
// 依時間窗與動漫排除規則分流：保留／舊照片（暫存以便擴大時間窗）／排除
function split(hits: Hit[], cut: string) {
  const art = hits.filter(isArt).length;
  const real = hits.filter((h) => !isArt(h));
  const oldHits = real.filter((h) => isOldDate(h.published_at, cut));
  return { hits: real.filter((h) => !isOldDate(h.published_at, cut)), oldHits, old: oldHits.length, art };
}
// Openverse 沒有日期欄位：近期模式下排除博物館、圖書館、典藏機構等以舊照片為主的來源
const GLAM = /museum|smithsonian|librar|europeana|nypl|rijks|metropolitan|brooklyn|cleveland|archive|digitalt|statens|thorvaldsen|science|nasa|biodiversity|phylopic|geograph|wellcome|getty|gallery/i;

const strip = (s: string) => (s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
const ext = (u: string) => (u.match(/\.(jpe?g|png|webp|gif|tiff?|avif)(?:$|\?)/i)?.[1] || "").toLowerCase().replace("jpeg", "jpg");

// ------------------------------------------------------------ 各引擎
async function commons(q: string, page: number, cfg: any): Promise<EngineResult> {
  const per = 50;
  const j = await commonsApi({ action: "query", generator: "search", gsrsearch: `${q} filetype:bitmap${COMMONS_NEG}`, gsrnamespace: "6", gsrlimit: String(per),
    gsroffset: String((page + (Number(cfg.page_offset) || 0)) * per), prop: "imageinfo", iiprop: "url|size|sha1|extmetadata|mime", iiurlwidth: "400",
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
  return { ...split(hits, cutoffDate(cfg)), calls: 1, exhausted: !j.continue };
}

async function openverse(q: string, page: number, cfg: any): Promise<EngineResult> {
  const pg = page + (Number(cfg.page_offset) || 0);
  if (pg >= 12) return { hits: [], calls: 0, exhausted: true, note: "Openverse 匿名搜尋最多約 240 筆" };
  const r = await safeFetch("https://api.openverse.org/v1/images/", { robots: false, minIntervalMs: 3100, retries: 1,
    params: { q, page_size: "20", page: String(pg + 1), mature: "false" }, headers: cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {} });
  const j = r.json();
  const cut = cutoffDate(cfg);
  const all = j.results || [];
  const res = cut ? all.filter((x: any) => !GLAM.test(`${x.source || ""} ${x.provider || ""}`)) : all;
  const hits: Hit[] = res.map((x: any) => ({ engine: "openverse", image_url: x.url, thumb_url: x.thumbnail || "", page_url: x.foreign_landing_url || "",
    width: x.width || undefined, height: x.height || undefined, title: x.title || "", author: x.creator || "", license: `CC ${String(x.license || "").toUpperCase()} ${x.license_version || ""}`.trim(),
    tags: (x.tags || []).map((t: any) => t.name).slice(0, 30), fmt: (x.filetype || ext(x.url || "")).toLowerCase(), grade: "A" as const }));
  const sp = split(hits, cut);
  return { hits: sp.hits, art: sp.art, calls: 1, exhausted: pg + 1 >= (j.page_count || 0), old: all.length - res.length };
}

async function internetArchive(q: string, page: number, cfg: any = {}): Promise<EngineResult> {
  const rows = 50;
  const cut = cutoffDate(cfg);
  const r = await safeFetch("https://archive.org/advancedsearch.php", { robots: false, params: { q: `(${q}) AND mediatype:image${cut ? ` AND date:[${cut} TO ${cfg.max_date || "9999-12-31"}]` : ""}`, rows: String(rows), page: String(page + 1),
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
  const sp = split(hits, "");
  return { hits: sp.hits, art: sp.art, calls: 1, exhausted: docs.length < rows };
}

export const FLICKR_LIC: Record<string, string> = { "1": "CC BY-NC-SA", "2": "CC BY-NC", "3": "CC BY-NC-ND", "4": "CC BY", "5": "CC BY-SA", "6": "CC BY-ND",
  "7": "Public domain", "8": "Public domain", "9": "CC0", "10": "Public domain" };
// Flickr 官方尺寸（由大到小）；只使用 API 回傳、攝影者允許的尺寸
const FLICKR_SIZES = ["o", "6k", "5k", "4k", "3k", "k", "h", "l", "c", "b", "z"];
const FLICKR_EXTRAS = "url_q,url_n,url_z,url_c,url_b,url_l,url_h,url_k,url_3k,url_4k,url_5k,url_6k,url_o,o_dims,license,owner_name,date_taken,tags,description";
export async function flickrCall(cfg: any, method: string, params: Record<string, string>) {
  if (!cfg.key) throw new FetchError("blocked", "尚未設定 Flickr API 金鑰");
  const r = await safeFetch("https://api.flickr.com/services/rest/", { robots: false, minIntervalMs: 1100, retries: 1,
    params: { method, api_key: cfg.key, format: "json", nojsoncallback: "1", ...params } });
  const j = r.json();
  if (j.stat !== "ok") throw new FetchError(j.code === 100 ? "login" : "http", `Flickr：${j.message || j.code}`);
  return j;
}
export function flickrBest(p: any) {
  const size = FLICKR_SIZES.find((s) => p[`url_${s}`]);
  const w = size ? Number(p[`width_${size}`]) || 0 : 0, h = size ? Number(p[`height_${size}`]) || 0 : 0;
  // 檢視器預覽：長邊約 2048 的尺寸（k / h / l / b）
  const prev = ["k", "h", "l", "b", "c"].find((s) => p[`url_${s}`]);
  return { size, url: size ? p[`url_${size}`] : "", w, h, preview: prev ? p[`url_${prev}`] : "" };
}
async function flickr(q: string, page: number, cfg: any): Promise<EngineResult> {
  const params: Record<string, string> = { text: `${q} -cosplay -anime -manga -comic`, per_page: "100", page: String(page + 1 + (Number(cfg.page_offset) || 0)), media: "photos",
    content_type: "1", safe_search: "1", sort: cfg.sort || "relevance", extras: FLICKR_EXTRAS };
  if (cfg.cc_only) params.license = "1,2,3,4,5,6,7,8,9,10";
  const cut = cutoffDate(cfg);
  if (cut) params.min_taken_date = cut;
  if (cfg.max_date) params.max_taken_date = cfg.max_date;
  const j = await flickrCall(cfg, "flickr.photos.search", params);
  const hits: Hit[] = (j.photos?.photo || []).map((p: any) => {
    const b = flickrBest(p);
    const lic = FLICKR_LIC[String(p.license)];
    return { engine: "flickr", image_url: b.url, thumb_url: p.url_z || p.url_n || p.url_q || "", preview_url: b.preview,
      page_url: `https://www.flickr.com/photos/${p.owner}/${p.id}`, width: b.w || undefined, height: b.h || undefined,
      title: p.title || "", description: strip(p.description?._content || "").slice(0, 400), author: p.ownername || "",
      license: lic || "All rights reserved", tags: String(p.tags || "").split(" ").filter(Boolean).slice(0, 30), published_at: String(p.datetaken || "").slice(0, 10),
      fmt: ext(b.url), grade: lic ? "A" : "B", album_key: `flickr:${p.owner}`, album_title: p.ownername ? `${p.ownername}（Flickr）` : "Flickr 攝影師", flickr_id: String(p.id) } as Hit;
  }).filter((h: Hit) => h.image_url);
  return { ...split(hits, cut), calls: 1, exhausted: page + 1 + (Number(cfg.page_offset) || 0) >= (j.photos?.pages || 0) };
}
// 官方尺寸 API：取得攝影者允許的最大尺寸（搜尋結果沒有大圖時才呼叫）
export async function flickrSizes(cfg: any, id: string) {
  const j = await flickrCall(cfg, "flickr.photos.getSizes", { photo_id: id });
  const sizes = (j.sizes?.size || []).filter((s: any) => s.media === "photo" && s.source);
  sizes.sort((a: any, b: any) => Number(b.width) * Number(b.height) - Number(a.width) * Number(a.height));
  const best = sizes[0];
  const prev = sizes.find((s: any) => Math.max(Number(s.width), Number(s.height)) <= 2048) || best;
  return best ? { url: best.source, w: Number(best.width), h: Number(best.height), preview: prev?.source || "", label: best.label } : null;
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

export const RUNNERS: Record<string, (q: string, page: number, cfg: any) => Promise<EngineResult>> = {
  commons, openverse, internet_archive: (q, p, c) => internetArchive(q, p, c), flickr, searxng,
};

// ------------------------------------------------------------ 多語言搜尋矩陣（零輸入：國家 × 攝影類型）
// 關鍵字原則：主題詞＋「模特／寫真／拍攝」這類人物攝影詞，避免只寫地點或物品而搜到風景、商品照或古董目錄
const THEME_TERMS: Record<string, Record<string, string[]>> = {
  swimsuit: { en: ["swimsuit model photoshoot", "swimwear model", "bikini model photoshoot", "swimsuit fashion show"],
    ja: ["水着 グラビアアイドル", "水着撮影会", "グラビア 水着 モデル"], ko: ["수영복 화보 모델", "비키니 모델 화보", "레이싱모델 수영복"],
    zh: ["泳裝 寫真 模特兒", "比基尼 模特兒 外拍"], th: ["นางแบบ ชุดว่ายน้ำ ถ่ายแบบ"], pt: ["modelo de biquíni ensaio", "desfile moda praia modelo"], es: ["modelo traje de baño sesión"] },
  bikini: { en: ["bikini model photoshoot", "bikini fashion show model", "bikini brand campaign model"], ja: ["ビキニ グラビア", "ビキニ モデル 撮影"], ko: ["비키니 화보 모델"],
    zh: ["比基尼 寫真 模特兒"], th: ["นางแบบ บิกินี่"], pt: ["desfile biquíni modelo", "ensaio biquíni modelo", "moda praia desfile"], es: ["modelo bikini sesión"] },
  lingerie: { en: ["lingerie fashion show model", "lingerie runway model", "lingerie model photoshoot", "lingerie campaign model"],
    ja: ["ランジェリー モデル", "ランジェリー ショー モデル"], ko: ["란제리 모델 화보", "란제리 패션쇼"], zh: ["內衣 時裝秀 模特兒", "內衣 模特兒 寫真"],
    th: ["นางแบบ ชุดชั้นใน แฟชั่นโชว์"], pt: ["desfile lingerie modelo"], es: ["desfile lencería modelo"] },
  glamour: { en: ["glamour model photoshoot", "sexy model photoshoot", "hot model swimsuit photoshoot"], ja: ["セクシー グラビア", "グラビアアイドル 撮影会"],
    ko: ["섹시 화보 모델", "레이싱모델 화보"], zh: ["性感 寫真 模特兒", "火辣 泳裝 模特兒"], th: ["นางแบบ เซ็กซี่ ถ่ายแบบ"], pt: ["ensaio sensual modelo biquíni"], es: ["modelo sexy sesión"] },
  fashion: { en: ["fashion model photoshoot", "runway model fashion week", "fashion editorial model"], ja: ["ファッションモデル 撮影", "ランウェイ モデル"],
    ko: ["패션 화보 모델", "런웨이 모델"], zh: ["時尚模特兒 走秀", "時尚 寫真 模特兒"], th: ["นางแบบ แฟชั่นโชว์"], pt: ["modelo desfile moda"], es: ["modelo pasarela"] },
  resort: { en: ["bikini model beach photoshoot", "swimsuit model beach", "resort swimwear model"], ja: ["水着 グラビア ビーチ", "リゾート 水着 モデル"],
    ko: ["비키니 화보 해변", "휴양지 수영복 화보"], zh: ["海灘 泳裝 寫真", "度假 比基尼 模特兒"], th: ["นางแบบ ชุดว่ายน้ำ ชายหาด"], pt: ["ensaio biquíni praia modelo"] },
  portfolio: { en: ["model portfolio photoshoot", "model test shoot"], ja: ["モデル 撮影会"], ko: ["모델 촬영회"], zh: ["模特兒 外拍", "外拍 寫真"] },
};
// 可疑關鍵字（只用於統計；實際標記待審由資料庫觸發器處理）
const NSFW_RE = /\b(nude|nudes|nudity|naked|topless|bottomless|erotic|erotica|porn|porno|pornographic|nsfw|xxx|hentai|fetish|bdsm|bondage|stripper|striptease|nudie|boobs|tits|voyeur|voyeurism|peeping|upskirt|downblouse|hidden ?cam(era)?|spycam|creepshot|leaked|onlyfans)\b|ヌード|全裸|半裸|盗撮|エロ|누드|노출사진|야동|몰카|偷拍|走光|裸體|裸照|裸露|色情|露點|เปลือย/i;
const ARCHIVE_RE = /\b(gallica|engravings?|illustrations?|drawings?|paintings?|lithograph|postcards?|catalogue|artworks?|mannequins?|dress forms?)\b|National Library|Library of Congress|Bibliothèque/i;
const COMMONS_NEG = " -nude -naked -topless -nudity -erotic -erotica -porn -painting -drawing -illustration -engraving -mannequin -cosplay -anime -manga -comic";
const PERSON_RE = /(\b(models?|actress|idols?|gravure|bikinis?|swimsuits?|swimwear|lingerie|cheerleaders?|race ?queens?|grid ?girls?|showgirls?|portraits?|wom[ae]n|girls?|pageant|runway|catwalk|photoshoot|cosplay(er)?|miss)\b)|モデル|アイドル|グラビア|水着|ビキニ|女優|レースクイーン|コスプレ|모델|화보|비키니|수영복|배우|치어리더|레이싱|模特|寫真|写真|女星|泳裝|比基尼|內衣|啦啦隊|นางแบบ|biqu[ií]ni|modelo/i;
const PERSON_THEMES = new Set(["bikini", "swimsuit", "lingerie", "gravure", "cheerleader", "race_queen", "fashion", "fitness", "magazine", "studio", "kr_model"]);
export { NSFW_RE };
export function isPersonish(themes: string[], ...text: (string | undefined)[]) {
  return themes.some((t) => PERSON_THEMES.has(t)) || PERSON_RE.test(text.filter(Boolean).join(" | "));
}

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
  const prefs = await searchPrefs();
  const secret = Object.fromEntries((priv || []).map((p: any) => [p.key, p.value]));
  const cfg: Record<string, any> = { flickr: { key: secret.flickr_key || "" }, brave_images: { key: secret.brave_key || "" },
    openverse: { token: secret.openverse_token || "" }, searxng: { url: disc?.value?.searxng_url || "" }, commons: {}, internet_archive: {} };
  return (rows || []).map((r: any) => ({ ...r, cfg: { ...(cfg[r.key] || {}), recent_years: prefs.recent_years }, ready: !r.needs_key || !!(cfg[r.key]?.key || cfg[r.key]?.url) }));
}
// 搜尋偏好：預設只找最近 5 年
export async function searchPrefs(): Promise<{ recent_years: number }> {
  const { data } = await db().from("wp_settings").select("value").eq("key", "search_prefs").maybeSingle();
  const y = Number(data?.value?.recent_years);
  return { recent_years: Number.isFinite(y) && data?.value ? Math.max(0, Math.min(50, y)) : 5 };
}

export async function recordEngine(key: string, ok: boolean, results: number, edges: number[], err = "") {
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
export async function licenses() {
  if (!licMap) licMap = Object.fromEntries(((await db().from("wp_photo_licenses").select("*")).data || []).map((l: any) => [l.name, l]));
  return licMap!;
}
export function imageKey(url: string) {
  const m = url.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/thumb\/(.+?)\/\d+px-[^/]+$/);
  return canonicalize(m ? `${m[1]}/${m[2]}` : url);
}

export async function storeHits(all: Hit[], ctx: { run_id: number; country: string; theme: string; query: string; adult_source: boolean }) {
  const hits = all.filter((h) => !isArt(h));
  const d = await dictionary();
  const lic = await licenses();
  let nsfw = 0, archive = 0;
  // 只統計，不自行丟棄：可疑項目由資料庫標記為待審，交給擁有者判斷（可建立規則自動處理同類）
  for (const h of hits) {
    const text = [h.title, h.description, (h.tags || []).join(" | ")].join(" | ");
    if (NSFW_RE.test(text)) nsfw++;
    else if (ARCHIVE_RE.test(text)) archive++;
  }
  const rows = hits.map((h) => {
    const themes = themesOf(d, h.title, h.description, (h.tags || []).join(" | "));
    const ln = h.grade === "A" ? licenseName(h.license || "") : "未授權／僅供原站觀看";
    const display = h.grade === "A" && !!lic[ln]?.display_allowed;
    const sensitive = themes.some((t) => SENSITIVE.has(t)) || SENSITIVE.has(ctx.theme) || ["glamour", "resort"].includes(ctx.theme);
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
  // 沒有人物線索者由資料庫標為 excluded_scenery；Commons 照片稍後若認出真實人物會自動恢復
  const scenery = rows.filter((r) => !isPersonish(r.themes, r.title, r.description, r.tags.join(" | ")));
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
  return { fresh: fresh.length, existing: exist.size, rows: [...uniq.values()], scenery: scenery.length, nsfw, archive, relevant: rows.filter((r) => r.themes.length).length, total: rows.length };
}

// ------------------------------------------------------------ 主流程：依目標數量跨引擎、跨語言搜尋，並寫入診斷紀錄
export async function engineSearch(p: { country: string; theme: string; depth?: string; target?: number; engines?: string[]; queries?: string[]; label?: string; adult_source?: boolean },
  deadline = Date.now() + 100000) {
  const t0 = Date.now();
  const depth = p.depth || "deep";
  const target = Math.min(1000, Math.max(10, Number(p.target) || 100));
  const queries = p.queries?.length ? p.queries.slice(0, 12) : buildQueries(p.country, p.theme, depth);
  const all = await engineConfigs();
  const sensitiveTheme = ["swimsuit", "bikini", "lingerie", "glamour", "resort"].includes(p.theme);
  const engines = all.filter((e) => e.enabled && e.auto_search && (!p.engines?.length || p.engines.includes(e.key))
    && !(sensitiveTheme && e.key === "internet_archive" && !p.engines?.includes("internet_archive"))
    // Brave 結果不寫入資料庫（保存權限依 Brave 方案而定），只在 Brave 搜尋頁即時顯示
    && e.key !== "brave_images");
  const run = (await db().from("wp_search_runs").insert({ label: p.label || "", params: { ...p, depth, target, queries } }).select("id").single()).data;
  const per: Record<string, any> = {};
  const excluded: Record<string, number> = {};
  const errors: any[] = [];
  const seen = new Map<string, any>();
  const perQuery: Record<string, any> = {};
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
        if (r.old) bumpEx("超過近期年份範圍的舊照片", r.old);
        candidates += r.hits.length; st.candidates += r.hits.length;
        const edges = r.hits.map((h) => Math.max(h.width || 0, h.height || 0)).filter(Boolean);
        if (r.calls) await recordEngine(e.key, true, r.hits.length, edges);
        const fresh = r.hits.filter((h) => { const key = imageKey(h.image_url || h.page_url); if (seen.has(key)) { bumpEx("本次搜尋內重複"); return false; } return true; });
        if (!fresh.length) continue;
        const s = await storeHits(fresh, { run_id: run!.id, country: p.country, theme: p.theme, query: q, adult_source: !!p.adult_source });
        for (const row of s.rows) seen.set(row.canonical_key, row);
        st.new += s.fresh;
        if (s.existing) bumpEx("資料庫已收錄（跨次去重）", s.existing);
        if (s.scenery) bumpEx("送待審：沒有人物線索", s.scenery);
        if (s.nsfw) bumpEx("送待審：裸露／色情關鍵字", s.nsfw);
        if (s.archive) bumpEx("送待審：目錄／插畫／典藏掃描", s.archive);
        // 關鍵字品質：這一頁符合主題的比例太低就不再往下翻
        const pq = (perQuery[q] ||= { calls: 0, hits: 0, relevant: 0 });
        pq.calls++; pq.hits += s.total; pq.relevant += s.relevant;
        if (s.total >= 10 && s.relevant / s.total < 0.3) { done.add(k); bumpEx("關鍵字相關度過低，停止翻頁"); }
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
  const totals: any = {
    target, candidates, deduped: rows.length,
    inline: rows.filter((r) => r.grade === "A").length,
    thumb_link: rows.filter((r) => r.grade === "B").length,
    link_only: rows.filter((r) => r.grade === "C").length,
    embeddable: 0,
    theme_matched: rows.filter((r) => r.themes.length).length,
    no_person_clue: rows.filter((r) => !isPersonish(r.themes, r.title, r.description, r.tags.join(" | "))).length,
    age_review_pending: rows.filter((r) => r.age_review === "pending").length,
    hires_1080: rows.filter((r) => edge(r) >= 1920).length,
    hires_720: rows.filter((r) => edge(r) >= 1280).length,
    size_unknown: rows.filter((r) => !edge(r)).length,
    cost_usd: 0,
  };
  // 自動認人：Commons 照片依分類對應 Wikidata 已確認成年的人物，放行並歸到人物頁
  // V2.4：人物姓名為選填，不在搜尋流程中執行人物辨識；成年依據由資料庫依具名人物、標記來源或專業攝影情境判定
  const { data: after } = await db().from("wp_photos").select("age_review,status,review_state,review_reason").eq("search_run_id", run!.id);
  const A = after || [];
  totals.visible = A.filter((r: any) => ["none", "approved"].includes(r.review_state) && ["n/a", "ok"].includes(r.age_review) && r.status !== "duplicate").length;
  totals.queued = A.filter((r: any) => r.review_state === "queued").length;
  totals.auto_by_rule = A.filter((r: any) => ["approved", "rejected"].includes(r.review_state)).length;
  totals.queued_by_reason = A.filter((r: any) => r.review_state === "queued").reduce((m: any, r: any) => { m[r.review_reason] = (m[r.review_reason] || 0) + 1; return m; }, {});
  const elapsed = Date.now() - t0;
  await db().from("wp_search_runs").update({ status: "done", finished_at: new Date().toISOString(), elapsed_ms: elapsed, totals, per_engine: { ...per, _queries: perQuery }, queries, excluded, errors: errors.slice(0, 50) }).eq("id", run!.id);
  return { run_id: run!.id, elapsed_ms: elapsed, totals, per_engine: per, per_query: perQuery, queries, excluded, errors: errors.slice(0, 20) };
}
