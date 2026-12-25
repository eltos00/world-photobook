// Only canonical chapter paths are passed to the anonymous reader.
const origin = "https://manga.bilibili.com";
export function biliChapter(value) {
  try {
    const u = new URL(value),
      match = /^\/(?:m\/)?(mc\d{1,14})\/(\d{1,14})\/?$/.exec(u.pathname);
    if (u.origin !== origin || u.username || u.password || !match) return null;
    const [, book, episode] = match;
    return {
      book,
      episode,
      source: origin + "/m/" + book + "/" + episode,
      desktop: origin + "/" + book + "/" + episode,
      directory: origin + "/detail/" + book,
    };
  } catch {
    return null;
  }
}

export async function openBili(url, signal, smart) {
  const response = await fetch("/paint", {
    method: "POST",
    headers: { "X-Reader": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start", url, smart }),
    signal,
  });
  const { id, bili, error } = await response.json();
  if (!response.ok || !bili || !id) throw Error(error || "未取得原站閱讀器");
  const chapters = [];
  const page = {
    title: bili.title,
    url,
    type: "漫畫",
    chapters,
    links: chapters,

    panels: Array.from({ length: bili.count }, (_, i) => ({
      src: String(i + 1),
      ratio: bili.ratio,
    })),
    headings: [],
    images: [],
    warnings: [],
    paint: true,
    bili: { ...bili, id },
  };
  function attach(links) {
    for (const x of links)
      chapters.push(x.url === bili.source ? { ...x, url } : x);
    const current = chapters.findIndex((x) => x.url === url);
    page.prev = current > 0 ? chapters[current - 1].url : null;
    page.next = current >= 0 ? chapters[current + 1]?.url : null;
  }
  if (!bili.loadingDirectory) attach(bili.chapters);
  else
    page.directoryReady = fetch("/paint", {
      method: "POST",
      headers: { "X-Reader": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toc", id }),
      signal,
    })
      .then(async (response) => {
        if (response.ok) attach((await response.json()).chapters);
      })
      .catch(() => {})
      .finally(() => {
        page.directoryReady = null;
      });
  return page;
}

// Measured on three visible pages: 108 kB saved per page versus roughly
// 84 ms extra codec work. Leave headroom around the 10 Mbps break-even.
export function pageFormat(preference, connection) {
  if (["webp", "webp-hq", "jpeg"].includes(preference)) return preference;
  if (
    connection?.saveData ||
    ["slow-2g", "2g", "3g"].includes(connection?.effectiveType) ||
    (connection?.downlink > 0 && connection.downlink <= 8)
  )
    return "webp";
  return "jpeg";
}
