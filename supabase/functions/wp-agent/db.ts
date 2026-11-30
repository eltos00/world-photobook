import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";

let client: SupabaseClient | null = null;
let override: SupabaseClient | null = null;
export function setTestDb(c: SupabaseClient | null) { override = c; }

export function serviceKey(): string {
  const k = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (k) return k;
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}")["default"] || ""; } catch { return ""; }
}

export function db(): SupabaseClient {
  if (override) return override;
  if (!client) client = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey(), { auth: { persistSession: false } });
  return client;
}

export async function must<T>(p: PromiseLike<{ data: T; error: any }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message || String(error));
  return data;
}

export async function log(sourceId: number | null, level: string, message: string) {
  await db().from("wp_source_logs").insert({ source_id: sourceId, level, message: message.slice(0, 2000) });
}
