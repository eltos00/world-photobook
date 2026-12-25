export const engines = [
  ["Google", "g google 谷歌", "https://www.google.com/search?q="],
  ["DuckDuckGo", "ddg duckduckgo", "https://duckduckgo.com/?q="],
  ["Bing", "bing 必應", "https://www.bing.com/search?q="],
  ["Brave 搜尋", "brave", "https://search.brave.com/search?q="],
  ["Yahoo 奇摩", "yahoo 奇摩", "https://tw.search.yahoo.com/search?p="],
  ["YouTube", "yt youtube", "https://www.youtube.com/results?search_query="],
  [
    "維基百科",
    "wiki 維基",
    "https://zh.wikipedia.org/wiki/Special:Search?search=",
  ],
  ["Google 地圖", "map maps 地圖", "https://www.google.com/maps/search/"],
  ["GitHub", "gh github", "https://github.com/search?q="],
];
export const images = {
  google: ["Google 圖片", "https://www.google.com/search?udm=2&hl=zh-TW&q="],
  web: ["Google 網頁", "https://www.google.com/search?hl=zh-TW&q="],
  bing: ["Bing 圖片", "https://www.bing.com/images/search?q="],
  yahoo: [
    "Yahoo 奇摩圖片",
    "https://tw.images.search.yahoo.com/search/images?p=",
  ],
  duck: ["DuckDuckGo 圖片", "https://duckduckgo.com/?ia=images&iax=images&q="],
  ecosia: ["Ecosia 圖片", "https://www.ecosia.org/images?q="],
  qwant: ["Qwant 圖片", "https://www.qwant.com/?t=images&q="],
  yandex: ["Yandex 圖片", "https://yandex.com/images/search?text="],
  naver: ["NAVER 圖片", "https://search.naver.com/search.naver?where=image&query="],
  baidu: ["百度圖片", "https://image.baidu.com/search/index?tn=baiduimage&word="],
  braveWeb: ["Brave 圖片", "https://search.brave.com/images?q="],
};
export const imageKeys = ["google", "duck", "bing", "brave", "yahoo"];
export function localFilter(input, container, selector) {
  const note = document.createElement("p");
  note.setAttribute("role", "status");
  input.after(note);
  const clean = (s) => s.normalize("NFKC").toLowerCase();
  input.oninput = () => {
    const words = clean(input.value).trim().split(/\s+/);
    let count = 0;
    for (const row of container.querySelectorAll(selector)) {
      const text = clean(row.textContent);
      row.hidden = !words.every((w) => text.includes(w));
      if (!row.hidden) count++;
    }
    note.hidden = !input.value.trim();
    note.textContent = count ? "符合 " + count + " 筆" : "沒有符合的項目";
  };
  input.oninput();
}
