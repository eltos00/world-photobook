// ==UserScript==
// @name         Private Browser · Pixnoy 站內看圖
// @namespace    https://eltos00.github.io/world-photobook/private-browser/
// @version      1.0.0
// @description  在 Private Browser 內讀取 Pixnoy 公開帳號、貼文和圖片。不傳登入資料，不會代替原站驗證。
// @match        https://eltos00.github.io/world-photobook/private-browser/*
// @connect      pixnoy.com
// @connect      cdninstagram.com
// @connect      fbcdn.net
// @grant        GM_xmlhttpRequest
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
  function reply(status,payload=''){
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
