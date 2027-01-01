// ==UserScript==
// @name         Private Browser · 網頁圖片與 PDF 收錄
// @namespace    https://eltos00.github.io/world-photobook/private-browser/
// @version      1.4.0
// @description  在一般網頁右側顯示收錄，點選後可將微圖坊整本相簿或當頁圖片、影片與 PDF 存入 Private Browser。本機儲存，不上傳檔案。
// @match        https://*/*
// @match        http://*/*
// @exclude      https://eltos00.github.io/world-photobook/private-browser/*
// @run-at       document-end
// @noframes
// @grant        none
// ==/UserScript==
(function(){
 'use strict';
 if(self!==top||!document.body||!/^https?:$/.test(location.protocol)||document.getElementById('pb-media22'))return;
 const destination=new URL('https://eltos00.github.io/world-photobook/private-browser/?receive22=1&recover=33');
 if(location.origin===destination.origin&&location.pathname.startsWith(destination.pathname))return;
 // Preserve Bingfong's one-tap album collector.
 
(function(){
 'use strict';
 if(self!==top||location.origin!=='https://bingfong.com')return;
 const thread=/^\/thread-\d+-/.test(location.pathname)||
  (location.pathname==='/forum.php'&&new URLSearchParams(location.search).get('mod')==='viewthread');
 const listPage=/^\/forum-/.test(location.pathname)||(location.pathname==='/forum.php'&&['forumdisplay','pic'].includes(new URLSearchParams(location.search).get('mod')));
 if(!(thread||listPage)||document.getElementById('pb-collect-here'))return;
 const destination='https://eltos00.github.io/world-photobook/private-browser/?receive19=1&recover=23';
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
// Only explicit, visible media elements and links. Never inspect page scripts,
// cookies, form values, canvas-based viewers, or child browsing contexts.
function v2Album32(raw){
 try{
  const u=new URL(raw);
  return /^https:\/\/(?:www\.)?v2ph\.com$/.test(u.origin)&&/^\/album\/[\w-]+\.html\/?$/i.test(u.pathname);
 }catch{return false}
}
function v2Photo32(raw,base){
 if(!raw)return '';
 try{
  const u=new URL(raw,base);
  if(u.origin!=='https://cdn.v2ph.com'||u.username||u.password||!/^\/photos\/[\w.-]+\.(?:jpe?g|webp|png|avif)$/i.test(u.pathname))return '';
  u.hash='';return u.href;
 }catch{return ''}
}
function mediaOnPage(root,base,live){
 const entries=new Map(),album=v2Album32(base);
 function add(raw,type,caption=''){
  if(!raw||entries.size>=1500)return;
  let u;try{u=new URL(raw,base)}catch{return}
  if(u.username||u.password||!['https:','http:','blob:','data:'].includes(u.protocol))return;
  if(u.protocol==='data:'&&!/^data:(image\/(?:jpe?g|png|gif|webp|avif|bmp)|application\/pdf)[;,]/i.test(raw))return;
  if(u.protocol==='blob:'&&u.origin!==new URL(base).origin)return;
  u.hash='';
  if(entries.has(u.href))return;
  let name=caption.trim()||(!/^blob:|^data:/.test(u.href)?u.pathname.split('/').pop():'');
  try{name=decodeURIComponent(name)}catch{}
  entries.set(u.href,{url:u.href,type,name:(name||(type==='pdf'?'PDF 文件':type==='video'?'影片 '+(entries.size+1):'圖片 '+(entries.size+1))).slice(0,115)});
 }
 for(const el of root.querySelectorAll('img,a[href],embed,object,iframe,video,[style*="background"]')){
  if(el.closest('[hidden],[aria-hidden="true"],noscript,template'))continue;
  if(live&&(!el.getClientRects().length||getComputedStyle(el).visibility==='hidden'||(el.checkVisibility&&!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))))continue;
  const attr=k=>el.getAttribute(k)||'';
  if(album){
   // V2PH mixes a site logo and related album cards into each page.
   if(!el.matches('img.album-photo,.album-photo img,.photos-list img')||el.closest('.card,.album-photos,nav,header,footer,aside'))continue;
   const url=[live&&el.currentSrc,attr('data-src'),attr('data-original'),attr('data-lazy-src'),attr('src')].map(raw=>v2Photo32(raw,base)).find(Boolean);
   if(url)add(url,'img',attr('alt')||'相片 '+(entries.size+1));
   continue;
  }
  const video=videoSource31(el,base,live,live);
  if(video)add(video,'video',attr('title')||attr('aria-label')||attr('download')||(el.tagName==='A'?el.textContent:''));
  if(el.tagName==='IMG'){
   if(live&&el.complete&&el.naturalWidth>0&&Math.min(el.naturalWidth,el.naturalHeight)<16&&!attr('data-src')&&!attr('data-original'))continue;
   const actual=(live&&el.currentSrc)||attr('src');
   const lazy=attr('data-src')||attr('data-original')||attr('data-lazy-src');
   add(lazy&&(!actual||/^(?:data:image|.*\/(?:loading|placeholder|blank)\.)/i.test(actual))?lazy:actual,'img',attr('alt'));
  }else if(el.tagName==='VIDEO'&&!video)add(attr('poster'),'img');
  else if(['A','IFRAME','OBJECT','EMBED'].includes(el.tagName)){
   const url=attr('href')||attr('data')||attr('src');
   if(/\.pdf(?:[?#]|$)/i.test(url)||/^application\/pdf/i.test(attr('type'))||/\.pdf$/i.test(attr('download'))||/^(?:data:application\/pdf|blob:)/i.test(url)&&/pdf/i.test(el.textContent+attr('title'))||/[?&](?:format|type|file)=[^&#]*pdf(?:&|$)/i.test(url))
    add(url,'pdf',attr('download')||attr('title')||el.textContent);
  }
  const bg=el.style?.backgroundImage||'';
  for(const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g))add(m[1],'img');
 }
 if(live&&document.contentType==='application/pdf')add(base,'pdf',document.title);
 return [...entries.values()];
}

 // All album page requests stay on the V2PH origin. Only the currently
// requested page's ordered photo IDs and individual image files cross the port.
function v2Info33(root,base){
 const current=new URL(base);
 let last=Number(current.searchParams.get('page'))||1,total=0;
 for(const link of root.querySelectorAll('.pagination a[href]')){
  let u;try{u=new URL(link.getAttribute('href'),base)}catch{continue}
  if(u.origin!==current.origin||u.pathname!==current.pathname)continue;
  const page=Number(u.searchParams.get('page')||1);
  if(Number.isSafeInteger(page)&&page>last)last=page;
 }
 for(const dd of root.querySelectorAll('dl dd')){
  const n=dd.textContent.trim().replace(/,/g,'').match(/^(\d+)\s*(?:張|张|枚|photos?|pictures?|images?)$/i);
  if(n){total=Number(n[1]);break}
 }
 return {id:current.pathname.split('/')[2].slice(0,-5),last,total};
}
async function v2Blob33(url){
 const src=v2Photo32(url,location.href);
 if(!src)throw Error('image');
 const res=await fetch(src,{mode:'cors',credentials:'omit',referrerPolicy:'strict-origin-when-cross-origin',
  redirect:'error',cache:'no-store',signal:AbortSignal.timeout(28000)});
 if(res.status===429)throw Error('limit');
 if(res.status!==200||Number(res.headers.get('content-length'))>48*1024*1024)throw Error('image');
 const blob=await res.blob();
 if(!blob.size||blob.size>48*1024*1024||!/^image\/(jpeg|png|webp|avif)$/i.test(blob.type))throw Error('image');
 return blob;
}
function v2Source33(base,initial,list){
 const start=new URL(base),info=v2Info33(document,base);
 // On phones there may be only a Next link. Estimates are for display
 // only. Each response determines which actual page numbers are reachable.
 info.mobile=!!document.querySelector('.pagination.justify-content-between')||
  (!!document.querySelector('.pagination')&&!document.querySelector('.pagination .active'));
 info.estimate=info.mobile&&initial===1&&info.total&&list.length?Math.ceil(info.total/list.length):0;
 let page=0,photos=[],busy=false;
 async function request(data){
  if(busy)throw Error('busy');
  const n=data.page;
  if(!Number.isSafeInteger(n)||n<1||n>info.last)throw Error('page');
  busy=true;
  try{
   if(data.action==='image'){
    if(n!==page||!Number.isSafeInteger(data.index)||!photos[data.index])throw Error('image');
    return {blob:await v2Blob33(photos[data.index].url)};
   }
   if(data.action!=='page')throw Error('page');
   let rows;
   if(n===initial)rows=list;
   else{
    // Never accept a URL, arbitrary query string or credentials from the other tab.
    const u=new URL(start.pathname,start.origin);
    if(n!==1)u.searchParams.set('page',n);
    if(start.searchParams.has('hl'))u.searchParams.set('hl',start.searchParams.get('hl'));
    const r=await fetch(u,{mode:'same-origin',credentials:'same-origin',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(22000)});
    if(r.status===429)throw Error('limit');
    if(r.type==='opaqueredirect'||[401,403].includes(r.status))throw Error('login');
    if(!r.ok||!r.headers.get('content-type')?.includes('text/html'))throw Error('page');
    const template=document.createElement('template');
    template.innerHTML=await r.text();
    const root=template.content;
    if(root.querySelector('.restricted-login-page,.restricted-login-form-card,#challenge-form,#challenge-running,form[action*="/login"] input[type=password]'))throw Error('login');
    const active=root.querySelector('.pagination .active')?.textContent.trim();
    if(active&&/^\d+$/.test(active)&&Number(active)!==n)throw Error('page');
    const extra=v2Info33(root,u.href);
    info.last=Math.max(info.last,extra.last);
    info.total=info.total||extra.total;
    rows=mediaOnPage(root,u.href,false);
   }
   if(!rows.length)throw Error('empty');
   page=n;photos=rows;
   return {ids:photos.map(x=>new URL(x.url).pathname.split('/').pop()),last:info.last,total:info.total};
  }finally{busy=false}
 }
 return {info,request};
}

 const pix=/^(www\.)?pixnoy\.com$/.test(location.hostname)&&location.protocol==="https:";
 const bf=document.getElementById('pb-collect-here');
 if(bf&&!document.querySelector('video,a[href*=".mp4" i],a[href*=".webm" i],a[href*=".pdf" i],a[type="application/pdf"],iframe[src*=".pdf" i],embed[type="application/pdf"],object[type="application/pdf"]'))return;
 const b=document.createElement('button');
 b.id='pb-media22';b.type='button';b.textContent=bf?'影音 / PDF':'收錄';
 b.title='將微圖坊整本相簿或當頁圖片、影片與 PDF 收錄至 Private Browser';
 b.style.cssText='all:initial;display:block!important;position:fixed!important;z-index:2147483646!important;right:max(7px,env(safe-area-inset-right))!important;top:'+(bf?'calc(43% + 60px)':'43%')+'!important;box-sizing:border-box!important;background:#483fcaed!important;border:1px solid #ffffff55!important;border-radius:17px!important;min-width:48px!important;padding:15px 8px!important;box-shadow:0 3px 14px #20203b33!important;color:white!important;text-align:center!important;font:600 15px/1.35 system-ui,sans-serif!important;cursor:pointer!important';
 document.body.append(b);
 // Scribd replaces its root containers during client-side navigation.
 if(/(^|\.)scribd\.com$/i.test(location.hostname)){
  const attach=()=>{
   if(!document.body||b.isConnected||document.getElementById(b.id))return;
   document.body.append(b);
  };
  const watch=new MutationObserver(attach);
  function observe(){
   watch.disconnect();
   if(document.body)watch.observe(document.body,{childList:true});
   attach();
  }
  const root=new MutationObserver(observe);
  root.observe(document.documentElement,{childList:true});
  addEventListener('pageshow',observe);
  observe();
 }
 b.addEventListener('click',e=>{
  if(!e.isTrusted||b.disabled)return;
  e.preventDefault();e.stopPropagation();
  const album=v2Album32(location.href);
  const page=Number(new URL(location.href).searchParams.get('page'))||1;
  const v2page=album&&Number.isSafeInteger(page)&&page>0?page:0;
  const title=album?(document.querySelector('meta[property="og:title"]')?.content||document.querySelector('h1')?.textContent||document.title).trim():document.title;
  const list=mediaOnPage(document,location.href,true);
  if(!list.length){alert(album?'這一頁沒有可收錄的相簿照片。請確認原站已顯示照片，再按收錄。':'這一頁沒有找到可收錄的圖片、影片或 PDF 連結。請先展開內容，或將檔案下載後匯入「我的收錄」。');return}
  const book=v2page?v2Source33(location.href,v2page,list):null;
  const source=location.origin;
  destination.hash=encodeURIComponent(source);
  const tab=window.open(destination.href,'_blank');
  if(!tab){alert('請允許這次開啟 Private Browser 分頁。');return}
  b.disabled=true;b.textContent='連線中';
  let timer;
  const reset=label=>{b.disabled=false;b.textContent=label};
  const wait=setTimeout(()=>{removeEventListener('message',connect);reset('重試')},45000);
  function connect(e){
   if(!e.isTrusted||e.source!==tab||e.origin!==destination.origin||e.data!=='pb-media-ready')return;
   clearTimeout(wait);removeEventListener('message',connect);
   const {port1,port2}=new MessageChannel();
   const finish=label=>{clearTimeout(timer);port1.close();reset(label)};
   const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>finish('收錄'),300000)};
   alive();reset(bf?'影音 / PDF':'收錄');
   const used=new Set();
   port1.onmessage=async e=>{
    alive();
    if(e.data?.done){finish(e.data.saved?'已存 '+e.data.saved:'收錄');return}
    if(book&&Number.isSafeInteger(e.data?.bookRequest)){
     const bookReply=e.data.bookRequest;
     try{port1.postMessage({bookReply,...await book.request(e.data)})}
     catch(err){port1.postMessage({bookReply,error:String(err.message).slice(0,80)})}
     return;
    }
    const n=e.data?.n;
    if(!Number.isInteger(n)||!list[n]||used.has(n))return;
    used.add(n);
    const {url,type}=list[n];
    if(type==='video'){
     try{port1.postMessage({n,blob:await downloadVideo31(url)})}
     catch{port1.postMessage({n,pixVideo:pix?pixImage28(url):''})}
     return;
    }
    if(album){
     // Fetch on the source site, using the browser's own origin referrer.
     // Do not forward album URLs, CDN parameters or credentials to the receiver.
     try{port1.postMessage({n,blob:await v2Blob33(url)})}
     catch{used.delete(n);port1.postMessage({n,v2Failed:true})}
     return;
    }
    // Reuse readable, already loaded pixels if the network URL expired.
    // Cross-origin images without CORS remain protected by canvas security.
    function loadedCopy(){
     const img=Array.from(document.images).find(el=>el.complete&&el.naturalWidth>15&&(el.currentSrc||el.src)===url);
     if(!img||img.naturalWidth*img.naturalHeight>12000000)return null;
     const canvas=document.createElement('canvas');
     canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
     canvas.getContext('2d').drawImage(img,0,0);
     return new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    }
    try{
     const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(28000)});
     const max=(type==='pdf'?96:48)*1024*1024;
     if(!res.ok||Number(res.headers.get('content-length'))>max)throw Error();
     const blob=await res.blob();
     if(blob.size>max||!blob.size)throw Error();
     if(type==='img'&&!/^image\/(?:jpeg|png|webp|gif|avif|bmp)$/i.test(blob.type))throw Error();
     if(type==='pdf'&&(await blob.slice(0,5).text())!=='%PDF-')throw Error();
     port1.postMessage({n,blob});return;
    }catch{}
    if(pix&&type==='img'){
     try{
      const copy=await loadedCopy();
      if(copy&&copy.size>0&&copy.size<=48*1024*1024){port1.postMessage({n,blob:copy});return}
     }catch{}
     const media=pixImage28(url);
     if(media){port1.postMessage({n,pixImage:media});return}
    }
    // Public CDN images often permit display but not script access. Only share
    // clean HTTPS image links for this fallback. Do not relay URL parameters.
    const u=new URL(url);
    const fallback=type==='img'&&u.protocol==='https:'&&!u.search&&u.origin!==source&&/\.(png|gif|jpe?g|webp|avif|bmp)$/i.test(u.pathname);
    port1.postMessage({n,publicImage:fallback?url:''});
   };
   tab.postMessage({type:'pb-media-list',pixVersion:pix?28:0,v2page,book:book?.info,collectorVersion:33,title:title.slice(0,160),items:list.map(({type,name})=>({type,name}))},destination.origin,[port2]);
  }
  addEventListener('message',connect);
 },true);
})();
