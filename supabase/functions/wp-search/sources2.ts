// V2.6 網站來源自動修復與多層探索：RSS/Atom 自動偵測 → 官方 API → Sitemap → Brave 指定網域搜尋
// 技術連線成功 ≠ 允許自動蒐集 ≠ 允許站內展示，三者分開判斷；不繞過 robots.txt、登入、CAPTCHA 或付費牆
import { XMLParser } from "npm:fast-xml-parser@4.5.1";
import { db } from "./db.ts";
import { FetchError, safeFetch } from "./net.ts";
import { ART, dictionary, SENSITIVE, themesOf } from "./text.ts";
import { engineConfigs, imageKey, licenses, RUNNERS, storeHits } from "./engines.ts";
import { BraveError, braveCall, parseResults } from "./brave.ts";

const UA_TOKEN = "worldphotobook";
export const STATUS_LABEL: Record<string, string> = {
  ok: "正常運作", ok_no_new: "RSS 正常但無新項目", feed_url_bad: "RSS 網址錯誤", feed_unsupported: "RSS 格式不支援", no_feed: "網站未提供 RSS",
  timeout: "連線逾時", forbidden: "403 存取限制", rate_limited: "429 請求過多", brave_fallback: "Brave 備援搜尋可用", origin_only: "僅支援原站瀏覽",
  pending_permission: "等待來源權限確認", api_unauthorized: "API 拒絕匿名請求", disabled: "已停用", pending: "等待驗證",
};
const FIX_HINT: Record<string, string> = {
  feed_url_bad: "按「重新偵測」自動尋找正確的 RSS 網址，或手動貼上訂閱網址。",
  feed_unsupported: "此網址不是 RSS/Atom（可能是網頁），按「重新偵測」尋找真正的訂閱網址。",
  no_feed: "網站沒有公開 RSS：可改用 Sitemap 或「Brave 指定網站搜尋」。",
  timeout: "網站回應過慢，系統會依退避排程自動重試；也可稍後手動更新。",
  forbidden: "網站拒絕程式存取（不會嘗試繞過），請改用 Brave 指定網站搜尋或到原站瀏覽。",
  rate_limited: "來源暫時限流，已延後重試，不會連續重試浪費額度。",
  brave_fallback: "RSS／Sitemap 都無法使用，但 Brave 指定網站搜尋可取得結果（需手動執行，避免消耗額度）。",
  origin_only: "robots.txt 不允許自動讀取，只能前往原站瀏覽。",
  pending_permission: "連線正常；請在編輯中確認網站條款允許自動讀取公開索引後再啟用自動蒐集。",
  api_unauthorized: "API 拒絕這種匿名請求（例如每頁數量超過限制），已改為符合匿名限制的請求，按「自動修復」重新測試。",
};

