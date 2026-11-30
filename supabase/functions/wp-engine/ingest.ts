// 收錄：人物歸類（依公開識別資料，不使用臉部辨識）、相簿去重與合併、年齡把關、分類、搜尋索引
import { db, must } from "./db.ts";
import { classifyWith, dictionary, norm, SENSITIVE, searchText, similarity, themesOf, titleNorm } from "./text.ts";
import type { AlbumCand, PersonCand } from "./adapters.ts";

const TRACKING = /^(utm_|fbclid|gclid|mc_|ref$|ref_src|igshid|spm)/i;
export function canonicalize(url: string): string {
  try {
    const u = new URL(url.trim());
    const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort();
    const q = new URLSearchParams(params).toString();
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, "") || "/"}${q ? "?" + q : ""}`;
  } catch { return url.trim(); }
}

export async function upsertPerson(pc: PersonCand, discoveredBy = ""): Promise<{ id: number | null; isNew: boolean; person: any }> {
  if (!pc?.name?.trim() || pc.age_status === "minor") return { id: null, isNew: false, person: null };
  const key = pc.wikidata_id ? `wd:${pc.wikidata_id}` : `name:${titleNorm(pc.name)}:${pc.nationality || ""}`;
  const aliases = [...new Set([...(pc.aliases || []), pc.name, pc.name_original, pc.name_en, pc.name_zh].filter(Boolean) as string[])].slice(0, 40);
  const st = searchText(pc.name_zh, pc.name_original, pc.name_en, aliases.join(" "));
  const { data: ex } = await db().from("wp_people").select("*").eq("key", key).maybeSingle();
  if (ex) {
    const merged = [...new Set([...(ex.aliases || []), ...aliases])].slice(0, 60);
    const patch: any = { aliases: merged, updated_at: new Date().toISOString(), search_text: searchText(ex.name_zh, ex.name_original, ex.name_en, merged.join(" ")) };
    for (const k of ["name_original", "name_en", "nationality", "profession", "birth_date", "cover_url", "wikipedia_url"] as const) {
      if (!ex[k] && (pc as any)[k]) patch[k] = (pc as any)[k];
    }
    if (pc.age_status === "confirmed_adult") patch.age_status = "confirmed_adult";
    if (ex.name_zh_source === "original" && pc.name_zh && pc.name_zh_source !== "original") { patch.name_zh = pc.name_zh; patch.name_zh_source = pc.name_zh_source; }
    await db().from("wp_people").update(patch).eq("id", ex.id);
    return { id: ex.merged_into || ex.id, isNew: false, person: { ...ex, ...patch } };
  }
  let needsReview = false;
  if (!pc.wikidata_id) {
    const { data: same } = await db().from("wp_people").select("id").or(`name_zh.eq.${JSON.stringify(pc.name)},name_original.eq.${JSON.stringify(pc.name)},name_en.eq.${JSON.stringify(pc.name)}`).limit(1);
    needsReview = !!same?.length;
  }
  const row = {
    name_zh: pc.name_zh || pc.name, name_zh_source: pc.name_zh_source || "original", name_original: pc.name_original || "", name_en: pc.name_en || "",
    aliases, nationality: pc.nationality || "", profession: pc.profession || "", cover_url: pc.cover_url || "", wikidata_id: pc.wikidata_id || null,
    wikipedia_url: pc.wikipedia_url || "", birth_date: pc.birth_date || "", age_status: pc.age_status || "unknown", needs_review: needsReview,
    key, discovered_by: discoveredBy, occupations: pc.occupations || [], search_text: st,
  };
  const { data, error } = await db().from("wp_people").insert(row).select("*").single();
  if (error) {
    if (/duplicate key/.test(error.message)) {
      const { data: again } = await db().from("wp_people").select("*").or(`key.eq.${key}${pc.wikidata_id ? `,wikidata_id.eq.${pc.wikidata_id}` : ""}`).limit(1).maybeSingle();
      return { id: again?.id ?? null, isNew: false, person: again };
    }
    throw new Error(error.message);
  }
  return { id: data.id, isNew: true, person: data };
}

async function findDuplicate(sourceId: number, c: AlbumCand, canon: string, personId: number | null): Promise<number | null> {
  let r = await db().from("wp_albums").select("id").eq("canonical_url", canon).maybeSingle();
  if (r.data) return r.data.id;
  r = await db().from("wp_album_links").select("album_id").eq("url", canon).limit(1).maybeSingle() as any;
  if (r.data) return (r.data as any).album_id;
  if (c.source_album_id) {
    r = await db().from("wp_albums").select("id").eq("source_id", sourceId).eq("source_album_id", c.source_album_id.slice(0, 500)).limit(1).maybeSingle();
    if (r.data) return r.data.id;
  }
  if (personId) {
    const { data } = await db().from("wp_albums").select("id,title,published_at").eq("person_id", personId).limit(300);
    for (const x of data || []) if (similarity(x.title, c.title) >= 0.9 && dateClose(x.published_at, c.published_at || "")) return x.id;
  }
  const sha = (c.photos || []).map((p) => p.sha1).filter(Boolean).slice(0, 30) as string[];
  if (sha.length >= 3) {
    const { data } = await db().from("wp_album_photos").select("album_id").in("sha1", sha);
    const cnt = new Map<number, number>();
    for (const x of data || []) cnt.set(x.album_id, (cnt.get(x.album_id) || 0) + 1);
    const best = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= Math.max(3, sha.length * 0.6)) return best[0];
  }
  return null;
}

function dateClose(a: string, b: string) {
  if (!a || !b) return true;
  const x = Date.parse(a.slice(0, 10)), y = Date.parse(b.slice(0, 10));
  return isNaN(x) || isNaN(y) ? a.slice(0, 10) === b.slice(0, 10) : Math.abs(x - y) <= 3 * 86400e3;
}

// 相簿主題：相簿標題／說明本身，加上至少 2 張（且 ≥15%）照片自身中繼資料都具備的主題；手動匯入才採用使用者指定的分類
export function albumThemes(d: any, c: AlbumCand, source: any): string[] {
  const own = themesOf(d, c.title, c.title_original, c.description);
  const counts = new Map<string, number>();
  const photos = c.photos || [];
  for (const p of photos) for (const t of themesOf(d, p.title, p.description, (p.tags || p.events || []).join(" | "))) counts.set(t, (counts.get(t) || 0) + 1);
  const fromPhotos = [...counts.entries()].filter(([, n]) => n >= 2 && n >= photos.length * 0.15).map(([t]) => t);
  const manual = source?.adapter === "manual" ? (c.categories || []) : [];
  return [...new Set([...own, ...fromPhotos, ...manual, ...((source?.config?.default_categories as string[]) || [])])];
}

const FREE_RANK = ["full_free", "free_preview", "free_registration", "partial_paid", "paid", "unconfirmed"];

export interface IngestResult { result: string; album_id?: number; person_id?: number | null; person_new?: boolean; review?: string; free_status?: string }

export async function ingestAlbum(source: any, c: AlbumCand, discoveredBy = ""): Promise<IngestResult> {
  if (!c.url || !c.title) return { result: "skipped" };
  let personId: number | null = null, person: any = null, personNew = false;
  if (c.person) {
    if (c.person.age_status === "minor") return { result: "skipped_minor" };
    const up = await upsertPerson(c.person, discoveredBy);
    personId = up.id; person = up.person; personNew = up.isNew;
  }
  if (person?.age_status === "minor") return { result: "skipped_minor" };
  const canon = canonicalize(c.url);
  const dup = await findDuplicate(source.id, c, canon, personId);
  const d = await dictionary();
  const cls = classifyWith(d, [c.title, c.title_original, c.description].join(" "));
  const cats = albumThemes(d, c, source);
  const country = person?.nationality || c.countries?.[0] || cls.countries[0] || source.config?.default_country || "";
  let age = person?.age_status === "confirmed_adult" ? "confirmed_adult" : c.age_status || "unknown";
  if (source.adult_verified_source) age = "confirmed_adult";
  const sensitive = cats.some((x) => SENSITIVE.has(x));
  let review = sensitive && age !== "confirmed_adult" ? "pending_review" : "visible";
  const display = !!(c.display_allowed && source.display_allowed);
  const coverOk = display || !!source.cover_hotlink;
  const pname = person ? (person.name_zh || person.name_original || person.name_en) : "";
  const st = searchText(c.title, c.title_original, c.description, pname, (person?.aliases || []).join(" "), c.photographer, cats.join(" "), country);
  const now = new Date().toISOString();
  const fields: any = {
    title: c.title.slice(0, 300), title_original: (c.title_original || "").slice(0, 300), description: (c.description || "").slice(0, 1000),
    person_id: personId, person_name: pname, country, categories: cats, published_at: (c.published_at || "").slice(0, 25), cover_url: c.cover_url || "",
    photo_count: c.photo_count ?? null, url: c.url, source_id: source.id, source_album_id: (c.source_album_id || "").slice(0, 500),
    photographer: (c.photographer || "").slice(0, 160), license: (c.license || "").slice(0, 200), license_url: (c.license_url || "").slice(0, 500),
    free_status: c.free_status || "unconfirmed", age_status: age, display_allowed: display, cover_allowed: coverOk,
    title_norm: titleNorm(c.title), search_text: st, updated_at: now,
  };
  let albumId: number, result: string;
  if (dup) {
    const cur = await must(db().from("wp_albums").select("*").eq("id", dup).single());
    if (cur.source_id !== source.id || canonicalize(cur.url) !== canon) {
      await db().from("wp_album_links").upsert({ album_id: dup, source_id: source.id, url: canon, source_album_id: fields.source_album_id }, { onConflict: "url,source_id", ignoreDuplicates: true });
      const better = FREE_RANK.indexOf(cur.free_status) <= FREE_RANK.indexOf(fields.free_status) ? cur.free_status : fields.free_status;
      await db().from("wp_albums").update({ free_status: better, display_allowed: cur.display_allowed || display, cover_allowed: cur.cover_allowed || coverOk,
        photo_count: cur.photo_count ?? fields.photo_count, cover_url: cur.cover_url || fields.cover_url, person_id: cur.person_id ?? personId,
        person_name: cur.person_name || pname, updated_at: now }).eq("id", dup);
      return { result: "merged", album_id: dup, person_id: personId, person_new: personNew, review: cur.review_status, free_status: better };
    }
    if (cur.review_status === "hidden") review = "hidden";
    else if (cur.review_status === "visible" && cur.age_status === "confirmed_adult") review = "visible";
    if (cur.free_status && cur.free_status !== "unconfirmed") fields.free_status = cur.free_status;
    if (cur.age_status === "confirmed_adult") fields.age_status = "confirmed_adult";
    if (cur.country) fields.country = cur.country;
    if (!personId) { delete fields.person_id; delete fields.person_name; }
    await must(db().from("wp_albums").update({ ...fields, review_status: review }).eq("id", dup));
    albumId = dup; result = "updated";
  } else {
    const ins = await db().from("wp_albums").insert({ ...fields, canonical_url: canon, review_status: review, collected_at: now, discovered_by: discoveredBy }).select("id").single();
    if (ins.error) {
      if (/duplicate key/.test(ins.error.message)) return { result: "duplicate" };
      throw new Error(ins.error.message);
    }
    albumId = ins.data.id; result = "added";
    await db().from("wp_album_links").upsert({ album_id: albumId, source_id: source.id, url: canon, source_album_id: fields.source_album_id }, { onConflict: "url,source_id", ignoreDuplicates: true });
  }
  await db().from("wp_album_categories").delete().eq("album_id", albumId);
  if (cats.length) await db().from("wp_album_categories").insert(cats.map((x) => ({ album_id: albumId, category: x })));
  if (c.photos?.length && display) {
    await db().from("wp_album_photos").delete().eq("album_id", albumId);
    await db().from("wp_album_photos").insert(c.photos.slice(0, 500).map((p, i) => ({ album_id: albumId, idx: i, image_url: p.image_url, thumb_url: p.thumb_url || "",
      page_url: p.page_url || "", width: p.width ?? null, height: p.height ?? null, author: (p.author || "").slice(0, 200), license: (p.license || "").slice(0, 200), sha1: p.sha1 || "" })));
  }
  return { result, album_id: albumId, person_id: personId, person_new: personNew, review, free_status: fields.free_status };
}

export { norm };
