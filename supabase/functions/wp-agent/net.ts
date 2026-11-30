// 安全網路存取：協定／連接埠／內部位址限制、逐跳驗證重新導向、跨呼叫的主機限速、robots.txt、登入牆與 CAPTCHA 偵測
import { db } from "./db.ts";

export const UA = "WorldPhotobook/2.1 (https://eltos00.github.io/world-photobook/; private personal photo index; respects robots.txt and API limits)";
export class FetchError extends Error {
  kind: string;
  constructor(kind: string, message: string) { super(message); this.kind = kind; }
}

const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);
let testFetch: typeof fetch | null = null;
export function setTestFetch(f: typeof fetch | null) { testFetch = f; robotsCache.clear(); lastHit.clear(); }

function isPrivateIp(h: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = h.toLowerCase().replace(/^\[|\]$/g, "");
  return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l === "::";
}

export async function validateUrl(raw: string, allowPrivate = false): Promise<URL> {
  let u: URL;
  try { u = new URL(String(raw).trim()); } catch { throw new FetchError("blocked", "網址格式不正確"); }
  if (!["http:", "https:"].includes(u.protocol)) throw new FetchError("blocked", `不允許的協定：${u.protocol}`);
  if (u.username || u.password) throw new FetchError("blocked", "網址不可包含帳號密碼");
  if (allowPrivate) return u;
  if (!ALLOWED_PORTS.has(u.port)) throw new FetchError("blocked", `不允許的連接埠：${u.port}`);
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new FetchError("blocked", "拒絕連線至本機或內部主機");
  }
  if (isPrivateIp(host)) throw new FetchError("blocked", `拒絕連線至內部或保留位址：${host}`);
  if (!testFetch && !/^[\d.]+$/.test(host)) {
    try {
      const recs = await Deno.resolveDns(host, "A");
      for (const ip of recs) if (isPrivateIp(ip)) throw new FetchError("blocked", `拒絕連線至內部位址：${ip}`);
    } catch (e) {
      if (e instanceof FetchError) throw e; // DNS API 不可用時，交由後續連線失敗處理
    }
  }
  return u;
}

const lastHit = new Map<string, number>();
async function throttle(host: string, minMs: number) {
  if (testFetch) return;
  const now = Date.now();
  let last = lastHit.get(host) ?? 0;
  if (!last) {
    const { data } = await db().from("wp_host_hits").select("last_at").eq("host", host).maybeSingle();
    if (data?.last_at) last = new Date(data.last_at).getTime();
  }
  const wait = last + minMs - now;
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 8000)));
  lastHit.set(host, Date.now());
  db().from("wp_host_hits").upsert({ host, last_at: new Date().toISOString() }).then(() => {});
}

const CAPTCHA = ["g-recaptcha", "hcaptcha", "cf-challenge", "challenge-platform", "captcha-container", "cf-turnstile"];
const LOGIN = ["please log in", "sign in to continue", "ログインしてください", "로그인이 필요", "請先登入", "会員登録が必要"];

export interface Res { url: string; status: number; headers: Headers; bytes: Uint8Array; text(): string; json(): any }

export async function safeFetch(url: string, opts: {
  method?: string; headers?: Record<string, string>; body?: string; params?: Record<string, string | string[]>;
  robots?: boolean; allowPrivate?: boolean; timeoutMs?: number; maxBytes?: number; retries?: number; minIntervalMs?: number;
} = {}): Promise<Res> {
  let u = await validateUrl(url, opts.allowPrivate);
  if (opts.params) {
    for (const [k, v] of Object.entries(opts.params)) {
      if (Array.isArray(v)) v.forEach((x) => u.searchParams.append(k, x)); else u.searchParams.set(k, v);
    }
  }
  if (opts.robots !== false && !opts.allowPrivate && !(await robotsAllowed(u))) {
    throw new FetchError("robots", `robots.txt 不允許擷取：${u.href}`);
  }
  const retries = opts.retries ?? 2;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchOnce(u, opts);
    } catch (e) {
      const fe = e as FetchError;
      const retryable = fe.kind === "network" || (fe.kind === "http" && /^(429|5)/.test(fe.message));
      if (!retryable || attempt >= retries) throw e;
      if (!testFetch) await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
    }
  }
}

