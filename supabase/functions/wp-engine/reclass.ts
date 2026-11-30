// 既有資料重新分類：補抓 Commons 照片的原始分類，依證據重算照片主題與相簿分類
import { db } from "./db.ts";
import { commonsApi } from "./adapters.ts";
import { dictionary, SENSITIVE, themesOf } from "./text.ts";

const strip = (s: string) => (s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();

export async function reclassifyPhotos(limit = 50): Promise<number> {
  const d = await dictionary();
  const { data } = await db().from("wp_photos").select("id,page_url,title,description").eq("tags", "[]")
    .like("page_url", "https://commons.wikimedia.org/wiki/File:%").order("id").limit(limit);
  if (!data?.length) return 0;
  const byTitle = new Map<string, any>();
  for (const p of data) byTitle.set(decodeURIComponent(p.page_url.split("/wiki/")[1] || "").replace(/_/g, " "), p);
  const j = await commonsApi({ action: "query", titles: [...byTitle.keys()].join("|"), prop: "imageinfo", iiprop: "extmetadata",
    iiextmetadatafilter: "Categories|ImageDescription" });
  const norm = (t: string) => t.replace(/_/g, " ");
  const found = new Set<number>();
  for (const pg of j.query?.pages || []) {
    const p = byTitle.get(norm(pg.title)) || byTitle.get(norm(j.query?.normalized?.find((n: any) => n.to === pg.title)?.from || ""));
    if (!p) continue;
    const m = pg.imageinfo?.[0]?.extmetadata || {};
    const tags = strip(m.Categories?.value || "").split("|").filter(Boolean).slice(0, 40);
    const desc = p.description || strip(m.ImageDescription?.value || "").slice(0, 600);
    const themes = themesOf(d, p.title, desc, tags.join(" | "));
    await db().from("wp_photos").update({ tags: tags.length ? tags : ["_none"], themes, categories: themes, description: desc }).eq("id", p.id);
    found.add(p.id);
  }
  // 找不到的檔案（已刪除或改名）也標記，避免重複處理
  const missing = data.filter((p: any) => !found.has(p.id)).map((p: any) => p.id);
  if (missing.length) await db().from("wp_photos").update({ tags: ["_none"] }).in("id", missing);
  return data.length;
}

export async function reclassifyAlbums(): Promise<{ albums: number; changed: number }> {
  const d = await dictionary();
  const { data: albums } = await db().from("wp_albums").select("id,title,title_original,description,categories,review_status,age_status,source_id");
  const { data: manual } = await db().from("wp_sources").select("id").eq("adapter", "manual");
  const manualIds = new Set((manual || []).map((s: any) => s.id));
  let changed = 0;
  for (const a of albums || []) {
    if (manualIds.has(a.source_id)) continue; // 使用者手動指定的分類保留
    const own = themesOf(d, a.title, a.title_original, a.description);
    const { data: ph } = await db().from("wp_photos").select("themes").eq("album_id", a.id).limit(500);
    const counts = new Map<string, number>();
    for (const p of ph || []) for (const t of p.themes || []) counts.set(t, (counts.get(t) || 0) + 1);
    const n = (ph || []).length;
    const cats = [...new Set([...own, ...[...counts.entries()].filter(([, c]) => c >= 2 && c >= n * 0.15).map(([t]) => t)])];
    const before = [...(a.categories || [])].sort().join(",");
    if (before === [...cats].sort().join(",")) continue;
    const sensitive = cats.some((c) => SENSITIVE.has(c));
    const review = a.review_status === "pending_review" && !sensitive ? "visible"
      : a.review_status === "visible" && sensitive && a.age_status !== "confirmed_adult" ? "pending_review" : a.review_status;
    await db().from("wp_albums").update({ categories: cats, review_status: review }).eq("id", a.id);
    await db().from("wp_album_categories").delete().eq("album_id", a.id);
    if (cats.length) await db().from("wp_album_categories").insert(cats.map((c) => ({ album_id: a.id, category: c })));
    changed++;
  }
  return { albums: (albums || []).length, changed };
}
