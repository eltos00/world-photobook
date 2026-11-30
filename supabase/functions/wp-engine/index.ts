// 世界寫真館雲端引擎：排程工作（pg_cron 每分鐘呼叫）與需要對外連線的網站操作
import { db, log } from "./db.ts";
import { FetchError, safeFetch, validateUrl } from "./net.ts";
import * as A from "./adapters.ts";
import { checkLinks, collectOne, ensureAlbumPhotos, loadSource, runSource, sourceByAdapter, testSource } from "./sources.ts";
import { discoveryTick } from "./discovery.ts";
import { analyzePending, harvestPhotos } from "./photos.ts";
import { entities } from "./wikidata.ts";
import { ingestAlbum, upsertPerson } from "./ingest.ts";
import { enrichPending, enrichPerson } from "./profile.ts";
import { reclassifyAlbums, reclassifyPhotos } from "./reclass.ts";
import { buildQueries, engineConfigs, engineSearch } from "./engines.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function config() {
  const { data } = await db().from("wp_config").select("*").eq("id", 1).single();
  return data;
}

async function authorize(req: Request): Promise<"worker" | "owner" | null> {
  const cfg = await config();
  const w = req.headers.get("x-wp-worker");
  if (w && cfg?.worker_secret && w === cfg.worker_secret) return "worker";
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data } = await db().auth.getUser(tok);
  if (data?.user && cfg?.owner_id && data.user.id === cfg.owner_id) return "owner";
  return null;
}

// ------------------------------------------------------------ 背景排程
async function tick(budgetMs = 110000) {
  const start = Date.now();
  const deadline = start + budgetMs;
  const now = new Date().toISOString();
  const { data: locked } = await db().from("wp_config").update({ worker_lock_until: new Date(Date.now() + budgetMs + 20000).toISOString() })
    .eq("id", 1).or(`worker_lock_until.is.null,worker_lock_until.lt.${now}`).select("first_run_done");
  if (!locked?.length) return { skipped: "另一個排程工作正在執行" };
  const out: any = {};
  try {
    if (!locked[0].first_run_done) {
      const { count } = await db().from("wp_albums").select("id", { count: "exact", head: true });
      if (!count) await db().rpc("wp_discovery_start", { p: { mode: "global", target: 50 } });
      await db().from("wp_config").update({ first_run_done: true }).eq("id", 1);
      out.first_run = true;
    }
    const { data: auto } = await db().from("wp_settings").select("value").eq("key", "auto_update").maybeSingle();
    out.analysis = await analyzePending(5, Date.now() + 25000);
    if (out.analysis.analyzed) {
      out.refresh = (await db().rpc("wp_refresh_photobooks", { only_id: null })).data;
      out.auto_books = await autoPhotobooks();
    }
    // 既有照片補抓原始分類、依證據重算主題（每輪 50 張）
    if (Date.now() < deadline - 60000) {
      const n = await reclassifyPhotos(50).catch(() => 0);
      if (n) out.reclassified = n;
      else if (!(await db().from("wp_settings").select("value").eq("key", "albums_reclassified_v2").maybeSingle()).data) {
        out.albums_reclassified = await reclassifyAlbums();
        await db().from("wp_settings").upsert({ key: "albums_reclassified_v2", value: true });
      }
    }
    // 新人物：補上介紹、公開身材數據與出版寫真集書目（每輪最多 2 位）
    if (Date.now() < deadline - 50000) out.enriched = (await enrichPending(2, Date.now() + 30000).catch(() => [])).length;
    out.discovery = await discoveryTick(deadline - 10000);
    if (auto?.value !== false && Date.now() < deadline - 40000) {
      const { data: due } = await db().from("wp_sources").select("id").eq("enabled", true).eq("auto_collect_allowed", true).gt("interval_hours", 0)
        .not("status", "in", "(disabled,no_auto,login_required)").or(`next_run_at.is.null,next_run_at.lte.${new Date().toISOString()}`).order("next_run_at", { nullsFirst: true }).limit(1);
      if (due?.length) out.source = await runSource(due[0].id, false, deadline - 30000, 10);
    }
    if (Date.now() < deadline - 15000 && new Date().getUTCMinutes() % 30 === 0) out.links = await checkLinks(5, null, deadline - 8000);
  } finally {
    await db().from("wp_config").update({ worker_lock_until: null }).eq("id", 1);
  }
  out.ms = Date.now() - start;
  return out;
}

