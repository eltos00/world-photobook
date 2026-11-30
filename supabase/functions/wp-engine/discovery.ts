// 第 24 章：全球人物與寫真全自動探索（不需輸入人物姓名）
import { db } from "./db.ts";
import { FetchError } from "./net.ts";
import * as A from "./adapters.ts";
import { ASIA, ASIA_EXTRA_OCC, CATEGORY_OCC, DEFAULT_OCC, discoverPeople, entities, occupationQids } from "./wikidata.ts";
import { upsertPerson } from "./ingest.ts";
import { bump, collectOne, sourceByAdapter, Stats } from "./sources.ts";
import { harvestPhotos } from "./photos.ts";
import { albumThemes } from "./ingest.ts";
import { categoryTerms, countryEnglish, dictionary } from "./text.ts";

const ALL = ["jp", "kr", "tw", "hk", "cn", "th", "vn", "ph", "my", "sg", "id", "in", "us", "ca", "gb", "fr", "de", "it", "es", "ru", "ua", "br", "mx", "au"];
const GROUPS: Record<string, string[]> = { east_asia: ["jp", "kr", "tw", "hk", "cn"], sea: ["th", "vn", "ph", "my", "sg", "id"], south_asia: ["in"],
  western: ["us", "ca", "gb", "fr", "de", "it", "es", "ru", "ua", "br", "mx", "au"] };
const ALBUM_CATS = ["swimsuit", "bikini", "fashion", "gravure", "beach", "lingerie", "magazine", "cheerleader", "race_queen", "fitness", "classical", "travel"];

const expandCountries = (list: string[]) => [...new Set(list.flatMap((c) => GROUPS[c] || [c]))].filter((c) => ALL.includes(c));

async function pickCountry(job: any): Promise<string | null> {
  const { data: rows } = await db().from("wp_discovery_countries").select("*");
  const selected = expandCountries(job.countries || []);
  const pool = (rows || []).filter((r: any) => !r.excluded && (!selected.length || selected.includes(r.country)) && !(job.cursor?.exhausted || []).includes(r.country));
  if (!pool.length) return null;
  // 輪替：依「本任務已分配次數 ÷ 優先權」最少者，避免長期集中於少數國家
  const used = job.cursor?.used || {};
  pool.sort((a: any, b: any) => ((used[a.country] || 0) / a.priority) - ((used[b.country] || 0) / b.priority) || (a.units / a.priority) - (b.units / b.priority));
  if (job.mode === "random") return pool[Math.floor(Math.random() * Math.min(pool.length, 6))].country;
  return pool[0].country;
}

async function setProgress(job: any, patch: any) {
  Object.assign(job, patch);
  await db().from("wp_discovery_jobs").update(patch).eq("id", job.id);
}

