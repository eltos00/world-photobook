import {tw as twCards} from "./pages-index.js?recover=12";
import { photoZoom } from "./zoom.js?recover=12";
import { images, imageKeys } from "./engines.js?recover=12";
import { describe, compare } from "./photo-similarity.js?recover=12";
const $ = (s) => document.querySelector(s);
const stream = $("#stream"),
  tail = $("#tail"),
  more = $("#more"),
  state = $("#state");
const gallery = "https://tjswim.com/en-ae/pages/lookbook";
import {portableSource,markup} from "./feed.js?recover=12";
const portable = ["jp","tw"].includes(new URLSearchParams(location.search).get("wall"))?null:portableSource(markup);
const requested = new URLSearchParams(location.search).get("wall");
const region =
  !portable && ["jp", "tw"].includes(requested) ? requested : "global";
const asia = region !== "global";
const sourceName = {
  jp: "WEAR · 日本日常穿搭",
  tw: "台灣泳裝穿搭",
  global: "TJ SWIM · 國際 IG 泳裝",
}[region];

$(`[data-wall="${region}"]`).setAttribute("aria-current", "page");
$("#wallNote").textContent = sourceName + " · 近期優先";
if (asia)
  $("#sourceInfo").textContent =
    sourceName + "，依公開頁面或文章日期排序。地區代表內容來源。";

const filter=new URLSearchParams(location.search).get("topic");
 const topic=region==="tw"&&["比基尼","海邊"].includes(filter)?filter:"";
 const yearOnly=region==="tw"&&new URLSearchParams(location.search).get("range")!=="all";
if(region==="tw"){
 const range=document.createElement("a");
 range.href=yearOnly?"?wall=tw&range=all":"?wall=tw";
 if(topic)range.href+="&topic="+encodeURIComponent(topic);
 const topics=document.createElement("nav");topics.className="twTopics";
 for(const label of ["全部","比基尼","海邊"]){
  const a=document.createElement("a");
  a.textContent=label;
  a.href="?wall=tw"+(yearOnly?"":"&range=all")+(label==="全部"?"":"&topic="+encodeURIComponent(label));
  if((topic||"全部")===label)a.setAttribute("aria-current","page");
  topics.append(a);
 }
 $("#wallNote").after(topics);
 range.textContent=yearOnly?"全部年份":"只看近一年";
 $("#wallNote").textContent=(yearOnly?"近一年":"全部年份")+" · 按報導日期排序　";
 $("#wallNote").append(range);
}
function withinYear(card){
 const now=new Date(),lo=new Date(now);
 lo.setFullYear(now.getFullYear()-1);lo.setHours(0,0,0,0);
 const stamp=timestamp(card);
 return stamp>=lo.getTime()&&stamp<=now.getTime();
}
let queue=null;
const timestamp = (card) => Date.parse(card.day) || 0;
const historyKey = "pb-community-seen-1";
const prefKey = "pb-community-remember";
let historyItems = [],
  seen = new Set(),
  recent = [],
  count = 0,
  skips = 0,
  failed = 0,
  session = null,
  busy = false,
  ended = false,
  paused = false;
let observer,
  stop,
  serial = 0,
  watching = false;
function storageError() {
  $("#historyHint").textContent =
    "此瀏覽器暫時無法儲存，這次閱讀仍會排除重複。";
}
try {
  $("#remember").checked = localStorage.getItem(prefKey) !== "off";
  if ($("#remember").checked) {
    const items = JSON.parse(localStorage.getItem(historyKey) || "[]");
    if (Array.isArray(items))
      historyItems = items
        .filter(
          (x) => Array.isArray(x) && x.every((k) => typeof k === "string"),
        )
        .slice(-2000);
    seen = new Set(historyItems.flat());
  }
} catch {
  storageError();
}
function save() {
  try {
    localStorage.setItem(prefKey, $("#remember").checked ? "on" : "off");
    if ($("#remember").checked)
      localStorage.setItem(historyKey, JSON.stringify(historyItems));
    else localStorage.removeItem(historyKey);
  } catch {
    storageError();
  }
}
function remember(keys) {
  keys.forEach((k) => seen.add(k));
  historyItems.push(keys);
  if (historyItems.length > 2000) historyItems.shift();
  save();
}
const currentKeys = new Set();
function clearRecords() {
  historyItems = [];
  seen = new Set(currentKeys);
  save();
  $("#note").textContent = "已清除。畫面上的圖片仍會保留到離開。";
  if (!count && ended) {
    more.hidden = false;
    more.textContent = "從頭載入";
    more.onclick = restart;
  }
}
$("#clear").onclick = clearRecords;
$("#remember").onchange = () => {
  if (!$("#remember").checked) clearRecords();
  else save();
};
$("#wide").onchange = () =>
  document.body.classList.toggle("compact", !$("#wide").checked);
