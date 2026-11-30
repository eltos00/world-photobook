// 第 25 章：單張照片索引、授權判定、影像分析（SHA-256、pHash、dHash、尺寸比例、畫質）、去重
import jpeg from "npm:jpeg-js@0.4.4";
import { decode as decodePng } from "npm:fast-png@6.2.0";
import { db } from "./db.ts";
import { safeFetch } from "./net.ts";
import { canonicalize } from "./ingest.ts";
import { dictionary, themesOf } from "./text.ts";
import type { PhotoCand } from "./adapters.ts";

let licCache: Record<string, any> | null = null;
async function licenses() {
  if (!licCache) {
    const { data } = await db().from("wp_photo_licenses").select("*");
    licCache = Object.fromEntries((data || []).map((l: any) => [l.name, l]));
  }
  return licCache!;
}

export function licenseName(raw: string): string {
  const s = (raw || "").toLowerCase();
  if (!s) return "未授權／僅供原站觀看";
  if (/cc0|publicdomain\/zero/.test(s)) return "CC0";
  if (/public domain|^pd\b|pdm|publicdomain\/mark/.test(s)) return "Public domain";
  if (/(cc|creative ?commons)[ -]?by|creativecommons\.org\/licenses\/by/.test(s) || /^by(-|$| )/.test(s)) {
    const nc = /\bnc\b|-nc/.test(s), sa = /\bsa\b|-sa/.test(s), nd = /\bnd\b|-nd/.test(s);
    if (nc && sa) return "CC BY-NC-SA";
    if (nc && nd) return "CC BY-NC-ND";
    if (nc) return "CC BY-NC";
    if (sa) return "CC BY-SA";
    if (nd) return "CC BY-ND";
    return "CC BY";
  }
  if (s === "user-owned") return "使用者自有";
  return "未授權／僅供原站觀看";
}

function imageKey(url: string) {
  // Commons 縮圖網址還原為原始檔，避免不同尺寸被當成不同照片
  const m = url.match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/thumb\/(.+?)\/\d+px-[^/]+$/);
  return canonicalize(m ? `${m[1]}/${m[2]}` : url);
}

export interface HarvestCtx {
  person_id: number | null; confirmed: boolean; basis: string; source_id: number | null; album_id: number | null;
  country?: string; categories?: string[]; magazine?: string; source_display?: boolean; skip_events?: string[];
}

