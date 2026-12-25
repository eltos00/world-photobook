const topInset=()=>parseFloat(getComputedStyle(document.querySelector("main")).paddingTop)||0;
import { painter } from "./paint.js?recover=14";
import { load } from "./core.js?recover=14";

// Keep one flow box per page. Loading or discarding pixels never reorders the boxes.
export function mountStrip(
  main,
  panels,
  resume,
  signal,
  report,
  renderURL,
  leave,
  ready,
  compatibility,
) {
  const paint = renderURL
    ? painter(renderURL, signal, leave, compatibility)
    : null;
  const strip = document.createElement("div");
  strip.className = "stripReader";
  const slots = panels.map(({ src, ratio }, i) => {
    const box = document.createElement("div");
    box.className = "sheet pending";
    box.style.aspectRatio = ratio > 0 ? String(ratio) : "3 / 4";
    box.setAttribute("aria-label", "第 " + (i + 1) + " 頁");
    const img = new Image();
    img.alt = "";
    img.draggable = false;
    box.append(img);
    strip.append(box);
    return { box, img, src, i };
  });
  main.replaceChildren(strip);
  const count = slots.length,
    near = new Set(),
    pending = new Set();
  // Keep compressed, already validated pages only for the lifetime of this
  // chapter. Decoded DOM images and their object URLs still get evicted.
  const bili = !!compatibility?.initial;
  const paged = !!compatibility?.readPage;
  const recent = new Map();
  let bytes = 0,
    stopAt = count,
    priority = null;
  function cache(i, blob) {
    if ((!bili && !paged) || !blob.size || blob.size > 16000000) return;
    forget(i);
    bytes += blob.size;
    recent.set(i, blob);
    while (bytes > 16000000 || recent.size > 32)
      forget(recent.keys().next().value);
  }
  function forget(i) {
    bytes -= recent.get(i)?.size || 0;
    recent.delete(i);
  }
  function resumeFlow() {
    slots[stopAt]?.box.classList.remove("paused");
    stopAt = count;
  }
  let first = true;
  let active = 0,
    failed = 0;
  let endTarget = null;
  function current() {
    if (
      paged &&
      scrollY > 0 &&
      Math.abs(document.documentElement.scrollHeight - innerHeight - scrollY) <
        2
    )
      return { page: endTarget ?? count - 1, ratio: 0 };
    endTarget = null;
    let l = 0,
      r = Math.min(stopAt, count - 1);
    while (l < r) {
      const m = (l + r) >> 1;
      if (slots[m].box.getBoundingClientRect().bottom <= topInset()+1) l = m + 1;
      else r = m;
    }
    // Collapsing a failed page can move the preceding page partway down
    // the viewport. Retain its number when the reader reaches the end.
    if (
      stopAt > 0 &&
      stopAt < count &&
      slots[stopAt - 1].img.naturalWidth &&
      slots[stopAt - 1].box.getBoundingClientRect().top >= 0 &&
      slots[stopAt].box.getBoundingClientRect().top <= innerHeight - 32
    )
      return { page: stopAt - 1, ratio: 0 };
    const rect = slots[l].box.getBoundingClientRect();
    return { page: l, ratio: Math.max(0, (topInset()-rect.top) / rect.height) };
  }
  function jump(page, ratio = 0) {
    if (page > stopAt && page < count) resumeFlow();
    const el = slots[page]?.box;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    scrollTo(0, scrollY + rect.top - topInset() + rect.height * ratio);
    if (paged) endTarget = page;
  }
  function discard(slot) {
    if (slot.object) {
      slot.img.removeAttribute("src");
      URL.revokeObjectURL(slot.object);
      slot.object = null;
      slot.box.classList.add("pending");
    }
  }
  function retry(i) {
    const s = slots[i];
    if (!s?.failed) return;
    s.failed = false;
    report(--failed);
    if (paged)
      s.box.style.aspectRatio = s.box.clientWidth + " / " + s.box.clientHeight;
    s.box.replaceChildren(s.img);
    s.box.className = i === stopAt ? "sheet pending paused" : "sheet pending";
    priority = s;
    pending.add(s);
    pump();
  }
  function supplement(first, files) {
    if (
      (!bili && !paged) ||
      signal.aborted ||
      first < 0 ||
      first + files.length > count ||
      !slots[first]?.failed
    )
      return;
    for (const [offset, file] of files.entries()) {
      const index = first + offset,
        s = slots[index];
      if ((s.loading || s.object) && !s.failed) continue;
      panels[index].blob = file;
      forget(index);
      if (s.failed && index !== first) {
        s.failed = false;
        report(--failed);
        s.box.replaceChildren(s.img);
        s.box.className = "sheet pending";
      }
      if (near.has(s)) pending.add(s);
    }
    retry(first);
  }
  async function fetchPage(s) {
    active++;
    s.loading = true;
    const { box, img, i } = s;
    if (paged) s.request = new AbortController();
    try {
      const blob =
        recent.get(i) ||
        panels[i].blob ||
        (paged
          ? await compatibility.readPage(
              i,
              AbortSignal.any([signal, s.request.signal]),
            )
          : paint
            ? await paint(s.src, i, panels[i].needsPaint)
            : await load(s.src, true, signal));
      if (signal.aborted || (!bili && !paged && !near.has(s))) return;
      s.object = URL.createObjectURL(blob);
      img.src = s.object;
      await img.decode();
      if (signal.aborted) return;
      if (!panels[i].blob) cache(i, blob);
      if (!near.has(s)) return;
      if (i === stopAt) resumeFlow();
      if (first) {
        first = false;
        ready?.();
      }
      const before = current();
      box.style.aspectRatio = img.naturalWidth + " / " + img.naturalHeight;
      box.classList.remove("pending");
      if (i < before.page || (i === before.page && before.ratio > 0))
        jump(before.page, before.ratio);
      compatibility?.onDecoded?.(i, blob, !!panels[i].blob);
      compatibility?.onDisplayed?.();
    } catch (e) {
      if (signal.aborted || s.request?.signal.aborted) return;
      discard(s);
      forget(i);
      if ((bili || paged) && !near.has(s)) return;
      if (bili && i >= current().page && i <= stopAt) {
        resumeFlow();
        stopAt = i;
      }
      s.failed = true;
      report(++failed);
      box.className = i === stopAt ? "sheet failed paused" : "sheet failed";
      const retryButton = document.createElement("button");
      retryButton.dataset.act = "retry" + i;
      retryButton.textContent = "第 " + (i + 1) + " 頁無法載入 · 點按重試";
      retryButton.title = e.message;
      if (paint) {
        const msg = document.createElement("div"),
          error = document.createElement("span"),
          original = document.createElement("button");
        error.textContent = e.message;
        original.dataset.act = "original";
        original.textContent = "開啟原站";
        const info = document.createElement("button");
        info.dataset.act = "info";
        info.textContent = "相容模式診斷";
        if (bili) {
          const title = document.createElement("strong");
          title.textContent = "第 " + (i + 1) + " 頁暫時無法顯示";
          error.textContent =
            e.layer === "blank" ? "原站畫面空白，已暫停預讀。" : e.message;
          retryButton.textContent = "重試這一頁";
          const local = document.createElement("button");
          local.dataset.act = "fillPage" + i;
          local.textContent = "補入本機頁面";
          const controls = document.createElement("div");
          controls.append(retryButton, original, info, local);
          if (i + 1 < count && e.layer === "blank") {
            const next = document.createElement("button");
            next.dataset.act = "nextPage" + (i + 1);
            next.textContent = "保留缺頁，試讀第 " + (i + 2) + " 頁";
            controls.append(next);
          }
          msg.setAttribute("role", "status");
          msg.className = "readingStop";
          msg.append(title, error, controls);
        } else msg.append(error, retryButton, info, original);
        box.replaceChildren(msg);
        if (bili) compatibility?.onDisplayed?.();
      } else if (paged) {
        const row = document.createElement("div"),
          title = document.createElement("span"),
          actions = document.createElement("div"),
          local = document.createElement("button");
        row.className = "krMissing";
        row.setAttribute("role", "status");
        title.textContent =
          "第 " +
          (i + 1) +
          " 頁 · " +
          (e.name === "EncodingError" ? "圖片無法解碼" : e.message);
        local.dataset.act = "fillPage" + i;
        local.textContent = "補入本機圖片";
        retryButton.textContent = "重試";
        actions.append(retryButton, local);
        row.append(title, actions);
        const before = current();
        box.replaceChildren(row);
        box.style.aspectRatio = "auto";
        if (before.page > i) jump(before.page, before.ratio);
      } else box.replaceChildren(retryButton);
    } finally {
      active--;
      s.loading = false;
      if (s.request?.signal.aborted && near.has(s) && !s.object) pending.add(s);
      s.request = null;
      if (!near.has(s) || signal.aborted) discard(s);
      pump();
    }
  }
  function pump() {
    if (signal.aborted) return;
    // A cached page must never wait behind a slow network read.
    if (bili || paged)
      for (const s of pending) {
        if (s.i > stopAt || !recent.has(s.i)) continue;
        pending.delete(s);
        if (near.has(s) && !s.object && !s.loading && !s.failed) fetchPage(s);
      }
    while (active < (paint ? 1 : 4) && pending.size) {
      const at = current().page;
      const s =
        priority && pending.has(priority)
          ? priority
          : Array.from(pending).sort(
              (a, b) => Math.abs(a.i - at) - Math.abs(b.i - at),
            )[0];
      if (priority === s) priority = null;
      pending.delete(s);
      if (s.i > stopAt) continue;
      if (near.has(s) && !s.object && !s.loading && !s.failed) fetchPage(s);
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const s = slots[+e.target.dataset.index];
        if (e.isIntersecting) {
          near.add(s);
          pending.add(s);
        } else {
          near.delete(s);
          pending.delete(s);
          if (!s.loading) discard(s);
          else s.request?.abort();
        }
      }
      pump();
    },
    { rootMargin: paged ? "1200px 0px 4000px" : "2200px 0px" },
  );
  slots.forEach((s) => {
    s.box.dataset.index = s.i;
    observer.observe(s.box);
  });
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      recent.clear();
      pending.clear();
      slots.forEach(discard);
    },
    { once: true },
  );
  if (Number.isInteger(resume?.page))
    jump(resume.page, Number(resume.ratio) || 0);
  return {
    current,
    jump,
    retry,
    supplement,
    count,
    displayed: (i) =>
      !!slots[i]?.img.naturalWidth &&
      !slots[i].box.classList.contains("pending"),
  };
}
