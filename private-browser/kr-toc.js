import { krDirectory } from "./kr.js?recover=15";
import { db, save } from "./db.js?recover=15";

// Entries belong to one work and refer to a chapter URL and a zero-based page.
export function krContents({
  a,
  strip,
  popup,
  esc,
  jump,
  signal,
  storeDirectory,
}) {
  const book = a.kr.book;
  const marks = ((db.contents ??= {})[book] ??= []);
  const current = strip.current().page;
  const count = strip.count;
  popup(
    "閱讀目錄",
    `<div class="krToc">
    <div class="krSummary"><b>${esc(a.title)}</b><small>第 ${current + 1} / ${count} 頁</small></div>
    <nav><button data-tab="chapters">全部章節</button><button data-tab="pages">本卷頁碼</button><button data-tab="mine">我的目錄</button></nav>
    <div class="krBody"></div></div>`,
  );
  const root = document.querySelector(".krToc"),
    body = root.querySelector(".krBody");
  let tab,
    query = "",
    reverse = false;
  const button = (act, label, cls = "") =>
    `<button type="button" class="${cls}" data-kr="${act}">${esc(label)}</button>`;
  function chapters() {
    const list = root.querySelector(".krList");
    if (!list) return;
    const rows = a.chapters.length
      ? a.chapters
      : [{ url: a.kr.chapter, label: a.kr.label }];
    const filtered = rows.filter((row) =>
      row.label.toLowerCase().includes(query.toLowerCase()),
    );
    if (reverse) filtered.reverse();
    root.querySelector(".krCount").textContent =
      a.kr.error ||
      a.chapters.length +
        " / " +
        (a.kr.total || "…") +
        " 章" +
        (a.kr.loading ? " · 讀取中" : "");
    list.innerHTML =
      filtered
        .map((row) => {
          const active = row.url === a.kr.chapter,
            page = active ? current : db.progress[row.url]?.page;
          return `<button class="${active ? "on" : ""}" data-chapter="${esc(row.url)}"><b>${esc(row.label)}</b><small>${active ? "目前 · " : ""}${Number.isInteger(page) ? "第 " + (page + 1) + " 頁" : esc(row.access)}</small></button>`;
        })
        .join("") || "<p>沒有符合的章節</p>";
    if (!query && !list.scrollTop) {
      const el = list.querySelector(".on");
      if (el) list.scrollTop = Math.max(0, el.offsetTop - 65);
    }
  }
  function loadList() {
    if (a.kr.loaded || a.kr.loading) return;
    a.kr.error = "";
    a.kr.loading = true;
    krDirectory(a, signal, (items, total) => {
      a.chapters.splice(0, a.chapters.length, ...items);
      a.kr.total = total || items.length;
      a.kr.refresh?.();
    })
      .then(() => {
        a.kr.loaded = a.chapters.length >= a.kr.total;
        if (a.kr.loaded) storeDirectory(a.chapters.slice());
        else a.kr.error = "已載入 " + a.chapters.length + " 章，重開目錄可重試";
      })
      .catch(() => {
        a.kr.error = "目錄未完整載入，重開可重試";
      })
      .finally(() => {
        a.kr.loading = false;
        a.kr.refresh?.();
      });
  }
  function display(name) {
    tab = name;
    root.querySelectorAll("nav button").forEach((x) => {
      x.classList.toggle("on", x.dataset.tab === tab);
      x.setAttribute("aria-pressed", String(x.dataset.tab === tab));
    });
    if (tab === "chapters") {
      body.innerHTML = `<div class="krRow"><input type="search" placeholder="搜尋卷數或章名" aria-label="搜尋章節" value="${esc(query)}">${button("order", reverse ? "倒序" : "正序")}</div><small class="krCount"></small><div class="krList"></div>`;
      body.querySelector("input").oninput = (e) => {
        query = e.target.value.trim();
        chapters();
      };
      a.kr.refresh = chapters;
      loadList();
      chapters();
    } else if (tab === "pages") {
      body.innerHTML = `<div class="krRow"><small>綠點代表已存至本機</small>${button("add", "＋ 加入目前頁")}</div><div class="krGrid">${a.panels.map((_, i) => button("p" + i, i + 1, (i === current ? "on" : marks.some((m) => m.url === a.kr.chapter && m.page === i) ? "flag" : "") + (a.stored?.has(i) ? " saved" : ""))).join("")}</div>`;
      const grid = body.querySelector(".krGrid");
      grid.scrollTop = Math.max(0, grid.querySelector(".on").offsetTop - 60);
    } else {
      body.innerHTML = `<div class="krRow"><small>只存於這台裝置</small>${button("add", "＋ 新增目錄項目")}</div><div class="krMarks">${marks.map((m, i) => `<div class="krItem"><button data-kr="jump${i}"><b>${esc(m.name)}</b><small>${esc(m.label)} · 第 ${m.page + 1} 頁</small></button>${button("edit" + i, "編輯")}</div>`).join("") || "<p>可用自訂名稱標記任一頁，從其他卷也能跳回來。</p>"}</div>`;
    }
  }
  function edit(i) {
    const entry = marks[i] || {
      name: "",
      page: current,
      url: a.kr.chapter,
      label: a.kr.label,
      count,
    };
    body.innerHTML = `<div class="krEdit"><b>${esc(entry.label)}</b><label>名稱<input maxlength="60" id="krName" placeholder="例如　初次交手" value="${esc(entry.name)}"></label><label>頁碼（1–${entry.count}）<input required id="krNumber" type="number" inputmode="numeric" min="1" max="${entry.count}" value="${entry.page + 1}"></label><div class="krRow">${i >= 0 ? button("remove", "刪除", "krDelete") + (i > 0 ? button("up", "上移") : "") + (i < marks.length - 1 ? button("down", "下移") : "") : ""}${button("cancel", "取消")}${button("save", "儲存", "primary")}</div></div>`;
    const form = body.querySelector(".krEdit"),
      label = form.querySelector("#krName"),
      num = form.querySelector("#krNumber");
    function commit() {
      if (!num.reportValidity()) return;
      const data = {
        ...entry,
        page: num.valueAsNumber - 1,
        name: label.value.trim() || entry.label + " · 第 " + num.value + " 頁",
      };
      if (i < 0) marks.push(data);
      else marks[i] = data;
      save();
      display("mine");
    }
    form.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing && e.target.matches("input")) {
        e.preventDefault();
        commit();
      }
    };
    form.onclick = (e) => {
      const k = e.target.closest("button")?.dataset.kr;
      if (!k) return;
      e.stopPropagation();
      if (k === "save") return commit();
      if (k === "remove") marks.splice(i, 1);
      if (k === "up" || k === "down") {
        const j = i + (k === "up" ? -1 : 1);
        [marks[i], marks[j]] = [marks[j], marks[i]];
      }
      save();
      display("mine");
    };
  }
  root.onclick = (e) => {
    const target = e.target.closest("button");
    if (!target) return;
    const { tab: next, kr: k, chapter } = target.dataset;
    if (next) return display(next);
    if (chapter)
      return jump(chapter, chapter === a.kr.chapter ? current : null);
    if (k === "order") {
      reverse = !reverse;
      return display("chapters");
    }
    if (k === "add") return edit(-1);
    const [, op, index] = /^(edit|jump|p)(\d+)$/.exec(k) || [];
    if (op === "p") jump(a.kr.chapter, +index);
    if (op === "edit") edit(+index);
    if (op === "jump") jump(marks[index].url, marks[index].page);
  };
  display("chapters");
}
