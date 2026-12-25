import { shelf } from "./manhuagui.js?recover=14";
// A local document is parsed as inert data. Only embedded bitmap parts
// corresponding to a reader image may be displayed. No external subrequests.
const bitmaps = /^image\/(?:png|gif|jpeg|webp|avif|bmp)$/i;
const header = (s, k) =>
  s
    .replace(/\r?\n[ \t]+/g, " ")
    .match(new RegExp("^" + k + ":\\s*([^\\r\\n]*)", "im"))?.[1]
    ?.trim();
function decode(data, encoding) {
  if (encoding === "base64") data = atob(data.replace(/\s/g, ""));
  else if (encoding === "quoted-printable")
    data = data
      .replace(/=\r?\n/g, "")
      .replace(/=([a-f\d]{2})/gi, (_, x) =>
        String.fromCharCode(parseInt(x, 16)),
      );
  return Uint8Array.from(data, (c) => c.charCodeAt(0));
}
export async function savedManga(files, url) {
  if (!files.length) return;
  if (
    files.length > 500 ||
    files.reduce((total, f) => total + f.size, 0) > 250000000
  )
    throw Error("一次最多 500 張圖片或 250 MB");
  if (files.every((f) => bitmaps.test(f.type))) {
    const sorted = files
      .slice()
      .sort((a, b) =>
        a.name.localeCompare(b.name, "zh-Hant", { numeric: true }),
      );
    return {
      url,
      source: "本機圖片",
      size: files.reduce((n, f) => n + f.size, 0),
      local: sorted,
      html: "<main><h1>本機圖片</h1></main>",
    };
  }
  if (files.length !== 1) throw Error("請一次選一個網頁檔，或選擇多張圖片。");
  const file = files[0];
  if (file.size > 32000000) throw Error("單一網頁檔上限為 32 MB");
  const result = {
    url,
    source: "本機網頁",
    size: file.size,
    images: new Map(),
  };
  if (/\.html?$/i.test(file.name)) {
    result.html = await file.text();
    return result;
  }
  if (!/\.mhtml?$/i.test(file.name)) throw Error("支援 HTML、MHTML 或圖片");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 16384)
    text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  const top = text.split(/\r?\n\r?\n/, 1)[0];
  const boundary = header(top, "content-type")?.match(
    /boundary="?([^";\s]+)/i,
  )?.[1];
  if (!boundary || boundary.length > 200) throw Error("無法辨識網頁封存格式");
  const parts = text.split("--" + boundary);
  if (parts.length > 1500) throw Error("網頁封存項目過多");
  for (const part of parts.slice(1)) {
    const split = part.match(/\r?\n\r?\n/);
    if (!split) continue;
    const head = part.slice(0, split.index);
    const fullType = header(head, "content-type") || "";
    const type = fullType.split(";")[0].trim().toLowerCase();
    if (type !== "text/html" && !bitmaps.test(type)) continue;
    const loc = header(head, "content-location");
    const body = decode(
      part.slice(split.index + split[0].length).replace(/\r?\n$/, ""),
      header(head, "content-transfer-encoding")?.toLowerCase(),
    );
    if (type === "text/html" && !result.html) {
      const source = shelf(loc);
      if (!source || source.book !== shelf(url)?.book)
        throw Error("此檔案與目前作品網址不符");
      result.url = source.url.href;
      result.html = new TextDecoder(
        fullType.match(/charset="?([\w-]+)/i)?.[1] || "utf-8",
      ).decode(body);
    } else if (bitmaps.test(type) && loc && URL.canParse(loc, result.url)) {
      result.images.set(
        new URL(loc, result.url).href,
        new Blob([body], { type }),
      );
    }
  }
  if (!result.html) throw Error("檔案中沒有已保存的網頁");
  return result;
}
