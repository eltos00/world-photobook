// 來源執行與測試（第二層：已知來源搜尋也使用這裡）
import { db, log } from "./db.ts";
import { FetchError, safeFetch } from "./net.ts";
import * as A from "./adapters.ts";
import { mainTopicPerson } from "./wikidata.ts";
import { ingestAlbum } from "./ingest.ts";
import { harvestPhotos } from "./photos.ts";
import { dictionary, norm } from "./text.ts";

export const STATUS_BY_ERROR: Record<string, string> = {
  robots: "no_auto", captcha: "no_auto", denied: "no_auto", login: "login_required", network: "temp_fail", http: "temp_fail", too_large: "temp_fail", blocked: "temp_fail",
};
export const DEFAULT_KEYWORDS = ["swimsuit model", "bikini model", "lingerie fashion show", "gravure idol", "race queen", "cheerleader", "fashion photoshoot"];

export interface Stats { [k: string]: number }
export const bump = (s: Stats, k: string, n = 1) => { s[k] = (s[k] || 0) + n; };

// 收錄一筆候選相簿並（若有授權）索引其中的單張照片
export async function collectOne(src: any, cand: A.AlbumCand, stats: Stats, discoveredBy = "") {
  if (cand.wikibase_item && !cand.person) {
    try { cand.person = await mainTopicPerson(cand.wikibase_item); } catch { /* 無人物資料 */ }
    if (cand.person && cand.person.age_status === "confirmed_adult") cand.age_status = "confirmed_adult";
  }
  const r = await ingestAlbum(src, cand, discoveredBy);
  bump(stats, r.result);
  if (r.result === "added") { bump(stats, "albums_new"); if (r.free_status === "full_free") bump(stats, "full_free"); if (r.free_status === "free_preview") bump(stats, "free_preview"); }
  if (r.result === "merged" || r.result === "duplicate") bump(stats, "duplicates");
  if (r.review === "pending_review" && r.result === "added") bump(stats, "pending_review");
  if (r.person_new) bump(stats, "people_new");
  if (r.album_id && cand.photos?.length && cand.display_allowed && src.display_allowed) {
    const adult = cand.person?.age_status === "confirmed_adult";
    const h = await harvestPhotos(cand.photos, { person_id: adult ? r.person_id ?? null : null, confirmed: adult && !!r.person_id,
      basis: cand.person?.wikidata_id ? "wikidata_category" : "", source_id: src.id, album_id: r.album_id, country: cand.person?.nationality || "",
      categories: cand.categories || [], source_display: true,
      skip_events: [cand.title, cand.person?.commons_category || "", cand.person?.name_en || "", cand.person?.name_original || ""] });
    bump(stats, "photos_new", h.added);
  }
  return r;
}

export async function loadSource(id: number) {
  const { data } = await db().from("wp_sources").select("*").eq("id", id).single();
  return data;
}

export async function sourceByAdapter(adapter: string) {
  const { data } = await db().from("wp_sources").select("*").eq("adapter", adapter).order("id").limit(1).maybeSingle();
  return data;
}

async function expandFilter(keywords: string[]) {
  const d = await dictionary();
  const terms = new Set<string>();
  for (const kw of keywords) {
    const n = norm(kw);
    terms.add(n);
    for (const sec of ["categories", "countries"]) for (const v of Object.values<any>(d[sec])) {
      if ([...v.terms, v.zh].some((t: string) => norm(t) === n)) v.terms.forEach((t: string) => terms.add(norm(t)));
    }
  }
  return [...terms];
}