// 有 10 張以上合格照片、但還沒有任何寫真集的人物 → 自動建立動態虛擬寫真集
async function autoPhotobooks() {
  const { data: s } = await db().from("wp_settings").select("value").eq("key", "auto_photobooks").maybeSingle();
  if (s?.value === false) return 0;
  const { data: ppl } = await db().from("wp_photos").select("person_id").eq("status", "active").eq("display_allowed", true).eq("person_confirmed", true)
    .not("person_id", "is", null).gte("width", 600).gte("height", 600).limit(5000);
  const counts = new Map<number, number>();
  for (const p of ppl || []) counts.set(p.person_id, (counts.get(p.person_id) || 0) + 1);
  let made = 0;
  for (const [pid, n] of counts) {
    if (n < 10 || made >= 3) continue;
    const { count } = await db().from("wp_virtual_albums").select("id", { count: "exact", head: true }).eq("person_id", pid);
    if (count) continue;
    const r = await db().rpc("wp_build_photobooks", { p: { person_id: pid, target_count: 30, mode: "dynamic", theme: "公開攝影精選" } });
    if (r.data?.created) made++;
  }
  return made;
}

// ------------------------------------------------------------ 網站操作
async function action(name: string, b: any) {
  const deadline = Date.now() + 100000;
  switch (name) {
    case "ping": return { ok: true };
    case "tick": return await tick(Math.min(110000, Number(b.budget_ms) || 110000));
    case "test_source": return await testSource(Number(b.id));
    case "run_source": return await runSource(Number(b.id), true, deadline - 20000, Number(b.limit) || 15);
    case "detect_feeds": return await A.discoverFeeds(String(b.url || ""));
    case "check_links": return await checkLinks(Number(b.limit) || 10, b.album_ids || null, deadline - 10000);
    case "album_photos": return await ensureAlbumPhotos(Number(b.album_id));
    case "import_url": {
      const cand = await A.fetchAlbum(String(b.url || "").trim());
      if (b.title) cand.title = b.title;
      if (b.free_status) cand.free_status = b.free_status;
      if (b.categories?.length) cand.categories = b.categories;
      if (b.country) cand.countries = [b.country];
      if (b.person_name) cand.person = { name: b.person_name, nationality: b.country || "", age_status: b.adult_confirmed ? "confirmed_adult" : "unknown" };
      if (b.adult_confirmed) cand.age_status = "confirmed_adult";
      let src = await sourceByAdapter("manual");
      if (!src) src = (await db().from("wp_sources").insert({ name: "手動匯入", adapter: "manual", enabled: true, status: "ok", interval_hours: 0, cover_hotlink: true }).select("*").single()).data;
      const r = await ingestAlbum(src, cand, "manual");
      const { data: album } = await db().from("wp_albums").select("id,title,review_status").eq("id", r.album_id ?? -1).maybeSingle();
      return { result: r.result, album };
    }
    case "import_photo": {
      // 使用者合法取得並自行匯入的照片（以圖片網址匯入，系統不另行複製儲存）
      if (!b.confirm_rights) throw new FetchError("blocked", "請先確認你擁有此照片的合法使用權");
      const u = await validateUrl(String(b.image_url || ""));
      const head = await safeFetch(u.href, { maxBytes: 25 * 1024 * 1024, retries: 0 });
      if (!(head.headers.get("content-type") || "").startsWith("image/")) throw new FetchError("http", "網址不是圖片");
      const src = await sourceByAdapter("manual");
      const h = await harvestPhotos([{ image_url: u.href, page_url: b.page_url || "", author: b.photographer || "", license: "user-owned", title: b.title || "", published_at: b.published_at || "" }],
        { person_id: b.person_id ? Number(b.person_id) : null, confirmed: !!(b.person_id && b.confirm_identity), basis: "user_import", source_id: src?.id ?? null, album_id: null,
          country: b.country || "", categories: b.categories || [] });
      await analyzePending(1, Date.now() + 30000);
      return h;
    }
    case "live_search": {
      const queries: string[] = (b.queries || []).slice(0, 3);
      const report = [];
      for (const ad of ["wikimedia_commons", "openverse", "internet_archive"]) {
        const src = await sourceByAdapter(ad);
        if (!src?.enabled || !src.auto_collect_allowed || Date.now() > deadline - 30000) continue;
        const stats: any = {};
        try {
          for (const q of queries) {
            const cands = ad === "wikimedia_commons" ? (await Promise.all((await A.commonsSearchCategories(q, 3)).map((t) => A.commonsCategoryAlbum(t, 4)))).filter(Boolean) as A.AlbumCand[]
              : ad === "openverse" ? await A.openverseSearch(q, src.config?.token || "", 3) : await A.iaSearch(q, 4);
            for (const c of cands) await collectOne(src, c, stats, "live_search");
            if (Date.now() > deadline - 30000) break;
          }
          report.push({ source_id: src.id, name: src.name, added: (stats.added || 0) + (stats.merged || 0) });
        } catch (e) { report.push({ source_id: src.id, name: src.name, error: (e as Error).message }); }
      }
      return { sources: report, queries };
    }
    case "discover_web": {
      const { data: s } = await db().from("wp_settings").select("value").eq("key", "discovery").maybeSingle();
      const { data: key } = await db().from("wp_private").select("value").eq("key", "brave_key").maybeSingle();
      const cfg = s?.value || {};
      const results: any[] = [], errors: string[] = [], providers: string[] = [];
      for (const q of (b.queries || []).slice(0, 2)) {
        if (cfg.searxng_url) {
          providers.includes("SearXNG") || providers.push("SearXNG");
          try {
            const r = await safeFetch(cfg.searxng_url.replace(/\/$/, "") + "/search", { params: { q, format: "json", safesearch: "1" }, robots: false, retries: 0 });
            for (const x of (r.json().results || []).slice(0, 15)) results.push({ title: x.title, url: x.url, snippet: x.content || "", provider: "SearXNG", query: q });
          } catch (e) { errors.push(`SearXNG：${(e as Error).message}`); }
        }
        if (key?.value) {
          providers.includes("Brave Search API") || providers.push("Brave Search API");
          try {
            const r = await safeFetch("https://api.search.brave.com/res/v1/web/search", { robots: false, retries: 0, params: { q, count: "20", safesearch: "moderate" },
              headers: { "X-Subscription-Token": key.value, Accept: "application/json" } });
            for (const x of (r.json().web?.results || [])) results.push({ title: x.title, url: x.url, snippet: x.description || "", provider: "Brave", query: q });
          } catch (e) { errors.push(`Brave：${(e as Error).message}`); }
        }
      }
      const seen = new Set<string>();
      const uniq = results.filter((r) => /^https?:/.test(r.url) && !seen.has(r.url) && seen.add(r.url));
      return { providers, results: uniq, errors };
    }
    case "set_secret": {
      if (!["brave_key", "ai_key", "flickr_key", "openverse_token"].includes(b.key)) throw new Error("不支援的設定");
      if (b.value) await db().from("wp_private").upsert({ key: b.key, value: String(b.value) });
      else await db().from("wp_private").delete().eq("key", b.key);
      return { ok: true };
    }
    case "secret_status": {
      const { data } = await db().from("wp_private").select("key");
      return { keys: (data || []).map((x: any) => x.key) };
    }
    case "person_photos_discover": {
      const { data: p } = await db().from("wp_people").select("*").eq("id", Number(b.person_id)).single();
      if (!p?.wikidata_id) return { added: 0, message: "此人物沒有 Wikidata 識別碼，無法以公開署名資料確認照片身分" };
      const commons = await sourceByAdapter("wikimedia_commons");
      const ent = (await entities([p.wikidata_id]))[p.wikidata_id];
      let photos: A.PhotoCand[] = [];
      if (ent?.commons_category) photos = await A.commonsCategoryFiles(`Category:${ent.commons_category}`, 80);
      const dep = await A.commonsDepicts(p.wikidata_id, 50);
      const skip = [ent?.commons_category || "", p.name_en, p.name_original];
      const h1 = await harvestPhotos(photos, { person_id: p.id, confirmed: p.age_status === "confirmed_adult", basis: "wikidata_category", source_id: commons?.id ?? null, album_id: null, country: p.nationality, skip_events: skip });
      const h2 = await harvestPhotos(dep, { person_id: p.id, confirmed: p.age_status === "confirmed_adult", basis: "commons_depicts", source_id: commons?.id ?? null, album_id: null, country: p.nationality, skip_events: skip });
      const an = await analyzePending(6, deadline - 20000);
      return { added: h1.added + h2.added, existing: h1.existing + h2.existing, analyzed: an.analyzed, pending: true };
    }
    case "analyze_now": return await analyzePending(Number(b.limit) || 6, deadline - 10000);
    case "enrich_person": return await enrichPerson(Number(b.person_id));
    case "reclassify": {
      let photos = 0;
      while (Date.now() < deadline - 25000) { const n = await reclassifyPhotos(50); photos += n; if (!n) break; }
      return { photos, albums: await reclassifyAlbums() };
    }
    case "theme_photos": {
      const { data: p } = await db().from("wp_people").select("*").eq("id", Number(b.person_id)).single();
      if (!p?.wikidata_id || p.age_status !== "confirmed_adult") return { added: 0, message: "人物需具 Wikidata 且確認成年" };
      return await themePhotosFor(p);
    }
    case "person_add": return await personAdd(String(b.qid || ""));
    case "engine_search": return await engineSearch(b, deadline);
    case "engine_queries": return { queries: buildQueries(String(b.country || "global"), String(b.theme || "swimsuit"), String(b.depth || "deep")) };
    case "engines_status": return { engines: (await engineConfigs()).map(({ cfg, ...e }: any) => ({ ...e, avg_long_edge: e.long_edge_n ? Math.round(e.long_edge_sum / e.long_edge_n) : null,
      success_rate: e.calls_total ? Math.round((100 * e.calls_ok) / e.calls_total) : null })) };
    case "ai_test": case "ai_translate": case "ai_expand": return await aiAction(name, b);
    default: throw new Error(`未知的操作：${name}`);
  }
}

