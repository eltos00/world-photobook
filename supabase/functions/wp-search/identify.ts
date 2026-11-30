// 自動認人：Commons 照片的分類若對應 Wikidata 上的真實人物（女性、具公開出生日期且已成年），
// 就把照片歸到該人物並放行成年審核。只依公開分類資料，不做任何臉部辨識或外貌推斷。
import { db } from "./db.ts";
import { FetchError, safeFetch } from "./net.ts";
import { norm } from "./text.ts";

const COUNTRY: Record<string, string> = {
  Q17: "jp", Q884: "kr", Q865: "tw", Q8646: "hk", Q148: "cn", Q869: "th", Q881: "vn", Q928: "ph", Q833: "my", Q334: "sg",
  Q252: "id", Q668: "in", Q30: "us", Q16: "ca", Q145: "gb", Q142: "fr", Q183: "de", Q38: "it", Q29: "es", Q159: "ru",
  Q212: "ua", Q155: "br", Q96: "mx", Q408: "au",
};

function ageStatus(birth: string) {
  const m = (birth || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "unknown";
  const now = new Date();
  let age = now.getUTCFullYear() - Number(m[1]);
  const bm = Math.max(1, Number(m[2])), bd = Math.max(1, Number(m[3]));
  if (now.getUTCMonth() + 1 < bm || (now.getUTCMonth() + 1 === bm && now.getUTCDate() < bd)) age--;
  return age >= 18 ? "confirmed_adult" : "minor";
}

async function commons(params: Record<string, string>) {
  const r = await safeFetch("https://commons.wikimedia.org/w/api.php", { robots: false, minIntervalMs: 400,
    params: { ...params, format: "json", formatversion: "2", maxlag: "5" } });
  return r.json();
}
async function wbget(ids: string[]) {
  const out: Record<string, any> = {};
  for (let i = 0; i < ids.length; i += 45) {
    const r = await safeFetch("https://www.wikidata.org/w/api.php", { robots: false, minIntervalMs: 300, params: {
      action: "wbgetentities", ids: ids.slice(i, i + 45).join("|"), format: "json", props: "labels|aliases|claims|descriptions|sitelinks",
      sitefilter: "zhwiki|enwiki|jawiki|kowiki", languages: "zh-tw|zh-hant|zh-hk|zh|zh-hans|ja|ko|th|en|pt|es" } });
    Object.assign(out, r.json().entities || {});
  }
  return out;
}
const ids = (e: any, p: string) => (e?.claims?.[p] || []).map((c: any) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);

function personOf(qid: string, e: any) {
  if (!ids(e, "P31").includes("Q5")) return null;
  const L = (k: string) => e.labels?.[k]?.value || "";
  let birth = "";
  for (const c of e.claims?.P569 || []) { const t = c.mainsnak?.datavalue?.value?.time; if (t) { birth = t.replace(/^\+/, "").slice(0, 10); break; } }
  const female = ids(e, "P21").some((x: string) => x === "Q6581072" || x === "Q1052281");
  const nat = ids(e, "P27").map((q: string) => COUNTRY[q]).find(Boolean) || "";
  const zh = L("zh-tw") || L("zh-hant") || L("zh-hk") || e.sitelinks?.zhwiki?.title || L("zh");
  const orig = ({ jp: L("ja"), kr: L("ko"), th: L("th"), br: L("pt"), mx: L("es"), es: L("es") } as Record<string, string>)[nat] || L("en");
  const aliases = [...new Set([...Object.values<any>(e.aliases || {}).flat().map((a: any) => a.value), ...Object.values<any>(e.labels || {}).map((l: any) => l.value)])].slice(0, 30);
  const wp = e.sitelinks?.zhwiki?.title ? `https://zh.wikipedia.org/wiki/${encodeURIComponent(e.sitelinks.zhwiki.title)}`
    : e.sitelinks?.enwiki?.title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(e.sitelinks.enwiki.title)}` : "";
  return { qid, female, birth, age: ageStatus(birth), nat, name_zh: zh || orig, name_zh_source: zh ? "wikidata" : "original", name_original: orig, name_en: L("en"),
    aliases, profession: e.descriptions?.["zh-tw"]?.value || e.descriptions?.zh?.value || e.descriptions?.en?.value || "", wp };
}

async function upsertPerson(p: any): Promise<number | null> {
  const key = `wd:${p.qid}`;
  const { data: ex } = await db().from("wp_people").select("id,merged_into").eq("key", key).maybeSingle();
  if (ex) return ex.merged_into || ex.id;
  const { data, error } = await db().from("wp_people").insert({
    name_zh: p.name_zh, name_zh_source: p.name_zh_source, name_original: p.name_original, name_en: p.name_en, aliases: p.aliases,
    nationality: p.nat, profession: p.profession, wikidata_id: p.qid, wikipedia_url: p.wp, birth_date: p.birth, age_status: p.age,
    key, discovered_by: "auto_identify", search_text: norm([p.name_zh, p.name_original, p.name_en, p.aliases.join(" ")].join(" | ")).slice(0, 6000),
  }).select("id").single();
  if (error) {
    const { data: again } = await db().from("wp_people").select("id").or(`key.eq.${key},wikidata_id.eq.${p.qid}`).limit(1).maybeSingle();
    return again?.id ?? null;
  }
  return data.id;
}

// 處理尚未認人的 Commons 照片（每批最多 limit 張）
export async function identifyPhotos(limit = 150, deadline = Date.now() + 60000) {
  const { data: photos } = await db().from("wp_photos").select("id,tags,age_review,country,status,display_allowed")
    .is("person_id", null).eq("identity_basis", "").like("page_url", "https://commons.wikimedia.org/%")
    .neq("status", "duplicate").order("id", { ascending: false }).limit(limit);
  const stats = { checked: 0, identified: 0, released: 0, people_new: 0, minors_or_unknown: 0, no_person: 0 };
  if (!photos?.length) return stats;
  const cats = new Set<string>();
  for (const p of photos) for (const t of (p.tags || []) as string[]) if (t && t !== "_none") cats.add(t);
  // 分類 → Wikidata 項目（分類本身或其主題 P301）
  const catItem = new Map<string, string>();
  const list = [...cats];
  for (let i = 0; i < list.length && Date.now() < deadline - 20000; i += 50) {
    const j = await commons({ action: "query", titles: list.slice(i, i + 50).map((c) => `Category:${c}`).join("|"), prop: "pageprops", ppprop: "wikibase_item" });
    for (const pg of j.query?.pages || []) if (pg.pageprops?.wikibase_item) catItem.set(String(pg.title).replace(/^Category:/, ""), pg.pageprops.wikibase_item);
  }
  const ents = await wbget([...new Set(catItem.values())]);
  const topic = new Map<string, string>();
  for (const [q, e] of Object.entries<any>(ents)) {
    if (ids(e, "P31").includes("Q5")) topic.set(q, q);
    else { const t = ids(e, "P301")[0]; if (t) topic.set(q, t); }
  }
  const people = await wbget([...new Set([...topic.values()].filter((q) => !ents[q] || !ids(ents[q], "P31").includes("Q5")))]);
  const personEnt = (q: string) => ents[q] && ids(ents[q], "P31").includes("Q5") ? ents[q] : people[q];
  const personIds = new Map<string, number | null>();
  for (const p of photos) {
    if (Date.now() > deadline - 5000) break;
    stats.checked++;
    const found = new Map<string, any>();
    for (const t of (p.tags || []) as string[]) {
      const q = topic.get(catItem.get(t) || "");
      if (!q || found.has(q)) continue;
      const pe = personOf(q, personEnt(q));
      if (pe) found.set(q, pe);
    }
    const ppl = [...found.values()];
    if (!ppl.length) { stats.no_person++; await db().from("wp_photos").update({ identity_basis: "none_found" }).eq("id", p.id); continue; }
    // 照片中任何一位可辨識人物不是已確認成年 → 不放行（含出生日期不明）
    if (ppl.some((x) => x.age !== "confirmed_adult")) {
      stats.minors_or_unknown++;
      await db().from("wp_photos").update({ identity_basis: "age_unconfirmed", age_review: ppl.some((x) => x.age === "minor") ? "rejected" : p.age_review }).eq("id", p.id);
      continue;
    }
    const women = ppl.filter((x) => x.female);
    const patch: any = { identity_basis: "commons_category", age_review: p.age_review === "pending" ? "ok" : p.age_review };
    if (p.age_review === "pending") stats.released++;
    if (women.length === 1) {
      const w = women[0];
      if (!personIds.has(w.qid)) {
        const { data: ex } = await db().from("wp_people").select("id").eq("key", `wd:${w.qid}`).maybeSingle();
        const id = ex?.id ?? await upsertPerson(w);
        if (!ex && id) stats.people_new++;
        personIds.set(w.qid, id);
      }
      const pid = personIds.get(w.qid);
      if (pid) { patch.person_id = pid; patch.person_confirmed = true; if (!p.country && w.nat) patch.country = w.nat; stats.identified++; }
    }
    // 先前因缺少人物線索被當成風景排除的照片，認出真實人物後恢復
    if (p.status === "excluded_scenery") { patch.status = p.display_allowed ? "pending_analysis" : "unlicensed"; (stats as any).restored = ((stats as any).restored || 0) + 1; }
    await db().from("wp_photos").update(patch).eq("id", p.id);
  }
  return stats;
}

export { FetchError };
