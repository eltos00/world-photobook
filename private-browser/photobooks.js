import { load, extract } from "./core.js?recover=10";

// Bibliographic citations are separate from live preview links. Never infer
// image addresses from an ISBN, a numbered filename or a cover.
const bibliography = [
  {
    title: "CUORE DI CIELO",
    date: "2000",
    by: "吳天心",
    source: "本機書目",
    url: "https://ent.sina.com.cn/s/h/28154.html",
  },
  {
    title: "BODY CODE",
    date: "1998",
    by: "吳天心",
    source: "本機書目",
    url: "https://zh.wikipedia.org/wiki/天心_(藝人)#寫真集",
  },
  {
    title: "吳天心寫真集－玩耍",
    date: "",
    by: "吳天心",
    source: "本機書目 · 讀冊",
    url: "https://www.taaze.tw/products/11100323835.html",
  },
  {
    title: "城市的背光之美　從浮沉海回望島嶼：楊順發",
    date: "",
    by: "王映婷",
    source: "高雄市立美術館",
    url: "https://www.kmfa.gov.tw/EBook/Detail.aspx?appName=EBookC001010&id=5fca3313-d641-40b7-8f6f-06933c394913",
    pdf: "https://www.kmfa.gov.tw/FileDownload/EBook/20260506110047450403.pdf",
    read: "https://www.kmfa.gov.tw/EBook/Preview.aspx?id=5fca3313-d641-40b7-8f6f-06933c394913",
  },
];
export const normalize = (s) =>
  s.normalize("NFKC").toLowerCase().replace(/\s+/g, "").replaceAll("臺", "台");
export const matchesTerms = (s, keyword) =>
  keyword.split(/\s+/).every((t) => normalize(s).includes(normalize(t)));
export function references(keyword) {
  return bibliography.filter(
    (item) =>
      (keyword || item.read) &&
      matchesTerms(item.title + " " + item.by, keyword),
  );
}
const base = "https://www.kingstone.com.tw";
async function documentAt(url, signal) {
  const response = await load(url, false, signal);
  if (new URL(response.url).origin !== base) throw Error("書店連線已轉向");
  return extract(response.html);
}
async function details(item, signal) {
  const doc = await documentAt(item.url, signal);
  const date = Array.from(doc.querySelectorAll(".title_basic"))
    .find((n) => n.textContent.trim().startsWith("出版日"))
    ?.parentElement.textContent.match(/\d{4}\/\d\d\/\d\d/)?.[0]
    .replaceAll("/", "-");
  if (!date || date > new Date().toISOString().slice(0, 10)) return;
  const images = [
    ...new Set(
      Array.from(
        doc.querySelectorAll(
          '.sliderGalleryBox a[data-gallery="gallery"][data-type="image"][href]',
        ),
        (n) => n.getAttribute("href"),
      ).filter((src) =>
        /^https:\/\/assets\.kingstone\.com\.tw\/book\/images\/product\/[a-z0-9/_-]+\.(?:jpg|jpeg|png|webp)(?:\?.*)?$/i.test(
          src,
        ),
      ),
    ),
  ];
  return { ...item, date, images: images.length > 1 ? images : [] };
}
export async function bookstore(keyword, signal, add) {
  const terms = ["寫真集", "寫真書"];
  const searches = await Promise.allSettled(
    terms.map((suffix) =>
      documentAt(
        base +
          "/search/key/" +
          encodeURIComponent(keyword + suffix) +
          "/zone/book" +
          (keyword ? "" : "/sort/pu_desc"),
        signal,
      ),
    ),
  );
  const entries = new Map();
  let errors = 0;
  for (const search of searches) {
    if (search.status !== "fulfilled") {
      errors++;
      continue;
    }
    const doc = search.value;
    let count = 0;
    for (const row of doc.querySelectorAll("li.search-product")) {
      const a = row.querySelector(".pdnamebox a");
      const id = a?.getAttribute("href")?.match(/^\/basic\/(201\d{10})\//)?.[1];
      const title = a?.textContent.trim() || "",
        by = row.querySelector(".author b")?.textContent.trim() || "";
      if (
        !id ||
        !/寫真|写真|攝影集|photobook/i.test(title) ||
        !matchesTerms(title + " " + by, keyword) ||
        row.querySelector('[src*="restricted."],[srcset*="restricted."]') ||
        /[（(]限[）)]|限制級|未成年|高中生|小學生|兒童|裸寫|戰車|戰鬥車|突擊砲|圖譜|毛巾|明信片組/.test(
          title,
        )
      )
        continue;
      entries.set(id, {
        url: base + "/basic/" + id + "/",
        title,
        by,
        source: "金石堂",
      });
      if (++count >= 5) break;
    }
  }
  const queue = [...entries.values()];
  async function worker() {
    while (queue.length && !signal.aborted) {
      try {
        const item = await details(queue.shift(), signal);
        if (item && !signal.aborted) add([item]);
      } catch {
        errors++;
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  if (errors && !signal.aborted) throw Error("部分書籍無法載入");
}
export function external(url) {
  window.open(url, "_blank", "noopener,noreferrer");
}
export function gallery(item) {
  const view = document.createElement("dialog");
  view.className = "samples";
  view.innerHTML =
    '<div class="sampleTop"><button aria-label="返回搜尋結果">‹ 返回</button><b></b><button>原站 ↗</button></div><div class="samplePages"></div>';
  const header = view.querySelector("b");
  header.textContent = "公開預覽 · " + item.images.length + " 張含封面";
  view.setAttribute("aria-label", item.title);
  view.querySelector("button").onclick = () => view.close();
  view.querySelector("button:last-child").onclick = () => external(item.url);
  const controller = new AbortController(),
    urls = [];
  const observer = new IntersectionObserver(
    (records) => {
      for (const { target, isIntersecting } of records) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        display(target);
      }
    },
    { root: view, rootMargin: "600px 0px" },
  );
  async function display(target) {
    target.textContent = "正在載入圖片…";
    try {
      const blob = await load(
        item.images[+target.dataset.index],
        true,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const img = new Image();
      img.src = URL.createObjectURL(blob);
      urls.push(img.src);
      img.alt = item.title + " · " + (Number(target.dataset.index) + 1);
      await img.decode();
      target.replaceChildren(img);
    } catch {
      if (controller.signal.aborted) return;
      const retry = document.createElement("button");
      retry.textContent = "圖片未載入，點此重試";
      retry.onclick = () => display(target);
      target.replaceChildren(retry);
    }
  }
  view.onclose = () => {
    observer.disconnect();
    controller.abort();
    urls.forEach((u) => URL.revokeObjectURL(u));
    view.remove();
  };
  document.body.append(view);
  view.showModal();
  item.images.forEach((_, i) => {
    const box = document.createElement("div");
    box.dataset.index = i;
    view.querySelector(".samplePages").append(box);
    observer.observe(box);
  });
}
