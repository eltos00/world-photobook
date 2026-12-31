// ==UserScript==
// @name         Private Browser · Pixnoy 站內看圖
// @namespace    https://eltos00.github.io/world-photobook/private-browser/
// @version      2.0.0
// @description  讀取公開圖片，或手動連接已驗證的 Pixnoy 分頁 30 分鐘，讓此分頁顯示指定帳號及貼文。
// @match        https://eltos00.github.io/world-photobook/private-browser/*
// @match        https://www.pixnoy.com/*
// @connect      pixnoy.com
// @connect      cdninstagram.com
// @connect      fbcdn.net
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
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

 // Optional pairing of one deliberately selected Pixnoy tab. The public page
// continues to run there, including any interactive verification.
function pairTabs29(){
 const source=location.origin==='https://www.pixnoy.com';
 if(typeof GM_getValue!=='function'||typeof GM_addValueChangeListener!=='function')return;
 const LINK='pix29-link',ASK='pix29-request',ANSWER='pix29-result',TAB='pb-pix-tab29';
 const COPY='pix29-copy',FILE='pix29-file';
 const read=k=>GM_getValue(k,null);
 const valid=v=>v&&typeof v.id==='string'&&v.until>Date.now();
 const uuid=()=>crypto.randomUUID();
 const send=(k,v)=>{
  GM_setValue(k,v);
  setTimeout(()=>{if(read(k)?.id===v.id)GM_deleteValue(k)},Math.max(0,v.until-Date.now())+100);
 };
 const link=()=>{
  const x=read(LINK);
  return valid(x)?x:null;
 };
 const clean=()=>{
  for(const k of [LINK,ASK,ANSWER,COPY,FILE])if(read(k)&&!valid(read(k)))GM_deleteValue(k);
 };
 clean();
 function disconnect(){
  GM_deleteValue(LINK);GM_deleteValue(ASK);GM_deleteValue(ANSWER);GM_deleteValue(COPY);GM_deleteValue(FILE);
 }
 if(source){
  if(location.pathname!=='/'&&!pixPageURL28(location.href))return;
  const selected=()=>!!link()&&sessionStorage.getItem(TAB)===link()?.id;
  const challenge=()=>/^(Just a moment|Attention Required)/i.test(document.title)||!!document.querySelector('#challenge-running,#challenge-stage,form#challenge-form');
  if(challenge())return;
  const button=document.createElement('button');
  button.type='button';button.id='pb-pair29';
  button.style.cssText='all:initial;position:fixed!important;right:max(8px,env(safe-area-inset-right))!important;bottom:max(76px,env(safe-area-inset-bottom))!important;z-index:2147483646!important;display:block!important;background:#4940ca!important;border-radius:16px!important;padding:13px 16px!important;color:white!important;cursor:pointer!important;font:600 15px/1.4 system-ui,sans-serif!important;box-shadow:0 4px 12px #24274440!important';
  function label(){
   button.textContent=selected()?'已連接 · 中斷':'連接此分頁';
  }
  label();document.body.append(button);
  button.onclick=e=>{
   if(!e.isTrusted||challenge())return;
   e.preventDefault();e.stopPropagation();
   if(selected()){disconnect();sessionStorage.removeItem(TAB);label();return}
   if(!confirm('連接 Private Browser？接下來 30 分鐘，此分頁會開啟你在 Private Browser 搜尋的 Pixnoy 公開帳號或貼文，回傳頁面標題、圖片及貼文連結。可隨時中斷。'))return;
   disconnect();
   const id=uuid();sessionStorage.setItem(TAB,id);
   send(LINK,{id,until:Date.now()+1800000});
   label();button.textContent='已連接，請切回 Private Browser';
   setTimeout(label,5000);
  };
  function items(){
   const out=[],seen=new Set();
   const main=document.querySelector('main,[role=main]')||document.body;
   for(const img of main.querySelectorAll('img,video[poster]')){
    if(img.closest('header,footer,nav,aside,[hidden],.avatar,.logo,.related,.advertisement')||!img.getClientRects().length)continue;
    if(getComputedStyle(img).visibility==='hidden'||(img.checkVisibility&&!img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})))continue;
    const rect=img.getBoundingClientRect();
    if(rect.width<56||rect.height<56)continue;
    const url=pixImage28(img.poster||img.currentSrc||img.src,location.href);
    if(!url||seen.has(url)||/\/(?:loading|avatar|blank|logo|placeholder)\./i.test(new URL(url).pathname))continue;
    const post=pixPageURL28(img.closest('a[href]')?.href||'');
    if(post.includes('/profile/'))continue;
    out.push({url,post:post.includes('/post/')?post:'',name:(img.alt||'').slice(0,115)});
    seen.add(url);if(out.length>=150)break;
   }
   return out;
  }
  // Retry only pictures still on the connected page and readable by canvas.
  // Never load an arbitrary URL from a copy request.
  GM_addValueChangeListener(COPY,async()=>{
   const req=read(COPY);
   if(!selected()||!valid(req)||req.link!==link()?.id||challenge())return;
   const current=()=>selected()&&valid(req)&&req.id===read(COPY)?.id&&req.link===link()?.id;
   let payload='';
   try{
    const img=Array.from(document.images).find(el=>(el.currentSrc||el.src)===req.url&&el.complete&&el.naturalWidth>15);
    if(img&&img.naturalWidth*img.naturalHeight<=12000000&&items().some(x=>x.url===req.url)){
     const canvas=document.createElement('canvas');
     canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
     canvas.getContext('2d').drawImage(img,0,0);
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
     if(blob?.size&&blob.size<=4*1024*1024){
      payload=await new Promise(resolve=>{
       const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>resolve('');r.readAsDataURL(blob);
      });
     }
    }
   }catch{}
   if(!current())return;
   send(FILE,{id:req.id,link:req.link,until:Date.now()+12000,payload});
  });
  let working='';
  async function handle(){
   const req=read(ASK);
   if(!selected()||!valid(req)||req.link!==link()?.id||working===req.id||!pixPageURL28(req.url)||req.url!==pixPageURL28(req.url)||challenge())return;
   const current=()=>selected()&&valid(req)&&req.id===read(ASK)?.id&&req.link===link()?.id;
   working=req.id;
   function answer(status,images=[]){
    if(!current())return;
    GM_deleteValue(ASK);
    send(ANSWER,{id:req.id,link:req.link,until:Date.now()+90000,status,items:images,title:document.title.slice(0,160)});
    working='';label();
   }
   if(pixPageURL28(location.href)!==req.url){
    // A redirect to a different page must not create a navigation loop.
    if(sessionStorage.getItem(TAB+'-request')===req.id){answer('redirect');return}
    sessionStorage.setItem(TAB+'-request',req.id);
    location.assign(req.url);return;
   }
   button.textContent='正在讀取圖片…';
   let batch=[],stable=0;
   for(let n=0;n<18;n++){
    await new Promise(r=>setTimeout(r,350));
    if(!current()){working='';label();return}
    if(challenge()||pixPageURL28(location.href)!==req.url){answer('verify');return}
    const next=items();
    stable=next.length===batch.length?stable+1:0;
    batch=next;
    if(batch.length&&stable>=2)break;
   }
   answer(batch.length?'ok':'empty',batch);
  }
  GM_addValueChangeListener(ASK,()=>handle());
  GM_addValueChangeListener(LINK,label);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){label();handle()}});
  window.addEventListener('pageshow',handle);
  handle();return;
 }
 if(location.origin!=='https://eltos00.github.io'||!location.pathname.startsWith('/world-photobook/private-browser/'))return;
 let copying,queue=Promise.resolve();
 GM_addValueChangeListener(FILE,()=>{
  const f=read(FILE);
  if(copying&&valid(f)&&f.id===copying.id&&f.link===link()?.id)copying.finish(f.payload);
 });
 copyOnTab29=url=>{
  const selected=link()?.id;
  if(!selected)return Promise.resolve('');
  queue=queue.then(()=>new Promise(resolve=>{
   if(link()?.id!==selected){resolve('');return}
   const id=uuid(),until=Date.now()+4500;
   function finish(data){
    clearTimeout(timer);copying=null;
    if(read(COPY)?.id===id)GM_deleteValue(COPY);
    if(read(FILE)?.id===id)GM_deleteValue(FILE);
    resolve(data);
   }
   const timer=setTimeout(()=>finish(''),4600);
   copying={id,finish};send(COPY,{id,link:selected,url,until});
  }));
  return queue;
 };
 const status=()=>document.documentElement.setAttribute('data-pb-tab29',link()?'linked':'ready');
 const reply=(id,status,data={})=>{
  document.dispatchEvent(new CustomEvent('pb-pix-tab-result-'+id,{detail:JSON.stringify({status,...data})}));
 };
 let pending;
 function receive(){
  status();
  const res=read(ANSWER);
  if(!pending)return;
  if(!valid(pending)||pending.link!==link()?.id){reply(pending.id,'disconnected');pending=null;return}
  if(!valid(res)||res.id!==pending.id||res.link!==pending.link)return;
  pending=null;GM_deleteValue(ANSWER);
  reply(res.id,res.status,{title:res.title,items:res.items});
 }
 document.addEventListener('pb-pix-check',status);
 document.addEventListener('pb-pix-disconnect',()=>{disconnect();receive()});
 document.addEventListener('pb-pix-tab-cancel',e=>{
  if(pending?.id!==e.detail)return;
  if(read(ASK)?.id===e.detail)GM_deleteValue(ASK);
  pending=null;
 });
 document.addEventListener('pb-pix-tab-search',e=>{
  if(typeof e.detail!=='string'||e.detail.length>350)return;
  let req;try{req=JSON.parse(e.detail)}catch{return}
  if(!req||!/^[a-f0-9-]{36}$/.test(req.id)||!pixPageURL28(req.url)||pixPageURL28(req.url)!==req.url)return;
  const l=link();if(!l){reply(req.id,'disconnected');return}
  pending={id:req.id,url:req.url,link:l.id,until:Date.now()+90000};
  send(ASK,pending);
 });
 GM_addValueChangeListener(ANSWER,receive);
 GM_addValueChangeListener(LINK,receive);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)receive()});
 window.addEventListener('pageshow',receive);
 status();
}
let copyOnTab29;
pairTabs29();
if(location.origin==='https://www.pixnoy.com')return;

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
   if(msg.kind==='image'&&status!==200&&status!==429&&copyOnTab29){
    try{
     const copy=await copyOnTab29(url);
     if(copy){payload=copy;status=200}
    }catch{}
   }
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
