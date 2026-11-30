// 世界寫真館 V3.0 AI 探索代理人：統一工具調度介面。前端本機 AI 只送出「工具名稱＋參數」，這裡驗證後執行並回傳真實結果
import { db } from "./db.ts";
import { FetchError } from "./net.ts";
import * as T from "./tools.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function authorize(req: Request) {
  const { data: cfg } = await db().from("wp_config").select("owner_id,worker_secret").eq("id", 1).single();
  const w = req.headers.get("x-wp-worker");
  if (w && cfg?.worker_secret && w === cfg.worker_secret) return true;
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data } = await db().auth.getUser(tok);
  return !!(data?.user && cfg?.owner_id && data.user.id === cfg.owner_id);
}

const str = (v: any, max = 400) => String(v ?? "").slice(0, max);
const url = (v: any) => { const s = str(v, 2000); if (!/^https?:\/\//i.test(s)) throw new FetchError("args", "網址必須以 http(s):// 開頭"); return s; };
// 工具白名單與參數驗證：模型不能呼叫清單外的工具，也不能傳入任意參數
const TOOLS: Record<string, (a: any) => Promise<any> | any> = {
  search_web: (a) => T.searchWeb({ q: str(a.q), country: str(a.country, 3), lang: str(a.lang, 8), count: Number(a.count) || 20, offset: Number(a.offset) || 0 }),
  search_images: (a) => T.searchImages({ q: str(a.q), country: str(a.country, 3), lang: str(a.lang, 8), count: Number(a.count) || 100 }),
  get_web_context: (a) => T.webContext({ q: str(a.q), country: str(a.country, 3), lang: str(a.lang, 8), urls: Number(a.urls) || 5 }),
  search_flickr: (a) => T.searchFlickr({ q: str(a.q), count: Number(a.count) || 50 }),
  inspect_source: (a) => T.inspectSource({ url: url(a.url) }),
  inspect_album: (a) => T.inspectSource({ url: url(a.url), deep: true }),
  detect_rss: (a) => T.detectRss({ url: url(a.url) }),
  detect_sitemap: (a) => T.detectSitemap({ url: url(a.url) }),
  check_image_quality: (a) => T.checkImageQuality({ urls: (Array.isArray(a.urls) ? a.urls : []).map((u: any) => url(u)).slice(0, 8) }),
  find_duplicates: (a) => T.findDuplicates({ items: (Array.isArray(a.items) ? a.items : []).slice(0, 2000).map((x: any) => ({ ...x, url: str(x.url, 2000) })) }),
  create_album: (a) => T.createAlbum({ title: str(a.title, 120), page_url: a.photo_ids?.length ? str(a.page_url, 2000) : url(a.page_url), theme: str(a.theme, 40), note: str(a.note, 200),
    images: (Array.isArray(a.images) ? a.images : []).slice(0, 200).map((x: any) => ({ url: url(x.url), w: Number(x.w) || 0, alt: str(x.alt, 120) })),
    photo_ids: (Array.isArray(a.photo_ids) ? a.photo_ids : []).map(Number).filter(Boolean).slice(0, 500) }),
  register_source: (a) => T.registerSource({ url: url(a.url), name: str(a.name, 80), lang: str(a.lang, 8), keywords: (Array.isArray(a.keywords) ? a.keywords : []).map((k: any) => str(k, 60)) }),
  repair_source: (a) => T.repairSource({ ids: (Array.isArray(a.ids) ? a.ids : []).map(Number).filter(Boolean).slice(0, 30), dry_run: !!a.dry_run }),
  search_library: (a) => T.searchLibrary({ what: (["sources", "failing_sources", "photos", "recent_photos", "albums"].includes(a.what) ? a.what : "photos"), q: str(a.q, 80), limit: Number(a.limit) || 50 }),
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await authorize(req))) return json({ error: "未授權" }, 401);
    const b = await req.json().catch(() => ({}));
    if (b.action === "usage") return json({ ...(await T.braveUsage()), labels: T.FREE_LABEL });
    if (b.action === "known_hosts") return json({ hosts: await T.knownHosts() });
    if (b.action === "tools") return json({ tools: Object.keys(TOOLS) });
    if (b.action !== "tool") return json({ error: "未知的操作" }, 400);
    const fn = TOOLS[String(b.name)];
    if (!fn) return json({ ok: false, error: `不存在的工具：${String(b.name).slice(0, 40)}` }, 400);
    const t0 = Date.now();
    try {
      const data = await fn(b.args || {});
      return json({ ok: true, tool: b.name, ms: Date.now() - t0, data });
    } catch (e) {
      const fe = e as FetchError;
      return json({ ok: false, tool: b.name, ms: Date.now() - t0, kind: fe.kind || "error", error: fe.message.slice(0, 300) });
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
