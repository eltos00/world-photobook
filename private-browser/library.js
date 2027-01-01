import {playable,attach} from "./offline.js?recover=31";
import {catalog} from "./pages-index.js?recover=31";
import {importLibrary} from "./offline.js?recover=31";
import { engines, localFilter } from "./engines.js?recover=31";
import { db, save } from "./db.js?recover=31";
import { krDirectory, krLoad, isKr } from "./kr.js?recover=31";
import { extract, media, resolve, load } from "./core.js?recover=31";
import {
  inventory,
  removeVolume,
  imageAt,
  putDirectory,
  directoryAt,
} from "./offline.js?recover=31";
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
     ? `<div class="libHero"><div class="libKicker">PRIVATE LIBRARY · V22</div><h1>狂人漫畫</h1>
 <form id="comicSearch">${icon("search")}<input aria-label="漫畫名稱" type="search" autocomplete="off" placeholder="搜尋漫畫名稱" maxlength="80" value="${esc(tab.search || "")}"><button type="submit">搜尋</button></form>
 <select class="searchOutside" aria-label="漫畫搜尋來源"><option value="kr">狂人漫畫</option></select><div class="libHints"><button data-query="王者天下">王者天下</button><button data-query="鬼滅之刃">鬼滅之刃</button><button data-query="電鋸人">電鋸人</button></div></div>`
     : `<h1>${page === "bookmarks" ? "我的書籤" : "離線書庫"}</h1><button class="libSaved22" data-act="saved19">我的收錄 · 圖片與 PDF</button><input class="localQuery" type="search" placeholder="搜尋書名、卷數或頁碼" aria-label="搜尋本機漫畫">`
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
  const upload = document.createElement('div');
  upload.className="libHeading";
  upload.innerHTML='<button type="button">匯入多卷資料夾</button><button type="button">選擇圖片</button><input hidden type="file" multiple accept="image/*"><small>每個子資料夾為一卷，按檔名排序，只存在本機。</small>';
  result.after(upload);
  const file=upload.querySelector("input");
  upload.querySelectorAll("button").forEach((btn,i)=>btn.onclick=()=>{file.webkitdirectory=i===0;file.click()});
  file.onchange=async()=>{
    if(!file.files.length)return;
    try{const url=await importLibrary(file.files);if(!signal.aborted)open(url)}
    catch(e){toast(e.message)}finally{file.value=""}
  };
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
  let current=0,category="";
  function outsideLink(url,text){
    return '<a rel="noopener noreferrer" target="_blank" href="'+esc(url)+'">'+esc(text)+' ↗</a>';
  }
  result.addEventListener('click',e=>{if(e.target.closest('a'))e.stopPropagation()});
  async function details(book){
    const s=begin();
    const available=await playable(book);
    if(s.aborted)return;
    const last=history.find(h=>available.some(c=>h.url.split(/[?#]/)[0]===c.url));
    result.innerHTML=`<div class="libTop"><button id="backList">‹ 返回書單</button><h2>${esc(book.title)}</h2></div>
    <div class="libHeading">${available.length?'<button id="startBook">'+(last?'繼續閱讀':'從'+esc(available[0].label)+'開始')+'</button>':''}
    ${outsideLink(book.url,'原站完整目錄')}</div>
    <p>已收錄 ${book.episodes.length} 章 · 可站內閱讀 ${available.length} 章。匯入該章所有圖片後，會依檔名排序並接續相鄰章節。</p>
    <div class="libEpisodes">${available.map((c,i)=>'<button data-episode="'+i+'">'+esc(c.label)+(c.images?' · 站內閱讀':' · 本機閱讀')+'</button>').join('')}</div>
    <input id="findChapter" type="search" placeholder="搜尋卷數或話數" aria-label="搜尋卷數或話數"><input id="chapterFiles" hidden type="file" multiple accept="image/*"><div class="rows5"></div>`;
    $('#backList').onclick=()=>list(tab.search,current);
    if(available.length)$('#startBook').onclick=()=>open(last?.url||available[0].url);
    result.querySelectorAll('[data-episode]').forEach(el=>el.onclick=()=>open(available[el.dataset.episode].url));
    const rows=$('.rows5'),file=$('#chapterFiles');
    function render(){
     const term=$('#findChapter').value.trim();
     rows.innerHTML=book.episodes.map((c,i)=>!c.label.includes(term)?'':`<div><b>${esc(c.label)}</b>${available.includes(c)?'<button data-read="'+i+'">閱讀</button>':'<button data-add="'+i+'">匯入圖片</button>'}${outsideLink(c.url,'原站')}</div>`).join('')||'沒有符合的已收錄章節';
    }
    $('#findChapter').oninput=render;render();
    rows.onclick=e=>{
      const a=e.target.dataset;
      if(a.read)open(book.episodes[a.read].url);
      if(a.add){file.dataset.id=a.add;file.click()}
    };
    file.onchange=async()=>{
      if(!file.files.length)return;
      const row=book.episodes[file.dataset.id];
      try{await attach(book,row,file.files);if(!s.aborted){await details(book);toast(row.label+' 已匯入')}}catch(e){toast(e.message)}
    };
    result.scrollIntoView({block:'start'});
  }
  function list(query='',page=0){
    begin();tab.search=query;resume();current=page;
    const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase();
    const found=catalog.filter(b=>(!category||b.category===category)&&norm(b.title).includes(norm(query)));
    const books=found.slice(page*18,page*18+18);
    const count=Math.ceil(found.length/18);
    result.innerHTML=`<div class="libHeading"><strong>狂人漫畫 · ${found.length} 部</strong>
    <select aria-label="漫畫分類"><option value="">全部分類</option>${[...new Set(catalog.map(b=>b.category))].map(c=>'<option '+(category===c?'selected':'')+'>'+esc(c)+'</option>').join('')}</select></div>
    <p>收錄 ${catalog.length} 部作品，標示「站內閱讀」可直接看。↗ 會開啟原站。開啟期間每 6 小時檢查本站新版本。</p>
    <div class="libCovers">${books.map((b,i)=>`<button data-book="${i}"><div>${esc(b.title)}<img loading="lazy" referrerpolicy="no-referrer" alt="" src="${esc(b.cover)}"></div><b>${esc(b.title)}</b><small>${b.episodes.some(c=>c.images)?'站內閱讀':esc(b.category)+' · 書目'}</small></button>`).join('')}</div>
    ${!count?'<p>收錄清單沒有符合的書籍，請換個關鍵字或分類。</p>':''}
    <div class="libPages">${page?'<button id="prevList">上一頁</button>':''}${count?page+1+' / '+count:''}${page+1<count?'<button id="nextList">下一頁</button>':''}</div>`;
    result.querySelector('select').onchange=e=>{category=e.target.value;list(query)};
    result.querySelectorAll('[data-book]').forEach(el=>el.onclick=()=>details(books[el.dataset.book]));
    for(const [id,d] of [['#prevList',-1],['#nextList',1]])if($(id))$(id).onclick=()=>{list(query,page+d);result.scrollIntoView()};
  }
  if (page === "comics") {
    const form = $("#comicSearch"),
      input = form.querySelector("input");
    const [name, , target] = engines[db.engine] || engines[0];
    const outside = $(".searchOutside");
    outside.add(new Option(name + "（預設）", "web"));
    outside.value="kr";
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
      category="";list(input.value.trim());
    };
    root.querySelectorAll("[data-query]").forEach(
      (x) =>
        (x.onclick = () => {
          input.value = x.dataset.query;
          form.requestSubmit();
        }),
    );
    list(tab.search || "");return;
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
