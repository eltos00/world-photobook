// 世界寫真館：Flickr 專屬探索（不需要 Flickr Pro／官方 API 金鑰）
// 以 Brave 圖片搜尋與網頁搜尋加上 site:flickr.com，找 Flickr 上公開的專業攝影、品牌攝影與公開相簿。
// 規則：不改寫 Flickr 圖片網址尺寸（只用搜尋結果提供的尺寸，不繞過攝影者設定的尺寸與存取限制）；
// 圖片由 Flickr 直接載入並一律連回 Flickr 原頁；不下載保存圖片；Brave 結果不永久保存（只回傳給瀏覽器）。
// Brave 額度：網頁、圖片、LLM 三種請求合併計算每日／每月上限；金鑰只在後端讀取。
import { db } from "./db.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UA = "WorldPhotobook/3.0 (https://eltos00.github.io/world-photobook/; private personal photo index)";

async function authorize(req: Request) {
  const { data: cfg } = await db().from("wp_config").select("owner_id,worker_secret").eq("id", 1).single();
  const w = req.headers.get("x-wp-worker");
  if (w && cfg?.worker_secret && w === cfg.worker_secret) return true;
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data } = await db().auth.getUser(tok);
  return !!(data?.user && cfg?.owner_id && data.user.id === cfg.owner_id);
}

// ── 過濾：裸露／外流、未成年線索、動漫 cosplay 一律排除 ──
const NSFW = /\b(nude|nudes|nudity|naked|topless|porn\w*|nsfw|xxx|hentai|onlyfans|fansly|leak(ed|s)?|voyeur\w*|upskirt|hidden ?cam\w*|spycam|creepshot|uncensored|erotic\w*|boudoir nude)\b|ヌード|全裸|盗撮|流出|無修正|누드|몰카|유출|偷拍|走光|裸體|裸照|色情|露點|外流|無碼/i;
const MINOR = /\b(teens?|teenage\w*|preteens?|kids?|child\w*|schoolgirls?|school ?girls?|high ?school|junior idol|under ?1\d|minors?|\d{1,2} ?yrs?|age[- ]?groups?|juniors?|youth|u-?1\d|girl scouts?)\b|女子高生|中学生|高校生|小学生|ジュニアアイドル|여고생|중학생|고등학생|미성년|中學生|高中生|國中生|未成年|國中|高中|國小|學生妹|少女/i;
const ART = /\b(anime|manga|cosplay\w*|doujin\w*|hentai|vtubers?|figurines?|nendoroid|cartoons?|comics?|illustrations?|fan ?art|chibi|otaku|animation|animated|lego|action figures?|dolls?|bjd)\b|コスプレ|アニメ|漫画|マンガ|同人|イラスト|フィギュア|二次元|코스프레|애니|만화|동인|일러스트|動漫|動畫|漫畫|角色扮演|插畫|手辦|cos服/i;
// 偷拍／非自願影像：Flickr 上「海灘女孩」「街拍」「Candid」這類相簿多為未經同意拍攝陌生人，一律排除
const CANDID = /\b(candids?|candid shots?|street ?shots?|beach (girls?|babes?|beauties|bums|hotties|cuties|watching)|girls? (on|at) the beach|bikini (girls?|babes?) (on|at)|people watching|stranger|unaware|zoom(ed)? in|telephoto|creep\w*|perv\w*|sneak\w*|spotted|caught|walking by|public beach|nudist|naturist|fkk)\b|ビーチの女の子|해변 여자|海灘正妹|路人|偷拍|街拍正妹/i;
// 太小的 Flickr 縮圖尺寸代碼（75～240px）沒有觀看價值
const TINY = /_(s|q|t|m)\.(?:jpe?g|png|gif)(?:\?|$)/i;