export async function candidates(src: any, keywords: string[], limit: number, deadline: number): Promise<A.AlbumCand[]> {
  const cfg = src.config || {};
  const out: A.AlbumCand[] = [];
  const known = async () => new Set(((await db().from("wp_album_links").select("url").eq("source_id", src.id).limit(5000)).data || []).map((x: any) => x.url));
  switch (src.adapter) {
    case "wikimedia_commons": {
      const titles: string[] = String(cfg.categories || "").split("\n").map((l: string) => l.trim()).filter(Boolean).map((l: string) => l.startsWith("Category:") ? l : `Category:${l}`);
      for (const kw of keywords) { if (titles.length >= limit) break; titles.push(...(await A.commonsSearchCategories(kw, 6)).filter((t) => !titles.includes(t))); }
      for (const t of titles.slice(0, limit)) {
        if (Date.now() > deadline) break;
        const a = await A.commonsCategoryAlbum(t, Number(cfg.min_files || 4));
        if (a) out.push(a);
      }
      break;
    }
    case "internet_archive":
      for (const kw of keywords) { if (Date.now() > deadline || out.length >= limit) break; out.push(...(await A.iaSearch(kw, 6))); }
      break;
    case "openverse":
      for (const kw of keywords) { if (Date.now() > deadline || out.length >= limit) break; out.push(...(await A.openverseSearch(kw, cfg.token || "", Number(cfg.min_photos || 3)))); }
      break;
    case "rss":
      out.push(...(await A.rssCollect(src.base_url, cfg.filter ? await expandFilter(keywords) : null, limit)));
      if (cfg.enrich) for (const a of out) {
        if (Date.now() > deadline) break;
        try { const p = await A.fetchAlbum(a.url); a.cover_url ||= p.cover_url; a.photo_count = p.photo_count; a.free_status = p.free_status; } catch { /* 保留 RSS 資料 */ }
      }
      break;
    case "sitemap": {
      const inc = new RegExp(cfg.include || ".", "i"), exc = cfg.exclude ? new RegExp(cfg.exclude, "i") : null;
      const k = await known();
      const urls = (await A.sitemapUrls(src.base_url)).filter((u) => inc.test(u.loc) && !(exc && exc.test(u.loc)) && !k.has(u.loc))
        .sort((a, b) => b.lastmod.localeCompare(a.lastmod)).slice(0, Math.min(limit, Number(cfg.max_pages || 20)));
      for (const u of urls) {
        if (Date.now() > deadline) break;
        try { const a = await A.fetchAlbum(u.loc); a.published_at ||= u.lastmod.slice(0, 10); out.push(a); }
        catch (e) { if (["robots", "captcha", "login", "denied"].includes((e as FetchError).kind)) throw e; }
      }
      break;
    }
    case "html_index": {
      const k = await known();
      const pages = [src.base_url, ...String(cfg.pages || "").split("\n").map((s: string) => s.trim()).filter(Boolean)];
      const links = (await A.indexLinks(pages, cfg.selector || "a", cfg.include ? new RegExp(cfg.include, "i") : null)).filter((u) => !k.has(u));
      for (const u of links.slice(0, Math.min(limit, Number(cfg.max_pages || 15)))) {
        if (Date.now() > deadline) break;
        try { out.push(await A.fetchAlbum(u)); } catch (e) { if (["robots", "captcha", "login", "denied"].includes((e as FetchError).kind)) throw e; }
      }
      break;
    }
  }
  return out;
}

