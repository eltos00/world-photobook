// 世界寫真館搜尋引擎服務：多引擎圖片搜尋、引擎管理、搜尋診斷
import { db } from "./db.ts";
import { FetchError } from "./net.ts";
import { buildQueries, engineConfigs, engineSearch } from "./engines.ts";
import { BraveError, braveSearch, braveTest, DEFAULT_TERMS, errors as braveErrors, REGIONS, THEME_LABEL, termsDict, usage } from "./brave.ts";
import { identifyPhotos } from "./identify.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-worker",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function authorize(req: Request) {
  const { data: cfg } = await db().from("wp_config").select("owner_id,worker_secret").eq("id", 1).single();
  const w = req.headers.get("x-wp-worker");
  if (w && cfg?.worker_secret && w === cfg.worker_secret) return "worker";
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data } = await db().auth.getUser(tok);
  return data?.user && cfg?.owner_id && data.user.id === cfg.owner_id ? "owner" : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await authorize(req))) return json({ error: "未授權" }, 401);
    const b = await req.json().catch(() => ({}));
    switch (String(b.action || "")) {
      case "engine_search": return json(await engineSearch(b, Date.now() + 140000));
      case "engine_queries": return json({ queries: buildQueries(String(b.country || "global"), String(b.theme || "swimsuit"), String(b.depth || "deep")) });
      case "engines_status": return json({ engines: (await engineConfigs()).map(({ cfg, ...e }: any) => ({ ...e,
        avg_long_edge: e.long_edge_n ? Math.round(e.long_edge_sum / e.long_edge_n) : null,
        success_rate: e.calls_total ? Math.round((100 * e.calls_ok) / e.calls_total) : null })) });
      case "identify": {
        const total: any = {};
        const end = Date.now() + 130000;
        while (Date.now() < end - 30000) {
          const r: any = await identifyPhotos(150, end);
          for (const [k, v] of Object.entries(r)) total[k] = (total[k] || 0) + (v as number);
          if (!r.checked) break;
        }
        return json(total);
      }
      // ---------------- Brave 圖片搜尋（金鑰只在後端使用，回應中不包含金鑰）
      case "brave_test": {
        try { return json(await braveTest()); } catch (e) { const be = e as BraveError; return json({ ok: false, kind: be.kind, status: be.status, error: be.message }); }
      }
      case "brave_search": {
        try { return json(await braveSearch(b)); } catch (e) { const be = e as BraveError; return json({ error: be.message, kind: be.kind }, 400); }
      }
      case "brave_status": return json({ usage: await usage(), errors: await braveErrors(20), regions: REGIONS, themes: THEME_LABEL, terms: await termsDict(), default_terms: DEFAULT_TERMS });
      case "brave_config": {
        const { data: e } = await db().from("wp_engines").select("config").eq("key", "brave_images").single();
        const cfg = { ...(e?.config || {}) };
        if (b.monthly_cap !== undefined) cfg.monthly_cap = Math.max(0, Math.min(100000, Number(b.monthly_cap) || 0));
        if (b.daily_cap !== undefined) cfg.daily_cap = Math.max(0, Math.min(10000, Number(b.daily_cap) || 0));
        const patch: any = { config: cfg };
        if (typeof b.enabled === "boolean") patch.enabled = b.enabled;
        await db().from("wp_engines").update(patch).eq("key", "brave_images");
        return json({ ok: true, usage: await usage() });
      }
      case "brave_terms_save": {
        await db().from("wp_settings").upsert({ key: "brave_terms", value: b.terms || {} });
        return json({ ok: true, terms: await termsDict() });
      }
      case "engine_toggle": {
        const patch: any = {};
        if (typeof b.enabled === "boolean") patch.enabled = b.enabled;
        if (typeof b.auto_search === "boolean") patch.auto_search = b.auto_search;
        await db().from("wp_engines").update(patch).eq("key", String(b.key));
        return json({ ok: true });
      }
      default: return json({ error: "未知的操作" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message, kind: (e as FetchError).kind }, 400);
  }
});
