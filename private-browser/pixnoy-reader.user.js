// ==UserScript==
// @name         Private Browser · Pixnoy 站內看圖
// @namespace    https://eltos00.github.io/world-photobook/private-browser/
// @version      3.0.0
// @description  點「收錄到 PB」將當頁可讀圖片帶回 Private Browser，無需分頁配對。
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
   for(const img of root.querySelectorAll('img,video[poster]')){
    if(items.length>=150)break;
    if(img.closest('header,footer,nav,aside,[hidden],[aria-hidden="true"],.avatar,.logo,.related,.advertisement')||!img.getClientRects().length)continue;
    if(getComputedStyle(img).visibility==='hidden'||(img.checkVisibility&&!img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})))continue;
    const rect=img.getBoundingClientRect();
    if(rect.width<56||rect.height<56)continue;
    const raw=img.poster||img.currentSrc||img.src;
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
   if(!items.length)throw Error('無可讀圖片，請先開貼文');
   const id=crypto.randomUUID();
   const batch={id,until:Date.now()+300000,url:pixPageURL28(location.href),title:document.title.slice(0,160),items};
   GM_setValue(slot30,batch);
   if(GM_getValue(slot30,null)?.id!==id)throw Error('暫存失敗，請重試');
   action.textContent='回到 PB · '+items.length+' 張';
   location.assign(pb30+'?pixnoy=1&recover=30#take='+id);
  }catch(err){
   action.textContent=err.message?.startsWith('無可讀')?err.message:'未能帶回，請重試';
   action.disabled=false;setTimeout(()=>{if(!action.disabled)action.textContent=label},3500);
  }
 };
 return;
}
if(location.origin!==new URL(pb30).origin||!location.pathname.startsWith(new URL(pb30).pathname))return;
if(canMove30){
 const mark=()=>{if(document.documentElement.dataset.pbSingle30!=='ready')document.documentElement.setAttribute('data-pb-single30','ready')};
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
  const url=msg.kind==='page'?pixPageURL28(msg.url):msg.kind==='image'?pixImage28(msg.url):'';
  if(!url||url!==msg.url)return;
  active.add(msg.id);
  async function reply(status,payload=''){
   if(!active.delete(msg.id))return;
   document.dispatchEvent(new CustomEvent('pb-pix-response-'+msg.id,{detail:JSON.stringify({status,payload})}));
  }
  const page=msg.kind==='page';
  if(active.size>5){reply(429);return}
  const limit=(page?5:24)*1024*1024;
  try{
   const req=GM_xmlhttpRequest({
    method:'GET',url,anonymous:true,redirect:'error',timeout:20000,responseType:page?'text':'blob',
    onprogress:r=>{if(r.loaded>limit){reply(413);req.abort()}},
    onerror:()=>reply(0),onabort:()=>reply(0),ontimeout:()=>reply(408),
    onload:r=>{
     if(r.status!==200){reply(r.status);return}
     if(r.finalUrl&&(page?pixPageURL28(r.finalUrl)!==url:!pixImage28(r.finalUrl))){reply(403);return}
     if(page){
      const html=r.responseText||r.response;
      if(typeof html!=='string'||html.length>limit){reply(413);return}
      reply(200,html);return;
     }
     const blob=r.response;
     if(!blob?.size||blob.size>limit||!/^image\/(png|jpeg|webp|avif|gif|bmp)$/i.test(blob.type)){reply(415);return}
     const reader=new FileReader();
     reader.onload=()=>reply(200,reader.result);reader.onerror=()=>reply(0);reader.readAsDataURL(blob);
    }
   });
  }catch{reply(0)}
 });
})();