async function peopleUnit(job: any, country: string, stats: Stats, deadline: number) {
  const commons = await sourceByAdapter("wikimedia_commons");
  if (!commons?.enabled) throw new FetchError("blocked", "Wikimedia Commons 來源已停用，無法進行人物探索");
  const occKeys = (job.categories || []).length ? [...new Set((job.categories as string[]).flatMap((c) => CATEGORY_OCC[c] || []))] : DEFAULT_OCC;
  const base = occKeys.length ? occKeys : DEFAULT_OCC;
  const { qids } = await occupationQids(ASIA.has(country) && !(job.categories || []).length ? [...base, ...ASIA_EXTRA_OCC] : base);
  const { data: crow } = await db().from("wp_discovery_countries").select("*").eq("country", country).single();
  const offsetKey = `p_${country}`;
  let offset = job.cursor?.offsets?.[offsetKey] ?? (job.mode === "random" ? Math.floor(Math.random() * 200) : crow?.people_offset || 0);
  const order = job.mode === "historical" ? "historical" : job.mode === "new_people" ? "youngest" : "popular";
  await setProgress(job, { current_source: "Wikidata Query Service" });
  const list = await discoverPeople(country, qids, { offset, limit: 6, order });
  job.cursor.offsets = { ...(job.cursor.offsets || {}), [offsetKey]: offset + list.length };
  await db().from("wp_discovery_countries").update({ people_offset: list.length ? offset + list.length : 0 }).eq("country", country);
  if (!list.length) return 0;
  const { data: seenRows } = await db().from("wp_seen").select("key").in("key", list.map((p) => "wd:" + p.qid));
  const seen = new Set((seenRows || []).map((r: any) => r.key));
  const fresh = list.filter((p) => !seen.has("wd:" + p.qid));
  bump(stats, "people_found", list.length);
  bump(stats, "duplicates", list.length - fresh.length);
  if (!fresh.length) return list.length;
  const ents = await entities(fresh.map((p) => p.qid));
  for (const sp of fresh) {
    if (Date.now() > deadline) break;
    const pc = ents[sp.qid];
    await db().from("wp_seen").upsert({ key: "wd:" + sp.qid, kind: "person" });
    if (!pc || pc.age_status !== "confirmed_adult") { bump(stats, "skipped_unverified"); continue; }
    await setProgress(job, { current_source: `Wikimedia Commons：${sp.commons || pc.name_en || sp.qid}` });
    const album = sp.commons ? await A.commonsCategoryAlbum(`Category:${sp.commons}`, 3) : null;
    if (!album) {
      // 沒有 Commons 分類（或照片太少）：仍收錄人物，並以「描繪」標記補抓照片
      const up = await upsertPerson(pc, `discovery:${job.id}`);
      if (up.isNew) bump(stats, "people_new");
      try {
        const dep = await A.commonsDepicts(sp.qid, 30);
        if (up.id && dep.length) {
          const h = await harvestPhotos(dep, { person_id: up.id, confirmed: true, basis: "commons_depicts", source_id: commons.id, album_id: null,
            country: pc.nationality || "", skip_events: [pc.name_en || "", pc.name_original || ""] });
          bump(stats, "photos_new", h.added);
        } else bump(stats, "no_public_photos");
      } catch { bump(stats, "no_public_photos"); }
      continue;
    }
    album.person = pc;
    album.age_status = "confirmed_adult";
    bump(stats, "albums_found");
    const r = await collectOne(commons, album, stats, `discovery:${job.id}`);
    if (r.album_id && Date.now() < deadline - 8000) {
      try {
        const dep = await A.commonsDepicts(sp.qid, 30);
        const h = await harvestPhotos(dep, { person_id: r.person_id ?? null, confirmed: true, basis: "commons_depicts", source_id: commons.id, album_id: null,
          country: pc.nationality || "", categories: album.categories || [], skip_events: [sp.commons, pc.name_en || "", pc.name_original || ""] });
        bump(stats, "photos_new", h.added);
      } catch { /* 描繪搜尋失敗不影響主流程 */ }
    }
  }
  return list.length;
}

