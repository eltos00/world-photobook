// Wikidata：人物公開資料（姓名、國籍、出生日期→成年確認）與不需人名的人物自動探索（SPARQL）
import { db } from "./db.ts";
import { FetchError, safeFetch } from "./net.ts";
import type { PersonCand } from "./adapters.ts";

export const COUNTRY_QID: Record<string, string> = {
  jp: "Q17", kr: "Q884", tw: "Q865", hk: "Q8646", cn: "Q148", th: "Q869", vn: "Q881", ph: "Q928", my: "Q833", sg: "Q334",
  id: "Q252", in: "Q668", us: "Q30", ca: "Q16", gb: "Q145", fr: "Q142", de: "Q183", it: "Q38", es: "Q29", ru: "Q159",
  ua: "Q212", br: "Q155", mx: "Q96", au: "Q408",
};
const QID_COUNTRY = Object.fromEntries(Object.entries(COUNTRY_QID).map(([k, v]) => [v, k]));
const ORIG_LANG: Record<string, string[]> = {
  jp: ["ja"], kr: ["ko"], th: ["th"], vn: ["vi"], cn: ["zh-hans", "zh-cn", "zh"], tw: ["zh-tw", "zh-hant", "zh"], hk: ["zh-hk", "zh-hant", "zh"],
  ru: ["ru"], ua: ["uk"], fr: ["fr"], de: ["de"], it: ["it"], es: ["es"], br: ["pt-br", "pt"], mx: ["es"], id: ["id"], my: ["ms", "en"], ph: ["tl", "en"], in: ["hi", "en"],
};

// 職業：基本兩項為固定 QID，其餘於執行時以 Wikidata 搜尋解析並快取（避免寫死不確定的編號）
const FIXED_OCC: Record<string, string> = { model: "Q4610556", fashion_model: "Q3357567" };
const OCC_LABELS: Record<string, string> = {
  gravure_idol: "gravure idol", glamour_model: "glamour model", swimsuit_model: "swimsuit model", pinup_model: "pin-up model",
  race_queen: "race queen", cheerleader: "cheerleader", beauty_pageant: "beauty pageant contestant", actress: "actor", singer: "singer", tv_presenter: "television presenter",
};
export const CATEGORY_OCC: Record<string, string[]> = {
  gravure: ["gravure_idol"], race_queen: ["race_queen"], cheerleader: ["cheerleader"], swimsuit: ["swimsuit_model", "model"],
  bikini: ["swimsuit_model", "glamour_model", "model"], lingerie: ["model", "fashion_model", "glamour_model"], fashion: ["fashion_model", "model"],
  magazine: ["model", "actress"], promo: ["actress"], mature: ["glamour_model"], beach: ["swimsuit_model", "model"],
};
export const DEFAULT_OCC = ["model", "fashion_model", "gravure_idol", "glamour_model", "swimsuit_model", "race_queen", "pinup_model"];
// 亞洲許多女星在 Wikidata 只登記為演員、歌手或主持人（例如台灣），預設一併探索
export const ASIA_EXTRA_OCC = ["actress", "singer", "tv_presenter"];
export const ASIA = new Set(["jp", "kr", "tw", "hk", "cn", "th", "vn", "ph", "my", "sg", "id", "in"]);

export async function occupationQids(keys: string[]): Promise<{ qids: string[]; resolved: Record<string, string> }> {
  const { data } = await db().from("wp_settings").select("value").eq("key", "wd_occupations").maybeSingle();
  const cache: Record<string, string> = data?.value || {};
  let changed = false;
  for (const k of keys) {
    if (FIXED_OCC[k] || cache[k] !== undefined || !OCC_LABELS[k]) continue;
    try {
      const r = await safeFetch("https://www.wikidata.org/w/api.php", { robots: false, minIntervalMs: 300, params: {
        action: "wbsearchentities", search: OCC_LABELS[k], language: "en", type: "item", limit: "3", format: "json" } });
      const hit = (r.json().search || []).find((s: any) => (s.label || "").toLowerCase() === OCC_LABELS[k] ||
        (s.match?.text || "").toLowerCase() === OCC_LABELS[k]);
      cache[k] = hit?.id || "";
      changed = true;
    } catch { /* 下次再解析 */ }
  }
  if (changed) await db().from("wp_settings").upsert({ key: "wd_occupations", value: cache });
  const resolved: Record<string, string> = { ...FIXED_OCC };
  for (const k of keys) if (cache[k]) resolved[k] = cache[k];
  return { qids: [...new Set(keys.map((k) => resolved[k]).filter(Boolean))], resolved };
}

export function adultCutoff(): string {
  const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - 18);
  return d.toISOString().slice(0, 10);
}

