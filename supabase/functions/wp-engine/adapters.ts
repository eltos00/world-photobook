// 來源適配器：Wikimedia Commons、Internet Archive、Openverse、RSS、Sitemap、公開相簿索引頁、單一網址
import { DOMParser } from "npm:linkedom@0.18.9";
import { XMLParser } from "npm:fast-xml-parser@4.5.1";
import { detectLoginWall, FetchError, robotsAllowed, safeFetch, validateUrl } from "./net.ts";

export interface PersonCand {
  name: string; name_zh?: string; name_zh_source?: string; name_original?: string; name_en?: string; aliases?: string[];
  nationality?: string; profession?: string; wikidata_id?: string; birth_date?: string; age_status?: string;
  cover_url?: string; wikipedia_url?: string; occupations?: string[]; commons_category?: string; female?: boolean;
}
export interface PhotoCand {
  image_url: string; thumb_url?: string; page_url?: string; width?: number; height?: number; author?: string; license?: string;
  sha1?: string; title?: string; published_at?: string; event?: string; events?: string[]; description?: string; tags?: string[];
}
export interface AlbumCand {
  title: string; url: string; source_album_id?: string; title_original?: string; description?: string; cover_url?: string;
  photo_count?: number | null; published_at?: string; photographer?: string; license?: string; license_url?: string;
  free_status?: string; display_allowed?: boolean; categories?: string[]; countries?: string[]; person?: PersonCand | null;
  photos?: PhotoCand[]; age_status?: string; wikibase_item?: string;
}

