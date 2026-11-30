// 文字正規化、多語言字典、分類（規則式，不依賴大型語言模型）
import dict from "./dictionary.json" with { type: "json" };
import { db } from "./db.ts";

export type Dict = typeof dict;
let merged: any = null;
let mergedAt = 0;

export async function dictionary(): Promise<any> {
  if (merged && Date.now() - mergedAt < 300e3) return merged;
  const base = structuredClone(dict) as any;
  try {
    const { data } = await db().from("wp_settings").select("value").eq("key", "dictionary_user").maybeSingle();
    const user = data?.value || {};
    for (const sec of ["categories", "countries"]) {
      for (const [k, v] of Object.entries<any>(user[sec] || {})) {
        if (base[sec][k]) base[sec][k].terms = [...new Set([...base[sec][k].terms, ...(v.terms || [])])];
        else base[sec][k] = { zh: v.zh || k, terms: v.terms || [], sensitive: !!v.sensitive, group: v.group || "other" };
      }
    }
    for (const [k, v] of Object.entries<any>(user.concepts || {})) base.concepts[k] = [...new Set([...(base.concepts[k] || []), ...v])];
  } catch { /* 使用預設字典 */ }
  merged = base; mergedAt = Date.now();
  return merged;
}
export function staticDict(): any { return dict; }

export const norm = (s: string) => (s || "").normalize("NFKC").toLowerCase().replace(/[\s　]+/g, " ").trim();
export const titleNorm = (s: string) => norm(s).replace(/[\p{P}\p{S}\s_]+/gu, "");

export function similarity(a: string, b: string): number {
  const x = titleNorm(a), y = titleNorm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(x), B = grams(y);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) || 0);
  return (2 * inter) / Math.max(1, x.length - 1 + y.length - 1);
}

function containsTerm(text: string, term: string) {
  if (!term) return false;
  // 英文詞以字界比對，並容許複數（bikini → bikinis）
  if (/^[a-z0-9 .'\-]+$/.test(term)) return new RegExp(`(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:s|es)?(?![a-z0-9])`).test(text);
  return text.includes(term);
}

export function classifyWith(d: any, text: string): { categories: string[]; countries: string[] } {
  const t = norm(text);
  const categories: string[] = [], countries: string[] = [];
  for (const [k, v] of Object.entries<any>(d.categories)) if ([...v.terms, v.zh].some((x: string) => containsTerm(t, norm(x)))) categories.push(k);
  for (const [k, v] of Object.entries<any>(d.countries)) if ([...v.terms, v.zh].some((x: string) => x && containsTerm(t, norm(x)))) countries.push(k);
  return { categories, countries };
}

export const SENSITIVE = new Set(["bikini", "lingerie", "swimsuit", "gravure"]);

// 可由照片自身中繼資料（標題、說明、來源分類）判定的主題；太籠統的（成熟、清新、日常）不自動標記
export const THEMES = ["bikini", "lingerie", "swimsuit", "beach", "gravure", "cheerleader", "race_queen", "magazine", "fashion", "fitness", "classical", "travel", "studio", "promo", "art"];
const NOISY = new Set(["mode", "moda", "film", "drama", "旅", "fresh", "natural", "editorial", "生活", "日常"]);
export function themesOf(d: any, ...parts: (string | undefined | null)[]): string[] {
  const t = norm(parts.filter(Boolean).join(" | "));
  if (!t) return [];
  const out: string[] = [];
  for (const k of THEMES) {
    const v = d.categories[k];
    if (!v) continue;
    if ([...v.terms, v.zh].some((x: string) => x && !NOISY.has(norm(x)) && containsTerm(t, norm(x)))) out.push(k);
  }
  // 泳裝與比基尼互相包含
  if (out.includes("bikini") && !out.includes("swimsuit")) out.push("swimsuit");
  return out;
}

export function searchText(...parts: (string | undefined | null)[]) {
  return norm(parts.filter(Boolean).join(" | ")).slice(0, 6000);
}

export function categoryTerms(d: any, cat: string, n = 3): string[] {
  const v = d.categories[cat];
  if (!v) return [];
  const en = v.terms.filter((t: string) => /^[a-z ]+$/i.test(t));
  const other = v.terms.filter((t: string) => !/^[a-z ]+$/i.test(t));
  return [...en.slice(0, n), ...other.slice(0, 1)];
}

export function countryEnglish(d: any, c: string): string {
  const v = d.countries[c];
  if (!v) return "";
  return v.terms.find((t: string) => /^[a-z ]+$/i.test(t) && t.length > 3) || "";
}

// 排除動漫、漫畫、cosplay、插畫、公仔等非真人攝影作品（搜尋、來源、收錄共用）
export const ART = /\b(anime|manga|cosplay\w*|doujin\w*|hentai|vtubers?|figurines?|nendoroid|cartoons?|comics?|illustrations?|fan ?art|chibi|otaku|animation|animated)\b|コスプレ|アニメ|漫画|マンガ|同人|イラスト|フィギュア|二次元|코스프레|애니|만화|동인|일러스트|動漫|動畫|漫畫|角色扮演|插畫|手辦|cos服|二次元/i;
