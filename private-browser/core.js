const adHosts13=["clickadu.tech","clickadu.com","exoclick.com","exosrv.com","juicyads.com","chnsrv.com"];
function adUrl13(value){
 const name=new URL(value).hostname.replace(/\.$/,"");
 return adHosts13.some(domain=>name===domain||name.endsWith("."+domain));
}
import {albumShelf} from "./album-shelf.js?recover=22";
import {
  shelf,
  alternate,
  mangaDetails,
  sameBookChapter,
  deviceRead,
} from "./manhuagui.js?recover=22";
import { filterAds, classify, chapterLinks } from "./reading.js?recover=22";
export function resolve(s, base) {
  if (!s) return "";
  try {
    let u = new URL(s, base);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password)
      return u.href;
  } catch {}
  return "";
}
const directBooks = new Set();
export async function load(url, image = false, signal, device = false) {
  const site = !image && shelf(url);
  if (!site) return request(url, image, signal);
  if (device || directBooks.has(site.book)) {
    try {
      const data = await deviceRead(url, signal);
      directBooks.add(site.book);
      return data;
    } catch (e) {
      directBooks.delete(site.book);
      if (device || signal?.aborted) throw e;
    }
  }
  try {
    return await request(url, false, signal);
  } catch (e) {
    const alt = alternate(url);
    if (
      !alt ||
      signal?.aborted ||
      !/網路閘道連線逾時|^ETIMEDOUT|^ECONNRESET|^ABORT_ERR/.test(e.message)
    )
      throw e;
    const first = site.mobile ? "手機版" : "桌面版",
      second = site.mobile ? "桌面版" : "手機版";
    try {
      const data = await request(alt, false, signal);
      const other = shelf(data.url);
      if (other?.book !== site.book || other.part !== site.part)
        throw Error("重新導向至不同頁面");
      return { ...data, source: second + "（" + first + "連線失敗）" };
    } catch (error) {
      throw Error(
        first + " " + e.message + "。" + second + " " + error.message,
      );
    }
  }
}
async function request(url, image = false, signal) {

  const u=new URL(url);if(adUrl13(url))throw Error('已攔截廣告網址');
  if(u.protocol!=="https:"||u.origin===location.origin||u.username||u.password)throw Error("請使用外部 HTTPS 網址");
  const r=await fetch(u,{cache:image?"default":"no-cache",credentials:"omit",referrerPolicy:"no-referrer",signal,mode:"cors"}).catch(()=>{throw Error("原站未允許直接讀取或連線失敗，請使用原始模式。")});
  if(!r.ok)throw Error("HTTP "+r.status);
  if(image){
    if(!/^image\/(jpeg|jpg|gif|webp|png|avif)/i.test(r.headers.get("content-type")||""))throw Error("不支援此圖片");
    return r.blob();
  }
  return {html:await r.text(),url:r.url,status:r.status};
}
const clean = (s) => s?.replace(/\s+/g, " ").trim() || "";
export function extract(html) {
  let t = document.implementation
    .createHTMLDocument("")
    .createElement("template");
  // Keep source event attributes inert even during template tokenization.
  t.innerHTML = html.replace(/(<[a-z][^<>]*?)(?=>)/gi, (tag) =>
    tag.replace(/(\s)on([a-z]+)(\s*=)/gi, "$1data-disabled-$2$3"),
  );
  const d = t.content;
  d.querySelectorAll(
    "script,style,noscript,iframe,object,embed,template,svg,input,textarea,button,[hidden]",
  ).forEach((n) => n.remove());
  return d;
}
export function selector(n) {
  let path = [];
  while (n) {
    if (n.id) {
      path.unshift("#" + CSS.escape(n.id));
      break;
    }
    let siblings = [...n.parentNode.children].filter(
      (e) => e.localName === n.localName,
    );
    path.unshift(
      n.localName +
        (siblings.length > 1
          ? ":nth-of-type(" + (1 + siblings.indexOf(n)) + ")"
          : ""),
    );
    n = n.parentElement;
  }
  return path.join(" > ");
}
export function media(n, base) {
  const get = (k) => n.getAttribute(k)?.trim();
  const lazy = [
    "data-original",
    "data-src",
    "data-lazy-src",
    "data-url",
    "data-lazy",
  ]
    .map(get)
    .find((v) => resolve(v, base));
  const set =
    get("data-srcset") ||
    get("srcset") ||
    n
      .closest("picture")
      ?.querySelector("source[srcset]")
      ?.getAttribute("srcset");
  const best = set
    ?.split(",")
    .map((s) => s.trim().split(/\s+/))
    .sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]))
    .find(([s]) => resolve(s, base));
  return resolve(lazy || best?.[0] || get("src"), base);
}
export function parse({ url, html }, rules = {}, block = true) {
  const d = extract(html),
    warnings = [];
  const nodes = [...d.querySelectorAll("*")];
  if (nodes.length > 60000)
    throw Error("DOM 超過 60,000 個元素，請改用原始模式");
  const all = (q, root = d) => (q ? [...root.querySelectorAll(q)] : []);
  const rule = (k) => {
    if (!rules[k]) return [];
    try {
      const a = all(rules[k]);
      if (a.length) return a;
      warnings.push(rules[k] + " 無符合元素");
    } catch {
      warnings.push(rules[k] + " 選擇器無效");
    }
    return [];
  };
  const base =
    resolve(d.querySelector("base")?.getAttribute("href"), url) || url;
  const blocked = block ? filterAds(d, base) : 0;
  rule("exclude").forEach((n) => n.remove());
  const link = (n) => ({
    url: n?.matches('[href="#"],.disabled,.off,[aria-disabled=true]')
      ? ""
      : resolve(n?.getAttribute("href"), base),
    label:
      clean(n?.textContent) ||
      n?.getAttribute("title") ||
      n?.querySelector("img")?.alt ||
      "",
  });
  const title =
    clean(
      (rule("title")[0] || d.querySelector("h1") || d.querySelector("title"))
        ?.textContent,
    ).replace(/¶$/, "") || new URL(url).hostname;
  const meta = (k) =>
    d.querySelector('meta[name="' + k + '"],meta[property="' + k + '"]')
      ?.content;
  const author =
    meta("author") ||
    clean(d.querySelector("[rel=author],.byline")?.textContent);
  const date =
    meta("article:published_time") || d.querySelector("time")?.dateTime;
  let chapters = rule("chapters")
    .flatMap((n) => (n.matches("a") ? [n] : all("a", n)))
    .map(link)
    .filter((l) => l.url);
  const links = all("a[href]")
    .map(link)
    .filter((l) => l.url && l.label);
  if (!chapters.length) chapters = chapterLinks(links, url);
  const mg = mangaDetails(url, d, links, media, base);
  const directory =
    link(rule("directory")[0] || d.querySelector('a[rel="contents"]')).url ||
    links.find((l) =>
      /^(?:全部|章節|章节|作品|漫畫|漫画|返回)?(?:目錄|目录|章節列表|章节列表|所有章節|全話|all chapters|all episodes|archive|contents|all thumbnails)$/i.test(
        l.label.trim(),
      ),
    )?.url;
  const adjacent = (k, re) =>
    link(rule(k)[0] || d.querySelector('[rel="' + k + '"]')).url ||
    links.find((l) => re.test(l.label))?.url;
  const prev = adjacent(
      "prev",
      /^(?:[‹«←<]\s*)?(?:上(?:一)?[章頁話话回集页]|previous|prev)(?:\s|$|章|話)/i,
    ),
    next = adjacent(
      "next",
      /^(?:[›»→>]\s*)?(?:下(?:一)?[章頁話话回集页]|next)(?:\s|$|章|話)/i,
    );
  const cover =
    media(rule("cover")[0] || document.createElement("img"), base) ||
    resolve(meta("og:image"), base);
  const custom = rule("images").flatMap((n) =>
      n.matches("img") ? [n] : all("img", n),
    ),
    body = rule("body")[0];

  if (!body)
    all(
      "nav,footer,[role=navigation],.sidebar,.navbox,.mw-editsection,.advertisement,.headerlink",
    ).forEach((n) => n.remove());
  let root =
    body ||
    all(".mw-parser-output").sort(
      (a, b) => b.textContent.length - a.textContent.length,
    )[0] ||
    d.querySelector("article,main,[role=main],#content,.document") ||
    d;
  if (!body && root.matches?.(".mw-parser-output")) {
    const box = root.querySelector("table.infobox");
    const intro = [...root.querySelectorAll("p")].find(
      (p) => p.textContent.trim().length > 45 && !p.closest("table"),
    );
    if (box && intro) intro.after(box);
  }
  if (!body && clean(root.textContent).length < 150)
    root = d.querySelector("main") || d;
  const images = [
    ...new Set(
      (custom.length ? custom : all("img", root))
        .map((n) => media(n, base))
        .filter(Boolean),
    ),
  ];
  const headings = [],
    allowed =
      "p div section article main aside header blockquote h1 h2 h3 h4 h5 h6 span b i strong small em sup sub code pre ul ol li dl dt dd br hr figure figcaption table caption thead tbody tr th td a img details summary ruby rt".split(
        " ",
      );
  let count = 0;
  function walk(n, depth = 0) {
    if (n.nodeType === 3) return n.textContent;
    if (depth > 90 || ++count > 60000)
      throw Error("頁面結構過大，請縮小正文範圍");
    let tag = n.localName || "div";
    if (
      ["meta", "link", "title", "base"].includes(tag) ||
      (tag === "h1" && clean(n.textContent) === title)
    )
      return "";
    const src = tag === "img" ? media(n, base) : "";
    if (tag === "img" && (!src || (custom.length && !images.includes(src))))
      return "";
    if (/^h[1-6]$/.test(tag))
      headings.push({
        label: clean(n.textContent),
        id: n.id || "heading-" + count,
      });
    return {
      tag: allowed.includes(tag) ? tag : "div",
      id: n.id || (/^h[1-6]$/.test(tag) ? "heading-" + count : ""),
      href: tag === "a" ? link(n).url : "",
      src,
      alt: n.alt,
      children: Array.from(n.childNodes, (c) => walk(c, depth + 1)),
    };
  }
  const tree = walk(root),
    chars = clean(root.textContent).length;
  if (!mg && !chars && !images.length)
    throw Error("沒有靜態內容，可能需要 JavaScript 或登入");
  const { type, panels } = classify({
    nodes: custom.length ? custom : all("img", body || d),
    media,
    base,
    title,
    url,
    chars,
    root,
    custom: !!custom.length,
    news: /news|新聞/.test(url + title) || meta("article:published_time"),
  });
  const usesCanvas =
    panels.some((p) => p.needsPaint) ||
    !!d.querySelector(
      ".scramble-page, [data-scramble], .comic-reader canvas, #comic canvas",
    ) ||
    (/(?:^|\.)18comic\./i.test(new URL(url).hostname) &&
      new URL(url).pathname.startsWith("/photo/"));
  const needsNotice =
    new URL(url).hostname === "18comic.vip" &&
    new URL(url).pathname.startsWith("/photo/");
  const paint =
    needsNotice ||
    rules.paint === "on" ||
    (rules.paint !== "off" && usesCanvas);
  const site = mg && !custom.length && !body && !rules.chapters;
  return {
    paint,
    needsNotice,
    panels,
    blocked,
    directory,
    url,
    title,
    author,
    date,
    cover,
    chapters,
    links,
    prev,
    next,
    images,
    headings,
    tree,
    chars,
    type,
    warnings,
    base,
    ...(site
      ? {
          mg: true,
          index: mg.index,
          type: mg.index ? "一般" : "漫畫",
          panels: mg.panels,
          chapters: mg.chapters,
          directory: mg.directory,
          prev: sameBookChapter(url, prev),
          next: sameBookChapter(url, next),
          paint: !mg.index && rules.paint === "on",
        }
      : {}),
    ...albumShelf(d,url,resolve,media),
  };
}
export function render(n) {
  if (typeof n === "string") return document.createTextNode(n);
  let e = document.createElement(n.tag);
  if (n.href) e.href = n.href;
  if (n.id) e.id = "doc-" + n.id;
  if (n.src) {
    e.dataset.src = n.src;
    e.dataset.caption = n.alt || "圖片";
    e.alt = "";
  }
  for (let c of n.children) e.append(render(c));
  return e;
}