// 主題照片（泳裝、寫真等）：以 Commons「描繪」標記或人物分類搭配主題詞搜尋
async function themePhotosFor(p: any) {
  const commons = await sourceByAdapter("wikimedia_commons");
  const ent = (await entities([p.wikidata_id]))[p.wikidata_id];
  const found: A.PhotoCand[] = [...await A.commonsSearchFiles(`haswbstatement:P180=${p.wikidata_id} ${A.THEME_QUERY}`, 50)];
  if (ent?.commons_category) found.push(...await A.commonsSearchFiles(`incategory:"${ent.commons_category.replace(/"/g, "")}" ${A.THEME_QUERY}`, 50));
  const h = await harvestPhotos(found, { person_id: p.id, confirmed: true, basis: "commons_depicts", source_id: commons?.id ?? null, album_id: null,
    country: p.nationality, skip_events: [ent?.commons_category || "", p.name_en, p.name_original] });
  await db().from("wp_seen").upsert({ key: "theme:" + p.wikidata_id, kind: "theme" });
  return { found: found.length, added: h.added, existing: h.existing };
}

// 搜尋時找到、但尚未收錄的人物：依 Wikidata 確認為成年女性後收錄，並蒐集公開授權照片與詳細資料
async function personAdd(qid: string) {
  if (!/^Q\d+$/.test(qid)) throw new Error("Wikidata 編號格式不正確");
  const pc = (await entities([qid]))[qid];
  if (!pc) throw new Error("Wikidata 查無此人物");
  if (!pc.female) throw new Error("此人物依 Wikidata 不是女性，未收錄");
  if (pc.age_status !== "confirmed_adult") throw new Error("無法以公開出生日期確認成年，依規定不收錄");
  const up = await upsertPerson(pc, "search");
  if (!up.id) throw new Error("收錄失敗");
  const commons = await sourceByAdapter("wikimedia_commons");
  const stats: any = {};
  if (pc.commons_category && commons) {
    const album = await A.commonsCategoryAlbum(`Category:${pc.commons_category}`, 1);
    if (album) { album.person = pc; album.age_status = "confirmed_adult"; await collectOne(commons, album, stats, "search"); }
  }
  const dep = await A.commonsDepicts(qid, 40).catch(() => []);
  const h = await harvestPhotos(dep, { person_id: up.id, confirmed: true, basis: "commons_depicts", source_id: commons?.id ?? null, album_id: null,
    country: pc.nationality || "", skip_events: [pc.commons_category || "", pc.name_en || "", pc.name_original || ""] });
  const theme = await themePhotosFor({ id: up.id, wikidata_id: qid, nationality: pc.nationality, name_en: pc.name_en, name_original: pc.name_original }).catch(() => ({ added: 0 }));
  const prof = await enrichPerson(up.id).catch((e) => ({ error: (e as Error).message }));
  return { person_id: up.id, is_new: up.isNew, photos: (stats.photos_new || 0) + h.added + (theme as any).added, profile: prof };
}

