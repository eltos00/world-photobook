// Reading heuristics operate only on the inert document, before any image is requested.
const adSelector = [
  ".ad",
  ".ads",
  ".adbox",
  ".adsbox",
  ".adbox-container",
  ".ad_block",
  ".ad_wrap",
  ".adsbyexoclick",
  ".ad-banner-container",
  ".ad-area",
  ".ad-unit",
  ".ad-content",
  ".advert",
  ".advertisement",
  ".ad-banner",
  ".adsbygoogle",
  ".sponsored-content",
  ".sponsor-ad",
  ".text-ad",
  ".native-ad",
  ".ad-link",
  ".ad-container",
  ".ad-wrapper",
  ".ad-slot",
  ".popup-ad",
  ".banner-ad",
  "[data-ad-slot]",
  "[data-ad-client]",
  '[id^="div-gpt-ad"]',
  '[id^="google_ads"]',
  '[aria-label="advertisement" i]',
  '[aria-label="廣告"]',
  '[aria-label="广告"]',
  '[class^="ads-"]',
  '[id^="ad-"]',
  '[id^="ad_"]',
].join(",");
const adHost =
  /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adnxs\.com|taboola\.com|outbrain\.com|adservice\.google\.com|ads?|adserver)\./i;
export function filterAds(d, base) {
  let blocked = 0;
  function drop(n) {
    if (n && d.contains(n)) {
      n.remove();
      blocked++;
    }
  }
  d.querySelectorAll(adSelector).forEach(drop);
  // The last promotional link can share the same class as genuine pages.
  if (new URL(base).hostname === "18comic.vip") {
    for (const a of d.querySelectorAll(".scramble-page.thewayhome > a[href]")) {
      if (!URL.canParse(a.getAttribute("href"), base)) continue;
      const href = new URL(a.getAttribute("href"), base);
      if (
        href.origin === new URL(base).origin &&
        /^\/payment\/?$/.test(href.pathname) &&
        a.querySelector("img")
      )
        drop(a);
    }
  }
  for (const n of d.querySelectorAll(
    'a[href],img,source,meta[property="og:image"]',
  )) {
    for (const k of [
      "href",
      "src",
      "data-src",
      "data-original",
      "data-lazy-src",
      "data-url",
      "data-lazy",
      "data-srcset",
      "srcset",
      "content",
    ]) {
      const value = n.getAttribute(k);
      if (!value) continue;
      const matches = (
        k.endsWith("srcset")
          ? value.split(",").map((s) => s.trim().split(/\s/)[0])
          : [value]
      ).some((s) => {
        try {
          const u = new URL(s, base);
          return (
            adHost.test(u.hostname + ".") ||
            /\/(?:ads?|advertisements?|adserver|adverts|tracking-pixel)(?:[/.?_-]|$)/i.test(
              u.pathname,
            )
          );
        } catch {
          return false;
        }
      });
      if (matches) {
        drop(n);
        break;
      }
    }
  }
  return blocked;
}
const reader =
  "#comic,#comic-content,#comic-reader,#manga-reader,#readerarea,.comic-reader,.comic-content,.comic-page,.webcomic-page,.manga-reader,.manga-page,.reading-content,.chapter-content,.chapter-images,.page-break,.reader-main,.read-container,#album_photo,.album_photo,.scramble-page,[data-page-index],.comicpage";
const clutter =
  'header,footer,nav,aside,form,[role="dialog"],.modal,.login,.comments,.comment,.recommend,.related,.share,.avatar,.logo,.thumbnail,.pagination,.toolbar,.social,.user-panel';
export function classify({
  nodes,
  media,
  base,
  title,
  url,
  chars,
  root,
  custom,
  news,
}) {
  const pages = [],
    seen = new Set();
  for (const n of nodes) {
    const src = media(n, base);
    if (!src || seen.has(src)) continue;
    const w = Number(n.getAttribute("width")),
      h = Number(n.getAttribute("height"));
    const inReader = !!n.closest(reader);
    const needsPaint =
      !!n.closest(".scramble-page,[data-scramble]") ||
      !!n.parentElement?.querySelector(":scope > canvas");
    const path = new URL(src).pathname;
    if (
      !custom &&
      !needsPaint &&
      (n.closest(clutter) ||
        /\.(svg|ico)$/i.test(path) ||
        /(^|[/_-])(avatar|favicon|logo|loading|spacer|pixel|spinner|emoji|placeholder|icon|blank)([._/-]|$)/i.test(
          path,
        ) ||
        (w > 0 && w < 90) ||
        (h > 0 && h < 40 && !(inReader && h >= 2 && w >= 90)))
    )
      continue;
    seen.add(src);
    const marked = inReader || /\bpage [0-9]+\b|第\d+頁/i.test(n.alt);

    pages.push({ src, marked, needsPaint, ratio: w > 0 && h > 0 ? w / h : 0 });
  }
  const marked = pages.filter((x) => x.marked);
  const panels = !custom && marked.length ? marked : pages;
  const hint = url + " " + title;
  const novel = /gutenberg|小說|小说|novel|第.{1,9}章|chapter\s*\d/i.test(
    hint + " " + root.textContent.slice(0, 900),
  );
  const comic =
    /manga|comic|webtoon|manhua|manhwa|漫畫|漫画|第.{1,8}[話话]|\/photo\/\d+/i.test(
      hint,
    );
  const many = panels.length >= 5 && chars / panels.length < 350;
  const longProse =
    Array.from(root.querySelectorAll("p")).filter(
      (p) => p.textContent.trim().length > 80,
    ).length >= 4;
  const isComic =
    panels.length > 0 &&
    ((marked.length > 0 && (comic || (!longProse && !novel))) ||
      (comic &&
        (!longProse || many) &&
        (!novel || many || panels.length >= 3)) ||
      (many &&
        !longProse &&
        panels.length >= 10 &&
        panels.filter((p) => p.ratio && p.ratio < 1).length >=
          panels.length * 0.7));
  const type = new URL(url).hostname.endsWith("wikipedia.org")
    ? "一般"
    : isComic
      ? "漫畫"
      : novel
        ? "小說"
        : news
          ? "新聞"
          : many
            ? "寫真"
            : "一般";
  return { type, panels };
}

export function chapterLinks(links, base) {
  const seen = new Set();
  return links.filter(({ label, url }) => {
    if (seen.has(url) || !label || label.length > 160) return false;
    const chapter =
      /(?:第\s*[\d零〇一二三四五六七八九十百千兩.]+\s*[話话回章节章節卷集]|(?:episode|chap(?:ter)?\.?|ep\.?)\s*[\dIVX]+\b|^番外|^序章|^終章)/i.test(
        label,
      );
    const numbered =
      /^(?:\d+[.:：、 ]|\d+$)/.test(label) &&
      /\/(photo|chapter|episode|comic|read)\//i.test(url);
    if (
      !(chapter || numbered) ||
      new URL(url).hostname !== new URL(base).hostname
    )
      return false;
    seen.add(url);
    return true;
  });
}
