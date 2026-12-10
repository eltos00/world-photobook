// V2.6 多引擎聯合圖片搜尋：免費來源優先，不足時以 Brave 補充；跨引擎去重保留最高可用解析度
// 不需要人物姓名、不做人臉辨識；不永久下載圖片（只保存中繼資料與連結）
import { db } from "./db.ts";
import { FetchError } from "./net.ts";
import { ART, dictionary, themesOf } from "./text.ts";
import { engineConfigs, flickrCall, flickrSizes, type Hit, isOldDate, recordEngine, RUNNERS, storeHits } from "./engines.ts";
import { BraveError, braveCall, MINOR, NSFW, parseResults, queriesFor, REGIONS, RELIABLE, SOCIAL, termsDict, THEME_LABEL } from "./brave.ts";

export const MODES: Record<string, { label: string; engines: string[]; brave: "never" | "supplement" | "only" | "first"; minEdge: number }> = {
  free: { label: "免費搜尋", engines: ["flickr", "commons", "openverse"], brave: "never", minEdge: 0 },
  brave: { label: "Brave 搜尋", engines: [], brave: "only", minEdge: 0 },
  flickr: { label: "Flickr 搜尋", engines: ["flickr"], brave: "never", minEdge: 0 },
  union: { label: "聯合搜尋", engines: ["flickr", "commons", "openverse", "internet_archive"], brave: "first", minEdge: 0 },
  hq: { label: "高畫質搜尋", engines: ["flickr", "commons", "openverse"], brave: "supplement", minEdge: 2048 },
};
const STORE_THEME: Record<string, string> = { swimwear: "swimsuit", bikini: "bikini", lingerie: "lingerie", fashion: "fashion", beach: "resort", resort: "resort", portfolio: "portfolio", magazine: "fashion" };
const BRANDS: [string, RegExp][] = [
  ["Victoria's Secret", /victoria'?s ?secret/i], ["Calzedonia", /calzedonia/i], ["Intimissimi", /intimissimi/i], ["Triumph", /\btriumph\b/i],
  ["Wacoal", /wacoal|ワコール/i], ["Aerie", /\baerie\b/i], ["Seafolly", /seafolly/i], ["Savage X Fenty", /savage ?x ?fenty/i], ["Agent Provocateur", /agent provocateur/i],
  ["La Perla", /la perla/i], ["Etam", /\betam\b/i], ["Sports Illustrated Swimsuit", /sports illustrated|si swim/i], ["Miami Swim Week", /swim ?week/i],
  ["Andi Bagus", /andi bagus/i], ["Agua Bendita", /agua bendita/i], ["Lounge", /\blounge underwear\b/i], ["Peach John", /peach ?john|ピーチ・ジョン/i],
];
const edgeOf = (x: { width?: number | null; height?: number | null }) => Math.max(x.width || 0, x.height || 0);

// 跨引擎同一張圖片的判斷鍵：Flickr 照片編號、Commons 檔名，其餘用正規化網址
export function sameKey(...urls: string[]): string {
  for (const raw of urls) {
    const u = raw || "";
    let m = u.match(/staticflickr\.com\/(?:\d+\/)+(\d+)_/) || u.match(/flickr\.com\/photos\/[^/]+\/(\d+)/);
    if (m) return "flickr:" + m[1];
    m = u.match(/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/) || u.match(/commons\.wikimedia\.org\/wiki\/File:([^?#]+)/);
    if (m) { try { return "commons:" + decodeURIComponent(m[1]).replace(/_/g, " ").toLowerCase(); } catch { return "commons:" + m[1].toLowerCase(); } }
  }
  const u = urls.find(Boolean) || "";
  try { const x = new URL(u); return `${x.host.toLowerCase().replace(/^www\./, "")}${x.pathname}`; } catch { return u; }
}
function brandOf(text: string) { return BRANDS.find(([, re]) => re.test(text))?.[0] || ""; }
function hostOf(u: string) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } }

export interface Item {
  id: string; key: string; engine: string; engines: string[]; title: string; page_url: string; host: string; source_kind: string;
  description?: string; alt_text?: string; article_title?: string; site_name?: string;
  thumb_url: string; preview_url: string; image_url: string; width: number | null; height: number | null; size_known: boolean;
  display: boolean; grade: string; license: string; author: string; themes: string[]; brand: string; album_key: string; album_title: string; score: number; date: string;
}

function fromHit(h: Hit, d: any, theme: string): Item {
  const text = [h.title, h.description, (h.tags || []).join(" ")].join(" | ");
  const themes = themesOf(d, h.title, h.description, (h.tags || []).join(" | "));
  const host = hostOf(h.page_url);
  const edge = edgeOf(h);
  const album = h.album_key ? { key: h.album_key, title: h.album_title || "" }
    : h.engine === "commons" && h.tags?.length ? { key: "commons:" + h.tags[0], title: h.tags[0] }
    : h.author ? { key: `${h.engine}:${h.author}`, title: `${h.author}` } : { key: "", title: "" };
  const display = h.grade === "A";
  // 近期加分：今年 +15，每早一年 −2；日期不明不加分
  const yr = /^\d{4}/.test(h.published_at || "") ? Number(h.published_at!.slice(0, 4)) : 0;
  const recent = yr ? Math.max(0, 15 - (new Date().getUTCFullYear() - yr) * 2) : 0;
  const score = (themes.length ? 30 : 0) + (theme && themes.includes(STORE_THEME[theme] || theme) ? 15 : 0) + Math.min(edge, 6000) / 6000 * 35 + (display ? 12 : 0) + 6 + recent;
  return { id: `${h.engine}:${h.image_url || h.page_url}`, key: sameKey(h.page_url, h.image_url), engine: h.engine, engines: [h.engine], title: h.title || "", description: h.description || "", page_url: h.page_url,
    host, source_kind: SOCIAL.test(host) ? "social" : "web", thumb_url: h.thumb_url || "", preview_url: h.preview_url || "", image_url: h.image_url || "",
    width: h.width || null, height: h.height || null, size_known: !!edge, display, grade: h.grade, license: h.license || "", author: h.author || "",
    themes, brand: brandOf(`${text} ${host}`), album_key: album.key, album_title: album.title, score: Math.round(score * 10) / 10, date: h.published_at || "" };
}
function fromBrave(b: any): Item {
  const text = `${b.title} ${b.host} ${b.page_url}`;
  return { id: b.id, key: sameKey(b.image_url, b.page_url), engine: "brave_images", engines: ["brave_images"], title: b.title, description: b.description, alt_text: b.alt_text, article_title: b.article_title, site_name: b.site_name, page_url: b.page_url, host: b.host,
    source_kind: b.source_kind, thumb_url: b.thumb_url, preview_url: "", image_url: b.image_url, width: b.width, height: b.height, size_known: b.size_known,
    display: false, grade: "C", license: "未授權／僅供原站觀看", author: "", themes: b.themes, brand: brandOf(text), album_key: b.host ? "site:" + b.host : "",
    album_title: b.host || "", score: b.score, date: "" };
}
// 同一張圖：保留可站內觀看且解析度最高的版本，合併來源清單
function better(a: Item, b: Item) {
  const sa = (a.display ? 1e9 : 0) + edgeOf(a), sb = (b.display ? 1e9 : 0) + edgeOf(b);
  const keep = sb > sa ? b : a, other = keep === a ? b : a;
  keep.engines = [...new Set([...keep.engines, ...other.engines])];
  keep.themes = [...new Set([...keep.themes, ...other.themes])];
  for (const field of ['description','alt_text','article_title','site_name'] as const) keep[field] ||= other[field];
  if (!keep.brand) keep.brand = other.brand;
  if (!keep.date) keep.date = other.date;
  return keep;
}

async function usageBump(engine: string, calls: number, results: number, errors: number) {
  const day = new Date().toISOString().slice(0, 10);
  const { data } = await db().from("wp_api_usage").select("*").eq("day", day).eq("engine", engine).maybeSingle();
  if (data) await db().from("wp_api_usage").update({ calls: data.calls + calls, results: data.results + results, errors: data.errors + errors }).eq("day", day).eq("engine", engine);
  else await db().from("wp_api_usage").insert({ day, engine, calls, results, errors });
}

// 關鍵字：依主題與地區語言取多語詞彙；Commons／Openverse 以英文為主
function queriesForEngine(engine: string, all: { q: string; lang: string }[]) {
  if (engine === "flickr") return all.map((x) => x.q);
  const en = all.filter((x) => x.lang.startsWith("en")).map((x) => x.q);
  return en.length ? en : all.map((x) => x.q);
}

// 搜尋碼：同一組搜尋碼可重現相同的隨機順序；留空則每次自動產生新的
function makeSeed() { return Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => "23456789abcdefghjkmnpqrstuvwxyz"[x % 31]).join(""); }
function prng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
function shuffle<T>(a: T[], r: () => number) { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }
const dateAgo = (years: number) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - years); return d.toISOString().slice(0, 10); };

