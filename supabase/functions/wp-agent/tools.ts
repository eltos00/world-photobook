// V3.0 AI 探索代理人的後端工具：所有網路搜尋與網站檢查都在這裡由程式執行，AI 只負責規劃與選擇工具
// 規則：只用官方 API 與公開網頁；遵守 robots.txt；不繞過登入／付費／CAPTCHA；Brave 結果不永久保存；不做人臉辨識
import { db } from "./db.ts";
import { FetchError, safeFetch, validateUrl, UA } from "./net.ts";

// ── 共用過濾 ──
export const NSFW = /\b(nude|nudes|nudity|naked|topless|porn\w*|nsfw|xxx|hentai|onlyfans|fansly|leak(ed|s)?|voyeur\w*|upskirt|hidden ?cam\w*|spycam|creepshot|torrent|uncensored)\b|ヌード|全裸|盗撮|流出|無修正|누드|몰카|유출|偷拍|走光|裸體|裸照|色情|露點|外流|無碼/i;
export const MINOR = /\b(teens?|teenage\w*|preteens?|kids?|child\w*|schoolgirls?|school ?girls?|high ?school|junior idol|under ?1\d|minors?|juniors?|youth|u-?1\d)\b|女子高生|中学生|高校生|小学生|ジュニアアイドル|여고생|중학생|고등학생|미성년|中學生|高中生|國中生|未成年|國中|高中|國小|學生妹|少女/i;
export const ART = /\b(anime|manga|cosplay\w*|doujin\w*|hentai|vtubers?|figurines?|nendoroid|cartoons?|comics?|illustrations?|fan ?art|chibi|otaku|animation|animated)\b|コスプレ|アニメ|漫画|マンガ|同人|イラスト|フィギュア|二次元|코스프레|애니|만화|동인|일러스트|動漫|動畫|漫畫|角色扮演|插畫|手辦|cos服/i;
const SOCIAL = /(^|\.)(instagram\.com|facebook\.com|fb\.com|threads\.net|x\.com|twitter\.com|pinterest\.[a-z.]+|tiktok\.com|youtube\.com|youtu\.be|reddit\.com|weibo\.com|xiaohongshu\.com)$/i;
const PAID_DOMAIN = /(^|\.)(onlyfans\.com|fansly\.com|patreon\.com|fantia\.jp|dmm\.co\.jp|dmm\.com|fanza\.|amazon\.[a-z.]+|rakuten\.co\.jp|cmoa\.jp|ebookjapan\.yahoo\.co\.jp|bookwalker\.jp|booth\.pm|kindle)/i;
// 未經授權的轉載整理站（まとめ／画像まとめ等）不是原始來源，預設排除；圖庫網站保留但排序較後
export const REPOST = /まとめ|matome|画像集め|無料で見れる|エロ|画像掲示板|転載|おっぱい|壁紙|wallpaper|av女優|グラドル画像|미녀 사진 모음|움짤|寫真合集|美女圖集|福利|宅男|正妹圖|beauty ?pics? ?collection/i;
const REPOST_HOST = /(gravia\.site|idle-girl\.com|mizugazo\.com|gravureidol-imagecollection\.com|idol-galarry\.com|blogmura\.com|everia\.club|kingcosplay|buondua|xasiat|hotgirl\.asia|nudecosplay|bestgirlsexy|sexy-?girls?|cutecuteg|asiantolick)/i;
const STOCK = /(^|\.)(gettyimages\.[a-z.]+|istockphoto\.com|shutterstock\.com|adobe\.com|stock\.adobe\.com|pixta\.jp|photo-ac\.com|freepik\.com|pixabay\.com|pexels\.com|unsplash\.com|123rf\.com|dreamstime\.com|depositphotos\.com|alamy\.com|vcg\.com|699pic\.com|pixnio\.com|amanaimages\.com|aflo\.com)$/i;
export const sourceType = (host: string, text: string) => REPOST_HOST.test(host) || REPOST.test(text) ? "repost" : STOCK.test(host) ? "stock" : SOCIAL.test(host) ? "social" : PAID_DOMAIN.test(host) ? "paid" : "web";
export const bad = (s: string) => NSFW.test(s) ? "nsfw" : MINOR.test(s) ? "minor" : ART.test(s) ? "art" : "";
export const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

