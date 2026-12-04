// 世界寫真館 V3.1：免費圖片搜尋引擎（Unsplash、Pixabay）＋ API 設定中心＋多引擎聯合搜尋＋本機 AI 助手工具
// 金鑰只存在 wp_private（僅後端可讀），前端只會看到「已設定／未設定」。
// Unsplash：必須以官方提供的 images.unsplash.com 網址直接顯示，並標示攝影師與 Unsplash 連結。
// Pixabay：查詢結果快取 24 小時；搜尋結果可暫時顯示，不得永久外連 → 只在搜尋結果中顯示，長期收錄只保留 Pixabay 原頁連結。
// Commons／Openverse／Internet Archive／Brave 由既有 wp-search、wp-agent 執行（伺服器之間以工作者密鑰呼叫）。
import { db } from "./db.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = "WorldPhotobook/3.1 (https://eltos00.github.io/world-photobook/; private personal photo index)";
const UTM = "utm_source=world_photobook&utm_medium=referral";

class ApiErr extends Error { kind: string; constructor(kind: string, message: string) { super(message); this.kind = kind; } }

async function config() { return (await db().from("wp_config").select("owner_id,worker_secret").eq("id", 1).single()).data; }
async function authorize(req: Request) {
  const cfg = await config();
  const w = req.headers.get("x-wp-worker");
  if (w && cfg?.worker_secret && w === cfg.worker_secret) return true;
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data } = await db().auth.getUser(tok);
  return !!(data?.user && cfg?.owner_id && data.user.id === cfg.owner_id);
}