async function aiAction(name: string, b: any) {
  const { data: s } = await db().from("wp_settings").select("value").eq("key", "ai").maybeSingle();
  const { data: k } = await db().from("wp_private").select("value").eq("key", "ai_key").maybeSingle();
  const cfg = s?.value || {};
  if (!cfg.enabled) throw new Error("AI 功能未啟用");
  const chat = async (system: string, user: string, max = 300) => {
    const r = await safeFetch(String(cfg.endpoint).replace(/\/$/, "") + "/chat/completions", { method: "POST", robots: false, retries: 0, timeoutMs: 60000,
      headers: { "Content-Type": "application/json", ...(k?.value ? { Authorization: `Bearer ${k.value}` } : {}) },
      body: JSON.stringify({ model: cfg.model, temperature: 0.2, max_tokens: max, messages: [{ role: "system", content: system }, { role: "user", content: user }] }) });
    return String(r.json().choices?.[0]?.message?.content || "").trim();
  };
  if (name === "ai_test") return { ok: true, message: "模型回應：" + (await chat("只回答 OK", "ping", 5)).slice(0, 40) };
  if (name === "ai_translate") {
    const { data: a } = await db().from("wp_albums").select("title,title_original").eq("id", Number(b.album_id)).single();
    const t = (await chat("把寫真相簿標題翻譯成繁體中文，只輸出譯文；人名保留原文，不要新增任何資訊。", a?.title_original || a?.title || "", 120)).split("\n")[0].slice(0, 200);
    await db().from("wp_albums").update({ title_zh: t, title_zh_pending: true }).eq("id", Number(b.album_id));
    return { title_zh: t, pending: true };
  }
  const out = await chat("為攝影相簿搜尋擴充多語言同義詞，只輸出 JSON 陣列（最多 12 個），不要虛構人名或網站。", String(b.q || ""), 300);
  let terms: string[] = [];
  try { terms = JSON.parse(out.match(/\[[\s\S]*\]/)?.[0] || "[]").map(String).slice(0, 12); } catch { /* 忽略 */ }
  return { terms, pending: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const who = await authorize(req);
    if (!who) return json({ error: "未授權" }, 401);
    const body = await req.json().catch(() => ({}));
    const name = String(body.action || (who === "worker" ? "tick" : ""));
    if (who === "worker" && name === "tick") {
      // 立即回應 pg_net，實際工作於背景執行（不受請求逾時影響）
      // @ts-ignore EdgeRuntime 為 Supabase 執行環境提供
      EdgeRuntime.waitUntil(tick().catch((e) => log(null, "error", `排程錯誤：${(e as Error).message}`)));
      return json({ accepted: true });
    }
    return json(await action(name, body));
  } catch (e) {
    const fe = e as FetchError;
    return json({ error: fe.message || String(e), kind: fe.kind }, 400);
  }
});
