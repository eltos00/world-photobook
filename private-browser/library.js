import { engines, localFilter } from "./engines.js";
import { db, save } from "./db.js";
import { krDirectory, krLoad, isKr } from "./kr.js";
import { extract, media, resolve, load } from "./core.js";
import {
  inventory,
  removeVolume,
  imageAt,
  putDirectory,
  directoryAt,
} from "./offline.js";
const searchURL = "https://krmanhua.com/zh-tw/business/comic/search/";
const popular = "https://krmanhua.com/zh-tw/comic_list/?w=new";
const tabs = {
  comics: ["compass", "漫畫首頁"],
  bookmarks: ["bookmark", "書籤"],
  offline: ["hard-drive", "離線書庫"],
};
export function library({ main, icon, icons, esc, signal, tab, toast, open }) {
  const page = tab.library;
  const root = document.createElement("div");
  root.className = "library";
  main.replaceChildren(root);
  const urls = [];
  signal.addEventListener(
    "abort",
    () => urls.forEach((u) => URL.revokeObjectURL(u)),
    { once: true },
  );
  const $ = (s) => root.querySelector(s);
  const history = db.history.filter((x) => isKr(x.url));
  const recent = history[0];
  const pageOf = (u) => db.progress[u]?.page ?? 0;
  const label = (u) => history.find((x) => x.url === u)?.title;
  const nav = Object.entries(tabs)
    .map(
      ([key, [i, title]]) =>
        `<button data-nav="${key}" ${page === key ? 'aria-current="page"' : ""}>${icon(i)}${title}</button>`,
    )
    .join("");
  root.innerHTML = `<div class="shelfBar"><div><button class="libBrand" data-nav="comics"><img src="./planet.svg" alt="">Private <b>Browser</b></button><nav>${nav}</nav><button data-nav="" class="toBrowser">${icon("globe")}瀏覽器</button></div></div>
 <div class="libMain">${!navigator.onLine ? '<div class="libNote">目前離線 · 可閱讀已儲存的頁面</div>' : ""}
 ${
   page === "comics"
     ? `<div class="libHero"><div class="libKicker">PRIVATE LIBRARY</div><h1>今天想讀什麼？</h1>
 <form id="comicSearch">${icon("search")}<input aria-label="漫畫名稱" type="search" autocomplete="off" placeholder="搜尋漫畫名稱" maxlength="80" value="${esc(tab.search || "")}"><button type="submit">搜尋</button></form>
 <select class="searchOutside" aria-label="漫畫搜尋來源"><option value="kr">狂人漫畫</option></select><div class="libHints"><button data-query="王者天下">王者天下</button><button data-query="海賊王">海賊王</button><button data-query="名偵探柯南">名偵探柯南</button></div></div>`
     : `<h1>${page === "bookmarks" ? "我的書籤" : "離線書庫"}</h1><input class="localQuery" type="search" placeholder="搜尋書名、卷數或頁碼" aria-label="搜尋本機漫畫">`
 }
 <div class="libResume"></div><div class="libResults" aria-live="polite"></div></div>`;
  root
    .querySelectorAll("[data-nav]")
    .forEach(
      (el) =>
        (el.onclick = () =>
          location.assign(el.dataset.nav ? "./?" + el.dataset.nav : "./")),
    );
  icons();
  const result = $(".libResults");
  const note = (text) => '<div class="libNote">' + esc(text) + "</div>";
  const object = (blob) => {
    const u = URL.createObjectURL(blob);
    urls.push(u);
    return u;
  };
  function thumb(node, url, i) {
    imageAt(url, i).then((item) => {
      if (item && node.isConnected) {
        node.src = object(item.blob);
        node.hidden = false;
      }
    });
  }
  function resume() {
    const slot = $(".libResume");
    if (!recent || tab.search) {
      slot.innerHTML = "";
      return;
    }
    slot.innerHTML = `<button id="continueBook"><img hidden alt=""><div>${icon("bookmark-check")}繼續閱讀</div><b>${esc(recent.title)} · 第 ${pageOf(recent.url) + 1} 頁</b>${icon("arrow-right")}</button>`;
    thumb(slot.querySelector("img"), recent.url, pageOf(recent.url));
    $("#continueBook").onclick = () => open(recent.url);
    icons();
  }
  let request;
  function begin() {
    request?.abort();
    request = new AbortController();
    return AbortSignal.any([request.signal, signal]);
  }
  async function details(book) {
    const s = begin();
    const last = history.find((x) => x.url.startsWith(book.url));
    result.innerHTML = `<div class="libTop"><button id="backList">${icon("chevron-left")}返回</button><h2>${esc(book.title)}</h2></div>
   <div class="libHeading"><button id="startBook" disabled>選擇章節</button><small id="catalogStatus">讀取目錄中…</small></div><div class="libEpisodes"></div>`;
    icons();
    $("#backList").onclick = () => list(tab.search || "");
    const render = (items, n) => {
      if (s.aborted || !items?.length) return;
      $("#catalogStatus").textContent =
        items.length + " / " + (n || items.length) + " 章";
      const btn = $("#startBook");
      btn.disabled = false;
      btn.textContent = last
        ? "繼續閱讀 · 第 " + (pageOf(last.url) + 1) + " 頁"
        : "從" + items[0].label + "開始";
      btn.onclick = () => open(last?.url || items[0].url);
      $(".libEpisodes").innerHTML = items
        .map(
          (item, i) =>
            `<button data-episode="${i}">${esc(item.label)}<small>${db.progress[item.url] ? "第 " + (pageOf(item.url) + 1) + " 頁" : esc(item.access)}</small></button>`,
        )
        .join("");
      $(".libEpisodes").onclick = (e) => {
        const el = e.target.closest("[data-episode]");
        if (el) open(items[el.dataset.episode].url);
      };
    };
    const old = await directoryAt(book.url);
    if (s.aborted) return;
    if (old) render(old);
    try {
      let rows, total;
      await krDirectory({ kr: { book: book.url } }, s, (v, n) => {
        rows = v;
        total = n;
        render(v, n);
      });
      if (!s.aborted && rows.length >= total)
        await putDirectory(book.url, rows);
    } catch (e) {
      if (!s.aborted)
        $("#catalogStatus").textContent = old ? "已儲存的目錄" : e.message;
    }
  }
  async function list(query = "", next) {
    const s = begin();
    tab.search = query;
    resume();
    result.innerHTML = note("正在讀取狂人漫畫…");
    try {
      const url =
        next ||
        (query ? searchURL + "?k=" + encodeURIComponent(query) : popular);
      const raw = await krLoad(url, false, s);
      if (s.aborted) return;
      const dom = extract(raw.html);
      const books = [...dom.querySelectorAll(".night-grid a.night-card[href]")]
        .map((el) => ({
          url: resolve(el.getAttribute("href"), raw.url),
          title: el.querySelector("strong")?.textContent.trim(),
          category: el.querySelector("small")?.textContent.trim(),
          cover:
            el.querySelector("img") && media(el.querySelector("img"), raw.url),
        }))
        .filter(
          (b) =>
            b.title &&
            /^https:\/\/(www\.)?krmanhua\.com\/zh-tw\/business\/comic\/manhua\/[^/?#]+\/$/.test(
              b.url,
            ),
        );
      const chapters = [...dom.querySelectorAll(".night-pagination a[href]")]
        .map((el) => ({
          url: resolve(el.getAttribute("href"), raw.url),
          label: el.textContent.trim(),
        }))
        .filter(
          (x) =>
            x.url.startsWith(searchURL + "?") ||
            x.url.startsWith(popular.split("?")[0] + "?"),
        );
      result.innerHTML =
        `<div class="libHeading"><h2>${query ? "搜尋結果" : "熱門漫畫"}</h2><small>狂人漫畫</small></div>` +
        (books.length
          ? '<div class="libCovers">' +
            books
              .map(
                (b, i) =>
                  `<button data-book="${i}"><div><span>${esc(b.title)}</span><img hidden alt=""></div><b>${esc(b.title)}</b><small>${esc(b.category)}</small></button>`,
              )
              .join("") +
            "</div>"
          : note("查無漫畫，請試試其他書名。")) +
        '<div class="libPages">' +
        chapters
          .map((x, i) => `<button data-pg="${i}">${esc(x.label)}</button>`)
          .join("") +
        "</div>";
      result.querySelectorAll("[data-pg]").forEach(
        (x) =>
          (x.onclick = () => {
            list(query, chapters[x.dataset.pg].url);
            scrollTo(0, 0);
          }),
      );
      const queue = [];
      let running = 0;
      function covers() {
        while (running < 3 && queue.length && !s.aborted) {
          const el = queue.shift(),
            cover = books[el.dataset.book].cover;
          if (!cover) continue;
          running++;
          load(cover, true, s)
            .then((blob) => {
              if (s.aborted) return;
              const img = el.querySelector("img");
              img.onload = () => {
                img.hidden = false;
              };
              img.src = object(blob);
            })
            .catch(() => {})
            .finally(() => {
              running--;
              covers();
            });
        }
      }
      const observer = new IntersectionObserver((entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            observer.unobserve(e.target);
            queue.push(e.target);
          }
        covers();
      });
      s.addEventListener("abort", () => observer.disconnect(), { once: true });
      result.querySelectorAll("[data-book]").forEach((el) => {
        el.onclick = () => {
          details(books[el.dataset.book]);
          scrollTo(0, 0);
        };
        observer.observe(el);
      });
    } catch (e) {
      if (!s.aborted)
        result.innerHTML =
          note(e.message) +
          '<button data-act="offlineLibrary">前往離線書庫</button>';
    }
  }
  if (page === "comics") {
    const form = $("#comicSearch"),
      input = form.querySelector("input");
    const [name, , target] = engines[db.engine] || engines[0];
    const outside = $(".searchOutside");
    outside.add(new Option(name + "（預設）", "web"));
    if (db.engine != null) outside.value = "web";
    const webSearch = () => {
      const term = input.value.trim();
      if (!term) {
        input.focus();
        input.placeholder = "請先輸入漫畫名稱";
        return;
      }
      window.open(
        target + encodeURIComponent(term + " 漫畫"),
        "_blank",
        "noopener,noreferrer",
      );
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      e.stopPropagation();
      input.blur();
      if (outside.value === "web") return webSearch();
      list(input.value.trim());
    };
    root.querySelectorAll("[data-query]").forEach(
      (x) =>
        (x.onclick = () => {
          input.value = x.dataset.query;
          form.requestSubmit();
        }),
    );
    if (navigator.onLine) list(tab.search || "");
    else {
      resume();
      result.innerHTML =
        '<button data-act="offlineLibrary">開啟離線書庫</button>';
    }
    return;
  }
  async function local() {
    const marks = page === "bookmarks";
    const volumes = await inventory().catch(() => null);
    if (signal.aborted) return;
    const rows = marks
      ? Object.entries(db.contents || {}).flatMap(([book, entries]) =>
          entries.map((m) => ({
            ...m,
            book,
            original: m,
            volume: volumes?.find((a) => a.url === m.url),
          })),
        )
      : (volumes || [])
          .filter((a) => a.stored.length)
          .map((a) => ({
            url: a.url,
            volume: a,
            page: a.stored.includes(pageOf(a.url))
              ? pageOf(a.url)
              : a.stored[0],
          }));
    const count = rows.reduce(
      (sum, m) => sum + (m.volume?.stored.length || 0),
      0,
    );
    result.innerHTML =
      (!marks && !volumes ? note("無法存取本機儲存空間") : "") +
      '<div class="libHeading"><small>' +
      (marks
        ? rows.length + " 個書籤"
        : rows.length + " 卷 · 共 " + count + " 頁") +
      "</small>" +
      (marks ? "" : '<button id="persist">保留離線資料</button>') +
      "</div>" +
      (rows.length
        ? '<div class="libLocal">' +
          rows
            .map((r, i) => {
              const v = r.volume,
                stored = v?.stored.includes(r.page);
              const title = v?.title || label(r.url) || r.label;
              return `<div class="libRecord"><button data-row="${i}"><img hidden alt=""><div><b>${esc(title)}</b><span>${marks && r.name !== r.label + " · 第 " + (r.page + 1) + " 頁" ? esc(r.name) + " · " : ""}第 ${r.page + 1} 頁</span><small>${marks ? (stored ? "可離線閱讀" : "需連線讀取") : "已儲存 " + v.stored.length + " / " + v.panels.length + " 頁"}</small></div></button><button data-delete="${i}" aria-label="${marks ? "移除書籤" : "刪除此卷離線圖片"}">${icon("trash-2")}</button></div>`;
            })
            .join("") +
          "</div>"
        : note(
            marks
              ? "閱讀時點畫面中央，再點「書籤」，即可收藏目前頁面。"
              : "閱讀時會自動儲存已載入的漫畫頁面。",
          )) +
      (marks
        ? ""
        : '<p class="libHelp">圖片只存在此裝置。清除網站資料會移除離線內容。未完整儲存的卷冊，離線時只顯示已載入的頁面。</p>');
    icons();
    $(".localQuery").nextElementSibling?.matches('p[role="status"]') &&
      $(".localQuery").nextElementSibling.remove();
    localFilter($(".localQuery"), result, ".libRecord");
    for (const el of result.querySelectorAll("[data-row]")) {
      const r = rows[el.dataset.row];
      thumb(el.querySelector("img"), r.url, r.page);
      el.onclick = () => open(r.url, r.page);
    }
    result.querySelectorAll("[data-delete]").forEach(
      (el) =>
        (el.onclick = async () => {
          const r = rows[el.dataset.delete];
          if (
            !confirm(
              marks ? "移除此書籤？" : "刪除此卷的離線圖片？書籤和進度會保留。",
            )
          )
            return;
          if (marks) {
            db.contents[r.book] = db.contents[r.book].filter(
              (m) => m !== r.original,
            );
            save();
          } else await removeVolume(r.url);
          local();
        }),
    );
    if (!marks)
      $("#persist").onclick = async () => {
        const kept = await navigator.storage?.persist?.().catch(() => false);
        toast(
          kept
            ? "瀏覽器已允許持久儲存"
            : "瀏覽器未授予持久儲存，空間不足時可能清除資料",
        );
      };
  }
  local();
}