// ── 地區與多國語言關鍵字（國家只是搜尋地區偏好，不代表人物國籍）──
const REGIONS: Record<string, { country: string; label: string; langs: string[] }> = {
  global: { country: "ALL", label: "全球", langs: ["en"] }, jp: { country: "JP", label: "日本", langs: ["ja", "en"] }, kr: { country: "KR", label: "韓國", langs: ["ko", "en"] },
  tw: { country: "TW", label: "台灣", langs: ["zh", "en"] }, us: { country: "US", label: "美國", langs: ["en"] }, th: { country: "ALL", label: "泰國", langs: ["th", "en"] },
  br: { country: "BR", label: "巴西", langs: ["pt", "en"] }, fr: { country: "FR", label: "法國", langs: ["fr", "en"] }, gb: { country: "GB", label: "英國", langs: ["en"] },
  de: { country: "DE", label: "德國", langs: ["en"] }, es: { country: "ES", label: "西班牙", langs: ["es", "en"] }, mx: { country: "MX", label: "墨西哥", langs: ["es", "en"] },
  au: { country: "AU", label: "澳洲", langs: ["en"] }, hk: { country: "HK", label: "香港", langs: ["zh", "en"] },
};
const LANG: Record<string, string> = { ja: "jp", ko: "ko", zh: "zh-hant", en: "en", th: "th", pt: "pt-br", fr: "fr", es: "es" };
// Flickr 上的攝影作品多用英文標註，各語言都附帶英文攝影用語
const TERMS: Record<string, Record<string, string[]>> = {
  bikini: { en: ["bikini fashion photoshoot", "bikini model editorial", "bikini swimwear shoot"], ja: ["ビキニ 撮影 モデル"], ko: ["비키니 화보"], zh: ["比基尼 寫真 攝影"], pt: ["biquíni ensaio moda praia"], th: ["บิกินี่ ถ่ายแบบ"], fr: ["bikini shooting mode"], es: ["bikini sesión moda"] },
  swimwear: { en: ["swimwear photoshoot model", "swimsuit fashion editorial", "swimwear brand campaign"], ja: ["水着 撮影 モデル", "水着 ポートレート"], ko: ["수영복 화보 촬영"], zh: ["泳裝 寫真 攝影"], pt: ["moda praia ensaio fotográfico"], th: ["ชุดว่ายน้ำ ถ่ายแบบ"], fr: ["maillot de bain shooting"], es: ["traje de baño sesión fotográfica"] },
  lingerie: { en: ["lingerie fashion editorial", "lingerie runway show", "lingerie brand campaign"], ja: ["ランジェリー ファッションショー"], ko: ["란제리 화보"], zh: ["內衣 時裝秀 攝影"], pt: ["desfile lingerie"], th: ["ชุดชั้นใน แฟชั่นโชว์"], fr: ["défilé lingerie"], es: ["desfile lencería"] },
  fashion: { en: ["fashion editorial photoshoot", "fashion week runway model", "fashion portrait studio"], ja: ["ファッション 撮影 ポートレート"], ko: ["패션 화보 촬영"], zh: ["時尚 攝影 人像"], pt: ["editorial de moda ensaio"], th: ["แฟชั่น ถ่ายแบบ"], fr: ["éditorial mode shooting"], es: ["editorial de moda sesión"] },
  beach: { en: ["beach portrait photoshoot", "beach fashion editorial"], ja: ["ビーチ ポートレート 撮影"], ko: ["해변 화보"], zh: ["海灘 人像 攝影"], pt: ["ensaio praia"], th: ["ชายหาด ถ่ายแบบ"], fr: ["plage portrait shooting"], es: ["playa sesión retrato"] },
  resort: { en: ["resort wear photoshoot", "vacation fashion editorial"], ja: ["リゾート 撮影"], ko: ["휴양지 화보"], zh: ["度假 寫真"], pt: ["moda resort ensaio"], th: ["รีสอร์ท ถ่ายแบบ"], fr: ["mode resort shooting"], es: ["moda resort sesión"] },
  portfolio: { en: ["professional model portfolio", "model test shoot studio"], ja: ["モデル 撮影会 ポートレート"], ko: ["모델 프로필 촬영"], zh: ["模特兒 外拍 人像"], pt: ["book fotográfico modelo"], th: ["พอร์ตโฟลิโอ นางแบบ"], fr: ["book photo mannequin"], es: ["book fotográfico modelo"] },
  magazine: { en: ["magazine fashion editorial", "magazine cover shoot"], ja: ["雑誌 撮影"], ko: ["잡지 화보"], zh: ["雜誌 攝影"], pt: ["ensaio revista"], th: ["นิตยสาร ถ่ายแบบ"], fr: ["magazine shooting"], es: ["revista sesión"] },
};
const THEME_LABEL: Record<string, string> = { bikini: "比基尼", swimwear: "泳裝", lingerie: "內衣品牌攝影", fashion: "時尚攝影", beach: "海灘攝影", resort: "度假攝影", portfolio: "成年專業模特兒作品集", magazine: "雜誌攝影", custom: "自訂關鍵字" };
// 主題分類（依標題／網址文字判斷）
const THEMES: [string, RegExp][] = [
  ["bikini", /bikini|ビキニ|비키니|比基尼|biquíni/i], ["swimsuit", /swim|水着|수영복|泳裝|泳衣|maillot|traje de baño|moda praia/i], ["lingerie", /lingerie|ランジェリー|란제리|內衣|lencería/i],
  ["beach", /beach|ビーチ|해변|海灘|praia|plage|playa/i], ["fashion", /fashion|runway|editorial|ファッション|패션|時尚|時裝|moda|mode/i], ["studio", /studio|スタジオ|스튜디오|棚拍/i],
  ["portrait", /portrait|ポートレート|인물|人像/i], ["event", /fashion week|show|撮影会|ショー|쇼|活動/i], ["magazine", /magazine|cover|雑誌|잡지|雜誌/i],
];
const themesOf = (t: string) => THEMES.filter(([, re]) => re.test(t)).map(([k]) => k);

