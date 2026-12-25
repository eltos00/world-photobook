import {tw} from "./pages-index.js?recover=11";
import {load,extract} from "./core.js?recover=11";

// Only article URLs, never republish or cache third-party photos.
const articles=["1512101","1509239","1285364","1278426","784819","727715"];
export function isWallImage(url){
 try{
 const u=new URL(url);
 return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&["static.popdaily.com.tw","www.popdaily.com.tw"].includes(u.hostname)&&/^\/u\/\d{6}\/[\w-]+\.(jpg|jpeg|webp|png)$/i.test(u.pathname);
 }catch{return false}
}
export async function wallCards(root,signal){
 const year=root?.querySelector("#year").value ?? "";
 const terms=(root?.querySelector("#keywords").value ?? "").toLowerCase().replace(/比基尼|泳裝|台灣|臺灣|bikini/g," ").trim().split(/\s+/);

 return {cards:tw.filter(c=>(!year||c.date.startsWith(year))&&terms.every(t=>c.name.toLowerCase().includes(t))).map(c=>({...c})),failed:0};
}