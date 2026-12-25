import { sourcePicker } from "./social.js?recover=11";
import { imageSearch } from "./photo-grid.js?recover=11";
const regions = [
  "台灣",
  "日本",
  "韓國",
  "香港",
  "中國",
  "泰國",
  "美國",
  "法國",
  "義大利",
  "澳洲",
  "不限地區",
];
const topics = ["內衣", "比基尼", "泳裝"];
const styleMap = {
  內衣: ["不限款式", "無鋼圈", "運動內衣", "蕾絲", "無痕", "成套內衣"],
  比基尼: ["不限款式", "高腰", "綁帶", "三角", "平口", "運動風"],
  泳裝: ["不限款式", "連身", "兩件式", "長袖", "競泳", "防曬"],
};
const modes = ["款式新品", "品牌代言", "形象大片"];
const word = ["品牌", "代言", "形象"];
export function fashionIntent(value) {
  let q = value
    .normalize("NFKC")
    .replace("內衣褲", "內衣")
    .replace("内衣", "內衣")
    .replace("泳衣", "泳裝")
    .replace("泳装", "泳裝")
    .replace(/bikini/gi, "比基尼")
    .replace(/swimwear/gi, "泳裝")
    .replace(/lingerie/gi, "內衣")
    .replace("臺灣", "台灣")
    .replace("南韓", "韓國");
  const topic = topics.find((t) => q.includes(t));
  if (!topic) return;
  const region = regions.find((r) => q.includes(r)) || "台灣";
  const mode = /代言|大使/.test(q) ? 1 : /形象|廣告|大片/.test(q) ? 2 : 0;
  const year = q.match(/(?:19|20)\d\d/)?.[0] || "";
  const style = styleMap[topic].find((v) => q.includes(v)) || "";
  const keyword = q
    .replace(region, "")
    .replace(year, "")
    .replace(style, "")
    .replace(topic, "")
    .replace(/品牌|大使|代言人?|形象|大片|新品|廣告|年|推薦|款式/g, "")
    .trim();
  return { topic, region, mode, year, keyword, style };
}
function select(root, id, items, preset) {
  const select = root.querySelector("#" + id);
  select.replaceChildren(...items.map((s) => new Option(s, s)));
  if (items.includes(preset)) select.value = preset;
  return select;
}
export function fashion(popup, db, save, preset = {}) {
  popup(
    "品牌與穿搭探索",
    `<div class="catalog fashion">
 <div class="shelfHead"><div><label for="ftopic">品類</label><select id="ftopic"></select></div><div><label for="fmode">想找什麼</label><select id="fmode"></select></div></div>
 <div class="shelfHead"><div><label for="fplace">地區關鍵字</label><select id="fplace"></select></div><div><label for="fyear">年份</label><select id="fyear"></select></div></div>
 <select aria-label="款式" id="fstyle"></select>
 <form id="findFashion"><input type="search" enterkeyhint="search" aria-label="品牌或代言人" id="fquery" placeholder="品牌、代言人或關鍵字" maxlength="36" autocomplete="off"><div class="photoEngines"><button class="primary" type="submit"><i data-lucide="search"></i>Brave 圖片</button></div></form>
 <div class="saveFilters"><select id="savedSets" aria-label="已存條件"></select><button id="pinFilter">儲存條件</button></div>
 </div>`,
  );
  const root = document.querySelector(".fashion");
  const topic = select(root, "ftopic", topics, preset.topic),
    mode = select(root, "fmode", modes, modes[preset.mode || 0]),
    place = select(root, "fplace", regions, preset.region);
  const years = Array.from({ length: 35 }, (_, i) =>
    String(new Date().getFullYear() - i),
  );
  const year = select(root, "fyear", ["全部年份", ...years], preset.year);
  const style = select(root, "fstyle", styleMap[topic.value], preset.style);
  const kw = root.querySelector("#fquery"),
    form = root.querySelector("form");
  kw.value = preset.keyword || "";
  const savedSets = root.querySelector("#savedSets"),
    pin = root.querySelector("#pinFilter");
  const query = () =>
    [
      kw.value.trim(),
      place.selectedIndex === regions.length - 1 ? "" : place.value,
      topic.value,
      topic.value === "比基尼" &&
      mode.selectedIndex === 0 &&
      social.sources().length
        ? ""
        : word[mode.selectedIndex],
      style.selectedIndex ? style.value : "",
      year.selectedIndex ? year.value : "",
    ]
      .filter(Boolean)
      .join(" ");
  const social = sourcePicker(form, query, true);
  social.picker.addEventListener("change", refresh);
  const current = () => ({
    topic: topic.value,
    mode: mode.selectedIndex,
    region: place.value,
    style: style.value,
    year: year.value,
    keyword: kw.value.trim(),
    ...(topic.value === "比基尼" ? { network: social.picker.value } : {}),
  });
  const key = () => JSON.stringify(current());
  if (!Array.isArray(db.outfits)) db.outfits = [];
  for (const x of db.outfits)
    if (x.topic === "比基尼" && !x.network) x.network = "web";
  function refresh() {
    social.show(topic.value === "比基尼");
    savedSets.replaceChildren(new Option("我的篩選條件", ""));
    db.outfits.forEach((x, i) =>
      savedSets.add(
        new Option(
          [
            x.region,
            x.topic,
            modes[x.mode],
            x.style,
            x.year,
            x.keyword,
            { ig: "IG", fb: "FB", both: "IG＋FB", web: "不限網站" }[x.network],
          ]
            .filter((v) => v && v !== "不限款式" && v !== "全部年份")
            .join(" · "),
          String(i),
        ),
      ),
    );
    const index = db.outfits.findIndex((x) => JSON.stringify(x) === key());
    savedSets.value = index < 0 ? "" : String(index);
    pin.textContent = index < 0 ? "儲存條件" : "移除條件";
  }
  savedSets.onchange = () => {
    const x = db.outfits[savedSets.value];
    if (!x) return;
    topic.value = x.topic;
    mode.selectedIndex = x.mode;
    place.value = x.region;
    year.value = x.year;
    select(root, "fstyle", styleMap[x.topic], x.style);
    kw.value = x.keyword;
    social.picker.value = x.network || "both";
    refresh();
  };
  pin.onclick = () => {
    const i = db.outfits.findIndex((x) => JSON.stringify(x) === key());
    if (i >= 0) db.outfits.splice(i, 1);
    else db.outfits.unshift(current());
    save();
    refresh();
  };
  refresh();
  topic.onchange = () => {
    select(root, "fstyle", styleMap[topic.value]);
    refresh();
  };
  for (const el of [mode, place, style, kw, year]) el.oninput = refresh;
  form.onsubmit = imageSearch(
    root,
    query,
    form.querySelector(".primary"),
    db,
    save,
    social.sources,
  );
}