// ── 內容過濾（與其他引擎一致）──
const NSFW = /\b(nude|nudes|nudity|naked|topless|porn\w*|nsfw|xxx|hentai|onlyfans|fansly|leak(ed|s)?|voyeur\w*|upskirt|hidden ?cam\w*|spycam|creepshot|uncensored|erotic\w*|sexy?)\b|ヌード|全裸|盗撮|流出|無修正|누드|몰카|유출|偷拍|走光|裸體|裸照|色情|露點|外流|無碼/i;
const MINOR = /\b(teens?|teenage\w*|preteens?|kids?|child\w*|children|little girls?|schoolgirls?|school ?girls?|high ?school|junior idol|minors?|baby|babies|toddlers?|youth|girl scouts?)\b|女子高生|中学生|高校生|小学生|ジュニアアイドル|여고생|중학생|고등학생|미성년|中學生|高中生|國中生|未成年|學生妹|少女|兒童|小孩/i;
const ART = /\b(anime|manga|cosplay\w*|doujin\w*|vtubers?|figurines?|nendoroid|cartoons?|comics?|illustrations?|vectors?|clip ?art|fan ?art|chibi|otaku|animation|animated|3d render\w*|ai[- ]generated|mannequins?|dolls?)\b|コスプレ|アニメ|漫画|マンガ|同人|イラスト|フィギュア|二次元|코스프레|애니|만화|일러스트|動漫|動畫|漫畫|插畫|手辦/i;
// 偷拍／非自願影像：海灘、街頭拍攝陌生人的照片一律排除
const CANDID = /\b(candids?|candid shots?|street ?shots?|beach (girls?|babes?|beauties|bums|hotties|cuties|watching)|(girls?|women|ladies|woman) (in (a )?(bikinis?|swimsuits?|bathing suits?) )?(on|at) (the )?([\w'-]+ )?(beach|pool|park|street)|people watching|strangers?|unaware|telephoto|creep\w*|perv\w*|sneak\w*|spotted|caught|walking by|public beach|nudist|naturist|fkk|paparazzi)\b|ビーチの女の子|해변 여자|海灘正妹|路人|偷拍|街拍正妹/i;
const why = (t: string) => NSFW.test(t) ? "nsfw" : MINOR.test(t) ? "minor" : ART.test(t) ? "art" : "";

// ── 主題與多國語言（圖庫網站以英文標籤為主，另以當地語言補充）──
const THEME_TERMS: Record<string, Record<string, string>> = {
  swimwear: { en: "swimsuit fashion model", ja: "水着 モデル", ko: "수영복 모델", zh: "泳裝 模特兒", pt: "moda praia modelo", es: "traje de baño moda", fr: "maillot de bain mode" },
  bikini: { en: "bikini beach fashion", ja: "ビキニ", ko: "비키니", zh: "比基尼", pt: "biquíni", es: "bikini playa", fr: "bikini plage" },
  lingerie: { en: "lingerie fashion", ja: "ランジェリー", ko: "란제리", zh: "內衣 時尚", pt: "lingerie moda", es: "lencería moda", fr: "lingerie mode" },
  fashion: { en: "fashion model editorial", ja: "ファッション モデル", ko: "패션 모델", zh: "時尚 模特兒", pt: "modelo moda", es: "modelo moda", fr: "mannequin mode" },
  beach: { en: "beach portrait woman", ja: "ビーチ ポートレート", ko: "해변 인물", zh: "海灘 人像", pt: "retrato praia", es: "retrato playa", fr: "portrait plage" },
  resort: { en: "resort vacation fashion", ja: "リゾート ファッション", ko: "리조트 패션", zh: "度假 時尚", pt: "moda resort", es: "moda resort", fr: "mode vacances" },
  portfolio: { en: "professional model portrait studio", ja: "モデル ポートレート スタジオ", ko: "모델 프로필", zh: "模特兒 人像 棚拍", pt: "retrato modelo estúdio", es: "retrato modelo estudio", fr: "portrait mannequin studio" },
  magazine: { en: "fashion editorial magazine", ja: "雑誌 ファッション 撮影", ko: "잡지 화보", zh: "雜誌 時尚 攝影", pt: "editorial revista moda", es: "editorial revista moda", fr: "éditorial magazine mode" },
};
const REGION_LANG: Record<string, string> = { jp: "ja", kr: "ko", tw: "zh", hk: "zh", br: "pt", es: "es", mx: "es", fr: "fr" };
const THEMES: [string, RegExp][] = [
  ["bikini", /bikini|ビキニ|비키니|比基尼|biquíni/i], ["swimsuit", /swim|水着|수영복|泳裝|泳衣|maillot|traje de baño|moda praia/i], ["lingerie", /lingerie|ランジェリー|란제리|內衣|lencería|underwear/i],
  ["beach", /beach|ビーチ|해변|海灘|praia|plage|playa|ocean|sea/i], ["fashion", /fashion|runway|editorial|style|ファッション|패션|時尚|moda|mode/i], ["studio", /studio|スタジオ|스튜디오|棚拍/i],
  ["portrait", /portrait|ポートレート|인물|人像/i], ["resort", /resort|vacation|holiday|travel|度假/i], ["magazine", /magazine|cover|雑誌|잡지|雜誌/i],
];
const themesOf = (t: string) => THEMES.filter(([, re]) => re.test(t)).map(([k]) => k);
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

// ── 金鑰、限流與用量 ──
const KEY_NAME: Record<string, string> = { unsplash: "unsplash_key", pixabay: "pixabay_key", pexels: "pexels_key" };
async function secret(engine: string) { return (await db().from("wp_private").select("value").eq("key", KEY_NAME[engine]).maybeSingle()).data?.value || ""; }
const today = () => new Date().toISOString().slice(0, 10);
async function bumpUsage(engine: string, results: number, ok: boolean, ms: number, edges: number[] = [], err = "") {
  const d = today();
  const { data } = await db().from("wp_api_usage").select("*").eq("day", d).eq("engine", engine).maybeSingle();
  if (data) await db().from("wp_api_usage").update({ calls: data.calls + 1, results: data.results + results, errors: data.errors + (ok ? 0 : 1) }).eq("day", d).eq("engine", engine);
  else await db().from("wp_api_usage").insert({ day: d, engine, calls: 1, results, errors: ok ? 0 : 1 });
  await db().from("wp_api_hits").insert({ engine, ok, ms });
  const { data: e } = await db().from("wp_engines").select("*").eq("key", engine).maybeSingle();
  if (e) {
    const month = d.slice(0, 7);
    await db().from("wp_engines").update({ calls_total: e.calls_total + 1, calls_ok: e.calls_ok + (ok ? 1 : 0), month, calls_month: (e.month === month ? e.calls_month : 0) + 1,
      results_total: e.results_total + results, long_edge_sum: e.long_edge_sum + edges.reduce((a, b) => a + b, 0), long_edge_n: e.long_edge_n + edges.length,
      last_error: ok ? e.last_error : err.slice(0, 300), ...(ok ? { last_ok_at: new Date().toISOString() } : {}) }).eq("key", engine);
  }
}
async function usageOf(engine: string) {
  const month = today().slice(0, 7);
  const { data: rows } = await db().from("wp_api_usage").select("day,calls,results,errors").eq("engine", engine).gte("day", `${month}-01`);
  const since = (ms: number) => new Date(Date.now() - ms).toISOString();
  const { count: hour } = await db().from("wp_api_hits").select("id", { count: "exact", head: true }).eq("engine", engine).gte("at", since(3600e3));
  const { count: minute } = await db().from("wp_api_hits").select("id", { count: "exact", head: true }).eq("engine", engine).gte("at", since(60e3));
  const r = rows || [];
  const dayRow = r.find((x: any) => x.day === today());
  const monthCalls = r.reduce((a: number, x: any) => a + x.calls, 0), monthErr = r.reduce((a: number, x: any) => a + x.errors, 0);
  return { today: dayRow?.calls || 0, today_errors: dayRow?.errors || 0, month: monthCalls, month_errors: monthErr, hour: hour || 0, minute: minute || 0,
    success_rate: monthCalls ? Math.round((monthCalls - monthErr) / monthCalls * 100) : null };
}
// 自動限流：超過每分鐘／每小時上限時短暫等待或直接停止，避免被官方封鎖
async function gate(engine: string) {
  const { data: e } = await db().from("wp_engines").select("enabled,config").eq("key", engine).single();
  if (!e?.enabled) throw new ApiErr("disabled", "此引擎已在 API 設定中心停用");
  const key = await secret(engine);
  if (!key) throw new ApiErr("no_key", "尚未設定金鑰（API 設定中心）");
  const c = e.config || {}, u = await usageOf(engine);
  if (c.daily_cap && u.today >= c.daily_cap) throw new ApiErr("daily_cap", `已達本日上限 ${c.daily_cap} 次`);
  if (c.monthly_cap && u.month >= c.monthly_cap) throw new ApiErr("monthly_cap", `已達本月上限 ${c.monthly_cap} 次`);
  if (c.hourly_cap && u.hour >= c.hourly_cap) throw new ApiErr("rate_limit", `已達每小時上限 ${c.hourly_cap} 次（自動限流，請稍後再試）`);
  if (c.minute_cap && u.minute >= c.minute_cap) { await new Promise((r) => setTimeout(r, 5000)); if ((await usageOf(engine)).minute >= c.minute_cap) throw new ApiErr("rate_limit", `已達每分鐘上限 ${c.minute_cap} 次（自動限流）`); }
  return key;
}
async function getJson(url: string, headers: Record<string, string>, engine: string, timeout = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json", ...headers }, signal: ctrl.signal });
    const body = await r.text();
    if (!r.ok) {
      const map: Record<number, [string, string]> = { 400: ["bad_request", "搜尋參數不被接受"], 401: ["invalid_key", "金鑰無效"], 403: ["forbidden", "金鑰沒有權限或已達額度"], 429: ["rate_limit", "請求太頻繁（官方限流）"] };
      const [k, m] = map[r.status] || ["http", `${engine} 回應錯誤 ${r.status}`];
      throw new ApiErr(k, `${m}${body && body.length < 200 ? `：${body.replace(/<[^>]+>/g, "").trim()}` : ""}`);
    }
    return { data: JSON.parse(body), headers: r.headers };
  } catch (e) {
    if (e instanceof ApiErr) throw e;
    throw new ApiErr("network", `${engine} 連線失敗：${(e as Error).message}`);
  } finally { clearTimeout(t); }
}

// ── 統一的照片格式（與 wp-search 多引擎搜尋相同，前端可直接顯示）──
interface Item {
  id: string; key: string; engine: string; engines: string[]; title: string; page_url: string; host: string; source_kind: string;
  thumb_url: string; preview_url: string; image_url: string; large_url?: string; original_url?: string; width: number | null; height: number | null; size_known: boolean;
  display: boolean; temp_display?: boolean; grade: string; license: string; author: string; author_url?: string; themes: string[]; brand: string;
  album_key: string; album_title: string; score: number; date: string;
}
const edgeOf = (x: Item) => Math.max(x.width || 0, x.height || 0);

// ── Unsplash ──
function unsplashItem(p: any, themeHint: string): Item {
  const title = String(p.alt_description || p.description || "Unsplash 照片").slice(0, 200);
  const user = p.user || {};
  const tags = (p.tags || []).map((t: any) => t.title).join(" ");
  const raw = String(p.urls?.raw || "");
  const sep = raw.includes("?") ? "&" : "?";
  return {
    id: "unsplash:" + p.id, key: "unsplash:" + p.id, engine: "unsplash", engines: ["unsplash"], title, page_url: `${p.links?.html || "https://unsplash.com/photos/" + p.id}?${UTM}`,
    host: "unsplash.com", source_kind: "stock",
    // 只用官方提供的網址；站內大圖用 raw＋寬度參數（官方允許的動態縮放），縮圖用 small
    thumb_url: p.urls?.small || p.urls?.thumb || "", preview_url: p.urls?.regular || "", image_url: raw ? `${raw}${sep}w=2560&q=85&fm=jpg&fit=max` : p.urls?.full || "",
    original_url: raw || p.urls?.full || "", large_url: p.urls?.full || "", width: p.width || null, height: p.height || null, size_known: !!(p.width && p.height),
    display: true, grade: "A", license: "Unsplash License（可免費使用，需標示攝影師）", author: user.name || user.username || "", author_url: user.links?.html ? `${user.links.html}?${UTM}` : "",
    themes: themesOf(`${title} ${tags} ${themeHint}`), brand: "", album_key: user.username ? "unsplash:" + user.username : "", album_title: user.name ? `Unsplash：${user.name}` : "",
    score: 50 + Math.min(Math.max(p.width || 0, p.height || 0), 6000) / 6000 * 30 + Math.min(p.likes || 0, 500) / 50, date: String(p.created_at || "").slice(0, 10),
  };
}
async function unsplashPhotos(a: { q: string; page?: number; per_page?: number; orientation?: string; lang?: string }) {
  const key = await gate("unsplash");
  const t0 = Date.now();
  const params = new URLSearchParams({ query: a.q, page: String(a.page || 1), per_page: String(Math.min(30, a.per_page || 30)), content_filter: "high" });
  if (a.orientation && ["landscape", "portrait", "squarish"].includes(a.orientation)) params.set("orientation", a.orientation);
  if (a.lang && a.lang !== "en") params.set("lang", a.lang);
  try {
    const { data, headers } = await getJson(`https://api.unsplash.com/search/photos?${params}`, { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" }, "Unsplash");
    const hidden: Record<string, number> = {};
    const items: Item[] = [];
    for (const p of data.results || []) {
      const t = `${p.alt_description || ""} ${p.description || ""} ${(p.tags || []).map((x: any) => x.title).join(" ")}`;
      const w = why(t); if (w) { hidden[w] = (hidden[w] || 0) + 1; continue; }
      items.push(unsplashItem(p, a.q));
    }
    await bumpUsage("unsplash", items.length, true, Date.now() - t0, items.map(edgeOf));
    return { items, total: data.total || 0, total_pages: data.total_pages || 0, page: a.page || 1, hidden, api_calls: 1, remaining: Number(headers.get("x-ratelimit-remaining") ?? -1), ms: Date.now() - t0 };
  } catch (e) { await bumpUsage("unsplash", 0, false, Date.now() - t0, [], (e as Error).message); throw e; }
}
async function unsplashCollections(a: { q: string; page?: number }) {
  const key = await gate("unsplash");
  const t0 = Date.now();
  try {
    const { data, headers } = await getJson(`https://api.unsplash.com/search/collections?${new URLSearchParams({ query: a.q, page: String(a.page || 1), per_page: "20" })}`,
      { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" }, "Unsplash");
    const cols = (data.results || []).filter((c: any) => !why(`${c.title} ${c.description || ""}`)).map((c: any) => ({
      id: String(c.id), title: c.title, description: String(c.description || "").slice(0, 200), total_photos: c.total_photos || 0, url: `${c.links?.html || "https://unsplash.com/collections/" + c.id}?${UTM}`,
      cover: c.cover_photo?.urls?.small || "", owner: c.user?.name || "", owner_url: c.user?.links?.html ? `${c.user.links.html}?${UTM}` : "", private: !!c.private,
    })).filter((c: any) => !c.private);
    await bumpUsage("unsplash", cols.length, true, Date.now() - t0);
    return { collections: cols, total: data.total || 0, api_calls: 1, remaining: Number(headers.get("x-ratelimit-remaining") ?? -1), ms: Date.now() - t0 };
  } catch (e) { await bumpUsage("unsplash", 0, false, Date.now() - t0, [], (e as Error).message); throw e; }
}
async function unsplashCollectionPhotos(a: { id: string; page?: number }) {
  const key = await gate("unsplash");
  const t0 = Date.now();
  try {
    const { data, headers } = await getJson(`https://api.unsplash.com/collections/${encodeURIComponent(a.id)}/photos?${new URLSearchParams({ page: String(a.page || 1), per_page: "30" })}`,
      { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" }, "Unsplash");
    const items: Item[] = [];
    for (const p of data || []) { if (why(`${p.alt_description || ""} ${p.description || ""}`)) continue; items.push(unsplashItem(p, "")); }
    for (const x of items) { x.album_key = "unsplash-col:" + a.id; }
    await bumpUsage("unsplash", items.length, true, Date.now() - t0, items.map(edgeOf));
    return { items, page: a.page || 1, api_calls: 1, remaining: Number(headers.get("x-ratelimit-remaining") ?? -1), ms: Date.now() - t0 };
  } catch (e) { await bumpUsage("unsplash", 0, false, Date.now() - t0, [], (e as Error).message); throw e; }
}

// ── Pixabay（24 小時快取）──
const PIXA_LANG = new Set(["cs", "da", "de", "en", "es", "fr", "id", "it", "hu", "nl", "no", "pl", "pt", "ro", "sk", "fi", "sv", "tr", "vi", "th", "bg", "ru", "el", "ja", "ko", "zh"]);
async function pixabay(a: { q: string; lang?: string; page?: number; per_page?: number; orientation?: string; min_width?: number; min_height?: number; category?: string; order?: string }) {
  const params = new URLSearchParams({ q: a.q.slice(0, 100), image_type: "photo", safesearch: "true", per_page: String(Math.min(200, Math.max(3, a.per_page || 100))), page: String(a.page || 1) });
  if (a.lang && PIXA_LANG.has(a.lang)) params.set("lang", a.lang);
  if (a.orientation && ["horizontal", "vertical"].includes(a.orientation)) params.set("orientation", a.orientation);
  if (a.min_width) params.set("min_width", String(a.min_width));
  if (a.min_height) params.set("min_height", String(a.min_height));
  if (a.category && ["fashion", "people", "travel", "backgrounds", "nature", "places"].includes(a.category)) params.set("category", a.category);
  if (a.order === "latest") params.set("order", "latest");
  const cacheKey = "pixabay:" + params.toString();
  // 官方規定：查詢結果需快取 24 小時
  await db().from("wp_api_cache").delete().lt("created_at", new Date(Date.now() - 24 * 3600e3).toISOString());
  const { data: hit } = await db().from("wp_api_cache").select("data").eq("key", cacheKey).maybeSingle();
  let data: any, cached = false, ms = 0;
  if (hit) { data = hit.data; cached = true; }
  else {
    const key = await gate("pixabay");
    const t0 = Date.now();
    try { data = (await getJson(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&${params}`, {}, "Pixabay")).data; ms = Date.now() - t0; }
    catch (e) { await bumpUsage("pixabay", 0, false, Date.now() - t0, [], (e as Error).message); throw e; }
    await db().from("wp_api_cache").upsert({ key: cacheKey, engine: "pixabay", data, created_at: new Date().toISOString() });
  }
  const hidden: Record<string, number> = {};
  const items: Item[] = [];
  for (const h of data.hits || []) {
    const w = why(String(h.tags || "")); if (w) { hidden[w] = (hidden[w] || 0) + 1; continue; }
    if (h.type && h.type !== "photo") { hidden.art = (hidden.art || 0) + 1; continue; }
    // Pixabay API 一般帳號可取得 largeImageURL（最長 1280px）；原圖需原站觀看
    const lw = h.imageWidth >= h.imageHeight ? Math.min(1280, h.imageWidth) : Math.round(h.imageWidth * Math.min(1280, h.imageHeight) / h.imageHeight);
    const lh = h.imageWidth >= h.imageHeight ? Math.round(h.imageHeight * Math.min(1280, h.imageWidth) / h.imageWidth) : Math.min(1280, h.imageHeight);
    const title = String(h.tags || "Pixabay 照片");
    items.push({
      id: "pixabay:" + h.id, key: "pixabay:" + h.id, engine: "pixabay", engines: ["pixabay"], title, page_url: h.pageURL, host: "pixabay.com", source_kind: "stock",
      thumb_url: h.previewURL || h.webformatURL, preview_url: h.webformatURL || "", image_url: h.largeImageURL || h.webformatURL,
      original_url: h.imageURL || "", large_url: h.largeImageURL || "", width: h.imageWidth || lw, height: h.imageHeight || lh, size_known: !!(h.imageWidth && h.imageHeight),
      display: true, temp_display: true, grade: "A", license: `Pixabay Content License（原圖 ${h.imageWidth}×${h.imageHeight} 請至原站）`, author: h.user || "",
      author_url: h.user_id ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : "",
      themes: themesOf(`${title} ${a.q}`), brand: "", album_key: h.user ? "pixabay:" + h.user : "", album_title: h.user ? `Pixabay：${h.user}` : "",
      score: 45 + Math.min(Math.max(h.imageWidth, h.imageHeight), 6000) / 6000 * 30 + Math.min(h.likes || 0, 300) / 30, date: "",
    });
  }
  if (!cached) await bumpUsage("pixabay", items.length, true, ms, items.map(edgeOf));
  return { items, total: data.totalHits || 0, page: a.page || 1, hidden, cached, api_calls: cached ? 0 : 1, ms };
}

// ── 既有引擎（伺服器之間呼叫）──
async function callFn(fn: string, body: any) {
  const cfg = await config();
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", "x-wp-worker": cfg?.worker_secret || "" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new ApiErr(j.kind || "http", j.error || `${fn} ${r.status}`);
  return j;
}
const freeEngineSearch = (engines: string[], p: any) => callFn("wp-search", { action: "multi_search", mode: "free", engines, theme: p.theme || "custom", q: p.q || "", region: p.region || "global",
  target: p.target || 100, min_edge: p.min_edge || 0, exclude_seen: false, seed: p.seed || "", page: p.page, recent_years: p.recent_years });
const braveImages = (p: any) => callFn("wp-search", { action: "multi_search", mode: "brave", engines: ["brave_images"], theme: p.theme || "custom", q: p.q || "", region: p.region || "global",
  target: p.target || 100, max_calls: Math.min(5, p.max_calls || 1), min_edge: p.min_edge || 0, exclude_seen: p.exclude_seen !== false, seed: p.seed || "", lang: p.lang, orientation: p.orientation });
// Google 圖片：經由 wp-gw 搜尋閘道（Serper → SerpApi，原子化額度預留；Brave 由下方補充流程另行處理）
const GL: Record<string, string> = { hk: "hk", mx: "mx", au: "au", tw: "tw", jp: "jp", kr: "kr", cn: "tw", th: "th", vn: "vn", us: "us", gb: "gb", fr: "fr", de: "de", it: "it", es: "es", br: "br", global: "" };
async function googleImages(p: { q: string; lang: string; region: string; page?: number }) {
  const d = await callFn("wp-gw", { action: "search", kind: "images", q: p.q, lang: p.lang, country: GL[p.region] || "", page: p.page || 1, exclude: ["brave", "gemini"] });
  if (!d.ok) {
    const why = (d.switched || []).map((x: any) => `${x.name}：${x.message || x.reason}`).join("；");
    throw new ApiErr(d.switched?.every((x: any) => x.reason === "no_key") ? "no_key" : "quota", why || "Google 圖片來源目前不可用");
  }
  const items: Item[] = (d.items || []).filter((x: any) => x.image_url || x.thumb).map((x: any, i: number) => {
    let host = ""; try { host = new URL(x.page_url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
    const w = Number(x.width) || null, h = Number(x.height) || null;
    return { id: `g:${x.image_url || x.thumb}`, key: `google:${x.image_url || x.thumb}`, engine: "google_images", engines: ["google_images"], title: String(x.title || host).slice(0, 200),
      page_url: x.page_url || "", host, source_kind: "web", thumb_url: x.thumb || "", preview_url: "", image_url: x.image_url || "",
      width: w, height: h, size_known: !!(w && h), display: false, grade: "C", license: "版權屬原網站，請至原網頁瀏覽", author: host, themes: [], brand: "",
      article_title: x.article_title || "", alt_text: x.alt_text || "", description: x.desc || "", site_name: x.site_name || "",
      album_key: host, album_title: host, score: 50 - ((p.page || 1) - 1) * 2 - i * 0.1 + (Math.max(w || 0, h || 0) >= 2048 ? 20 : 0), date: "" };
  });
  return { items, api_calls: d.api_calls || 1, provider: d.name, hidden: d.hidden || {} };
}
const braveWeb = (p: any) => callFn("wp-agent", { action: "tool", name: "search_web", args: { q: p.q, country: p.country || "", lang: p.lang || "", count: 20 } });

const SAFE_STRICT_HIT = /內衣|内衣|睡衣|lingerie|underwear|\bbras?\b|ランジェリー|下着|란제리|속옷|lencería|ชุดชั้นใน/i;
// ── 多引擎聯合搜尋：先用免費圖庫，數量不足再由 Brave 補充 ──
function queryFor(theme: string, q: string, lang: string) {
  if (q) return q;
  return (THEME_TERMS[theme] || THEME_TERMS.fashion)[lang] || (THEME_TERMS[theme] || THEME_TERMS.fashion).en;
}
const normImg = (u: string) => u.toLowerCase().replace(/^https?:\/\//, "").replace(/[?#].*$/, "");
async function union(p: any) {
  const t0 = Date.now();
  const theme = THEME_TERMS[p.theme] ? p.theme : "custom";
  const q = String(p.q || "").trim().slice(0, 200);
  const target = Math.min(500, Math.max(10, Number(p.target) || 200));
  const minEdge = Number(p.min_edge || 0);
  const orient = p.orientation === "portrait" || p.orientation === "landscape" ? p.orientation : "";
  const requested = String(p.lang || "");
  const lang = /^(zh-hant|zh-hans|en|ja|ko|th|fr|de|es|pt)$/.test(requested) ? requested : REGION_LANG[p.region] || "en";
  const stockLang = lang.startsWith("zh-") ? "zh" : lang;
  const firstPage = Math.floor(Math.min(10, Math.max(1, Number(p.page) || 1)));
  const picked: string[] = Array.isArray(p.engines) && p.engines.length ? p.engines : ["unsplash", "pixabay", "openverse", "commons", "internet_archive", "google_images", "brave_images"];
  const braveCalls = p.mode === "free" ? 0 : Math.min(5, Math.max(0, Number(p.brave_calls ?? 1)));
  const { data: rows } = await db().from("wp_engines").select("key,name,enabled").in("key", ["unsplash", "pixabay", "openverse", "commons", "internet_archive", "brave_images"]);
  const name = Object.fromEntries((rows || []).map((r: any) => [r.key, r.name]));
  const enabled = new Set((rows || []).filter((r: any) => r.enabled).map((r: any) => r.key));
  const per: Record<string, any> = {};
  const stat = (k: string) => per[k] ||= { name: name[k] || k, calls: 0, ok: 0, errors: 0, ms: 0, raw: 0, kept: 0, valid: 0, hires: 0, status: "used", note: "" };
  const all: Item[] = [];
  const hidden: Record<string, number> = {};
  const addHidden = (h: Record<string, number> = {}) => { for (const [k, v] of Object.entries(h)) hidden[k] = (hidden[k] || 0) + (v as number); };
  const jobs: Promise<void>[] = [];
  const run = (k: string, fn: () => Promise<any>, collect: (d: any) => Item[]) => jobs.push((async () => {
    const s = stat(k); const t1 = Date.now();
    try { const d = await fn(); const its = collect(d); s.calls += d.api_calls ?? 1; s.ok++; s.raw += its.length; all.push(...its); addHidden(d.hidden); if (d.cached) s.note = "使用 24 小時快取"; }
    catch (e) { s.errors++; s.status = (e as ApiErr).kind === "no_key" ? "not_configured" : (e as ApiErr).kind === "disabled" ? "disabled" : "failed"; s.note = (e as Error).message; }
    s.ms += Date.now() - t1;
  })());
  const uOrient = orient === "portrait" ? "portrait" : orient === "landscape" ? "landscape" : "";
  const pOrient = orient === "portrait" ? "vertical" : orient === "landscape" ? "horizontal" : "";
  if (picked.includes("unsplash") && enabled.has("unsplash")) {
    run("unsplash", () => unsplashPhotos({ q: queryFor(theme, q, "en"), orientation: uOrient, page: firstPage, lang: p.lang ? stockLang : undefined }), (d) => d.items);
  } else stat("unsplash").status = picked.includes("unsplash") ? "disabled" : "off_by_user";
  if (picked.includes("pixabay") && enabled.has("pixabay")) {
    run("pixabay", () => pixabay({ q: queryFor(theme, q, stockLang), lang: stockLang, page: firstPage, orientation: pOrient, min_width: minEdge ? Math.min(minEdge, 1280) : 0, category: theme === "custom" ? "" : "fashion", per_page: 100 }), (d) => d.items);
  } else stat("pixabay").status = picked.includes("pixabay") ? "disabled" : "off_by_user";
  if (picked.includes("google_images")) {
    run("google_images", async () => { const d = await googleImages({ q: queryFor(theme, q, stockLang), lang, region: p.region || "global", page: firstPage }); stat("google_images").name = `Google 圖片（${d.provider}）`; return d; }, (d) => d.items);
  }
  const old = ["openverse", "commons", "internet_archive"].filter((k) => picked.includes(k) && enabled.has(k));
  if (old.length) jobs.push((async () => {
    const t1 = Date.now();
    try {
      const d = await freeEngineSearch(old, { theme: theme === "custom" ? "custom" : theme, q: q || queryFor(theme, "", "en"), region: p.region, target, min_edge: minEdge, seed: p.seed, page: firstPage, recent_years: p.recent_years });
      for (const [k, v] of Object.entries(d.per_engine || {})) if (old.includes(k)) per[k] = v;
      all.push(...(d.items || []));
      hidden.art = (hidden.art || 0) + (d.totals?.hidden_art || 0); hidden.nsfw = (hidden.nsfw || 0) + (d.totals?.hidden_nsfw || 0); hidden.minor = (hidden.minor || 0) + (d.totals?.hidden_minor_hint || 0);
    } catch (e) { for (const k of old) { const s = stat(k); s.status = "failed"; s.note = (e as Error).message; s.ms = Date.now() - t1; } }
  })());
  await Promise.all(jobs);
  // Google 圖片續頁：其他來源合計太少（例如 Brave 安全搜尋把內衣類關鍵字整批過濾）時，再多取最多 2 頁（每頁 10 張＝1 點）
  const gs = per.google_images;
  if (gs && gs.ok && !gs.errors && picked.includes("google_images")) {
    gs.pages = firstPage;
    const enough = Math.min(40, target);
    for (let page = firstPage + 1; page <= Math.min(5, firstPage + 2) && all.length < enough; page++) {
      const t1 = Date.now();
      try {
        const d = await googleImages({ q: queryFor(theme, q, stockLang), lang, region: p.region || "global", page });
        gs.calls += d.api_calls ?? 1; gs.ok++; gs.raw += d.items.length; all.push(...d.items); addHidden(d.hidden);
        gs.pages = page; gs.ms += Date.now() - t1;
        if (d.items.length < 8) break; // 已到最後一頁
      } catch { gs.ms += Date.now() - t1; break; } // 額度用完就停在已取得的結果，不影響本次搜尋
    }
  }

  // 去重：同引擎 ID ＋ 圖片網址正規化
  const seen = new Map<string, Item>();
  for (const x of all) {
    const k = x.key || normImg(x.image_url);
    const n = normImg(x.image_url || x.thumb_url);
    const ex = seen.get(k) || seen.get(n);
    if (!ex) { seen.set(k, x); seen.set(n, x); continue; }
    if (edgeOf(x) > edgeOf(ex)) { seen.set(k, x); seen.set(n, x); }
  }
  // 非圖庫來源（Commons／Openverse／Archive／Brave）再套一次偷拍與未成年過濾；圖庫照片多為有模特兒授權的商業拍攝
  let uniq = [...new Set(seen.values())].filter((x) => {
    const t = `${x.title} ${x.page_url}`;
    const w = MINOR.test(t) ? "minor" : x.source_kind !== "stock" && CANDID.test(t) ? "candid" : "";
    if (w) { hidden[w] = (hidden[w] || 0) + 1; return false; }
    return true;
  });
  const pass = (x: Item) => (!minEdge || edgeOf(x) >= minEdge || !x.size_known) && (!orient || !x.width || !x.height || (orient === "portrait" ? x.height >= x.width : x.width >= x.height));
  const filteredBySize = uniq.filter((x) => !pass(x)).length;
  uniq = uniq.filter(pass);
  // Brave 補充：免費圖庫數量不足時才使用
  let braveUsed = 0;
  if (uniq.length < target && braveCalls > 0 && picked.includes("brave_images") && enabled.has("brave_images")) {
    const t1 = Date.now();
    try {
      const d = await braveImages({ theme: theme === "custom" ? "custom" : theme, q, region: p.region, target: target - uniq.length, max_calls: braveCalls, min_edge: minEdge, seed: p.seed, exclude_seen: p.exclude_seen, lang: p.lang, orientation: orient });
      per.brave_images = { ...(d.per_engine?.brave_images || {}), name: name.brave_images || "Brave", note: "免費圖庫數量不足，由 Brave 補充" };
      // Brave 圖片 API 的安全搜尋只有 off／strict；本站固定 strict，內衣類關鍵字常被整批過濾（回應成功但 0 張）
      if (per.brave_images.ok && !per.brave_images.raw && SAFE_STRICT_HIT.test(q || queryFor(theme, "", lang)))
        per.brave_images.hint = `Brave 安全搜尋（嚴格）會過濾內衣類關鍵字，這次 0 張${picked.includes("google_images") ? "；改由 Google 圖片補充" : "；請勾選 Google 圖片"}`;
      braveUsed = d.totals?.api_calls || 0;
      const have = new Set(uniq.map((x) => normImg(x.image_url)));
      for (const x of d.items || []) if (!have.has(normImg(x.image_url))) uniq.push(x);
    } catch (e) { per.brave_images = { name: "Brave", status: "failed", note: (e as Error).message, calls: 0, valid: 0, ms: Date.now() - t1 }; }
  } else if (picked.includes("brave_images")) per.brave_images = { name: name.brave_images || "Brave", status: "not_used", note: uniq.length >= target ? "免費圖庫已足夠，未使用 Brave" : "未啟用 Brave 補充", calls: 0, valid: 0, ms: 0 };
  // 高畫質優先，再依來源輪流排列，避免單一圖庫洗版
  const sorted = uniq.sort((a, b) => (edgeOf(b) >= 2048 ? 1 : 0) - (edgeOf(a) >= 2048 ? 1 : 0) || b.score - a.score);
  const byEngine = new Map<string, Item[]>();
  for (const x of sorted) { if (!byEngine.has(x.engine)) byEngine.set(x.engine, []); byEngine.get(x.engine)!.push(x); }
  const out: Item[] = [];
  while (out.length < target && byEngine.size) for (const [k, l] of byEngine) { out.push(...l.splice(0, 2)); if (!l.length) byEngine.delete(k); if (out.length >= target) break; }
  out.length = Math.min(out.length, target);
  for (const [k, s] of Object.entries(per)) if (s && typeof s === "object") { const mine = out.filter((x) => x.engine === k); s.valid = mine.length; s.hires = mine.filter((x) => edgeOf(x) >= 2048).length; }
  const apiCalls = Object.values(per).reduce((a: number, s: any) => a + (s?.calls || 0), 0);
  const totals = {
    api_calls: apiCalls, max_calls: apiCalls, target, candidates: all.length, deduped: uniq.length, shown: out.length, filtered_by_size: filteredBySize,
    hires_1080: out.filter((x) => edgeOf(x) >= 1920).length, hires_2048: out.filter((x) => edgeOf(x) >= 2048).length, hires_3840: out.filter((x) => edgeOf(x) >= 3840).length,
    size_unknown: out.filter((x) => !x.size_known).length, inline: out.filter((x) => x.display).length, link_only: out.filter((x) => !x.display).length,
    hidden_nsfw: hidden.nsfw || 0, hidden_minor_hint: hidden.minor || 0, hidden_art: hidden.art || 0, hidden_candid: hidden.candid || 0, hidden_seen: 0, hidden_old: 0, years_used: 0, max_years: 0, recent_years: 0,
    brave_calls: braveUsed, brave_cost_usd_est: Math.round(braveUsed * 0.005 * 1000) / 1000, elapsed_ms: Date.now() - t0,
    photographers: new Set(out.map((x) => x.album_key).filter(Boolean)).size,
  };
  await db().from("wp_search_runs").insert({ label: `聯合搜尋：${q || theme}`, params: { ...p, engines: picked }, status: "done", finished_at: new Date().toISOString(), elapsed_ms: totals.elapsed_ms,
    totals, per_engine: per, queries: [queryFor(theme, q, "en"), queryFor(theme, q, lang)], errors: Object.entries(per).filter(([, s]: any) => s?.status === "failed").map(([k, s]: any) => ({ engine: k, message: s.note })) });
  return { seed: p.seed || "", mode: p.mode || "union", mode_label: p.mode === "free" ? "免費圖庫搜尋" : "聯合搜尋（免費圖庫優先＋Brave 補充）", items: out, totals, per_engine: per,
    note: "Unsplash 圖片由官方網址直接顯示並標示攝影師；Pixabay 搜尋結果暫時顯示（快取 24 小時），長期收錄只保留原頁連結；其他來源依各自授權。" };
}

// ── API 設定中心 ──
const ENGINE_KEYS = ["unsplash", "pixabay", "openverse", "commons", "internet_archive", "brave_images", "pexels"];
async function engines() {
  const { data: rows } = await db().from("wp_engines").select("key,name,enabled,needs_key,free_quota,inline_preview,config,calls_total,calls_ok,last_error,last_ok_at,notes,long_edge_sum,long_edge_n").in("key", ENGINE_KEYS).order("sort");
  const { data: priv } = await db().from("wp_private").select("key").in("key", ["unsplash_key", "pixabay_key", "pexels_key", "brave_key"]);
  const has = new Set((priv || []).map((x: any) => x.key));
  const out = [];
  for (const r of rows || []) {
    const keyName = r.key === "brave_images" ? "brave_key" : KEY_NAME[r.key];
    const u = r.key === "brave_images" ? await braveCombined() : await usageOf(r.key);
    const c = r.config || {};
    out.push({ key: r.key, name: r.name, enabled: r.enabled, needs_key: r.needs_key, has_key: keyName ? has.has(keyName) : true, ready: !r.needs_key || (keyName ? has.has(keyName) : true),
      free_quota: r.free_quota, terms: r.notes, display: r.inline_preview, caps: { hourly: c.hourly_cap || 0, minute: c.minute_cap || 0, daily: c.daily_cap || 0, monthly: c.monthly_cap || 0 },
      usage: u, remaining: { daily: c.daily_cap ? Math.max(0, c.daily_cap - u.today) : null, monthly: c.monthly_cap ? Math.max(0, c.monthly_cap - u.month) : null, hourly: c.hourly_cap ? Math.max(0, c.hourly_cap - (u.hour || 0)) : null },
      success_rate: r.calls_total ? Math.round(r.calls_ok / r.calls_total * 100) : u.success_rate, avg_edge: r.long_edge_n ? Math.round(r.long_edge_sum / r.long_edge_n) : 0,
      last_error: r.last_error, last_ok_at: r.last_ok_at, reserved: r.key === "pexels" });
  }
  // Google 圖片（由 wp-gw 的 Serper／SerpApi 提供）
  const { data: g } = await db().from("wp_engines").select("key,enabled,config").in("key", ["serper", "serpapi"]);
  const { data: gk } = await db().from("wp_private").select("key").in("key", ["serper_key", "serpapi_key"]);
  const gkeys = new Set((gk || []).map((x: any) => x.key));
  const ready = (g || []).filter((r: any) => r.enabled && gkeys.has(`${r.key}_key`));
  const names = ready.map((r: any) => r.key === "serper" ? "Serper" : "SerpApi");
  out.splice(out.findIndex((x: any) => x.key === "brave_images"), 0, { key: "google_images", name: `Google 圖片${names.length ? `（${names.join("→")}）` : ""}`, enabled: true, needs_key: true,
    has_key: ready.length > 0, ready: ready.length > 0, free_quota: "Serper 一次性 2,500 次／SerpApi 每月 250 次", terms: "每次搜尋 1 次請求；額度由 API 設定中心管理，用完自動停止", display: "link",
    caps: { hourly: 0, minute: 0, daily: 0, monthly: 0 },
    usage: { today: 0, today_errors: 0, month: 0, month_errors: 0, hour: 0, minute: 0, success_rate: null },
    remaining: { daily: null, monthly: null, hourly: null }, success_rate: null, avg_edge: 0, last_error: null, last_ok_at: null, reserved: false });
  return out;
}
async function braveCombined() {
  const month = today().slice(0, 7);
  const { data } = await db().from("wp_api_usage").select("day,calls,errors").in("engine", ["brave_images", "brave_web", "brave_llm"]).gte("day", `${month}-01`);
  const r = data || [];
  const m = r.reduce((a: number, x: any) => a + x.calls, 0), me = r.reduce((a: number, x: any) => a + x.errors, 0);
  return { today: r.filter((x: any) => x.day === today()).reduce((a: number, x: any) => a + x.calls, 0), today_errors: 0, month: m, month_errors: me, hour: 0, minute: 0, success_rate: m ? Math.round((m - me) / m * 100) : null };
}
async function testEngine(k: string) {
  const t0 = Date.now();
  if (k === "unsplash") { const d = await unsplashPhotos({ q: "fashion portrait", per_page: 3 }); return { ok: true, ms: Date.now() - t0, message: `連線成功：取得 ${d.items.length} 張，總共 ${d.total} 筆；本小時剩餘 ${d.remaining} 次` }; }
  if (k === "pixabay") { const d = await pixabay({ q: "fashion model", per_page: 3, page: 1 }); return { ok: true, ms: Date.now() - t0, message: `連線成功：取得 ${d.items.length} 張，總共 ${d.total} 筆${d.cached ? "（快取）" : ""}` }; }
  if (["openverse", "commons", "internet_archive"].includes(k)) { const d = await freeEngineSearch([k], { theme: "fashion", q: "fashion model", target: 10 }); const s = d.per_engine?.[k] || {}; return { ok: s.status !== "failed", ms: Date.now() - t0, message: s.status === "failed" ? `失敗：${s.note || ""}` : `連線成功：有效 ${s.valid ?? d.items?.length ?? 0} 張` }; }
  if (k === "brave_images") { const d = await callFn("wp-search", { action: "brave_test" }); return { ok: true, ms: Date.now() - t0, message: d.message || "連線成功" }; }
  if (k === "pexels") return { ok: false, ms: 0, message: "Pexels 官方目前暫停新金鑰申請，此欄位為預留" };
  throw new ApiErr("args", "未知的引擎");
}

// ── 本機 AI 助手工具 ──
const s = (v: any, n = 200) => String(v ?? "").slice(0, n);
const TOOLS: Record<string, (a: any) => Promise<any>> = {
  search_unsplash: (a) => unsplashPhotos({ q: s(a.q), page: Number(a.page) || 1, orientation: s(a.orientation, 12), lang: s(a.lang, 4) }),
  search_unsplash_collections: (a) => unsplashCollections({ q: s(a.q), page: Number(a.page) || 1 }),
  unsplash_collection_photos: (a) => unsplashCollectionPhotos({ id: s(a.id, 40), page: Number(a.page) || 1 }),
  search_pixabay: (a) => pixabay({ q: s(a.q, 100), lang: s(a.lang, 4), page: Number(a.page) || 1, orientation: s(a.orientation, 12), min_width: Number(a.min_width) || 0, min_height: Number(a.min_height) || 0, category: s(a.category, 20) }),
  search_openverse: async (a) => { const d = await freeEngineSearch(["openverse"], { q: s(a.q), target: 60 }); return { items: d.items, api_calls: 0 }; },
  search_commons: async (a) => { const d = await freeEngineSearch(["commons"], { q: s(a.q), target: 60 }); return { items: d.items, api_calls: 0 }; },
  search_archive: async (a) => { const d = await freeEngineSearch(["internet_archive"], { q: s(a.q), target: 60 }); return { items: d.items, api_calls: 0 }; },
  search_brave_images: async (a) => { const d = await braveImages({ q: s(a.q), max_calls: 1, target: 100, region: s(a.region, 8) || "global" }); return { items: d.items, api_calls: d.totals?.api_calls || 1 }; },
  search_brave_web: async (a) => { const d = await braveWeb({ q: s(a.q, 380), country: s(a.country, 3), lang: s(a.lang, 8) }); if (!d.ok) throw new ApiErr(d.kind || "http", d.error); return d.data; },
  union_search: (a) => union({ ...a, q: s(a.q), target: Math.min(200, Number(a.target) || 100) }),
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await authorize(req))) return json({ error: "未授權" }, 401);
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case "engines": return json({ engines: await engines() });
      case "union": return json(await union(b));
      case "test": { try { return json(await testEngine(s(b.engine, 30))); } catch (e) { return json({ ok: false, message: (e as Error).message }); } }
      case "set_key": {
        const k = s(b.engine, 20);
        if (!KEY_NAME[k]) return json({ error: "此引擎不需要金鑰" }, 400);
        const v = s(b.key, 200).trim();
        if (!v) await db().from("wp_private").delete().eq("key", KEY_NAME[k]);
        else await db().from("wp_private").upsert({ key: KEY_NAME[k], value: v });
        return json({ ok: true, has_key: !!v });
      }
      case "toggle": {
        const k = s(b.engine, 20);
        if (!ENGINE_KEYS.includes(k) || k === "pexels") return json({ error: "無法切換此引擎" }, 400);
        await db().from("wp_engines").update({ enabled: !!b.enabled }).eq("key", k);
        return json({ ok: true });
      }
      case "set_caps": {
        const k = s(b.engine, 20);
        const { data: e } = await db().from("wp_engines").select("config").eq("key", k).single();
        const num = (x: any) => Math.max(0, Math.min(1000000, Number(x) || 0));
        const c = { ...(e?.config || {}) };
        for (const f of ["hourly_cap", "minute_cap", "daily_cap", "monthly_cap"]) if (b[f] !== undefined) c[f] = num(b[f]);
        await db().from("wp_engines").update({ config: c }).eq("key", k);
        return json({ ok: true });
      }
      case "tools": return json({ tools: Object.keys(TOOLS) });
      case "tool": {
        const fn = TOOLS[s(b.name, 40)];
        if (!fn) return json({ ok: false, error: "不存在的工具" }, 400);
        const t0 = Date.now();
        try { return json({ ok: true, tool: b.name, ms: Date.now() - t0, data: await fn(b.args || {}) }); }
        catch (e) { return json({ ok: false, tool: b.name, ms: Date.now() - t0, kind: (e as ApiErr).kind || "error", error: (e as Error).message.slice(0, 300) }); }
      }
      case "collections": return json(await unsplashCollections({ q: s(b.q), page: Number(b.page) || 1 }));
      case "collection_photos": return json(await unsplashCollectionPhotos({ id: s(b.id, 40), page: Number(b.page) || 1 }));
      default: return json({ error: "未知的操作" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message, kind: (e as ApiErr).kind || "error" }, 400);
  }
});
