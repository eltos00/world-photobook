const initial = {
  marks: [],
  history: [],
  progress: {},
  rules: {},
  quick: [],
  font: 18,
  width: 880,
  auto: true,
};
export const db =
  JSON.parse(localStorage.getItem("private-v1") || "null") ||
  structuredClone(initial);
export function save() {
  localStorage.setItem("private-v1", JSON.stringify(db));
}
export function remember(url, title, reading = false, override = "") {
  db.history = [
    { url, title, reading, override },
    ...db.history.filter((x) => x.url !== url),
  ].slice(0, 300);
  save();
}
export function restore(data) {
  for (let k of ["history", "marks", "quick"])
    if (
      !Array.isArray(data[k]) ||
      data[k].some(
        (x) =>
          typeof x.title !== "string" ||
          !/^https?:\/\//.test(x.url) ||
          !URL.canParse(x.url),
      )
    )
      throw Error("備份格式錯誤");
  for (let k of ["progress", "rules"])
    if (!data[k] || typeof data[k] !== "object" || Array.isArray(data[k]))
      throw Error("備份格式錯誤");
  for (let r of Object.values(data.rules))
    if (!r || Object.values(r).some((x) => typeof x !== "string"))
      throw Error("規則格式錯誤");
  for (let k of ["width", "font"])
    if (!Number.isFinite(data[k])) throw Error("設定格式錯誤");
  if (
    data.outfits &&
    (!Array.isArray(data.outfits) ||
      data.outfits.some(
        (x) =>
          !x ||
          !["內衣", "比基尼", "泳裝"].includes(x.topic) ||
          ![0, 1, 2].includes(x.mode) ||
          (x.network !== undefined &&
            !["web", "both", "ig", "fb"].includes(x.network)) ||
          typeof x.keyword !== "string",
      ))
  )
    throw Error("篩選格式錯誤");
  if (data.contents != null) {
    if (typeof data.contents !== "object" || Array.isArray(data.contents))
      throw Error("自訂目錄格式錯誤");
    for (const [book, items] of Object.entries(data.contents)) {
      if (
        !/^https:\/\/(www\.)?krmanhua\.com\/[\w-]+\/business\/comic\/manhua\/[^/?#]+\/$/.test(
          book,
        ) ||
        !Array.isArray(items) ||
        items.some(
          (m) =>
            !m ||
            typeof m.name !== "string" ||
            typeof m.label !== "string" ||
            typeof m.url !== "string" ||
            !m.url.startsWith(book) ||
            !/^\d+\.html$/.test(m.url.slice(book.length)) ||
            !Number.isInteger(m.page) ||
            !Number.isInteger(m.count) ||
            m.page < 0 ||
            m.page >= m.count ||
            m.count > 2000,
        )
      )
        throw Error("自訂目錄格式錯誤");
    }
  }
  // Online completions always require an explicit choice on this device.
  data.suggest = "local";
  localStorage.setItem("private-v1", JSON.stringify(data));
  location.reload();
}
export function clearHost(host) {
  for (let k of ["history", "marks", "quick"])
    db[k] = db[k].filter((x) => new URL(x.url).hostname !== host);
  for (let u of Object.keys(db.progress))
    if (new URL(u).hostname === host) delete db.progress[u];
  for (const u of Object.keys(db.contents || {}))
    if (new URL(u).hostname === host) delete db.contents[u];
  delete db.rules[host];
  save();
}