export async function multiSearch(p: { mode?: string; theme?: string; region?: string; count?:number; q?: string; target?: number; max_calls?: number; min_edge?: number; engines?: string[];
  save?: boolean; seed?: string; exclude_seen?: boolean; lang?: string; page?: number; orientation?: string; recent_years?: number }, deadline = Date.now() + 125000) {
  const t0 = Date.now();
  const mode = MODES[p.mode || "union"] ? p.mode || "union" : "union";
  const M = MODES[mode];
  const theme = p.theme || "swimwear";
  const region = REGIONS[p.region || "global"] ? p.region || "global" : "global";
  const braveLanguage = ({ ja: 'jp', pt: 'pt-br' } as Record<string, string>)[p.lang || ''] || p.lang || '';
  const lang = /^(en|jp|ko|zh-hant|zh-hans|th|fr|de|es|pt-br)$/.test(braveLanguage) ? braveLanguage : REGIONS[region].lang;
  const firstPage = Math.floor(Math.min(9, Math.max(0, (Number(p.page) || 1) - 1)));
  const target = Math.min(1000, Math.max(10, Number(p.target) || 200));
  const maxCalls = Math.min(100, Math.max(1, Number(p.max_calls) || 20));
  const minEdge = Number(p.min_edge ?? M.minEdge) || 0;
  const excludeSeen = p.exclude_seen !== false;
  const seed = String(p.seed || "").trim().slice(0, 32) || makeSeed();
  const rnd = prng(seed);
  const d = await dictionary();
  const dict = await termsDict();
  const custom = (p.q || "").trim();
  const qs = shuffle(queriesFor(custom ? "custom" : theme, region, "deep", dict, custom), rnd);
  const configs = await engineConfigs();
  const maxYears = [0, 1, 2, 3, 5, 10].includes(p.recent_years ?? -1) ? p.recent_years! : Number(configs[0]?.cfg?.recent_years ?? 5); // 0＝不限
  const allowed = new Set(p.engines?.length ? p.engines : [...M.engines, ...(M.brave === "never" ? [] : ["brave_images"])]);
  const free = configs.filter((e: any) => M.engines.includes(e.key) && allowed.has(e.key) && e.enabled && RUNNERS[e.key]);
  const useBrave = M.brave !== "never" && allowed.has("brave_images") && !!configs.find((e: any) => e.key === "brave_images" && e.enabled);
  const stats: Record<string, any> = {};
  const st = (k: string, name = "") => (stats[k] ||= { name, calls: 0, ok: 0, errors: 0, ms: 0, raw: 0, kept: 0, valid: 0, hires: 0, old: 0, status: "used", note: "" });
  const items = new Map<string, Item>();
  const errors: { engine: string; message: string }[] = [];
  const hidden = { nsfw: 0, minor: 0, art: 0, seen: 0 };
  let calls = 0;
  // 排除看過的照片時多找一些，避免扣掉後不足目標
  const want = target;
  const pass = (x: Item) => (!minEdge || edgeOf(x) >= minEdge) && (!x.width || !x.height ||
    (p.orientation === "portrait" ? x.height >= x.width : p.orientation === "landscape" ? x.width >= x.height : true));
  const validCount = () => [...items.values()].filter(pass).length;
  const seenKeys = new Set<string>();
  if (excludeSeen) {
    for (let from = 0; from < 50000; from += 1000) {
      const { data } = await db().from("wp_seen").select("key").eq("kind", "shown").range(from, from + 999);
      for (const r of data || []) seenKeys.add(r.key);
      if (!data || data.length < 1000) break;
    }
  }
  const add = (it: Item) => {
    if (seenKeys.has("shown:" + it.key)) { hidden.seen++; return false; }
    const txt = `${it.title} ${it.page_url} ${it.image_url}`;
    if (NSFW.test(txt)) { hidden.nsfw++; return false; }
    if (MINOR.test(txt)) { hidden.minor++; return false; }
    if (ART.test(txt)) { hidden.art++; return false; }
    const ex = items.get(it.key);
    items.set(it.key, ex ? better(ex, it) : it);
    return !ex;
  };
  const run = (await db().from("wp_search_runs").insert({ label: `${M.label}：${custom || THEME_LABEL[theme] || theme} ${REGIONS[region].label}`, params: { ...p, mode, target, maxCalls, minEdge, seed } }).select("id").single()).data;

  for (const e of configs.filter((x: any) => M.engines.includes(x.key) || x.key === "brave_images")) {
    const s = st(e.key, e.name);
    if (e.key === "brave_images") { if (!useBrave) s.status = "not_used"; continue; }
    if (!allowed.has(e.key)) s.status = "off_by_user";
    else if (!e.enabled) s.status = "disabled";
    else if (!e.ready) { s.status = "not_configured"; s.note = "尚未設定金鑰"; }
  }
  // Brave：整個網路的圖片（跟 Google 搜圖同類），聯合搜尋時先跑，免費來源再補
  async function runBrave() {
    const s = st("brave_images", "Brave 圖片搜尋 API");
    s.status = "used";
    const bq = custom ? [{ q: custom, lang }] : qs;
    for (const { q, lang } of bq) {
      if (calls >= maxCalls || validCount() >= want || Date.now() > deadline - 12000) break;
      const t1 = Date.now();
      try {
        const res = await braveCall(q, { country: REGIONS[region].country, lang, count: Math.max(1,Math.min(200,Math.floor(Number(p.count) || 50))) });
        calls++; s.calls++; s.ok++; s.ms += Date.now() - t1; s.raw += res.results.length;
        const parsed = parseResults(res.results, d, theme, q);
        hidden.nsfw += parsed.nsfw; hidden.minor += parsed.minor;
        for (const b of shuffle(parsed.items, rnd)) if (add(fromBrave(b))) s.kept++;
      } catch (err) {
        const be = err as BraveError;
        s.errors++; s.ms += Date.now() - t1;
        if (be.status) { calls++; s.calls++; }
        errors.push({ engine: "brave_images", message: be.message });
        if (["invalid_key", "forbidden", "quota", "rate_limit", "disabled", "no_key", "daily_cap", "monthly_cap"].includes(be.kind)) { s.status = be.kind === "no_key" ? "not_configured" : "failed"; break; }
      }
    }
  }

  if (useBrave && (M.brave === "only" || M.brave === "first")) await runBrave();
  const active = free.filter((e: any) => e.ready);
  // 隨機性：起始頁、Flickr 排序方式依搜尋碼決定，每次搜尋看到不同的結果
  const offsets: Record<string, number> = { commons: Math.floor(rnd() * 4), openverse: Math.floor(rnd() * 4), flickr: Math.floor(rnd() * 5) };
  const flickrSort = ["relevance", "interestingness-desc", "relevance", "date-posted-desc"][Math.floor(rnd() * 4)];
  // 時間窗：從最近 1 年開始；數量不夠時逐年擴大，直到設定的上限（0＝最後不限年份）
  let years = 1, winMin = dateAgo(1);
  const windowsUsed = [1];
  type Job = { e: any; q: string; page: number; min: string; max?: string };
  const queue: Job[] = [];
  const buffer: { hit: Hit; engine: string }[] = [];
  const cfgOf = (job: Job) => ({ ...job.e.cfg, recent_years: 0, min_date: job.min, max_date: job.max, page_offset: offsets[job.e.key] || 0, sort: flickrSort,
    cc_only: job.e.key === "flickr" && (mode === "free" || mode === "hq") });
  const perEngineQs = Object.fromEntries(active.map((e: any) => [e.key, queriesForEngine(e.key, qs)]));
  const enqueue = (keys: string[], min: string, max?: string) => {
    const eng = active.filter((e: any) => keys.includes(e.key));
    const maxQ = Math.max(0, ...eng.map((e: any) => perEngineQs[e.key].length));
    for (let i = 0; i < maxQ; i++) for (const e of eng) { const q = perEngineQs[e.key][i]; if (q) queue.push({ e, q, page: firstPage, min, max }); }
  };
  enqueue(active.map((e: any) => e.key), winMin);
  const freeBudget = M.brave === "only" ? 0 : M.brave === "supplement" && useBrave ? Math.max(1, maxCalls - Math.min(3, Math.ceil(maxCalls / 4))) : maxCalls;
  const dead = new Set<string>();
  const timeLeft = () => Date.now() < deadline - 20000;
  while (calls < freeBudget && timeLeft() && validCount() < want) {
    if (!queue.length) {
      // 擴大時間窗：暫存的舊照片中符合新範圍者直接加入；Flickr／Archive 以新的年份區段繼續查詢
      const canWiden = maxYears === 0 ? years < 11 : years < maxYears;
      if (!canWiden) break;
      const prevMin = winMin;
      years++;
      winMin = years > 10 && maxYears === 0 ? "" : dateAgo(years);
      windowsUsed.push(winMin ? years : 0);
      for (let i = buffer.length - 1; i >= 0; i--) {
        const b = buffer[i];
        if (!winMin || !isOldDate(b.hit.published_at, winMin)) { const s = st(b.engine); if (add(fromHit(b.hit, d, theme))) s.kept++; buffer.splice(i, 1); }
      }
      enqueue(["flickr", "internet_archive"].filter((k) => !dead.has(k)), winMin, prevMin);
      if (!queue.length && validCount() >= want) break;
      continue;
    }
    const job = queue.shift()!;
    if (dead.has(job.e.key)) continue;
    const s = st(job.e.key, job.e.name);
    const t1 = Date.now();
    try {
      const r = await RUNNERS[job.e.key](job.q, job.page, cfgOf(job));
      calls += r.calls; s.calls += r.calls; s.ok += r.calls ? 1 : 0; s.ms += Date.now() - t1; s.raw += r.hits.length + (r.oldHits?.length || 0);
      s.old += r.old || 0; hidden.art += r.art || 0;
      for (const h of r.oldHits || []) buffer.push({ hit: h, engine: job.e.key });
      if (r.note) s.note = r.note;
      await recordEngine(job.e.key, true, r.hits.length, r.hits.map((h) => edgeOf(h)).filter(Boolean));
      await usageBump(job.e.key, r.calls, r.hits.length, 0);
      let fresh = 0, relevant = 0;
      for (const h of r.hits) {
        const it = fromHit(h, d, theme);
        if (it.themes.length) relevant++;
        if (add(it)) { fresh++; s.kept++; }
      }
      if (p.save !== false && r.hits.length && run) {
        await storeHits(r.hits.filter((h) => h.grade !== "C"), { run_id: run.id, country: region === "global" ? "global" : region, theme: STORE_THEME[theme] || theme, query: job.q, adult_source: false }).catch(() => null);
      }
      const got = r.hits.length + (r.oldHits?.length || 0);
      if (!r.exhausted && got && !(r.hits.length >= 10 && relevant / r.hits.length < 0.25)) queue.push({ ...job, page: job.page + 1 });
    } catch (err) {
      const fe = err as FetchError;
      calls++; s.calls++; s.errors++; s.ms += Date.now() - t1;
      errors.push({ engine: job.e.key, message: fe.message.slice(0, 200) });
      await recordEngine(job.e.key, false, 0, [], fe.message);
      await usageBump(job.e.key, 1, 0, 1);
      if (["blocked", "login", "denied"].includes(fe.kind) || /401|403|429/.test(fe.message)) { dead.add(job.e.key); s.status = "failed"; }
    }
  }

  const flickrE = active.find((e: any) => e.key === "flickr");
  if (flickrE && (mode === "hq" || minEdge >= 2048)) {
    const need = [...items.values()].filter((x) => x.engine === "flickr" && x.display && edgeOf(x) < Math.max(2048, minEdge)).sort((a, b) => b.score - a.score);
    const s = st("flickr");
    for (const it of need) {
      if (calls >= maxCalls || Date.now() > deadline - 15000) break;
      const id = it.key.replace("flickr:", "");
      const t1 = Date.now();
      try {
        const b = await flickrSizes(flickrE.cfg, id);
        calls++; s.calls++; s.ok++; s.ms += Date.now() - t1;
        if (b && b.w * b.h > (it.width || 0) * (it.height || 0)) { it.image_url = b.url; it.width = b.w; it.height = b.h; it.size_known = true; it.preview_url = b.preview || it.preview_url; s.upgraded = (s.upgraded || 0) + 1; }
      } catch (err) { calls++; s.calls++; s.errors++; errors.push({ engine: "flickr", message: (err as Error).message.slice(0, 200) }); break; }
    }
  }

  if (useBrave && M.brave === "supplement" && validCount() < want) await runBrave();

  const all = [...items.values()];
  // 同分時依搜尋碼打散，避免每次順序都一樣
  const jitter = new Map(all.map((x) => [x.key, rnd() * 6]));
  const sorted = all.filter(pass).sort((a, b) => (minEdge ? edgeOf(b) - edgeOf(a) : 0) || (b.score + jitter.get(b.key)!) - (a.score + jitter.get(a.key)!));
  // 同一網站不洗版：依分數輪流從各網站取，每輪每站最多 2 張
  const byHost = new Map<string, Item[]>();
  for (const x of sorted) { const h = x.host || x.engine; if (!byHost.has(h)) byHost.set(h, []); byHost.get(h)!.push(x); }
  const out: Item[] = [];
  while (out.length < target && byHost.size) {
    for (const [h, list] of byHost) { out.push(...list.splice(0, 2)); if (!list.length) byHost.delete(h); if (out.length >= target) break; }
  }
  out.length = Math.min(out.length, target);
  if (excludeSeen && out.length) {
    const rows = out.map((x) => ({ key: "shown:" + x.key, kind: "shown" }));
    for (let i = 0; i < rows.length; i += 500) await db().from("wp_seen").upsert(rows.slice(i, i + 500), { onConflict: "key", ignoreDuplicates: true });
  }
  for (const it of out) for (const e of it.engines) { const s = stats[e]; if (s) { s.valid++; if (edgeOf(it) >= 2048) s.hires++; } }
  const totals = {
    api_calls: calls, max_calls: maxCalls, target, candidates: Object.values(stats).reduce((a: number, s: any) => a + s.raw, 0), deduped: all.length, shown: out.length,
    filtered_by_size: all.filter((x) => !pass(x)).length, hires_1080: out.filter((x) => edgeOf(x) >= 1920).length, hires_2048: out.filter((x) => edgeOf(x) >= 2048).length,
    hires_3840: out.filter((x) => edgeOf(x) >= 3840).length, size_unknown: out.filter((x) => !x.size_known).length, inline: out.filter((x) => x.display).length,
    link_only: out.filter((x) => !x.display).length, hidden_nsfw: hidden.nsfw, hidden_minor_hint: hidden.minor, hidden_art: hidden.art, hidden_seen: hidden.seen,
    hidden_old: buffer.length, years_used: windowsUsed[windowsUsed.length - 1], max_years: maxYears, recent_years: maxYears,
    brave_cost_usd_est: Math.round((stats.brave_images?.calls || 0) * 0.005 * 1000) / 1000, elapsed_ms: Date.now() - t0,
  };
  if (run) await db().from("wp_search_runs").update({ status: "done", finished_at: new Date().toISOString(), elapsed_ms: totals.elapsed_ms, totals, per_engine: stats,
    queries: qs.map((x) => x.q), errors: errors.slice(0, 50) }).eq("id", run.id);
  return { run_id: run?.id, seed, mode, mode_label: M.label, items: out, totals, per_engine: stats, queries: qs.map((x) => x.q), errors: errors.slice(0, 20),
    note: "國家只是搜尋地區偏好，不代表人物國籍。授權照片可在站內觀看大圖；Brave 與未授權結果只顯示來源縮圖，原圖請到原站。圖片不會被下載保存。" };
}

