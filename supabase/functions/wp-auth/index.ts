// 世界寫真館：免電子郵件的擁有者登入
// - 第一次使用：設定存取密碼，系統建立專屬（已確認、不寄信）的擁有者帳號，並產生一次性顯示的救援碼
// - 之後：只需輸入存取密碼；忘記時以救援碼重設（限制失敗次數）
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function serviceKey() {
  const k = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (k) return k;
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["default"] || ""; } catch { return ""; }
}
const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });

const OWNER_EMAIL = "owner@world-photobook.app";
const MAX_FAILS = 5, WINDOW_MS = 15 * 60e3;

async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
const normCode = (s: string) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function newCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 去除易混淆字元
  const r = crypto.getRandomValues(new Uint8Array(16));
  const s = Array.from(r).map((x) => abc[x % abc.length]).join("");
  return s.match(/.{4}/g)!.join("-");
}
async function priv(key: string) { return (await db.from("wp_private").select("value").eq("key", key).maybeSingle()).data?.value ?? null; }
async function setPriv(key: string, value: string) { await db.from("wp_private").upsert({ key, value }); }
async function ownerId(): Promise<string | null> { return (await db.from("wp_config").select("owner_id").eq("id", 1).single()).data?.owner_id ?? null; }
function checkPw(pw: string) { if (String(pw || "").length < 8) throw new Error("密碼至少需要 8 個字元"); if (String(pw).length > 72) throw new Error("密碼太長"); }

async function info() {
  const oid = await ownerId();
  if (!oid) return { has_owner: false };
  const { data } = await db.auth.admin.getUserById(oid);
  return { has_owner: true, email: data.user?.email || "" };
}

async function setup(password: string) {
  checkPw(password);
  if (await ownerId()) throw new Error("已設定擁有者，請直接輸入存取密碼登入");
  let uid = "";
  const created = await db.auth.admin.createUser({ email: OWNER_EMAIL, password, email_confirm: true, user_metadata: { app: "world-photobook" } });
  if (created.error) {
    // 先前建立過但尚未成為擁有者（例如中途中斷）：找出並更新密碼
    const { data } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const u = data?.users?.find((x) => x.email === OWNER_EMAIL);
    if (!u) throw new Error(created.error.message);
    await db.auth.admin.updateUserById(u.id, { password, email_confirm: true });
    uid = u.id;
  } else uid = created.data.user!.id;
  // 只有在尚無擁有者時才寫入（避免同時設定）
  const { data: rows } = await db.from("wp_config").update({ owner_id: uid }).eq("id", 1).is("owner_id", null).select("id");
  if (!rows?.length) throw new Error("已設定擁有者，請直接輸入存取密碼登入");
  const code = newCode();
  await setPriv("owner_recovery", await sha256(normCode(code)));
  return { email: OWNER_EMAIL, recovery_code: code };
}

async function reset(recovery: string, password: string) {
  checkPw(password);
  const oid = await ownerId();
  if (!oid) throw new Error("尚未設定擁有者");
  const now = Date.now();
  let fails: number[] = [];
  try { fails = JSON.parse((await priv("owner_reset_fails")) || "[]").filter((t: number) => now - t < WINDOW_MS); } catch { fails = []; }
  if (fails.length >= MAX_FAILS) throw new Error("嘗試次數過多，請 15 分鐘後再試");
  const stored = await priv("owner_recovery");
  if (!stored || (await sha256(normCode(recovery))) !== stored) {
    fails.push(now);
    await setPriv("owner_reset_fails", JSON.stringify(fails));
    await new Promise((r) => setTimeout(r, 800));
    throw new Error(`救援碼不正確（剩餘 ${MAX_FAILS - fails.length} 次）`);
  }
  const { data, error } = await db.auth.admin.updateUserById(oid, { password });
  if (error) throw new Error(error.message);
  await setPriv("owner_reset_fails", "[]");
  return { email: data.user?.email || "" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "不支援的方法" }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case "info": return json(await info());
      case "setup": return json(await setup(String(b.password || "")));
      case "reset": return json(await reset(String(b.recovery_code || ""), String(b.password || "")));
      default: return json({ error: "未知的操作" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
