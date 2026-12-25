import {jp} from "./pages-index.js?recover=5";
import { load, extract } from "./core.js?recover=5";
import { wallCards } from "./taiwan-wall.js?recover=5";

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
  return [...jp];
}
