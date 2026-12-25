const topInset=()=>parseFloat(getComputedStyle(document.querySelector("main")).paddingTop)||0;
import {playable} from "./offline.js?recover=16";
import {catalog} from "./pages-index.js?recover=16";
import { krLoad, krReader, readKrImage } from "./kr.js?recover=16";
import {
  imageAt,
  putImage,
  volumeAt,
  saveVolume,
  pagesAt,
  directoryAt,
} from "./offline.js?recover=16";
import { db } from "./db.js?recover=16";

export async function chapterData(url, signal, refresh = false) {
  const base = url.split(/[?#]/)[0];
  const book=catalog.find(b=>base.startsWith(b.url));
  if(book){
    const chapters=await playable(book);
    const idx=chapters.findIndex(x=>x.url===base);
    if(idx>=0){
      const {id,label,images}=chapters[idx];
      const data=images?{url:base,directory:book.url,title:book.title+" · "+label,type:"漫畫",paint:false,panels:images.map(src=>({src})),links:[],headings:[],warnings:[],images:[]}:await volumeAt(base);
      if(!data)throw Error("本機章節已移除");
      const i=book.episodes.findIndex(c=>c.url===base);
      return {...data,kr:{book:book.url,chapter:base,label,number:1,id,loaded:true,total:chapters.length},chapters,
        next:chapters[idx+1]?.url===book.episodes[i+1]?.url?chapters[idx+1]?.url||"":"",
        prev:chapters[idx-1]?.url===book.episodes[i-1]?.url?chapters[idx-1]?.url||"":"",};
    }
  }
  const cached = await volumeAt(base);
  if(base.startsWith("https://offline.invalid/")){
    if(!cached)throw Error("此卷已從離線書庫移除");return cached;
  }
  signal.throwIfAborted();
  if (cached && !navigator.onLine) return cached;
  if (!refresh && cached && (url === base || !navigator.onLine)) return cached;
  try {
    const raw = await krLoad(url, false, signal);
    const volume = krReader(raw);
    if (!volume) return { raw };
    return {
      ...volume,
      url: volume.kr.chapter,
      links: [],
      headings: [],
      warnings: [],
      images: [],
    };
  } catch (e) {
    if (cached && !signal.aborted && !/HTTP 40[13]/.test(e.message))
      return cached;
    throw e;
  }
}

export function continuous(
  main,
  first,
  resume,
  signal,
  { activate, sync, notice, coverage },
) {
  const volumes = [],
    slots = [],
    pending = new Set();
  const container = document.createElement("div");
  container.className = "stripReader krFlow";
  const tail = document.createElement("div");
  tail.className = "krTail";
  main.replaceChildren(container, tail);
  let correction = null,
    currentVolume,
    active = 0,
    opening = false,
    background = false,
    halt = false,
    lastActivity = Date.now(),
    failedStorage = false;
  const enabled = () =>
    !signal.aborted &&
    !document.hidden &&
    navigator.onLine &&
    db.preload !== false &&
    Date.now() - lastActivity < 90000 &&
    !failedStorage;
  function warn() {
    if (!failedStorage && !signal.aborted)
      notice("本機儲存失敗，請檢查可用空間。已暫停背景預載。");
    failedStorage = true;
  }
  function locate() {
    let lo = 0,
      hi = slots.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (slots[mid].box.getBoundingClientRect().bottom <= topInset()+1) lo = mid + 1;
      else hi = mid;
    }
    const slot = slots[lo],
      r = slot.box.getBoundingClientRect();
    return {
      slot,
      ratio: Math.max(0, Math.min(0.999, (topInset()-r.top) / r.height || 0)),
    };
  }
  function at(slot, ratio = 0) {
    if (!slot) return;
    const r = slot.box.getBoundingClientRect();
    scrollTo(0, scrollY + r.top - topInset() + r.height * ratio);
  }
  function position() {
    const { slot, ratio } = locate();
    if (slot.v !== currentVolume) {
      currentVolume = slot.v;
      activate(slot.v.a);
    }
    return { page: slot.i, ratio };
  }
  function preserve(slot, fn) {
    const before = locate();
    fn();
    if (
      slot.index < before.slot.index ||
      (slot === before.slot && before.ratio > 0)
    ) {
      at(before.slot, before.ratio);
      correction = scrollY;
    }
  }
  function append(a) {
    a.paintStats = { decoded: new Map() };
    a.stored = new Set();
    const v = { a, items: [] };
    volumes.push(v);
    const el = document.createElement("div");
    el.className = "krVolume";
    el.dataset.volume = a.kr.label;
    const group = document.createDocumentFragment();
    for (let i = 0; i < a.panels.length; i++) {
      const box = document.createElement("div");
      box.className = "sheet pending";
      box.style.aspectRatio = String(a.panels[i].ratio || 0.95);
      box.setAttribute("aria-label", a.kr.label + " 第 " + (i + 1) + " 頁");
      box.dataset.index = slots.length;
      const slot = { i, box, index: slots.length, v };
      v.items.push(slot);
      slots.push(slot);
      group.append(box);
    }
    el.append(group);
    container.append(el);
    for (const slot of v.items) observer.observe(slot.box);
    v.ready = Promise.all([
      a.attached?null:saveVolume(a).catch(warn),
      pagesAt(a.url),
      directoryAt(a.kr.book),
    ]).then(([, saved, chapters]) => {
      if (signal.aborted) return;
      for (const i of saved) if (i < v.items.length) a.stored.add(i);
      if (chapters?.length && !a.chapters.length && !a.kr.loading) {
        a.chapters.push(...chapters);
        a.kr.loaded = true;
        a.kr.total = chapters.length;
        a.kr.refresh?.();
      }
      coverage(a);
    });
    tail.textContent = a.next ? "" : "已到這份目錄的最後一卷";
    return v;
  }
  async function extend() {
    const last = volumes.at(-1).a;
    if (
      signal.aborted ||
      opening ||
      halt ||
      !last.next ||
      volumes.some((v) => v.a.url === last.next)
    )
      return;
    opening = true;
    tail.textContent = "正在接續下一卷…";
    try {
      const next = await chapterData(last.next, signal);
      if (signal.aborted) return;
      if (!next.kr || next.kr.book !== first.kr.book || next.url !== last.next)
        throw Error("下一卷未提供公開可讀的圖片");
      const prev = locate();
      const v = append(next);
      if (prev.slot === slots[v.items[0].index - 1]) at(prev.slot, prev.ratio);
      await v.ready;
      if (enabled()) {
        const firstPage = v.items[0];
        if (!firstPage.loading && !firstPage.loaded && !firstPage.error)
          start(firstPage, false);
        pump();
      }
    } catch (e) {
      if (signal.aborted) return;
      halt = true;
      const retry = document.createElement("button");
      retry.textContent =
        (navigator.onLine ? e.message : "下一卷尚未離線儲存") + " · 重試";
      retry.onclick = () => {
        halt = false;
        extend();
      };
      tail.replaceChildren(retry);
    } finally {
      opening = false;
    }
  }
  function failure(s, e) {
    s.error = e;
    const msg = document.createElement("div"),
      title = document.createElement("span"),
      buttons = document.createElement("div"),
      retry = document.createElement("button"),
      fill = document.createElement("button");
    msg.className = "krMissing";
    title.textContent =
      "第 " +
      (s.i + 1) +
      " 頁 · " +
      (e.name === "EncodingError" ? "圖片無法解碼" : e.message);
    retry.textContent = "重試";
    retry.onclick = () => retryPage(s);
    fill.textContent = "補入本機圖片";
    fill.dataset.act = "fillPage" + s.i;
    fill.onclick = () => {
      at(s);
      sync();
    };
    buttons.append(retry, fill);
    msg.append(title, buttons);
    preserve(s, () => {
      s.box.className = "sheet failed";
      s.box.style.aspectRatio = "auto";
      s.box.replaceChildren(msg);
    });
  }
  function retryPage(s, file) {
    if (!s?.error) return;
    s.file = file;
    s.error = null;
    s.tried = false;
    s.box.style.aspectRatio = s.box.clientWidth + " / " + s.box.clientHeight;
    s.box.replaceChildren();
    s.box.className = "sheet pending";
    pending.add(s);
    pump();
  }
  async function fetchSlot(s) {
    const a = s.v.a;
    await s.v.ready;
    signal.throwIfAborted();
    const cached = s.file ? null : await imageAt(a.url, s.i);
    signal.throwIfAborted();
    if (!cached && !s.file && !navigator.onLine)
      throw Error("此頁尚未離線儲存");
    const blob = s.file || cached?.blob || (await readKrImage(a, s.i, signal));
    signal.throwIfAborted();
    const image = new Image();
    image.alt = "";
    image.draggable = false;
    const src = URL.createObjectURL(blob);
    try {
      image.src = src;
      await image.decode();
      signal.throwIfAborted();
      const width = image.naturalWidth,
        height = image.naturalHeight;
      if (!width || !height) throw Error("無法解碼圖片");
      if (!cached) {
        try {
          await putImage(a.url, s.i, { blob, width, height, local: !!s.file });
          a.stored.add(s.i);
        } catch {
          warn();
        }
      }
      signal.throwIfAborted();
      const local = !!s.file || cached?.local;
      s.file = null;
      s.loaded = true;
      s.src = src;
      // Offscreen images keep their page slot and blob URL. Native lazy
      // loading lets Chromium release the decoded bitmap under memory pressure.
      image.loading = "lazy";
      image.decoding = "async";
      a.paintStats.decoded.set(s.i, {
        bytes: blob.size,
        name: local
          ? "本機圖片"
          : { "image/webp": "WebP", "image/jpeg": "JPEG", "image/png": "PNG" }[
              blob.type
            ] || "圖片",
      });
      preserve(s, () => {
        s.box.style.aspectRatio = width + " / " + height;
        s.box.replaceChildren(image);
        s.box.className = "sheet";
      });
      if(alignOpening&&s===slots[startPage]){
        alignOpening=false;
        if(locate().slot===s&&s.box.offsetHeight<=innerHeight-topInset())at(s);
      }
      coverage(a);
      sync();
    } finally {
      if (!s.loaded) URL.revokeObjectURL(src);
    }
  }
  function start(s, bg) {
    active++;
    s.loading = true;
    if (bg) background = true;
    fetchSlot(s)
      .catch((e) => {
        if (!signal.aborted)
          failure(
            s,
            !navigator.onLine && !s.file ? Error("此頁尚未離線儲存") : e,
          );
      })
      .finally(() => {
        s.tried = true;
        s.loading = false;
        active--;
        if (bg) background = false;
        pump();
      });
  }
  function pump() {
    if (signal.aborted || document.hidden) return;
    const focus = locate().slot;
    const last = slots.at(-1);
    if (last.index - focus.index < 5 && !halt) void extend();
    // A stored page never queues behind the origin's Retry-After timer.
    for (const s of pending) {
      if (!s.v.a.stored.has(s.i)) continue;
      pending.delete(s);
      if (!s.loaded && !s.loading && !s.error) start(s, false);
    }
    while (active < 3 && pending.size) {
      const s = [...pending].sort(
        (a, b) =>
          Math.abs(a.index - focus.index) - Math.abs(b.index - focus.index),
      )[0];
      pending.delete(s);
      if (!s.loaded && !s.loading && !s.error) start(s, false);
    }
    if (!enabled() || background || active >= 3) return;
    if (volumes.at(-1) === focus.v) void extend();
    for (let i = focus.index; i < slots.length; i++) {
      const s = slots[i];
      if (!s.loaded && !s.loading && !s.tried && !s.error) {
        start(s, true);
        return;
      }
    }
    void extend();
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const s = slots[+e.target.dataset.index];
        if (e.isIntersecting) {
          pending.add(s);
        } else {
          pending.delete(s);
        }
      }
      pump();
    },
    { rootMargin: "1300px 0px 3000px" },
  );
  currentVolume = append(first);
  let alignOpening=!!resume?.ratio;
  for(const type of ["pointerdown","wheel","keydown"])document.addEventListener(type,()=>alignOpening=false,{once:true,signal,passive:true});
  const startPage = Math.min(
    first.panels.length - 1,
    Math.max(0, resume?.page || 0),
  );
  at(slots[startPage], resume?.ratio || 0);
  pending.add(slots[startPage]);
  pump();
  function wake(event) {
    if (event?.type === "scroll" && scrollY === correction) return;
    lastActivity = Date.now();
    if (!document.hidden) pump();
  }
  for (const ev of ["scroll", "pointerdown", "keydown", "visibilitychange"])
    document.addEventListener(ev, wake, { signal, passive: true });
  window.addEventListener(
    "online",
    () => {
      halt = false;
      for (const s of slots)
        if (s.error && s.error.message.includes("離線")) retryPage(s);
      wake();
    },
    { signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      for (const s of slots) if (s.src) URL.revokeObjectURL(s.src);
    },
    { once: true },
  );
  return {
    current: position,
    jump(i, r) {
      at(currentVolume.items[i], r);
      wake();
    },
    jumpChapter(url, i) {
      const v = volumes.find((x) => x.a.url === url);
      if (!v) return false;
      at(i===-1?v.items.at(-1):v.items[i] || v.items[0]);
      sync();
      wake();
      return true;
    },
    get count() {
      return currentVolume.items.length;
    },
    displayed: (i) => !!currentVolume.items[i]?.loaded,
    supplement: (i, files) => retryPage(currentVolume.items[i], files[0]),
    retry: (i) => retryPage(currentVolume.items[i]),
    resume: wake,
    isCorrection() {
      const yes = correction === scrollY;
      correction = null;
      return yes;
    },
    get storageFailed() {
      return failedStorage;
    },
  };
}