// ── Brave 額度：網頁、圖片、LLM Context 共用同一組每日／每月上限 ──
const BRAVE_ENGINES = ["brave_images", "brave_web", "brave_llm"];
const today = () => new Date().toISOString().slice(0, 10);
export async function braveUsage() {
  const month = today().slice(0, 7);
  const { data } = await db().from("wp_api_usage").select("*").in("engine", BRAVE_ENGINES).gte("day", `${month}-01`);
  const { data: e } = await db().from("wp_engines").select("enabled,config").eq("key", "brave_images").single();
  const rows = data || [];
  const sum = (f: (r: any) => boolean) => rows.filter(f).reduce((a: number, r: any) => a + r.calls, 0);
  const by = Object.fromEntries(BRAVE_ENGINES.map((k) => [k, sum((r) => r.engine === k)]));
  return { enabled: !!e?.enabled, daily_cap: Number(e?.config?.daily_cap ?? 100), monthly_cap: Number(e?.config?.monthly_cap ?? 500),
    today: sum((r) => r.day === today()), month: sum(() => true), by_engine: by };
}
async function bump(engine: string, calls: number, results: number, errors: number) {
  const d = today();
  const { data } = await db().from("wp_api_usage").select("*").eq("day", d).eq("engine", engine).maybeSingle();
  if (data) await db().from("wp_api_usage").update({ calls: data.calls + calls, results: data.results + results, errors: data.errors + errors }).eq("day", d).eq("engine", engine);
  else await db().from("wp_api_usage").insert({ day: d, engine, calls, results, errors });
}
async function braveKey() {
  const { data } = await db().from("wp_private").select("value").eq("key", "brave_key").maybeSingle();
  return data?.value || "";
}
const BRAVE_ERR: Record<number, string> = { 401: "Brave 金鑰無效", 402: "Brave 額度已用完", 403: "此金鑰方案沒有這個 API 的權限", 422: "搜尋參數不被接受", 429: "Brave 請求太頻繁" };
async function brave(path: string, engine: string, params: Record<string, string>) {
  const key = await braveKey();
  if (!key) throw new FetchError("no_key", "尚未設定 Brave Search API 金鑰");
  const u = await braveUsage();
  if (!u.enabled) throw new FetchError("disabled", "Brave 已在 API 管理中心停用");
  if (u.today >= u.daily_cap) throw new FetchError("cap", `已達 Brave 本日上限 ${u.daily_cap} 次（網頁＋圖片＋LLM 合計）`);
  if (u.month >= u.monthly_cap) throw new FetchError("cap", `已達 Brave 本月上限 ${u.monthly_cap} 次（網頁＋圖片＋LLM 合計）`);
  const r = await fetch(`https://api.search.brave.com/res/v1/${path}?${new URLSearchParams(params)}`, {
    headers: { Accept: "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": key, "User-Agent": UA } });
  const body = await r.text();
  if (!r.ok) {
    await bump(engine, 1, 0, 1);
    let detail = ""; try { const j = JSON.parse(body); detail = j?.error?.detail || ""; } catch { /* 非 JSON */ }
    throw new FetchError(r.status === 401 || r.status === 403 ? "denied" : "http", `${BRAVE_ERR[r.status] || "Brave 回應錯誤 " + r.status}${detail ? "（" + detail + "）" : ""}`);
  }
  const j = JSON.parse(body);
  return { j, done: (n: number) => bump(engine, 1, n, 0) };
}

// ── 1. search_web：Brave 網頁搜尋（回傳完整攝影專輯所在的網頁，不只圖片）──
export async function searchWeb(a: { q: string; country?: string; lang?: string; count?: number; offset?: number }) {
  const p: Record<string, string> = { q: a.q.slice(0, 380), count: String(Math.min(20, Math.max(1, a.count || 20))), safesearch: "moderate", text_decorations: "0" };
  if (a.country) p.country = a.country;
  if (a.lang) p.search_lang = a.lang;
  if (a.offset) p.offset = String(Math.min(9, a.offset));
  const { j, done } = await brave("web/search", "brave_web", p);
  const raw = j.web?.results || [];
  await done(raw.length);
  const hidden: Record<string, number> = {};
  const results = [];
  for (const x of raw) {
    const url = String(x.url || ""), title = String(x.title || "").replace(/<[^>]+>/g, ""), desc = String(x.description || "").replace(/<[^>]+>/g, "");
    const why = bad(`${title} ${desc} ${url}`);
    if (why) { hidden[why] = (hidden[why] || 0) + 1; continue; }
    const host = hostOf(url);
    const type = sourceType(host, `${title} ${desc}`);
    if (type === "repost") { hidden.repost = (hidden.repost || 0) + 1; continue; }
    results.push({ url, title, desc: desc.slice(0, 300), host, age: x.age || x.page_age || "", lang: x.language || "", thumb: x.thumbnail?.src || "", type });
  }
  return { results, raw: raw.length, hidden, api_calls: 1 };
}