export async function harvestPhotos(photos: PhotoCand[], ctx: HarvestCtx): Promise<{ added: number; existing: number; review: number }> {
  const lic = await licenses();
  const d = await dictionary();
  const rows = new Map<string, any>();
  for (const p of photos) {
    if (!p.image_url) continue;
    const ln = licenseName(p.license || "");
    const l = lic[ln];
    const display = !!(l?.display_allowed && (ctx.source_display ?? true));
    const key = imageKey(p.image_url);
    const skip = new Set((ctx.skip_events || []).map((x) => x.toLowerCase()));
    const event = (p.events?.length ? p.events : [p.event || ""]).find((e) => e && !skip.has(e.toLowerCase())) || "";
    const tags = (p.tags || p.events || []).slice(0, 40);
    // 主題只依照片自身的標題、說明與來源分類判定（不使用搜尋關鍵字或人物職業）
    const themes = themesOf(d, p.title, p.description, tags.join(" | "));
    rows.set(key, {
      canonical_key: key, image_url: p.image_url, thumb_url: p.thumb_url || "", page_url: p.page_url || "", width: p.width ?? null, height: p.height ?? null,
      ratio: p.width && p.height ? +(p.width / p.height).toFixed(4) : null, title: (p.title || "").slice(0, 300), description: (p.description || "").slice(0, 600),
      person_id: ctx.person_id, person_confirmed: ctx.confirmed && !!ctx.person_id, identity_basis: ctx.basis, published_at: p.published_at || "",
      photographer: (p.author || "").slice(0, 200), source_id: ctx.source_id, album_id: ctx.album_id, license_id: l?.id ?? null, license_name: ln,
      display_allowed: display, download_allowed: !!l?.download_allowed, categories: themes, themes, tags, country: ctx.country || "",
      event: event.slice(0, 200), magazine: ctx.magazine || "", status: display ? "pending_analysis" : "unlicensed",
    });
  }
  const keys = [...rows.keys()];
  const existing = new Map<string, any>();
  for (let i = 0; i < keys.length; i += 100) {
    const { data } = await db().from("wp_photos").select("id,canonical_key,person_confirmed").in("canonical_key", keys.slice(i, i + 100));
    for (const x of data || []) existing.set(x.canonical_key, x);
  }
  const fresh = keys.filter((k) => !existing.has(k)).map((k) => rows.get(k));
  let added = 0, review = 0;
  if (fresh.length) {
    const { data: ins, error } = await db().from("wp_photos").upsert(fresh, { onConflict: "canonical_key", ignoreDuplicates: true }).select("id,canonical_key,person_confirmed,display_allowed");
    if (error) throw new Error(error.message);
    added = ins?.length || 0;
    const srcRows = (ins || []).map((x: any) => ({ photo_id: x.id, source_id: ctx.source_id, url: rows.get(x.canonical_key).image_url, page_url: rows.get(x.canonical_key).page_url }));
    if (srcRows.length) await db().from("wp_photo_sources").upsert(srcRows, { onConflict: "photo_id,url", ignoreDuplicates: true });
    const rq = (ins || []).filter((x: any) => ctx.person_id && !x.person_confirmed && x.display_allowed)
      .map((x: any) => ({ photo_id: x.id, reason: "人物身分未經公開資料確認", suggested_person_id: ctx.person_id }));
    if (rq.length) { await db().from("wp_photo_review_queue").upsert(rq, { onConflict: "photo_id", ignoreDuplicates: true }); review = rq.length; }
  }
  const confirmIds = [...existing.values()].filter((x) => !x.person_confirmed && ctx.confirmed && ctx.person_id).map((x) => x.id);
  if (confirmIds.length) await db().from("wp_photos").update({ person_id: ctx.person_id, person_confirmed: true, identity_basis: ctx.basis }).in("id", confirmIds);
  const exSrc = [...existing.values()].map((x) => ({ photo_id: x.id, source_id: ctx.source_id, url: rows.get(x.canonical_key).image_url, page_url: rows.get(x.canonical_key).page_url }));
  if (exSrc.length) await db().from("wp_photo_sources").upsert(exSrc, { onConflict: "photo_id,url", ignoreDuplicates: true });
  return { added, existing: existing.size, review };
}

// ------------------------------------------------------------ 影像分析
function toGray(img: { width: number; height: number; data: Uint8Array | Uint8ClampedArray | Uint16Array; channels: number }) {
  const { width: w, height: h, data, channels: c } = img;
  const g = new Float32Array(w * h);
  const scale = data instanceof Uint16Array ? 257 : 1;
  for (let i = 0; i < w * h; i++) {
    const r = data[i * c] / scale, gg = data[i * c + (c > 2 ? 1 : 0)] / scale, b = data[i * c + (c > 2 ? 2 : 0)] / scale;
    g[i] = 0.299 * r + 0.587 * gg + 0.114 * b;
  }
  return g;
}

function resize(g: Float32Array, w: number, h: number, W: number, H: number) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W));
    const y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    let s = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { s += g[yy * w + xx]; n++; }
    out[y * W + x] = s / n;
  }
  return out;
}