// ── Brave：額度檢查、呼叫、用量紀錄 ──
class BraveError extends Error { status: number; kind: string; constructor(status: number, kind: string, message: string) { super(message); this.status = status; this.kind = kind; } }
const today = () => new Date().toISOString().slice(0, 10);
async function braveUsage() {
  const month = today().slice(0, 7);
  const { data } = await db().from("wp_api_usage").select("*").in("engine", ["brave_images", "brave_web", "brave_llm"]).gte("day", `${month}-01`);
  const { data: e } = await db().from("wp_engines").select("enabled,config").eq("key", "brave_images").single();
  const rows = data || [];
  return { enabled: !!e?.enabled, daily_cap: Number(e?.config?.daily_cap ?? 100), monthly_cap: Number(e?.config?.monthly_cap ?? 500),
    today: rows.filter((r: any) => r.day === today()).reduce((a: number, r: any) => a + r.calls, 0), month: rows.reduce((a: number, r: any) => a + r.calls, 0) };
}
async function bump(engine: string, calls: number, results: number, errors: number) {
  const d = today();
  const { data } = await db().from("wp_api_usage").select("*").eq("day", d).eq("engine", engine).maybeSingle();
  if (data) await db().from("wp_api_usage").update({ calls: data.calls + calls, results: data.results + results, errors: data.errors + errors }).eq("day", d).eq("engine", engine);
  else await db().from("wp_api_usage").insert({ day: d, engine, calls, results, errors });
}
const BRAVE_ERR: Record<number, [string, string]> = { 401: ["invalid_key", "Brave 金鑰無效"], 402: ["quota", "Brave 額度已用完"], 403: ["forbidden", "此金鑰方案沒有這個 API 的權限"], 422: ["bad_request", "搜尋參數不被接受"], 429: ["rate_limit", "Brave 請求太頻繁"] };
async function brave(path: string, engine: string, params: Record<string, string>) {
  const { data: k } = await db().from("wp_private").select("value").eq("key", "brave_key").maybeSingle();
  if (!k?.value) throw new BraveError(0, "no_key", "尚未設定 Brave Search API 金鑰");
  const u = await braveUsage();
  if (!u.enabled) throw new BraveError(0, "disabled", "Brave 已在 API 管理中心停用");
  if (u.today >= u.daily_cap) throw new BraveError(0, "daily_cap", `已達 Brave 本日上限 ${u.daily_cap} 次（網頁＋圖片＋LLM 合計）`);
  if (u.month >= u.monthly_cap) throw new BraveError(0, "monthly_cap", `已達 Brave 本月上限 ${u.monthly_cap} 次（網頁＋圖片＋LLM 合計）`);
  const r = await fetch(`https://api.search.brave.com/res/v1/${path}?${new URLSearchParams(params)}`, { headers: { Accept: "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": k.value, "User-Agent": UA } });
  const body = await r.text();
  if (!r.ok) {
    await bump(engine, 1, 0, 1);
    let detail = ""; try { detail = JSON.parse(body)?.error?.detail || ""; } catch { /* 非 JSON */ }
    const [kind, msg] = BRAVE_ERR[r.status] || ["http", `Brave 回應錯誤 ${r.status}`];
    throw new BraveError(r.status, kind, msg + (detail ? `（${detail}）` : ""));
  }
  return JSON.parse(body);
}