export async function clearSeen() {
  const { count } = await db().from("wp_seen").select("key", { count: "exact", head: true }).eq("kind", "shown");
  await db().from("wp_seen").delete().eq("kind", "shown");
  return { ok: true, cleared: count || 0 };
}

export async function engineStats() {
  const month = new Date().toISOString().slice(0, 7), today = new Date().toISOString().slice(0, 10);
  const [{ data: usage }, { data: runs }, configs] = await Promise.all([
    db().from("wp_api_usage").select("*").gte("day", `${month}-01`),
    db().from("wp_search_runs").select("per_engine,finished_at").not("finished_at", "is", null).order("id", { ascending: false }).limit(40),
    engineConfigs(),
  ]);
  return configs.map(({ cfg, ...e }: any) => {
    const u = (usage || []).filter((r: any) => r.engine === e.key);
    const agg = { calls: 0, ms: 0, valid: 0 };
    for (const r of runs || []) { const s = r.per_engine?.[e.key]; if (s?.calls) { agg.calls += s.calls; agg.ms += s.ms || 0; agg.valid += s.valid ?? s.kept ?? 0; } }
    return {
      key: e.key, name: e.name, enabled: e.enabled, ready: e.ready, needs_key: e.needs_key, free_quota: e.free_quota, paid: e.paid,
      today_calls: u.filter((r: any) => r.day === today).reduce((a: number, r: any) => a + r.calls, 0),
      month_calls: u.reduce((a: number, r: any) => a + r.calls, 0), month_errors: u.reduce((a: number, r: any) => a + r.errors, 0),
      success_rate: e.calls_total ? Math.round((100 * e.calls_ok) / e.calls_total) : null,
      avg_ms: agg.calls ? Math.round(agg.ms / agg.calls) : null, valid_per_call: agg.calls ? Math.round((agg.valid / agg.calls) * 10) / 10 : null,
      avg_long_edge: e.long_edge_n ? Math.round(e.long_edge_sum / e.long_edge_n) : null, last_error: e.last_error || "", last_ok_at: e.last_ok_at,
      key_status: e.config?.key_status || (e.ready ? "untested" : "missing"), caps: e.key === "brave_images" ? { daily: e.config?.daily_cap, monthly: e.config?.monthly_cap } : null,
    };
  });
}