export async function runSource(id: number, manual = false, deadline = Date.now() + 90000, limit = 20) {
  const src = await loadSource(id);
  if (!src) return { ok: false, message: "來源不存在" };
  if (src.adapter === "manual") return { ok: true, message: "手動匯入來源不需要自動更新", stats: {} };
  if (!manual && !src.enabled) return { ok: false, message: "來源已停用" };
  const stats: Stats = {};
  const job = await db().from("wp_job_runs").insert({ job: "collect", source_id: id, status: "running" }).select("id").single();
  const next = (h: number) => new Date(Date.now() + Math.max(0.25, h || 12) * 3600e3).toISOString();
  try {
    if (!src.auto_collect_allowed) throw new FetchError("robots", "此來源未允許自動蒐集（請先完成驗證並勾選允許）");
    const kws = src.keywords?.length ? src.keywords : DEFAULT_KEYWORDS;
    for (const c of await candidates(src, kws, limit, deadline)) {
      if (Date.now() > deadline + 15000) break;
      await collectOne(src, c, stats, "source");
    }
    const { count } = await db().from("wp_album_links").select("album_id", { count: "exact", head: true }).eq("source_id", id);
    await db().from("wp_sources").update({ status: ["disabled", "no_display"].includes(src.status) ? src.status : "ok", last_run_at: new Date().toISOString(),
      last_success_at: new Date().toISOString(), next_run_at: next(src.interval_hours), last_error: "", item_count: count || 0 }).eq("id", id);
    const msg = `新增 ${stats.added || 0}、更新 ${stats.updated || 0}、合併 ${stats.merged || 0}、新照片 ${stats.photos_new || 0}` + (stats.skipped_minor ? `、略過未成年 ${stats.skipped_minor}` : "");
    await log(id, "info", msg);
    await db().from("wp_job_runs").update({ finished_at: new Date().toISOString(), status: "ok", added: stats.added || 0, updated: stats.updated || 0, message: msg }).eq("id", job.data?.id);
    return { ok: true, message: msg, stats };
  } catch (e) {
    const fe = e as FetchError;
    const st = STATUS_BY_ERROR[fe.kind] || "temp_fail";
    await db().from("wp_sources").update({ status: st, last_run_at: new Date().toISOString(), next_run_at: next(st === "temp_fail" ? 1 : 168), last_error: fe.message }).eq("id", id);
    await log(id, "error", `[${fe.kind || "error"}] ${fe.message}`);
    await db().from("wp_job_runs").update({ finished_at: new Date().toISOString(), status: "error", message: fe.message }).eq("id", job.data?.id);
    return { ok: false, message: fe.message, status: st, stats };
  }
}

export async function testSource(id: number) {
  const src = await loadSource(id);
  const checks: any = { reachable: false, robots: null, login_required: false };
  let ok = false, message = "";
  try {
    if (src.adapter === "manual") { ok = true; message = "手動匯入來源不需要連線測試"; }
    else if (src.adapter === "wikimedia_commons") { const j = await A.commonsApi({ action: "query", meta: "siteinfo" }); ok = !!j.query; message = ok ? "Commons API 連線成功" : "回應格式異常"; checks.robots = true; }
    else if (src.adapter === "internet_archive") { const r = await A.iaSearch("portrait", 1); ok = Array.isArray(r); message = "Internet Archive API 連線成功"; checks.robots = true; }
    else if (src.adapter === "openverse") { await A.openverseSearch("portrait", src.config?.token || "", 99); ok = true; message = "Openverse API 連線成功"; checks.robots = true; }
    else {
      const { robotsAllowed, validateUrl, detectLoginWall } = await import("./net.ts");
      checks.robots = await robotsAllowed(await validateUrl(src.base_url));
      const r = await safeFetch(src.base_url, { robots: false, retries: 0 });
      if ((r.headers.get("content-type") || "").includes("html")) checks.login_required = detectLoginWall(r.text());
      if (src.adapter === "rss") { const items = await A.rssCollect(src.base_url, null, 200); message = `RSS 正常，共 ${items.length} 筆項目`; }
      else message = "連線成功";
      ok = checks.robots !== false && !checks.login_required;
      if (checks.robots === false) message = "robots.txt 不允許自動擷取";
      if (checks.login_required) message = "偵測到登入要求";
    }
    checks.reachable = true;
  } catch (e) {
    const fe = e as FetchError;
    message = fe.message;
    if (fe.kind === "login") checks.login_required = true;
    if (fe.kind === "robots") checks.robots = false;
  }
  let status = src.status;
  const patch: any = { robots_checked_at: new Date().toISOString() };
  if (ok) { status = ["disabled", "no_display"].includes(src.status) ? src.status : "ok"; patch.last_error = ""; if (["wikimedia_commons", "internet_archive", "openverse"].includes(src.adapter)) patch.auto_collect_allowed = true; }
  else { status = checks.login_required ? "login_required" : checks.robots === false ? "no_auto" : "temp_fail"; patch.last_error = message; if (checks.robots === false) patch.auto_collect_allowed = false; }
  patch.status = status;
  await db().from("wp_sources").update(patch).eq("id", id);
  await log(id, ok ? "info" : "warn", "測試連線：" + message);
  return { ok, message, checks };
}