export function ageStatus(birth: string): string {
  const m = (birth || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "unknown";
  const by = Number(m[1]), bm = Math.max(1, Number(m[2])), bd = Math.max(1, Number(m[3]));
  const now = new Date();
  let age = now.getUTCFullYear() - by;
  if (now.getUTCMonth() + 1 < bm || (now.getUTCMonth() + 1 === bm && now.getUTCDate() < bd)) age--;
  return age >= 18 ? "confirmed_adult" : "minor";
}

export interface SparqlPerson { qid: string; birth: string; commons: string; sitelinks: number }

// 依國家與職業探索成年女性公眾人物（需具 Commons 分類，才有公開授權攝影作品）
export async function discoverPeople(country: string, occQids: string[], opts: { offset: number; limit: number; order: string }): Promise<SparqlPerson[]> {
  const cq = COUNTRY_QID[country];
  if (!cq || !occQids.length) return [];
  const order = opts.order === "historical" ? "ASC(?birth)" : opts.order === "youngest" ? "DESC(?birth)" : "DESC(?sl)";
  const q = `SELECT DISTINCT ?p ?birth ?commons ?sl WHERE {
  VALUES ?occ { ${occQids.map((x) => "wd:" + x).join(" ")} }
  ?p wdt:P106 ?occ ; wdt:P27 wd:${cq} ; wdt:P21 wd:Q6581072 ; wdt:P31 wd:Q5 ; wdt:P569 ?birth .
  OPTIONAL { ?p wdt:P373 ?commons }
  OPTIONAL { ?p wdt:P18 ?img }
  FILTER(BOUND(?commons) || BOUND(?img))
  FILTER(?birth <= "${adultCutoff()}T00:00:00Z"^^xsd:dateTime)
  ?p wikibase:sitelinks ?sl .
} ORDER BY ${order} LIMIT ${opts.limit} OFFSET ${opts.offset}`;
  const r = await safeFetch("https://query.wikidata.org/sparql", { robots: false, timeoutMs: 55000, retries: 1, minIntervalMs: 1000,
    params: { query: q, format: "json" }, headers: { Accept: "application/sparql-results+json" } });
  const rows = r.json().results?.bindings || [];
  const seen = new Set<string>();
  return rows.map((b: any) => ({ qid: b.p.value.split("/").pop(), birth: b.birth.value.slice(0, 10), commons: b.commons?.value || "", sitelinks: Number(b.sl?.value || 0) }))
    .filter((x: SparqlPerson) => !seen.has(x.qid) && seen.add(x.qid));
}

export async function entities(qids: string[]): Promise<Record<string, PersonCand>> {
  const out: Record<string, PersonCand> = {};
  for (let i = 0; i < qids.length; i += 40) {
    const ids = qids.slice(i, i + 40);
    const r = await safeFetch("https://www.wikidata.org/w/api.php", { robots: false, minIntervalMs: 300, params: {
      action: "wbgetentities", ids: ids.join("|"), format: "json", props: "labels|aliases|claims|descriptions|sitelinks",
      sitefilter: "zhwiki|enwiki|jawiki|kowiki", languages: "zh-tw|zh-hant|zh-hk|zh|zh-hans|zh-cn|ja|ko|th|vi|en|ru|uk|fr|de|it|es|pt|pt-br|id|ms|tl|hi" } });
    const ents = r.json().entities || {};
    for (const [qid, e] of Object.entries<any>(ents)) {
      const pc = toPerson(qid, e);
      if (pc) out[qid] = pc;
    }
  }
  return out;
}

export function toPerson(qid: string, e: any): PersonCand | null {
  const claims = e.claims || {};
  const ids = (p: string) => (claims[p] || []).map((c: any) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
  if (!ids("P31").includes("Q5")) return null;
  const L = (k: string) => e.labels?.[k]?.value || "";
  let birth = "";
  for (const c of claims.P569 || []) { const t = c.mainsnak?.datavalue?.value?.time; if (t) { birth = t.replace(/^\+/, "").slice(0, 10); break; } }
  const nat = ids("P27").map((q: string) => QID_COUNTRY[q]).find(Boolean) || "";
  const zhwiki = e.sitelinks?.zhwiki?.title || "";
  let name_zh = L("zh-tw") || L("zh-hant") || L("zh-hk"), src = "wikidata";
  if (!name_zh && zhwiki) { name_zh = zhwiki; src = "zhwiki"; }
  if (!name_zh) name_zh = L("zh");
  const en = L("en");
  const orig = (ORIG_LANG[nat] || ["en"]).map(L).find(Boolean) || en;
  if (!name_zh) { name_zh = orig || en; src = "original"; }
  const desc = e.descriptions?.["zh-tw"]?.value || e.descriptions?.zh?.value || e.descriptions?.en?.value || "";
  const aliases = [...new Set([...Object.values<any>(e.aliases || {}).flat().map((a: any) => a.value), ...Object.values<any>(e.labels || {}).map((l: any) => l.value)])].slice(0, 30);
  const commons = (claims.P373 || [])[0]?.mainsnak?.datavalue?.value || "";
  const wp = zhwiki ? `https://zh.wikipedia.org/wiki/${encodeURIComponent(zhwiki)}` : e.sitelinks?.enwiki?.title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(e.sitelinks.enwiki.title)}` : "";
  return { name: name_zh || orig || en, name_zh, name_zh_source: src, name_original: orig, name_en: en, aliases, nationality: nat,
    profession: desc, wikidata_id: qid, birth_date: birth, age_status: ageStatus(birth), wikipedia_url: wp, commons_category: commons,
    female: ids("P21").some((x: string) => x === "Q6581072" || x === "Q1052281") };
}

export async function mainTopicPerson(categoryQid: string): Promise<PersonCand | null> {
  // Commons 分類對應的 Wikidata 項目：若為人物直接使用，否則讀取 P301（分類主題）
  const direct = await entities([categoryQid]);
  if (direct[categoryQid]) return direct[categoryQid];
  const r = await safeFetch("https://www.wikidata.org/w/api.php", { robots: false, minIntervalMs: 300,
    params: { action: "wbgetclaims", entity: categoryQid, property: "P301", format: "json" } });
  const id = r.json().claims?.P301?.[0]?.mainsnak?.datavalue?.value?.id;
  if (!id) return null;
  return (await entities([id]))[id] || null;
}

export { FetchError };
