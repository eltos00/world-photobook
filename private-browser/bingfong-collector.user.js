// ==UserScript==
// @name         Private Browser · 冰楓一鍵收錄
// @namespace    https://eltos00.github.io/world-photobook/private-browser/
// @version      1.0.0
// @description  在冰楓版面和文章右側顯示收錄按鈕。只在點選後將當頁可見附圖交給本機的 Private Browser 儲存。
// @match        https://bingfong.com/thread-*
// @match        https://bingfong.com/forum-*
// @match        https://bingfong.com/forum.php*
// @run-at       document-end
// @noframes
// @grant        none
// ==/UserScript==
(function(){
 'use strict';
 if(self!==top||location.origin!=='https://bingfong.com')return;
 const thread=/^\/thread-\d+-/.test(location.pathname)||
  (location.pathname==='/forum.php'&&new URLSearchParams(location.search).get('mod')==='viewthread');
 const listPage=/^\/forum-/.test(location.pathname)||(location.pathname==='/forum.php'&&['forumdisplay','pic'].includes(new URLSearchParams(location.search).get('mod')));
 if(!(thread||listPage)||document.getElementById('pb-collect-here'))return;
 const destination='https://eltos00.github.io/world-photobook/private-browser/?receive19=1&recover=21';
 const target=new URL(destination).origin;
 const button=document.createElement('button');
 button.type='button';
 button.id='pb-collect-here';
 button.textContent='收錄';
 button.title=thread?'將當頁附圖依順序存到 Private Browser':'將當頁封面依順序存到 Private Browser';
 button.style.cssText='position:fixed!important;right:max(8px,env(safe-area-inset-right));top:43%;z-index:2147483646;display:block;border:1px solid #ffffff66;border-radius:18px;min-width:48px;min-height:52px;padding:10px 9px;background:#4841cbea;color:#fff;box-shadow:0 3px 12px #12134140;font:600 15px/1.4 system-ui,sans-serif;cursor:pointer';
 document.body.append(button);
 function images(){
  const result=new Map();
  const selector=thread?'[id^="postmessage_"] img,.postmessage img,.t_f img':'a img[src*="threadcover/"],a img[src*="mplus/mobilepic.php"]';
  for(const img of document.querySelectorAll(selector)){
   if(!img.getClientRects().length||img.closest('[hidden],[aria-hidden="true"]')||getComputedStyle(img).visibility!=='visible')continue;
   if(img.checkVisibility&&!img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
   let link='',preview='';
   for(const raw of [img.getAttribute('zoomfile'),img.getAttribute('file'),img.id,img.currentSrc,img.getAttribute('src')]){
    if(!raw)continue;
    let u;try{u=new URL(raw,location.href)}catch{continue}
    if(u.username||u.password||u.protocol!=='https:')continue;
    if(!link&&/^https:\/\/(?:bingfong\.com\/data\/attachment\/forum|img\.bingfong\.com\/bingfeng\/forum)\/(?:[\w-]+\/)+[\w-]+(?:\.[\w-]+)*\.(?:jpe?g|png|webp|gif)$/i.test(u.href))link=u.href;
    if(listPage&&u.origin===location.origin&&u.pathname==='/mplus/mobilepic.php'&&u.searchParams.has('tid')&&u.href===img.src)preview=u.href;
    if(u.origin===location.origin&&u.pathname==='/forum.php'&&u.searchParams.get('mod')==='image'&&u.searchParams.has('aid')&&u.href===img.src)preview=u.href;
   }
   if(link||preview)result.set(link||preview,{link,preview});
  }
  return [...result.values()];
 }
 // Read images only from this post. Never send signed preview URLs or session data.
 async function copy(item){
  for(const src of new Set([item.link,item.preview])){
   if(!src||new URL(src).origin!==location.origin)continue;
   try{
    const r=await fetch(src,{mode:'same-origin',redirect:'error',cache:'force-cache',signal:AbortSignal.timeout(10000)});
    if(!r.ok||!/^image\/(jpeg|png|gif|webp)$/i.test(r.headers.get('content-type')?.split(';')[0]))continue;
    const blob=await r.blob();
    if(blob.size>0&&blob.size<=48*1024*1024)return blob;
   }catch{}
  }
  return null;
 }
 button.onclick=event=>{
  if(!event.isTrusted||button.disabled)return;
  const list=images();
  if(!list.length){alert('本頁尚無可辨識的冰楓附圖。請先開啟可觀看的圖片。');return}
  const tab=window.open(destination,'_blank');
  if(!tab){alert('無法開啟 Private Browser，請允許這次開啟分頁。');return}
  button.disabled=true;button.textContent='連線中';
  const reset=text=>{button.disabled=false;button.textContent=text};
  const wait=setTimeout(()=>{window.removeEventListener('message',connect);reset('重試')},60000);
  function connect(e){
   if(!e.isTrusted||e.origin!==target||e.source!==tab||e.data!=='pb-receive-19')return;
   clearTimeout(wait);window.removeEventListener('message',connect);
   const {port1,port2}=new MessageChannel();
   let timer;
   function finish(text){clearTimeout(timer);port1.close();reset(text)}
   function alive(){clearTimeout(timer);timer=setTimeout(()=>finish('重試'),120000)}
   alive();
   const read=new Set();
   port1.onmessage=async e=>{
    alive();
    if(e.data?.done){finish(e.data.saved?'已存 '+e.data.saved+'/'+list.length:'重試');return}
    const n=e.data?.n;
    if(!Number.isInteger(n)||!list[n]||read.has(n))return;
    read.add(n);
    port1.postMessage({n,blob:await copy(list[n])});
   };
   const title=document.querySelector('#thread_subject,h1')?.textContent||document.title;
   button.textContent='收錄中';
   tab.postMessage({type:'pb-batch-21',title,urls:list.map(item=>item.link),tids:listPage?list.map(item=>item.preview?new URL(item.preview).searchParams.get('tid'):null):null},target,[port2]);
  }
  window.addEventListener('message',connect);
 };
})();