export async function flickrTest() {
  const configs = await engineConfigs();
  const e = configs.find((x: any) => x.key === "flickr");
  const t0 = Date.now();
  try {
    await flickrCall(e.cfg, "flickr.test.echo", { ping: "worldphotobook" });
    const j = await flickrCall(e.cfg, "flickr.photos.search", { text: "swimwear fashion", per_page: "10", media: "photos", safe_search: "1", content_type: "1", extras: "url_o,url_k,url_h,url_b,license" });
    const ph = j.photos?.photo || [];
    await db().from("wp_engines").update({ config: { ...(e.config || {}), key_status: "valid" }, last_ok_at: new Date().toISOString(), last_error: "" }).eq("key", "flickr");
    await usageBump("flickr", 2, ph.length, 0);
    return { ok: true, ms: Date.now() - t0, results: ph.length, total: Number(j.photos?.total || 0),
      large: ph.filter((p: any) => p.url_o || p.url_k || p.url_h).length, cc: ph.filter((p: any) => Number(p.license) > 0).length };
  } catch (err) {
    const fe = err as FetchError;
    const invalid = fe.kind === "login" || /Invalid API Key|100/.test(fe.message);
    await db().from("wp_engines").update({ config: { ...(e?.config || {}), key_status: invalid ? "invalid" : "error" }, last_error: fe.message.slice(0, 300) }).eq("key", "flickr");
    return { ok: false, error: invalid ? "Flickr API 金鑰無效，請確認後重新貼上。" : fe.message };
  }
}
export { RELIABLE };
