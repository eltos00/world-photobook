// 人物詳細資料：維基百科介紹、公開身材數據（僅採用公開來源明載的數值，不做任何推測）、出版寫真集書目
// 來源皆為免費公開 API：Wikipedia、Wikidata、國立國會圖書館 NDL Search、Google Books、openBD
import { XMLParser } from "npm:fast-xml-parser@4.5.1";
import { db } from "./db.ts";
import { safeFetch } from "./net.ts";
import { norm, titleNorm } from "./text.ts";

const WIKI_LANGS = ["zh", "ja", "ko", "en"] as const;
type Lang = typeof WIKI_LANGS[number];

async function wikiApi(lang: string, params: Record<string, string>) {
  const r = await safeFetch(`https://${lang}.wikipedia.org/w/api.php`, { robots: false, minIntervalMs: 300, retries: 1,
    params: { ...params, format: "json", formatversion: "2", redirects: "1" } });
  return r.json();
}

async function wikitext(lang: string, title: string, section?: number): Promise<string> {
  const p: Record<string, string> = { action: "parse", page: title, prop: "wikitext" };
  if (section !== undefined) p.section = String(section);
  const j = await wikiApi(lang, p);
  return j.parse?.wikitext || "";
}

async function summary(lang: string, title: string): Promise<{ extract: string; url: string } | null> {
  const headers: Record<string, string> = lang === "zh" ? { "Accept-Language": "zh-tw" } : {};
  const r = await safeFetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`,
    { robots: false, minIntervalMs: 300, retries: 1, headers });
  const j = r.json();
  if (!j.extract) return null;
  return { extract: String(j.extract).slice(0, 2000), url: j.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}` };
}

// ------------------------------------------------------------ 維基語法清理
function clean(v: string) {
  return (v || "")
    .replace(/<ref[^>]*\/>/gi, "").replace(/<ref[\s\S]*?<\/ref>/gi, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\{\{(?:lang|Lang|en|ja|nihongo)\|[^|}]*\|([^}]*)\}\}/g, "$1")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}/g, "").replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
}

export function infoboxParams(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  // 只取第一個資訊框（摘要段）中的「| 欄位 = 值」
  for (const m of text.matchAll(/^\s*\|\s*([^=\n|]+?)\s*=\s*(.*)$/gm)) {
    const k = m[1].trim();
    if (!(k in out)) out[k] = m[2].trim();
  }
  return out;
}

const num = (s: string) => { const m = (s || "").match(/(\d{2,3}(?:\.\d)?)/); return m ? Number(m[1]) : null; };

export interface Measurements {
  height_cm?: number; bust_cm?: number; waist_cm?: number; hip_cm?: number; cup?: string;
  sources: { name: string; url: string }[]; note?: string;
}

// 日文維基百科資訊框（身長、スリーサイズ、カップ等）
export function fromJaInfobox(params: Record<string, string>): Partial<Measurements> {
  const get = (re: RegExp) => { for (const [k, v] of Object.entries(params)) if (re.test(k)) { const c = clean(v); if (c) return c; } return ""; };
  const r: Partial<Measurements> = {};
  const h = num(get(/^身長$/)); if (h && h >= 130 && h <= 200) r.height_cm = h;
  const three = get(/スリーサイズ|3サイズ|^サイズ$/);
  const nums = (three.match(/\d{2,3}(?:\.\d)?/g) || []).map(Number);
  if (nums.length >= 3) { r.bust_cm = nums[0]; r.waist_cm = nums[1]; r.hip_cm = nums[2]; }
  const b = num(get(/^バスト$|^胸囲$/)), w = num(get(/^ウエスト$/)), hp = num(get(/^ヒップ$/));
  if (b) r.bust_cm = b; if (w) r.waist_cm = w; if (hp) r.hip_cm = hp;
  const cup = get(/カップ/).match(/\b([A-K])\b|([A-K])\s*カップ/i);
  if (cup) r.cup = (cup[1] || cup[2]).toUpperCase();
  if (!r.cup) { const c2 = three.match(/\(([A-K])\)|（([A-K])）/i); if (c2) r.cup = (c2[1] || c2[2]).toUpperCase(); }
  // 合理範圍檢查（避免把年份、體重等誤認為三圍）
  for (const k of ["bust_cm", "hip_cm"] as const) if (r[k] && (r[k]! < 60 || r[k]! > 130)) delete r[k];
  if (r.waist_cm && (r.waist_cm < 45 || r.waist_cm > 100)) delete r.waist_cm;
  return r;
}

