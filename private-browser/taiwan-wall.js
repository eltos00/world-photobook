import {load,extract} from "./core.js";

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
 const results=await Promise.allSettled(articles.map(async id=>{
   const reference="https://www.popdaily.com.tw/forum/style/"+id;
   const data=await load(reference,false,signal);
   if(new URL(data.url).pathname!==new URL(reference).pathname)throw Error("文章轉址");
   const doc=extract(data.html);
   const date=doc.querySelector("time[datetime]")?.getAttribute("datetime")||"";
   const name=doc.querySelector("title")?.textContent?.split("｜")[0]?.trim()||"泳裝分享";
   const figures=[...doc.querySelectorAll("figure img[src]")];
   if(!figures.length)throw Error("未取得圖片");
   if(year&&!date.startsWith(year))return [];
   const text=doc.textContent.toLowerCase();
   if(!terms.every(t=>text.includes(t)))return [];
   return figures.map(img=>({source:"tw",name,date,reference,src:img.getAttribute("src"),alt:name})).filter(x=>isWallImage(x.src));
 }));
 const groups=results.filter(r=>r.status==="fulfilled").map(r=>r.value);
 const cards=[],seen=new Set();
 for(let i=0;i<Math.max(0,...groups.map(g=>g.length));i++)for(const group of groups){
   const c=group[i];
   if(c&&!seen.has(c.src)){seen.add(c.src);cards.push(c)}
 }
 return {cards,failed:articles.length-groups.length};
}
