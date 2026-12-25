import {wallCards} from "./taiwan-wall.js?recover=12";
import { photoZoom } from "./zoom.js?recover=12";
import { images, imageKeys, engines } from "./engines.js?recover=12";
import { makeDeck, matchingPreviews } from "./swim.js?recover=12";
import { bookHints } from "./artists.js?recover=12";
import { describe, compare, distinct } from "./photo-similarity.js?recover=12";
import { networks, postURL, restricted, nativeLinks } from "./social.js?recover=12";
import { load } from "./core.js?recover=12";

let braveRetryAt = 0;
const braveURL = (q) =>
  "https://search.brave.com/images?q=" + encodeURIComponent(q);
export const googleURL = (q) =>
  "https://www.google.com/search?udm=2&hl=zh-TW&q=" + encodeURIComponent(q);
export function openImages(url) {
  window.open(url, "_blank", "noopener,noreferrer");
}

// Read only the actual image cards, never search scripts, favicons or page ads.
// Use a larger Brave preview when its metadata explicitly matches the same tile.
export function imageCards(html, source) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const previews = new Map(),
    posts = new Map();
  // Pair a result URL only with its own thumbnail. Never execute page scripts.
  if (source) {
    for (const m of html.matchAll(
      /,url:"(https:\/\/[^"\\]+)",is_source_local:(?:(?!,url:|thumbnail:).){0,2200}thumbnail:\{src:"(https:\/\/imgs\.search\.brave\.com\/[^"\\]+)"/g,
    )) {
      const post = postURL(m[1], source);
      if (post) posts.set(m[2], post);
    }
  }
  const host = "https://imgs.search.brave.com/";
  for (const part of html.split('thumbnail:{src:"').slice(1, 201)) {
    const thumb = part.slice(0, part.indexOf('"'));
    const large = part
      .slice(0, 6000)
      .match(
        /properties:\{url:"[^"]*",resized:"(https:\/\/imgs\.search\.brave\.com\/[^"\\]+)"/,
      )?.[1];
    if (large) previews.set(thumb, large);
  }
  const result = [],
    seen = new Set();
  for (const img of tpl.content.querySelectorAll(
    ".image-result .image-wrapper img, .image-result img[data-rank]",
  )) {
    const src = img.getAttribute("src");
    if (
      !src?.startsWith(host) ||
      seen.has(src) ||
      img.closest(".ad,.ads,.sponsored,[data-ad]")
    )
      continue;
    const post =
      source &&
      (posts.get(src) ||
        postURL(img.closest("a[href]")?.getAttribute("href"), source));
    if (source && !post) continue;
    seen.add(src);
    result.push({
      src,
      post,
      source,
      large: previews.get(src),
      alt: img.getAttribute("alt") || "圖片",
    });
    if (result.length === 80) break;
  }
  return result;
}

// Only pair photo URLs with identifiable public posts in the same result.
export function indexedIG(html, engine) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const result = [],
    seen = new Set();
  function add(page, raw, alt) {
    const post = postURL(page, "ig");
    if (!post || seen.has(post) || !raw) return;
    try {
      const img = new URL(raw);
      if (
        img.protocol !== "https:" ||
        img.username ||
        img.password ||
        img.port ||
        !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(img.hostname)
      )
        return;
      result.push({
        src: img.href,
        source: "ig",
        post,
        alt: alt || "Instagram 公開圖片",
      });
      seen.add(post);
    } catch {}
  }
  if (engine === "bing") {
    for (const el of tpl.content.querySelectorAll("a.iusc[m]")) {
      try {
        const m = JSON.parse(el.getAttribute("m"));
        add(m.purl, m.murl, m.t);
      } catch {}
    }
  } else if (engine === "google") {
    for (const el of tpl.content.querySelectorAll('a[href*="imgurl="]')) {
      try {
        const params = new URL(
          el.getAttribute("href"),
          "https://www.google.com",
        ).searchParams;
        add(
          params.get("imgrefurl"),
          params.get("imgurl"),
          el.querySelector("img")?.alt,
        );
      } catch {}
    }
  }
  return result.slice(0, 80);
}
export function imageSearch(root, query, button, db, save, sources = () => []) {
  const host = root.closest("dialog");
  const pane = document.createElement("div");
  pane.className = "imageResults";
  pane.hidden = true;
  pane.innerHTML = `<div class="photoBar">
  <button class="refine" aria-label="修改搜尋"><i data-lucide="sliders-horizontal"></i><b></b></button>
  <button class="googleJump" title="另開 Google 圖片">Google 圖片<i data-lucide="arrow-up-right"></i></button></div>
  <div class="swimTools" hidden><span></span><button class="shuffleAgain">換一批</button></div>
  <div class="nativeLinks" hidden></div>
  <div class="photoOptions"><select class="diversity" aria-label="相似圖片篩選"><option value="more">差異優先</option><option value="normal">標準去重</option></select><button class="layoutSwitch">三欄</button><div class="photoStatus" role="status"></div></div>
  <div class="photoTiles"></div><button class="loadPhotos" hidden>載入更多圖片</button>
  <div class="photoEmpty" hidden><button class="retryPhotos">重試</button><button class="braveJump">開啟 Brave 圖片 ↗</button></div>`;
  root.append(pane);
  const get = (s) => pane.querySelector(s);
  get(".layoutSwitch").onclick = () => {
    get(".layoutSwitch").textContent = pane.classList.toggle("overview")
      ? "全寬"
      : "三欄";
  };
  const grid = get(".photoTiles"),
    status = get(".photoStatus"),
    empty = get(".photoEmpty");
  lucide.createIcons();
  let controller,
    refreshViewer,
    lightbox,
    run = 0;
  let countdown, autoMore;
  const urls = new Set();
  function release() {
    autoMore?.disconnect();
    run++;
    controller?.abort();
    clearInterval(countdown);
    refreshViewer = null;
    get(".diversity").onchange = null;
    get(".loadPhotos").onclick = null;
    get(".loadPhotos").hidden = true;
    lightbox?.close();
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
    grid.replaceChildren();
    root.classList.remove("showImages");
    pane.hidden = true;
    lightbox = null;
    button.disabled = false;
  }
  host.addEventListener("close", release, { once: true });
  get(".refine").onclick = () => {
    release();
    host.scrollTop = 0;
  };
  function object(blob) {
    const u = URL.createObjectURL(blob);
    urls.add(u);
    return u;
  }
  function view(list, start) {
    const box = document.createElement("dialog");
    lightbox = box;
    box.className = "photoViewer";
    box.innerHTML = `<div class="photoTop"><button aria-label="關閉圖片" class="exitPic"><i data-lucide="x"></i></button><span></span><button class="zoomPic"></button><button class="savePic" aria-label="收藏圖片"><i data-lucide="star"></i></button></div>
    <div class="photoStage"><img alt=""></div>
    <div class="photoBottom"><button class="prevPic" aria-label="上一張"><i data-lucide="chevron-left"></i></button>
    <button class="sourcePic" hidden>圖源 ↗</button><button class="originPic" hidden></button><button class="nextPic" aria-label="下一張"><i data-lucide="chevron-right"></i></button></div>`;
    document.body.append(box);
    lucide.createIcons();
    const $ = (s) => box.querySelector(s);
    const pic = $("img"),
      star = $(".savePic");
    let index = start,
      larger,
      stop;
    const saved = () => db.marks.findIndex((x) => x.url === list[index].src);
    function updateStar() {
      const on = saved() >= 0;
      star.classList.toggle("marked", on);
      star.setAttribute("aria-pressed", String(on));
      star.setAttribute("aria-label", on ? "取消收藏" : "收藏圖片");
    }
    star.onclick = () => {
      const at = saved();
      if (at >= 0) db.marks.splice(at, 1);
      else
        db.marks.unshift({
          url: list[index].src,
          title: "圖片 · " + list[index].alt,
          image: true,
        });
      save();
      updateStar();
    };
    function show(i) {
      if (i < 0 || i >= list.length) return;
      zoom.reset();
      index = i;
      stop?.abort();
      stop = new AbortController();
      const signal = stop.signal;
      const item = list[i];
      pic.removeAttribute("src");
      pic.alt = "載入中…";
      if (item.url) {
        pic.src = item.url;
        pic.alt = item.alt;
      }
      if (larger) {
        URL.revokeObjectURL(larger);
        larger = null;
      }
      $(".sourcePic").hidden = !item.reference;
      $(".sourcePic").onclick = () => openImages(item.reference);
      $(".originPic").hidden = !item.post;
      if (item.post) {
        $(".originPic").textContent =
          (item.reference
            ? item.source.toUpperCase()
            : networks[item.source].name) + " 原貼文 ↗";
        $(".originPic").onclick = () => openImages(item.post);
      }
      refreshViewer = () => {
        $(".photoTop span").textContent =
          (list[index].reference ? list[index].name + " · " : "") +
          (index + 1) +
          " / " +
          list.length;
        $(".nextPic").disabled = index === list.length - 1;
      };
      refreshViewer();
      $(".prevPic").disabled = i === 0;

      updateStar();
      async function display() {
        for (const src of [item.large, item.url ? null : item.src]) {
          if (signal.aborted || !src) continue;
          const source = await load(src, true, signal).catch(() => null);
          if (signal.aborted || !source) continue;
          const check = new Image();
          const temp = URL.createObjectURL(source);
          check.src = temp;
          try {
            await check.decode();
          } catch {
            URL.revokeObjectURL(temp);
            continue;
          }
          if (signal.aborted) {
            URL.revokeObjectURL(temp);
            return;
          }
          larger = temp;
          pic.src = temp;
          pic.alt = item.alt;
          return;
        }
        if (!signal.aborted && !pic.hasAttribute("src"))
          pic.alt = "無法載入這張圖片，請切換下一張";
      }
      display();
    }
    $(".exitPic").onclick = () => box.close();
    $(".prevPic").onclick = () => show(index - 1);
    $(".nextPic").onclick = () => show(index + 1);
    box.onkeydown = (e) => {
      if (e.key === "ArrowLeft") show(index - 1);
      if (e.key === "ArrowRight") show(index + 1);
    };
    let touch;
    const stage = $(".photoStage");
    const zoom = photoZoom(stage, pic, $(".zoomPic"));
    stage.ontouchstart = (e) => {
      touch = e.touches.length === 1 ? e.touches[0] : null;
    };
    stage.ontouchend = (e) => {
      if (zoom.active() || !touch || window.visualViewport?.scale > 1) {
        touch = null;
        return;
      }
      const end = e.changedTouches[0],
        dx = end.clientX - touch.clientX,
        dy = end.clientY - touch.clientY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)
        show(index + (dx < 0 ? 1 : -1));
      touch = null;
    };
    box.onclose = () => {
      stop?.abort();
      if (larger) URL.revokeObjectURL(larger);
      if (lightbox === box) refreshViewer = null;
      box.remove();
    };
    box.showModal();
    show(start);
  }
  const draw = makeDeck();
  async function search(e, mode = "brave") {
    e?.preventDefault();
    e?.stopPropagation();
    const q = query();
    release();
    const id = run;
    controller = new AbortController();
    const signal = controller.signal;
    const current = () => run === id && root.isConnected && !signal.aborted;
    root.classList.add("showImages");
    pane.classList.remove("overview");
    get(".layoutSwitch").textContent = "三欄";
    pane.hidden = false;
    empty.hidden = true;
    const taiwan=mode==="taiwan";
    if (mode === "ig") return location.assign("./community.html?start=1");
    const exploring = false;
    const provider = exploring ? picker.value : "brave";
    const external =
      exploring &&
      ["google", "bing", "yahoo", "duck", "web"].includes(provider);
    const engineName = external ? images[provider][0] : "Brave 圖片";
    const selected = taiwan?[]:exploring ? ["ig"] : sources(),
      scoped = restricted(q, selected);
    const local = mode === "shuffle" || mode === "index";
    const matches = local ? matchingPreviews(q, selected) : [];
    const tools = get(".swimTools");
    tools.hidden = !selected.length || !local;
    pane.classList.toggle("swimGrid", selected.length > 0);

    tools.querySelector("span").textContent = local
      ? "精選 · 報導預覽圖，點圖可看原貼文"
      : "可直接查看已收錄的台灣泳裝圖";
    get(".shuffleAgain").textContent = local ? "換一批" : "隨機看泳裝";
    get(".shuffleAgain").hidden =
      local && new Set(matches.map((x) => x.name)).size <= 1;
    get(".shuffleAgain").onclick = () => search(null, "shuffle");
    get(".braveJump").hidden = taiwan || local || exploring;
    get(".retryPhotos").onclick = () => search(null, mode);
    get(".retryPhotos").disabled = false;
    get(".retryPhotos").textContent = "重試";
    pane.classList.toggle("curated", local);
    const filter = get(".diversity"),
      more = get(".loadPhotos");
    nativeLinks(get(".nativeLinks"), exploring ? [] : selected, () => q);
    get(".refine b").textContent = q;
    const jumpEngine = exploring
      ? images[provider] || ["Brave 圖片", "https://search.brave.com/images?q="]
      : images[imageKeys[db.engine]] || images.google;
    get(".googleJump").textContent = jumpEngine[0] + " ↗";
    get(".googleJump").title = "另開" + jumpEngine[0];
    get(".googleJump").onclick = () =>
      openImages(jumpEngine[1] + encodeURIComponent(scoped));
    get(".braveJump").onclick = () => openImages(braveURL(scoped));
    status.textContent = taiwan?"正在讀取台灣穿搭分享…":local
      ? "正在載入精選圖片…"
      : "正在搜尋 " + engineName + "…";
    host.scrollTop = 0;
    document.activeElement?.blur();
    try {
      let cards = [],
        missing = "";
      if(taiwan){
        const result=await wallCards(root,signal);
        if(!current())return;
        cards=result.cards;
        if(!cards.length){
          status.textContent=result.failed===6?"台灣穿搭分享頁暫時無法連線。":"沒有符合條件的文章，請調整年份或關鍵字。";
          empty.hidden=false;
          return;
        }
        missing=result.failed?result.failed+" 篇暫時無法讀取":"";
      }else if (local) {
        cards = mode === "shuffle" ? draw(matches) : matches;
        if (!cards.length) {
          status.textContent =
            "精選沒有符合這組條件的圖片。可修改年份、地區或關鍵字，或在下方搜尋公開貼文。";
          tools.hidden = true;
          empty.hidden = false;
          return;
        }
      } else {
        if (!external && braveRetryAt > Date.now())
          throw Object.assign(new Error("HTTP 429"), {
            retryAfter: (braveRetryAt - Date.now()) / 1000,
          });
        const providers = selected.length ? selected : [null];
        const responses = await Promise.allSettled(
          providers.map(async (source) => {
            const data = await load(
              external
                ? jumpEngine[1] + encodeURIComponent(scoped)
                : braveURL(source ? restricted(q, [source]) : q),
              false,
              signal,
            );
            return external
              ? indexedIG(data.html, provider)
              : imageCards(data.html, source);
          }),
        );
        if (!current()) return;
        for (const r of responses)
          if (!external && r.reason?.retryAfter)
            braveRetryAt = Math.max(
              braveRetryAt,
              Date.now() + r.reason.retryAfter * 1000,
            );
        const groups = responses.map((x) => x.value || []);
        const seen = new Set();
        for (let i = 0; i < Math.max(...groups.map((g) => g.length)); i++) {
          for (const group of groups) {
            const card = group[i];
            if (card && !seen.has(card.src)) {
              seen.add(card.src);
              cards.push(card);
            }
          }
        }
        if (exploring) {
          const keyword = root
            .querySelector("#keywords,#fquery")
            .value.trim()
            .toLowerCase();
          const priority = (item) =>
            keyword && item.alt.toLowerCase().includes(keyword) ? 1 : 0;
          cards.sort((a, b) => priority(b) - priority(a));
        }
        if (!cards.length) {
          const limited = responses.find((r) => r.reason?.retryAfter);
          if (limited) throw limited.reason;
          if (responses.every((r) => r.status === "rejected"))
            throw responses[0].reason;
          if (exploring) {
            status.textContent =
              engineName +
              " 未提供可直接顯示的 IG 貼文。可用上方連結查看原搜尋頁。";
            empty.hidden = false;
            return;
          }
          status.textContent = selected.length
            ? "Brave 沒找到公開圖片。可登入原平台，或直接用相同關鍵字搜尋。"
            : "未取得可顯示的圖片，可改用 Google 圖片或開啟 Brave。";
          empty.hidden = false;
          return;
        }
        missing ||= selected
          .map((k, i) =>
            groups[i].length
              ? ""
              : networks[k].name +
                (responses[i].status === "rejected" ? " 連線失敗" : " 無結果"),
          )
          .filter(Boolean)
          .join("、");
      }
      const hint =
        !selected.length && root.classList.contains("books")
          ? bookHints(q)
          : () => null;
      const items = [],
        visible = [];
      let cursor = 0,
        fail = 0,
        busy = false;
      function render() {
        const filtered = distinct(items, filter.value === "more");
        // Loading always appends in search order. The viewer shares this list.
        visible.splice(0, visible.length, ...filtered);
        // Avoid detaching focused tiles as another batch finishes decoding.
        if (
          grid.childElementCount > visible.length ||
          visible.some(
            (x, i) => grid.children[i] && grid.children[i] !== x.tile,
          )
        )
          grid.replaceChildren();
        for (let n = grid.childElementCount; n < visible.length; n++)
          grid.append(visible[n].tile);
        refreshViewer?.();
        more.hidden = busy || cursor === cards.length;
        const counts =
          (taiwan?"PopDaily":local ? "台灣精選" : engineName) +
          " · 顯示 " +
          visible.length +
          " 張 · 已合併 " +
          (items.length - visible.length) +
          " 張";
        status.textContent = [
          counts,
          busy ? "比對中…" : "",
          fail ? fail + " 張載入失敗" : "",
          missing,
        ]
          .filter(Boolean)
          .join(" · ");
        if (!visible.length && !busy) {
          empty.hidden = false;
          status.textContent = "圖片載入失敗，請重試或直接開啟搜尋結果。";
        }
      }
      async function decode(item) {
        for (const src of new Set([item.large, item.src].filter(Boolean))) {
          let url;
          try {
            if(taiwan){
              const img=new Image();
              img.referrerPolicy="no-referrer";img.alt=item.alt;img.src=src;
              await img.decode();
              if(!current())return;
              return {...item,url:src,img,sig:null};
            }
            const blob = await load(src, true, signal);
            if (!current()) return;
            const img = new Image();
            img.alt = item.alt;
            url = object(blob);
            img.src = url;
            await img.decode();
            if (!current()) return;
            img.width = img.naturalWidth;
            img.height = img.naturalHeight;
            return {
              ...item,
              large: src === item.large ? null : item.large,
              url,
              img,
              sig: describe(img),
            };
          } catch {
            if (url) {
              URL.revokeObjectURL(url);
              urls.delete(url);
            }
            if (!current()) return;
          }
        }
        fail++;
      }
      function append(item) {
        item.book = hint(item.alt);
        item.scores = items.map((prev) => item.sig && prev.sig ? compare(item.sig, prev.sig) : 0);
        const tile = document.createElement("button");
        item.tile = tile;
        tile.className = "ready";
        tile.setAttribute("aria-label", item.alt);
        tile.append(item.img);
        if (item.source) {
          const badge = document.createElement("small");
          badge.textContent = taiwan?"PopDaily · "+item.date.slice(0,4)+" · "+item.name:
            item.source.toUpperCase() +
            (item.reference
              ? " · 報導圖 · " + item.name + " · " + item.date.slice(0, 4)
              : "");
          tile.append(badge);
        }
        tile.onclick = () => view(visible, visible.indexOf(item));
        items.push(item);
      }
      async function nextBatch() {
        if (busy || !current()) return;
        busy = true;
        const target = visible.length + (selected.length ? 24 : 12);
        render();
        while (current() && cursor < cards.length && visible.length < target) {
          const batch = cards.slice(cursor, cursor + 5);
          cursor += batch.length;
          const decoded = await Promise.all(batch.map(decode));
          if (!current()) return;
          for (const item of decoded) if (item) append(item);
          render();
        }
        busy = false;
        if (current()) render();
      }
      filter.onchange = render;
      more.onclick = nextBatch;
      if (selected.length||taiwan) {
        autoMore = new IntersectionObserver(
          (entries) => {
            if (
              current() &&
              !busy &&
              cursor < cards.length &&
              entries.some((e) => e.isIntersecting)
            )
              nextBatch();
          },
          { root: host, rootMargin: "300px" },
        );
        autoMore.observe(more);
      }
      await nextBatch();
    } catch (err) {
      if (!current()) return;
      if (exploring) {
        status.textContent = engineName + " 查詢失敗 · " + err.message;
        empty.hidden = false;
        return;
      }
      if (err.retryAfter) {
        const refresh = () => {
          const left = Math.max(
            0,
            Math.ceil((braveRetryAt - Date.now()) / 1000),
          );
          const retry = get(".retryPhotos");
          retry.disabled = left > 0;
          retry.textContent = left ? left + " 秒後重試" : "重試";
          if (!left) clearInterval(countdown);
        };
        countdown = setInterval(refresh, 1000);
        refresh();
      }
      status.textContent = err.retryAfter
        ? "Brave 暫時限制搜尋次數（HTTP 429）。請稍後再試。"
        : /HTTP|未取得/.test(err.message)
          ? err.message
          : "無法載入 Brave 圖片，請重試或改用 Google 圖片。";
      empty.hidden = false;
    }
  }
  const bar = button.closest(".photoEngines");
  const picker = document.createElement("select");
  picker.setAttribute("aria-label", "圖片搜尋引擎");
  picker.className = "imageProvider";
  const fallback = engines[db.engine];
  const preferred = db.engine === 3 ? "braveWeb" : imageKeys[db.engine] || (fallback ? "other" : "google");
  const choices = {
    ...images,
    
  };
  if (preferred === "other") choices.other = fallback;
  bar.prepend(picker);
  const hint = document.createElement("small");
  bar.append(hint);
  const refresh = () => {
    const current = picker.value || preferred;
    picker.replaceChildren();
    for (const id of [
      preferred,
      ...Object.keys(choices).filter((k) => k !== preferred),
    ]) {
      picker.add(
        new Option(choices[id][0] + (id === preferred ? "（預設）" : ""), id),
      );
    }
    if ([...picker.options].some((o) => o.value === current))
      picker.value = current;
    const id = picker.value;
    button.textContent = id === "brave" ? "搜尋" : "搜尋 ↗";
    hint.textContent = id === "brave" ? "在此顯示圖片" : "另開 " + choices[id][0] + " 搜尋結果";
    if (images[id]) root.dataset.engine = id;
  };
  if(root.classList.contains("books")){
    root.querySelector("#place").addEventListener("change",refresh);
    root.querySelector(".twWall").onclick=()=>search(null,"taiwan");
    const wallState=()=>root.querySelector(".twWall").hidden=!["","tw"].includes(root.querySelector("#place").value);
    root.querySelector("#place").addEventListener("change",wallState);
    wallState();
  }
  picker.onchange = refresh;
  root.querySelector("form").addEventListener("scopechange", refresh);
  refresh();
  return (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (picker.value === "brave") return openImages(braveURL(restricted(query(), sources())));
    const target =
      picker.value === "other" ? fallback[2] : images[picker.value][1];
    openImages(target + encodeURIComponent(restricted(query(), sources())));
  };
}