// ── 2. search_images：Brave 圖片搜尋（只顯示來源縮圖，原圖到原站）──
export async function searchImages(a: { q: string; country?: string; lang?: string; count?: number }) {
  const p: Record<string, string> = { q: a.q.slice(0, 380), count: String(Math.min(200, Math.max(1, a.count || 100))), safesearch: "strict" };
  if (a.country) p.country = a.country;
  if (a.lang) p.search_lang = a.lang;
  const { j, done } = await brave("images/search", "brave_images", p);
  const raw = j.results || [];
  await done(raw.length);
  const hidden: Record<string, number> = {};
  const items = [];
  for (const x of raw) {
    const page = String(x.url || ""), img = String(x.properties?.url || ""), title = String(x.title || "");
    const why = bad(`${title} ${page} ${img}`);
    if (why) { hidden[why] = (hidden[why] || 0) + 1; continue; }
    if (!x.thumbnail?.src) continue;
    items.push({ page_url: page, image_url: img, thumb: x.thumbnail.src, title, host: hostOf(page), width: x.properties?.width || null, height: x.properties?.height || null });
  }
  return { items, raw: raw.length, hidden, api_calls: 1 };
}

// ── 3. get_web_context：Brave LLM Context（預先擷取的網頁文字片段，給 AI 判讀用）──
export async function webContext(a: { q: string; country?: string; lang?: string; urls?: number }) {
  const p: Record<string, string> = { q: a.q.slice(0, 380), count: "10", maximum_number_of_urls: String(Math.min(10, a.urls || 5)),
    maximum_number_of_tokens: "4096", maximum_number_of_snippets_per_url: "6" };
  if (a.country) p.country = a.country;
  if (a.lang) p.search_lang = a.lang;
  const { j, done } = await brave("llm/context", "brave_llm", p);
  const g = (j.grounding?.generic || []).filter((x: any) => !bad(`${x.title} ${x.url}`));
  await done(g.length);
  return { sources: g.map((x: any) => ({ url: x.url, title: x.title, host: hostOf(x.url), snippets: (x.snippets || []).map((s: string) => String(s).slice(0, 400)).slice(0, 6) })), api_calls: 1 };
}

// ── 4. search_flickr：既有 Flickr 官方 API ──
export async function searchFlickr(a: { q: string; count?: number }) {
  const { data } = await db().from("wp_private").select("value").eq("key", "flickr_key").maybeSingle();
  if (!data?.value) throw new FetchError("no_key", "尚未設定 Flickr API 金鑰（設定頁）");
  const r = await safeFetch("https://api.flickr.com/services/rest/", { robots: false, retries: 1, params: { method: "flickr.photos.search", api_key: data.value, format: "json", nojsoncallback: "1",
    text: `${a.q} -cosplay -anime`, per_page: String(Math.min(100, a.count || 50)), media: "photos", content_type: "1", safe_search: "1", sort: "relevance",
    extras: "url_z,url_b,url_h,url_k,url_o,license,owner_name,date_taken" } });
  const j = r.json();
  if (j.stat !== "ok") throw new FetchError("http", `Flickr：${j.message || j.code}`);
  const items = (j.photos?.photo || []).filter((p: any) => !bad(p.title || "")).map((p: any) => {
    const s = ["o", "k", "h", "b", "z"].find((k) => p[`url_${k}`]);
    return { page_url: `https://www.flickr.com/photos/${p.owner}/${p.id}`, image_url: s ? p[`url_${s}`] : "", thumb: p.url_z || "", title: p.title || "", host: "flickr.com",
      width: s ? Number(p[`width_${s}`]) : null, height: s ? Number(p[`height_${s}`]) : null, license: String(p.license), author: p.ownername || "" };
  });
  await bump("flickr", 1, items.length, 0);
  return { items, api_calls: 0 };
}

