import { load, extract } from "./core.js";
import { wallCards } from "./taiwan-wall.js";

export async function asiaCards(region, signal) {
  if (region === "tw") {
    const { cards, failed } = await wallCards(null, signal);
    if (!cards.length && failed) throw Error("目前讀不到 PopDaily 穿搭文章。");
    return cards.map((c) => ({
      src: c.src,
      day: c.date,
      reference: c.reference,
      id: "tw:" + c.src.split("/").pop(),
    }));
  }
  const url = "https://wear.jp/women-coordinate/";
  const data = await load(url, false, signal);
  if (new URL(data.url).origin !== "https://wear.jp")
    throw Error("WEAR 頁面已轉址。");
  const page = extract(data.html);
  const cards = [];
  for (const a of page.querySelectorAll("li a[href]")) {
    const path = a.getAttribute("href");
    const id = path.match(/^\/[\w-]+\/(\d{6,})\/$/)?.[1];
    const src = a.querySelector("img")?.getAttribute("src") || "";
    if (!id || !/^https:\/\/images\.wear2\.jp\/coordinate\//.test(src))
      continue;
    const day =
      a
        .closest("li")
        .querySelector("time[datetime]")
        ?.getAttribute("datetime") || "";
    cards.push({
      id: "jp:" + id,
      src,
      day,
      reference: "https://wear.jp" + path,
    });
  }
  if (!cards.length) throw Error("目前讀不到 WEAR 公開穿搭。");
  return cards;
}
