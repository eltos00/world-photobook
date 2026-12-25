// Album covers and series thumbnails are navigation, never chapter panels.
export function albumShelf(d, url, resolve, media) {
  const u = new URL(url);
  if (
    !/^(www\.)?18comic\.vip$/.test(u.hostname) ||
    /^\/photo\//.test(u.pathname)
  )
    return;
  const detail = /^\/album\/\d+(?:\/|$)/.test(u.pathname);
  const covers = d.querySelectorAll(
    ".thumb-overlay-albums a[href],.list-col a[href]",
  );
  if (!detail && !/^\/albums(?:\/|$)/.test(u.pathname) && !covers.length)
    return;
  const href = (a) => {
    const link = resolve(a.getAttribute("href"), url);
    return link && new URL(link).origin === u.origin ? new URL(link) : null;
  };
  const rows = new Map(),
    pages = new Map();
  const clean = (s) => s?.replace(/\s+/g, " ").trim();
  function likesOf(id, card) {
    const selector =
      "#albim_likes_" +
      id +
      ",#album_likes_" +
      id +
      ",#love_likes_" +
      id +
      " span";
    const values = [...(card || d).querySelectorAll(selector)];
    if (card)
      values.push(
        ...card.querySelectorAll(".label-loveicon span,.label-loveicon"),
      );
    for (const n of values) {
      const value = clean(n.textContent);
      if (value && /[0-9]/.test(value)) return value;
    }
    return null;
  }
  const bookLikes = detail ? likesOf(u.pathname.split("/")[2]) : null;
  const title = detail
    ? clean(d.querySelector("#book-name,h1.book-name")?.textContent)
    : "";
  const series = d.querySelectorAll(
    'a[data-album][href*="/photo/"],a[href*="/photo/"]:has(.h2_series)',
  );
  const targets = detail
    ? series.length
      ? series
      : d.querySelectorAll('a.reading[href],#intro-block a[href*="/photo/"]')
    : covers;
  for (const a of targets) {
    const link = href(a);
    const id = link?.pathname.match(
      detail ? /^\/photo\/(\d+)(?:\/|$)/ : /^\/album\/(\d+)(?:\/|$)/,
    )?.[1];
    if (!id || rows.has(id)) continue;
    if (detail) {
      const label = clean(
        a.querySelector(".h2_series")?.textContent || a.textContent,
      );
      rows.set(id, { url: link.href, label: label || "開始閱讀" });
    } else {
      const img = a.querySelector("img");
      if (!img) continue;
      const label = clean(
        img.alt ||
          img.title ||
          a.title ||
          a.closest(".list-col")?.querySelector(".title")?.textContent,
      );
      const card = a.closest(".list-col") || a.closest(".thumb-overlay-albums");
      const text = (q) => clean(card?.querySelector(q)?.textContent);
      const labels = (q) => [
        ...new Set(
          Array.from(card?.querySelectorAll(q) || [], (n) =>
            clean(n.textContent),
          ).filter(Boolean),
        ),
      ];
      rows.set(id, {
        likes: likesOf(id, card),
        status: text(".label-latest"),
        badges: labels(
          ".category-icon .label-category,.category-icon .label-sub",
        ),
        tags: labels(".tags .tag"),
        url: link.href,
        label: label || "作品 " + id,
        cover: media(img, url),
      });
    }
  }
  const current = Number(u.searchParams.get("page")) || 1;
  if (!detail)
    for (const a of d.querySelectorAll('a[href*="page="]')) {
      const link = href(a);
      if (!link || link.pathname !== u.pathname) continue;
      const n = Number(link.searchParams.get("page"));
      if (Number.isSafeInteger(n) && n > 0 && n !== current)
        pages.set(n, link.href);
    }
  const items = [...rows.values()];
  const summary = detail
    ? null
    : [...d.querySelectorAll(".well.well-sm")]
        .map((el) =>
          clean(el.textContent).match(
            /([\d,]+)\s*搜[尋索]結果.*?顯示\s*([\d,]+)\s*到\s*([\d,]+)/,
          ),
        )
        .find(Boolean);
  const filters = [];
  if (!detail && /^\/albums(?:\/|$)/.test(u.pathname)) {
    for (const menu of d.querySelectorAll(".btn-group ul.dropdown-menu")) {
      const options = [];
      for (const a of menu.querySelectorAll("a[href]")) {
        const v = href(a);
        if (!v || !v.pathname.startsWith("/albums")) continue;
        v.searchParams.delete("page");
        options.push({
          v,
          text: clean(a.textContent).replace(/^時間\s*/, ""),
          selected: a.parentElement.classList.contains("active"),
        });
      }
      const matches = (pattern) => options.some((o) => pattern.test(o.text));
      const name = matches(/韓漫|同人/)
        ? "類別"
        : matches(/漢化/)
          ? "語言"
          : matches(/今天|本月/)
            ? "時間"
            : matches(/最多愛心|最多點閱/)
              ? "排序"
              : null;
      if (!name) continue;
      const previous = filters.findIndex((f) => f.name === name);
      if (previous !== -1) {
        if (filters[previous].options.length >= options.length) continue;
        filters.splice(previous, 1);
      }
      for (const { v } of options) {
        if (
          name === "類別" &&
          u.pathname.includes("/sub/chinese") &&
          !v.pathname.includes("/sub/")
        )
          v.pathname = v.pathname.replace(/\/$/, "") + "/sub/chinese";
        for (const key of ["t", "o"])
          if (u.searchParams.has(key) && !v.searchParams.has(key))
            v.searchParams.set(key, u.searchParams.get(key));
      }
      filters.push({ name, options });
    }
    const order = ["類別", "語言", "時間", "排序"];
    filters.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  }
  return {
    type: "一般",
    panels: [],
    paint: false,
    needsNotice: false,
    chapters: detail ? items : [],
    ...(title ? { title } : {}),
    shelfView: { detail, items, current, pages, filters, summary, bookLikes },
  };
}