// ------------------------------------------------------------ 基礎：編碼、robots.txt、抓取
function decode(bytes: Uint8Array, ct: string) {
  let cs = /charset=["']?([\w-]+)/i.exec(ct || "")?.[1];
  if (!cs) {
    const head = new TextDecoder("latin1").decode(bytes.slice(0, 600));
    cs = /encoding=["']([\w-]+)/i.exec(head)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  try { return new TextDecoder((cs || "utf-8").toLowerCase()).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
const robotsCache = new Map<string, { allow: string[]; disallow: string[]; sitemaps: string[] } | null>();
async function robots(origin: string) {
  if (robotsCache.has(origin)) return robotsCache.get(origin)!;
  let out: { allow: string[]; disallow: string[]; sitemaps: string[] } | null = null;
  try {
    const r = await safeFetch(origin + "/robots.txt", { retries: 0, timeoutMs: 10000, maxBytes: 512 * 1024 });
    const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
    let cur: any = null, lastAgent = false;
    const sitemaps: string[] = [];
    for (const raw of decode(r.bytes, "").split(/\r?\n/)) {
      const m = raw.replace(/#.*/, "").trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
      if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "sitemap") { sitemaps.push(v); continue; }
      if (k === "user-agent") { if (!cur || !lastAgent) { cur = { agents: [], allow: [], disallow: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastAgent = true; }
      else { lastAgent = false; if (cur && k === "allow" && v) cur.allow.push(v); if (cur && k === "disallow" && v) cur.disallow.push(v); }
    }
    const g = groups.find((x) => x.agents.some((a) => a.includes(UA_TOKEN))) || groups.find((x) => x.agents.includes("*"));
    out = { allow: g?.allow || [], disallow: g?.disallow || [], sitemaps };
  } catch { out = null; }
  robotsCache.set(origin, out);
  return out;
}
async function allowed(u: string) {
  const x = new URL(u);
  const r = await robots(x.origin);
  if (!r) return true;
  const path = x.pathname + x.search;
  const len = (p: string) => { const re = new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")); return re.test(path) ? p.length : -1; };
  const a = Math.max(-1, ...r.allow.map(len)), d = Math.max(-1, ...r.disallow.map(len));
  return d < 0 || a >= d;
}
async function get(u: string, maxBytes = 6 * 1024 * 1024) {
  if (!(await allowed(u))) throw new FetchError("robots", `robots.txt 不允許讀取：${u}`);
  const r = await safeFetch(u, { retries: 0, timeoutMs: 15000, maxBytes, headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5" } });
  const ct = r.headers.get("content-type") || "";
  return { url: r.url, status: r.status, ct, text: decode(r.bytes, ct) };
}
function classify(e: any): string {
  const m = String(e?.message || "");
  if (e?.kind === "robots") return "origin_only";
  if (/^403|拒絕存取/.test(m) || e?.kind === "denied" || e?.kind === "captcha") return "forbidden";
  if (/^429/.test(m)) return "rate_limited";
  if (/^401|未授權/.test(m) || e?.kind === "login") return "api_unauthorized";
  if (/abort|timed? ?out|逾時/i.test(m)) return "timeout";
  if (/^404|^410/.test(m)) return "feed_url_bad";
  return "timeout";
}
const isFeedText = (t: string) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(rss|feed|rdf:RDF)[\s>]/i.test(t.slice(0, 3000).replace(/^﻿/, ""));
const isHtml = (ct: string, t: string) => /html/i.test(ct) || /^\s*<!doctype html|^\s*<html/i.test(t.slice(0, 500));
const abs = (u: string, base: string) => { try { return new URL(u.replace(/&amp;/g, "&"), base).href; } catch { return ""; } };

// ------------------------------------------------------------ 第一層：RSS／Atom 偵測與解析
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text", removeNSPrefix: false, processEntities: true });
const arr = (v: any) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v: any): string => (v === undefined || v === null ? "" : typeof v === "object" ? String(v["#text"] ?? v["@href"] ?? "") : String(v));
const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

export interface FeedItem { title: string; link: string; date: string; summary: string; categories: string[]; images: { url: string; w?: number; h?: number; caption?: string }[] }
export function parseFeed(text: string, base: string): { kind: string; title: string; items: FeedItem[] } {
  const j = xml.parse(text);
  const kind = j.rss ? "RSS 2.0" : j.feed ? "Atom" : j["rdf:RDF"] ? "RSS 1.0 (RDF)" : "";
  if (!kind) throw new FetchError("unsupported", "不是 RSS／Atom 格式");
  const ch = j.rss?.channel || j.feed || j["rdf:RDF"]?.channel || {};
  const raw = arr(j.rss?.channel?.item).concat(arr(j.feed?.entry)).concat(arr(j["rdf:RDF"]?.item));
  const items: FeedItem[] = [];
  for (const it of raw) {
    let link = txt(it.link);
    if (Array.isArray(it.link)) link = (it.link.find((l: any) => !l["@rel"] || l["@rel"] === "alternate") || it.link[0])?.["@href"] || txt(it.link[0]);
    else if (typeof it.link === "object" && it.link?.["@href"]) link = it.link["@href"];
    link = abs(link || txt(it.guid) || txt(it.id), base);
    const title = strip(txt(it.title));
    if (!link || !title) continue;
    const html = txt(it["content:encoded"]) || txt(it.content) || txt(it.description) || txt(it.summary);
    const images: FeedItem["images"] = [];
    const push = (u: string, w?: any, h?: any, caption = "") => { const a = abs(u, link); if (a && /^https?:/.test(a) && !images.some((x) => x.url === a)) images.push({ url: a, w: Number(w) || undefined, h: Number(h) || undefined, caption }); };
    const media = [...arr(it["media:content"]), ...arr(it["media:group"]).flatMap((g: any) => arr(g["media:content"]))];
    for (const m of media) if (!m["@medium"] || m["@medium"] === "image" || /image/.test(m["@type"] || "")) push(m["@url"], m["@width"], m["@height"], strip(txt(m["media:description"]) || txt(m["media:title"])));
    for (const m of arr(it["media:thumbnail"])) push(m["@url"], m["@width"], m["@height"]);
    for (const e of arr(it.enclosure)) if (/^image\//.test(e["@type"] || "") || /\.(jpe?g|png|webp)(\?|$)/i.test(e["@url"] || "")) push(e["@url"]);
    for (const m of html.matchAll(/<img[^>]+?(?:data-src|src)=["']([^"']+)["'][^>]*>/gi)) {
      const w = /width=["']?(\d+)/i.exec(m[0])?.[1], h = /height=["']?(\d+)/i.exec(m[0])?.[1];
      if (!/(pixel|spacer|1x1|feeds\.feedburner|gravatar|emoji|icon)/i.test(m[1])) push(m[1], w, h, /alt=["']([^"']*)/i.exec(m[0])?.[1] || "");
    }
    const pd = new Date(txt(it.pubDate || it.published || it.updated || it["dc:date"] || ""));
    items.push({ title: title.slice(0, 300), link, date: isNaN(pd.getTime()) ? "" : pd.toISOString().slice(0, 10), summary: strip(html).slice(0, 500),
      categories: arr(it.category).map((c: any) => strip(txt(c) || c?.["@term"] || "")).filter(Boolean).slice(0, 20), images: images.slice(0, 40) });
  }
  return { kind, title: strip(txt(ch.title)), items };
}

export async function detectFeeds(site: string) {
  const checks: any = { notes: [] as string[] };
  const found: { url: string; title: string; kind: string; items: number; images: number }[] = [];
  const tried = new Set<string>();
  const probe = async (u: string, title = "") => {
    if (!u || tried.has(u) || found.length >= 4) return;
    tried.add(u);
    try {
      const r = await get(u, 4 * 1024 * 1024);
      if (isHtml(r.ct, r.text) && !isFeedText(r.text)) return;
      if (!isFeedText(r.text)) return;
      const f = parseFeed(r.text, r.url);
      found.push({ url: r.url, title: title || f.title, kind: f.kind, items: f.items.length, images: f.items.reduce((a, x) => a + x.images.length, 0) });
    } catch (e) { if (tried.size <= 3) checks.notes.push(`${u}：${(e as Error).message}`); }
  };
  let home: { url: string; status: number; ct: string; text: string } | null = null;
  try {
    home = await get(site, 3 * 1024 * 1024);
    checks.http_status = home.status; checks.content_type = home.ct;
    if (/g-recaptcha|hcaptcha|cf-turnstile|challenge-platform/i.test(home.text.slice(0, 200000))) { checks.captcha = true; checks.notes.push("首頁要求人機驗證（不會嘗試繞過）"); }
  } catch (e) { checks.home_error = (e as Error).message; checks.home_status = classify(e); }
  if (home && isFeedText(home.text)) await probe(home.url);
  if (home && isHtml(home.ct, home.text)) {
    checks.lang = /<html[^>]+lang=["']?([a-zA-Z-]+)/i.exec(home.text)?.[1]?.toLowerCase() || "";
    for (const m of home.text.matchAll(/<link\b[^>]*>/gi)) {
      const tag = m[0];
      if (!/rel=["']?[^"'>]*alternate/i.test(tag) || !/type=["']?application\/(rss|atom|rdf)\+xml/i.test(tag)) continue;
      const href = /href=["']([^"']+)["']/i.exec(tag)?.[1];
      await probe(abs(href || "", home.url), /title=["']([^"']*)["']/i.exec(tag)?.[1] || "");
    }
    if (!found.length) {
      const links = [...home.text.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)]
        .filter((m) => /rss|feed|atom|\.xml/i.test(m[1]) || /RSS|フィード|訂閱|구독/i.test(m[2])).slice(0, 4);
      for (const m of links) await probe(abs(m[1], home.url));
    }
  }
  if (!found.length) {
    const o = new URL(site).origin;
    for (const p of ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml", "/rss/index.xml", "/feed/rss"]) { await probe(o + p); if (found.length) break; }
  }
  const rb = await robots(new URL(site).origin);
  checks.robots = rb ? (await allowed(site) ? "allowed" : "disallowed") : "none";
  checks.sitemaps = (rb?.sitemaps || []).slice(0, 10);
  return { feeds: found.sort((a, b) => b.images - a.images || b.items - a.items), checks, home_ok: !!home };
}

// ------------------------------------------------------------ 收錄：單張照片即可（不再只接受正式相簿），不下載圖片
async function storePhotos(src: any, rows: { img: string; w?: number; h?: number; page: string; title: string; caption: string; date: string; tags: string[]; engine: string }[]) {
  const d = await dictionary();
  const lic = await licenses();
  const ln = "未授權／僅供原站觀看";
  const out = rows.map((r) => {
    const themes = themesOf(d, r.title, r.caption, r.tags.join(" | "));
    const sensitive = themes.some((t) => SENSITIVE.has(t));
    return {
      canonical_key: imageKey(r.img), image_url: r.img, thumb_url: src.cover_hotlink ? r.img : "", preview_url: "", page_url: r.page,
      width: r.w ?? null, height: r.h ?? null, ratio: r.w && r.h ? +(r.w / r.h).toFixed(4) : null, title: r.title.slice(0, 300), description: r.caption.slice(0, 600),
      photographer: "", published_at: r.date, license_id: lic[ln]?.id ?? null, license_name: ln, display_allowed: false, download_allowed: false,
      categories: themes, themes, tags: r.tags.slice(0, 40), country: src.config?.default_country || "", fmt: (r.img.match(/\.(jpe?g|png|webp)/i)?.[1] || "").toLowerCase(),
      status: "unlicensed", engine: r.engine, grade: "C", search_query: "", source_id: src.id, event: r.title.slice(0, 200),
      person_id: null, person_confirmed: false, identity_basis: "", age_review: sensitive ? (src.adult_verified_source ? "ok" : "pending") : "n/a",
    };
  }).filter((r) => r.canonical_key);
  const uniq = new Map(out.map((r) => [r.canonical_key, r]));
  const keys = [...uniq.keys()];
  const exist = new Set<string>();
  for (let i = 0; i < keys.length; i += 100) {
    const { data } = await db().from("wp_photos").select("canonical_key").in("canonical_key", keys.slice(i, i + 100));
    for (const x of data || []) exist.add(x.canonical_key);
  }
  const fresh = [...uniq.values()].filter((r) => !exist.has(r.canonical_key));
  if (fresh.length) { const { error } = await db().from("wp_photos").upsert(fresh, { onConflict: "canonical_key", ignoreDuplicates: true }); if (error) throw new Error(error.message); }
  return { added: fresh.length, duplicates: exist.size, relevant: out.filter((r) => r.themes.length).length };
}
// 攝影相關判斷：主題字典或攝影詞（寫真、グラビア、화보、photoshoot…）
// 攝影主題判斷：主題字典或明確的寫真詞；先移除網站名稱本身（例如「モデルプレス」不算「モデル」）
const PHOTO_RE = /寫真集|写真集|寫真|グラビア|水着|ビキニ|ランジェリー|화보|수영복|비키니|란제리|泳裝|比基尼|內衣|photo ?shoot|swimwear|swimsuit|bikini|lingerie|lookbook|runway/i;
const relevant = (d: any, src: any, ...t: string[]) => {
  const kws: string[] = (src.keywords || []).map((k: string) => k.toLowerCase());
  let s = t.join(" ");
  if (ART.test(s)) return false;
  for (const w of String(src.name || "").split(/[\s（）()・]+/).filter((x: string) => x.length >= 3)) s = s.split(w).join(" ");
  return themesOf(d, s).length > 0 || PHOTO_RE.test(s) || kws.some((k) => k && s.toLowerCase().includes(k));
};

async function layerRss(src: any, d: any) {
  const url = src.feed_url || "";
  if (!url) return { ok: false, status: "no_feed", message: "尚未偵測到 RSS 網址" };
  const r = await get(url);
  if (isHtml(r.ct, r.text) && !isFeedText(r.text)) return { ok: false, status: "feed_unsupported", message: `此網址回傳的是網頁（${r.ct || "未知格式"}），不是 RSS／Atom` };
  if (!isFeedText(r.text)) return { ok: false, status: "feed_unsupported", message: "內容不是 RSS 2.0／RSS 1.0／Atom" };
  const f = parseFeed(r.text, r.url);
  const filter = src.config?.filter !== false;
  const rows = [];
  let items = 0, withImg = 0;
  for (const it of f.items) {
    if (filter && !relevant(d, src, it.title, it.summary, it.categories.join(" "), ...it.images.map((x) => x.caption || ""))) continue;
    items++;
    if (it.images.length) withImg++;
    for (const im of it.images) rows.push({ img: im.url, w: im.w, h: im.h, page: it.link, title: it.title, caption: im.caption || it.summary, date: it.date, tags: it.categories, engine: "rss" });
  }
  const s = rows.length ? await storePhotos(src, rows) : { added: 0, duplicates: 0, relevant: 0 };
  return { ok: true, status: s.added ? "ok" : "ok_no_new", kind: f.kind, feed_items: f.items.length, matched: items, with_images: withImg, images: rows.length, ...s,
    message: `${f.kind}：${f.items.length} 則、符合主題 ${items} 則、照片 ${rows.length} 張（新增 ${s.added}、重複 ${s.duplicates}）` };
}

// 第三層：Sitemap（含 image:image 圖片 Sitemap）；只讀 robots.txt 允許的 Sitemap
async function layerSitemap(src: any, d: any, budget = 4) {
  const rb = await robots(new URL(src.site_url || src.base_url).origin);
  const list = [...new Set([...(rb?.sitemaps || []), ...(src.config?.sitemap ? [src.config.sitemap] : [])])];
  if (!list.length) return { ok: false, status: "no_feed", message: "robots.txt 沒有列出 Sitemap" };
  const rows: any[] = [];
  let fetched = 0, pages = 0;
  const queue = list.slice(0, 3);
  while (queue.length && fetched < budget) {
    const u = queue.shift()!;
    fetched++;
    let t: string;
    try { t = (await get(u, 8 * 1024 * 1024)).text; } catch (e) { if (fetched === 1 && !queue.length) throw e; continue; }
    const j = xml.parse(t);
    if (j.sitemapindex) {
      const subs = arr(j.sitemapindex.sitemap).map((s: any) => ({ loc: txt(s.loc), mod: txt(s.lastmod) }))
        .sort((a: any, b: any) => (/image/i.test(b.loc) ? 1 : 0) - (/image/i.test(a.loc) ? 1 : 0) || b.mod.localeCompare(a.mod));
      queue.unshift(...subs.slice(0, 2).map((s: any) => s.loc));
      continue;
    }
    for (const u2 of arr(j.urlset?.url)) {
      const loc = txt(u2.loc);
      const imgs = arr(u2["image:image"]);
      if (!imgs.length) continue;
      pages++;
      const title = strip(txt(u2["news:news"]?.["news:title"]) || imgs.map((i: any) => txt(i["image:title"])).find(Boolean) || "");
      for (const im of imgs) {
        const cap = strip(txt(im["image:caption"]) || txt(im["image:title"]));
        if (!relevant(d, src, title, cap)) continue;
        rows.push({ img: abs(txt(im["image:loc"]), loc), page: loc, title: title || cap || loc, caption: cap, date: txt(u2.lastmod).slice(0, 10), tags: [], engine: "sitemap" });
      }
      if (rows.length >= 300) break;
    }
  }
  const s = rows.length ? await storePhotos(src, rows.filter((r) => r.img)) : { added: 0, duplicates: 0, relevant: 0 };
  return { ok: rows.length > 0, status: rows.length ? (s.added ? "ok" : "ok_no_new") : "no_feed", sitemaps: fetched, pages, images: rows.length, ...s,
    message: rows.length ? `Sitemap：讀取 ${fetched} 個、含圖片頁面 ${pages}、符合主題照片 ${rows.length}（新增 ${s.added}）` : `Sitemap 已讀取 ${fetched} 個，但沒有符合主題的圖片資料` };
}

// 第二層：官方公開 API（Commons／Openverse／Internet Archive）
const API_ENGINE: Record<string, string> = { wikimedia_commons: "commons", openverse: "openverse", internet_archive: "internet_archive" };
async function layerApi(src: any, maxCalls = 3) {
  const key = API_ENGINE[src.adapter];
  if (!key) return { ok: false, status: "", message: "此網站沒有可用的官方公開圖片 API" };
  const e = (await engineConfigs()).find((x: any) => x.key === key);
  const kws: string[] = src.keywords?.length ? src.keywords : ["swimwear model photoshoot", "lingerie fashion show model", "fashion model photoshoot"];
  let added = 0, hits = 0, calls = 0;
  for (const q of kws.slice(0, maxCalls)) {
    const r = await RUNNERS[key](q, 0, e?.cfg || {});
    calls += r.calls; hits += r.hits.length;
    const s = await storeHits(r.hits, { run_id: null as any, country: "", theme: "", query: q, adult_source: !!src.adult_verified_source });
    added += s.fresh;
  }
  return { ok: true, status: added ? "ok" : "ok_no_new", calls, images: hits, added, message: `官方 API：${calls} 次請求、${hits} 張候選、新增 ${added}` };
}

// 第四層：Brave 指定網域搜尋（結果即時顯示，不寫入資料庫；依網站語言與主題產生關鍵字）
const SITE_TERMS: Record<string, string[]> = {
  ja: ["水着", "ビキニ", "グラビア", "ランジェリー"], ko: ["수영복 화보", "비키니 화보", "란제리 화보"], zh: ["泳裝", "比基尼", "內衣 寫真"],
  en: ["swimwear", "lingerie fashion", "bikini photoshoot", "swimsuit editorial"], pt: ["moda praia", "biquíni ensaio"], fr: ["maillot de bain", "lingerie mode"], es: ["bañador moda", "lencería"],
};
export function siteLang(src: any) {
  const l = String(src.config?.lang || src.last_checks?.lang || "").slice(0, 2);
  if (SITE_TERMS[l]) return l;
  const h = new URL(src.site_url || src.base_url).hostname;
  return /\.jp$/.test(h) ? "ja" : /\.kr$/.test(h) ? "ko" : /\.(tw|hk)$/.test(h) ? "zh" : /\.br$/.test(h) ? "pt" : /\.fr$/.test(h) ? "fr" : /\.(es|mx)$/.test(h) ? "es" : "en";
}
export function siteQueries(src: any) {
  const host = new URL(src.site_url || src.base_url).hostname.replace(/^www\./, "");
  const terms = src.config?.brave_terms?.length ? src.config.brave_terms : SITE_TERMS[siteLang(src)];
  return terms.map((t: string) => `site:${host} ${t}`);
}
export async function layerBrave(src: any, d: any, maxCalls = 3) {
  const qs = siteQueries(src).slice(0, Math.max(1, Math.min(10, maxCalls)));
  const lang = siteLang(src);
  const items = new Map<string, any>();
  let calls = 0, raw = 0, nsfw = 0, minor = 0;
  const errs: string[] = [];
  for (const q of qs) {
    try {
      const r = await braveCall(q, { country: "ALL", lang: lang === "ja" ? "jp" : lang === "zh" ? "zh-hant" : lang === "pt" ? "pt-br" : lang, count: 100 });
      calls++; raw += r.results.length;
      const p = parseResults(r.results, d, "", q);
      nsfw += p.nsfw; minor += p.minor;
      for (const it of p.items) if (!ART.test(`${it.title} ${it.page_url}`) && !items.has(it.image_url || it.page_url)) items.set(it.image_url || it.page_url, it);
    } catch (e) {
      const be = e as BraveError;
      if (be.status) calls++;
      errs.push(be.message);
      if (["invalid_key", "forbidden", "quota", "rate_limit", "disabled", "no_key", "daily_cap", "monthly_cap"].includes(be.kind)) break;
    }
  }
  const list = [...items.values()].sort((a, b) => b.score - a.score);
  return { ok: list.length > 0, status: list.length ? "brave_fallback" : "", calls, raw, images: list.length, hires: list.filter((x) => Math.max(x.width || 0, x.height || 0) >= 1920).length,
    hidden_nsfw: nsfw, hidden_minor_hint: minor, items: list, queries: qs.slice(0, calls || 1), errors: errs,
    message: errs.length && !list.length ? errs[0] : `Brave 指定網站搜尋：${calls} 次請求、${list.length} 張（站內只顯示來源縮圖，原圖請到原站；結果不保存）` };
}

// ------------------------------------------------------------ 執行、排程與狀態
const BACKOFF_H = [1, 3, 6, 12, 24];
async function save(src: any, patch: any) { await db().from("wp_sources").update(patch).eq("id", src.id); Object.assign(src, patch); }
async function log(id: number, level: string, message: string) { await db().from("wp_source_logs").insert({ source_id: id, level, message: message.slice(0, 2000) }); }
async function load(id: number) { const { data } = await db().from("wp_sources").select("*").eq("id", id).single(); if (!data) throw new Error("來源不存在"); data.site_url ||= data.base_url; return data; }

export async function sourceDetect(id: number) {
  const src = await load(id);
  if (API_ENGINE[src.adapter] || src.adapter === "manual") return { ok: true, message: "官方 API 來源不需要偵測 RSS" };
  const r = await detectFeeds(src.site_url);
  const feed = r.feeds[0]?.url || "";
  const methods = { rss: feed ? "available" : "none", sitemap: r.checks.sitemaps?.length ? "available" : "none", brave: "available", api: "none" };
  const status = r.checks.robots === "disallowed" ? "origin_only" : !r.home_ok ? (r.checks.home_status || "timeout") : !src.auto_collect_allowed ? "pending_permission"
    : feed ? "ok" : methods.sitemap === "available" ? "ok" : "no_feed";
  await save(src, { feed_url: feed, site_url: src.site_url, methods, last_checks: { ...r.checks, feeds: r.feeds, at: new Date().toISOString() },
    status, status_detail: feed ? `找到 ${r.feeds.length} 個訂閱網址：${r.feeds.map((f) => `${f.kind} ${f.items} 則`).join("、")}` : "首頁、alternate 連結與常見路徑都沒有找到 RSS／Atom",
    fix_hint: FIX_HINT[status] || "" });
  await log(id, "info", `重新偵測：${src.status_detail}`);
  return { ok: true, feeds: r.feeds, checks: r.checks, status, status_label: STATUS_LABEL[status] };
}

// 依序嘗試各層；任何一層失敗都不會讓整個網站被標成永久失效
export async function sourceRun(id: number, opt: { layers?: string[]; brave?: boolean; brave_max?: number; manual?: boolean; detect?: boolean } = {}) {
  const src = await load(id);
  const d = await dictionary();
  const t0 = Date.now();
  if (src.adapter === "manual") return { ok: true, message: "手動匯入來源不需要更新" };
  if (opt.detect || (!src.feed_url && !API_ENGINE[src.adapter] && !src.methods?.rss)) {
    await sourceDetect(id).catch(() => null)
    Object.assign(src, await load(id))
  }
  const report: Record<string, any> = {};
  const layers = opt.layers?.length ? opt.layers : ["api", "rss", "sitemap", ...(opt.brave ? ["brave"] : [])];
  let best = "", detail = "", added = 0, firstErr = "";
  const used: string[] = [];
  const permission = src.auto_collect_allowed;
  for (const L of layers) {
    try {
      if (L !== "brave" && !permission && !API_ENGINE[src.adapter]) { report[L] = { ok: false, status: "pending_permission", message: "尚未確認網站條款允許自動讀取" }; continue; }
      const r: any = L === "api" ? await layerApi(src) : L === "rss" ? await layerRss(src, d) : L === "sitemap" ? await layerSitemap(src, d) : await layerBrave(src, d, opt.brave_max ?? src.brave_max_calls ?? 3);
      report[L] = r;
      if (r.ok) { used.push(L); added += (r as any).added || 0; if (!best || best === "ok_no_new" || best === "brave_fallback") best = L === "brave" ? (best || "brave_fallback") : (r.status === "ok" ? "ok" : best === "ok" ? "ok" : "ok_no_new"); detail ||= r.message; }
      else if (r.status && !firstErr) firstErr = r.status;
    } catch (e) {
      const st = (e as any).kind === "unsupported" ? "feed_unsupported" : classify(e);
      report[L] = { ok: false, status: st, message: (e as Error).message.slice(0, 300) };
      firstErr ||= st;
    }
  }
  const status = best || (!permission && !API_ENGINE[src.adapter] ? "pending_permission" : firstErr || "no_feed");
  const failed = !best;
  const retries = failed ? (src.retry_count || 0) + 1 : 0;
  const now = Date.now();
  const sched = Math.max(1, Number(src.sched_hours) || 12);
  // 正常排程、失敗退避重試（1→3→6→12→24 小時，最多 5 次）、限流等待；Brave 不在自動排程中使用
  let nextKind = "scheduled", next = now + sched * 3600e3;
  if (failed && status === "rate_limited") { nextKind = "rate_limit"; next = now + 2 * 3600e3; }
  else if (failed && ["timeout"].includes(status) && retries <= BACKOFF_H.length) { nextKind = "retry"; next = now + BACKOFF_H[retries - 1] * 3600e3; }
  else if (failed) { nextKind = "scheduled"; next = now + Math.max(sched, 24) * 3600e3; }
  const brave = report.brave;
  const firstBad: any = Object.values(report).find((r: any) => !r.ok);
  await save(src, {
    status, status_detail: (detail || Object.values(report).map((r: any) => r.message).filter(Boolean).join("；")).slice(0, 600), fix_hint: FIX_HINT[status] || "",
    last_run_at: new Date().toISOString(), ...(failed ? {} : { last_success_at: new Date().toISOString() }),
    last_error: failed ? (firstErr ? STATUS_LABEL[firstErr] + "：" : "") + (firstBad?.message || "") : "",
    retry_count: retries, next_run_at: new Date(next).toISOString(), next_kind: nextKind, last_method: used.join("+") || "-",
    stats: { ...(src.stats || {}), last_added: added, last_run_ms: Date.now() - t0, ...(brave ? { brave_last: { at: new Date().toISOString(), calls: brave.calls, images: brave.images, hires: brave.hires } } : {}) },
  });
  await log(id, failed ? "warn" : "info", `${opt.manual ? "手動" : "排程"}更新：${STATUS_LABEL[status]}｜${src.status_detail}`);
  return { ok: !failed, status, status_label: STATUS_LABEL[status], fix_hint: FIX_HINT[status] || "", added, used, report, elapsed_ms: Date.now() - t0,
    next_run_at: src.next_run_at, next_kind: nextKind };
}

export async function sourceTestAll(id: number) {
  const src = await load(id);
  const out: any = { permission: { auto_collect_allowed: !!src.auto_collect_allowed, display_allowed: !!src.display_allowed, cover_hotlink: !!src.cover_hotlink,
    note: "連線成功不代表允許自動蒐集或站內展示；這兩項依你在來源設定中的確認為準" } };
  if (API_ENGINE[src.adapter]) {
    const e = (await engineConfigs()).find((x: any) => x.key === API_ENGINE[src.adapter]);
    const t0 = Date.now();
    try { const r = await RUNNERS[e.key]("fashion model", 0, e.cfg); out.api = { ok: true, ms: Date.now() - t0, results: r.hits.length }; }
    catch (err) { out.api = { ok: false, status: classify(err), message: (err as Error).message }; }
    return out;
  }
  const det = await detectFeeds(src.site_url);
  out.http = { status: det.checks.http_status ?? null, content_type: det.checks.content_type || "", error: det.checks.home_error || "" };
  out.robots = det.checks.robots;
  out.rss = det.feeds.length ? { ok: true, feeds: det.feeds } : { ok: false, message: "沒有找到 RSS／Atom" };
  out.sitemap = { ok: !!det.checks.sitemaps?.length, sitemaps: det.checks.sitemaps };
  out.brave = { ok: true, queries: siteQueries(src), estimated_calls: Math.min(src.brave_max_calls || 3, siteQueries(src).length), note: "測試不會呼叫 Brave；按「Brave 指定網站搜尋」才會使用額度" };
  // 圖片載入狀態：只讀取第一張圖片的前 64KB 確認可載入
  const first = det.feeds[0] ? await get(det.feeds[0].url).then((r) => parseFeed(r.text, r.url).items.find((x) => x.images.length)?.images[0]?.url).catch(() => "") : "";
  if (first) {
    try { const r = await safeFetch(first, { retries: 0, timeoutMs: 10000, maxBytes: 20 * 1024 * 1024 }); out.image = { ok: /^image\//.test(r.headers.get("content-type") || ""), content_type: r.headers.get("content-type") }; }
    catch (e) { out.image = { ok: false, message: (e as Error).message }; }
  }
  await save(src, { last_checks: { ...det.checks, feeds: det.feeds, tested: out, at: new Date().toISOString() } });
  return out;
}

export async function sourcesStats() {
  const { data: srcs } = await db().from("wp_sources").select("*").order("id");
  const out = [];
  for (const s of srcs || []) {
    const { data: ph } = await db().from("wp_photos").select("width,height,display_allowed,status,group_key").eq("source_id", s.id).limit(10000);
    const P = ph || [];
    const groups = new Map<string, number>();
    for (const p of P) if (p.group_key) groups.set(p.group_key, (groups.get(p.group_key) || 0) + 1);
    const { count: albums } = await db().from("wp_album_links").select("album_id", { count: "exact", head: true }).eq("source_id", s.id);
    out.push({ ...s, status_label: STATUS_LABEL[s.status] || s.status, fix_hint: s.fix_hint || FIX_HINT[s.status] || "",
      counts: { photos: P.length, albums: albums || 0, virtual_books: [...groups.values()].filter((n) => n >= 3).length,
        hires: P.filter((p: any) => Math.max(p.width || 0, p.height || 0) >= 1920).length, duplicates: P.filter((p: any) => p.status === "duplicate").length,
        inline: P.filter((p: any) => p.display_allowed).length, origin_only: P.filter((p: any) => !p.display_allowed).length, last_added: s.stats?.last_added ?? 0 } });
  }
  return { sources: out, labels: STATUS_LABEL };
}

// 一鍵修復：先估算（dry_run），確認後才執行；Brave 只有勾選時才使用且受每站上限
export async function repairAll(opt: { dry_run?: boolean; brave?: boolean; ids?: number[] }) {
  const { data } = await db().from("wp_sources").select("*").neq("adapter", "manual").order("id");
  const bad = (data || []).filter((s: any) => opt.ids?.length ? opt.ids.includes(s.id) : s.enabled && !["ok", "ok_no_new", "disabled"].includes(s.status));
  const est = bad.map((s: any) => ({ id: s.id, name: s.name, status: s.status, site_requests: API_ENGINE[s.adapter] ? 3 : 10, brave_calls: opt.brave && !API_ENGINE[s.adapter] ? Math.min(s.brave_max_calls || 3, 10) : 0 }));
  const summary = { sources: est.length, brave_calls: est.reduce((a, x) => a + x.brave_calls, 0), site_requests: est.reduce((a, x) => a + x.site_requests, 0) };
  if (opt.dry_run) return { dry_run: true, estimate: est, summary };
  const results = [];
  const end = Date.now() + 120000;
  for (const s of bad) {
    if (Date.now() > end) { results.push({ id: s.id, name: s.name, skipped: "超過單次執行時間，請再按一次繼續" }); continue; }
    try { const r = await sourceRun(s.id, { detect: true, brave: !!opt.brave && !API_ENGINE[s.adapter], manual: true }); results.push({ id: s.id, name: s.name, ok: r.ok, status: r.status_label, added: r.added, used: r.used }); }
    catch (e) { results.push({ id: s.id, name: s.name, ok: false, error: (e as Error).message }); }
  }
  return { results, summary };
}

// 排程（pg_cron 每 15 分鐘）：每次最多處理 2 個到期來源；不使用 Brave
export async function sourcesTick() {
  const { data: auto } = await db().from("wp_settings").select("value").eq("key", "auto_update").maybeSingle();
  if (auto?.value === false) return { skipped: "自動更新已關閉" };
  const { data } = await db().from("wp_sources").select("id").eq("enabled", true).neq("adapter", "manual").gt("sched_hours", 0)
    .not("status", "in", "(disabled,origin_only)").or(`next_run_at.is.null,next_run_at.lte.${new Date().toISOString()}`).order("next_run_at", { nullsFirst: true }).limit(2);
  const done = [];
  for (const r of data || []) { try { done.push(await sourceRun(r.id, {})); } catch (e) { done.push({ id: r.id, error: (e as Error).message }); } }
  return { ran: done.length, done: done.map((x: any) => ({ status: x.status, added: x.added })) };
}