// 英文維基百科資訊框（Infobox model：height、measurements）
export function fromEnInfobox(params: Record<string, string>): Partial<Measurements> {
  const r: Partial<Measurements> = {};
  const hRaw = params["height"] || "";
  const m = hRaw.match(/\|\s*m\s*=\s*([\d.]+)/) || hRaw.match(/([\d.]+)\s*m\b/);
  const cm = hRaw.match(/\|\s*cm\s*=\s*(\d+)/) || hRaw.match(/(\d{3})\s*cm/);
  if (cm) r.height_cm = Number(cm[1]); else if (m) r.height_cm = Math.round(Number(m[1]) * 100);
  if (r.height_cm && (r.height_cm < 130 || r.height_cm > 200)) delete r.height_cm;
  const meas = clean(params["measurements"] || "");
  const mm = meas.match(/(\d{2,3})\s*([A-K]{1,2})?\s*[-–]\s*(\d{2,3})\s*[-–]\s*(\d{2,3})\s*(cm|in)?/i);
  if (mm) {
    const toCm = (x: number) => (/in/i.test(mm[5] || "") || x < 50 ? Math.round(x * 2.54) : x);
    r.bust_cm = toCm(Number(mm[1])); r.waist_cm = toCm(Number(mm[3])); r.hip_cm = toCm(Number(mm[4]));
    if (mm[2]) r.cup = mm[2].toUpperCase();
  }
  return r;
}

// ------------------------------------------------------------ 寫真集書目
export interface BookCand {
  title: string; title_original?: string; publisher?: string; published_at?: string; isbn?: string; photographer?: string;
  cover_url?: string; source: string; source_url?: string; preview_url?: string; free_status?: string;
}

const PHOTOBOOK_HEAD = /写真集|寫真集|フォトブック|Photo ?books?|화보/i;
const PHOTOBOOK_WORD = /写真集|寫真集|写真|フォトブック|photo ?book|photobook|화보|寫真|グラビア/i;

function parseDate(s: string): string {
  const m = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?/) || s.match(/(\d{4})[./-](\d{1,2})(?:[./-](\d{1,2}))?/);
  if (m) return [m[1], m[2].padStart(2, "0"), m[3] ? m[3].padStart(2, "0") : ""].filter(Boolean).join("-");
  const y = s.match(/\b(19[5-9]\d|20[0-4]\d)\b/);
  return y ? y[1] : "";
}
function parseIsbn(s: string) {
  const m = s.replace(/\{\{ISBN2?\|([^}]+)\}\}/gi, "ISBN $1").match(/ISBN[\s:：]*((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dX])/i);
  return m ? m[1].replace(/[\s-]/g, "") : "";
}