$("#info").onclick = () => $("dialog").showModal();
$("#done").onclick = () => $("dialog").close();
function valid(card) {
  try {
    const u = new URL(card.src);
    if(region==="tw" && card.id.startsWith("tw:")){
       if(twCards.some(x=>x.publisher&&x.src===card.src&&x.reference===card.reference))return true;const pairs={"https://hips.hearstapps.com":"https://www.cosmopolitan.com","https://woman-asset.tvbs.com.tw":"https://woman.tvbs.com.tw","https://findnewstoday.net":"https://findnewstoday.net"};
       if(Object.hasOwn(pairs,u.origin))return !u.username&&!u.password&&pairs[u.origin]===new URL(card.reference).origin;
     }
     if (asia)
      return (
        card.id.startsWith(region + ":") &&
        u.protocol === "https:" &&
        (region === "jp"
          ? u.hostname === "images.wear2.jp" &&
            new URL(card.reference).origin === "https://wear.jp"
          : ["static.popdaily.com.tw", "www.popdaily.com.tw"].includes(
              u.hostname,
            ) &&
            new URL(card.reference).origin === "https://www.popdaily.com.tw")
      );
    return (
      /^\d{5,}$/.test(card.id) &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /(^|\.)cdninstagram\.com$/.test(u.hostname) &&
      (!card.post ||
        /^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/?$/.test(card.post))
    );
  } catch {
    return false;
  }
}
function close() {
  serial++;
  stop?.abort();
  observer?.disconnect();
  if (session)
    fetch("/community", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Reader": "1" },
      body: JSON.stringify({ session, close: true }),
      keepalive: true,
    }).catch(() => {});
  session = null;
  portable?.close();
  busy = false;
}
async function read(signal) {
  if (asia) {
    if (!queue) {
      const { asiaCards } = await import("./asia-feed.js?recover=12");
      const cards = await asiaCards(region, signal);
      signal.throwIfAborted();
      queue = (yearOnly?cards.filter(withinYear):cards).filter(c=>!topic||c.topic?.includes(topic)).sort((a, b) => timestamp(b) - timestamp(a));
    }
    return { cards: queue.splice(0, 6), end: !queue.length };
  }
  if (portable) return portable.next();
  const r = await fetch("/community", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Reader": "1" },
    body: JSON.stringify({ session }),
    signal,
  });
  if (
    r.redirected ||
    !r.headers.get("content-type")?.includes("application/json")
  )
    throw Error("私人預覽連線已中斷，請重新開啟。");
  const data = await r.json();
  if (!r.ok) {
    session = null;
    throw Error(data.error || "公開圖卡載入失敗");
  }
  session = data.session;
  return data;
}
function identifiers(card) {
  const path = new URL(card.src).pathname.split("/").at(-1);
  return [
    "id:" + card.id,
    card.post && "post:" + card.post.split("/").filter(Boolean).at(-1),
    path.length > 12 && "file:" + path,
  ].filter(Boolean);
}
async function decode(card, signal) {
  if (!valid(card)) return null;
  if (identifiers(card).some((k) => (region==="tw"?currentKeys:seen).has(k))) return { duplicate: true };
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.decoding = "async";
  img.alt = card.publisher?card.publisher+" · "+card.topic:sourceName;
  img.loading = "eager";
  const timeout = AbortSignal.timeout(19000);
  let blob;
  const url = card.src;
  if (asia) {
    img.src=url;
    await img.decode();
    signal.throwIfAborted();
    img.width=img.naturalWidth; img.height=img.naturalHeight;
    return {card,img,sig:null};
  }
  if (true) {
    const resp = await fetch(url, {
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, timeout]),
    });
    if (!resp.ok) throw Error("公開圖片已失效");
    blob = await resp.blob();
  } else {
    const r = await fetch("/read", {
      method: "POST",
      headers: { "X-Reader": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ url, image: true }),
      signal: AbortSignal.any([signal, timeout]),
    });
    if (!r.ok) throw Error("圖片暫時無法載入");
    blob = await r.blob();
  }
  if (!/^image\/(jpeg|png|webp|avif)/.test(blob.type) || blob.size > 12000000)
    return null;
  const object = URL.createObjectURL(blob);
  try {
    img.src = object;
    await img.decode();
    if (Math.min(img.naturalWidth, img.naturalHeight) < 120 || signal.aborted)
      return null;
    img.width = img.naturalWidth;
    img.height = img.naturalHeight;
    return { card, img, sig: describe(img) };
  } finally {
    URL.revokeObjectURL(object);
  }
}
function append(item) {
  if (!item) {
    failed++;
    return;
  }
  if (item.duplicate) {
    skips++;
    return;
  }
  const { card, img, sig } = item;
  const keys = identifiers(card);
  // A compact rendering fingerprint survives URL changes without storing photos.
  if(sig) keys.push(
    "v:" +
      Array.from(sig[0].values.slice(0, 100), (v) =>
        Math.round(v * 36).toString(36),
      ).join("."),
  );
  const matching = keys.find((k) => (region==="tw"?currentKeys:seen).has(k));
  const near = !sig || matching
    ? null
    : recent.find(({ sig: other }) => compare(other, sig) > 0.885);
  if (matching || near) {
    const aliases = matching
      ? historyItems.find((a) => a.includes(matching))
      : near.keys;
    if (aliases && aliases.length < 24) {
      let changed = false;
      for (const key of keys)
        if (!seen.has(key)) {
          aliases.push(key);
          seen.add(key);
          if (aliases.some((k) => currentKeys.has(k))) currentKeys.add(key);
          changed = true;
        }
      if (changed) save();
    }
    skips++;
    return;
  }
  if(sig) recent.push({ sig, keys });
  if (recent.length > 80) recent.shift();
  keys.forEach((k) => currentKeys.add(k));
  if(region!=="tw")remember(keys);
  const box = document.createElement("figure");
  box.style.setProperty("--ratio", img.naturalWidth + "/" + img.naturalHeight);
  const caption = document.createElement("figcaption");
  const text = document.createElement("span");
  text.textContent = sourceName + " · " + ++count;
  const link = document.createElement("a");
  link.href = card.reference || card.post || gallery;
  link.textContent = card.post ? "IG 原貼文" : "來源頁";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  caption.append(text, link);
  caption.hidden = true;
  img.onclick = () => {
    if (img.closest(".wallViewer")) return;
    const viewer = document.createElement("dialog");
    viewer.className = "wallViewer";
    viewer.innerHTML =
      '<div class="wallStage"></div><nav><button aria-label="關閉圖片">關閉</button><button class="scale"></button></nav>';
    document.body.append(viewer);
    const stage = viewer.querySelector(".wallStage");
    stage.append(img);
    viewer.querySelector("nav").append(link.cloneNode(true));
    viewer.querySelector("button").onclick = () => viewer.close();
    viewer.onclose = () => {
      img.removeAttribute("style");
      box.prepend(img);
      viewer.remove();
      img.focus({ preventScroll: true });
    };
    viewer.showModal();
    photoZoom(stage, img, viewer.querySelector(".scale"));
  };
  img.tabIndex = 0;
  img.setAttribute("role", "button");
  img.setAttribute("aria-label", "第 " + count + " 張，放大圖片");
  img.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      img.click();
    }
  };
  box.append(img, caption);
  const stamp = timestamp(card);
  box.dataset.stamp = stamp;
  if (stamp) {
    const date = document.createElement("time");
    date.dateTime = new Date(stamp).toISOString();
    date.textContent =
      card.day.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ||
      new Date(stamp).toLocaleDateString("zh-TW");
    if(region==="tw")date.textContent+=" · "+(card.publisher||{"www.cosmopolitan.com":"COSMO Taiwan","woman.tvbs.com.tw":"女人我最大","findnewstoday.net":"找新聞"}[new URL(card.reference).hostname]||"PopDaily");
    box.append(date);
  }
  const older = [...stream.children].find(
    (n) => Number(n.dataset.stamp) < stamp,
  );
  stream.insertBefore(box, older || null);
  $("#amount").textContent = count + " 張";
}
function nearEnd() {
  return tail.getBoundingClientRect().top < innerHeight + innerHeight * 0.9;
}
async function next() {
  if (busy || ended || paused || document.hidden) return;
  busy = true;
  more.hidden = true;
  $("#spinner").hidden = false;
  const run = serial;
  let passes = 0;
  try {
    do {
      state.textContent = count
        ? "正在載入下一批…"
        : "正在讀取 " + sourceName + "…";
      const start = count;
      const { cards, end } = await read(stop.signal);
      if (run !== serial) return;
      cards.sort((a, b) => timestamp(b) - timestamp(a));
      const ids = new Set();
      const distinct = cards.filter((card) => {
        if (!valid(card)) {
          failed++;
          return false;
        }
        if (ids.has(card.id)) {
          skips++;
          return false;
        }
        ids.add(card.id);
        return true;
      });
      for (let i = 0; i < distinct.length; i += 3) {
        const chunk = await Promise.all(
          distinct
            .slice(i, i + 3)
            .map((card) => decode(card, stop.signal).catch(() => null)),
        );
        if (run !== serial) return;
        chunk.forEach(append);
      }
      ended = !!end;
      if (ended || count > start) break;
    } while (++passes < 8 && !document.hidden);
    if (ended) {
      portable?.close();
      state.textContent =
        (count
          ? "已到公開來源末端，共 " + count + " 張。"
          : "目前沒有新的可用圖片。") +
        (skips ? " 已略過 " + skips + " 張重複或看過的圖片。" : "") +
        (failed ? " " + failed + " 張無法顯示。" : "");
      more.textContent = "檢查新貼文";
      more.onclick = restart;
      more.hidden = false;
    } else {
      state.textContent = "繼續下滑載入更多";
      more.textContent = "載入更多";
      more.onclick = () => {
        paused = false;
        next();
      };
      more.hidden = false;
      if (passes >= 8) {
        paused = true;
        state.textContent = "這幾批沒有可顯示的新圖片，已暫停。";
      }
    }
  } catch (e) {
    if (run !== serial) return;
    paused = true;
    state.textContent = e.message;
    if(portable){
      const link=document.createElement("a");link.href="?wall=tw";link.textContent="改看近一年台灣穿搭";link.style.display="block";state.append(link);
    }
    more.textContent = "重試";
    more.hidden = false;
    more.onclick = restart;
  } finally {
    if (run === serial) {
      busy = false;
      $("#spinner").hidden = true;
      if (!ended && !paused)
        requestAnimationFrame(() => {
          if (nearEnd()) next();
        });
    }
  }
}
function restart() {
  close();
  if (!queue?.length) queue = null;
  stop = new AbortController();
  watching = true;
  ended = false;
  paused = false;
  $("#intro").hidden = true;
  $("#igQuery").hidden = true;
  tail.hidden = false;
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) next();
    },
    { rootMargin: "0px 0px 85% 0px" },
  );
  observer.observe(tail);
  next();
}
$("#start").onclick = restart;
let last = 0;
addEventListener(
  "scroll",
  () => {
    if (watching && nearEnd()) next();
    if (Math.abs(scrollY - last) > 8) {
      document.body.classList.toggle("down", scrollY > 120 && scrollY > last);
      last = scrollY;
    }
  },
  { passive: true },
);
addEventListener("pagehide", close);
addEventListener("pageshow", (e) => {
  if (e.persisted && watching && !ended) restart();
});
document.addEventListener("visibilitychange", () => {
  if (watching && !document.hidden && nearEnd()) next();
});
restart();