// ── Flickr 網址解析 ──
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const PHOTO_RE = /flickr\.com\/photos\/([^/?#]+)\/(\d{5,})/i;
const ALBUM_RE = /flickr\.com\/photos\/([^/?#]+)\/(?:albums|sets)\/(\d{5,})/i;
const GALLERY_RE = /flickr\.com\/photos\/([^/?#]+)\/galleries\/(\d+)/i;
const GROUP_RE = /flickr\.com\/groups\/([^/?#]+)/i;
const PERSON_RE = /flickr\.com\/photos\/([^/?#]+)\/?(?:[?#].*)?$/i;
const cleanTitle = (t: string) => String(t || "").replace(/<[^>]+>/g, "").replace(/\s*[|｜]\s*Flickr.*$/i, "").replace(/\s+-\s+Flickr.*$/i, "").replace(/^Flickr\s*[:：-]\s*/i, "").trim();
const photoKey = (page: string, img: string) => { const m = img.match(/staticflickr\.com\/(?:\d+\/)+(\d+)_/); const p = page.match(PHOTO_RE); return m ? "flickr:" + m[1] : p ? "flickr:" + p[2] : page; };
const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

function makeSeed() { return Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => "23456789abcdefghjkmnpqrstuvwxyz"[x % 31]).join(""); }
function prng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
function shuffle<T>(a: T[], r: () => number) { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }

async function flickrSearch(p: any) {
  const t0 = Date.now();
  const theme = TERMS[p.theme] ? p.theme : "swimwear";
  const region = REGIONS[p.region] ? p.region : "global";
  const R = REGIONS[region];
  const target = Math.min(1000, Math.max(10, Number(p.target) || 200));
  const maxCalls = Math.min(30, Math.max(1, Number(p.max_calls) || 3));
  const minEdge = Number(p.min_edge || 0);
  const seed = String(p.seed || "").trim().slice(0, 32) || makeSeed();
  const rnd = prng(seed);
  const custom = String(p.q || "").trim().slice(0, 200);
  // 使用者自訂的關鍵字字典（搜尋頁可編輯）優先合併
  const { data: st } = await db().from("wp_settings").select("value").eq("key", "brave_terms").maybeSingle();
  const terms = { ...TERMS[theme], ...((st?.value || {})[theme] || {}) } as Record<string, string[]>;
  const base: { q: string; lang: string }[] = custom ? [{ q: custom, lang: LANG[R.langs[0]] }]
    : shuffle(R.langs.flatMap((l) => (terms[l] || []).map((q) => ({ q, lang: LANG[l] || "en" }))), rnd);
  const imgQs = base.map((x) => ({ q: `site:flickr.com ${x.q} -cosplay -anime`, lang: x.lang }));
  const albumQs = base.map((x) => ({ q: `site:flickr.com ${x.q} album`, lang: x.lang }));
  const webBudget = maxCalls >= 2 ? Math.max(1, Math.round(maxCalls / 3)) : 0;
  const imgBudget = maxCalls - webBudget;
  const excludeSeen = p.exclude_seen !== false;
  const seen = new Set<string>();
  if (excludeSeen) for (let from = 0; from < 50000; from += 1000) {
    const { data } = await db().from("wp_seen").select("key").eq("kind", "shown").range(from, from + 999);
    for (const r of data || []) seen.add(r.key);
    if (!data || data.length < 1000) break;
  }
  const items = new Map<string, any>();
  const albums = new Map<string, any>();
  const hidden = { nsfw: 0, minor: 0, art: 0, seen: 0, not_flickr: 0, candid: 0, tiny: 0 };
  const errors: { engine: string; message: string }[] = [];
  const stat = { name: "Flickr 探索（Brave site:flickr.com）", calls: 0, ok: 0, errors: 0, ms: 0, raw: 0, kept: 0, valid: 0, hires: 0, img_calls: 0, web_calls: 0, status: "used", note: "" };
  const stopKinds = ["invalid_key", "forbidden", "quota", "rate_limit", "disabled", "no_key", "daily_cap", "monthly_cap"];
  const country: Record<string, string> = R.country === "ALL" ? {} : { country: R.country };

  for (const { q, lang } of imgQs) {
    if (stat.img_calls >= imgBudget || items.size >= target) break;
    const t1 = Date.now();
    try {
      const j = await brave("images/search", "brave_images", { q, count: "200", safesearch: "strict", search_lang: lang, ...country });
      const raw = j.results || [];
      await bump("brave_images", 1, raw.length, 0);
      stat.calls++; stat.img_calls++; stat.ok++; stat.ms += Date.now() - t1; stat.raw += raw.length;
      for (const x of raw) {
        const page = String(x.url || ""), img = String(x.properties?.url || ""), thumb = String(x.thumbnail?.src || "");
        if (!page || !thumb) continue;
        if (!/(^|\.)flickr\.com$/.test(hostOf(page)) && !/staticflickr\.com$/.test(hostOf(img))) { hidden.not_flickr++; continue; }
        const title = cleanTitle(x.title);
        const text = `${title} ${page} ${img}`;
        if (NSFW.test(text)) { hidden.nsfw++; continue; }
        if (MINOR.test(text)) { hidden.minor++; continue; }
        if (ART.test(text)) { hidden.art++; continue; }
        if (CANDID.test(text)) { hidden.candid++; continue; }
        const w0 = Number(x.properties?.width || 0), h0 = Number(x.properties?.height || 0);
        if (TINY.test(img) || (w0 && h0 && Math.max(w0, h0) < 400)) { hidden.tiny++; continue; }
        const key = photoKey(page, img);
        if (seen.has("shown:" + key)) { hidden.seen++; continue; }
        const w = Number(x.properties?.width || 0) || null, h = Number(x.properties?.height || 0) || null;
        const owner = dec(page.match(PHOTO_RE)?.[1] || page.match(ALBUM_RE)?.[1] || "");
        const themes = themesOf(text);
        const edge = Math.max(w || 0, h || 0);
        const it = {
          id: "fw:" + key, key, engine: "flickr_web", engines: ["flickr_web"], title, page_url: page, host: "flickr.com", source_kind: "web",
          // 只用 Brave 回傳的 Flickr 圖片網址與尺寸，不改寫尺寸後綴
          thumb_url: thumb, preview_url: "", image_url: img, width: w, height: h, size_known: !!(w && h),
          display: false, grade: "C", license: "Flickr 公開照片・版權屬攝影者（請連回 Flickr 原頁）", author: owner,
          themes, brand: "", album_key: owner ? "flickr:" + owner : "", album_title: owner ? `Flickr：${owner}` : "",
          score: (themes.length ? 30 : 0) + Math.min(edge, 4000) / 4000 * 30 + (themes.includes(theme === "swimwear" ? "swimsuit" : theme) ? 15 : 0), date: "",
        };
        const ex = items.get(key);
        if (!ex) { items.set(key, it); stat.kept++; } else if (edge > Math.max(ex.width || 0, ex.height || 0)) items.set(key, it);
      }
    } catch (err) {
      const be = err as BraveError;
      stat.errors++; stat.ms += Date.now() - t1;
      if (be.status) { stat.calls++; stat.img_calls++; }
      errors.push({ engine: "flickr_web", message: be.message });
      if (stopKinds.includes(be.kind)) { stat.status = "failed"; break; }
    }
  }
  // 公開相簿探索：Brave 網頁搜尋，只收 Flickr 相簿、精選集、群組與攝影者頁面
  for (const { q, lang } of albumQs) {
    if (stat.web_calls >= webBudget || stat.status === "failed") break;
    const t1 = Date.now();
    try {
      const j = await brave("web/search", "brave_web", { q, count: "20", safesearch: "strict", text_decorations: "0", search_lang: lang, ...country });
      const res = j.web?.results || [];
      await bump("brave_web", 1, res.length, 0);
      stat.calls++; stat.web_calls++; stat.ok++; stat.ms += Date.now() - t1; stat.raw += res.length;
      for (const x of res) {
        const url = String(x.url || ""), title = cleanTitle(x.title), desc = String(x.description || "").replace(/<[^>]+>/g, "");
        const text = `${title} ${desc} ${url}`;
        if (NSFW.test(text)) { hidden.nsfw++; continue; }
        if (MINOR.test(text)) { hidden.minor++; continue; }
        if (ART.test(text)) { hidden.art++; continue; }
        if (CANDID.test(text)) { hidden.candid++; continue; }
        const n = Number((desc.match(/([\d,]+)\s*(photos?|items?|張|枚|장)/i)?.[1] || "0").replace(/,/g, "")) || 0;
        let m: RegExpMatchArray | null, kind = "";
        if ((m = url.match(ALBUM_RE))) kind = "album"; else if ((m = url.match(GALLERY_RE))) kind = "gallery"; else if ((m = url.match(GROUP_RE))) kind = "group";
        else if ((m = url.match(PERSON_RE))) kind = "photographer"; else continue;
        albums.set(url, { kind, title: title || dec(m[1]), url, owner: dec(m[1]), desc: desc.slice(0, 200), photos: n, themes: themesOf(text) });
      }
    } catch (err) {
      const be = err as BraveError;
      stat.errors++; stat.ms += Date.now() - t1;
      if (be.status) { stat.calls++; stat.web_calls++; }
      errors.push({ engine: "flickr_web", message: be.message });
      if (stopKinds.includes(be.kind)) break;
    }
  }

  const edge = (x: any) => Math.max(x.width || 0, x.height || 0);
  const all = [...items.values()];
  const pass = (x: any) => !minEdge || edge(x) >= minEdge;
  const jit = new Map(all.map((x) => [x.key, rnd() * 6]));
  const sorted = all.filter(pass).sort((a, b) => (b.score + jit.get(b.key)!) - (a.score + jit.get(a.key)!));
  // 同一位攝影者不洗版：每輪每人最多 3 張
  const byOwner = new Map<string, any[]>();
  for (const x of sorted) { const k = x.album_key || x.key; if (!byOwner.has(k)) byOwner.set(k, []); byOwner.get(k)!.push(x); }
  const out: any[] = [];
  while (out.length < target && byOwner.size) for (const [k, list] of byOwner) { out.push(...list.splice(0, 3)); if (!list.length) byOwner.delete(k); if (out.length >= target) break; }
  out.length = Math.min(out.length, target);
  if (excludeSeen && out.length) {
    const rows = out.map((x) => ({ key: "shown:" + x.key, kind: "shown" }));
    for (let i = 0; i < rows.length; i += 500) await db().from("wp_seen").upsert(rows.slice(i, i + 500), { onConflict: "key", ignoreDuplicates: true });
  }
  stat.valid = out.length; stat.hires = out.filter((x) => edge(x) >= 2048).length;
  const owners = new Map<string, number>();
  for (const x of out) if (x.album_key) owners.set(x.album_key, (owners.get(x.album_key) || 0) + 1);
  const known = out.filter((x) => x.size_known);
  const totals = {
    api_calls: stat.calls, max_calls: maxCalls, target, candidates: stat.raw, deduped: all.length, shown: out.length,
    filtered_by_size: all.filter((x) => !pass(x)).length, hires_1080: out.filter((x) => edge(x) >= 1920).length, hires_2048: out.filter((x) => edge(x) >= 2048).length,
    hires_3840: out.filter((x) => edge(x) >= 3840).length, size_unknown: out.length - known.length, inline: 0, link_only: out.length,
    hidden_nsfw: hidden.nsfw, hidden_minor_hint: hidden.minor, hidden_art: hidden.art, hidden_seen: hidden.seen, hidden_not_flickr: hidden.not_flickr, hidden_candid: hidden.candid, hidden_tiny: hidden.tiny, hidden_old: 0,
    years_used: 0, max_years: 0, recent_years: 0, avg_edge: known.length ? Math.round(known.reduce((a, x) => a + edge(x), 0) / known.length) : 0,
    max_edge: known.length ? Math.max(...known.map(edge)) : 0, albums: albums.size, album_pages: [...albums.values()].filter((a) => a.kind === "album").length,
    photographers: owners.size, photobook_groups: [...owners.values()].filter((n) => n >= 3).length, img_calls: stat.img_calls, web_calls: stat.web_calls,
    brave_cost_usd_est: Math.round(stat.calls * 0.005 * 1000) / 1000, elapsed_ms: Date.now() - t0,
  };
  // 只記錄統計（不保存 Brave 結果本身）
  await db().from("wp_search_runs").insert({ label: `Flickr 探索：${custom || THEME_LABEL[theme]} ${R.label}`, params: { theme, region, q: custom, target, max_calls: maxCalls, mode: "flickr_web", seed },
    status: "done", finished_at: new Date().toISOString(), elapsed_ms: totals.elapsed_ms, totals, per_engine: { flickr_web: stat }, queries: [...imgQs, ...albumQs].map((x) => x.q).slice(0, 40), errors: errors.slice(0, 50) });
  return { seed, mode: "flickr", mode_label: "Flickr 探索（Brave site:flickr.com）", items: out, albums: [...albums.values()].slice(0, 60), totals, per_engine: { flickr_web: stat },
    queries: [...imgQs.slice(0, stat.img_calls), ...albumQs.slice(0, stat.web_calls)].map((x) => x.q), errors: errors.slice(0, 20),
    note: "未使用 Flickr 官方 API：以 Brave 搜尋 site:flickr.com。只使用搜尋結果提供的圖片尺寸，不改寫 Flickr 圖片網址；圖片由 Flickr 直接載入並連回原頁，不下載保存。" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await authorize(req))) return json({ error: "未授權" }, 401);
    const b = await req.json().catch(() => ({}));
    if (b.action === "search") return json(await flickrSearch(b));
    if (b.action === "usage") return json(await braveUsage());
    return json({ error: "未知的操作" }, 400);
  } catch (e) {
    const be = e as BraveError;
    return json({ error: be.message, kind: be.kind || "error" }, 400);
  }
});