export function drawShelf(main, page, esc, localFilter, follow) {
  const { detail, items, current, pages, filters, summary } = page.shelfView;
  const pager = [current - 1, current + 1]
    .map((n) =>
      pages.has(n)
        ? '<a href="' +
          esc(pages.get(n)) +
          '">' +
          (n < current ? "上一頁" : "下一頁") +
          "</a>"
        : "",
    )
    .join("");
  const controls = filters
    .map(
      ({ name, options }) =>
        "<label>" +
        name +
        '<select aria-label="' +
        name +
        '">' +
        options
          .map(
            (o) =>
              '<option value="' +
              esc(o.v.href) +
              '"' +
              (o.selected ? " selected" : "") +
              ">" +
              esc(o.text) +
              "</option>",
          )
          .join("") +
        "</select></label>",
    )
    .join("");
  const count = summary
    ? "共 " + summary[1] + " 本 · 顯示 " + summary[2] + "–" + summary[3]
    : detail
      ? "選擇章節 · " + items.length + " 話"
      : "本頁 " + items.length + " 本";
  const likeLine = (value) =>
    '<div class="albumLikes"><em>♥</em> 原站愛心 ' +
    esc(value ?? "未提供") +
    "</div>";
  const card = (x) => {
    const title = "<span>" + esc(x.label) + "</span>";
    const cover = detail
      ? ""
      : '<div class="albumCover">' +
        (x.cover
          ? '<img alt="" data-src="' +
            esc(x.cover) +
            '" data-caption="' +
            esc(x.label) +
            '">'
          : "") +
        '<div class="albumBadges">' +
        (x.status ? "<b>" + esc(x.status) + "</b>" : "") +
        x.badges.map((t) => "<i>" + esc(t) + "</i>").join("") +
        "</div>" +
        "</div>";
    const tags = x.tags?.length
      ? '<div class="albumTags">' +
        x.tags.map((tag) => "<i>" + esc(tag) + "</i>").join("") +
        "</div>"
      : "";
    return (
      '<a class="albumItem" href="' +
      esc(x.url) +
      '">' +
      cover +
      title +
      (detail ? "" : likeLine(x.likes)) +
      tags +
      "</a>"
    );
  };
  main.innerHTML =
    '<section class="albumShelf">' +
    (controls
      ? '<div class="albumFilters">' + controls + "</div>"
      : "<h1>" + esc(page.title) + "</h1>") +
    (detail ? likeLine(page.shelfView.bookLikes) : "") +
    '<div class="shelfLine"><b>' +
    count +
    "</b><nav>" +
    pager +
    "</nav></div>" +
    (items.length
      ? '<input class="localQuery" type="search" autocomplete="off" placeholder="' +
        (detail ? "搜尋章節" : "搜尋本頁書名或標籤") +
        '"><div class="' +
        (detail ? "albumSeries" : "albumGrid") +
        '">' +
        items.map(card).join("") +
        "</div>"
      : summary && summary[1] === "0"
        ? "<p>這組條件沒有作品，請調整篩選。</p>"
        : "<p>原站未提供可辨識的" +
          (detail ? "章節" : "書籍") +
          '。</p><button data-act="original">開啟原站 ↗</button>') +
    (detail ? "" : "<nav>第 " + current + " 頁 " + pager + "</nav>") +
    "</section>";
  for (const el of main.querySelectorAll(".albumFilters select"))
    el.onchange = () => follow(el.value);
  if (items.length)
    localFilter(main.querySelector(".localQuery"), main, ".albumItem");
}
