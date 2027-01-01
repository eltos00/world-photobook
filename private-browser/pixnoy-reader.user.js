// ==UserScript==
// @name         Private Browser · Pixnoy 站內看圖
// @namespace    https://eltos00.github.io/world-photobook/private-browser/
// @version      3.1.0
// @description  點「收錄到 PB」將當頁可讀圖片與影片帶回 Private Browser，無需分頁配對。
// @match        https://eltos00.github.io/world-photobook/private-browser/*
// @match        https://www.pixnoy.com/*
// @connect      pixnoy.com
// @connect      cdninstagram.com
// @connect      fbcdn.net
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @run-at       document-end
// @noframes
// ==/UserScript==
(()=>{
 'use strict';
 if(top!==self||typeof GM_xmlhttpRequest!=='function')return;
 // Shared by the page, the universal collector and the Pixnoy collector.
const maxVideo31=128*1024*1024;
const videoExt31=/\.(mp4|webm|m4v|mov|ogv)$/i;
const videoMime31=/^video\/(mp4|webm|ogg|quicktime|x-m4v)(?:;|$)/i;
function videoAddress31(raw,base,blob=false){
 if(typeof raw!=='string'||!raw.trim()||raw.length>8192)return '';
 try{
  const u=new URL(raw,base);
  if(blob&&u.protocol==='blob:'&&u.origin===new URL(base).origin)return u.href;
  if(!/^https?:$/.test(u.protocol)||u.username||u.password||/\.(?:m3u8?|mpd|ts|m4s|ism|isml|f4m|mjpeg)(?:\/|$)/i.test(u.pathname))return '';
  u.hash='';return u.href;
 }catch{return ''}
}
function videoSource31(el,base,live,allowBlob){
 const tag=el.tagName;
 if(tag==='A'){
  const href=videoAddress31(el.getAttribute('href'),base,allowBlob);
  return href&&(videoExt31.test(new URL(href).pathname)||videoMime31.test(el.type))?href:'';
 }
 if(tag!=='VIDEO'||el.srcObject||el.mediaKeys)return '';
 const urls=[live&&el.currentSrc,el.getAttribute('src'),el.getAttribute('data-src')];
 for(const s of el.querySelectorAll('source')){
  if(s.type&&!videoMime31.test(s.type))continue;
  urls.push(s.getAttribute('src'),s.getAttribute('data-src'));
 }
 for(const raw of urls){
  const url=videoAddress31(raw,base,allowBlob);
  if(url)return url;
 }
 return '';
}
function videoType31(file){
 return file instanceof Blob&&file.size>0&&file.size<=maxVideo31&&videoMime31.test(file.type);
}
async function downloadVideo31(url,signal){
 const stop=AbortSignal.timeout(120000);
 const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:signal?AbortSignal.any([signal,stop]):stop});
 const mime=(r.headers.get('content-type')||'').split(';')[0].toLowerCase();
 if(r.status!==200||!r.body||Number(r.headers.get('content-length'))>maxVideo31||(!videoMime31.test(mime)&&mime&&mime!=='application/octet-stream')){
  await r.body?.cancel();throw Error('無法取得完整影片');
 }
 const reader=r.body.getReader(),chunks=[];
 let size=0;
 for(;;){
  const {value,done}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>maxVideo31){await reader.cancel();throw Error('影片超過 128 MB')}
  chunks.push(value);
 }
 const ext=new URL(url).pathname.split('.').pop().toLowerCase();
 const type=videoMime31.test(mime)?mime:({mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm',ogv:'video/ogg'})[ext];
 const file=new Blob(chunks,{type});
 if(!videoType31(file))throw Error('影片格式不支援');
 return file;
}
// Keep CDN query strings in memory. They are part of some image addresses.
function pixImage28(raw,base){
 try{
  if(!raw||typeof raw!=='string'||raw.length>8192)return '';
  const u=new URL(raw,base);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!/(^|\.)(pixnoy\.com|cdninstagram\.com|fbcdn\.net)$/.test(u.hostname))return '';
  if(/^\/(?:cdn-cgi|login|oauth|accounts|api|profile|post)(?:\/|$)/i.test(u.pathname))return '';
  u.hash='';return u.href;
 }catch{return ''}
}
function pixPageURL28(raw,base){
 try{
  const u=new URL(raw,base);
  if(u.protocol!=='https:'||u.username||u.password||u.port||! /^(www\.)?pixnoy\.com$/.test(u.hostname))return '';
  const path=u.pathname.match(/^\/(profile\/[a-z0-9_.]{1,30}|post\/[a-z0-9_-]{1,60})\/?$/i);
  return path?'https://www.pixnoy.com/'+path[1]+'/':'';
 }catch{return ''}
}

