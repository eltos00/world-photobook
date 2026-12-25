import {jp} from "./pages-index.js";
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
  return [...jp];
}