const hex = (bits: number[]) => { let s = ""; for (let i = 0; i < bits.length; i += 4) s += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16); return s; };
export function hamming(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return 99;
  let d = 0;
  for (let i = 0; i < a.length; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
}

export function dHash(g: Float32Array, w: number, h: number) {
  const s = resize(g, w, h, 9, 8);
  const bits: number[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(s[y * 9 + x] > s[y * 9 + x + 1] ? 1 : 0);
  return hex(bits);
}

export function pHash(g: Float32Array, w: number, h: number) {
  const N = 32, s = resize(g, w, h, N, N);
  const cos = new Float32Array(N * N);
  for (let u = 0; u < N; u++) for (let x = 0; x < N; x++) cos[u * N + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * N));
  const coef: number[] = [];
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) {
    let sum = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) sum += s[y * N + x] * cos[u * N + x] * cos[v * N + y];
    coef.push(sum);
  }
  const ac = coef.slice(1);
  const med = [...ac].sort((a, b) => a - b)[Math.floor(ac.length / 2)];
  return hex(coef.map((c, i) => (i === 0 ? 0 : c > med ? 1 : 0)));
}

export function qualityMetrics(g: Float32Array, w: number, h: number) {
  const W = Math.min(256, w), H = Math.max(1, Math.round((h * W) / w));
  const s = resize(g, w, h, W, H);
  let mean = 0;
  for (const v of s) mean += v;
  mean /= s.length;
  let lapSum = 0, lapSq = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const l = s[i - 1] + s[i + 1] + s[i - W] + s[i + W] - 4 * s[i];
    lapSum += l; lapSq += l * l; n++;
  }
  const sharp = n ? lapSq / n - (lapSum / n) ** 2 : 0;
  return { brightness: mean, sharpness: sharp };
}

function decodeImage(bytes: Uint8Array, ct: string) {
  if (/png/.test(ct) || (bytes[0] === 0x89 && bytes[1] === 0x50)) {
    const p = decodePng(bytes) as any;
    return { width: p.width, height: p.height, data: p.data, channels: p.channels };
  }
  const j = jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 160 });
  return { width: j.width, height: j.height, data: j.data, channels: 4 };
}

function analysisUrl(p: any) {
  const t = p.thumb_url || "";
  if (/\/\d+px-/.test(t)) return t.replace(/\/\d+px-/, "/330px-");
  return t || p.image_url;
}

export async function analyzePending(limit = 4, deadline = Date.now() + 40000): Promise<{ analyzed: number; duplicates: number; failed: number }> {
  const { data } = await db().from("wp_photos").select("*").eq("status", "pending_analysis").order("created_at").limit(limit);
  let analyzed = 0, duplicates = 0, failed = 0;
  for (const p of data || []) {
    if (Date.now() > deadline) break;
    try {
      const r = await safeFetch(analysisUrl(p), { robots: false, maxBytes: 6 * 1024 * 1024, minIntervalMs: 300, retries: 1 });
      const ct = r.headers.get("content-type") || "";
      const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", r.bytes as Uint8Array<ArrayBuffer>))).map((b) => b.toString(16).padStart(2, "0")).join("");
      const img = decodeImage(r.bytes, ct);
      const g = toGray(img);
      const dh = dHash(g, img.width, img.height), ph = pHash(g, img.width, img.height);
      const q = qualityMetrics(g, img.width, img.height);
      const W = p.width || img.width, H = p.height || img.height;
      const short = Math.min(W, H);
      const flags: string[] = [];
      let score = Math.min(45, (short / 1600) * 45);
      score += Math.min(35, (Math.sqrt(q.sharpness) / 12) * 35);
      const expo = 1 - Math.min(1, Math.abs(q.brightness - 125) / 125);
      score += expo * 20;
      if (short < 600) flags.push("解析度偏低");
      if (q.sharpness < 25) flags.push("可能模糊");
      if (q.brightness < 35) flags.push("過暗");
      if (q.brightness > 225) flags.push("過亮");
      const scene = {
        orientation: W > H * 1.1 ? "landscape" : H > W * 1.1 ? "portrait" : "square",
        brightness: q.brightness < 80 ? "dark" : q.brightness > 175 ? "bright" : "normal",
        tone: dominantTone(img), basis: "規則式影像分析（非人物辨識）",
      };
      const status = score < 25 || short < 400 ? "low_quality" : "active";
      await db().from("wp_photos").update({ sha256: sha, sha256_of: p.thumb_url ? "analysis_rendition" : "original", dhash: dh, phash: ph,
        width: W, height: H, ratio: +(W / H).toFixed(4), quality_score: Math.round(score), quality_flags: flags, scene, status,
        analyzed_at: new Date().toISOString(), last_verified_at: new Date().toISOString() }).eq("id", p.id);
      analyzed++;
      if (status === "active" && (await dedupe(p.id))) duplicates++;
    } catch (e) {
      failed++;
      await db().from("wp_photos").update({ status: "analysis_failed", quality_flags: [String((e as Error).message).slice(0, 200)], analyzed_at: new Date().toISOString() }).eq("id", p.id);
    }
  }
  return { analyzed, duplicates, failed };
}