// ── 5/6. inspect_source / inspect_album：實際打開公開網頁，判定免費程度與相簿結構 ──
const LOGIN_RE = /(log ?in|sign ?in|sign ?up|register|create an account) (to|for) (view|see|access|continue|unlock)|members?[- ]only|ログインして(ご覧|閲覧|続き)|会員(限定|登録が必要)|로그인 후|회원 전용|登入後(觀看|瀏覽|閱讀)|會員(限定|專屬)|需要登入|請先登入/i;
const PAID_RE = /(subscribe (to|for) (read|view|unlock|continue|access)|unlock (the )?(full|all|gallery|photos)|premium (members?|content|gallery)|paywall|有料会員|続きを読むには|購入すると(全て|すべて)|유료 회원|구독하고|결제 후 (보기|열람)|付費(會員|解鎖|觀看)|訂閱後|解鎖完整|購買後(觀看|閱讀))/i;
const SALE_RE = /(写真集|寫真集|화보집|photo ?book|digital photobook|電子写真集).{0,60}(購入|販売|価格|税込|円|¥|￥|buy|price|\$|購買|售價|定價|원|결제)|(購入|buy now|購買|구매).{0,30}(写真集|寫真集|화보집|photo ?book)/i;
const PREVIEW_RE = /(free preview|sample (pages|images)|試し読み|立ち読み|サンプル(画像|ページ)|無料試閲|試閱|試看|免費試讀|미리보기|맛보기)/i;
const NOT_CONTENT = /(?:^|[\/_.-])(submenu|menu|nav|header|footer|megamenu|payment|logo|icons?|sprite|favicon|avatar|badge|button|placeholder|spinner|loading|pixel|blank|spacer|1x1|emoji|flags?|arrow|social|share|qr|ads?|banner)(?=[\/_.-]|$)|doubleclick|googlesyndication|gravatar|\.svg($|\?)|\.gif($|\?)/i;
const KIND_RULES: [RegExp, string][] = [
  [/lookbook|ルックブック|룩북/i, "品牌 Lookbook"], [/campaign|collection|コレクション|컬렉션|系列|新品|swimwear 20\d\d|resort 20\d\d/i, "品牌攝影系列"],
  [/portfolio|作品集|ポートフォリオ|포트폴리오|photographer|写真家|攝影師|사진작가/i, "攝影師作品集"],
  [/vogue|elle|harper|gq|magazine|雑誌|雜誌|잡지|editorial|特集|專題|화보/i, "雜誌攝影專題"],
  [/event|show|fashion week|swim ?week|撮影会|イベント|活動|展|쇼|행사|runway|コレクション/i, "攝影活動相簿"],
  [/gallery|album|ギャラリー|フォト|写真|相簿|相片|圖集|갤러리|사진|ensaio|galeria/i, "公開攝影相簿"],
];
export const FREE_LABEL: Record<string, string> = { A: "完整免費公開瀏覽", B: "部分免費公開瀏覽", C: "免費試閱", D: "需要免費註冊或登入", E: "需要付費", F: "來源失效或尚未確認" };