async function fetchOnce(start: URL, opts: any): Promise<Res> {
  let current = start;
  let method = opts.method || "GET";
  for (let hop = 0; hop < 6; hop++) {
    await throttle(current.hostname, opts.minIntervalMs ?? 1500);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
    let resp: Response;
    try {
      resp = await (testFetch ?? fetch)(current.href, {
        method, redirect: "manual", signal: ctrl.signal, body: opts.body,
        headers: { "User-Agent": UA, "Accept-Language": "zh-TW,zh;q=0.9,ja;q=0.8,en;q=0.7,ko;q=0.6", ...(opts.headers || {}) },
      });
    } catch (e) {
      clearTimeout(timer);
      throw new FetchError("network", `網路錯誤：${(e as Error).message}`);
    }
    if ([301, 302, 303, 307, 308].includes(resp.status)) {
      clearTimeout(timer);
      const loc = resp.headers.get("location");
      if (!loc) throw new FetchError("http", `${resp.status} 重新導向缺少位置`);
      current = await validateUrl(new URL(loc, current).href, opts.allowPrivate);
      if (resp.status === 303) method = "GET";
      continue;
    }
    const max = opts.maxBytes ?? 12 * 1024 * 1024;
    const buf = new Uint8Array(await resp.arrayBuffer());
    clearTimeout(timer);
    if (buf.byteLength > max) throw new FetchError("too_large", "回應內容超過大小上限");
    const s = resp.status;
    if (s === 401 || s === 407) throw new FetchError("login", `${s} 未授權：API 拒絕此請求（可能需要金鑰或超過匿名限制）`);
    if (s === 403) throw new FetchError("denied", "403 拒絕存取（不會嘗試繞過）");
    if (s === 429 || s >= 500) throw new FetchError("http", `${s} 伺服器暫時無法回應`);
    if (s >= 400) throw new FetchError("http", `${s} 無法取得內容`);
    let cached: string | null = null;
    const res: Res = {
      url: current.href, status: s, headers: resp.headers, bytes: buf,
      text() { return cached ??= new TextDecoder().decode(buf); },
      json() { return JSON.parse(this.text()); },
    };
    if ((resp.headers.get("content-type") || "").includes("text/html")) {
      // 只有真正的人機驗證頁才算（Cloudflare 等網站每頁都會載入 challenge-platform 腳本，不能據此判定）
      const head = res.text().slice(0, 200000);
      const low = head.toLowerCase();
      const title = (/<title[^>]*>([^<]{0,120})/i.exec(head)?.[1] || "").trim();
      const interstitial = /just a moment|attention required|access denied|verify you are human|security check|しばらくお待ちください|請稍候|잠시만 기다리/i.test(title);
      const widget = CAPTCHA.filter((m) => m !== "challenge-platform").some((m) => low.includes(m)) && low.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").length < 4000;
      if (interstitial || widget) throw new FetchError("captcha", "頁面要求 CAPTCHA 人機驗證（不會嘗試繞過）");
    }
    return res;
  }
  throw new FetchError("http", "重新導向次數過多");
}

const robotsCache = new Map<string, { at: number; rules: { allow: string[]; disallow: string[] } | null | "all" }>();
export async function robotsAllowed(u: URL): Promise<boolean> {
  const base = `${u.protocol}//${u.host}`;
  let entry = robotsCache.get(base);
  if (!entry || Date.now() - entry.at > 6 * 3600e3) {
    let rules: { allow: string[]; disallow: string[] } | null | "all" = null;
    try {
      const r = await fetchOnce(new URL(base + "/robots.txt"), { maxBytes: 512 * 1024, timeoutMs: 10000 });
      rules = parseRobots(r.text());
    } catch (e) {
      if (["login", "denied"].includes((e as FetchError).kind)) rules = "all";
    }
    entry = { at: Date.now(), rules };
    robotsCache.set(base, entry);
  }
  if (entry.rules === null) return true;
  if (entry.rules === "all") return false;
  const path = u.pathname + u.search;
  const match = (p: string) => {
    if (!p) return -1;
    const re = new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    return re.test(path) ? p.length : -1;
  };
  const a = Math.max(-1, ...entry.rules.allow.map(match));
  const d = Math.max(-1, ...entry.rules.disallow.map(match));
  return d < 0 || a >= d;
}

export function parseRobots(txt: string) {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: any = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], allow: [], disallow: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase()); lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!cur) continue;
      if (k === "allow") cur.allow.push(v);
      if (k === "disallow") cur.disallow.push(v);
    }
  }
  const mine = groups.find((g) => g.agents.some((a) => a.includes("worldphotobook"))) || groups.find((g) => g.agents.includes("*"));
  return mine ? { allow: mine.allow.filter(Boolean), disallow: mine.disallow.filter(Boolean) } : { allow: [], disallow: [] };
}

export function detectLoginWall(html: string) {
  const l = html.toLowerCase();
  return LOGIN.some((m) => l.includes(m));
}