// 解析維基百科「写真集」章節中的條列項目
export function booksFromWikitext(text: string, lang: string, pageUrl: string): BookCand[] {
  const lines = text.split("\n");
  const out: BookCand[] = [];
  let inSec = false, level = 0;
  for (const raw of lines) {
    const h = raw.match(/^(={2,6})\s*(.*?)\s*\1\s*$/);
    if (h) {
      const lv = h[1].length;
      if (PHOTOBOOK_HEAD.test(h[2]) && !/デジタル写真集以外/.test(h[2])) { inSec = true; level = lv; continue; }
      if (inSec && lv <= level) inSec = false;
      continue;
    }
    if (!inSec) continue;
    const line = raw.trim();
    if (!/^[*#]/.test(line)) continue;
    const body = line.replace(/^[*#:]+\s*/, "");
    const t = body.match(/『([^』]{2,120})』/) || body.match(/「([^」]{2,120})」/) || body.match(/''([^']{2,120})''/) || body.match(/《([^》]{2,120})》/);
    if (!t) continue;
    const title = clean(t[1]);
    if (!title) continue;
    const after = clean(body.slice((t.index || 0) + t[0].length));
    const pub = (after.match(/[（(]\s*([^、,，）)\d][^、,，）)]{0,40})/) || [])[1] || "";
    const ph = (after.match(/(?:撮影|写真|photographer|攝影)\s*[：:・]?\s*([^、,，）)]{1,30})/i) || [])[1] || "";
    out.push({ title, title_original: title, publisher: pub.trim(), published_at: parseDate(after), isbn: parseIsbn(body),
      photographer: ph.trim(), source: `wikipedia_${lang}`, source_url: pageUrl });
  }
  return out;
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });
const arr = (v: any) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const txt = (v: any): string => (v === undefined || v === null ? "" : typeof v === "object" ? String(v["#text"] ?? "") : String(v));

// 國立國會圖書館 NDL Search（OpenSearch，免費）
async function ndlBooks(names: string[]): Promise<BookCand[]> {
  const out: BookCand[] = [];
  const name = names.find((n) => /[぀-ヿ一-鿿]/.test(n)) || names[0];
  if (!name) return out;
  const r = await safeFetch("https://ndlsearch.ndl.go.jp/api/opensearch", { robots: false, retries: 1, minIntervalMs: 1000,
    params: { any: `${name} 写真集`, cnt: "40", mediatype: "books" } });
  const j = xml.parse(r.text());
  const nn = norm(name).replace(/\s/g, "");
  for (const it of arr(j.rss?.channel?.item)) {
    const title = txt(it.title) || txt(it["dc:title"]);
    const creators = arr(it["dc:creator"]).map(txt).join(" ") + " " + arr(it.author).map(txt).join(" ");
    const blob = norm(title + " " + creators).replace(/\s/g, "");
    if (!blob.includes(nn)) continue;
    const subj = arr(it["dc:subject"]).map(txt).join(" ") + " " + txt(it.description) + " " + title;
    if (!PHOTOBOOK_WORD.test(subj)) continue;
    const ids = arr(it["dc:identifier"]);
    const isbn = (ids.find((x: any) => /ISBN/i.test(String(x?.["@xsi:type"] || ""))) && txt(ids.find((x: any) => /ISBN/i.test(String(x?.["@xsi:type"] || ""))))) || "";
    out.push({ title: title.replace(/\s*:\s*.*写真集.*$/, (m) => m), publisher: arr(it["dc:publisher"]).map(txt)[0] || "",
      published_at: parseDate(txt(it["dcterms:issued"]) || txt(it["dc:date"]) || txt(it.pubDate)), isbn: isbn.replace(/[-\s]/g, ""),
      source: "ndl", source_url: txt(it.link) || txt(it.guid) });
  }
  return out;
}

// Google Books（免費，含試閱狀態）
async function googleBooks(names: string[]): Promise<BookCand[]> {
  const out: BookCand[] = [];
  const tried = new Set<string>();
  for (const name of names.filter(Boolean).slice(0, 2)) {
    if (tried.has(name)) continue;
    tried.add(name);
    const word = /[぀-ヿ]/.test(name) ? "写真集" : /[가-힯]/.test(name) ? "화보집" : /[一-鿿]/.test(name) ? "寫真集" : "photobook";
    let j: any;
    try {
      const r = await safeFetch("https://www.googleapis.com/books/v1/volumes", { robots: false, retries: 1, minIntervalMs: 800,
        params: { q: `"${name}" ${word}`, maxResults: "40", printType: "books" } });
      j = r.json();
    } catch { continue; }
    const nn = norm(name).replace(/\s/g, "");
    for (const it of j.items || []) {
      const v = it.volumeInfo || {};
      const blob = norm([v.title, v.subtitle, ...(v.authors || [])].join(" ")).replace(/\s/g, "");
      if (!blob.includes(nn)) continue;
      const kind = [v.title, v.subtitle, ...(v.categories || []), v.description || ""].join(" ");
      if (!PHOTOBOOK_WORD.test(kind) && !(v.categories || []).some((c: string) => /photograph/i.test(c))) continue;
      const isbn = (v.industryIdentifiers || []).find((x: any) => x.type === "ISBN_13")?.identifier || (v.industryIdentifiers || []).find((x: any) => x.type === "ISBN_10")?.identifier || "";
      const view = it.accessInfo?.viewability || "";
      out.push({ title: [v.title, v.subtitle].filter(Boolean).join(" "), publisher: v.publisher || "", published_at: v.publishedDate || "", isbn,
        cover_url: (v.imageLinks?.thumbnail || "").replace(/^http:/, "https:"), source: "google_books", source_url: v.infoLink || "",
        preview_url: view === "PARTIAL" || view === "ALL_PAGES" ? (v.previewLink || "").replace(/^http:/, "https:") : "",
        free_status: view === "ALL_PAGES" ? "full_free" : view === "PARTIAL" ? "free_preview" : "unconfirmed" });
    }
  }
  return out;
}

// openBD：以 ISBN 補書封與出版資料（日本書籍，免費）
async function openbd(isbns: string[]): Promise<Record<string, any>> {
  const list = [...new Set(isbns.filter((x) => /^\d{10}(\d{3})?$/.test(x)))].slice(0, 100);
  if (!list.length) return {};
  try {
    const r = await safeFetch("https://api.openbd.jp/v1/get", { robots: false, retries: 1, params: { isbn: list.join(",") } });
    const out: Record<string, any> = {};
    for (const x of r.json() || []) if (x?.summary?.isbn) out[x.summary.isbn] = x.summary;
    return out;
  } catch { return {}; }
}

const bookKey = (t: string) => titleNorm(t).replace(/(写真集|寫真集|フォトブック|photobook|photo ?book|デジタル)/gi, "") || titleNorm(t);

// ------------------------------------------------------------ 主流程
export async function enrichPerson(personId: number): Promise<any> {
  const { data: p } = await db().from("wp_people").select("*").eq("id", personId).single();
  if (!p) throw new Error("人物不存在");
  if (p.age_status !== "confirmed_adult") throw new Error("人物未經公開資料確認為成年，不建立詳細資料");
  const report: any = { person_id: personId, intro: false, measurements: false, books: 0, errors: [] as string[] };
  let sitelinks: Record<string, string> = {};
  const labels: Record<string, string> = {};
  let wdHeight: number | null = null;
  if (p.wikidata_id) {
    try {
      const r = await safeFetch("https://www.wikidata.org/w/api.php", { robots: false, minIntervalMs: 300, params: {
        action: "wbgetentities", ids: p.wikidata_id, format: "json", props: "labels|sitelinks|claims",
        sitefilter: "zhwiki|jawiki|kowiki|enwiki", languages: "zh-tw|zh-hant|zh-hk|zh|zh-hans|zh-cn|ja|ko|en|th|vi|ru|fr|de|es|it|pt|id" } });
      const e = r.json().entities?.[p.wikidata_id] || {};
      for (const [k, v] of Object.entries<any>(e.sitelinks || {})) sitelinks[k.replace(/wiki$/, "")] = v.title;
      for (const [k, v] of Object.entries<any>(e.labels || {})) labels[k] = v.value;
      const hq = e.claims?.P2048?.[0]?.mainsnak?.datavalue?.value;
      if (hq?.amount) { const a = Math.abs(Number(hq.amount)); wdHeight = /Q11573$/.test(hq.unit || "") ? Math.round(a * 100) : /Q174728$/.test(hq.unit || "") ? Math.round(a) : null; }
    } catch (e) { report.errors.push(`Wikidata：${(e as Error).message}`); }
  }

  // 介紹：優先中文維基（繁體轉換），否則以原文保存，前端可用本機 AI 翻譯
  let intro = "", introLang = "", introUrl = "", introSrc = "";
  // 介紹語言順序：中文 → 本人母語（日、韓）→ 英文 → 其他
  const native = ({ jp: "ja", kr: "ko" } as Record<string, string>)[p.nationality || ""] || "";
  const order = [...new Set(["zh", native, "en", ...WIKI_LANGS].filter(Boolean))] as Lang[];
  for (const lang of order) {
    const t = sitelinks[lang];
    if (!t) continue;
    try { const s = await summary(lang, t); if (s?.extract) { intro = s.extract; introLang = lang === "zh" ? "zh-tw" : lang; introUrl = s.url; introSrc = `${lang}.wikipedia.org`; break; } }
    catch (e) { report.errors.push(`${lang} 維基介紹：${(e as Error).message}`); }
  }

  // 公開身材數據：日文維基 → 英文維基 → Wikidata 身高
  const meas: Measurements = { sources: [] };
  const books: BookCand[] = [];
  for (const lang of ["ja", "en", "zh", "ko"] as Lang[]) {
    const t = sitelinks[lang];
    if (!t) continue;
    try {
      const full = await wikitext(lang, t);
      const head = full.split(/\n==[^=]/)[0];
      const params = infoboxParams(head);
      const m = lang === "ja" ? fromJaInfobox(params) : lang === "en" ? fromEnInfobox(params) : {};
      const url = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;
      let used = false;
      for (const k of ["height_cm", "bust_cm", "waist_cm", "hip_cm", "cup"] as const) {
        if ((m as any)[k] && !(meas as any)[k]) { (meas as any)[k] = (m as any)[k]; used = true; }
      }
      if (used) meas.sources.push({ name: `${lang}.wikipedia.org`, url });
      books.push(...booksFromWikitext(full, lang, url));
    } catch (e) { report.errors.push(`${lang} 維基條目：${(e as Error).message}`); }
  }
  if (!meas.height_cm && wdHeight && wdHeight >= 130 && wdHeight <= 200) {
    meas.height_cm = wdHeight;
    meas.sources.push({ name: "Wikidata", url: `https://www.wikidata.org/wiki/${p.wikidata_id}` });
  }
  meas.note = "數值取自公開來源原文，未經推測；不同來源或時期可能不同。";

  // 書目：維基百科章節 + NDL + Google Books
  const names = [labels.ja, p.name_original, labels["zh-tw"] || labels.zh || p.name_zh, labels.ko, labels.en || p.name_en].filter(Boolean) as string[];
  try { books.push(...await ndlBooks(names)); } catch (e) { report.errors.push(`NDL：${(e as Error).message}`); }
  try { books.push(...await googleBooks([labels.ja || p.name_original || "", labels.en || p.name_en || "", p.name_zh].filter(Boolean))); }
  catch (e) { report.errors.push(`Google Books：${(e as Error).message}`); }

  // 合併同一本書（依書名正規化）
  const merged = new Map<string, any>();
  for (const b of books) {
    const k = bookKey(b.title);
    if (!k || k.length < 2) continue;
    const cur = merged.get(k) || { title: b.title, title_original: b.title_original || b.title, sources: [] as string[] };
    for (const f of ["publisher", "published_at", "isbn", "photographer", "cover_url", "source_url", "preview_url"] as const) if (!cur[f] && (b as any)[f]) cur[f] = (b as any)[f];
    if (b.free_status && b.free_status !== "unconfirmed") cur.free_status = b.free_status;
    if (!cur.sources.includes(b.source)) cur.sources.push(b.source);
    merged.set(k, cur);
  }
  const bd = await openbd([...merged.values()].map((b) => b.isbn || ""));
  const now = new Date().toISOString();
  const rows = [...merged.entries()].slice(0, 120).map(([k, b]) => {
    const s = b.isbn ? bd[b.isbn] : null;
    return {
      person_id: personId, title: String(b.title).slice(0, 300), title_norm: k.slice(0, 300), title_original: String(b.title_original || "").slice(0, 300),
      publisher: String(b.publisher || s?.publisher || "").slice(0, 120), published_at: String(b.published_at || parseDate(s?.pubdate || "") || "").slice(0, 20),
      isbn: String(b.isbn || ""), photographer: String(b.photographer || "").slice(0, 120), cover_url: String(b.cover_url || s?.cover || ""),
      sources: b.sources, source_url: String(b.source_url || ""), preview_url: String(b.preview_url || ""), free_status: b.free_status || "unconfirmed",
      search_text: norm([b.title, b.title_original, b.publisher, b.isbn, p.name_zh, p.name_original, p.name_en].filter(Boolean).join(" | ")), updated_at: now,
    };
  });
  if (rows.length) {
    const { error } = await db().from("wp_person_photobooks").upsert(rows, { onConflict: "person_id,title_norm" });
    if (error) report.errors.push(`書目寫入：${error.message}`);
  }
  report.books = rows.length;

  const hasMeas = !!(meas.height_cm || meas.bust_cm || meas.cup);
  const measurements = { ...(hasMeas ? meas : {}),
    ...(Array.isArray(p.measurements?.reference_observations) ? { reference_observations: p.measurements.reference_observations } : {}),
  };
  const aliases = [...new Set([...(p.aliases || []), ...Object.values(labels)])].slice(0, 60);
  await db().from("wp_people").update({
    intro, intro_lang: introLang, intro_url: introUrl, intro_source: introSrc,
    measurements, labels, aliases, profile_fetched_at: now, profile_error: report.errors.join("；").slice(0, 1000),
    search_text: norm([p.name_zh, p.name_original, p.name_en, aliases.join(" ")].join(" | ")).slice(0, 6000),
  }).eq("id", personId);
  report.intro = !!intro;
  report.measurements = hasMeas;
  return report;
}

export async function enrichPending(limit = 2, deadline = Date.now() + 30000) {
  const { data } = await db().from("wp_people").select("id").is("profile_fetched_at", null).eq("age_status", "confirmed_adult")
    .is("merged_into", null).not("wikidata_id", "is", null).order("id").limit(limit);
  const done: any[] = [];
  for (const r of data || []) {
    if (Date.now() > deadline) break;
    try { done.push(await enrichPerson(r.id)); } catch (e) {
      await db().from("wp_people").update({ profile_fetched_at: new Date().toISOString(), profile_error: (e as Error).message.slice(0, 500) }).eq("id", r.id);
    }
  }
  return done;
}