async function albumUnit(job: any, country: string, stats: Stats, deadline: number) {
  const d = await dictionary();
  const cats: string[] = (job.categories || []).length ? job.categories : ALBUM_CATS;
  const turn = job.cursor.album_turn || 0;
  const cat = cats[turn % cats.length];
  const srcOrder = job.mode === "historical" ? ["internet_archive", "wikimedia_commons", "openverse"] : ["wikimedia_commons", "openverse", "internet_archive"];
  const adapter = srcOrder[Math.floor(turn / cats.length) % srcOrder.length];
  job.cursor.album_turn = turn + 1;
  const src = await sourceByAdapter(adapter);
  if (!src?.enabled || !src.auto_collect_allowed || ["login_required", "no_auto", "disabled"].includes(src.status)) return 0;
  const q = `${categoryTerms(d, cat, 1)[0] || cat} ${countryEnglish(d, country)}`.trim();
  await setProgress(job, { current_source: `${src.name}：${q}` });
  let cands: A.AlbumCand[] = [];
  const src0 = src;
  if (adapter === "wikimedia_commons") {
    const offKey = `c_${country}_${cat}`;
    const off = job.cursor?.offsets?.[offKey] || 0;
    const titles = await A.commonsSearchCategories(q, 5, off);
    job.cursor.offsets = { ...(job.cursor.offsets || {}), [offKey]: off + titles.length };
    for (const t of titles) {
      if (Date.now() > deadline) break;
      const { data: k } = await db().from("wp_albums").select("id").eq("source_id", src.id).eq("source_album_id", t).limit(1);
      if (k?.length) { bump(stats, "duplicates"); continue; }
      const a = await A.commonsCategoryAlbum(t, 4);
      if (a) cands.push(a);
    }
  } else if (adapter === "internet_archive") {
    cands = await A.iaSearch(q, 6, job.mode === "historical" ? "date asc" : "publicdate desc");
  } else {
    cands = await A.openverseSearch(q, src.config?.token || "", 3);
  }
  const perPerson: Record<string, number> = job.cursor.person_albums || {};
  for (const c of cands) {
    if (Date.now() > deadline + 10000) break;
    // 只收錄確實具備該主題證據（標題、說明或照片分類）的相簿，避免「歸在泳裝但沒有泳裝照」
    if (!albumThemes(d, c, src0).includes(cat)) { bump(stats, "skipped_irrelevant"); continue; }
    c.countries = c.countries?.length ? c.countries : [country];
    bump(stats, "albums_found");
    const r = await collectOne(src, c, stats, `discovery:${job.id}`);
    if (r.person_id) {
      const k = String(r.person_id);
      perPerson[k] = (perPerson[k] || 0) + 1;
    }
  }
  job.cursor.person_albums = perPerson;
  return cands.length;
}

// 主題照片：針對已確認成年的人物，以 Commons「描繪」標記或其分類，搭配泳裝／寫真等主題詞搜尋照片
async function themeUnit(job: any, country: string, stats: Stats, deadline: number) {
  const commons = await sourceByAdapter("wikimedia_commons");
  if (!commons?.enabled) return 0;
  const { data: ppl } = await db().from("wp_people").select("id,wikidata_id,name_en,name_original,nationality")
    .eq("nationality", country).eq("age_status", "confirmed_adult").not("wikidata_id", "is", null).is("merged_into", null).limit(200);
  if (!ppl?.length) return 0;
  const keys = ppl.map((p: any) => "theme:" + p.wikidata_id);
  const { data: seenRows } = await db().from("wp_seen").select("key").in("key", keys);
  const seen = new Set((seenRows || []).map((r: any) => r.key));
  const todo = ppl.filter((p: any) => !seen.has("theme:" + p.wikidata_id)).slice(0, 2);
  if (!todo.length) return 0;
  let n = 0;
  for (const p of todo) {
    if (Date.now() > deadline - 8000) break;
    await setProgress(job, { current_source: `Wikimedia Commons 主題照片：${p.name_en || p.name_original}` });
    const ent = (await entities([p.wikidata_id]))[p.wikidata_id];
    const found: A.PhotoCand[] = [...await A.commonsSearchFiles(`haswbstatement:P180=${p.wikidata_id} ${A.THEME_QUERY}`, 40)];
    if (ent?.commons_category) found.push(...await A.commonsSearchFiles(`incategory:"${ent.commons_category.replace(/"/g, "")}" ${A.THEME_QUERY}`, 40));
    await db().from("wp_seen").upsert({ key: "theme:" + p.wikidata_id, kind: "theme" });
    if (!found.length) continue;
    const h = await harvestPhotos(found, { person_id: p.id, confirmed: true, basis: "commons_depicts", source_id: commons.id, album_id: null,
      country: p.nationality || "", skip_events: [ent?.commons_category || "", p.name_en || "", p.name_original || ""] });
    bump(stats, "photos_new", h.added);
    bump(stats, "theme_photos", h.added);
    n += found.length;
  }
  return n || todo.length;
}

