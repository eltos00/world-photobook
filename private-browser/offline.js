// Keep private chapter metadata and decoded, verified page files on this
// device. Nothing in these stores is sent to the preview service.
let opening;
function open() {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("pb-comic-library", 1);
    req.onupgradeneeded = () => {
      for (const store of ["volumes", "images", "directories"])
        req.result.createObjectStore(store);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function access(name, mode, run) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(name, mode);
    const request = run(tx.objectStore(name));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || Error("裝置儲存失敗"));
  });
}
const read = (store, key) =>
  access(store, "readonly", (s) => s.get(key)).catch(() => undefined);
const write = (store, key, data) =>
  access(store, "readwrite", (s) => s.put(data, key));
const range = (url) =>
  IDBKeyRange.bound([url, 0], [url, Number.MAX_SAFE_INTEGER]);
export const imageAt = (chapter, page) => read("images", [chapter, page]);
export const putImage = (chapter, page, value) =>
  write("images", [chapter, page], value);
export const directoryAt = (book) => read("directories", book);
export const putDirectory = (book, items) => write("directories", book, items);
export const volumeAt = (url) => read("volumes", url);
export const pagesAt = (chapter) =>
  access("images", "readonly", (s) => s.getAllKeys(range(chapter)))
    .then((keys) => keys.map((k) => k[1]))
    .catch(() => []);
export function saveVolume(a) {
  const { book, chapter, label, id } = a.kr;
  return write("volumes", chapter, {
    kr: { book, chapter, label, id, number: 1 },
    url: chapter,
    title: a.title,
    next: a.next,
    prev: a.prev,
    directory: book,
    type: "漫畫",
    paint: false,
    panels: a.panels.map(({ source, ratio }) => ({ source, ratio })),
    chapters: [],
    links: [],
    headings: [],
    warnings: [],
    images: [],
  });
}
export async function inventory() {
  const volumes = await access("volumes", "readonly", (s) => s.getAll());
  return Promise.all(
    volumes.map(async (a) => ({ ...a, stored: await pagesAt(a.url) })),
  );
}
export async function removeVolume(url) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["images", "volumes"], "readwrite");
    tx.objectStore("images").delete(range(url));
    tx.objectStore("volumes").delete(url);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
export async function removeHost(host) {
  if (!/^(www\.)?krmanhua\.com$/.test(host)) return;
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      ["images", "volumes", "directories"],
      "readwrite",
    );
    for (const name of tx.objectStoreNames) {
      const cursor = tx.objectStore(name).openKeyCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        const key = row.key;
        if (new URL(Array.isArray(key) ? key[0] : key).hostname === host)
          tx.objectStore(name).delete(key);
        row.continue();
      };
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