function dominantTone(img: any) {
  const { data, channels: c, width: w, height: h } = img;
  const scale = data instanceof Uint16Array ? 257 : 1;
  let r = 0, g = 0, b = 0, n = 0;
  const step = Math.max(1, Math.floor((w * h) / 4000));
  for (let i = 0; i < w * h; i += step) { r += data[i * c] / scale; g += data[i * c + 1] / scale; b += data[i * c + 2] / scale; n++; }
  r /= n; g /= n; b /= n;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 18) return max > 170 ? "白／淺色" : max < 70 ? "黑／深色" : "灰階";
  if (b > r && b > g) return "藍色調";
  if (g > r && g > b) return "綠色調";
  if (r > b && g > b * 1.1) return "暖黃色調";
  return "暖紅色調";
}

// 去重：SHA-256 完全相同，或 dHash／pHash 相近且長寬比相同 → 保留具展示權限且解析度較高者（不移除浮水印或署名）
export async function dedupe(id: number): Promise<boolean> {
  const { data: p } = await db().from("wp_photos").select("*").eq("id", id).single();
  if (!p) return false;
  let q = db().from("wp_photos").select("id,sha256,dhash,phash,width,height,ratio,display_allowed,person_id").neq("id", id).eq("status", "active");
  q = p.person_id ? q.eq("person_id", p.person_id) : q.eq("dhash", p.dhash);
  const { data: cands } = await q.limit(2000);
  const match = (cands || []).find((c: any) => (p.sha256 && c.sha256 === p.sha256) ||
    (hamming(c.dhash, p.dhash) <= 5 && hamming(c.phash, p.phash) <= 10 && Math.abs((c.ratio || 0) - (p.ratio || 0)) < 0.03));
  if (!match) return false;
  const score = (x: any) => (x.display_allowed ? 1e12 : 0) + (x.width || 0) * (x.height || 0);
  const [keep, drop] = score(p) > score(match) ? [p, match] : [match, p];
  await db().from("wp_photos").update({ status: "duplicate", duplicate_of: keep.id }).eq("id", drop.id);
  const { data: items } = await db().from("wp_virtual_album_items").select("album_id,position,chapter").eq("photo_id", drop.id);
  for (const it of items || []) {
    await db().from("wp_virtual_album_items").upsert({ album_id: it.album_id, photo_id: keep.id, position: it.position, chapter: it.chapter }, { onConflict: "album_id,photo_id", ignoreDuplicates: true });
  }
  await db().from("wp_virtual_album_items").delete().eq("photo_id", drop.id);
  const { data: srcs } = await db().from("wp_photo_sources").select("source_id,url,page_url").eq("photo_id", drop.id);
  for (const s of srcs || []) await db().from("wp_photo_sources").upsert({ photo_id: keep.id, ...s }, { onConflict: "photo_id,url", ignoreDuplicates: true });
  return true;
}