// 執行一個探索單位；任何單一國家或來源失敗都只記錄錯誤，不中斷整個任務
export async function discoveryTick(deadline: number): Promise<any> {
  const { data: job } = await db().from("wp_discovery_jobs").select("*").eq("status", "running").order("id").limit(1).maybeSingle();
  if (!job) {
    const { data: q } = await db().from("wp_discovery_jobs").select("id").eq("status", "queued").order("id").limit(1).maybeSingle();
    if (q) await db().from("wp_discovery_jobs").update({ status: "running", started_at: new Date().toISOString(), last_tick_at: new Date().toISOString() }).eq("id", q.id);
    return { idle: true };
  }
  job.cursor ||= {};
  if (job.cursor.idle_until && Date.now() < Date.parse(job.cursor.idle_until)) return { waiting: true };
  const stats: Stats = { ...(job.stats || {}) };
  let units = 0;
  while (Date.now() < deadline - 35000) {
    const { data: fresh } = await db().from("wp_discovery_jobs").select("status").eq("id", job.id).single();
    if (fresh?.status !== "running") break;
    const country = await pickCountry(job);
    if (!country) {
      if (job.target === 0) { job.cursor = { idle_until: new Date(Date.now() + 30 * 60e3).toISOString() }; await setProgress(job, { cursor: job.cursor, current_source: "所有國家暫無新結果，30 分鐘後重新探索" }); }
      else await setProgress(job, { status: "done", finished_at: new Date().toISOString(), current_source: "已探索完所有可用來源" });
      break;
    }
    const t = job.cursor.turn || 0;
    const kind = job.mode === "new_people" ? "people" : job.mode === "latest" ? "albums"
      : job.mode === "historical" ? (t % 2 === 0 ? "people" : "albums") : ["people", "theme", "albums"][t % 3];
    job.cursor.turn = (job.cursor.turn || 0) + 1;
    job.cursor.used = { ...(job.cursor.used || {}), [country]: (job.cursor.used?.[country] || 0) + 1 };
    await setProgress(job, { current_country: country });
    const before = stats.albums_new || 0;
    let found = 0;
    try {
      found = kind === "people" ? await peopleUnit(job, country, stats, deadline) : kind === "theme" ? await themeUnit(job, country, stats, deadline)
        : await albumUnit(job, country, stats, deadline);
      if (!found) {
        job.cursor.empty = { ...(job.cursor.empty || {}), [country]: (job.cursor.empty?.[country] || 0) + 1 };
        if (job.cursor.empty[country] >= 6) job.cursor.exhausted = [...(job.cursor.exhausted || []), country];
      }
    } catch (e) {
      bump(stats, "failed_sources");
      const errs = [{ at: new Date().toISOString(), country, kind, message: (e as Error).message.slice(0, 300) }, ...(job.errors || [])].slice(0, 30);
      job.errors = errs;
      await db().from("wp_discovery_countries").update({ fail_count: 1 + (await db().from("wp_discovery_countries").select("fail_count").eq("country", country).single()).data?.fail_count }).eq("country", country);
    }
    units++;
    bump(stats, "units");
    const byc = { ...(job.by_country || {}) };
    byc[country] = { albums: (byc[country]?.albums || 0) + ((stats.albums_new || 0) - before), units: (byc[country]?.units || 0) + 1 };
    const { data: crow } = await db().from("wp_discovery_countries").select("units,found").eq("country", country).single();
    await db().from("wp_discovery_countries").update({ units: (crow?.units || 0) + 1, found: (crow?.found || 0) + ((stats.albums_new || 0) - before), last_run_at: new Date().toISOString() }).eq("country", country);
    const elapsed = (job.elapsed_sec || 0) + Math.round((Date.now() - Date.parse(job.last_tick_at || new Date().toISOString())) / 1000);
    await setProgress(job, { stats, by_country: byc, cursor: job.cursor, errors: job.errors || [], elapsed_sec: Math.min(elapsed, (job.elapsed_sec || 0) + 150), last_tick_at: new Date().toISOString() });
    if (job.target > 0 && (stats.albums_new || 0) >= job.target) {
      await setProgress(job, { status: "done", finished_at: new Date().toISOString(), current_source: "已達成本次探索目標" });
      break;
    }
  }
  return { job: job.id, units, stats };
}
