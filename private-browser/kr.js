import {catalog} from "./pages-index.js?recover=16";
import {directoryAt} from "./offline.js?recover=16";
// Use the reader's public pagination, never derive image names from filenames.
import { load, extract, resolve, media } from "./core.js?recover=16";
export const krKingdom =
  "https://krmanhua.com/zh-tw/business/comic/manhua/wangzhetianxia/16492.html";
function identify(value) {
  try {
    const u = new URL(value);
    if (
      !/^https:\/\/(www\.)?krmanhua\.com$/.test(u.origin) ||
      u.username ||
      u.password
    )
      return;
    const m = /^(\/[\w-]+\/business\/comic\/manhua\/[^/]+\/)(\d+)\.html$/.exec(
      u.pathname,
    );
    if (m)
      return {
        book: u.origin + m[1],
        chapter: u.origin + u.pathname,
        id: m[2],
      };
  } catch {}
}
function pageData(raw, site, doc = extract(raw.html)) {
  const root = doc.querySelector(".night-reader");
  const box = root?.querySelector(
    '.comic-reader-images[data-reading-mode="paged"]',
  );
  const number = Number(box?.dataset.imagePage),
    count = Number(box?.dataset.imageTotal);
  const images = box?.querySelectorAll("img.chapter-image");
  if (
    identify(raw.url)?.chapter !== site.chapter ||
    !Number.isSafeInteger(number) ||
    !Number.isSafeInteger(count) ||
    number < 1 ||
    count < number ||
    count > 2000 ||
    images?.length !== 1
  )
    throw Error("原站未提供可讀的單頁圖片，請到原站確認存取狀態。");
  const src = media(images[0], raw.url);
  if (!src) throw Error("未取得原站圖片連結");
  return { root, box, number, count, src };
}
export function krReader(raw) {
  const site = identify(raw.url);
  if (!site) return;
  const doc = extract(raw.html);
  if (
    !doc.querySelector(
      ".night-reader .comic-reader-images[data-reading-mode=paged]",
    )
  )
    return;
  const { root, box, number, count, src } = pageData(raw, site, doc);
  const link = (a) => resolve(a.getAttribute("href"), raw.url);
  const other = [...box.querySelectorAll(".comic-image-pagination a[href]")]
    .map(link)
    .find((u) => {
      if (identify(u)?.chapter !== site.chapter) return false;
      const p = new URL(u).searchParams;
      return (
        Math.abs(Number(p.get("image_page")) - number) === 1 &&
        (!p.has("id") || p.get("id") === site.id)
      );
    });
  if (count > 1 && !other) throw Error("找不到此卷的原站翻頁連結");
  const adjacent = [
    ...root.querySelectorAll(".night-pagination a[href]"),
  ].filter((a) => identify(link(a))?.book === site.book);
  const chapter = (pattern) =>
    adjacent.find((a) => pattern.test(a.textContent))?.getAttribute("href");
  const panels = Array.from({ length: count }, (_, i) => {
    const page = i + 1;
    if (page === number) return { src, source: raw.url };
    const u = new URL(other);
    u.searchParams.set("image_page", page);
    return { source: page === 1 ? site.chapter : u.href };
  });
  const name =
    root
      .querySelector(".reader-back")
      ?.textContent.replace(/^\s*←\s*/, "")
      .trim() || "狂人漫畫";
  const label = root.querySelector("h1")?.textContent.trim() || "本章";
  return {
    kr: { ...site, number, label },
    title: name + " · " + label,
    panels,
    type: "漫畫",
    paint: false,
    prev: resolve(chapter(/上[一]?章/), raw.url),
    next: resolve(chapter(/下[一]?章/), raw.url),
    chapters: [],
    directory: site.book,
  };
}
// Pace public HTML pagination across chapter changes in this PWA. Requests
// in the queue recheck the origin cooldown before starting.
let nextDocument = 0,
  blockedUntil = 0,
  queue = Promise.resolve();
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
// Only reserve start times. The actual transfers can overlap. FIFO keeps a
// later prefetch from taking the next turn ahead of a page already visible.
async function reserve(image, signal) {
  let release;
  if (!image) {
    const previous = queue;
    queue = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
  }
  try {
    signal.throwIfAborted();
    let delay;
    while (
      (delay = Math.max(blockedUntil, image ? 0 : nextDocument) - Date.now()) >
      0
    ) {
      if (delay > 120000) throw Error("原站暫停讀取，請稍後再試");
      if (blockedUntil > Date.now()) document.body.classList.add("krWaiting");
      await pause(delay, signal);
      signal.throwIfAborted();
    }
    document.body.classList.remove("krWaiting");
    if (!image) nextDocument = Date.now() + 1400;
  } finally {
    release?.();
  }
}
export async function krLoad(url, image, signal) {
  for (let attempt = 0; ; attempt++) {
    await reserve(image, signal);
    signal.throwIfAborted();
    try {
      return await load(url, image, signal);
    } catch (e) {
      if (!e.retryAfter) throw e;
      blockedUntil = Math.max(
        blockedUntil,
        Date.now() + Math.max(60, e.retryAfter) * 1000,
      );
      if (attempt) throw e;
    }
  }
}
export function isKr(url) {
  return !!identify(url)||/^https:\/\/offline\.invalid\/[a-f0-9-]+\/\d+$/.test(url);
}
export async function readKrImage(a, i, signal) {
  const panel = a.panels[i];
  if(a.url.startsWith("https://offline.invalid/"))throw Error("請重新匯入此卷");
  for (let pass = 0; pass < 2; pass++) {
    try {
      if (!panel.src) {
        const raw = await krLoad(panel.source, false, signal);
        const data = pageData(raw, a.kr);
        if (data.number !== i + 1 || data.count !== a.panels.length)
          throw Error("原站返回的頁碼或總頁數不符");
        panel.src = data.src;
      }
      const blob = await krLoad(panel.src, true, signal);
      if (!blob.size) throw Error("原站圖片為空檔（0 位元組）");
      return blob;
    } catch (e) {
      if (
        pass ||
        signal.aborted ||
        !/HTTP 50[0234]|TIMEOUT|ETIMEDOUT|ECONNRESET|ABORT_ERR|圖片為空檔|Failed to fetch/.test(
          e.message,
        )
      )
        throw e;
      await new Promise((r) => setTimeout(r, 650));
      signal.throwIfAborted();
    }
  }
}
export async function krDirectory(a, signal, update) {
  const indexedChapters=catalog.find(b=>b.url===a.kr.book)?.episodes.filter(c=>c.images);if(indexedChapters?.length){update(indexedChapters,indexedChapters.length);return}
  if(a.kr.book.startsWith("https://offline.invalid/")){
    const items=await directoryAt(a.kr.book)||[];update(items,items.length);return;
  }
  const book = a.kr.book,
    seen = new Set(),
    chapters = new Map();
  let url = book;
  while (url && seen.size < 30 && !seen.has(url)) {
    seen.add(url);
    const raw = await krLoad(url, false, signal);
    signal.throwIfAborted();
    if (raw.url.split("?")[0] !== book) throw Error("原站目錄已重新導向");
    const d = extract(raw.html);
    const list = d.querySelector(".chapter-list");
    if (!list) throw Error("未取得章節列表");
    for (const item of list.querySelectorAll("a[href]")) {
      const u = resolve(item.getAttribute("href"), raw.url);
      const label = item.querySelector("span")?.textContent.trim();
      if (identify(u)?.book === book && label)
        chapters.set(u, {
          url: u,
          label,
          access: item.querySelector("small")?.textContent.trim(),
        });
    }
    const total = parseInt(
      list.parentElement.querySelector(".section-heading span")?.textContent,
      10,
    );
    update([...chapters.values()], total);
    const next = [
      ...list.parentElement.querySelectorAll(".night-pagination a[href]"),
    ].find((x) => /下一[頁页]/.test(x.textContent));
    url = next ? resolve(next.getAttribute("href"), raw.url) : "";
    if (url.split("?")[0] !== book) break;
  }
  if (!chapters.size) throw Error("目錄暫時無法讀取");
}
