export const readerSelector =
  "img#mangaFile, #mangaBox img, .manga-box img, #comicContain img, #comicBox img, .comic-content img, .comic-page img, .reader-page img, .manga-page img, .comic-reader img, img[data-page]";
// This reader accepts actual chapter links only. Never derive page assets
// from source scripts, guessed filenames, chapter numbers or hidden inputs.
export function shelf(url) {
  if (!url || !URL.canParse(url)) return;
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    u.port ||
    u.username ||
    u.password ||
    !["m.manhuagui.com", "www.manhuagui.com"].includes(u.hostname)
  )
    return;
  const match = u.pathname.match(/^\/comic\/(\d+)(?:\/(\d+)\.html|\/?)$/);
  if (!match) return;
  return {
    book: match[1],
    part: match[2] || "",
    mobile: u.hostname === "m.manhuagui.com",
    url: u,
  };
}
export function alternate(url) {
  const info = shelf(url);
  if (!info || info.url.search || info.url.hash) return;
  info.url.hostname = info.mobile ? "www.manhuagui.com" : "m.manhuagui.com";
  return info.url.href;
}
export async function deviceRead(url, signal) {
  if (!shelf(url)) throw Error("此網址不支援裝置直連");
  try {
    const response = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      mode: "cors",
      signal: AbortSignal.any([signal, AbortSignal.timeout(13000)]),
    });
    if (!response.ok) throw Error("HTTP " + response.status);
    const type = response.headers.get("content-type") || "";
    if (!/^text\/html\b/i.test(type)) throw Error("原站未提供 HTML");
    const chunks = [];
    let size = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.length) > 9000000) {
        await reader.cancel();
        throw Error("頁面過大");
      }
      chunks.push(value);
    }
    return {
      html: new TextDecoder(
        type.match(/charset=["']?([\w-]+)/i)?.[1] || "utf-8",
      ).decode(await new Blob(chunks).arrayBuffer()),
      url,
      size,
      source: "裝置直連",
    };
  } catch (e) {
    if (e.name === "TimeoutError") throw Error("裝置連線逾時");
    if (e.name === "TypeError")
      throw Error("裝置無法直接讀取，可能是跨來源限制、重新導向或連線問題");
    throw e;
  }
}
export function mangaDetails(url, d, links, media, base) {
  const here = shelf(url);
  if (!here) return;
  const unique = new Map();
  for (const item of links) {
    const target = shelf(item.url);
    if (
      target?.book !== here.book ||
      !target.part ||
      !item.label ||
      item.label.length > 160
    )
      continue;
    if (!unique.has(target.part) || /第.{1,9}[話话卷回]/.test(item.label))
      unique.set(target.part, item);
  }
  const chapters = [...unique.values()];
  if (!here.part) return { index: true, chapters, panels: [] };
  const directory =
    links.find((l) => {
      const t = shelf(l.url);
      return t?.book === here.book && !t.part;
    })?.url || here.url.origin + "/comic/" + here.book + "/";
  const panels = [],
    seen = new Set();
  for (const img of d.querySelectorAll(readerSelector)) {
    if (
      img.closest(
        "aside,nav,header,footer,.related,.recommend,.cover,.banner,.toolbar,.comments",
      )
    )
      continue;
    const src = media(img, base);
    if (
      !src ||
      seen.has(src) ||
      /\b(?:loading|blank|spacer|placeholder|logo)\.[a-z]+/i.test(src)
    )
      continue;
    const w = parseInt(img.getAttribute("width")),
      h = parseInt(img.getAttribute("height"));
    if (w < 90 || h < 2) continue;
    seen.add(src);
    panels.push({ src, ratio: w && h ? w / h : 0 });
  }
  return { index: false, chapters, directory, panels };
}
export function sameBookChapter(url, other) {
  const a = shelf(url),
    b = shelf(other);
  return a && b && a.book === b.book && b.part && b.part !== a.part
    ? other
    : "";
}

// Fix whitespace accidentally pasted at segment boundaries only. Do not
// change IDs, query strings, fragments, or paths on unrelated sites.
export function repairShelfAddress(value) {
  if (!value || !URL.canParse(value)) return value;
  const u = new URL(value);
  if (u.search || u.hash || !u.pathname.includes("%")) return value;
  const segments = u.pathname.split("/");
  if (segments.length < 3 || segments.length > 4) return value;
  const fixed = segments
    .map((part) =>
      part.replace(
        /^(?:%20|%C2%A0|%E3%80%80)+|(?:%20|%C2%A0|%E3%80%80)+$/gi,
        "",
      ),
    )
    .join("/");
  if (fixed === u.pathname) return value;
  u.pathname = fixed;
  return shelf(u.href) ? u.href : value;
}