const strip = (s: string) => (s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

// ------------------------------------------------------------ Wikimedia Commons
const COMMONS = "https://commons.wikimedia.org/w/api.php";
export async function commonsApi(params: Record<string, string>) {
  const r = await safeFetch(COMMONS, { params: { ...params, format: "json", formatversion: "2", maxlag: "5" }, robots: false, minIntervalMs: 1000 });
  const j = r.json();
  if (j.error) throw new FetchError("http", `Commons API：${j.error.info || j.error.code}`);
  return j;
}

export function commonsPhoto(p: any): PhotoCand | null {
  const ii = (p.imageinfo || [{}])[0];
  if (!String(ii.mime || "").startsWith("image/") || /svg|gif/i.test(ii.mime || "")) return null;
  const m = ii.extmetadata || {};
  const v = (k: string) => strip(m[k]?.value || "");
  const date = v("DateTimeOriginal").slice(0, 10);
  const cats = v("Categories").split("|").filter((c) => c && !/^(CC-|Self-published|Uploaded|Media |Files |Pages |Photographs taken|Taken with|Images with|Quality images)/i.test(c));
  return {
    image_url: ii.url, thumb_url: ii.thumburl || "", page_url: ii.descriptionurl || "", width: ii.width, height: ii.height,
    author: v("Artist").slice(0, 160), license: v("LicenseShortName"), sha1: ii.sha1 || "", title: (p.title || "").replace(/^File:/, "").replace(/\.[a-z]+$/i, ""),
    published_at: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : /^\d{4}/.test(date) ? date.slice(0, 4) : "",
    event: cats[0] || "", events: cats.slice(0, 6), tags: cats.slice(0, 40), description: v("ImageDescription").slice(0, 400),
  };
}

const II = { prop: "imageinfo", iiprop: "url|size|sha1|extmetadata|mime", iiurlwidth: "800", iiextmetadatafilter: "LicenseShortName|Artist|DateTimeOriginal|Categories|ImageDescription" };

export async function commonsCategoryFiles(title: string, limit = 50): Promise<PhotoCand[]> {
  const out: PhotoCand[] = [];
  let cont: Record<string, string> = {};
  while (out.length < limit) {
    const j = await commonsApi({ action: "query", generator: "categorymembers", gcmtitle: title, gcmtype: "file", gcmlimit: String(Math.min(50, limit)), ...II, ...cont });
    for (const p of (j.query?.pages || []).sort((a: any, b: any) => a.title.localeCompare(b.title))) {
      const ph = commonsPhoto(p);
      if (ph) out.push(ph);
    }
    if (!j.continue) break;
    cont = Object.fromEntries(Object.entries(j.continue).filter(([k]) => k !== "continue")) as any;
  }
  return out.slice(0, limit);
}

export async function commonsDepicts(qid: string, limit = 40): Promise<PhotoCand[]> {
  const j = await commonsApi({ action: "query", generator: "search", gsrsearch: `haswbstatement:P180=${qid}`, gsrnamespace: "6", gsrlimit: String(Math.min(50, limit)), ...II });
  return (j.query?.pages || []).map(commonsPhoto).filter(Boolean) as PhotoCand[];
}

// 全文搜尋檔案（可結合 haswbstatement／incategory 與主題關鍵字）
export async function commonsSearchFiles(query: string, limit = 40): Promise<PhotoCand[]> {
  const j = await commonsApi({ action: "query", generator: "search", gsrsearch: query, gsrnamespace: "6", gsrlimit: String(Math.min(50, limit)), ...II });
  return (j.query?.pages || []).map(commonsPhoto).filter(Boolean) as PhotoCand[];
}

export const THEME_QUERY = "(swimsuit OR swimwear OR bikini OR gravure OR lingerie OR beach OR photobook OR photoshoot OR 水着 OR グラビア OR 写真集 OR 수영복 OR 화보 OR 泳裝 OR 寫真)";

export async function commonsCategoryAlbum(title: string, minFiles = 4): Promise<AlbumCand | null> {
  const j = await commonsApi({ action: "query", titles: title, prop: "categoryinfo|pageprops|info", inprop: "url" });
  const page = j.query?.pages?.[0];
  if (!page || page.missing) return null;
  const files = page.categoryinfo?.files || 0;
  if (files < minFiles) return null;
  const photos = await commonsCategoryFiles(title, 24);
  if (!photos.length) return null;
  const lic = mostCommon(photos.map((p) => p.license || ""));
  const name = title.replace(/^Category:/, "");
  const dates = photos.map((p) => p.published_at || "").filter(Boolean).sort();
  return {
    title: name, title_original: name, url: page.fullurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
    source_album_id: title, cover_url: photos[0].thumb_url || photos[0].image_url, photo_count: files,
    published_at: dates[dates.length - 1] || "", photographer: mostCommon(photos.map((p) => p.author || "")),
    license: lic, license_url: "https://commons.wikimedia.org/wiki/Commons:Licensing", free_status: "full_free",
    display_allowed: true, photos, description: `Wikimedia Commons 分類：${name}`, wikibase_item: page.pageprops?.wikibase_item || "",
  };
}

export async function commonsSearchCategories(q: string, limit = 10, offset = 0): Promise<string[]> {
  const j = await commonsApi({ action: "query", list: "search", srsearch: q, srnamespace: "14", srlimit: String(limit), sroffset: String(offset) });
  return (j.query?.search || []).map((r: any) => r.title);
}

function mostCommon(a: string[]) {
  const m = new Map<string, number>();
  for (const x of a) if (x) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || "";
}

// ------------------------------------------------------------ Internet Archive
export async function iaSearch(q: string, rows = 10, sort = "publicdate desc", page = 1): Promise<AlbumCand[]> {
  const params: Record<string, string | string[]> = {
    q: `(${q}) AND mediatype:image`, rows: String(rows), page: String(page), output: "json", "sort[]": sort,
    "fl[]": ["identifier", "title", "date", "publicdate", "creator", "licenseurl", "imagecount", "description"],
  };
  const r = await safeFetch("https://archive.org/advancedsearch.php", { params, robots: false });
  const first = (v: any) => Array.isArray(v) ? v[0] : v;
  return (r.json().response?.docs || []).map((d: any) => {
    const lic = String(first(d.licenseurl) || "");
    return {
      title: String(first(d.title) || d.identifier), title_original: String(first(d.title) || ""), url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
      source_album_id: d.identifier, description: String(first(d.description) || "").slice(0, 600), cover_url: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
      photo_count: Number(d.imagecount) || null, published_at: String(first(d.date) || first(d.publicdate) || "").slice(0, 10),
      photographer: String(first(d.creator) || "").slice(0, 120), license: lic, license_url: lic, free_status: "full_free",
      display_allowed: isFreeLicense(lic),
    } as AlbumCand;
  });
}

export async function iaPhotos(ident: string, license: string): Promise<PhotoCand[]> {
  const r = await safeFetch(`https://archive.org/metadata/${encodeURIComponent(ident)}`, { robots: false });
  return (r.json().files || []).filter((f: any) => f.source === "original" && /\.(jpe?g|png|webp)$/i.test(f.name)).slice(0, 300).map((f: any) => ({
    image_url: `https://archive.org/download/${encodeURIComponent(ident)}/${encodeURIComponent(f.name)}`,
    page_url: `https://archive.org/details/${encodeURIComponent(ident)}`, width: Number(f.width) || undefined, height: Number(f.height) || undefined,
    sha1: f.sha1 || "", license,
  }));
}

// ------------------------------------------------------------ Openverse
export async function openverseSearch(q: string, token = "", minPhotos = 3): Promise<AlbumCand[]> {
  const r = await safeFetch("https://api.openverse.org/v1/images/", { params: { q, page_size: "20", mature: "false" }, robots: false,
    headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const groups = new Map<string, any[]>();
  for (const x of r.json().results || []) {
    const k = `${x.provider || x.source}|${x.creator || "未知攝影師"}`;
    groups.set(k, [...(groups.get(k) || []), x]);
  }
  const out: AlbumCand[] = [];
  for (const [k, items] of groups) {
    if (items.length < minPhotos) continue;
    const [prov, creator] = k.split("|");
    const photos = items.map((x) => ({ image_url: x.url, thumb_url: x.thumbnail, page_url: x.foreign_landing_url, width: x.width, height: x.height,
      author: x.creator || "", license: `CC ${String(x.license || "").toUpperCase()} ${x.license_version || ""}`.trim(), title: x.title || "" }));
    out.push({ title: `${creator}：${q}`, title_original: items[0].title || "", url: items[0].creator_url || items[0].foreign_landing_url,
      source_album_id: `${prov}|${creator}|${q}`, cover_url: photos[0].thumb_url || photos[0].image_url, photo_count: photos.length,
      photographer: creator, license: photos[0].license, license_url: items[0].license_url || "", free_status: "full_free", display_allowed: true,
      photos, description: (items[0].tags || []).slice(0, 15).map((t: any) => t.name).join(" ") });
  }
  return out;
}

// ------------------------------------------------------------ 通用網頁中繼資料
const PAYWALL: [string, string[]][] = [
  ["free_preview", ["試し読み", "試閱", "サンプル", "미리보기", "立ち読み", "free preview"]],
  ["free_registration", ["無料会員登録", "会員限定", "members only", "sign up to view", "註冊會員", "회원 전용"]],
  ["partial_paid", ["続きは有料", "有料会員", "premium members", "subscribe to see", "訂閱解鎖", "유료"]],
  ["paid", ["購入する", "buy now", "add to cart", "購買", "결제", "구매하기"]],
];
export function detectFreeStatus(text: string) {
  const l = (text || "").toLowerCase();
  for (const [s, ms] of PAYWALL) if (ms.some((m) => l.includes(m.toLowerCase()))) return s;
  return "unconfirmed";
}
export function isFreeLicense(l: string) {
  const s = (l || "").toLowerCase();
  return /\b(cc0|pdm?|public domain|cc[ -]by)/.test(s) || s.includes("creativecommons.org/licenses/by") || s.includes("creativecommons.org/publicdomain");
}

export function extractAlbum(url: string, html: string): AlbumCand {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const meta = (...names: string[]) => {
    for (const n of names) {
      const el = doc.querySelector(`meta[property="${n}"]`) || doc.querySelector(`meta[name="${n}"]`);
      if (el?.getAttribute("content")) return el.getAttribute("content")!.trim();
    }
    return "";
  };
  const canon = doc.querySelector('link[rel="canonical"]')?.getAttribute("href");
  let title = meta("og:title", "twitter:title") || doc.querySelector("title")?.textContent?.trim() || url;
  let cover = meta("og:image", "og:image:url", "twitter:image");
  let published = meta("article:published_time", "og:updated_time", "date", "pubdate");
  let author = meta("author", "article:author");
  let count: number | null = null;
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(s.textContent || "");
      const items = Array.isArray(data) ? data : data["@graph"] || [data];
      for (const it of items) {
        const types = [].concat(it["@type"] || []);
        published ||= String(it.datePublished || "");
        if (!cover) { const im = it.image; cover = typeof im === "string" ? im : Array.isArray(im) ? (typeof im[0] === "string" ? im[0] : im[0]?.url) : im?.url || ""; }
        if (types.some((t: string) => ["ImageGallery", "MediaGallery", "CollectionPage"].includes(t))) {
          if (typeof it.numberOfItems === "number") count = it.numberOfItems; else if (Array.isArray(it.image)) count = it.image.length;
        }
        if (!author && it.author?.name) author = it.author.name;
      }
    } catch { /* 略過格式錯誤的 JSON-LD */ }
  }
  const body = (doc.querySelector("article") || doc.querySelector("main") || doc.body)?.textContent || "";
  if (count === null) {
    const imgs = [...((doc.querySelector("article") || doc.querySelector("main") || doc).querySelectorAll("img") as any)]
      .filter((i: any) => !/(logo|icon|avatar|banner|sprite)/i.test((i.getAttribute("src") || "") + (i.getAttribute("class") || "")));
    count = imgs.length || null;
    const m = body.slice(0, 20000).match(/(?:写真|画像|photos?)\s*[：:]?\s*(\d{1,4})\s*(?:枚|장|photos?)?/i);
    if (m) count = Math.max(count || 0, Number(m[1]));
  }
  let free = detectFreeStatus(body.slice(0, 30000));
  if (free === "unconfirmed" && detectLoginWall(html)) free = "free_registration";
  const final = canon ? new URL(canon, url).href : url;
  return { title: title.slice(0, 300), title_original: title.slice(0, 300), url: final, source_album_id: final,
    description: meta("og:description", "description").slice(0, 800), cover_url: cover ? new URL(cover, url).href : "",
    photo_count: count, published_at: published.slice(0, 25), photographer: author.slice(0, 120), free_status: free, display_allowed: false };
}

export async function fetchAlbum(url: string) {
  const r = await safeFetch(url);
  if (!(r.headers.get("content-type") || "html").includes("html")) throw new FetchError("http", "不是 HTML 網頁");
  return extractAlbum(r.url, r.text());
}

// ------------------------------------------------------------ RSS / Sitemap / 索引頁
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" });
const arr = (v: any) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const txt = (v: any) => (typeof v === "object" && v !== null ? v["#text"] || v["@href"] || "" : String(v ?? ""));

export async function rssCollect(feedUrl: string, filterTerms: string[] | null, limit = 40): Promise<AlbumCand[]> {
  const r = await safeFetch(feedUrl);
  const j = xml.parse(r.text());
  const items = arr(j.rss?.channel?.item).concat(arr(j.feed?.entry)).concat(arr(j["rdf:RDF"]?.item));
  if (!items.length) throw new FetchError("http", "RSS 解析失敗或沒有項目");
  const out: AlbumCand[] = [];
  for (const it of items) {
    const title = strip(txt(it.title));
    let link = txt(it.link);
    if (!link && Array.isArray(it.link)) link = it.link.find((l: any) => l["@rel"] !== "self")?.["@href"] || "";
    if (typeof it.link === "object" && it.link?.["@href"]) link = it.link["@href"];
    if (!title || !link) continue;
    const summary = strip(txt(it.description || it.summary || it["content:encoded"] || ""));
    if (filterTerms && filterTerms.length) {
      const blob = (title + " " + summary + " " + arr(it.category).map(txt).join(" ")).toLowerCase();
      if (!filterTerms.some((t) => blob.includes(t))) continue;
    }
    const thumb = it["media:thumbnail"]?.["@url"] || arr(it["media:content"])[0]?.["@url"] ||
      arr(it.enclosure).find((e: any) => String(e["@type"] || "").startsWith("image"))?.["@url"] ||
      (String(it.description || it["content:encoded"] || "").match(/<img[^>]+src=["']([^"']+)/)?.[1] ?? "");
    const pd = new Date(txt(it.pubDate || it.published || it.updated || it["dc:date"] || ""));
    out.push({ title: title.slice(0, 300), title_original: title.slice(0, 300), url: link, source_album_id: txt(it.guid || it.id) || link,
      description: summary.slice(0, 600), cover_url: thumb, published_at: isNaN(pd.getTime()) ? "" : pd.toISOString().slice(0, 10),
      photographer: strip(txt(it.author || it["dc:creator"] || "")).slice(0, 120) });
    if (out.length >= limit) break;
  }
  return out;
}

export async function sitemapUrls(url: string, depth = 0): Promise<{ loc: string; lastmod: string }[]> {
  const r = await safeFetch(url);
  const j = xml.parse(r.text());
  if (j.sitemapindex) {
    if (depth >= 2) return [];
    const subs = arr(j.sitemapindex.sitemap).map((s: any) => ({ loc: txt(s.loc), lastmod: txt(s.lastmod) })).sort((a, b) => b.lastmod.localeCompare(a.lastmod)).slice(0, 4);
    const out = [];
    for (const s of subs) out.push(...(await sitemapUrls(s.loc, depth + 1)));
    return out;
  }
  return arr(j.urlset?.url).map((u: any) => ({ loc: txt(u.loc), lastmod: txt(u.lastmod) }));
}

export async function indexLinks(pages: string[], selector: string, include: RegExp | null): Promise<string[]> {
  const links: string[] = [];
  const host = new URL(pages[0]).hostname;
  for (const p of pages.slice(0, 6)) {
    const r = await safeFetch(p);
    const doc = new DOMParser().parseFromString(r.text(), "text/html");
    for (const a of doc.querySelectorAll(selector || "a")) {
      const href = a.getAttribute("href");
      if (!href) continue;
      const u = new URL(href, r.url); u.hash = "";
      if (u.hostname !== host || (include && !include.test(u.href)) || links.includes(u.href)) continue;
      links.push(u.href);
    }
  }
  return links;
}

export async function discoverFeeds(url: string) {
  const u = await validateUrl(url);
  const base = `${u.protocol}//${u.host}`;
  const feeds: { title: string; url: string }[] = [];
  let sitemaps: string[] = [];
  const notes: string[] = [];
  try {
    const r = await safeFetch(base + "/robots.txt", { robots: false, retries: 0 });
    sitemaps = r.text().split(/\r?\n/).filter((l) => /^sitemap:/i.test(l)).map((l) => l.split(/:(.+)/)[1].trim()).slice(0, 20);
  } catch (e) { notes.push(`robots.txt：${(e as Error).message}`); }
  try {
    const r = await safeFetch(url, { retries: 0 });
    const doc = new DOMParser().parseFromString(r.text(), "text/html");
    for (const l of doc.querySelectorAll('link[rel~="alternate"]')) {
      const t = (l.getAttribute("type") || "").toLowerCase();
      if (t.includes("rss") || t.includes("atom")) feeds.push({ title: l.getAttribute("title") || "", url: new URL(l.getAttribute("href") || "", r.url).href });
    }
    if (detectLoginWall(r.text())) notes.push("首頁偵測到登入要求");
  } catch (e) { notes.push(`首頁：${(e as Error).message}`); }
  let allowed: boolean | null = null;
  try { allowed = await robotsAllowed(u); } catch { /* 無法判斷 */ }
  return { feeds, sitemaps, notes, robots_allowed: allowed };
}
