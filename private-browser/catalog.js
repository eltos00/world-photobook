import { artistIndex } from "./artists.js?recover=13";
import { sourcePicker } from "./social.js?recover=13";
import { imageSearch } from "./photo-grid.js?recover=13";
const regions = {
  tw: "台灣",
  jp: "日本",
  kr: "韓國",
  hk: "香港",
  cn: "中國",
  us: "美國",
  fr: "法國",
  it: "義大利",
  gb: "英格蘭",
  de: "德國",
  th: "泰國",
  au: "澳洲",
};
export function queryBook(text) {
  let q = text
    .normalize("NFKC")
    .replace("臺灣", "台灣")
    .replace("南韓", "韓國")
    .replace("英国", "英格蘭")
    .replace("英國", "英格蘭");
  const token = q.match(/寫真[集書]?|写真[集書]?|攝影集|摄影集|photo ?books?/i);
  if (!token) return;
  const region =
    Object.keys(regions).find((k) => q.includes(regions[k])) || "tw";
  const year = q.match(/(?:19|20)\d\d/)?.[0] || "";
  const keyword = q
    .replace(token[0], "")
    .replace(year ? new RegExp(year + "年?") : "", "")
    .replace(regions[region], "")
    .trim();
  return {
    region,
    year,
    keyword,
  };
}
export function catalog(popup, db, save, opts = {}) {
  popup(
    "寫真集探索",
    `<div class="catalog books">
 <div class="photoKinds" role="group" aria-label="搜尋類別"><button>寫真集</button><button>比基尼</button><button type="button" class="openWall">公開 IG</button></div>
 <form id="findBooks">
 <div class="shelfHead"><div><label for="place">國家／地區</label><select id="place"></select></div>
 <div><label for="year">年份</label><select id="year"></select></div></div>
 <label for="keywords">關鍵字</label>
 <input id="keywords" type="search" maxlength="80" autocomplete="off" enterkeyhint="search" placeholder="人名、作品或主題">
 <div class="photoEngines">
 <button class="primary" type="submit" id="searchBooks"><i data-lucide="search"></i>Brave 圖片</button>
 
 </div>
 </form></div>`,
  );
  const root = document.querySelector(".books"),
    place = root.querySelector("#place"),
    year = root.querySelector("#year"),
    keywords = root.querySelector("#keywords");
  place.add(new Option("不限地區", ""));
  for (const [code, name] of Object.entries(regions))
    place.add(new Option(name, code));
  place.value = opts.region ?? "tw";
  year.add(new Option("全部年份", ""));
  for (let y = new Date().getFullYear(); y >= 1900; y--)
    year.add(new Option(y + " 年", String(y)));
  if (opts.year && +opts.year >= 1900 && +opts.year <= new Date().getFullYear())
    year.value = opts.year;
  keywords.value = (opts.keyword || "").slice(0, 80);
  function query() {
    const term = keywords.value.trim();
    return [
      term,
      regions[place.value],
      year.value,
      bikini
        ? /比基尼|bikini/i.test(term)
          ? ""
          : "比基尼"
        : /寫真|写真|攝影集|photobook|photo book/i.test(term)
          ? ""
          : "寫真集",
    ]
      .filter(Boolean)
      .join(" ");
  }
  let bikini = false;
  const social = sourcePicker(root.querySelector("form"), query, true);
  if (opts.bikini && ["ig", "fb"].includes(opts.source))
    social.picker.value = opts.source;
  const index = artistIndex(root, (value) => {
    keywords.value = value;
    place.value = "tw";
    year.value = "";
    root.closest("dialog").scrollTop = 0;
    root.querySelector("#searchBooks").focus({ preventScroll: true });
  });
  root.querySelector(".openWall").onclick = () => location.assign("./community.html?start=1");
  const tabs = root.querySelectorAll(".photoKinds button:not(.openWall)");
  function choose(on) {
    bikini = on;
    tabs.forEach((tab, i) =>
      tab.setAttribute("aria-pressed", String(i === Number(on))),
    );
    social.show(on);
    index.hidden = on;
    keywords.placeholder = on ? "人名、品牌或款式" : "人名、作品或主題";
    root.closest("dialog").scrollTop = 0;
  }
  tabs.forEach((tab, i) => (tab.onclick = () => choose(i === 1)));
  choose(!!opts.bikini);
  root.querySelector("form").onsubmit = imageSearch(
    root,
    query,
    root.querySelector("#searchBooks"),
    db,
    save,
    social.sources,
  );
}