export async function checkLinks(limit = 10, albumIds: number[] | null = null, deadline = Date.now() + 30000) {
  let q = db().from("wp_albums").select("id,url");
  if (albumIds?.length) q = q.in("id", albumIds);
  else q = q.or(`last_verified_at.is.null,last_verified_at.lt.${new Date(Date.now() - 7 * 86400e3).toISOString()}`).order("last_verified_at", { nullsFirst: true }).limit(limit);
  const { data } = await q;
  const res: Record<string, number> = { ok: 0, broken: 0, temp_fail: 0 };
  for (const a of data || []) {
    if (Date.now() > deadline) break;
    let st = "ok";
    try { await safeFetch(a.url, { retries: 0, timeoutMs: 12000, maxBytes: 3 * 1024 * 1024 }); }
    catch (e) { const fe = e as FetchError; st = fe.kind === "http" && /^(404|410)/.test(fe.message) ? "broken" : fe.kind === "login" ? "ok" : "temp_fail"; }
    res[st]++;
    await db().from("wp_albums").update({ link_status: st, last_verified_at: new Date().toISOString() }).eq("id", a.id);
  }
  return res;
}

export async function ensureAlbumPhotos(albumId: number) {
  const { data: a } = await db().from("wp_albums").select("*").eq("id", albumId).single();
  if (!a?.display_allowed) return { display_allowed: false, photos: [] };
  const { data: existing } = await db().from("wp_album_photos").select("*").eq("album_id", albumId).order("idx");
  const want = a.photo_count || 0;
  if (existing?.length && (existing.length >= Math.min(want, 300) || existing.length >= 50)) return { display_allowed: true, photos: existing };
  const src = await loadSource(a.source_id);
  let photos: A.PhotoCand[] = [];
  try {
    if (src?.adapter === "wikimedia_commons") photos = await A.commonsCategoryFiles(a.source_album_id, 300);
    else if (src?.adapter === "internet_archive") photos = await A.iaPhotos(a.source_album_id, a.license);
  } catch (e) { await log(src?.id ?? null, "warn", `載入相簿照片失敗：${(e as Error).message}`); }
  if (photos.length) {
    await db().from("wp_album_photos").delete().eq("album_id", albumId);
    await db().from("wp_album_photos").insert(photos.map((p, i) => ({ album_id: albumId, idx: i, image_url: p.image_url, thumb_url: p.thumb_url || "", page_url: p.page_url || "",
      width: p.width ?? null, height: p.height ?? null, author: (p.author || "").slice(0, 200), license: (p.license || "").slice(0, 200), sha1: p.sha1 || "" })));
    await db().from("wp_albums").update({ photo_count: Math.max(want, photos.length) }).eq("id", albumId);
    if (a.person_id && a.age_status === "confirmed_adult" && src?.adapter === "wikimedia_commons") {
      const { data: p } = await db().from("wp_people").select("wikidata_id,nationality").eq("id", a.person_id).single();
      await harvestPhotos(photos, { person_id: a.person_id, confirmed: !!p?.wikidata_id, basis: "wikidata_category", source_id: src.id, album_id: albumId,
        country: p?.nationality || "", categories: a.categories || [] });
    }
  }
  const { data: fresh } = await db().from("wp_album_photos").select("*").eq("album_id", albumId).order("idx");
  return { display_allowed: true, photos: fresh || [] };
}