function pixVideo31(el,base,live){
 const url=pixImage28(videoSource31(el,base,live,false));
 if(!url)return null;
 return {url,type:'video',name:(el.getAttribute('title')||el.getAttribute('aria-label')||el.getAttribute('download')||'影片').slice(0,115)};
}

 // A single, user-initiated handoff. No background tab or cross-tab listener.
const pb30='https://eltos00.github.io/world-photobook/private-browser/';
const slot30='pix30-transfer';
const canMove30=typeof GM_setValue==='function'&&typeof GM_getValue==='function'&&typeof GM_deleteValue==='function';
if(canMove30){
 for(const k of ['pix29-link','pix29-request','pix29-result','pix29-copy','pix29-file']){
  if(GM_getValue(k,null)!=null)GM_deleteValue(k);
 }
 const old=GM_getValue(slot30,null);
 if(old&&!(old.until>Date.now()))GM_deleteValue(slot30);
}
if(location.origin==='https://www.pixnoy.com'){
 if(!canMove30||!document.body)return;
 const blocked=()=>/^(Just a moment|Attention Required)/i.test(document.title)||!!document.querySelector('#challenge-running,#challenge-stage,form#challenge-form');
 const action=document.createElement('button');
 action.id='pb-take30';action.type='button';
 action.style.cssText='all:initial;position:fixed!important;right:max(8px,env(safe-area-inset-right))!important;bottom:max(76px,env(safe-area-inset-bottom))!important;z-index:2147483646!important;display:block!important;background:#4940ca!important;border-radius:16px!important;padding:13px 16px!important;color:white!important;cursor:pointer!important;font:600 15px/1.4 system-ui,sans-serif!important;box-shadow:0 4px 12px #24274440!important';
 const label='收錄到 PB';
 function mount(){
  if(blocked()){action.remove();return}
  if(!action.isConnected){action.textContent=label;document.body.append(action)}
  // Leave the older universal collector available on other sites.
  const legacy=document.getElementById('pb-media22');
  if(legacy&&legacy.title.includes('Private Browser'))legacy.style.setProperty('display','none','important');
 }
 mount();
 const observer=new MutationObserver(mount);
 observer.observe(document.body,{childList:true});
 if(document.head)observer.observe(document.head,{childList:true,subtree:true});
 window.addEventListener('pageshow',()=>{action.disabled=false;action.textContent=label;mount()});
 async function loaded(img,limit){
  if(!img.complete||!(img.naturalWidth>=56&&img.naturalHeight>=56)||limit<1024||img.naturalWidth*img.naturalHeight>12000000)return '';
  // Only pixels already readable by this page. Tainted canvases are rejected.
  const canvas=document.createElement('canvas');
  try{
   canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
   canvas.getContext('2d').drawImage(img,0,0);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   if(!blob?.size||blob.size*1.34+50>limit)return '';
   return await new Promise(resolve=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>resolve('');reader.readAsDataURL(blob);
   });
  }catch{return ''}finally{canvas.width=0;canvas.height=0}
 }
 action.onclick=async e=>{
  if(!e.isTrusted||action.disabled||blocked())return;
  e.preventDefault();e.stopPropagation();action.disabled=true;
  const before=location.href,root=document.querySelector('main,[role=main]')||document.body;
  const items=[],seen=new Set();
  let left=8*1024*1024;
  try{
   for(const img of root.querySelectorAll('img,video,a[href]')){
    if(items.length>=150)break;
    if(img.closest('header,footer,nav,aside,[hidden],[aria-hidden="true"],.avatar,.logo,.related,.advertisement')||!img.getClientRects().length)continue;
    if(getComputedStyle(img).visibility==='hidden'||(img.checkVisibility&&!img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})))continue;
    const rect=img.getBoundingClientRect();
    const movie=pixVideo31(img,before,true);
    if(movie&&!seen.has(movie.url)){
     seen.add(movie.url);items.push(movie);
     action.textContent='整理中 · '+items.length+' 項';
    }
    if(movie||img.tagName==='A'||rect.width<56||rect.height<56)continue;
    const raw=img.tagName==='VIDEO'?img.poster:(img.currentSrc||img.src);
    if(!raw||seen.has(raw)||/\/(loading|avatar|blank|logo|placeholder)\./i.test(raw))continue;
    const post=pixPageURL28(img.closest('a[href]')?.href||'');
    if(post.includes('/profile/'))continue;
    const url=pixImage28(raw,location.href);
    const copy=await loaded(img,Math.min(left,4*1024*1024));
    if(!url&&!copy)continue;
    left-=copy.length;seen.add(raw);
    items.push({url,copy,post:post.includes('/post/')?post:'',name:(img.alt||'').slice(0,115)});
    action.textContent='整理中 · '+items.length;
   }
   if(before!==location.href||blocked())throw Error('頁面已變更，請重試');
   if(!items.length)throw Error('無可讀檔案，請先開貼文');
   const id=crypto.randomUUID();
   const batch={id,until:Date.now()+300000,url:pixPageURL28(location.href),title:document.title.slice(0,160),items};
   GM_setValue(slot30,batch);
   if(GM_getValue(slot30,null)?.id!==id)throw Error('暫存失敗，請重試');
   action.textContent='回到 PB · '+items.length+' 項';
   location.assign(pb30+'?pixnoy=1&recover=31#take='+id);
  }catch(err){
   action.textContent=err.message?.startsWith('無可讀')?err.message:'未能帶回，請重試';
   action.disabled=false;setTimeout(()=>{if(!action.disabled)action.textContent=label},3500);
  }
 };
 return;
}
if(location.origin!==new URL(pb30).origin||!location.pathname.startsWith(new URL(pb30).pathname))return;
if(canMove30){
 const mark=()=>{if(document.documentElement.dataset.pbVideo31!=='ready')document.documentElement.dataset.pbVideo31='ready';if(document.documentElement.dataset.pbSingle30!=='ready')document.documentElement.setAttribute('data-pb-single30','ready')};
 mark();document.addEventListener('pb-pix-check',mark);
 document.addEventListener('pb-pix-take30',e=>{
  if(typeof e.detail!=='string'||!/^[-a-f0-9]{36}$/.test(e.detail))return;
  const batch=GM_getValue(slot30,null);
  if(!batch||batch.id!==e.detail||!(batch.until>Date.now()))return;
  document.dispatchEvent(new CustomEvent('pb-pix-batch30-'+batch.id,{detail:JSON.stringify(batch)}));
 });
 document.addEventListener('pb-pix-done30',e=>{
  if(typeof e.detail==='string'&&GM_getValue(slot30,null)?.id===e.detail)GM_deleteValue(slot30);
 });
}

 const active=new Set();
 function ready(){document.documentElement.setAttribute('data-pb-pixnoy','1')}
 ready();document.addEventListener('pb-pix-check',ready);
 document.addEventListener('pb-pix-request',e=>{
  if(typeof e.detail!=='string'||e.detail.length>12000)return;
  let msg;
  try{msg=JSON.parse(e.detail)}catch{return}
  if(!msg||typeof msg.id!=='string'||!/^[a-f0-9-]{36}$/.test(msg.id)||active.has(msg.id))return;
  const url=msg.kind==='page'?pixPageURL28(msg.url):['image','video'].includes(msg.kind)?pixImage28(msg.url):'';
  if(!url||url!==msg.url)return;
  active.add(msg.id);
  async function reply(status,payload=''){
   if(!active.delete(msg.id))return;
   document.dispatchEvent(new CustomEvent('pb-pix-response-'+msg.id,{detail:JSON.stringify({status,payload})}));
  }
  const page=msg.kind==='page',video=msg.kind==='video';
  if(active.size>5){reply(429);return}
  const limit=video?maxVideo31:(page?5:24)*1024*1024;
  try{
   const req=GM_xmlhttpRequest({
    method:'GET',url,anonymous:true,redirect:'error',timeout:video?120000:20000,responseType:page?'text':'blob',
    onprogress:r=>{if(r.loaded>limit){reply(413);req.abort()}},
    onerror:()=>reply(0),onabort:()=>reply(0),ontimeout:()=>reply(408),
    onload:async r=>{
     if(r.status!==200){reply(r.status);return}
     if(r.finalUrl&&(page?pixPageURL28(r.finalUrl)!==url:!pixImage28(r.finalUrl))){reply(403);return}
     if(page){
      const html=r.responseText||r.response;
      if(typeof html!=='string'||html.length>limit){reply(413);return}
      reply(200,html);return;
     }
     const blob=r.response;
     if(video){
      if(!blob?.size||blob.size>limit||!videoMime31.test(blob.type)){reply(415);return}
      try{
       // Keep messages small on Firefox. No video bytes go to script storage.
       for(let n=0;n<blob.size;n+=524288){
        const chunk=await new Promise((resolve,reject)=>{
         const reader=new FileReader();reader.onerror=reject;reader.onload=()=>resolve(reader.result.split(',')[1]);
         reader.readAsDataURL(blob.slice(n,n+524288));
        });
        if(!active.has(msg.id))return;
        document.dispatchEvent(new CustomEvent('pb-pix-response-'+msg.id,{detail:JSON.stringify({status:206,payload:chunk})}));
       }
       reply(200,JSON.stringify({size:blob.size,type:blob.type}));
      }catch{reply(0)}
      return;
     }
     if(!blob?.size||blob.size>limit||!/^image\/(png|jpeg|webp|avif|gif|bmp)$/i.test(blob.type)){reply(415);return}
     const reader=new FileReader();
     reader.onload=()=>reply(200,reader.result);reader.onerror=()=>reply(0);reader.readAsDataURL(blob);
    }
   });
  }catch{reply(0)}
 });
})();