const igForm = $("#igQuery"),
  igInput = igForm.querySelector("input"),
  igEngine = igForm.querySelector('[aria-label="搜尋引擎"]');
for (const region of "台灣 日本 韓國 香港 中國 美國 法國 義大利 英格蘭 德國 泰國 澳洲".split(
  " ",
))
  $("#igRegion").add(new Option(region, region));
for (let year = new Date().getFullYear(); year >= 1900; year--)
  $("#igYear").add(new Option(year + " 年", year));
const destinations = {
  ...images,
};
for (const [id, [label]] of Object.entries(destinations))
  igEngine.add(new Option(label, id));
try {
  const pref =
    imageKeys[JSON.parse(localStorage.getItem("private-v1") || "{}").engine];
  igEngine.value = pref === "brave" ? "braveWeb" : pref || "google";
} catch {}
if (asia) $("#igRegion").value = region === "jp" ? "日本" : "台灣";
if (region === "jp") $("#igTopic").value = "日常穿搭";
$("#find").onclick = () => {
  if (igForm.hidden || igForm.getBoundingClientRect().bottom < 0 || !watching) {
    igForm.hidden = false;
    scrollTo(0, 0);
    igInput.focus();
  } else igForm.hidden = true;
};
igForm.onsubmit = (e) => {
  e.preventDefault();
  const term = igInput.value.trim();
  const q = [
    term,
    $("#igRegion").value,
    $("#igYear").value,
    term.includes($("#igTopic").value) ? "" : $("#igTopic").value,
    "site:instagram.com",
  ]
    .filter(Boolean)
    .join(" ");
  window.open(
    destinations[igEngine.value][1] + encodeURIComponent(q),
    "_blank",
    "noopener,noreferrer",
  );
};
