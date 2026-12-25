import { queryBook } from "./catalog.js?recover=13";
import { fashionIntent } from "./fashion.js?recover=13";
import { save } from "./db.js?recover=13";
import { engines } from "./engines.js?recover=13";
const sources = {
  local: "僅本機",

};
function engineSelect(db) {
  const el = document.createElement("select");
  el.setAttribute("aria-label", "預設搜尋引擎");
  engines.forEach(([name], i) => el.add(new Option(name, String(i))));
  el.value = String(db.engine || 0);
  el.onchange = () => {
    db.engine = el.selectedIndex;
    save();
  };
  return el;
}
export function searchSettings(node, db) {
  const el = document.createElement("select");
  el.setAttribute("aria-label", "線上補全來源");
  Object.entries(sources).forEach(([key, name]) =>
    el.add(new Option(name, key)),
  );
  el.value = db.suggest || "local";
  el.onchange = () => {
    db.suggest = el.value;
    save();
  };
  const pick = engineSelect(db);
  const form = document.createElement("form");
  form.className = "engineTry";
  form.innerHTML =
    '<input type="search" aria-label="直接搜尋" placeholder="輸入搜尋詞" autocomplete="off" enterkeyhint="search" required><button class="primary">搜尋 ↗</button>';
  form.onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const q = form.querySelector("input").value.trim();
    if (q)
      window.open(
        defaultSearch(db).target + encodeURIComponent(q),
        "_blank",
        "noopener,noreferrer",
      );
  };
  node.append("預設搜尋引擎", pick, form, "線上補全來源", el);
}
function typo(a, b) {
  if (a.length < 4 || a.length > 40 || Math.abs(a.length - b.length) > 1)
    return false;
  if (a.length > b.length) [a, b] = [b, a];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.length !== b.length
    ? a.slice(i) === b.slice(i + 1)
    : a.slice(i + 1) === b.slice(i + 1) ||
        (a[i] === b[i + 1] &&
          a[i + 1] === b[i] &&
          a.slice(i + 2) === b.slice(i + 2));
}
export function defaultSearch(db) {
  const [name, , target] = engines[db.engine] || engines[0];
  return { name, target };
}
function queryIntent(q, db) {
  const parts = q.split(/\s+/),
    id =
      parts.length > 1
        ? engines.findIndex((e) =>
            e[1].split(" ").includes(parts[0].toLowerCase()),
          )
        : -1;
  const engine = engines[id] || engines[db.engine] || engines[0];
  const value = id >= 0 ? parts.slice(1).join(" ") : q;
  return {
    target: engine[2],
    engine: engine[0],
    search: value,
    prefix: id >= 0,
  };
}
const common = [
  ["Google", "www.google.com", "谷歌 谷歌搜尋"],
  ["Google 地圖", "maps.google.com", "maps 地圖"],
  ["Google 翻譯", "translate.google.com", "translate 翻譯"],
  ["YouTube", "www.youtube.com", "yt 油管"],
  ["Facebook", "www.facebook.com", "fb 臉書"],
  ["Instagram", "www.instagram.com", "ig"],
  ["Yahoo 奇摩", "tw.yahoo.com", "奇摩"],
  ["維基百科", "zh.wikipedia.org", "wiki 維基"],
  ["巴哈姆特", "www.gamer.com.tw", "巴哈"],
  ["Dcard", "www.dcard.tw", "狄卡"],
  ["PTT", "www.ptt.cc", "批踢踢"],
  ["GitHub", "github.com", "github"],
  ["Gmail", "mail.google.com", "信箱"],
  ["Bing", "www.bing.com", "必應"],
  ["DuckDuckGo", "duckduckgo.com", "ddg"],
  ["Reddit", "www.reddit.com", "reddit"],
  ["Brave 搜尋", "search.brave.com", "brave"],
  ["Netflix", "www.netflix.com", "網飛"],
  ["TikTok", "www.tiktok.com", "抖音"],
  ["蝦皮購物", "shopee.tw", "蝦皮 shopee"],
  ["momo購物網", "www.momoshop.com.tw", "momo"],
  ["小紅書", "www.xiaohongshu.com", "小紅書"],
  ["日本亞馬遜", "www.amazon.co.jp", "amazon 亞馬遜"],
  ["博客來", "www.books.com.tw", "博客來"],
  ["X", "x.com", "twitter 推特"],
  ["WEBTOON", "www.webtoons.com", "漫畫"],
  ["小說家になろう", "syosetu.com", "小說"],
  ["Project Gutenberg", "www.gutenberg.org", "電子書"],
].map(([title, domain, aliases]) => ({
  title,
  url: "https://" + domain + "/",
  aliases,
}));
const norm = (s) =>
  s
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?/, "");
const typedURL = (s) =>
  /^(https?:\/\/|[^\s/]+\.[^\s/]{2,}(?:[/?#]|$))/i.test(s);
function suggest(q, db, shortcuts) {
  const key = norm(q);
  if (!key || q.includes("@")) return [];
  const list = new Map();
  for (const [items, source] of [
    [common, "常用網站"],
    [db.marks, "收藏"],
    [shortcuts(), "捷徑"],
    [db.history, "紀錄"],
  ]) {
    for (const [index, item] of items.entries()) {
      let u;
      try {
        u = new URL(item.url);
      } catch {
        continue;
      }
      if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
        continue;
      const title = norm(item.title || ""),
        host = norm(u.hostname),
        path = norm(u.href);
      const aliases = item.aliases?.split(" ") || [];
      const score =
        key === host ||
        key === host.split(".")[0] ||
        key === title ||
        aliases.includes(key)
          ? 100
          : host.startsWith(key) || path.startsWith(key)
            ? 80
            : title.startsWith(key) || aliases.some((a) => a.startsWith(key))
              ? 70
              : title.includes(key) || host.includes(key) || path.includes(key)
                ? 38
                : key
                      .split(/\s+/)
                      .every((w) => (title + " " + path).includes(w))
                  ? 35
                  : typo(key, title) || typo(key, host.split(".")[0])
                    ? 55
                    : 0;
      if (!score) continue;
      const weight =
        score +
        (source === "收藏" ? 5 : source === "紀錄" ? 3 : 0) -
        index / 1000;
      if ((list.get(u.href)?.weight || 0) < weight)
        list.set(u.href, {
          ...item,
          url: u.href,
          weight,
          source: score === 55 ? "相似拼字" : source,
        });
    }
  }
  return [...list.values()].sort((a, b) => b.weight - a.weight).slice(0, 5);
}
export function autocomplete({ go, db, shortcuts, explore }) {
  const list = document.createElement("div");
  list.id = "suggestions";
  list.hidden = true;
  list.setAttribute("role", "listbox");
  document.body.append(list);
  let field,
    choices = [],
    active = 0,
    wait,
    remote;
  function hide() {
    clearTimeout(wait);
    remote?.abort();
    field?.setAttribute("aria-expanded", "false");
    field?.removeAttribute("aria-activedescendant");
    list.hidden = true;
    field = null;
    choices = [];
  }
  function place() {
    if (!field) return;
    if (!field.isConnected) return hide();
    const r = field.form.getBoundingClientRect();
    const vv = window.visualViewport,
      top = vv?.offsetTop || 0,
      bottom = top + (vv?.height || innerHeight);
    const w = Math.min(innerWidth - 24, Math.max(340, r.width));
    const above = bottom - r.bottom < 140 && r.top - top > bottom - r.bottom;
    list.style.width = w + "px";
    list.style.left =
      Math.max(12, Math.min(r.left, innerWidth - w - 12)) + "px";
    list.style.maxHeight =
      Math.min(
        340,
        Math.max(64, (above ? r.top - top : bottom - r.bottom) - 16),
      ) + "px";
    list.style.top =
      (above ? r.top - list.offsetHeight - 6 : r.bottom + 6) + "px";
  }
  function highlight() {
    Array.from(list.querySelectorAll("[role=option]")).forEach((n, i) =>
      n.setAttribute("aria-selected", i === active),
    );
    const selected = list.querySelectorAll("[role=option]")[active];
    if (selected) field.setAttribute("aria-activedescendant", selected.id);
    else field.removeAttribute("aria-activedescendant");
  }
  function commit(item) {
    const input = field;
    hide();
    input?.blur();
    if (item.explore) return explore(item.explore, item.preset);
    if (item.search) {
      window.open(
        item.target + encodeURIComponent(item.search),
        "_blank",
        "noopener,noreferrer",
      );
    } else go(item.url);
  }
  function update(input) {
    hide();
    const q = input.value.trim();
    if (!q || q.includes("@") || q.length > 300) return;
    const intent = queryIntent(q, db);
    const typed = typedURL(q) || q.includes("://");
    const book = typed ? null : queryBook(q),
      fashion = typed ? null : fashionIntent(q);
    choices = intent.prefix ? [] : suggest(q, db, shortcuts).slice(0, 4);
    if (!typed && !intent.prefix) {
      if (book)
        choices.unshift({
          title: "探索寫真集 · 圖片搜尋",
          source: "圖片搜尋",
          explore: "catalog",
          preset: book,
        });
      if (fashion && !book)
        choices.unshift({
          title:
            "探索" +
            fashion.topic +
            " · " +
            ["款式新品", "品牌代言", "形象大片"][fashion.mode],
          source: "品牌與穿搭",
          explore: "fashion",
          preset: fashion,
        });
    }
    if (!typed)
      choices.push({
        ...intent,
        title: "使用 " + intent.engine + " 搜尋「" + intent.search + "」",
        source: "另開分頁",
      });
    if (!choices.length) return;
    field = input;
    active = typed ? -1 : 0;
    field.setAttribute("role", "combobox");
    field.setAttribute("aria-autocomplete", "list");
    field.setAttribute("aria-expanded", "true");
    field.setAttribute("aria-controls", list.id);
    list.replaceChildren();
    const header = document.createElement("div");
    header.className = "suggestHead";
    const select = engineSelect(db);
    const caption = document.createElement("span");
    caption.textContent = "本機建議";
    header.append(caption, select);
    select.addEventListener("change", () => {
      input.focus();
      update(input);
    });
    list.append(header);
    function option(item, i) {
      const n = document.createElement("button");
      n.type = "button";
      n.id = "suggest-" + i;
      n.setAttribute("role", "option");
      const badge = document.createElement("b"),
        label = document.createElement("span"),
        source = document.createElement("small");
      badge.textContent = item.search
        ? "↗"
        : item.title.slice(0, 1).toUpperCase();
      label.textContent = item.title;
      if (item.url) {
        const u = document.createElement("small");
        u.textContent = item.url.replace(/^https?:\/\//, "");
        label.append(u);
      }
      source.textContent = item.source;
      n.append(badge, label, source);
      n.onmousedown = (e) => e.preventDefault();
      n.onclick = (e) => {
        e.stopPropagation();
        commit(item);
      };
      list.append(n);
    }
    choices.forEach(option);
    if (
      !typed &&
      Object.hasOwn(sources, db.suggest) &&
      db.suggest !== "local" &&
      /^[\p{L}\p{N} \-]{2,60}$/u.test(intent.search) &&
      /[\p{L}]/u.test(intent.search)
    ) {
      const source = db.suggest,
        controller = (remote = new AbortController());
      caption.textContent = "取得線上建議中…";
      wait = setTimeout(async () => {
        try {
          const result = await fetch("/suggest", {
            method: "POST",
            headers: { "X-Reader": "1", "Content-Type": "application/json" },
            body: JSON.stringify({ source, q: intent.search }),
            signal: controller.signal,
          });
          const data = await result.json();
          if (controller.signal.aborted) return;
          if (!result.ok) throw Error();
          caption.textContent = "本機及 " + sources[source] + " 建議";
          for (const value of data) {
            if (value.toLowerCase() === intent.search.toLowerCase()) continue;
            const item = {
              ...intent,
              title: value,
              search: value,
              source: sources[source],
            };
            option(item, choices.length);
            choices.push(item);
          }
          highlight();
          place();
        } catch {
          if (!controller.signal.aborted)
            caption.textContent = "線上暫無回應 · 僅本機";
        }
      }, 450);
    }
    list.hidden = false;
    list.scrollTop = 0;
    highlight();
    place();
  }
  document.addEventListener("input", (e) => {
    if (e.target.matches("#hero input,#address input") && !e.isComposing)
      update(e.target);
  });
  document.addEventListener("compositionend", (e) => {
    if (e.target.matches("#hero input,#address input")) update(e.target);
  });
  document.addEventListener("keydown", (e) => {
    if (field !== e.target || e.isComposing) return;
    if (e.key === "Escape") return hide();
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      active =
        (active + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
        choices.length;
      highlight();
      list
        .querySelectorAll("[role=option]")
        [active].scrollIntoView({ block: "nearest" });
    } else if (e.key === "Tab" && active >= 0 && choices[active].url) {
      e.preventDefault();
      field.value = choices[active].url;
      hide();
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (field && !list.contains(e.target) && !field.form.contains(e.target))
      hide();
  });
  for (const host of [window, window.visualViewport].filter(Boolean)) {
    host.addEventListener("resize", place);
    host.addEventListener("scroll", place);
  }
  return {
    hide,
    submit(input) {
      const text = input.value.trim();
      if (!text) return;
      if (field === input && active >= 0) return commit(choices[active]);
      if (!typedURL(text) && !text.includes("@") && !text.includes("://")) {
        update(input);
        if (choices[0]) return commit(choices[0]);
        return;
      }
      hide();
      input.blur();
      go(text);
    },
  };
}