function absUrl(u: string, base: string) { try { return new URL(u.replace(/&amp;/g, "&"), base).href; } catch { return ""; } }
function attr(tag: string, name: string) { return new RegExp(`\\s${name}=["']([^"']+)["']`, "i").exec(tag)?.[1] || ""; }
function bestFromSrcset(ss: string, base: string) {
  let best = "", bw = 0;
  for (const part of ss.split(",")) {
    const [u, d] = part.trim().split(/\s+/);
    const w = Number((d || "").replace(/[wx]$/, "")) * (/x$/.test(d || "") ? 1000 : 1) || 1;
    if (w >= bw) { bw = w; best = absUrl(u, base); }
  }
  return { url: best, w: bw > 10 ? bw : 0 };
}
export function extractImages(html: string, base: string) {
  const out = new Map<string, { url: string; w: number; h: number; alt: string }>();
  const push = (u: string, w = 0, h = 0, alt = "") => {
    if (!u || !/^https?:/.test(u) || NOT_CONTENT.test(u) || out.size >= 300) return;
    if ((w && w < 200) || (h && h < 200)) return;
    const key = u.replace(/[?#].*$/, "").replace(/[-_](\d{2,4}x\d{2,4}|w\d{2,4}|thumb|small|medium)(?=\.\w+$)/i, "");
    const prev = out.get(key);
    if (!prev || w > prev.w) out.set(key, { url: u, w, h, alt: alt.slice(0, 120) });
  };
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const t = m[0];
    const ss = attr(t, "srcset") || attr(t, "data-srcset");
    const big = ss ? bestFromSrcset(ss, base) : { url: "", w: 0 };
    const src = absUrl(attr(t, "data-original") || attr(t, "data-large") || attr(t, "data-src") || attr(t, "data-lazy-src") || attr(t, "src"), base);
    push(big.url || src, big.w || Number(attr(t, "width")) || 0, Number(attr(t, "height")) || 0, attr(t, "alt"));
  }
  for (const m of html.matchAll(/<a\b[^>]+href=["']([^"']+\.(?:jpe?g|png|webp))(?:\?[^"']*)?["']/gi)) push(absUrl(m[1], base));
  for (const m of html.matchAll(/<meta[^>]+property=["']og:image(?::url)?["'][^>]*content=["']([^"']+)["']/gi)) push(absUrl(m[1], base));
  return [...out.values()];
}
const meta = (html: string, re: RegExp) => (re.exec(html)?.[1] || "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();

export async function inspectSource(a: { url: string; deep?: boolean }) {
  const t0 = Date.now();
  const url = String(a.url || "");
  const host = hostOf(url);
  const base = { url, host, ms: 0 };
  if (!host) return { ...base, level: "F", label: FREE_LABEL.F, evidence: ["網址格式不正確"] };
  if (SOCIAL.test(host)) return { ...base, level: "F", label: FREE_LABEL.F, kind: "社群平台", evidence: ["社群平台不提供公開抓取，只能到原站觀看（不會嘗試登入或繞過）"], social: true };
  let r;
  try { r = await safeFetch(url, { retries: 0, timeoutMs: 15000, maxBytes: 5 * 1024 * 1024, minIntervalMs: 1200 }); }
  catch (e) {
    const fe = e as FetchError;
    const why = fe.kind === "robots" ? "robots.txt 不允許程式讀取此頁（已遵守，未讀取）" : fe.kind === "denied" ? "網站回應 403 拒絕程式存取（不會嘗試繞過）"
      : fe.kind === "login" ? "需要登入才能讀取" : fe.message;
    return { ...base, ms: Date.now() - t0, level: fe.kind === "login" ? "D" : "F", label: FREE_LABEL[fe.kind === "login" ? "D" : "F"], evidence: [why], blocked: fe.kind };
  }
  const ct = r.headers.get("content-type") || "";
  if (!/html|xml/i.test(ct)) return { ...base, ms: Date.now() - t0, level: "F", label: FREE_LABEL.F, evidence: [`不是網頁（${ct || "未知格式"}）`] };
  const html = r.text();
  const title = meta(html, /<title[^>]*>([^<]{1,300})/i) || meta(html, /property=["']og:title["'][^>]*content=["']([^"']+)/i);
  const desc = meta(html, /name=["']description["'][^>]*content=["']([^"']+)/i) || meta(html, /property=["']og:description["'][^>]*content=["']([^"']+)/i);
  const lang = (/<html[^>]+lang=["']?([a-zA-Z-]+)/i.exec(html)?.[1] || "").toLowerCase();
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200000);
  const why = bad(`${title} ${desc} ${r.url}`) || (sourceType(host, `${title} ${desc}`) === "repost" ? "repost" : "");
  if (why) return { ...base, final_url: r.url, title, ms: Date.now() - t0, excluded: why, level: "F", label: "已排除", evidence: [why === "repost" ? "疑似未經授權的轉載整理站（非原始來源），已排除" : why === "minor" ? "疑似未成年內容，已排除" : why === "art" ? "動漫／插畫／cosplay，已排除" : "裸露、偷拍或外流相關，已排除"] };
  const imgs = extractImages(html, r.url);
  const n = imgs.length;
  const captcha = /g-recaptcha|hcaptcha|cf-turnstile|challenge-platform|cf-chl/i.test(html.slice(0, 300000));
  const password = /<input[^>]+type=["']?password/i.test(html);
  const loginHit = LOGIN_RE.exec(text)?.[0] || "";
  const paidHit = PAID_RE.exec(text)?.[0] || "";
  const saleHit = SALE_RE.exec(`${title} ${text.slice(0, 40000)}`)?.[0] || "";
  const previewHit = PREVIEW_RE.exec(text)?.[0] || "";
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join(" ");
  const ldGallery = /"@type"\s*:\s*"(ImageGallery|ImageObject|CollectionPage)"/i.test(ld);
  const ldPaid = /"isAccessibleForFree"\s*:\s*(false|"False")/i.test(ld);
  const ldFree = /"isAccessibleForFree"\s*:\s*(true|"True")/i.test(ld);
  const ev: string[] = [];
  let level = "F";
  if (captcha) { level = "F"; ev.push("頁面要求人機驗證（CAPTCHA），不會嘗試繞過"); }
  else if (PAID_DOMAIN.test(host) || ldPaid || paidHit || saleHit) {
    level = previewHit ? "C" : "E";
    if (PAID_DOMAIN.test(host)) ev.push(`${host} 為付費內容／電子書販售平台`);
    if (ldPaid) ev.push("網頁結構化資料標示 isAccessibleForFree = false");
    if (paidHit) ev.push(`頁面出現付費限制字樣：「${paidHit.slice(0, 40)}」`);
    if (saleHit) ev.push(`頁面是寫真集販售頁：「${saleHit.slice(0, 40)}」`);
    if (previewHit) ev.push(`提供試閱：「${previewHit.slice(0, 30)}」`);
  } else if ((password || loginHit) && n < 6) {
    level = "D"; ev.push(password ? "頁面主要內容是登入表單" : `頁面要求登入：「${loginHit.slice(0, 40)}」`);
  } else if (n >= 12) {
    level = "A"; ev.push(`頁面直接載入 ${n} 張內容圖片`, "未偵測到登入、付費或試閱限制字樣");
    if (ldFree) ev.push("結構化資料標示 isAccessibleForFree = true");
  } else if (n >= 4) {
    level = "B"; ev.push(`頁面只公開 ${n} 張圖片，可能是部分內容或需翻頁`);
  } else {
    level = "F"; ev.push(n ? `頁面只找到 ${n} 張圖片（可能由 JavaScript 載入），無法確認完整度` : "頁面原始碼沒有圖片（可能由 JavaScript 載入），無法確認");
  }
  if (ldGallery) ev.push("結構化資料標示為圖片相簿（ImageGallery）");
  if (STOCK.test(host) && level === "A") level = "B";
  const all = `${title} ${desc} ${r.url}`;
  const kind = STOCK.test(host) ? "圖庫網站（預覽含浮水印）" : KIND_RULES.find(([re]) => re.test(all))?.[1] || (n >= 12 ? "公開攝影相簿" : "網頁");
  if (STOCK.test(host)) ev.push("圖庫網站：可免費瀏覽預覽圖，高畫質原圖需購買授權");
  const rss = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /alternate/i.test(t) && /(rss|atom)\+xml/i.test(t)).map((t) => absUrl(attr(t, "href"), r!.url)).filter(Boolean).slice(0, 3);
  const nextPage = /rel=["']next["']|class=["'][^"']*(pagination|pager|next)[^"']*["']/i.test(html);
  return {
    ...base, final_url: r.url, ms: Date.now() - t0, title: title.slice(0, 200), desc: desc.slice(0, 300), lang, kind, level, label: FREE_LABEL[level], evidence: ev,
    images: n, sample: imgs.sort((x, y) => y.w - x.w).slice(0, a.deep ? 40 : 12).map((x) => ({ url: x.url, w: x.w || null, alt: x.alt })),
    og_image: meta(html, /property=["']og:image(?::url)?["'][^>]*content=["']([^"']+)/i), rss, paginated: nextPage, gallery_ld: ldGallery,
  };
}

// ── 7/8. detect_rss / detect_sitemap ──
export async function detectRss(a: { url: string }) {
  const site = new URL(a.url).origin;
  const found: string[] = [];
  try {
    const r = await safeFetch(site + "/", { retries: 0, timeoutMs: 12000, maxBytes: 3 * 1024 * 1024 });
    for (const m of r.text().matchAll(/<link\b[^>]*>/gi)) if (/alternate/i.test(m[0]) && /(rss|atom)\+xml/i.test(m[0])) { const h = absUrl(attr(m[0], "href"), r.url); if (h) found.push(h); }
  } catch { /* 首頁無法讀取 */ }
  if (!found.length) {
    for (const p of ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml"]) {
      try { const r = await safeFetch(site + p, { retries: 0, timeoutMs: 8000, maxBytes: 2 * 1024 * 1024 }); if (/^\s*(<\?xml[^>]*>\s*)?<(rss|feed|rdf:RDF)[\s>]/i.test(r.text().slice(0, 2000))) { found.push(r.url); break; } } catch { /* 下一個 */ }
    }
  }
  return { site, feeds: [...new Set(found)].slice(0, 4) };
}
export async function detectSitemap(a: { url: string }) {
  const site = new URL(a.url).origin;
  let sitemaps: string[] = [], robots = "none";
  try {
    const r = await safeFetch(site + "/robots.txt", { robots: false, retries: 0, timeoutMs: 8000, maxBytes: 512 * 1024 });
    robots = "found";
    sitemaps = [...r.text().matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).slice(0, 10);
  } catch { /* 沒有 robots.txt */ }
  return { site, robots, sitemaps, image_sitemap: sitemaps.some((s) => /image/i.test(s)) };
}

// ── 9. check_image_quality：只讀取圖片檔頭（最多 64KB）取得解析度，不保存圖片 ──
function dims(b: Uint8Array): { w: number; h: number; fmt: string } | null {
  if (b[0] === 0x89 && b[1] === 0x50) return { w: (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], h: (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23], fmt: "png" };
  if (b[0] === 0x47 && b[1] === 0x49) return { w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8), fmt: "gif" };
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45) {
    const c = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (c === "VP8 ") return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff, fmt: "webp" };
    if (c === "VP8L") { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1, fmt: "webp" }; }
    if (c === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)), fmt: "webp" };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], fmt: "jpg" };
      i += 2 + len;
    }
  }
  return null;
}
export async function checkImageQuality(a: { urls: string[] }) {
  const out = [];
  for (const raw of (a.urls || []).slice(0, 8)) {
    try {
      const u = await validateUrl(raw);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch(u.href, { headers: { "User-Agent": UA, Range: "bytes=0-65535", Accept: "image/*" }, signal: ctrl.signal, redirect: "follow" });
      if (!r.ok && r.status !== 206) { clearTimeout(timer); out.push({ url: raw, ok: false, error: `HTTP ${r.status}` }); continue; }
      const reader = r.body!.getReader();
      const chunks: Uint8Array[] = []; let got = 0;
      while (got < 65536) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; }
      try { await reader.cancel(); } catch { /* 已結束 */ }
      clearTimeout(timer);
      const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c.subarray(0, Math.min(c.length, got - o)), o); o += c.length; if (o >= got) break; }
      const d = dims(buf);
      out.push(d ? { url: raw, ok: true, ...d, edge: Math.max(d.w, d.h) } : { url: raw, ok: false, error: "無法讀取尺寸" });
    } catch (e) { out.push({ url: raw, ok: false, error: (e as Error).message.slice(0, 120) }); }
  }
  const ok = out.filter((x: any) => x.ok) as any[];
  const max = ok.length ? Math.max(...ok.map((x) => x.edge)) : 0;
  return { checked: out, max_edge: max, grade: max >= 3000 ? "4K 級" : max >= 2000 ? "高畫質" : max >= 1080 ? "一般高畫質" : max ? "一般畫質" : "解析度待確認" };
}

// ── 10. find_duplicates：依網址正規化（移除尺寸／縮圖後綴與追蹤參數）去重 ──
export function findDuplicates(a: { items: { url: string; w?: number }[] }) {
  const norm = (u: string) => u.replace(/[?#].*$/, "").replace(/[-_](\d{2,4}x\d{2,4}|w\d{2,4}|thumb|small|medium|large)(?=\.\w+$)/i, "").replace(/\/(thumb|thumbs|small|medium|resize\/\d+)\//i, "/").toLowerCase();
  const groups = new Map<string, any[]>();
  for (const it of a.items || []) { const k = norm(it.url); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(it); }
  const unique = [...groups.values()].map((g) => g.sort((x, y) => (y.w || 0) - (x.w || 0))[0]);
  return { unique, duplicates: (a.items || []).length - unique.length };
}

// ── 11. create_album：建立虛擬寫真集（只存連結與中繼資料，不下載圖片；系統整理標示）──
export async function createAlbum(a: { title: string; page_url: string; theme?: string; images: { url: string; w?: number; alt?: string }[]; note?: string; photo_ids?: number[] }) {
  if (a.photo_ids?.length) return await albumFromIds(a.title, a.theme || "", a.photo_ids, a.note || "");
  const imgs = findDuplicates({ items: (a.images || []).filter((x) => /^https?:/.test(x.url)).slice(0, 200) }).unique;
  if (!imgs.length) throw new Error("沒有可加入的圖片");
  const sensitive = /泳|比基尼|內衣|水着|ビキニ|ランジェリー|수영복|비키니|란제리|swim|bikini|lingerie|gravure|グラビア/i.test(`${a.title} ${a.theme || ""}`);
  const host = hostOf(a.page_url);
  const rows = imgs.map((x) => ({
    canonical_key: x.url.replace(/[?#].*$/, ""), image_url: x.url, thumb_url: "", preview_url: "", page_url: a.page_url, width: x.w || null, height: null, ratio: null,
    title: (a.title || host).slice(0, 300), description: (x.alt || "").slice(0, 600), photographer: "", published_at: "", license_name: "未授權／僅供原站觀看",
    display_allowed: false, download_allowed: false, categories: [], themes: a.theme ? [a.theme] : [], tags: [], country: "", fmt: "", status: "unlicensed",
    engine: "agent", grade: "C", search_query: "", person_id: null, person_confirmed: false, identity_basis: "", age_review: sensitive ? "pending" : "n/a",
    group_key: `site:${host}`, group_title: host,
  }));
  const { data: lic } = await db().from("wp_photo_licenses").select("id").eq("name", "未授權／僅供原站觀看").maybeSingle();
  for (const r of rows) (r as any).license_id = lic?.id ?? null;
  await db().from("wp_photos").upsert(rows, { onConflict: "canonical_key", ignoreDuplicates: true });
  const { data: ph } = await db().from("wp_photos").select("id,canonical_key").in("canonical_key", rows.map((r) => r.canonical_key));
  const ids = (ph || []).map((p: any) => p.id);
  const { data: alb, error } = await db().from("wp_virtual_albums").insert({ series_key: `agent:${host}:${Date.now()}`, title: (a.title || host).slice(0, 120), theme: a.theme || "",
    mode: "fixed", target_count: ids.length, cover_photo_id: ids[0] ?? null, description: `由 AI 探索助手依「${host}」公開頁面系統整理（非官方寫真集）。${a.note || ""}`.slice(0, 500) }).select("id").single();
  if (error) throw new Error(error.message);
  await db().from("wp_virtual_album_items").insert(ids.map((id: number, i: number) => ({ album_id: alb.id, photo_id: id, position: i + 1 })));
  return { album_id: alb.id, photos: ids.length, pending_age_review: sensitive, note: sensitive ? "泳裝／內衣類照片需先在「檢查」頁確認為成年專業攝影後才會顯示" : "" };
}

async function albumFromIds(title: string, theme: string, photoIds: number[], note: string) {
  const ids = [...new Set(photoIds)].slice(0, 500);
  const { data: alb, error } = await db().from("wp_virtual_albums").insert({ series_key: `agent:lib:${Date.now()}`, title: title.slice(0, 120), theme, mode: "fixed",
    target_count: ids.length, cover_photo_id: ids[0] ?? null, description: `由 AI 探索助手依搜尋紀錄系統整理（非官方寫真集）。${note}`.slice(0, 500) }).select("id").single();
  if (error) throw new Error(error.message);
  await db().from("wp_virtual_album_items").insert(ids.map((id, i) => ({ album_id: alb.id, photo_id: id, position: i + 1 })));
  return { album_id: alb.id, photos: ids.length };
}

// ── 12. register_source：新增來源（預設不允許自動蒐集，需使用者確認網站條款）──
export async function registerSource(a: { url: string; name?: string; keywords?: string[]; lang?: string }) {
  const u = await validateUrl(a.url);
  const host = u.hostname.replace(/^www\./, "");
  const { data: ex } = await db().from("wp_sources").select("id,name").or(`base_url.ilike.%${host}%,site_url.ilike.%${host}%`).limit(1);
  if (ex?.length) return { exists: true, id: ex[0].id, name: ex[0].name };
  const { data, error } = await db().from("wp_sources").insert({ name: (a.name || host).slice(0, 80), adapter: "rss", base_url: u.origin + "/", site_url: u.origin + "/", feed_url: "",
    config: { lang: a.lang || "", found_by: "agent", found_page: a.url }, keywords: (a.keywords || []).slice(0, 10), enabled: true, status: "pending_permission",
    interval_hours: 0, sched_hours: 12, auto_collect_allowed: false, display_allowed: false, cover_hotlink: false, adult_verified_source: false,
    terms_note: "由 AI 探索助手發現；技術連線成功不代表取得使用授權，請確認網站條款後再啟用自動蒐集。", brave_max_calls: 3 }).select("id").single();
  if (error) throw new Error(error.message);
  const det = await callSearch("source_detect", { id: data.id }).catch((e) => ({ error: (e as Error).message }));
  return { exists: false, id: data.id, detect: det };
}

// ── 13. repair_source：交給既有的來源修復引擎（wp-search）──
export async function repairSource(a: { ids?: number[]; dry_run?: boolean }) {
  return await callSearch("sources_repair_all", { ids: a.ids, dry_run: !!a.dry_run, brave: false });
}

// ── 14. search_library：查詢既有資料庫（來源、照片、寫真集）──
export async function searchLibrary(a: { what: "sources" | "failing_sources" | "photos" | "recent_photos" | "albums"; q?: string; limit?: number }) {
  const lim = Math.min(500, a.limit || 50);
  if (a.what === "sources" || a.what === "failing_sources") {
    let q = db().from("wp_sources").select("id,name,adapter,site_url,base_url,status,status_detail,last_error,last_success_at,enabled").order("id");
    if (a.what === "failing_sources") q = q.not("status", "in", "(ok,ok_no_new,disabled)").neq("adapter", "manual");
    const { data } = await q.limit(lim);
    return { sources: data || [] };
  }
  if (a.what === "albums") {
    const { data } = await db().from("wp_virtual_albums").select("id,title,theme,target_count,description,created_at").order("id", { ascending: false }).limit(lim);
    return { albums: data || [] };
  }
  let q = db().from("wp_photos").select("id,image_url,thumb_url,page_url,width,height,title,themes,engine,display_allowed,group_key,group_title,created_at,status,age_review").neq("status", "duplicate");
  if (a.q) q = q.or(`title.ilike.%${a.q.replace(/[%,()]/g, "")}%,description.ilike.%${a.q.replace(/[%,()]/g, "")}%`);
  const { data } = await q.order("id", { ascending: false }).limit(lim);
  return { photos: data || [] };
}
export async function knownHosts() {
  const { data } = await db().from("wp_sources").select("base_url,site_url");
  return [...new Set((data || []).flatMap((s: any) => [hostOf(s.base_url || ""), hostOf(s.site_url || "")]).filter(Boolean))];
}

// 呼叫既有 wp-search（以工作者密鑰，伺服器之間傳遞，不經過瀏覽器）
async function callSearch(action: string, body: any) {
  const { data: cfg } = await db().from("wp_config").select("worker_secret").eq("id", 1).single();
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/wp-search`, { method: "POST",
    headers: { "Content-Type": "application/json", "x-wp-worker": cfg?.worker_secret || "" }, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `wp-search ${r.status}`);
  return j;
}
