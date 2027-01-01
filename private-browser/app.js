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
function isVideo31(a,n){return a.videos?.includes(n)===true}
function mediaCount31(a){
 const videos=a.pages.filter((ok,i)=>ok&&isVideo31(a,i)).length;
 const images=a.pages.filter(Boolean).length-videos;
 return [images&&images+' 張圖片',videos&&videos+' 部影片'].filter(Boolean).join(' · ');
}
function checkVideo31(blob){
 if(!videoType31(blob))throw Error('影片格式或大小不支援');
 return new Promise((resolve,reject)=>{
  const v=document.createElement('video'),src=URL.createObjectURL(blob);
  const finish=ok=>{
   clearTimeout(timer);v.onloadeddata=v.onerror=v.onencrypted=null;
   v.removeAttribute('src');v.load();URL.revokeObjectURL(src);
   if(ok)resolve();else reject(Error('這個瀏覽器無法播放影片'));
  };
  const timer=setTimeout(()=>finish(false),18000);
  v.preload='auto';v.muted=true;v.playsInline=true;
  v.onloadeddata=()=>finish(v.videoWidth>0&&v.videoHeight>0&&Number.isFinite(v.duration)&&v.duration>0);
  v.onerror=v.onencrypted=()=>finish(false);
  v.src=src;
 });
}
function player31(parent,file,signal){
 const v=document.createElement('video');
 v.controls=true;v.playsInline=true;v.preload='metadata';v.className='movie31';
 const src=URL.createObjectURL(file);
 const stop=()=>{v.pause();v.removeAttribute('src');v.load();URL.revokeObjectURL(src);signal.removeEventListener('abort',stop)};
 signal.addEventListener('abort',stop,{once:true});
 v.onplay=()=>{for(const other of document.querySelectorAll('video.movie31'))if(other!==v)other.pause()};
 v.onerror=()=>{if(v.isConnected){v.replaceWith('影片無法播放');stop()}};
 v.src=src;parent.replaceChildren(v);
 return stop;
}
function savedVideo31(parent,key,n){
 const signal=controller.signal,slot=document.createElement('div');
 slot.className='slot31';slot.textContent='影片載入中…';parent.append(slot);
 async function load(){
  try{
   const cache=await caches.open(albumCache);
   const file=await (await cache.match(storedPath(key,n)))?.blob();
   if(signal.aborted||!slot.isConnected)return;
   if(!videoType31(file))throw Error();
   player31(slot,file,signal);
  }catch{slot.textContent='影片已移除或無法讀取'}
 }
 if(!window.IntersectionObserver){load();return}
 const observer=new IntersectionObserver(entries=>{
  if(entries.some(e=>e.isIntersecting)){observer.disconnect();load()}
 },{rootMargin:'400px'});
 observer.observe(slot);
 signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
}
async function previewVideo31(entry,read){
 if(!entry.preview31){
  entry.preview31=Promise.resolve(read(entry)).then(async result=>{
   const blob=result instanceof Response?await result.blob():result;
   if(!videoType31(blob))throw Error();
   return blob;
  }).catch(err=>{delete entry.preview31;throw err});
 }
 return entry.preview31;
}
function pixEnabled28(){
 document.dispatchEvent(new Event('pb-pix-check'));
 return document.documentElement.getAttribute('data-pb-pixnoy')==='1';
}
function pixRequest28(url,kind,signal){
 return new Promise((resolve,reject)=>{
  const id=crypto.randomUUID(),event='pb-pix-response-'+id;
  const end=()=>{clearTimeout(timer);document.removeEventListener(event,onMessage);signal.removeEventListener('abort',stop)};
  const stop=()=>{end();reject(Error('timeout'))};
  const chunks=[];
  let size=0;
  function onMessage(e){
   try{
    const {status,payload}=JSON.parse(e.detail);
    if(kind==='video'&&status===206){
     if(typeof payload!=='string'||payload.length>700000||chunks.length>=256)throw Error('413');
     const part=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));
     size+=part.length;if(size>maxVideo31)throw Error('413');
     chunks.push(part);return;
    }
    end();
    if(status!==200||typeof payload!=='string')throw Error(String(status));
    if(kind==='video'){
     const meta=JSON.parse(payload);
     if(size!==meta.size||!size||!videoMime31.test(meta.type))throw Error('415');
     resolve(new Blob(chunks,{type:meta.type}));
    }else resolve(payload);
   }catch(err){end();reject(err)}
  }
  const timer=setTimeout(stop,kind==='video'?140000:25000);
  if(signal.aborted)return stop();
  signal.addEventListener('abort',stop,{once:true});
  document.addEventListener(event,onMessage);
  document.dispatchEvent(new CustomEvent('pb-pix-request',{detail:JSON.stringify({id,kind,url})}));
 });
}
async function pixRead28(entry,signal=controller.signal){
 if(entry.type==='video'){
  const url=pixImage28(entry.url);
  if(!url)throw Error('無法讀取影片');
  if(document.documentElement.dataset.pbVideo31==='ready'){
   try{return await pixRequest28(url,'video',signal)}
   catch(error){if(signal.aborted||['413','403','401','429'].includes(error.message))throw error}
  }
  return downloadVideo31(url,signal);
 }
 if(imageType22(entry.file))return new Response(entry.file);
 const src=pixImage28(entry.url);
 if(!src)throw Error('無法辨識這張圖片的來源。');
 const opts={credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])};
 if(pixEnabled28()){
  try{
   const data=await pixRequest28(src,'image',signal);
   if(!/^data:image\/(jpeg|png|webp|avif|gif|bmp);base64,/i.test(data))throw Error();
   const file=await (await fetch(data,{signal})).blob();
   if(imageType22(file))return new Response(file);
  }catch{if(signal.aborted)throw Error('已停止讀取。')}
 }
 // The browser can cache a display-only image. saveSet verifies the local copy
 // with an image decode before counting it as saved.
 return fetch(src,{...opts,mode:'no-cors'});
}
async function pixDocument28(url,signal){
 if(!pixPageURL28(url))throw Error('path');
 let html;
 if(pixEnabled28())html=await pixRequest28(url,'page',signal);
 else{
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if(!response.ok)throw Error(String(response.status));
  if(Number(response.headers.get('content-length'))>5242880)throw Error('413');
  html=await response.text();
 }
 if(html.length>5242880)throw Error('413');
 if(/<title[^>]*>\s*(?:Just a moment|Attention Required)|id=["']challenge-running/i.test(html))throw Error('403');
 // Parse into an inert template. Never attach remote markup, scripts or frames.
 const tmp=document.createElement('template');tmp.innerHTML=html;
 const root=tmp.content,items=[],seen=new Set(),isPost=url.includes('/post/');
 const container=root.querySelector('main,[role=main]')||root;
 const title=(root.querySelector('title')?.textContent||'').trim().slice(0,160);
 for(const img of container.querySelectorAll('img,video,a[href]')){
  if(img.closest('nav,footer,aside,header,[hidden],.avatar,.logo,.related,.suggestions,.advertisement,[aria-hidden=true]'))continue;
  if(img.classList.contains('avatar')||img.classList.contains('logo'))continue;
  const movie=pixVideo31(img,url,false);
  if(movie&&!seen.has(movie.url)){items.push(movie);seen.add(movie.url);if(items.length>=150)break}
  if(movie||img.tagName==='A')continue;
  const attr=k=>img.getAttribute(k);
  if(img.tagName==='VIDEO'&&!attr('poster'))continue;
  if(['width','height'].some(k=>Number(attr(k))>0&&Number(attr(k))<60))continue;
  const raw=img.tagName==='VIDEO'?[attr('poster')]:[attr('data-src'),attr('data-original'),attr('data-lazy-src'),attr('poster'),attr('src'),(attr('srcset')||'').split(',').pop().trim().split(/\s+/)[0]];
  const src=raw.map(s=>pixImage28(s,url)).find(Boolean);
  if(!src||seen.has(src)||/\/(?:logo|loading|placeholder|blank|avatar)\./i.test(new URL(src).pathname))continue;
  const post=pixPageURL28(img.closest('a[href]')?.getAttribute('href')||'',url);
  if(!isPost&&post.includes('/profile/'))continue;
  items.push({url:src,name:(attr('alt')||'圖片 '+(items.length+1)).slice(0,115),type:'img',post:post.includes('/post/')?post:''});
  seen.add(src);
  if(items.length>=150)break;
 }
 if(!items.length)throw Error('empty');
 return {title,items};
}

function hasSingle30(){
 document.dispatchEvent(new Event('pb-pix-check'));
 return document.documentElement.dataset.pbSingle30==='ready';
}
function receivePix30(id,signal){
 return new Promise((resolve,reject)=>{
  const event='pb-pix-batch30-'+id;
  const stop=()=>{
   document.removeEventListener(event,receive);signal.removeEventListener('abort',fail);
   clearInterval(interval);clearTimeout(timeout);
  };
  const fail=()=>{stop();reject(Error('missing'))};
  function receive(e){
   if(typeof e.detail!=='string'||e.detail.length>12000000)return;
   try{
    const batch=JSON.parse(e.detail);
    if(batch.id!==id||!(batch.until>Date.now())||!Array.isArray(batch.items))return;
    const items=[];
    for(const row of batch.items.slice(0,150)){
     const url=pixImage28(row.url),post=pixPageURL28(row.post);
     if(row.type==='video'){
      if(url&&videoAddress31(url))items.push({url,type:'video',name:String(row.name||'影片').slice(0,115)});
      continue;
     }
     let file;
     if(typeof row.copy==='string'&&row.copy.startsWith('data:image/png;base64,')&&row.copy.length<=4194304){
      try{
       const bytes=Uint8Array.from(atob(row.copy.slice(22)),c=>c.charCodeAt(0));
       if(bytes.length>16&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)file=new Blob([bytes],{type:'image/png'});
      }catch{}
     }
     if(file||url)items.push({type:'img',url,file,name:String(row.name||'圖片 '+(items.length+1)).slice(0,115),post:post.includes('/post/')?post:''});
    }
    if(!items.length){fail();return}
    stop();
    document.dispatchEvent(new CustomEvent('pb-pix-done30',{detail:id}));
    resolve({items,url:pixPageURL28(batch.url)||pixRoot27,title:String(batch.title||'Pixnoy').slice(0,160)});
   }catch{fail()}
  }
  const ask=()=>document.dispatchEvent(new CustomEvent('pb-pix-take30',{detail:id}));
  const timeout=setTimeout(fail,5000),interval=setInterval(ask,200);
  document.addEventListener(event,receive);signal.addEventListener('abort',fail,{once:true});ask();
 });
}
const pixRoot27='https://www.pixnoy.com/';
function pixHandle27(raw){
 const value=raw.trim();
 let name=value.replace(/^@/,'');
 if(/^(?:https?:\/\/|(?:www\.|m\.)?(?:instagram|pixnoy)\.com\/)/i.test(value)){
  let u;
  try{u=new URL(/^https?:/i.test(value)?value:'https://'+value)}catch{return ''}
  if(u.username||u.password||u.port)return '';
  if(/^(?:www\.|m\.)?instagram\.com$/.test(u.hostname)){
   const m=u.pathname.match(/^\/(?:_u\/)?([^/]+)\/?$/);
   if(!m||/^(?:p|reels?|explore|accounts|stories|direct|tv)$/i.test(m[1]))return '';
   name=m[1];
  }else if(/^(www\.)?pixnoy\.com$/.test(u.hostname)){
   name=u.pathname.match(/^\/profile\/([^/]+)\/?$/i)?.[1]||'';
  }else return '';
 }
 return /^(?!\.)(?!.*\.\.)(?!.*\.$)[A-Za-z0-9_.]{1,30}$/.test(name)?name.toLowerCase():'';
}
function pixPage27(value){
 const u=new URL(value);
 if(!/^https?:$/.test(u.protocol)||u.port||u.username||u.password||! /^(www\.)?pixnoy\.com$/.test(u.hostname))return false;
 const panel=document.createElement('section');
 panel.className='pix27';
 main.replaceChildren(panel);footer.replaceChildren();
 panel.innerHTML='<div class="pixNav27">'+homeButton26()+btn('saved19','folder-heart','我的收錄')+'</div>'+
 '<div class="pixBox27"><div class="pixBrand27"><span>P</span>Pixnoy</div>'+
 '<h1>站內搜尋與看圖</h1><form novalidate><label>'+icon('at-sign')+'<input aria-label="IG 帳號或 Pixnoy 貼文網址" placeholder="IG 帳號或 Pixnoy 貼文網址" type="search" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false" enterkeyhint="search"></label>'+
 '<button class="primary" type="submit">'+icon('search')+'站內搜尋</button></form>'+
 '<p class="pixHelp27" role="status" aria-live="polite"></p><div class="take30" hidden></div><div class="pxTools28"><button class="setup28">'+icon('settings-2')+'收錄設定</button><button class="import28">'+icon('images')+'匯入檔案</button></div><input type="file" multiple hidden accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,video/mp4,video/webm,video/quicktime,video/ogg,.m4v"></div>'+
 '<div class="local28"></div><div class="pixGallery28"></div>';
 const form=panel.querySelector('form'),field=form.querySelector('input'),note=panel.querySelector('[role=status]'),gallery=panel.querySelector('.pixGallery28'),local=panel.querySelector('.local28');
 const initial=pixPageURL28(value);
 field.value=pixHandle27(value)||(initial.includes('/post/')?initial:'');
 const outer=controller.signal;
 let active,previous;
 const box=panel.querySelector('.take30'),setup=panel.querySelector('.setup28');
 let lastUrl=initial||pixRoot27;
 const ready=()=>hasSingle30()&&document.documentElement.dataset.pbVideo31==='ready'?'收錄已就緒。也可以在 Pixnoy 貼文按「收錄到 PB」。':'輸入帳號或貼文網址。已下載的檔案可直接匯入。';
 function instructions(){
  const installed=hasSingle30()&&document.documentElement.dataset.pbVideo31==='ready';
  box.hidden=false;setup.lastChild.textContent='收起說明';
  box.innerHTML=(installed?
   '<b>同一個分頁收錄</b><p>看到照片或影片後，按右下角「收錄到 PB」，即可回來選圖和資料夾。</p>':
   '<b>從 Pixnoy 帶回圖片與影片</b><p>在 Firefox 用 Violentmonkey '+(pixEnabled28()?'更新':'安裝')+'一次，重新整理後就能在原站按「收錄到 PB」。</p><a class="install30" href="./pixnoy-reader.user.js">安裝或更新至 3.1</a><button class="help30">看到程式碼？</button>')+
   '<button class="original30">在此分頁開啟原站</button>';
  const help=box.querySelector('.help30');
  if(help)help.onclick=async()=>{
   const url=box.querySelector('.install30').href;
   try{await navigator.clipboard.writeText(url);help.textContent='已複製，請到 Violentmonkey 選「從網址安裝」'}catch{prompt('請複製後到 Violentmonkey 選「從網址安裝」',url)}
  };
  box.querySelector('.original30').onclick=()=>{
   const name=pixHandle27(field.value);
   const url=name?pixRoot27+'profile/'+name+'/':pixPageURL28(field.value.trim())||(!field.value.trim()?lastUrl:'');
   if(!url){note.textContent='請輸入 IG 帳號或 Pixnoy 貼文網址。';return}
   location.assign(url);
  };
 }
 function connection(){
  setup.lastChild.textContent=box.hidden?'收錄設定':'收起說明';
  if(!box.hidden)instructions();
  if(!active&&!gallery.children.length&&!panel.dataset.take)note.textContent=ready();
 }
 note.textContent=ready();connection();
 setup.onclick=()=>{
  if(box.hidden)instructions();else {box.hidden=true;setup.lastChild.textContent='收錄設定'}
 };
 window.addEventListener('focus',connection,{signal:outer});
 if(document.readyState!=='complete')window.addEventListener('load',connection,{signal:outer,once:true});
 const installed30=new MutationObserver(connection);
 installed30.observe(document.documentElement,{attributes:true,attributeFilter:['data-pb-single30']});
 outer.addEventListener('abort',()=>installed30.disconnect(),{once:true});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)connection()},{signal:outer});
 panel.querySelector('.import28').onclick=()=>importLocal22(panel.querySelector('[type=file]'),field.value.trim()?'Pixnoy · '+field.value.trim():'Pixnoy');
 function localMatches(name){
  local.replaceChildren();
  if(!name)return;
  for(const album of savedSet()){
   if(album.kind==='pdf'||!album.title.toLowerCase().includes(name))continue;
   const row=document.createElement('button');row.textContent='本機 · '+album.title;
   row.onclick=()=>go(albumHome+'/'+album.key);local.append(row);
  }
 }
 function choose(data,chosen=data.items){
  if(!chosen.length){note.textContent='沒有可讀取的檔案，請重新搜尋或匯入已下載的檔案。';return}
  gallery.replaceChildren();
  const picker=document.createElement('section');gallery.append(picker);
  picker22(picker,{items:chosen,title:data.title,origin:data.url,read:entry=>pixRead28(entry,outer),onCancel:()=>display(data),standalone:true});
  picker.querySelector('.pickActions22 button').textContent='先看圖';
  picker.scrollIntoView({block:'start'});
 }
 function display(data){
  gallery.innerHTML='<div class="pxActions28"><button class="pxReturn28" hidden>‹ 帳號</button><b></b><button class="pxView28">連續看圖</button><button class="primary pxSave28">收錄</button></div><div class="pxGrid28"></div>';
  const grid=gallery.querySelector('.pxGrid28'),back=gallery.querySelector('.pxReturn28'),view=gallery.querySelector('.pxView28'),save=gallery.querySelector('.pxSave28');
  back.hidden=!previous;back.onclick=()=>{const last=previous;previous=null;display(last)};
  gallery.querySelector('b').textContent=data.items.length+' 項';
  view.onclick=()=>{view.textContent=grid.classList.toggle('large28')?'縮圖':'連續看圖'};
  save.onclick=()=>choose(data,data.items.filter(item=>!item.failed));
  note.textContent=data.title;
  let queue=Promise.resolve();
  for(const item of data.items){
   const tile=document.createElement('button'),img=new Image();
   if(item.type==='video'){
    tile.className='play31';tile.textContent='▶ 影片';tile.title=item.name;
    tile.onclick=async()=>{
     tile.disabled=true;tile.textContent='讀取中…';
     try{
      const file=await previewVideo31(item,x=>pixRead28(x,outer));
      if(!tile.isConnected||outer.aborted)return;
      const slot=document.createElement('div');slot.className='gridMovie31';
      tile.replaceWith(slot);player31(slot,file,outer);
     }catch{tile.disabled=false;tile.textContent='影片無法讀取 · 重試'}
    };
    grid.append(tile);continue;
   }
   tile.title=item.post&&item.post!==data.url?'開啟貼文':'放大圖片';
   img.alt=item.name;img.referrerPolicy='no-referrer';img.loading='lazy';
   img.onload=()=>{item.failed=false};
   img.onerror=()=>{
    if(!tile.isConnected)return;
    if(!item.file&&!img.dataset.retried&&pixEnabled28()){
     img.dataset.retried='1';
     queue=queue.then(async()=>{
      if(!tile.isConnected||outer.aborted)return;
      try{
       const response=await pixRead28(item,outer);
       if(response.ok&&tile.isConnected){
        const file=await response.blob();
        if(imageType22(file)&&tile.isConnected){
         item.file=file;item.thumb=URL.createObjectURL(file);objects.push(item.thumb);
         img.src=item.thumb;return;
        }
       }
      }catch{}
      img.onerror();
     });
     return;
    }
    item.failed=true;tile.classList.add('failed28');
    tile.textContent=item.post&&item.post!==data.url?'查看貼文':'無法載入';
   };
   if(item.file&&!item.thumb){item.thumb=URL.createObjectURL(item.file);objects.push(item.thumb)}
   img.src=item.thumb||item.url;tile.append(img);grid.append(tile);
   tile.onclick=()=>{
    if(item.post&&item.post!==data.url){load(item.post,data);return}
    if(grid.classList.toggle('large28'))view.textContent='縮圖';else view.textContent='連續看圖';
    tile.scrollIntoView({block:'center'});
   };
  }
 }
 async function load(url,parent){
  active?.abort();const job=active=new AbortController();
  const signal=AbortSignal.any([job.signal,outer]);
  const name=pixHandle27(url);
  localMatches(name);
  if(!parent){previous=null;gallery.replaceChildren()}
  lastUrl=url;
  box.hidden=true;setup.lastChild.textContent='收錄設定';
  note.textContent='正在讀取 Pixnoy 公開頁…';
  try{
   const data=await pixDocument28(url,signal);
   if(signal.aborted||!panel.isConnected)return;
   previous=parent;
   const title=data.title||('Pixnoy · '+(name?'@'+name:'貼文'));
   display({...data,url,title});
  }catch(error){
   if(signal.aborted||!panel.isConnected)return;
   const messages={'403':'Pixnoy 要求在原站驗證。','401':'Pixnoy 要求登入。','404':'找不到這個公開帳號或貼文。','429':'Pixnoy 暫時限制請求，請稍後再試。',empty:'這頁沒有提供可直接讀取的圖片或影片。'};
   note.textContent=messages[error.message]||'無法直接讀取這一頁。';
   if(parent)field.value=url;
   if(!['404','429'].includes(error.message))instructions();
  }
 }
 form.onsubmit=e=>{
  e.preventDefault();e.stopPropagation();
  const raw=field.value.trim(),name=pixHandle27(raw);
  const url=name?pixRoot27+'profile/'+name+'/':pixPageURL28(raw,pixRoot27);
  if(!url||(!name&&!url.includes('/post/'))){note.textContent='請輸入 IG 帳號、個人頁或 Pixnoy 貼文網址。';field.focus();return}
  field.blur();field.value=name||url;load(url,null);
 };
 panel.addEventListener('take-pix30',async e=>{
  if(!/^[a-f0-9-]{36}$/.test(e.detail))return;
  panel.dataset.take='1';
  note.textContent='正在整理檔案…';
  try{
   const batch=await receivePix30(e.detail,outer);
   if(outer.aborted||active)return;
   field.value=pixHandle27(batch.url)||(batch.url===pixRoot27?'':batch.url);
   lastUrl=batch.url;
   note.textContent='已帶回 '+batch.items.length+' 項，請選擇要保存的項目。';
   choose(batch);
  }catch{
   if(outer.aborted||active)return;
   note.textContent='找不到這批檔案，請回原站再按一次「收錄到 PB」。';
   instructions();
  }
 },{once:true});
 panel.addEventListener('show-pix30',instructions);
 remember(value,'Pixnoy');icons();return true;
}
function pixLaunch27(){
 const args=new URLSearchParams(location.hash.slice(1));
 const name=pixHandle27(args.get('account')||'');
 history.replaceState(history.state,'',location.pathname);
 go(pixRoot27);
 const field=main.querySelector('.pix27 input');
 if(field&&name)field.value=name;
 const panel=main.querySelector('.pix27');
 if(panel&&args.has('take'))panel.dispatchEvent(new CustomEvent('take-pix30',{detail:args.get('take')}));
 else if(panel&&args.has('setup'))panel.dispatchEvent(new Event('show-pix30'));
}

// The original album IDs and cache paths stay stable even when individual
// photos move. Missing folder IDs (including legacy albums) mean 未分類.
// A label for the catch-all folder keeps old records and their cache keys untouched.
const defaultLabel26='pb-default-folder-label';
function defaultName26(){return localStorage.getItem(defaultLabel26)||'未分類'}
function homeButton26(compact=false){
 return '<button type="button" class="browserHome26" data-act="browserHome26" aria-label="回到瀏覽器首頁" title="回到瀏覽器首頁">'+icon('house')+(compact?'':'<span>瀏覽器首頁</span>')+'</button>';
}
function renameFolder26(id,current,onRename){
 editName25('重新命名資料夾',current,name=>{
  const rows=folders25();
  if((id!=='none'&&name===defaultName26())||rows.some(f=>f.id!==id&&f.name===name))
   throw Error('已有同名資料夾，請使用其他名稱。');
  if(id==='none')localStorage.setItem(defaultLabel26,name);
  else{
   const f=rows.find(f=>f.id===id);
   if(!f)throw Error('找不到這個資料夾，請重新開啟「我的收錄」。');
   f.name=name;storeFolders25(rows);
  }
  onRename(name);
 });
}
const folderStore25='pb-folders-25';
const neat25=s=>String(s||'').trim().replace(/\s+/g,' ').slice(0,160);
function folders25(){
 const rows=JSON.parse(localStorage.getItem(folderStore25)||'[]');
 return rows.filter(r=>r&&/^[a-f0-9-]{36}$/.test(r.id)&&typeof r.name==='string');
}
function storeFolders25(rows){localStorage.setItem(folderStore25,JSON.stringify(rows))}
function ensureFolder25(name){
 const rows=folders25();
 const match=rows.find(f=>f.name===name);
 if(match)return match.id;
 const id=crypto.randomUUID();
 storeFolders25([{id,name},...rows]);
 return id;
}
function fallback25(title){return neat25(title)||'未命名資料夾'}
function folderField25(parent,title,preferred,move=false){
 const field=document.createElement('div');
 field.className='destination25';
 const folders=folders25(),suggested=fallback25(title);
 field.innerHTML='<label><b>'+ (move?'移動到':'收錄到')+'</b><select aria-label="選擇資料夾"><option value="new">新增資料夾</option><option value="none">'+esc(defaultName26())+'</option></select></label><input type="text" maxlength="160" autocomplete="off" aria-label="資料夾名稱"><small></small>';
 const select=field.querySelector('select'),input=field.querySelector('input'),tip=field.querySelector('small');
 for(const f of folders)select.add(new Option(f.name,f.id));
 const existing=folders.find(f=>f.name===suggested);
 select.value=preferred==='none'||folders.some(f=>f.id===preferred)?preferred:(move?'none':existing?.id||'new');
 input.placeholder=move?'輸入新名稱':suggested;
 function sync(){
  tip.hidden=input.hidden=select.value!=='new';
  tip.textContent=move?'輸入新資料夾名稱':'留空使用「'+suggested+'」，同名時放入原資料夾。';
 }
 select.onchange=sync;sync();parent.append(field);
 return ()=>{
  const id=select.value,name=neat25(input.value);
  if(id==='new'&&(name||suggested)===defaultName26())return ()=>'none';
  if(move&&id==='new'&&!name){input.focus();tip.textContent='請先輸入資料夾名稱。';return null}
  // Resolve on the first successful save, so cancelling or a failed
  // download does not create an empty folder.
  let resolved;
  return ()=>resolved??=(id==='new'?ensureFolder25(name||suggested):id);
 };
}
function askFolder25(title,preferred,move=false){
 return new Promise(resolve=>{
  popup(move?'移動所選項目':'選擇收錄位置','<div class="ask25"></div><button class="primary confirm25">'+(move?'移動':'確認收錄')+'</button>');
  const get=folderField25(section.querySelector('.ask25'),title,preferred,move);
  const cancel=()=>resolve(null);
  dialog.addEventListener('close',cancel,{once:true});
  section.querySelector('.confirm25').onclick=()=>{
   const value=get();if(!value)return;
   dialog.removeEventListener('close',cancel);dialog.close();resolve(value);
  };
 });
}
function folderURL25(id){return albumHome+'/folders/'+id}
function editName25(label,current,commit){
 popup(label,'<div class="rename25"><input aria-label="名稱" maxlength="160" placeholder="輸入名稱"><p role="status"></p></div><button class="primary confirm25">儲存</button>');
 const input=section.querySelector('input'),ok=section.querySelector('.confirm25');
 input.value=current;input.focus();input.select();
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)ok.click()};
 ok.onclick=()=>{
  try{
   const name=neat25(input.value)||current||'未命名資料夾';
   commit(name);dialog.close();
  }catch(e){section.querySelector('[role=status]').textContent=e.message||'無法儲存名稱。'}
 };
}
function newFolder25(){
 editName25('新增資料夾','',name=>{
  if(name===defaultName26()||folders25().some(f=>f.name===name))throw Error('已有同名資料夾，請使用其他名稱。');
  go(folderURL25(ensureFolder25(name)));
 });
}
function itemFolder25(a,n,ids){
 const id=a.locations?.[n]??a.folder;
 return ids.has(id)?id:'none';
}
function files25(sets,folders){
 const ids=new Set(folders.map(f=>f.id)),entries=[];
 for(const a of sets)a.pages.forEach((ok,n)=>{
  if(ok)entries.push({a,n,folder:itemFolder25(a,n,ids)});
 });
 return entries;
}
function fileTile25(item){
 if(!item)return icon('folder');
 if(isVideo31(item.a,item.n))return '<span class="badge25 badge31">▶ 影片</span>';
 if(item.a.kind==='pdf')return '<span class="badge25">PDF</span>';
 return '<img alt="" src="'+esc(storedPath(item.a.key,item.n))+'" loading="lazy">';
}
function renderShelf25(panel,sets){
 const folders=folders25(),entries=files25(sets,folders);
 panel.className='saved19 shelf25';
 panel.innerHTML='<div class="head25"><h1>我的收錄</h1>'+homeButton26()+'<button class="tool19" aria-label="設定全站收錄">'+icon('settings-2')+'</button></div>'+
 '<input hidden type="file" multiple accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp,video/mp4,video/webm,video/quicktime,video/ogg,.m4v">'+
 '<div class="actions25"><button class="create25">'+icon('folder-plus')+'新增資料夾</button><button class="filesImport22">'+icon('upload')+'匯入檔案</button></div>'+
 '<div class="head25"><h2>資料夾</h2><button class="all25">選取項目</button></div><div class="folders25"></div>'+
 '<div class="head25 recent25"><h2>全部收錄</h2><small>'+sets.length+' 筆</small></div><div class="rows25"></div>'+
 '<p class="hint25">檔案只存在這個瀏覽器，清除網站資料也會移除收錄。</p>';
 panel.querySelector('.create25').onclick=newFolder25;
 panel.querySelector('.tool19').onclick=setupCollector;
 panel.querySelector('.filesImport22').onclick=()=>importLocal22(panel.querySelector('input'));
 panel.querySelector('.all25').onclick=()=>go(folderURL25('all'));
 panel.querySelector('.all25').disabled=!entries.length;
 const grid=panel.querySelector('.folders25'),list=panel.querySelector('.rows25');
 for(const f of [...folders,{id:'none',name:defaultName26()}]){
  const items=entries.filter(item=>item.folder===f.id);
  if(f.id==='none'&&!items.length&&folders.length&&f.name==='未分類')continue;
  const tile=document.createElement('button');tile.className='folder25';
  tile.innerHTML='<div class="cover25">'+fileTile25(items[0])+'</div><span><b></b><small>'+items.length+' 個項目</small></span>';
  tile.querySelector('b').textContent=f.name;tile.title=f.name;
  const card=document.createElement('div');card.className='folderCard26';
  const rename=document.createElement('button');rename.className='quickRename26';rename.innerHTML=icon('pencil');
  rename.title='重新命名資料夾';rename.setAttribute('aria-label','重新命名資料夾「'+f.name+'」');
  rename.onclick=()=>renameFolder26(f.id,f.name,()=>albumPage(albumHome));
  tile.onclick=()=>go(folderURL25(f.id));card.append(tile,rename);grid.append(card);
 }
 if(!sets.length)list.innerHTML='<p>收錄網頁圖片、影片或匯入檔案後，就可以在這裡整理。</p>';
 for(const a of sets){
  const row=document.createElement('div');row.className='album19';
  const pdf=a.kind==='pdf',count=a.pages.filter(Boolean).length;
  const meta=pdf?'PDF · '+(a.pageCount?a.pageCount+' 頁 · ':'')+(a.size/1048576).toFixed(2)+' MB':mediaCount31(a);
  row.innerHTML='<button>'+(pdf?'<b class="pdfMark22">PDF</b>':fileTile25({a,n:a.pages.indexOf(true)}))+'<span><b>'+esc(a.title)+'</b><small>'+meta+' · '+new Date(a.time).toLocaleDateString('zh-TW')+'</small></span></button><button aria-label="管理收錄">'+icon('ellipsis')+'</button>';
  row.firstChild.onclick=()=>go(albumHome+'/'+a.key);
  row.lastChild.onclick=()=>{
   popup('管理收錄','<div class="menu25"><b>'+esc(a.title)+'</b><button class="albumName25">'+icon('pencil')+'重新命名</button><button class="manage25">'+icon('folder-input')+(pdf?'移動檔案':'挑選與移動項目')+'</button><button class="remove25">'+icon('trash-2')+'刪除這筆收錄</button></div>');
   section.querySelector('.albumName25').onclick=()=>editName25('重新命名收錄',a.title,name=>{
    const data=JSON.parse(localStorage.getItem(albumPrefix+a.key));data.title=name;
    localStorage.setItem(albumPrefix+a.key,JSON.stringify(data));albumPage(albumHome);
   });
   section.querySelector('.manage25').onclick=()=>go(folderURL25('set-'+a.key));
   section.querySelector('.remove25').onclick=async()=>{
    if(!confirm('刪除「'+a.title+'」？這會移除這筆收錄在所有資料夾中的檔案。'))return;
    dialog.close();
    try{await discardSet(a.key,await caches.open(albumCache));if(panel.isConnected)albumPage(albumHome)}
    catch{toast('刪除未完成，請再試一次。')}
   };
  };
  list.append(row);
 }
 icons();
}
// Delete exact cached slots, never renumber paths. Re-read records before
// mutating so changes to other images in a second tab are preserved.
async function applyFiles25(items,destination){
 const groups=new Map();
 for(const {a,n} of items){
  if(!groups.has(a.key))groups.set(a.key,[]);
  groups.get(a.key).push(n);
 }
 const cache=destination?null:await caches.open(albumCache);
 let changed=0;
 for(const [key,nums] of groups){
  const a=JSON.parse(localStorage.getItem(albumPrefix+key));
  if(!a)continue;
  const valid=nums.filter(n=>a.pages[n]);
  if(!valid.length)continue;
  const all=valid.length===a.pages.filter(Boolean).length;
  if(destination){
   if(all){a.folder=destination;delete a.locations}
   else{
    a.locations??={};
    for(const n of valid)a.locations[n]=destination;
   }
   localStorage.setItem(albumPrefix+key,JSON.stringify(a));
  }else if(all)await discardSet(key,cache);
  else{
   for(const n of valid){a.pages[n]=null;if(a.locations)delete a.locations[n]}
   localStorage.setItem(albumPrefix+key,JSON.stringify(a));
   for(const n of valid)await cache.delete(storedPath(key,n));
  }
  changed+=valid.length;
 }
 return changed;
}
function renderFolder25(panel,sets,id,value,view){
 const folders=folders25(),folder=folders.find(f=>f.id===id);
 const album=id.startsWith('set-')?sets.find(a=>a.key===id.slice(4)):null;
 if(!folder&&!album&&id!=='none'&&id!=='all')return renderShelf25(panel,sets);
 let title=folder?.name||album?.title||(id==='none'?defaultName26():'全部項目');
 const items=files25(sets,folders).filter(x=>album?x.a===album:id==='all'||x.folder===id);
 if(view==='view'){
  panel.className='paper bfForum';
  panel.innerHTML='<div class="bfTools"><button class="return25">‹ 返回挑選</button>'+homeButton26()+'<button class="full25">全螢幕</button></div><h2>'+esc(title)+'</h2>';
  panel.querySelector('.return25').onclick=()=>go(folderURL25(id));
  collectionReader26(panel,panel.querySelector('.full25'));
  for(const item of items){
   if(item.a.kind==='pdf'){
    const b=document.createElement('button');b.textContent='PDF · '+item.a.title;
    b.onclick=()=>go(albumHome+'/'+item.a.key);panel.append(b);
   }else if(isVideo31(item.a,item.n))savedVideo31(panel,item.a.key,item.n);
   else panel.insertAdjacentHTML('beforeend',fileTile25(item));
  }
  return;
 }
 const chosen=new Set();
 panel.className='saved19 manageFolder25';
 panel.innerHTML='<div class="head25"><button class="back25">'+icon('chevron-left')+'我的收錄</button>'+
 homeButton26()+'</div><div class="folderTitle26"><h1>'+esc(title)+'</h1>'+
 (folder||id==='none'?'<button class="renameFolder25">'+icon('pencil')+'重新命名</button>':'')+
 (folder?'<button class="drop25" aria-label="刪除資料夾">'+icon('trash-2')+'</button>':'')+
 '</div><div class="head25"><small>'+items.length+' 個項目</small><button class="view25">連續瀏覽</button><button class="toggle25">全選</button></div>'+
 '<div class="tiles25"></div><div class="batch25"><b></b><button class="move25">'+icon('folder-input')+'移動</button><button class="remove25">'+icon('trash-2')+'刪除</button></div>';
 panel.querySelector('.back25').onclick=()=>go(albumHome);
 if(folder||id==='none'){
  panel.querySelector('.renameFolder25').onclick=()=>renameFolder26(id,title,name=>{
   title=name;
   panel.querySelector('h1').textContent=name;
  });
 }
 if(folder){
  panel.querySelector('.drop25').onclick=()=>{
   if(!confirm('刪除資料夾「'+title+'」？裡面的檔案會保留在「'+defaultName26()+'」。'))return;
   storeFolders25(folders25().filter(f=>f.id!==id));go(albumHome);
  };
 }
 const grid=panel.querySelector('.tiles25'),toggle=panel.querySelector('.toggle25'),bar=panel.querySelector('.batch25');
 const move=bar.querySelector('.move25'),del=bar.querySelector('.remove25');
 function sync(){
  bar.querySelector('b').textContent='已選 '+chosen.size+' 項';
  move.disabled=del.disabled=!chosen.size;
  toggle.textContent=chosen.size===items.length?'取消全選':'全選';
 }
 const browse=panel.querySelector('.view25');
 browse.onclick=()=>go(folderURL25(id)+'/view');
 if(!items.length){
  browse.hidden=toggle.hidden=bar.hidden=true;
  grid.innerHTML='<div class="empty25">'+icon('folder-open')+'<p>收錄時選擇這個資料夾，或從其他資料夾移入檔案。</p><button class="primary">挑選已有收錄</button></div>';
  grid.querySelector('button').onclick=()=>go(folderURL25('all'));
  if(!sets.length||id==='all')grid.querySelector('button').hidden=true;
 }
 items.forEach((item,i)=>{
  const tile=document.createElement('button');
  tile.setAttribute('aria-label',item.a.title+' · '+(isVideo31(item.a,item.n)?'影片 ':'')+(item.n+1));tile.setAttribute('aria-pressed','false');
  tile.innerHTML=fileTile25(item)+'<span>✓</span>'+(item.a.kind==='pdf'?'<small>'+esc(item.a.title)+'</small>':'');
  tile.onclick=()=>{
   if(chosen.has(item))chosen.delete(item);else chosen.add(item);
   tile.setAttribute('aria-pressed',String(chosen.has(item)));sync();
  };
  grid.append(tile);
 });
 toggle.onclick=()=>{
  const state=chosen.size!==items.length;chosen.clear();
  items.forEach((item,i)=>{if(state)chosen.add(item);grid.children[i].setAttribute('aria-pressed',String(state))});sync();
 };
 async function change(moving){
  const selected=[...chosen];
  if(!selected.length)return;
  const pick=moving?await askFolder25(title,folders.find(f=>!selected.every(x=>x.folder===f.id))?.id,true):null;
  if(moving&&!pick)return;
  if(!moving&&!confirm('確定永久刪除選取的 '+selected.length+' 個項目？其他項目會保留。'))return;
  if(!panel.isConnected)return;
  panel.inert=true;
  try{
   const dest=pick?.();
   const count=await applyFiles25(selected,dest);
   const target=folders25().find(f=>f.id===dest)?.name||defaultName26();
   if(panel.isConnected){albumPage(value);toast(moving?'已移動 '+count+' 項至「'+target+'」':'已刪除 '+count+' 項')}
  }catch{if(panel.isConnected){albumPage(value);toast('未能全部完成，請檢查裝置儲存空間。')}}
 }
 move.onclick=()=>change(true);del.onclick=()=>change(false);
 sync();icons();
}

function collectionReader26(panel,full){
 edgeReader(panel,full);
 panel.insertAdjacentHTML('beforeend',homeButton26(true));
 icons();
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
const maxPdf22=96*1024*1024;
async function savePdf22(name,file,source,destination){
 const pageCount=await pdfInfo24(file);
 const cache=await caches.open(albumCache),key=crypto.randomUUID(),path=storedPath(key,0);
 const record={key,kind:'pdf',pageCount,title:name.slice(0,160)||'PDF 文件',source,pages:[true],time:Date.now(),size:file.size};
 await cache.put(path,new Response(file,{headers:{'Content-Type':'application/pdf'}}));
 try{localStorage.setItem(albumPrefix+key,JSON.stringify({...record,folder:destination()}))}
 catch(e){await cache.delete(path);throw e}
 return key;
}
async function pdfReader22(panel,a,signal){
 panel.className='saved19 pdf22';
 panel.innerHTML='<div class="pdfTitle22"><button class="pdfBack22" aria-label="回到我的收錄">'+icon('arrow-left')+'</button><b>'+esc(a.title)+'</b><button class="pdfAlbum24" disabled>轉圖集</button><button class="pdfDownload22" aria-label="下載 PDF" disabled>'+icon('download')+'</button></div><div class="pdfBar22"><button aria-label="上一頁">'+icon('chevron-left')+'</button><input type="number" min="1" value="1" inputmode="numeric" aria-label="跳至頁碼"><span>/ …</span><button aria-label="下一頁">'+icon('chevron-right')+'</button><button aria-label="縮放">100%</button></div><p role="status">正在開啟 PDF…</p><div class="pdfCanvas22"><canvas aria-label="PDF 頁面"></canvas></div>';
 icons();
 const resizePanel=()=>{panel.style.height=Math.max(260,innerHeight-(document.querySelector('body>header')?.offsetHeight||0))+'px'};
 resizePanel();window.addEventListener('resize',resizePanel,{signal});
 const status=panel.querySelector('[role=status]'),wrap=panel.querySelector('.pdfCanvas22'),canvas=wrap.firstChild;
 const [back,,download,prev,next,zoom]=panel.querySelectorAll('button');
 const input=panel.querySelector('input');
 back.onclick=()=>go(albumHome);
 prev.disabled=next.disabled=zoom.disabled=input.disabled=true;
 let task,render,doc,scale=1,page=1,generation=0,local;
 signal.addEventListener('abort',()=>{
  generation++;render?.cancel();task?.destroy().catch(()=>{});if(local)URL.revokeObjectURL(local)
 },{once:true});
 try{
  const res=await (await caches.open(albumCache)).match(storedPath(a.key,0));
  if(!res)throw Error();
  const blob=await res.blob();
  if(signal.aborted)return;
  local=URL.createObjectURL(blob);
  download.disabled=false;
  download.onclick=()=>{
   const aTag=document.createElement('a');aTag.download=a.title.replace(/\.pdf$/i,'')+'.pdf';aTag.href=local;aTag.click();
  };
  const pdf=await import('./pdf.min.js');
  pdf.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.js',import.meta.url).href;
  const data=await blob.arrayBuffer();
  if(signal.aborted)return;
  task=pdf.getDocument({data,isEvalSupported:false,enableXfa:false,useSystemFonts:true,useWasm:false});
  doc=await task.promise;
  if(signal.aborted)return;
  panel.querySelector('.pdfBar22 span').textContent='/ '+doc.numPages;
  pdfAlbum24(panel,doc,a,signal);
  input.max=doc.numPages;zoom.disabled=input.disabled=false;
  const draw=async n=>{
   const serial=++generation;
   render?.cancel();
   page=Math.min(doc.numPages,Math.max(1,parseInt(n)||1));input.value=page;
   prev.disabled=page===1;next.disabled=page===doc.numPages;
   status.hidden=false;status.textContent='載入第 '+page+' 頁…';
   try{
    const sheet=await doc.getPage(page);
    if(serial!==generation)return;
    const raw=sheet.getViewport({scale:1});
    const width=Math.max(220,wrap.clientWidth)*scale;
    const pixelScale=Math.min(width*Math.min(devicePixelRatio||1,2)/raw.width,Math.sqrt(10000000/(raw.width*raw.height)),8192/Math.max(raw.width,raw.height));
    const viewport=sheet.getViewport({scale:pixelScale});
    canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height);
    canvas.style.width=width+'px';
    wrap.scrollTo(0,0);
    render=sheet.render({canvasContext:canvas.getContext('2d'),viewport});
    await render.promise;
    if(serial===generation)status.hidden=true;
    sheet.cleanup();
   }catch{if(serial===generation)status.textContent='此頁無法顯示。可按右上角下載原檔。'}
  };
  prev.onclick=()=>draw(page-1);next.onclick=()=>draw(page+1);
  input.onchange=()=>draw(input.value);input.onkeydown=e=>{if(e.key==='Enter')input.blur()};
  zoom.onclick=()=>{scale=scale===1?1.5:scale===1.5?2:1;zoom.textContent=(scale*100)+'%';draw(page)};
  let resizeTimer;
  window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(!signal.aborted)draw(page)},180)},{signal});
  await draw(1);
 }catch(e){if(!signal.aborted)status.textContent=local?'無法預覽這份 PDF，請按右上角下載原檔。':'找不到本機檔案，請重新匯入。'}
}

async function pdfInfo24(file){
 if(!(file instanceof Blob)||(await file.slice(0,5).text())!=='%PDF-')throw Error('沒有取得 PDF 檔案。');
 if(file.size>maxPdf22)throw Error('單份 PDF 上限為 96 MB。');
 if(!(await file.slice(-4096).text()).includes('%%EOF'))throw Error('PDF 結尾不完整，請重新下載。');
 const lib=await import('./pdf.min.js');
 lib.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.js',import.meta.url).href;
 const task=lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,enableXfa:false,useSystemFonts:true,useWasm:false});
 try{
  const doc=await task.promise;
  if(doc.numPages<1)throw Error();
  await doc.getPage(doc.numPages);
  return doc.numPages;
 }catch(err){throw Error(err.name==='PasswordException'?'這份 PDF 需要密碼，目前無法匯入。':'無法讀取 PDF 頁面，請檢查原檔。')}
 finally{await task.destroy().catch(()=>{})}
}

// Rasterize a single page at a time, leaving the imported PDF unchanged.
// Commit a separate gallery only if every page was written.
function pdfAlbum24(panel,doc,record,signal){
 const trigger=panel.querySelector('.pdfAlbum24');
 trigger.disabled=false;
 trigger.onclick=()=>{
  popup('整份 PDF 轉圖集','<div class="scMenu23"><strong>'+esc(record.title)+'</strong><p>共 '+doc.numPages+' 頁，將依頁碼另存為 JPEG 圖集。會保留 PDF 原檔，需額外的裝置空間。</p><p role="status">轉換時請保持此頁開啟。</p><button class="convert24">開始轉換</button><button class="cancel24">取消</button></div>');
  const note=section.querySelector('[role=status]'),start=section.querySelector('.convert24'),cancel=section.querySelector('.cancel24');
  const getFolder=folderField25(section.querySelector('.scMenu23'),record.title.replace(/\.pdf$/i,''),record.folder);
  note.before(section.querySelector('.destination25'));
  cancel.onclick=()=>dialog.close();
  start.onclick=async()=>{
   const destination=getFolder();
   section.querySelectorAll('.destination25 input,.destination25 select').forEach(el=>el.disabled=true);
   start.disabled=true;trigger.disabled=true;
   const key=crypto.randomUUID(),canvas=document.createElement('canvas');
   let cache,job,cancelled=false,committed=false;
   const stop=()=>{cancelled=true;job?.cancel()};
   const check=()=>{if(cancelled||signal.aborted||!dialog.open||!start.isConnected)throw Error()};
   dialog.addEventListener('close',stop,{once:true});signal.addEventListener('abort',stop,{once:true});
   try{
    cache=await readyPictures();
    for(let i=1;i<=doc.numPages;i++){
     check();note.textContent='正在轉換第 '+i+' / '+doc.numPages+' 頁';
     const page=await doc.getPage(i);
     check();
     const bounds=page.getViewport({scale:1});
     const viewport=page.getViewport({scale:Math.min(2400/Math.max(bounds.width,bounds.height),Math.sqrt(4500000/(bounds.width*bounds.height)))});
     canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
     job=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport});
     await job.promise;job=null;check();
     const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.96));
     if(!image?.size)throw Error();
     await cache.put(storedPath(key,i-1),new Response(image));
     page.cleanup();
    }
    check();
    const title=record.title.replace(/\.pdf$/i,'')+' · 圖集';
    localStorage.setItem(albumPrefix+key,JSON.stringify({key,title,folder:destination(),source:'PDF',time:Date.now(),pages:Array(doc.numPages).fill(true)}));
    committed=true;dialog.close();go(albumHome+'/'+key);
   }catch{
    if(!committed&&cache)await discardSet(key,cache).catch(()=>{});
    if(!cancelled){note.textContent='轉換未完成。請確認剩餘空間及 PDF 是否可讀。已保留原檔。';start.disabled=false}
   }finally{
    canvas.width=canvas.height=0;trigger.disabled=false;
    dialog.removeEventListener('close',stop);signal.removeEventListener('abort',stop);
   }
  };
 };
}
// Only one page or photo is in flight. The sender retains all remote URLs.
function bookChannel33(port,meta,signal){
 if(!meta||typeof meta.id!=='string'||!/^[-\w]{1,160}$/.test(meta.id)||!Number.isSafeInteger(meta.last)||meta.last<1)return null;
 let seq=0,pending;
 function receive(data){
  if(!pending||pending.id!==data.bookReply)return;
  const item=pending;pending=null;clearTimeout(item.timer);
  if(data.error)item.reject(Error(data.error));else item.resolve(data);
 }
 signal.addEventListener('abort',()=>{if(pending)receive({bookReply:pending.id,error:'stop'})},{once:true});
 function request(page,index){
  if(signal.aborted||pending)return Promise.reject(Error('stop'));
  return new Promise((resolve,reject)=>{
   const id=++seq;
   const timer=setTimeout(()=>receive({bookReply:id,error:'timeout'}),38000);
   pending={id,resolve,reject,timer};
   port.postMessage({bookRequest:id,page,index,action:index===undefined?'page':'image'});
  });
 }
 return {id:meta.id,last:meta.last,mobile:!!meta.mobile,estimate:Number.isSafeInteger(meta.estimate)?meta.estimate:0,total:Number.isSafeInteger(meta.total)&&meta.total>0?meta.total:0,request,receive};
}
function bookButton33(panel,book,name,origin,getFolder,close,signal){
 const box=document.createElement('div');box.className='book33';
 box.innerHTML='<button class="allBook33" type="button"></button><p>從第 1 頁開始，自動翻頁並依序儲存。下方勾選只適用於本頁。</p>';
 panel.querySelector('.destination25').after(box);
 const button=box.querySelector('button');
 const pageLabel=book.mobile?(book.estimate?'約 '+book.estimate+' 頁':'自動翻頁'):book.last+' 頁';
 button.textContent='收錄整本 · '+pageLabel+(book.total?'（'+book.total+' 張）':'');
 button.onclick=()=>{
  const destination=getFolder();
  if(!destination)return;
  let folder;try{folder=destination()}catch{toast('無法建立資料夾，請確認儲存空間。');return}
  button.disabled=true;
  const lock='pb-v2-'+book.id;
  const start=async()=>{
   if(signal.aborted)return;
   const previous=savedSet().find(a=>a.v2book?.id===book.id&&a.folder===folder);
   let a=previous||{key:crypto.randomUUID(),title:name,folder,source:origin,pages:[],time:Date.now(),
    v2book:{id:book.id,ids:[],next:1,last:book.last,total:book.total,complete:false}};
   const key=albumPrefix+a.key,b=a.v2book;
   b.last=Math.max(b.last,book.last);b.total=book.total||b.total;
   const known=new Set(b.ids);
   panel.replaceChildren();
   panel.innerHTML='<div class="scHeading"><h1>整本收錄</h1>'+homeButton26()+'</div><h2 class="name33"></h2>'+
    '<div class="book33"><b class="summary33"></b><progress></progress><p role="status" aria-live="polite"></p></div>'+
    '<div class="buttons33"><button class="stop33">暫停收錄</button><button class="resume33 primary" hidden>繼續收錄</button><button class="show33" hidden>查看已收錄</button></div>';
   icons();panel.querySelector('.name33').textContent=name;window.scrollTo(0,0);
   const summary=panel.querySelector('.summary33'),status=panel.querySelector('[role=status]'),bar=panel.querySelector('progress');
   const pause=panel.querySelector('.stop33'),resume=panel.querySelector('.resume33'),view=panel.querySelector('.show33');
   let stopped=false;
   pause.onclick=()=>{stopped=true;pause.disabled=true;status.textContent='完成目前的讀取後暫停…'};
   view.onclick=()=>go(albumHome+'/'+a.key);
   function paint(){
    const max=book.mobile&&!b.complete?'':' / '+b.last;
    summary.textContent='第 '+Math.min(b.next,b.last)+max+' 頁 · 已存 '+a.pages.filter(Boolean).length+(b.total?' / '+b.total:'')+' 張';
    bar.max=b.total||b.last;bar.value=b.total?a.pages.filter(Boolean).length:Math.min(b.last,b.next-1);
   }
   function running(){
    if(stopped||signal.aborted||!panel.isConnected)throw Error('stop');
   }
   let snapshot=previous?localStorage.getItem(key):null;
   function commit(){
    if(localStorage.getItem(key)!==snapshot)throw Error('changed');
    const data=JSON.stringify(a);localStorage.setItem(key,data);snapshot=data;
   }
   const messages={
    login:'微圖坊要求登入或驗證。請回原站完成後，在同一本相簿重新按「收錄」，選相同資料夾再按「收錄整本」。',
    empty:'此頁沒有可讀的正片。請在原站確認存取權限。',
    limit:'原站暫時限制讀取，請稍後再試。',
    changed:'收錄已在其他分頁變更，請重新開啟相簿。',
    timeout:'原分頁沒有回應。請確認微圖坊仍開啟，再重新收錄。',
    count:'已讀到末頁，儲存數量與原站標示不符。可重查缺漏。',
    stop:'已暫停，進度保存在本機。',
    image:'原站相片無法讀取，可重試這一張。',
    page:'尚未取得完整頁面。請確認原站仍可瀏覽。',
    storage:'裝置儲存空間不足，請先釋出空間。',
    busy:'另一個分頁正在收錄這本相簿。'
   };
   async function run(){
    paint();running();
    if(b.complete&&b.next>b.last&&(!b.total||b.total===known.size))return;
    const cache=await readyPictures();
    b.complete=false;
    // Re-discover mobile pagination when a fresh source tab only knows
    // the first Next link. Existing IDs skip any previously saved photos.
    if(b.next>b.last||b.next>book.last)b.next=1;
    while(b.next<=b.last){
     running();paint();
     status.textContent='讀取第 '+b.next+' 頁…請保留微圖坊和此分頁。';
     const page=await book.request(b.next);
     running();
     if(!Array.isArray(page.ids)||!page.ids.length||page.ids.length>1500||!page.ids.every(id=>typeof id==='string'&&/^[\w.-]{1,255}$/.test(id)))throw Error('page');
     if(Number.isSafeInteger(page.last))b.last=Math.max(b.last,page.last);
     if(!b.total&&Number.isSafeInteger(page.total)&&page.total>0)b.total=page.total;
     for(const [index,id] of page.ids.entries()){
      running();
      if(known.has(id))continue;
      status.textContent='正在儲存第 '+b.next+' 頁的第 '+(index+1)+' 張。請保留原分頁。';
      const {blob}=await book.request(b.next,index);
      if(signal.aborted||!panel.isConnected)throw Error('stop');
      if(!imageType22(blob))throw Error('image');
      const path=storedPath(a.key,a.pages.length);
      if(localStorage.getItem(key)!==snapshot)throw Error('changed');
      await cache.put(path,new Response(blob));
      try{
       const img=new Image();img.src=path;
       try{await img.decode()}catch{throw Error('image')}
       if(img.naturalWidth<16||img.naturalHeight<16)throw Error('image');
       img.removeAttribute('src');
       a.pages.push(true);b.ids.push(id);
       try{commit()}catch(err){a.pages.pop();b.ids.pop();throw err}
      }catch(err){await cache.delete(path).catch(()=>{});throw err}
      known.add(id);paint();
     }
     b.next++;
     if(snapshot)commit();
    }
    if(b.total&&known.size!==b.total){b.next=1;commit();throw Error('count')}
    b.complete=true;commit();paint();
   }
   async function collect(){
    stopped=false;pause.disabled=false;pause.hidden=false;view.hidden=resume.hidden=true;
    try{
     if(navigator.locks)await navigator.locks.request(lock,{ifAvailable:true},async held=>{
      if(!held)throw Error('busy');
      if(localStorage.getItem(key)!==snapshot)throw Error('changed');
      await run();
     });
     else await run();
     if(signal.aborted)return;
     close(known.size);
     status.textContent=a.pages.includes(null)?'已收錄過此相簿，已刪除的照片仍保留刪除狀態。':'整本收錄完成。';
     view.textContent='開啟相簿';view.hidden=false;
    }catch(err){
     if(signal.aborted)return;
     const why=err.name==='QuotaExceededError'?'storage':err.message;
     const text=Object.hasOwn(messages,why)?messages[why]:'收錄中斷，請檢查連線及裝置空間。';
     status.textContent=text;
     resume.hidden=['login','changed','timeout','busy'].includes(why);
     view.hidden=!snapshot;
    }finally{pause.hidden=true}
   }
   resume.onclick=collect;
   await collect();
  };
  start().catch(()=>{button.disabled=false;toast('無法建立收錄，請確認瀏覽器可儲存檔案。')});
 };
}
function imageType22(b){
 return b instanceof Blob && b.size>0 && b.size<=48*1024*1024 && /^image\/(jpeg|png|gif|webp|avif|bmp)$/i.test(b.type);
}
function publicImage22(raw){
 if(typeof raw!=='string'||raw.length>3000)return '';
 try{
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.search||u.hash||u.port||u.username||u.password||u.origin===location.origin||! /\.[a-z]{2,}$/i.test(u.hostname)||/\.(local|internal|localhost|test)$/i.test(u.hostname)||! /\.(gif|webp|bmp|png|jpe?g|avif)$/i.test(u.pathname))return '';
  return u.href;
 }catch{return ''}
}
function receive22(){
 const sender=window.opener;
 let origin='';
 try{origin=new URL(decodeURIComponent(location.hash.slice(1))).origin}catch{}
 history.replaceState(history.state,'',location.pathname);
 reset();chrome();
 const panel=document.createElement('section');panel.className='saved19';main.replaceChildren(panel);
 panel.innerHTML='<h2>網頁收錄</h2><p>正在連接原分頁…</p>'+btn('saved19','images','我的收錄');
 icons();
 const signal=controller.signal;
 const fail=()=>{panel.querySelector('p').textContent='無法連接原分頁。請保持原分頁開啟，或下載後在「我的收錄」匯入檔案。'};
 if(!sender||!/^https?:\/\//.test(origin)||origin===location.origin){fail();return}
 const timeout=setTimeout(()=>{removeEventListener('message',listen);fail()},16000);
 function listen(e){
  if(!e.isTrusted||e.origin!==origin||e.source!==sender||e.data?.type!=='pb-media-list'||e.ports.length!==1)return;
  clearTimeout(timeout);removeEventListener('message',listen);
  window.opener=null;
  const port=e.ports[0],{items,title}=e.data;
  if(!Array.isArray(items)||items.length>1500||!items.every(o=>o&&['img','video','pdf'].includes(o.type)&&typeof o.name==='string'&&o.name.length<=120)){fail();port.close();return}
  const pixOrigin=/^https:\/\/(www\.)?pixnoy\.com$/.test(origin);
  const v2=/^https:\/\/(www\.)?v2ph\.com$/.test(origin);
  const page=v2&&Number.isSafeInteger(e.data.v2page)&&e.data.v2page>0?e.data.v2page:0;
  if(v2&&!e.data.collectorVersion){
   port.postMessage({done:true,saved:0});port.close();
   panel.innerHTML='<h2>更新 V2PH 收錄</h2><p>舊版無法從微圖坊儲存相片。更新全站收錄後，重新整理原本的相簿頁，再按「收錄」。</p><a class="update32" href="./web-collector.user.js">更新全站收錄 1.4</a>'+homeButton26();
   icons();return;
  }
  const pending=new Map();
  const book=page&&e.data.collectorVersion>=33?bookChannel33(port,e.data.book,signal):null;
  port.onmessage=({data})=>{
   if(book&&Number.isSafeInteger(data?.bookReply))book.receive(data);
   else pending.get(data?.n)?.(data);
  };
  function read(entry){
   return new Promise(resolve=>{
    const n=entry.index;
    const timer=setTimeout(()=>finish({}),entry.type==='video'?127000:35000);
    function finish(data){
     clearTimeout(timer);pending.delete(n);
     if(entry.type==='video'){
      if(videoType31(data.blob))resolve(data.blob);
      else if(pixOrigin&&pixImage28(data.pixVideo))resolve(pixRead28({type:'video',url:data.pixVideo},signal));
      else resolve(null);
     }
     else if(entry.type==='pdf')resolve(data.blob);
     else if(imageType22(data.blob))resolve(new Response(data.blob));
     else if(page)resolve(null);
     else if(pixOrigin&&pixImage28(data.pixImage)){
      entry.pixURL=pixImage28(data.pixImage);
      resolve(pixRead28({url:entry.pixURL},signal));
     }
     else{
      const url=publicImage22(data.publicImage);
      resolve(url?fetch(url,{mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)}):null);
     }
    }
    pending.set(n,finish);port.postMessage({n});
   });
  }
  let closed=false;
  function close(saved){if(!closed){closed=true;port.postMessage({done:true,saved});port.close()}}
  signal.addEventListener('abort',()=>close(0),{once:true});
  const album=String(title||new URL(origin).hostname).slice(0,160);
  picker22(panel,{items:items.map((o,index)=>({type:o.type,name:o.name,index})),folderTitle:album,title:page?album+' · 第 '+page+' 頁':album,origin,read,close,book,v2page:page,oldPix:pixOrigin&&!e.data.pixVersion});
 }
 addEventListener('message',listen,{signal});
 sender.postMessage('pb-media-ready',origin);
}
function picker22(panel,{items,title,origin,read,folderTitle=title,close=()=>{},onCancel,standalone=false,oldPix=false,v2page=0,book=null}){
 panel.className='saved19 picker22';
 const groups=[items.filter(x=>x.type==='img'||x.type==='video'),items.filter(x=>x.type==='pdf')];
 const videos=groups[0].filter(x=>x.type==='video').length;
 const selected=new Set(items.filter(x=>x.type!=='video'));
 let stopPreview;
 function previewControl(entry,label){
  const btn=document.createElement('button');btn.type='button';btn.className='watch31';btn.textContent='預覽';
  label.append(btn);
  btn.onclick=async e=>{
   e.preventDefault();e.stopPropagation();
   if(label.nextElementSibling?.classList.contains('preview31')){stopPreview?.();return}
   stopPreview?.();
   const slot=document.createElement('div');slot.className='preview31';slot.textContent='讀取影片中…';
   label.after(slot);btn.textContent='收起';
   let stop;
   stopPreview=()=>{stop?.();slot.remove();btn.textContent='預覽';stopPreview=null};
   try{
    const file=await previewVideo31(entry,read);
    if(slot.isConnected&&!signal.aborted)stop=player31(slot,file,signal);
   }catch{slot.textContent='影片無法預覽，可能受原站限制或超過 128 MB。'}
  };
 }
 // Older collector scripts transfer a file only once. Reuse that response
 // when the user saves a previewed picture, without persisting unselected media.
 const previews=new Map(),signal=controller.signal;
 function showThumb(entry,label){
  if(entry.type!=='img')return;
  const image=document.createElement('img');
  image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';image.className='thumb25';
  image.onerror=()=>image.remove();
  function draw(src){image.src=src;label.append(image)}
  function objectThumb(file){
   const src=URL.createObjectURL(file);
   signal.addEventListener('abort',()=>URL.revokeObjectURL(src),{once:true});
   return src;
  }
  if(entry.file||entry.url){
   if(!entry.thumb)entry.thumb=entry.file?objectThumb(entry.file):entry.url;
   draw(entry.thumb);return;
  }
  const preview=document.createElement('button');
  preview.className='preview25';preview.type='button';preview.textContent='預覽';label.append(preview);
  async function load(){
   preview.disabled=true;preview.textContent='讀取中';
   if(!previews.has(entry))previews.set(entry,Promise.resolve(read(entry)).then(async response=>{
    if(response?.type==='opaque')return {response,src:entry.pixURL};
    if(!response?.ok)return {};
    const blob=await response.blob();
    return signal.aborted?{}:{response:new Response(blob),src:objectThumb(blob)};
   }).catch(()=>({})));
   const data=await previews.get(entry);
   if(!data.src){
    if(v2page){previews.delete(entry);preview.disabled=false;preview.textContent='重試預覽'}
    else preview.textContent='無預覽';
    return;
   }
   preview.remove();draw(data.src);
  }
  preview.onclick=e=>{e.preventDefault();e.stopPropagation();load()};
  if(previews.has(entry))load();
 }
 async function readPicture(entry){
  if(entry.type==='video')return entry.preview31||read(entry);
  if(previews.has(entry)){
   const result=await previews.get(entry);
   if(result.response||!v2page)return result.response;
  }
  return read(entry);
 }
 let group=groups[0].length?0:1;
 panel.innerHTML='<div class="scHeading">'+icon('bookmark-plus')+'<h1>收錄到本機</h1>'+homeButton26()+'</div><p class="source22">'+esc(title)+'<br><small>'+esc(origin)+'</small></p><div class="choice22"><button>圖片（'+groups[0].length+'）</button><button>PDF（'+groups[1].length+'）</button></div><div class="pickTop22"><b></b><button></button></div><div class="files22"></div><p role="status">只儲存勾選項目。完成前請保留原分頁。</p><div class="pickActions22"><button>取消</button><button class="primary"></button></div>';
 icons();
 const getFolder=folderField25(panel,folderTitle);
 panel.querySelector('.choice22').before(panel.querySelector('.destination25'));
 const tabs=[...panel.querySelectorAll('.choice22 button')],toggle=panel.querySelector('.pickTop22 button'),list=panel.querySelector('.files22');
 const [cancel,submit]=panel.querySelectorAll('.pickActions22 button'),note=panel.querySelector('[role=status]');
 let toggleVideos;
 if(videos){
  panel.querySelector('.choice22').classList.add('has31');
  tabs[0].textContent='圖片 '+(groups[0].length-videos)+' · 影片 '+videos;
  const hint=document.createElement('p');hint.className='mediaHint31';
  hint.textContent='每部限 128 MB，預覽會下載影片。';
  if(groups[0].length>videos){
   toggleVideos=document.createElement('button');toggleVideos.type='button';toggleVideos.className='chooseVideos31';
   toggleVideos.onclick=()=>{
    const all=groups[0].every(x=>x.type!=='video'||selected.has(x));
    for(const x of groups[0])if(x.type==='video'){if(all)selected.delete(x);else selected.add(x)}
    render();
   };
   hint.prepend(toggleVideos);
  }
  panel.querySelector('.pickTop22').after(hint);
 }
 if(standalone)note.textContent='只儲存勾選項目。原站限制的圖片可能無法下載。';
 if(v2page){
  panel.querySelector('.choice22').hidden=true;
  panel.querySelector('.source22 small').textContent='微圖坊 · 本頁 '+items.length+' 張相片';
  note.textContent='收錄完成前請保留微圖坊原分頁。';
  if(book)bookButton33(panel,book,folderTitle,origin,getFolder,close,signal);
  else{
   const update=document.createElement('a');update.className='update32';update.href='./web-collector.user.js';
   update.textContent='更新全站收錄 1.4，啟用整本收錄';
   panel.querySelector('.destination25').after(update);
  }
 }
 if(oldPix)note.textContent='使用中的全站收錄腳本較舊。請更新至 1.1.0 或以上，再重新載入貼文。';
 cancel.onclick=()=>{close(0);if(onCancel)onCancel();else go(albumHome)};
 function sync(){
  const all=groups[group].every(x=>selected.has(x));
  const count=groups[group].filter(x=>selected.has(x)).length;
  panel.querySelector('.pickTop22 b').textContent='已選 '+count+' / '+groups[group].length;
  toggle.textContent=all?'取消全選':'全選';
  const movies=group?0:groups[0].filter(x=>x.type==='video'&&selected.has(x)).length;
  if(toggleVideos)toggleVideos.textContent=movies===videos?'取消勾選影片':'勾選所有影片';
  submit.disabled=!count;submit.textContent='收錄 '+count+(group?' 份 PDF':movies?(movies===count?' 部影片':' 項'):' 張圖片');
 }
 function render(){
  tabs.forEach((b,i)=>{b.disabled=!groups[i].length;b.setAttribute('aria-pressed',String(i===group))});
  stopPreview?.();
  if(videos)panel.querySelector('.mediaHint31').hidden=!!group;
  list.replaceChildren();
  groups[group].forEach((entry,i)=>{
   const label=document.createElement('label');
   label.innerHTML='<input type="checkbox"><small>'+(i+1)+'</small><span>'+esc(entry.name)+'</span>';
   const box=label.firstChild;box.checked=selected.has(entry);
   box.onchange=()=>{if(box.checked)selected.add(entry);else selected.delete(entry);sync()};
   if(entry.type==='video'){
    label.className='videoRow31';
    label.querySelector('small').insertAdjacentHTML('afterend','<b class="tag31">▶ 影片</b>');
    previewControl(entry,label);
   }else showThumb(entry,label);
   list.append(label);
  });sync();
 }
 toggle.onclick=()=>{const all=groups[group].every(x=>selected.has(x));for(const x of groups[group])if(all)selected.delete(x);else selected.add(x);render()};
 tabs.forEach((b,i)=>b.onclick=()=>{group=i;render()});render();
 submit.onclick=async()=>{
  const chosen=groups[group].filter(x=>selected.has(x));
  if(!chosen.length)return;
  stopPreview?.();
  const destination=getFolder();
  panel.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
  let saved=0,key='',pdfError='';
  const progress=(n,total)=>{note.textContent='處理中 · '+n+' / '+total+(standalone?'':'，請保留原分頁。')};
  try{
   if(!group){
    const r=await saveSet(title,origin,chosen,progress,{media:readPicture},destination);
    saved=r.saved;key=r.key;
    if(r.failedVideos)pdfError=r.failedVideos+' 部影片未能儲存，請檢查檔案格式、大小或原站權限。';
   }else{
    for(const [i,entry] of chosen.entries()){
     progress(i,chosen.length);
     try{key=await savePdf22(entry.name,await read(entry),origin,destination);saved++}catch(error){if(chosen.length===1)pdfError=error.message}
    }
   }
  }catch(err){
   if(v2page&&/^未能儲存圖片/.test(err.message))pdfError='未能讀取原站相片。請重新整理微圖坊相簿，確認相片已顯示，再按「收錄」。';
   else if(/影片|空間|離線|儲存空間/.test(err.message))pdfError=err.message;
   else if(oldPix)pdfError='舊版沒有傳回可儲存的圖片，請更新全站收錄腳本，重新整理後再收錄。';
   else if(/pixnoy\.com/.test(origin))pdfError='沒有可儲存的圖片。圖片連結可能已過期，或 Pixnoy 限制了讀取。請重新搜尋。';
  }
  close(saved);
  if(!panel.isConnected)return;
  if(saved===chosen.length){
   go(saved===1||!group?albumHome+'/'+key:albumHome);
  }else{
   note.textContent='已收錄 '+saved+' / '+chosen.length+'。'+(pdfError||'部分檔案可能受原站限制、超過大小上限或空間不足。請在原站下載後匯入。');
   cancel.textContent=onCancel?'返回看圖':'我的收錄';cancel.disabled=false;submit.hidden=true;
   panel.querySelector('.browserHome26').disabled=false;
   if(oldPix){
    const update=document.createElement('a');update.textContent='更新全站收錄';update.href='./web-collector.user.js';update.download='web-collector.user.js';
    note.after(update);
   }
  }
 };
}
async function directRead22(entry){
 if(entry.type==='video')return entry.file||downloadVideo31(entry.url,controller.signal);
 if(entry.file)return entry.type==='pdf'?entry.file:new Response(entry.file);
 const opt={credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)};
 if(entry.type==='img')return fetch(entry.url,{...opt,mode:'no-cors'});
 const r=await fetch(entry.url,opt);
 if(!r.ok)throw Error();
 return r.blob();
}
function importLocal22(input,folderTitle){
 input.onchange=()=>{
  const items=Array.from(input.files).flatMap(file=>{
   const type=/\.pdf$/i.test(file.name)?'pdf':imageType22(file)?'img':videoMime31.test(file.type)||videoExt31.test(file.name)?'video':'';
   if(type==='video'&&!videoMime31.test(file.type)){
    const ext=file.name.split('.').pop().toLowerCase();
    file=new File([file],file.name,{type:({mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm',ogv:'video/ogg'})[ext]});
   }
   return type?[{type,name:file.name,file}]:[];
  });
  input.value='';
  if(!items.length){toast('請選擇 圖片、影片或 PDF 檔案');return}
  const panel=document.createElement('section');main.replaceChildren(panel);
  picker22(panel,{items,title:items[0].name,folderTitle:folderTitle||items[0].name.replace(/\.[^.]+$/,''),origin:'本機檔案',read:directRead22});
 };
 input.click();
}
function setupV2ph32(){
 popup('更新微圖坊收錄','<div class="setup21 setup22"><p>在已安裝腳本管理器的 Firefox 更新全站收錄。新版支援從第一頁自動收錄到末頁。</p><a class="update32" href="./web-collector.user.js">更新全站收錄 1.4</a><p>更新完成後，重新整理微圖坊相簿，按右側「收錄」，選好資料夾後按「收錄整本」。請保持兩個分頁開啟。</p><button class="copy32">複製安裝網址</button><small>如果只看到程式碼，請在 Violentmonkey 選「從網址安裝」，貼上複製的網址。</small></div>');
 const link=section.querySelector('.update32');
 link.onclick=e=>e.stopPropagation();
 section.querySelector('.copy32').onclick=async e=>{
  const b=e.currentTarget;
  try{await navigator.clipboard.writeText(link.href);b.textContent='已複製安裝網址'}catch{prompt('請複製安裝網址',link.href)}
 };
}
function setupCollector(){
 const firefox=/Firefox\//.test(navigator.userAgent);
 const mobile=/Android/i.test(navigator.userAgent);
 popup('設定全站收錄','<div class="setup21 setup22"><div class="demo21">'+icon('files')+'<b>網頁圖片、影片與 PDF</b><span>收錄</span></div>'+
 '<p>在平常開網站的瀏覽器設定一次。舊版冰楓腳本只支援冰楓，需另外安裝全站版。</p>'+
 '<h3>1　確認有腳本管理器</h3>'+
 (mobile&&!firefox?'<p>若在 Brave 只看到程式碼，請用 Android 版 Firefox 開啟這個設定頁，完成以下兩步。</p><button class="copy22">複製設定頁網址</button>':'')+
 '<a href="https://addons.mozilla.org/zh-TW/firefox/addon/violentmonkey/">Firefox · 安裝 Violentmonkey ↗</a>'+
 '<details><summary>其他支援擴充功能的瀏覽器</summary><a href="https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo">安裝 Tampermonkey ↗</a></details>'+
 '<h3>2　安裝右側「收錄」按鈕</h3><p>全站版會在一般網頁顯示按鈕。按下後才讀取圖片、影片、PDF 清單和頁面標題，檔案保存在這個瀏覽器。</p>'+
 '<label><input type="checkbox"> 我已在這個瀏覽器啟用腳本管理器</label><a class="get21" hidden href="./web-collector.user.js">安裝或更新全站收錄 1.4</a>'+
 '<p>安裝後重新開啟原站，按「收錄」並勾選要儲存的檔案。內建 PDF 閱讀器、受保護頁面可能沒有按鈕，請下載後用「我的收錄 → 匯入檔案」。</p>'+
 '<details><summary>只想用冰楓版</summary><a href="./bingfong-collector.user.js">安裝冰楓收錄</a></details></div>');
 const box=section.querySelector('.setup22');
 box.querySelector('input').onchange=e=>box.querySelector('.get21').hidden=!e.target.checked;
 const copy=box.querySelector('.copy22');
 if(copy)copy.onclick=async()=>{
  const url=new URL('./?setup=collect&recover=33',location.href).href;
  try{await navigator.clipboard.writeText(url);copy.textContent='已複製，請貼到 Firefox 網址列'}catch{prompt('請複製這個網址',url)}
 };
 for(const a of box.querySelectorAll('a')){a.target='_blank';a.rel='noopener noreferrer';a.onclick=e=>e.stopPropagation()}
}
function collectionEntry22(value){
 const u=new URL(value);
 if(!/^https?:$/.test(u.protocol)||u.hostname.endsWith('.invalid')||u.origin===location.origin||u.hostname==='bingfong.com')return;
 const direct=/\.(pdf|png|jpeg|jpg|webp|gif|avif|bmp|mp4|webm|mov|m4v|ogv)$/i.exec(u.pathname);
 if(direct&&direct[1].toLowerCase()==='pdf'){
  const site=document.createElement('section');main.replaceChildren(site);footer.replaceChildren();
  site.className='saved19';
  site.innerHTML='<div class="scHeading">'+icon('file-text')+'<h1>PDF 文件</h1></div><p>'+esc(u.hostname)+'</p><p class="fileTitle22">'+esc(u.pathname.split('/').pop())+'</p><button class="openPdf22">收錄並閱讀</button>'+btn("externalOnly","external-link","原站開啟")+'<p role="status"></p>';
  const button=site.querySelector('.openPdf22'),note=site.querySelector('[role=status]');
  const getFolder=folderField25(site,u.pathname.split('/').pop().replace(/\.pdf$/i,'')||u.hostname);
  button.before(site.querySelector('.destination25'));
  button.onclick=async()=>{
   stopPreview?.();
  const destination=getFolder();
   button.disabled=true;note.textContent='正在讀取 PDF…';
   try{
    const file=await directRead22({type:'pdf',url:value});
    const key=await savePdf22(u.pathname.split('/').pop(),file,u.origin,destination);
    if(site.isConnected)go(albumHome+'/'+key);
   }catch{
    note.textContent='無法直接收錄。可在原站下載，再從「我的收錄」匯入。';
    button.disabled=false;
   }
  };
  icons();return true;
 }
 const signal=controller.signal;
 const right=document.createElement('button');
 right.className='web22';right.textContent='收錄';
 document.body.append(right);
 signal.addEventListener('abort',()=>right.remove(),{once:true});
 right.onclick=async()=>{
  right.disabled=true;right.textContent='讀取中';
  let items=[];
  let title=u.hostname;
  try{
   if(direct)items=[{type:videoExt31.test(u.pathname)?'video':'img',name:u.pathname.split('/').pop(),url:value}];
   else{
    const res=await fetch(value,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
    if(!res.ok)throw Error();
    const mime=res.headers.get('Content-Type')||'';
    if(mime.startsWith('application/pdf'))items=[{type:'pdf',name:title+'.pdf',url:value}];
    else if(videoMime31.test(mime))items=[{type:'video',name:title,url:value}];
    else if(mime.startsWith('image/'))items=[{type:'img',name:title,url:value}];
    else if(mime.includes('html')){
     const temp=document.createElement('template');
     temp.innerHTML=await res.text();
     title=temp.content.querySelector('title')?.textContent?.trim().slice(0,120)||title;
     items=mediaOnPage(temp.content,res.url,false).filter(x=>/^https:\/\//.test(x.url));
    }
   }
  }catch{}
  if(signal.aborted)return;
  right.disabled=false;right.textContent='收錄';
  if(!items.length){
   popup('收錄這個網站','<div class="setup21"><p>網站未提供可直接讀取的圖片、影片或 PDF。可開啟原站使用全站收錄按鈕，或下載檔案後匯入。</p>'+btn('externalOnly','external-link','開啟原站')+'<button class="goSetup22">設定全站收錄</button>'+btn('saved19','files','我的收錄')+'</div>');
   section.querySelector('.goSetup22').onclick=()=>{dialog.close();setupCollector()};icons();return;
  }
  reset();const panel=document.createElement('section');main.replaceChildren(panel);
  picker22(panel,{items,title,origin:u.origin,read:directRead22});
 };
}
const albumHome='https://private.invalid/collections',albumPrefix='pb-collection-19:',albumCache='pb-local-pictures-v1';
const pictureRoot=new URL('./__savedpics/',location.href).href;
function storedPath(key,n){return pictureRoot+key+'/'+n}
function isBfPicture(src){
 return typeof src==='string'&&/^https:\/\/(?:bingfong\.com\/data\/attachment\/forum|img\.bingfong\.com\/bingfeng\/forum)\/(?:[\w-]+\/)+[\w-]+(?:\.[\w-]+)*\.(?:jpe?g|png|webp|gif)$/i.test(src);
}
function savedSet(){
 return Object.keys(localStorage).filter(k=>k.startsWith(albumPrefix)).flatMap(k=>{
  try{
   const a=JSON.parse(localStorage.getItem(k));
   return a&&a.key===k.slice(albumPrefix.length)&&/^[a-f0-9-]{36}$/.test(a.key)&&Array.isArray(a.pages)?[a]:[];
  }catch{return []}
 }).sort((a,b)=>b.time-a.time);
}
async function readyPictures(){
 if(!navigator.serviceWorker||!window.caches)throw Error('這個瀏覽器未開放離線儲存。');
 const sw=navigator.serviceWorker;
 // ready may resolve before clients.claim(). Ask the actual controller, including
 // when an older version is still active during a Pages update.
 await new Promise((resolve,reject)=>{
  function done(){
   clearTimeout(timer);
   sw.removeEventListener('controllerchange',ask);
   sw.removeEventListener('message',answer);
  }
  function answer(e){
   if(e.source===sw.controller&&e.data==='pb-pictures-ready'){done();resolve()}
  }
  function ask(){
   try{sw.controller?.postMessage('pb-pictures-check')}catch{}
  }
  const timer=setTimeout(()=>{done();reject(Error('離線功能尚未就緒，請確認網路連線後重試。'))},45000);
  sw.addEventListener('controllerchange',ask);
  sw.addEventListener('message',answer);
  ask();
 });
 return caches.open(albumCache);
}
async function discardSet(key,cache){
 const prefix=pictureRoot+key+'/';
 const keys=await cache.keys();
 await Promise.all(keys.filter(r=>r.url.startsWith(prefix)).map(r=>cache.delete(r)));
 localStorage.removeItem(albumPrefix+key);
}
async function saveSet(title,source,items,notify,channel=null,destination){
 if(!items.length)throw Error('這篇沒有可收錄的圖片。');
 notify(0,items.length);
 const cache=await readyPictures();
 const key=crypto.randomUUID(),pages=new Array(items.length).fill(false);
 const videos=items.flatMap((item,i)=>item.type==='video'?[i]:[]);
 let cursor=0,done=0,failedVideos=0;
 const write=()=>localStorage.setItem(albumPrefix+key,JSON.stringify({title,key,source,pages,videos,folder:destination(),time:Date.now()}));
 async function worker(){
  while(cursor<items.length){
   const n=cursor++,item=items[n],path=storedPath(key,n);
   try{
    let response;
    if(channel?.media){
     response=await channel.media(item);
     if(!response)throw Error();
    }else{
    const copy=channel&&!item.startsWith('https://img.bingfong.com/')?await channel.read(n):null;
    if(!copy&&!isBfPicture(item)&&!item.startsWith('blob:'+location.origin+'/'))throw Error();
    response=copy?new Response(copy):await fetch(item,{mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});
    }
    if(item.type==='video'){
     const file=response instanceof Blob?response:await response.blob();
     if(!videoType31(file))throw Error('影片格式或大小不支援');
     await cache.put(path,new Response(file));
     await checkVideo31(await (await cache.match(path)).blob());
     pages[n]=true;
    }else{
    if(!response.ok&&response.type!=='opaque')throw Error();
    await cache.put(path,response);
    // A cross-origin opaque response can be an error page. Decode the saved copy.
    const check=new Image();
    check.src=path;
    await check.decode();
    if(check.naturalWidth<16||check.naturalHeight<16)throw Error();
    pages[n]=true;
    check.removeAttribute('src');
    }
   }catch(e){if(item.type==='video')failedVideos++;console.warn('picture save',e.name,e.message);await cache.delete(path).catch(()=>{})}
   notify(++done,items.length);
  }
 }
 if(videos.length)await worker();else await Promise.all([worker(),worker()]);
 const saved=pages.filter(Boolean).length;
 if(!saved&&failedVideos)throw Error('影片無法儲存。請確認是可下載且能播放的檔案，每部限 128 MB。');
 if(!saved)throw Error('未能儲存圖片，請檢查網路、儲存空間或原站權限。');
 try{write()}catch{await discardSet(key,cache);throw Error('裝置可用空間不足。')}
 return {key,saved,total:items.length,failedVideos};
}
function attachCollection(site,getInfo){
 const box=document.createElement('aside');
 box.className='collect19';
 box.innerHTML='<button title="收錄這篇的所有圖片">'+icon('bookmark-plus')+'<span>收錄</span></button><div role="status" hidden></div>';
 site.append(box);icons();
 const button=box.querySelector('button'),label=button.querySelector('span'),note=box.querySelector('div');
 let busy=false,stored=null;
 function clear(){stored=null;note.hidden=true;label.textContent='收錄'}
 button.onclick=async()=>{
  if(busy)return;
  if(stored){
   if(document.fullscreenElement===site)await document.exitFullscreen().catch(()=>{});
   go(albumHome+'/'+stored);return;
  }
  busy=true;button.disabled=true;note.hidden=true;
  const {title,source,items}=getInfo();
  try{
   const destination=await askFolder25(title);
   if(!destination||!site.isConnected)return;
   label.textContent='儲存中';
   const result=await saveSet(title,source,items,(n,total)=>label.textContent=n?n+'/'+total:'準備中',null,destination);
   stored=result.key;
   label.textContent='已收錄';
   note.textContent='已存 '+result.saved+' / '+result.total+' 張'+(result.saved<result.total?'，部分圖片無法載入':'')+'。點「已收錄」查看。';
   note.hidden=false;setTimeout(()=>note.hidden=true,6000);
  }catch(e){
   label.textContent='重試';note.textContent=e.message;note.hidden=false;
  }finally{busy=false;button.disabled=false}
 };
 return clear;
}
function albumPage(value){
 if(value!==albumHome&&!value.startsWith(albumHome+'/'))return false;
 const key=value.slice(albumHome.length+1),sets=savedSet(),a=sets.find(x=>x.key===key);
 const panel=document.createElement('section');
 main.replaceChildren(panel);footer.replaceChildren();
 if(a?.kind==='pdf'){pdfReader22(panel,a,controller.signal);return true}
 if(a){
  panel.className='paper bfForum';
  panel.innerHTML='<div class="bfTools"><button class="savedBack">‹ 我的收錄</button>'+homeButton26()+'<button class="savedFull">全螢幕</button></div><h2>'+esc(a.title)+'</h2><p>本機收錄 '+mediaCount31(a)+'</p>';
  panel.querySelector('.savedBack').onclick=()=>go(albumHome);
  const full=panel.querySelector('.savedFull');
  collectionReader26(panel,full);
  a.pages.forEach((ok,n)=>{
   if(ok===null)return;
   const missing=()=>{const text=document.createElement('div');text.className='missing19';text.textContent='第 '+(n+1)+' 項'+(isVideo31(a,n)?'影片':'圖片')+'未儲存';return text};
   if(!ok){panel.append(missing());return}
   if(isVideo31(a,n)){savedVideo31(panel,a.key,n);return}
   const img=document.createElement('img');
   img.loading=n?'lazy':'eager';img.alt='第 '+(n+1)+' 張';img.src=storedPath(a.key,n);
   img.onerror=()=>img.replaceWith(missing());panel.append(img);
  });
  if(navigator.userActivation?.isActive)full.click();
  return true;
 }
 if(key.startsWith('folders/')){
  const [,id,view]=key.split('/');
  renderFolder25(panel,sets,id,value,view);return true;
 }
 renderShelf25(panel,sets);return true;
}
function batchPictures(port){
 const pending=new Map();
 port.onmessage=({data})=>{
  const send=pending.get(data?.n);
  if(!send)return;
  const blob=data.blob;
  send(blob instanceof Blob&&blob.size<=48*1024*1024&&/^image\/(jpeg|webp|gif|png)$/i.test(blob.type)?blob:null);
 };
 return {
  read(n){
   return new Promise(resolve=>{
    const timer=setTimeout(()=>finish(null),23000);
    function finish(b){clearTimeout(timer);pending.delete(n);resolve(b)}
    pending.set(n,finish);
    port.postMessage({n});
   });
  },
  complete(saved){port.postMessage({done:true,saved});port.close()}
 };
}
function receiveBf(){
 const sender=window.opener,origin='https://bingfong.com';
 history.replaceState(history.state,'',location.pathname);
 openPage();
 const panel=document.createElement('section');panel.className='paper';
 main.replaceChildren(panel);
 panel.innerHTML='<h2>冰楓收錄</h2><p>正在接收圖片清單…</p>'+btn('saved19','images','我的收錄');
 icons();
 const note=panel.querySelector('p'),signal=controller.signal;
 const timeout=setTimeout(()=>{note.textContent='未收到圖片清單，請回到冰楓原站重試。';window.removeEventListener('message',listen)},24000);
 async function listen(e){
  if(!e.isTrusted||e.source!==sender||!sender||e.origin!==origin)return;
  const modern=e.data?.type==='pb-batch-21'&&e.ports.length===1;
  if(!modern&&e.data?.type!=='pb-pics-19')return;
  clearTimeout(timeout);window.removeEventListener('message',listen);
  window.opener=null;
  const links=e.data.urls;
  if(!Array.isArray(links)||!links.length||links.length>1500||!links.every(u=>isBfPicture(u)||(modern&&u===''))){note.textContent='無法辨識冰楓圖片。';return}
  const title=String(e.data.title||'冰楓收錄').trim().slice(0,160);
  const channel=modern?batchPictures(e.ports[0]):null;
  // A mobile thumbnail can return HTML. Fall back only to a public attachment
  // already catalogued under the identical thread ID.
  if(modern&&Array.isArray(e.data.tids))links.forEach((url,i)=>{
   const tid=e.data.tids[i];
   if(url||typeof tid!=='string'||!/^\d+$/.test(tid))return;
   const row=topics.find(x=>x.id===tid);
   const path=row?.images[0]||row?.cover;
   if(path)links[i]=new URL(path,origin).href;
  });
  try{
   const destination=await askFolder25(title);
   if(!destination||!panel.isConnected){channel?.complete(0);if(panel.isConnected)go(albumHome);return}
   const result=await saveSet(title,origin,modern?links:[...new Set(links)],(n,total)=>note.textContent='已處理 '+n+' / '+total+' 張，請保留原站分頁。',channel,destination);
   channel?.complete(result.saved);
   if(panel.isConnected)go(albumHome+'/'+result.key);
  }catch(e){channel?.complete(0);note.textContent=e.message}
 }
 if(sender){
  window.addEventListener('message',listen,{signal});
  sender.postMessage('pb-receive-19',origin);
 }
}

function scLaunch24(id){
 if(!/^[0-9]{2,15}$/.test(id))return scHome;
 const doc=scribdDocs.find(row=>row[0]===id);
 return 'https://www.scribd.com/document/'+id+(doc?'/'+doc[3]:'');
}
// Only a real file may enter the document library. The embeds and /document/
// links point to HTML viewers and are never treated as an original PDF.
function scOriginal24(menu,title){
 const link=menu.querySelector('.scDirect24');
 const note=link.querySelector('[role=status]');
 const address=link.querySelector('input');
 const submit=link.querySelector('button');
 const live=controller.signal;
 link.onsubmit=async e=>{
  e.preventDefault();e.stopPropagation();
  let url;
  try{
   url=new URL(address.value.trim());
   if(url.protocol!=='https:'||url.username||url.password)throw Error();
  }catch{note.textContent='請貼上 HTTPS 檔案網址。';return}
  if(scRoute(url.href)){note.textContent='這是 Scribd 閱讀頁。請在原站按 Download 下載檔案，再按「匯入圖片或 PDF」。';return}
  submit.disabled=true;note.textContent='正在檢查檔案…';
  try{
   const r=await fetch(url.href,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.any([live,AbortSignal.timeout(45000)])});
   if(!r.ok||r.status===206||/text\/html/i.test(r.headers.get('content-type')||''))throw Error();
   if(Number(r.headers.get('content-length'))>maxPdf22){note.textContent='檔案超過 96 MB。';return}
   const blob=await r.blob();
   if(live.aborted||!menu.isConnected||!dialog.open)return;
   const pdf=(await blob.slice(0,5).text())==='%PDF-';
   if(!pdf&&!imageType22(blob))throw Error();
   let name=url.pathname.split('/').pop()||'';
   try{name=decodeURIComponent(name)}catch{}
   if(!/\.(pdf|png|jpe?g|gif|avif|bmp|webp)$/i.test(name))name=title+(pdf?'.pdf':'');
   const item={file:blob,name,type:pdf?'pdf':'img'};
   reset();scrollTo(0,0);
   const panel=document.createElement('section');main.replaceChildren(panel);
   picker22(panel,{items:[item],title:name,folderTitle:title,origin:url.origin,read:directRead22});
  }catch{note.textContent='未取得可讀的圖片或 PDF。若需登入或網站限制讀取，請先下載再匯入。'}
  finally{submit.disabled=false}
 };
}

const scribdDocs=[["803986899", "林襄｜薫 Kaoru", 0, "%E6%9E%97%E8%A5%84-%E6%97%A5%E6%9C%AC%E7%89%881st%E5%AF%AB%E7%9C%9F%E9%9B%86-%E8%96%AB-Kaoru", "https://imgv2-1-f.scribdassets.com/img/document/803986899/111x142/366577a531/1?v=1"], ["1008001430", "陳怡叡 Yuri｜與你，南島寫真", 0, "%E8%88%87%E4%BD%A0-Yuri-%E9%99%B3%E6%80%A1%E5%8F%A1%E7%9A%84%E5%8D%97%E5%B3%B6%E5%AF%AB%E7%9C%9F", "https://imgv2-2-f.scribdassets.com/img/document/1008001430/111x142/fc22dc7c99/1?v=1", {"pages": 132, "pdfMB": 42.8}], ["875333494", "林莎 × 元元｜友達以上，莎元滿滿", 0, "%E5%8F%8B%E9%81%94%E4%BB%A5%E4%B8%8A-%E8%8E%8E%E5%85%83%E6%BB%BF%E6%BB%BF-%E6%9E%97%E8%8E%8E-x-%E5%85%83%E5%85%83%E5%AF%AB%E7%9C%9F%E6%9B%B8", "https://imgv2-2-f.scribdassets.com/img/document/875333494/111x142/5e1aaabae7/1?v=1"], ["747486447", "元元｜元氣東京", 0, "%E5%85%83%E5%85%83-%E5%85%83%E6%B0%A3%E6%9D%B1%E4%BA%AC%E5%90%B3%E5%A9%95%E5%AE%89%E5%AF%AB%E7%9C%9F%E6%9B%B8", "https://imgv2-2-f.scribdassets.com/img/document/747486447/111x142/f052ce385a/1?v=1"], ["713731796", "林襄 × 黃上晏｜自然系女子旅行", 0, "%E8%87%AA%E7%84%B6%E7%B3%BB%E5%A5%B3%E5%AD%90%E6%97%85%E8%A1%8C-%E6%9E%97%E8%A5%84X%E9%BB%83%E4%B8%8A%E6%99%8F-%E6%80%A7%E6%84%9F%E6%AF%94%E5%9F%BA%E5%B0%BC%E5%AF%AB%E7%9C%9F-151P", "https://imgv2-2-f.scribdassets.com/img/document/713731796/111x142/950035b1a6/1?v=1"], ["825537026", "鄭家純｜泰純了", 0, "%E9%84%AD%E5%AE%B6%E7%B4%94%E6%B3%B0%E5%9C%8B%E5%80%8B%E4%BA%BA%E5%AF%AB%E7%9C%9F%E6%9B%B8-%E6%B3%B0%E7%B4%94%E4%BA%86", "https://imgv2-2-f.scribdassets.com/img/document/825537026/111x142/fb40c2c396/1?v=1"], ["1014785927", "貴貴｜眾望所貴", 0, "%E7%9C%BE%E6%9C%9B%E6%89%80%E8%B2%B4-Z%E5%92%96%E5%B0%8F%E6%A8%A1-%E8%B2%B4%E8%B2%B4%E5%AF%AB%E7%9C%9F%E6%9B%B8-%E9%99%84%E8%B2%B4%E8%B2%B4%E7%95%AB%E7%95%AB%E7%B9%AA%E6%9C%AC-Z%E5%92%96%E5%B0%8F%E6%A8%A1-%E8%B2%B4%E8%B2%B4-Z-Library", "https://imgv2-2-f.scribdassets.com/img/document/1014785927/111x142/f7439727ab/1?v=1"], ["603734183", "鄭家純｜我是 ili", 0, "%E9%9B%9E%E6%8E%92%E5%A6%B9-%E6%88%91%E6%98%AFili%E9%84%AD%E5%AE%B6%E7%B4%94-%E5%AF%AB%E7%9C%9F%E6%9B%B8-%E9%84%AD%E5%AE%B6%E7%B4%94-%E9%9B%9E%E6%8E%92%E5%A6%B9-Popcorn-Publishing-LTD", "https://imgv2-2-f.scribdassets.com/img/document/603734183/111x142/6e12bb891f/1?v=1"], ["1046249725", "斎藤恭代｜Fortuna", 1, "%E6%96%8E%E8%97%A4%E6%81%AD%E4%BB%A3%E5%86%99%E7%9C%9F%E9%9B%86-Fortuna-%E9%80%B1%E3%83%97%E3%83%AC-PHOTO-BOOK-%E3%83%87%E3%82%B8%E3%82%BF%E3%83%AB%E9%99%90%E5%AE%9A", "https://imgv2-1-f.scribdassets.com/img/document/1046249725/111x142/aa0462c1ed/1?v=1"], ["915124661", "天羽希純｜きすみすき", 1, "Apk-tw-Photobook-%E5%A4%A9%E7%BE%BD%E5%B8%8C%E7%B4%94%E5%86%99%E7%9C%9F%E9%9B%86-%E3%81%8D%E3%81%99%E3%81%BF%E3%81%99%E3%81%8D", "https://imgv2-2-f.scribdassets.com/img/document/915124661/111x142/e7161e06a8/1?v=1"], ["865340455", "田中美久｜きみは、うつくしい。", 1, "Photobook-Miku-Tanaka-%E7%94%B0%E4%B8%AD%E7%BE%8E%E4%B9%85-You-are-beautiful-%E3%81%8D%E3%81%BF%E3%81%AF-%E3%81%86%E3%81%A4%E3%81%8F%E3%81%97%E3%81%84", "https://imgv2-1-f.scribdassets.com/img/document/865340455/111x142/e154303242/1?v=1"], ["1046249944", "斎藤恭代｜Real Figure", 1, "%E6%96%8E%E8%97%A4%E6%81%AD%E4%BB%A3-Real-Figure-%E3%83%BC%E6%97%A5%E6%9C%AC%E3%81%AE%E5%A5%B3%E6%80%A7%E3%81%AF%E7%BE%8E%E3%81%97%E3%81%84%E3%83%BC-%E5%85%A8%E3%82%AB%E3%83%83%E3%83%88-FRIDAY%E3%83%87%E3%82%B8%E3%82%BF%E3%83%AB%E5%86%99%E7%9C%9F%E9%9B%86", "https://imgv2-1-f.scribdassets.com/img/document/1046249944/111x142/c339fbf7e5/1?v=1"], ["780138461", "小嶋陽菜｜女の子の神様", 1, "%E6%97%A5%E6%9C%AC%E5%81%B6%E5%83%8F%E5%86%99%E7%9C%9F%E9%9B%86-%E5%B0%8F%E5%B6%8B%E9%99%BD%E8%8F%9C-%E5%A5%B3%E3%81%AE%E5%AD%90%E3%81%AE%E7%A5%9E%E6%A7%98", "https://imgv2-1-f.scribdassets.com/img/document/780138461/111x142/6093b3c008/1?v=1"], ["624347148", "浅倉唯｜イツザイ。", 1, "%E3%83%87%E3%82%B8%E3%82%BF%E3%83%AB%E9%99%90%E5%AE%9A-Yj-Photo-Book-%E6%B5%85%E5%80%89%E5%94%AF%E5%86%99%E7%9C%9F%E9%9B%86-%E3%82%A4%E3%83%84%E3%82%B6%E3%82%A4-%E5%AE%8C%E5%85%A8%E3%82%A2%E3%83%8A%E3%82%B6%E3%83%BC%E3%82%AB%E3%83%83%E3%83%88ver-%E6%B5%85%E5%80%89%E5%94%AF-Takeo-Dec", "https://imgv2-2-f.scribdassets.com/img/document/624347148/111x142/6931a45d7a/1?v=1"], ["802995166", "田中美久｜Temptation", 1, "Miku-Tanaka-%E7%94%B0%E4%B8%AD%E7%BE%8E%E4%B9%85-FLASH%E3%83%86-%E3%82%B7-%E3%82%BF%E3%83%AB%E5%86%99%E7%9C%9F%E9%9B%86-Temptation", "https://imgv2-2-f.scribdassets.com/img/document/802995166/111x142/c041169be0/1?v=1"], ["852542667", "山本梓寫真集", 1, "apk-tw-%E5%B1%B1%E6%9C%AC%E6%A2%93-%E5%AF%AB%E7%9C%9F%E9%9B%86", "https://imgv2-1-f.scribdassets.com/img/document/852542667/111x142/432ca1efe6/1?v=1"], ["843224379", "JKT48｜Heart & Harmony", 2, "JKT48-Heart-Harmony-Digital-Photobook", "https://imgv2-1-f.scribdassets.com/img/document/843224379/111x142/d4c813e88b/1?v=1"], ["566943592", "JKT48｜Handmade With Love", 2, "JKT48-Digital-Photobook-Handmade-With-Love", "https://imgv2-1-f.scribdassets.com/img/document/566943592/111x142/0879da9f47/1?v=1"], ["622670426", "JKT48｜Valentine", 2, "JKT48-be-my-Valentine", "https://imgv2-1-f.scribdassets.com/img/document/622670426/111x142/2fd798a066/1?v=1"], ["847909272", "JKT48｜Smile at Home", 2, "01-JKT48-1st-Digital-Photobook-Smile-at-Home", "https://imgv2-1-f.scribdassets.com/img/document/847909272/111x142/a423d608c1/1?v=1"], ["658674089", "JKT48｜The Librarians", 2, "The-Librarians-JKT48-Digital-Photobook", "https://imgv2-1-f.scribdassets.com/img/document/658674089/111x142/0b60dfe839/1?v=1"], ["841038566", "JKT48｜Wonderland", 2, "JKT48-13th-Anniversary-Concert-Photobook", "https://imgv2-1-f.scribdassets.com/img/document/841038566/111x142/eb94174b49/1?v=1"], ["714041277", "JKT48｜Flowe12ful", 2, "Flowe12ful-JKT48-12th-Anniversary-Concert-Digital-Photobook", "https://imgv2-1-f.scribdassets.com/img/document/714041277/111x142/08a513e726/1?v=1"], ["1019826735", "JKT48｜Raidant Hues", 2, "JKT48-Digital-Photobook-RAIDANT-HUES-JKT48", "https://imgv2-1-f.scribdassets.com/img/document/1019826735/111x142/516947efa4/1?v=1"]],scGroups=['台灣寫真','日本寫真','印尼寫真'];
const scHome='https://www.scribd.com/docs',scState=new WeakMap();
function scRoute(value){
 let u;
 try{u=new URL(value)}catch{return}
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/^((www|[a-z]{2}|m)\.)?scribd\.com$/.test(u.hostname))return;
 const id=u.pathname.match(/^\/(?:document|doc|embeds|mobile\/doc)\/(\d{1,15})(?:\/|$)/i)?.[1];
 if(id)return id;
 if(/^\/(?:(?:home|docs)\/?)?$/.test(u.pathname))return 'list';
}
function scribdPage(value){
 const id=scRoute(value);
 if(!id)return false;
 const site=document.createElement('section'),signal=controller.signal;
 main.replaceChildren(site);
 footer.replaceChildren();
 if(id!=='list'){
  const match=scribdDocs.find(x=>x[0]===id),title=match?.[1]||'Scribd 文件 '+id;
  site.className='embeddedSite scView';
  site.innerHTML='<div class="embeddedBar"><button class="scBack">'+icon("chevron-left")+'寫真集</button><span>'+esc(title)+'</span><button class="scFull">'+icon("maximize")+'全螢幕</button></div><div class="scFrame"></div><small>可讀頁數依 Scribd 授權而定。<a rel="noopener noreferrer" target="_blank" href="https://www.scribd.com/document/'+id+'">原站查看 ↗</a></small>';
  const frame=document.createElement('iframe');
  frame.title=title;frame.referrerPolicy="origin";
  frame.sandbox="allow-scripts allow-same-origin allow-forms";
  frame.src='https://www.scribd.com/embeds/'+id+'/content';
  site.querySelector('.scFrame').append(frame);
  site.querySelector('a').onclick=e=>e.stopPropagation();
  site.querySelector('.scBack').onclick=()=>scRoute(t.stack[t.i-1])==='list'?action('back'):go(scHome);
  edgeReader(site,site.querySelector('.scFull'));
  function size(){if(!site.classList.contains('edge11'))site.style.height=Math.max(200,innerHeight-site.getBoundingClientRect().top)+'px'}
  size();window.addEventListener('resize',size,{signal});
  scCollector23(site,value,match,title);
  remember(value,title);icons();return true;
 }
 const state=scState.get(t)||{query:'',group:'',page:1};
 scState.set(t,state);
 site.className='scLibrary';
 site.innerHTML='<div class="scHeading">'+icon('files')+'<h1>Scribd 寫真集</h1></div><div class="scHome23"><span>站內精選 · 公開封面</span><a href="https://www.scribd.com/home" target="_blank" rel="noopener noreferrer">Scribd 原站 ↗</a></div><form>'+icon('search')+'<input aria-label="搜尋寫真或貼上 Scribd 網址" type="search" placeholder="搜尋寫真或貼上 Scribd 網址"><button>開啟</button></form><div class="scOptions"><select aria-label="寫真地區"><option value="">全部地區</option>'+scGroups.map((g,i)=>'<option value="'+i+'">'+g+'</option>').join('')+'</select><span role="status"></span></div><div class="scGrid"></div><div class="bfPager"><button>‹ 上一頁</button><b></b><button data-delta="1">下一頁 ›</button></div>';
 site.querySelector('.scHome23 a').onclick=e=>e.stopPropagation();
 scCollector23(site,value,null,'Scribd 寫真集');
 const input=site.querySelector('input'),group=site.querySelector('select'),grid=site.querySelector('.scGrid'),pager=site.querySelector('.bfPager');
 input.value=state.query;group.value=state.group;
 const docLink=r=>'https://www.scribd.com/document/'+r[0]+'/'+r[3];
 function render(){
  const q=state.query.trim().toLowerCase(),rows=scribdDocs.filter(r=>(!state.group||state.group===String(r[2]))&&[r[0],r[1],scGroups[r[2]],'寫真集 写真集 photobook'].join(' ').toLowerCase().includes(q));
  const total=Math.max(1,Math.ceil(rows.length/12));
  state.page=Math.min(state.page,total);
  site.querySelector('[role=status]').textContent='收錄 '+rows.length+' 本寫真';
  pager.hidden=total<2;
  pager.querySelector('b').textContent=state.page+' / '+total;
  pager.firstChild.disabled=state.page===1;pager.lastChild.disabled=state.page===total;
  grid.replaceChildren();
  if(!rows.length)grid.textContent=scRoute(q)?'按「開啟」閱讀這份文件。':'找不到符合的寫真集。也可以貼上 Scribd 文件網址。';
  rows.slice((state.page-1)*12,state.page*12).forEach(r=>{
   const b=document.createElement('button');
   b.innerHTML='<div><img loading="lazy" referrerpolicy="no-referrer" alt="" src="'+esc(r[4])+'"></div><small>'+scGroups[r[2]]+'</small><b>'+esc(r[1])+'</b>';
   b.querySelector('img').onerror=()=>b.firstChild.textContent='Scribd';
   b.onclick=()=>go(docLink(r));grid.append(b);
  });
 }
 pager.firstChild.onclick=()=>{state.page--;render();scrollTo(0,0)};
 pager.lastChild.onclick=()=>{state.page++;render();scrollTo(0,0)};
 input.oninput=group.onchange=()=>{state.page=1;state.group=group.value;state.query=input.value;render()};
 site.querySelector('form').onsubmit=e=>{
  e.preventDefault();e.stopPropagation();
  const value=input.value.trim(),route=scRoute(value);
  if(route){state.query='';state.page=1;go(value)}
  else if(grid.childElementCount===1)grid.firstChild.click();
  else input.blur();
 };
 remember(value,'Scribd 寫真集');render();icons();return true;
}

// The cross-origin reader exposes neither page images nor PDF bytes.
// Keep the document download and the optional thumbnail separate.
function scCollector23(site,value,doc,title){
 const saveButton=document.createElement('button');
 saveButton.type='button';saveButton.className='scSave23';saveButton.textContent='收錄';
 site.append(saveButton);
 saveButton.onclick=async()=>{
  if(document.fullscreenElement===site)await document.exitFullscreen().catch(()=>{});
  if(site.classList.contains('edge11'))site.querySelector('.edgeExit')?.click();
  if(!site.isConnected)return;
  const covers=doc?[{type:'img',name:doc[1],url:doc[4]}]:
   [...site.querySelectorAll('.scGrid button img')].map(img=>({type:'img',name:img.closest('button').querySelector('b').textContent,url:img.src}));
  const reader=site.classList.contains('scView');
  const bookmarked=db.marks.some(x=>x.url===value);
  popup('收錄到本機','<div class="scMenu23">'+
   (reader?'<strong class="scBook24">'+esc(title)+'</strong>'+(doc?.[5]?'<span class="scMeta24">原站標示 '+doc[5].pages+' 頁 · PDF '+doc[5].pdfMB+' MB</span>':'')+'<a class="scDownload24" rel="noopener noreferrer" target="_blank" href="'+scLaunch24(scRoute(value))+'">'+icon('external-link')+'到 Scribd 查看下載選項 ↗</a><p>若有 Download，請選擇 PDF，下載後回到這裡匯入。只有預覽時無法收錄整本。</p>':'<p>請先點開一本寫真，再按「收錄」查看原站下載方式。</p>')+
   '<input hidden type="file" multiple accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp">'+
   '<button class="scFiles23">'+icon('files')+'匯入圖片或 PDF</button><p>保留 PDF 原檔。開啟後，可按「轉圖集」將每頁存成圖片。</p>'+
   '<details><summary>已有 PDF 或圖片的直接網址</summary><form class="scDirect24"><input type="url" aria-label="原檔網址" placeholder="https://…" autocomplete="off" required><button>讀取</button><p role="status"></p></form></details>'+
   (reader?'<button class="scMark23" '+(bookmarked?'disabled':'')+'>'+icon('bookmark')+(bookmarked?'已加入書籤':'將文件網址加入書籤')+'</button>':'')+
   btn("saved19","folder-heart","我的收錄")+
   (covers.length?'<button class="scCovers23">'+icon('images')+(reader?'只存封面縮圖':'只選封面縮圖（'+covers.length+' 張）')+'</button>':'')+'</div>');
  const original=section.querySelector('.scDownload24');
  if(original)original.onclick=e=>e.stopPropagation();
  scOriginal24(section.querySelector('.scMenu23'),title);
  const choose=section.querySelector('.scCovers23');
  if(choose)choose.onclick=()=>{
   reset();scrollTo(0,0);
   const panel=document.createElement('section');main.replaceChildren(panel);
   picker22(panel,{items:covers,title:title+' · 封面縮圖',folderTitle:title,origin:new URL(value).origin,read:directRead22});
  };
  const input=section.querySelector('input[type=file]');
  section.querySelector('.scFiles23').onclick=()=>{
   input.addEventListener('change',()=>{if(input.files.length){dialog.close();reset();scrollTo(0,0)}},{once:true});
   importLocal22(input,title);
  };
  const star=section.querySelector('.scMark23');
  if(star)star.onclick=()=>mark(value,title);
 };
}

const adHosts13=["clickadu.tech","clickadu.com","exoclick.com","exosrv.com","juicyads.com","chnsrv.com"];
function adUrl13(value){
 const name=new URL(value).hostname.replace(/\.$/,"");
 return adHosts13.some(domain=>name===domain||name.endsWith("."+domain));
}
// Read only image entries from ordinary ZIP/CBZ files. No filesystem writes or remote loads.
async function forumFiles(files,signal){
 const photos=[], MiB=1024*1024;
 let total=0;
 const imageName=/\.(?:jpe?g|png|avif|webp|gif)$/i;
 const invalid=()=>{throw Error('無法讀取這個壓縮檔，請先解壓縮再選取圖片。')};
 function reserve(size){
  total+=size;
  if(!size||size>48*MiB||total>512*MiB||photos.length>=1500)throw Error('圖片檔案過大或張數過多，請分批開啟。');
 }
 async function unzip(file){
  const start=Math.max(0,file.size-65557);
  const view=async(offset,length)=>new DataView(await file.slice(offset,offset+length).arrayBuffer());
  const tail=await view(start,file.size-start);
  let end=tail.byteLength-22;
  while(end>=0&&(tail.getUint32(end,true)!==0x06054b50||end+22+tail.getUint16(end+20,true)!==tail.byteLength))end--;
  if(end<0||tail.getUint32(end+4,true))invalid();
  const count=tail.getUint16(end+10,true),length=tail.getUint32(end+12,true),offset=tail.getUint32(end+16,true);
  if(count>4096||length>8*MiB||offset+length>start+end)invalid();
  const dir=await view(offset,length),decoder=new TextDecoder();
  let pos=0;
  for(let n=0;n<count;n++){
   signal.throwIfAborted();
   if(pos+46>length||dir.getUint32(pos,true)!==0x02014b50)invalid();
   const short=i=>dir.getUint16(pos+i,true),int=i=>dir.getUint32(pos+i,true);
   const encrypted=short(8)&1,method=short(10),packed=int(20),size=int(24),local=int(42);
   const nameLength=short(28),from=pos+46;
   pos=from+nameLength+short(30)+short(32);
   if(pos>length)invalid();
   const name=decoder.decode(new Uint8Array(dir.buffer,from,nameLength));
   if(!imageName.test(name)||/(^|\/)(__MACOSX\/|\._)/.test(name))continue;
   if(encrypted)throw Error('請先在裝置上解開加密壓縮檔，再選取圖片。');
   reserve(size);
   if(packed>50*MiB||local+30>offset||![0,8].includes(method))invalid();
   const header=await view(local,30);
   const base=local+30+header.getUint16(26,true)+header.getUint16(28,true);
   if(header.getUint32(0,true)!==0x04034b50||base+packed>offset)invalid();
   const packedFile=file.slice(base,base+packed);
   let blob=packedFile;
   if(method===8){
    if(!globalThis.DecompressionStream)invalid();
    const stream=packedFile.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const parts=[];let bytes=0;
    for await(const chunk of stream){
     signal.throwIfAborted();
     bytes+=chunk.length;
     if(bytes>size)invalid();
     parts.push(chunk);
    }
    blob=new Blob(parts);
   }
   if(blob.size!==size)invalid();
   photos.push({name,blob});
  }
 }
 for(const file of files){
  if(/\.(zip|cbz)$/i.test(file.name))await unzip(file);
  else if(imageName.test(file.name)){
   reserve(file.size);
   photos.push({name:file.name,blob:file});
  }
 }
 if(!photos.length)throw Error('找不到可讀取的圖片，請選擇圖片或含有圖片的 ZIP 檔。');
 const order=new Intl.Collator('zh-Hant',{numeric:true,sensitivity:'base'});
 return photos.sort((a,b)=>order.compare(a.name,b.name));
}
function edgeReader(panel,button){
 const exit=document.createElement('button');
 exit.className='edgeExit';exit.type='button';exit.title='退出全螢幕';
 exit.setAttribute('aria-label',exit.title);
 exit.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6"/></svg>';
 panel.append(exit);
 function visiblePhoto(){
   if(!panel.classList.contains("bfForum"))return null;
   const top=panel.classList.contains('edge11')?0:document.querySelector('body>header')?.offsetHeight||0;
   for(const img of panel.querySelectorAll(':scope > img')){
     const rect=img.getBoundingClientRect();
     if(rect.bottom>top)return {img,fraction:Math.max(0,(top-rect.top)/rect.height)};
   }
 }
 function restore(){
   if(!panel.classList.contains('edge11'))return;
   const anchor=visiblePhoto();
   panel.classList.remove('edge11');
   if(anchor){
    panel.scrollTop=0;
    const rect=anchor.img.getBoundingClientRect();
    const bar=document.querySelector('body>header')?.offsetHeight||0;
    if(anchor.fraction===0&&anchor.img===panel.querySelector(':scope > img'))window.scrollTo(0,0);
    else window.scrollBy(0,rect.top+rect.height*anchor.fraction-bar);
   }
   requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')));
 }
 panel.addEventListener('fullscreenchange',()=>{
   if(document.fullscreenElement!==panel)restore();
 });
 exit.onclick=async()=>{
   if(document.fullscreenElement===panel)await document.exitFullscreen().catch(()=>{});
   restore();
 };
 button.onclick=async()=>{
   const anchor=visiblePhoto();
   panel.classList.add('edge11');
   if(anchor){
    const rect=anchor.img.getBoundingClientRect();
    panel.scrollTop+=rect.top+rect.height*anchor.fraction;
   }
   if(!document.fullscreenEnabled||!panel.requestFullscreen)return;
   try{await panel.requestFullscreen({navigationUI:'hide'})}
   catch{if(panel.isConnected&&panel.classList.contains('edge11'))await panel.requestFullscreen().catch(()=>{})}
 };
}
import {topics} from "./pages-index.js?recover=33";
const bfState=new WeakMap();
function forumPage(value){
 const u=new URL(value);
 if(u.origin!=="https://bingfong.com")return false;
 const id=u.pathname.match(/^\/thread-(\d+)-1-1\.html$/)?.[1]||u.searchParams.get("tid");
 const topic=topics.find(x=>x.id===id&&x.section===bfState.get(t)?.section)||topics.find(x=>x.id===id);
 const sections={"圖片牆":"forum.php?mod=pic","笑話分享":"forum-joke-1.html","星座占卜運勢":"forum-horoscopes-1.html","表特正咩":"forum-121-1.html"};
 const selected=Object.keys(sections).find(k=>u.pathname==='/'+sections[k])||'圖片牆';
 if(!topic && !['/','/forum.php',...Object.values(sections).map(x=>'/'+x)].includes(u.pathname)&&!id)return false;
 footer.replaceChildren();
 const host='https://bingfong.com/';
 const site=document.createElement('section');
 site.className='paper bfForum';
 main.replaceChildren(site);
 let anchor=scrollY;
 const header=document.querySelector('body>header');
 function reveal(){document.body.classList.remove('hide');anchor=scrollY}
 const events={signal:controller.signal,passive:true};
 header.addEventListener("focusin",reveal,events);
 window.addEventListener('scroll',()=>{
   const y=Math.max(0,scrollY);
   if(y<55||header.querySelector('input:focus')||dialog.open){reveal();return}
   if(document.body.classList.contains("hide")){
     anchor=Math.max(anchor,y);
     if(anchor-y>=12)reveal();
   }else{
     anchor=Math.min(anchor,y);
     if(y>header.offsetHeight&&y-anchor>=26){document.body.classList.add('hide');anchor=y}
   }
 },events);
 remember(value,topic?.title||"冰楓論壇");
 function link(path,label){return '<a target="_blank" rel="noopener noreferrer" href="'+esc(host+path)+'">'+label+' ↗</a>'}
 site.addEventListener("click",e=>{if(e.target.closest("a"))e.stopPropagation()});
 function photoSources(x){
  return [x.cover && host+x.cover,host+"mplus/mobilepic.php?tid="+x.id,x.images[0] && new URL(x.images[0],host).href].filter(Boolean);
 }
 function loadPhoto(img,sources,label,force=false){
  let i=0;
  function next(){
   if(!img.isConnected)return;
   if(i<sources.length){
    const src=new URL(sources[i++]);
    if(force&&src.protocol==="https:")src.searchParams.set("reload",Date.now());
    img.src=src.href;
    return;
   }
   img.onload=img.onerror=null;
   const fallback=document.createElement(img.closest('[data-topic]')?'span':'button');
   fallback.className="bfMissing";
   fallback.textContent=fallback.tagName==='SPAN'?'封面暫時無法顯示 · 點選看主題':label+' 未載入 · 點選重試';
   if(fallback.tagName==='BUTTON')fallback.onclick=()=>{
    fallback.replaceWith(img);
    loadPhoto(img,sources,label,true);
   };
   img.replaceWith(fallback);
  }
  img.alt=label;
  img.referrerPolicy="no-referrer";
  img.onerror=next;
  img.onload=()=>{if(img.naturalWidth<16||img.naturalHeight<16)next()};
  next();
 }
 const validPath=p=>typeof p==='string'&&/^(?:data\/attachment\/forum\/|https:\/\/img\.bingfong\.com\/bingfeng\/forum\/)(?:[\w-]+\/)+[\w.-]+\.(?:jpe?g|png|webp|gif)$/i.test(p);
 const validRow=x=>x && typeof x.title==="string" && typeof x.id==="string" && /^\d+$/.test(x.id) &&
   Object.hasOwn(sections,x.section) && (!x.cover||validPath(x.cover)) && Array.isArray(x.images) && x.images.every(validPath);
 let updating=false;
 site.refresh=async()=>{
  if(updating)return;
  updating=true;
  const button=site.querySelector('.bfUpdate'),notice=site.querySelector('[role=status]');
  if(button)button.disabled=true;
  site.setAttribute("aria-busy","true");
  notice.textContent="正在重新讀取最新收錄和圖片…";
  const request=new AbortController();
  const cancel=()=>request.abort();
  const timer=setTimeout(cancel,15000);
  events.signal.addEventListener("abort",cancel,{once:true});
  try{
   const response=await fetch('./forum.json?refresh='+Date.now(),{cache:'no-store',credentials:'omit',signal:request.signal});
   if(!response.ok)throw Error();
   const data=await response.json();
   if(!Array.isArray(data)||!data.length||!data.every(validRow))throw Error();
   if(!site.isConnected||events.signal.aborted)return;
   const board=topic?.section||state.section;
   const rows=data.filter(x=>x.section===board);
   if(!rows.length)throw Error();
   const ids=new Set(topics.filter(x=>x.section===board).map(x=>x.id));
   const count=rows.filter(x=>!ids.has(x.id)).length;
   const updated=topic && rows.find(x=>x.id===id);
   if(topic&&!updated)throw Error();
   topics.splice(0,topics.length,...data);
   if(topic){
    renderArticle(updated,true);
   }else{
    if(count)state.page=1;
    render(true);
   }
   const now=new Date().toLocaleTimeString("zh-TW",{hour12:false});
   notice.textContent=now+" 已重新讀取本站收錄"+(!topic&&count?"，新增 "+count+" 篇":"")+"。原站新帖可能較晚收錄。";
  }catch{
   notice.textContent="暫時無法更新，已保留目前內容。請稍後再試。";
  }finally{
   clearTimeout(timer);
   events.signal.removeEventListener("abort",cancel);
   site.removeAttribute("aria-busy");
   if(button)button.disabled=false;
   updating=false;
  }
 };
 let localUrls=[],activeTopic=topic,clearSaved;
 function releaseFiles(){
  localUrls.forEach(src=>URL.revokeObjectURL(src));
  localUrls=[];
 }
 function renderArticle(row,force=false){
  activeTopic=row;clearSaved?.();
  site.querySelector("h2").textContent=row.title;
  site.querySelector(".bfExcerpt").textContent=row.excerpt||"";
  const local=localUrls.length>0,count=row.images.length;
  const summary=local?'本機圖片 · '+localUrls.length+' 張':count?'首篇公開附圖 · '+count+' 張':row.cover?'僅收錄公開封面':'未收錄公開附圖';
  site.querySelector(".bfCount").innerHTML=summary+'　'+link('thread-'+id+'-1-1.html','進入原站');
  const advertised=Number(row.title.match(/(\d+)\s*[pP張]/)?.[1]||0);
  const fragment=advertised>count;
  const controls=site.querySelector('.bfLocal');
  controls.hidden=!local&&!count&&!row.cover&&!advertised;
  controls.classList.toggle('bfLimited',!local&&(fragment||count<2));
  controls.querySelector('.bfSource').hidden=!local;
  controls.querySelector('small').textContent=local?'依檔名排序，按右側「收錄」保存到這台裝置。':
   (fragment?'標題標示 '+advertised+' 張，本站只收錄 '+count+' 張公開附圖。':'')+
   (fragment||count<2?'可用原站自動收錄，或開啟下載的圖片。':'已下載的圖片也可以在這裡連續觀看。');
  const expand=site.querySelector('.bfExpand');
  const paths=local?localUrls:count?row.images:(row.cover?[row.cover]:[]);
  expand.hidden=!paths.length;
  site.querySelector('.collect19').hidden=!paths.length;
  const old=Array.from(site.querySelectorAll(':scope > img,:scope > .bfMissing'));
  paths.forEach((path,n)=>{
   const img=document.createElement('img');
   img.loading=n===0?'eager':'lazy';
   img.decoding='async';
   if(old[n]){
    if(force&&old[n].naturalWidth>0&&old[n].naturalHeight>0)img.style.aspectRatio='auto '+old[n].naturalWidth+' / '+old[n].naturalHeight;
    old[n].replaceWith(img);
   }else controls.before(img);
   loadPhoto(img,[new URL(path,host).href],local?'本機圖片 '+(n+1):count?'附圖 '+(n+1):'公開封面',force);
  });
  old.slice(paths.length).forEach(el=>el.remove());
 }
 if(topic){
  site.innerHTML='<div class="bfTools"><button id="bfReturn">‹ 返回'+topic.section+'</button><button class="bfExpand">全螢幕</button></div><h2></h2><p class="bfExcerpt"></p><p class="bfCount"></p><small role="status"></small><div class="bfLocal"><small></small><input type="file" multiple hidden accept=".jpg,.jpeg,.webp,.png,.gif,.avif,.zip,.cbz"><button class="bfChoose">開啟本機圖片</button><button class="bfSource" hidden>回原帖附圖</button><div class="bfLocalError" role="alert"></div></div>';
  site.querySelector("#bfReturn").onclick=()=>go(host+sections[topic.section]);
  const expand=site.querySelector('.bfExpand'),pick=site.querySelector('.bfChoose'),files=site.querySelector('.bfLocal input'),error=site.querySelector('.bfLocalError');
  edgeReader(site,expand);
  clearSaved=attachCollection(site,()=>({
   title:activeTopic.title,source:value,
   items:localUrls.length?[...localUrls]:(activeTopic.images.length?activeTopic.images:[activeTopic.cover]).filter(Boolean).map(path=>new URL(path,host).href)
  }));
  events.signal.addEventListener('abort',releaseFiles,{once:true});
  const tool=document.createElement('button');
  tool.textContent='原站自動收錄';tool.className='bfSourceTool';
  pick.before(tool);
  tool.onclick=async()=>{
   if(document.fullscreenElement===site)await document.exitFullscreen().catch(()=>{});
   site.classList.remove('edge11');setupCollector();
  };
  pick.onclick=()=>files.click();
  files.onchange=async()=>{
   if(!files.files.length)return;
   pick.disabled=true;pick.textContent='讀取中…';error.textContent='';
   try{
    const photos=await forumFiles(Array.from(files.files),events.signal);
    if(events.signal.aborted||!site.isConnected)return;
    releaseFiles();
    localUrls=photos.map(x=>URL.createObjectURL(x.blob));
    renderArticle(activeTopic);
    if(!site.classList.contains('edge11'))expand.click();
    site.scrollTop=0;
   }catch(e){
    error.textContent=/^[\u4e00-\u9fff]/.test(e.message)?e.message:'無法開啟，請先解壓縮再選取圖片。';
   }finally{files.value='';pick.disabled=false;pick.textContent='開啟本機圖片'}
  };
  site.querySelector('.bfSource').onclick=()=>{
   releaseFiles();error.textContent='';renderArticle(activeTopic);site.scrollIntoView();
  };
  site.addEventListener('click',e=>{
   if(e.target.matches('img')&&(!site.classList.contains('edge11')||!document.fullscreenElement))expand.click();
  });
  renderArticle(topic);
  if(!expand.hidden&&navigator.userActivation?.isActive!==false)expand.click();
  return true;
 }
 const state=bfState.get(t)||{section:selected,page:1,query:""};
 bfState.set(t,state);
 if(state.section!==selected||u.searchParams.has('page')){
   state.section=selected;state.query="";state.page=Math.max(1,parseInt(u.searchParams.get("page"))||1);
 }
 const size=12;
 site.innerHTML='<h2>冰楓論壇</h2><nav></nav><input type="search" placeholder="搜尋收錄主題" aria-label="搜尋收錄主題"><div class="bfInfo"><span></span><button class="bfUpdate">更新</button></div><small role="status"></small><div class="bfPager"></div><div class="bfGrid"></div><div class="bfPager"></div>';
 const nav=site.querySelector('nav'),input=site.querySelector('input'),grid=site.querySelector('.bfGrid'),status=site.querySelector('[role=status]'),refresh=site.querySelector('.bfUpdate');
 input.value=state.query;
 function render(force=false){
  const {section,query}=state;
  const items=topics.filter(x=>x.section===section&&x.title.toLowerCase().includes(query.trim().toLowerCase()));
  const total=Math.max(1,Math.ceil(items.length/size));
  state.page=Math.min(total,Math.max(1,state.page));
  const page=state.page;
  nav.innerHTML=Object.keys(sections).map(k=>'<button aria-pressed="'+(section===k)+'">'+k+'</button>').join('');
  site.querySelector('.bfInfo span').innerHTML=(query?'符合 ':'收錄 ')+items.length+' 篇 · '+link(sections[section],'原站版面');
  for(const bar of site.querySelectorAll('.bfPager')){
   bar.hidden=items.length<=size;
   bar.innerHTML='<button data-delta="-1" '+(page===1?'disabled':'')+'>‹ 上一頁</button><b>第 '+page+' / '+total+' 頁</b><button data-delta="1" '+(page===total?'disabled':'')+'>下一頁 ›</button>';
   bar.onclick=e=>{if(!e.target.dataset.delta)return;state.page+=Number(e.target.dataset.delta);render();site.scrollIntoView({block:"start"})};
  }
  grid.classList.toggle("bfList",section!=="圖片牆"&&section!=="表特正咩");
  const visible=items.slice((page-1)*size,page*size);
  const pictures=section==="圖片牆"||section==="表特正咩";
  grid.innerHTML=visible.map(x=>'<button data-topic="'+x.id+'">'+(pictures?'<img loading="lazy">':'')+esc(x.title)+'<small>'+(x.images.length?x.images.length+' 張附圖':x.cover?'僅公開封面':x.excerpt?'閱讀摘要':'全文見原帖')+'</small></button>').join('')||'沒有符合的主題';
  if(pictures)grid.querySelectorAll('img').forEach((img,n)=>loadPhoto(img,photoSources(visible[n]),'主題封面',force));
 }
 refresh.onclick=site.refresh;
 nav.onclick=e=>{if(e.target.tagName==='BUTTON'&&state.section!==e.target.textContent)go(host+sections[e.target.textContent])};
 grid.onclick=e=>{const el=e.target.closest('[data-topic]');if(el)go(host+'thread-'+el.dataset.topic+'-1-1.html')};
 input.oninput=()=>{state.query=input.value;state.page=1;render()};
 status.textContent="更新會重新讀取本站收錄，原站新帖可能較晚收錄。";
 render();return true;
}
import {
  originalSite,
  accountSettings,
  forgetOriginal,
} from "./account-sites.js?recover=33";
import { isWallImage } from "./taiwan-wall.js?recover=33";
import { drawShelf } from "./album-shelf.js?recover=33";
import { swim } from "./swim.js?recover=33";
import { krContents } from "./kr-toc.js?recover=33";
import { krKingdom, isKr } from "./kr.js?recover=33";
import { chapterData, continuous } from "./kr-flow.js?recover=33";
import { putDirectory, removeHost } from "./offline.js?recover=33";
import { library } from "./library.js?recover=33";
import { biliChapter, openBili, pageFormat } from "./bili.js?recover=33";
import { shelf, sameBookChapter, repairShelfAddress } from "./manhuagui.js?recover=33";
import { savedManga } from "./saved-manga.js?recover=33";
import { catalog } from "./catalog.js?recover=33";
import { fashion } from "./fashion.js?recover=33";
import { localFilter } from "./engines.js?recover=33";
import { autocomplete, searchSettings } from "./suggest.js?recover=33";
import {
  blockerName,
  hasChapterSession,
  forgetChapterSession,
} from "./paint.js?recover=33";
import { mountStrip } from "./strip.js?recover=33";
import { install, showShortcut } from "./install.js?recover=33";
let strip = null,
  progressTimer;
const kingdom = "https://manga.bilibili.com/m/mc27857/429641";
function otherReader(value) {
  const site = shelf(value);
  if (site?.book !== "4841" || site.part) return "";
  return btn(
    "kingdom",
    "book-open",
    "改讀嗶哩嗶哩《王者天下》第 1 話",
    "mgDirect readerSwitch",
  );
}
const sample =
  "https://www.peppercarrot.com/en/webcomic/ep01_Potion-of-Flight.html";
import { load, resolve, parse, render, selector, extract } from "./core.js?recover=33";
import { sites } from "./sites.js?recover=33";
import { db, save, remember, restore, clearHost } from "./db.js?recover=33";
import { waves } from "./waves.js?recover=33";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  footer = $("footer"),
  dialog = $("dialog"),
  section = $("dialog section"),
  address = $("#address input"),
  progress = $("progress");
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;")
    .replaceAll(">", "&gt;");
const icon = (i) => '<i data-lucide="' + i + '"></i>',
  icons = () => lucide.createIcons();
const btn = (k, i, t = "", cl = "") =>
  '<button class="' +
  cl +
  '" data-act="' +
  k +
  '">' +
  (i ? icon(i) : "") +
  esc(t) +
  "</button>";
let timer;
function toast(s) {
  $("output").textContent = s;
  $("output").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("output").hidden = true), 3000);
}
const blank = () => ({ stack: [""], i: 0, mode: 0, id: crypto.randomUUID() });
let t = blank(),
  tabs = [t],
  controller,
  objects = [],
  draft = {},
  observer,
  rendering = false;
const url = () => t.stack[t.i],
  host = () => new URL(t.raw?.url || url()).hostname;
const modes = () =>
  '<div class="modes">' +
  ["站內瀏覽", "閱讀模式", "重構模式"]
    .map((v, i) =>
      btn(
        "mode" + i,
        ["globe", "book-open", "layers"][i],
        v,
        t.mode === i ? "on" : "",
      ),
    )
    .join("") +
  "</div>";
function chrome() {
  $("#tabs").innerHTML = tabs
    .map(
      (a, i) =>
        '<button data-act="tab' +
        i +
        '" class="' +
        (t === a ? "on" : "") +
        '">' +
        icon(a.stack[a.i] ? "globe" : "house") +
        "<span>" +
        esc(a.page?.title || a.stack[a.i] || "新分頁") +
        '</span><i class="closeTab" data-lucide="x" data-act="remove' +
        i +
        '"></i></button>',
    )
    .join("");
  const active = $("#tabs .on");
  if (
    active.offsetLeft + active.offsetWidth > $("#tabs").clientWidth ||
    $("#tabs").scrollLeft
  )
    $("#tabs").scrollLeft = active.offsetLeft - $("#tabs").offsetLeft;
  address.value = url();
  $("[data-act=back]").disabled = !t.i;
  $("[data-act=forward]").disabled = t.i === t.stack.length - 1;
  $("[data-act=reload]").disabled = !url();
  $("[data-act=star]").classList.toggle(
    "on",
    !!url() && db.marks.some((x) => x.url === url()),
  );
  icons();
}
// Start the request during the tap, before async chapter loading consumes activation.
let comicOwnsScreen=false, comicRequest=false, comicAttempted=false;
function autoComicScreen(){
  const root=document.documentElement;
  if(comicAttempted||comicRequest||document.fullscreenElement||!document.fullscreenEnabled||
    !root.requestFullscreen||navigator.userActivation?.isActive===false)return;
  comicAttempted=true;
  comicRequest=true;
  root.requestFullscreen({navigationUI:"hide"}).then(()=>{
    comicOwnsScreen=document.fullscreenElement===root;
    if(!url()&&comicOwnsScreen) leaveComicScreen();
  }).catch(()=>{}).finally(()=>comicRequest=false);
}
function leaveComicScreen(){
  comicAttempted=false;
  if(comicOwnsScreen&&document.fullscreenElement===document.documentElement)
    document.exitFullscreen().catch(()=>{});
  comicOwnsScreen=false;
}
document.addEventListener("fullscreenchange",()=>{
  if(!document.fullscreenElement)comicOwnsScreen=false;
});
main.addEventListener("click",e=>{
  if(strip&&e.isTrusted&&!dialog.open&&!e.target.closest("a,button,input,select"))autoComicScreen();
},true);

function home() {
  leaveComicScreen();
  if (t.library) {
    const tab = t;
    document.body.classList.add("inLibrary");
    return library({
      main,
      icon,
      icons,
      esc,
      signal: controller.signal,
      tab,
      toast,
      open(url, page) {
        comicAttempted=false;autoComicScreen();
        if (Number.isInteger(page)) t.pin = { chapter: url, page };
        t.mode = 1;
        go(url);
      },
    });
  }
  const recent = db.history.find((x) => x.reading);

  const logos = [
    "W",
    "NASA",
    icon("book-open"),
    icon("trees"),
    '<svg width="34" height="34" viewBox="0 0 36 36"><path id="py" fill="#3377a9" d="M9 10V6Q9 1 18 1T27 6V13Q27 17 22 17H14Q8 17 8 24H5Q1 24 1 17T6 11H18V10Z"/><circle cx="14" cy="6" r="1.7" fill="white"/><use href="#py" transform="rotate(180 18 18)" style="filter:hue-rotate(196deg) brightness(1.7)"/><circle cx="22" cy="30" r="1.7" fill="white"/></svg>',
  ];
  main.innerHTML =
    '<div class="home"><canvas></canvas><img class="planet" src="planet.svg" alt=""><h1>Private <span>Browser</span></h1><p>私密瀏覽，自在閱讀</p><form id="hero">' +
    icon("globe") +
    '<input aria-label="輸入網站網址" required autocomplete="off" placeholder="輸入網址、網站名稱或關鍵字" autocapitalize="off" spellcheck="false" enterkeyhint="go"><button class="primary"><span>開啟或搜尋</span>' +
    icon("arrow-right") +
    "</button></form>" +
    modes() +
    '<div class="libSwitch">' +
    btn("comics", "library-big", "漫畫首頁") +
    btn("comicMarks", "bookmark", "漫畫書籤") + '</div><div class="libSwitch">' + btn("hanList","library","韓漫選書") + btn("bfList","messages-square","冰楓論壇") + '</div><div class="libSwitch extras19">' + btn("scribd19","files","Scribd 寫真") + btn("saved19","images","我的收錄") +
    "</div>" +
    (recent
      ? '<button class="resumeRow" data-act="resume">' +
        icon("bookmark-check") +
        "<span>繼續閱讀 · " +
        esc(recent.title) +
        "</span>" +
        (Number.isInteger(db.progress[recent.url]?.page)
          ? "第 " + (db.progress[recent.url].page + 1) + " 頁"
          : "") +
        "</button>"
      : "") +
    '<div class="quick"><div class="row"><b>快速存取</b>' +
    '<div class="spacer"></div>' +
    btn("catalog", "book-image", "寫真集", "explore") +
    btn("igWall", "images", "公開 IG", "explore") +
    btn("fashion", "shirt", "品牌穿搭", "explore") +
    btn("edit", "sliders-horizontal", "管理") +
    '</div><div class="grid">' +
    shortcuts()
      .map(({ title, url }, i) => {
        const j = sites.findIndex((x) => x[2] === url);
        return (
          '<button data-act="site' +
          i +
          '"><span class="logo l' +
          j +
          '">' +
          (logos[j] || icon("globe")) +
          "</span>" +
          esc(title) +
          "</button>"
        );
      })
      .join("") +
    '<button data-act="shortcut"><span class="logo l5">' +
    icon("plus") +
    '</span>新增捷徑</button></div></div><div class="privacy">' +
    icon("shield-check") +
    "站內瀏覽 · 網站可限制嵌入及閱讀模式</div></div>";
  showShortcut($(".home"), icon);
  icons();
  waves($("canvas"));
}
function shortcuts() {
  return [
    ...sites.map(([title, , url]) => ({ title, url })),
    ...db.quick,
  ].filter((x) => !db.hidden?.includes(x.url));
}
window.onresize = () => {
  if (strip && !t.page?.local) {
    const pos = db.progress[url()];
    if (pos) strip.jump(pos.page, pos.ratio);
  }
  if ($("canvas")) waves($("canvas"));
};
function popup(title, html) {
  $(".dialogTop b").textContent = title;
  section.innerHTML = html;
  icons();
  dialog.showModal();
  dialog.scrollTop = 0;
}
function reset() {
  hideHan();
  suggestions.hide();
  controller?.abort();
  if (strip) save();
  clearTimeout(progressTimer);
  strip = null;
  rendering = false;
  document.body.classList.remove("immersive", "fit", "krWaiting", "inLibrary");
  $("output").hidden = true;

  controller = new AbortController();
  observer?.disconnect();
  objects.forEach((u) => URL.revokeObjectURL(u));
  objects = [];
  dialog.close();
  document.body.classList.remove("hide");
  footer.innerHTML = "";
  progress.hidden = true;
}
function normalize(s) {
  s = s.trim();
  const u = resolve(/^[a-z]+:/i.test(s) ? s : "https://" + s);
  if (!u || !new URL(u).hostname.includes("."))
    throw Error("請輸入完整公開網址，例如 https://example.org");
  return u;
}
function go(s) {
  let u;
  try {
    u = s ? normalize(s) : "";
  } catch (e) {
    popup("網址格式錯誤", esc(e.message));
    return;
  }
  if(u&&adUrl13(u))return toast("已攔截廣告網址");
  const entered = u;
  u = repairShelfAddress(u);
  if(u&&new URL(u).origin==="https://bingfong.com")t.mode=new URL(u).pathname.startsWith("/thread-")?1:0;
   else if(u&&new URL(u).origin==="https://18comic.vip")t.mode=0;
   else if (isKr(u)) {t.mode = 1;autoComicScreen();}
  else if (u && originalSite(u)) t.mode = 0;
  if (u !== url()) {
    t.stack.splice(++t.i, Infinity, u);
    history.pushState({ id: t.id, i: t.i }, "");
  }
  t.corrected = entered === u ? "" : u;
  openPage();
  if (t.corrected) toast("已移除漫畫櫃網址中多餘的空格");
}
history.replaceState({ id: t.id, i: 0 }, "");
history.scrollRestoration = "manual";
window.onpopstate = (e) => {
  if (location.hash.startsWith("#address=")) {
    suggestions.hide();
    t.stack.splice(++t.i, Infinity, "");
    history.replaceState({ id: t.id, i: t.i }, "");
    t.mode = 1;
    openPage();
    prefill();
    return;
  }
  if (dialog.open) {
    dialog.close();
    history.pushState({ id: t.id, i: t.i }, "");
    return;
  }
  if (e.state?.id === t.id && t.stack[e.state.i] != null) t.i = e.state.i;
  else if (t.i) t.i--;
  openPage();
};
function diagnostic(msg) {
  if (/ENOTFOUND|EAI_AGAIN/.test(msg)) return "DNS 無法解析網域，請確認拼字。";
  if (/CERT|TLS/.test(msg)) return "TLS 憑證驗證失敗，連線已中止。";
  if (/401|403|429/.test(msg)) return "網站限制存取，可能需要登入或稍後重試。";
  if (/ABORT|TIMEOUT/.test(msg)) return "連線逾時，請稍後重試。";
  return "請檢查網址與網路。動態網頁、驗證及登入內容請使用原始模式。";
}
const hanKey="pb-keep-han",hanHome="https://18comic.vip/albums/hanman/sub/chinese";
let hanPanel,hanExpiry;
function dropHan(){clearTimeout(hanExpiry);hanPanel?.remove();hanPanel=null}
function hideHan(){
 if(!hanPanel)return;
 if(!hanPanel.hidden){if(localStorage.getItem(hanKey)==="off"){main.hidden=false;dropHan();return}hanPanel.hidden=true;main.hidden=false;hanExpiry=setTimeout(dropHan,600000)}
}
function presentHan(shell){
 clearTimeout(hanExpiry);
 hanPanel=shell;
 shell.hidden=false;
 main.replaceChildren();
 main.hidden=true;
 if(!shell.isConnected)main.after(shell);
 const resize=()=>shell.style.height=Math.max(160,innerHeight-shell.getBoundingClientRect().top)+"px";
 resize();window.addEventListener("resize",resize,{signal:controller.signal});
}
function showHan(target){
 if(hanPanel&&hanPanel.dataset.address===target.href&&localStorage.getItem(hanKey)!=="off"){
  presentHan(hanPanel);return;
 }
 dropHan();
 const shell=document.createElement('section');
 shell.className='embeddedSite han5';shell.dataset.address=target.href;
 shell.innerHTML='<button type="button" class="expand5" aria-label="全螢幕閱讀" title="全螢幕閱讀"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/></svg></button>';
 edgeReader(shell,shell.querySelector(".expand5"));
 const frame=document.createElement('iframe');
 frame.title="韓漫站內瀏覽";frame.referrerPolicy="no-referrer";
 frame.setAttribute("sandbox","allow-scripts allow-forms allow-same-origin allow-storage-access-by-user-activation");
 frame.setAttribute("allow","autoplay 'none'; picture-in-picture 'none'; fullscreen 'none'; camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'");
 // Only the wrapper document is ours. No access to the embedded site's cookies.
 const policy="default-src 'none';frame-src https://18comic.vip;style-src 'unsafe-inline';base-uri 'none'";
 const wrapper=document.createElement("iframe");
 wrapper.title="韓漫閱讀區";wrapper.referrerPolicy="no-referrer";
 frame.src=target.href;
 wrapper.srcdoc='<meta http-equiv="Content-Security-Policy" content="'+policy+'"><style>html,body,iframe{border:0;margin:0;width:100%;height:100%;display:block;overflow:hidden}</style>'+frame.outerHTML;
 wrapper.addEventListener('load',()=>{
   wrapper.contentDocument?.addEventListener("securitypolicyviolation",e=>{
     if(e.effectiveDirective!=="frame-src"||shell.querySelector('.blocked13'))return;
     const back=document.createElement('div');
     back.className="blocked13";back.innerHTML="<p>已攔截站外跳轉</p><button>回到韓漫</button><button>離開</button>";
     back.lastElementChild.onclick=async()=>{if(document.fullscreenElement===shell)await document.exitFullscreen().catch(()=>{});dropHan();main.hidden=false;go("")};
     back.querySelector('button').onclick=()=>{back.remove();wrapper.srcdoc=wrapper.srcdoc};
     shell.append(back);
   });
 });
 shell.append(wrapper);
 presentHan(shell);
 remember(target.href,target.hostname);
}

function showEmbedded(u, reason="") {
  const target=new URL(u);
  if(!["https:","http:"].includes(target.protocol)||target.origin===location.origin||target.username||target.password){
    main.textContent="請輸入外部網站的完整網址。";
    return;
  }
  if(target.origin==="https://18comic.vip")return showHan(target);
  const shell=document.createElement("section");
  if(/^(www\.)?krmanhua\.com$/.test(target.hostname)){
    shell.className="paper";
    shell.innerHTML="<h2>原站限制嵌入</h2><p>請在漫畫首頁選擇標示「站內閱讀」的作品。其他卷可匯入本機圖片資料夾連讀。</p>"+btn("comics","library-big","漫畫首頁")+btn("externalOnly","external-link","外部開啟");
    main.replaceChildren(shell);icons();return;
  }
  shell.className="embeddedSite";
  const bar=document.createElement("div");
  bar.className="embeddedBar";
  const note=document.createElement("span");
  note.textContent=reason || "站內瀏覽 · 網站可能限制嵌入";
  bar.append(note);
  bar.insertAdjacentHTML("beforeend",btn("mode1","book-open","閱讀")+btn("externalOnly","external-link","外部開啟"));
  const expand=document.createElement("button");
  expand.textContent="全螢幕";bar.prepend(expand);shell.append(bar);edgeReader(shell,expand);
  const frame=document.createElement("iframe");
  frame.title=target.hostname;
  frame.referrerPolicy="no-referrer";
  frame.setAttribute("sandbox","allow-scripts allow-forms"+(target.origin==="https://18comic.vip"?" allow-same-origin":""));
  frame.setAttribute("allow","camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'");
  frame.src=target.href;
  shell.append(frame);
  main.replaceChildren(shell);
  footer.replaceChildren();
  icons();
  const resize=()=>shell.style.height=Math.max(160,innerHeight-shell.getBoundingClientRect().top)+"px";
  resize();
  window.addEventListener("resize",resize,{signal:controller.signal});
  remember(u,target.hostname);
}

async function openPage(reuse = false, device = false, imported = null) {
  reset();
  let u = url(),
    signal = controller.signal;
  if (!reuse) {
    t.raw = null;
    t.page = null;
    t.type = "";
    t.generic = false;
  }
  t.anchors = [];
  t.loadedDirectory = null;
  if (!device) t.lastGatewayError = "";
  t.error = "";
  t.fail = 0;
  chrome();
  window.scrollTo(0, 0);
  if (!u) {
    return home();
  }
  if(!imported && /^https:\/\/krmanhua\.com\/zh-tw\/business\/comic\/manhua\/wangzhetianxia\/?$/.test(u)){t.stack[t.i]=krKingdom;t.mode=1;return openPage();}
  if(!imported && (albumPage(u)||scribdPage(u)||forumPage(u)||pixPage27(u)||collectionEntry22(u)))return;
  if(!imported && (new URL(u).origin==="https://18comic.vip"||t.mode===0 || biliChapter(u))) return showEmbedded(u);
  main.innerHTML = '<div class="paper">正在讀取公開網頁…</div>';
  if (shelf(u) && !reuse && !imported) {
    main.innerHTML =
      '<section class="paper"><div class="mgMark">' +
      icon("library-big") +
      "漫畫櫃</div><h2>" +
      (device ? "正在用裝置直連…" : "正在連線原站…") +
      "</h2><small>連線可能需要幾秒鐘，也可以直接選擇其他讀取方式。</small>" +
      otherReader(u) +
      (device
        ? ""
        : btn(
            "mgDevice",
            "smartphone",
            "用這台裝置直接讀取",
            "primary mgDirect",
          )) +
      '<div class="mgTools">' +
      btn("original", "external-link", "開啟原站") +
      btn("mgFile", "folder-open", "讀取本機檔案") +
      "</div></section>";
    icons();
  }
  progress.hidden = false;
  progress.value = 1;
  try {
    if (!imported && biliChapter(u)) {
      t.raw = null;
      t.page = null;
      t.type = "";
      main.innerHTML =
        '<section class="paper"><div class="mgMark">' +
        icon("book-open") +
        "嗶哩嗶哩漫畫</div><h2>" +
        (biliChapter(u).source === kingdom
          ? "正在開啟《王者天下》第 1 話…"
          : "正在開啟原站閱讀器…") +
        "</h2><p>正在載入原站首圖。僅讀取未登入時可見的頁面。</p>" +
        btn("original", "external-link", "開啟原站") +
        "</section>";
      icons();
      progress.value = 2;
      const page = await openBili(u, signal, db.smart !== false);
      if (signal.aborted) return;
      t.raw = { url: u, source: "嗶哩嗶哩漫畫" };
      t.page = page;
      progress.value = 3;
      draw();
      return;
    }
    let source =
      !imported && !t.generic && isKr(u)
        ? await chapterData(u, signal, !!t.refresh)
        : null;
    t.refresh = false;
    if (signal.aborted) return;
    if (source?.kr) {
      if (t.krDirectory?.book === source.kr.book) {
        source.chapters = t.krDirectory.items.slice();
        source.kr.total = source.chapters.length;
        source.kr.loaded = true;
      }
      t.stack[t.i] = source.url;
      t.raw = { url: source.url };
      t.page = source;
      t.type = "";
      draw();
      return;
    }
    let raw =
      imported ||
      source?.raw ||
      (t.raw?.html ? t.raw : await load(u, false, signal, device));
    if (signal.aborted) return;
    t.raw = raw;
    progress.value = 2;
    await new Promise((r) => requestAnimationFrame(r));
    if (signal.aborted) return;
    const local = !!(raw.local || raw.images);
    let page = parse(
      raw,
      t.generic || local ? {} : db.rules[host()],
      db.ads !== false,
    );
    if (raw.rendered && page.mg && page.panels.length) page.paint = true;
    if (local) {
      if (raw.local) {
        page.index = false;
        page.type = "漫畫";
        page.panels = raw.local.map((blob) => ({ blob }));
      } else {
        const originalCount = page.panels.length;
        page.panels = page.panels
          .filter((panel) => raw.images.has(panel.src))
          .map((panel) => ({ ...panel, blob: raw.images.get(panel.src) }));
        if (page.panels.length !== originalCount)
          toast("此檔僅包含 " + page.panels.length + " 張可讀圖片");
      }
      page.local = true;
      page.paint = false;
    }
    if (!t.type && !reuse)
      t.type = db.history.find((x) => x.url === u)?.override || "";

    if (page.shelfView) t.type = "";
    t.page = page;
    progress.value = 3;
    draw();
    if (
      !page.needsNotice &&
      !page.local &&
      !(page.mg && !page.panels.length && !page.index)
    )
      remember(u, readingTitle(u), isReading(), t.type);
  } catch (e) {
    if (signal.aborted) return;
    t.error = e.message;
    if(!imported && isKr(u) && !u.startsWith("https://offline.invalid/")) return showEmbedded(u);
    if (!imported && !isKr(u) && !shelf(u) && t.mode!==2 && !t.raw) return showEmbedded(u,"無法解析，改用站內瀏覽");
    if (shelf(u)) {
      if (!device) t.lastGatewayError = e.message;
      else if (t.lastGatewayError)
        t.error = e.message + "。" + t.lastGatewayError;
      t.page = null;
      return mangaView(null);
    }
    main.innerHTML =
      '<div class="paper"><h2>無法開啟網頁</h2><p>' +
      esc(diagnostic(e.message)) +
      "</p><small>" +
      esc(e.message) +
      '</small><div class="row">' +
      btn("reload", "refresh-cw", "重試") +
      btn("original", "external-link", "原始模式") +
      btn("info", "scan-line", "診斷資訊") +
      (t.raw ? btn("generic", "book-open", "通用解析") : "") +
      "</div></div>";
    icons();
  } finally {
    if (!signal.aborted) progress.hidden = true;
  }
}
function anchor() {
  const hash = new URL(url()).hash;
  if (hash)
    try {
      let e = document.getElementById(
        "doc-" + decodeURIComponent(hash.slice(1)),
      );
      if (e) {
        e.scrollIntoView();
        return true;
      }
    } catch {}
  return false;
}
function readingTitle(u) {
  const label = t.anchors?.find((x) => x.url === u)?.label;
  return label ? t.page.title + " · " + label : t.page.title;
}
function recordAnchor(u) {
  if (u !== url()) {
    t.stack[t.i] = u;
    if (document.activeElement !== address) address.value = u;
  }
  remember(u, readingTitle(u), true, t.type);
}
function follow(u) {
  if (!u) return;
  if (t.raw && u.includes("#") && u.split("#")[0] === t.raw.url.split("#")[0]) {
    dialog.close();
    t.stack.splice(++t.i, Infinity, u);
    history.pushState({ id: t.id, i: t.i }, "");
    chrome();
    if (isReading()) recordAnchor(u);
    if (!anchor()) {
      t.mode = 1;
      openPage(true);
    }
  } else go(u);
}
const types = ["一般", "小說", "漫畫", "寫真", "新聞"];
const linkList = (a, cl = "list") =>
  '<div class="' +
  cl +
  '">' +
  a
    .map((l) => '<a href="' + esc(l.url) + '">' + esc(l.label) + "</a>")
    .join("") +
  "</div>";
async function mangaDOM() {
  const signal = controller.signal;
  const target = t.raw?.url;
  if (!shelf(target) || t.page?.local) return;
  const btn = document.querySelector("[data-act=mgDOM]");
  btn.disabled = true;
  btn.textContent = "正在等原站載入…";
  try {
    const r = await fetch("/paint", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "X-Reader": "1" },
      body: JSON.stringify({ action: "bookDOM", url: target }),
    });
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "無法載入動態網頁");
    if (!signal.aborted) await openPage(false, false, data);
  } catch (e) {
    if (signal.aborted) return;
    btn.disabled = false;
    btn.textContent = "重試動態載入";
    toast(e.message);
  }
}
function mangaTools(failedDirect = false) {
  return (
    '<div class="mgTools">' +
    (failedDirect
      ? btn("mgCopy", "copy", "複製網址")
      : btn("original", "external-link", "開啟原站")) +
    btn("reload", "refresh-cw", "重新讀取") +
    btn("mgFile", "folder-open", "讀取本機檔案") +
    btn("info", "scan-line", "診斷") +
    "</div>"
  );
}
function mangaView(p) {
  const here = shelf(url()) || shelf(p?.url);
  const error = !p;
  const failedDirect = error && /^裝置/.test(t.error);
  const entries = p?.chapters || [];
  const heading = error
    ? /閘道連線逾時/.test(t.error)
      ? "暫時連不上漫畫櫃"
      : "無法讀取漫畫櫃"
    : p.title;
  const isIndex = p ? p.index : !here.part;
  const resume = db.history.find(
    (x) =>
      x.reading &&
      sameBookChapter(url(), x.url) &&
      entries.some((l) => l.url === x.url),
  );
  const explanation = failedDirect
    ? "這台裝置未取得可解析的網頁。可直接前往原站，若原站能開啟，也可將已儲存的網頁或圖片帶回閱讀。"
    : error
      ? /手機版/.test(t.error) &&
        /桌面版/.test(t.error) &&
        t.error.match(/503/g)?.length === 2
        ? "手機版與桌面版都未回傳網頁（HTTP 503）。請試試裝置直連，或稍後再讀取。"
        : esc(t.error)
      : p.index
        ? "這個作品頁沒有提供可直接讀取的章節連結。"
        : "未找到可連續閱讀的漫畫圖片。原站可能使用互動翻頁，或需要在原站完成操作。";
  main.innerHTML =
    '<article class="paper mgView"><div class="mgMark">' +
    icon(isIndex ? "library-big" : "book-open") +
    "漫畫櫃<span>／</span>" +
    (isIndex ? "作品目錄" : "章節閱讀") +
    "</div><h1>" +
    esc(heading) +
    "</h1>" +
    (t.corrected === url()
      ? '<small class="mgFixed">已移除網址空格 · ' +
        esc(new URL(url()).pathname) +
        "</small>"
      : "") +
    (error
      ? ""
      : "<small>" +
        esc(t.raw.source || "私人預覽") +
        " · " +
        esc(new URL(p.url).hostname) +
        "</small>") +
    (entries.length && p.index
      ? (resume
          ? '<a class="mgContinue" href="' +
            esc(resume.url) +
            '">' +
            icon("bookmark-check") +
            "繼續閱讀 · " +
            esc(entries.find((l) => l.url === resume.url).label) +
            "</a>"
          : "") +
        '<div class="mgFind"><b>' +
        entries.length +
        " 個章節</b>" +
        btn("mgSort", "arrow-down-up", "反轉順序") +
        '</div><input type="search" class="mgQuery" aria-label="搜尋章節" placeholder="輸入話數或章節名稱"><div class="mgChapters"></div>'
      : '<p class="mgReason">' +
        explanation +
        "</p>" +
        (error ? otherReader(url()) : "") +
        (failedDirect
          ? btn("original", "external-link", "開啟原站", "primary mgDirect")
          : error
            ? btn(
                "mgDevice",
                "smartphone",
                "用這台裝置直接讀取",
                "primary mgDirect",
              ) +
              "<small>直接連線原站，不附帶 Cookie。原站須允許跨來源讀取。</small>"
            : "") +
        (p && !p.local && !t.raw.rendered
          ? btn(
              "mgDOM",
              "loader-circle",
              "載入原站動態內容",
              "primary mgDirect",
            )
          : "") +
        (p?.directory
          ? '<a class="mgContinue" href="' +
            esc(p.directory) +
            '">' +
            icon("list") +
            "回作品目錄</a>"
          : "")) +
    mangaTools(failedDirect) +
    "<small>可選擇已儲存的 HTML、MHTML 或多張圖片。檔案只在本機開啟。</small></article>";
  if (p?.index && entries.length) {
    let reverse = false;
    const query = $(".mgQuery"),
      area = $(".mgChapters");
    const update = () => {
      const rows = entries.filter((l) =>
        l.label.toLowerCase().includes(query.value.trim().toLowerCase()),
      );
      if (reverse) rows.reverse();
      area.innerHTML =
        rows
          .map(
            (l) =>
              '<a href="' +
              esc(l.url) +
              '">' +
              esc(l.label) +
              (db.progress[l.url] ? "<small>讀過</small>" : "") +
              "</a>",
          )
          .join("") || "<p>找不到符合的章節</p>";
    };
    query.oninput = update;
    $("[data-act=mgSort]").onclick = (e) => {
      e.stopPropagation();
      reverse = !reverse;
      update();
    };
    update();
  }
  footer.innerHTML = modes() + btn("info", "scan-line");
  chrome();
  icons();
  rendering = false;
  window.scrollTo(0, 0);
}
function localManga(imagesOnly = false, missing = null) {
  const input = document.createElement("input"),
    address = url(),
    signal = controller.signal;
  input.type = "file";
  input.multiple = !t.page?.kr;
  input.accept =
    (imagesOnly ? "" : ".mhtml,.mht,.html,.htm,") +
    "image/png,image/jpeg,image/webp,image/avif,image/gif";
  input.onchange = async () => {
    try {
      if (
        imagesOnly &&
        Array.from(input.files).some((file) => !file.type.startsWith("image/"))
      )
        throw Error("請選擇要連續閱讀的本機圖片");
      const raw = await savedManga(Array.from(input.files), address);
      if (!raw || signal.aborted) return;
      if (
        Number.isInteger(missing) &&
        raw.local &&
        (t.page?.bili || t.page?.kr) &&
        strip
      ) {
        const count = strip.count,
          full = raw.local.length === count;
        const files = full ? raw.local.slice(missing) : raw.local;
        if (!files.length || files.length > count - missing)
          throw Error(
            "剩餘 " +
              (count - missing) +
              " 頁，請選擇缺頁開始的連續圖片或整章 " +
              count +
              " 張。",
          );
        popup(
          "補入本機頁面",
          "<p>" +
            esc(t.page.title) +
            "</p><p>" +
            (files.length === 1
              ? "補入第 " + (missing + 1) + " 頁。"
              : "按檔名順序接到第 " +
                (missing + 1) +
                " 至 " +
                (missing + files.length) +
                " 頁，共 " +
                files.length +
                " 張。") +
            "</p><small>" +
            esc(files[0].name) +
            (files.length > 1 ? " 至 " + esc(files.at(-1).name) : "") +
            (t.page.kr
              ? "</small><p>圖片會保存在這台裝置，可於離線書庫刪除。</p>"
              : "</small><p>請確認頁序與本章相同。圖片只在這台裝置使用，離開本章就會清除。</p>") +
            btn("applyFiles", "images", "確認接續", "primary") +
            btn("close", "x", "取消"),
        );
        const ok = $('[data-act="applyFiles"]');
        ok.onclick = (e) => {
          e.stopPropagation();
          if (signal.aborted) return;
          dialog.close();
          strip.supplement(missing, files);
        };
        return;
      }
      if (raw.url !== address) {
        t.stack.splice(++t.i, Infinity, raw.url);
        history.pushState({ id: t.id, i: t.i }, "");
      }
      await openPage(false, false, raw);
    } catch (e) {
      if (!signal.aborted) toast(e.message);
    }
  };
  input.click();
}

function draw() {
  const a = t.page,
    type = t.type || a.type,
    re = t.mode === 2;
  rendering = true;
  const chapters = a.chapters.length
    ? a.chapters
    : a.links.filter((l) =>
        /chapter|第.{1,8}[章話回]|chap\d/i.test(l.label + l.url),
      );
  const headings = a.headings.map((h) => ({
    url: a.url.split("#")[0] + "#" + encodeURIComponent(h.id),
    label: h.label,
  }));
  t.toc = a.mg ? a.chapters : chapters.length ? chapters : headings;
  if (isReading() && !chapters.length && type === "漫畫") t.toc = [];
  if (a.bili || a.kr) t.toc = a.chapters;
  if (a.shelfView) {
    t.toc = a.chapters;
    drawShelf(main, a, esc, localFilter, follow);
    footer.innerHTML = modes() + btn("info", "scan-line");
    chrome();
    images();
    progress.value = 4;
    requestAnimationFrame(() => {
      if (t.page !== a) return;
      scrollTo(0, Number(db.progress[url()]) || 0);
      rendering = false;
    });
    return;
  }
  if (a.mg && (a.index || !a.panels.length)) return mangaView(a);
  if ((type === "漫畫" || a.needsNotice || a.local) && a.panels.length) {
    drawComic(a);
    return;
  }
  if (type === "漫畫")
    a.warnings.push("找不到可讀的靜態漫畫圖，請檢查圖片規則或開啟原站。");

  let layout = "";
  if (re) {
    const cards = a.links
      .filter((l) => l.label.length >= 4 && !l.url.includes("#"))
      .slice(0, 12);
    layout =
      '<select id="type">' +
      types
        .map(
          (v) =>
            "<option " + (type === v ? "selected" : "") + ">" + v + "</option>",
        )
        .join("") +
      "</select>";
    if (type === "寫真")
      layout +=
        '<div class="' +
        "gallery" +
        '">' +
        [...new Set([a.cover, ...a.images].filter(Boolean))]
          .map((src) => '<img data-src="' + esc(src) + '" alt="圖片">')
          .join("") +
        "</div>";
    if (type === "小說")
      layout +=
        "<h3>我的書架</h3>" +
        linkList(
          [
            ...db.marks.map((x) => ({ label: x.title, url: x.url })),
            { label: a.title, url: url() },
          ],
          "cards",
        ) +
        "<details open><summary>章節目錄</summary>" +
        linkList(t.toc) +
        "</details>";
    if (type === "一般" || type === "新聞")
      layout +=
        "<details open><summary>" +
        (type === "新聞" ? "新聞列表" : "頁面導覽") +
        "</summary>" +
        linkList(
          headings.length ? headings.slice(0, 8) : cards,
          type === "新聞" ? "list" : "cards",
        ) +
        "</details><details><summary>網站連結（" +
        a.links.length +
        "）</summary>" +
        linkList(a.links) +
        "</details>";
  }
  const nav =
    '<div class="row">' +
    (a.prev ? btn("prev", "chevron-left", "上一章") : "") +
    (t.toc.length || isReading() ? btn("toc", "list", "目錄") : "") +
    (a.next ? btn("next", "chevron-right", "下一章") : "") +
    "</div>";
  main.innerHTML =
    '<article class="paper"><div class="row"><small>' +
    esc(host()) +
    '</small><div class="spacer"></div>' +
    btn("chooseType", "book-open", type) +
    btn("info", "scan-line", "解析結果") +
    btn("rules", "mouse-pointer-2", "閱讀區域") +
    "</div><h1>" +
    esc(a.title) +
    "</h1>" +
    (/^(www\.)?google\.com$/.test(host())
      ? '<form class="googleAction" id="googleQuery"><input aria-label="Google 搜尋" required placeholder="輸入搜尋字詞"><button class="primary">Google 搜尋 ↗</button></form>'
      : "") +
    (type === "漫畫"
      ? "<p>未找到靜態漫畫圖片，請調整閱讀區域或開啟原站。</p>" +
        btn("original", "external-link", "開啟原站")
      : "") +
    "<small>" +
    esc([a.author, a.date].filter(Boolean).join(" · ")) +
    "</small>" +
    nav +
    layout +
    '<div id="body"></div>' +
    nav +
    "</article>";
  const body = $("#body");
  body.append(render(a.tree));
  if (type === "小說") {
    t.anchors = t.toc
      .map((l) => {
        try {
          const target = new URL(l.url);
          if (!target.hash || l.url.split("#")[0] !== a.url.split("#")[0])
            return null;
          const el = document.getElementById(
            "doc-" + decodeURIComponent(target.hash.slice(1)),
          );
          return el ? { ...l, el } : null;
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((x, y) =>
        x.el.compareDocumentPosition(y.el) & Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1,
      );
  }
  if (re && type === "寫真")
    body.querySelectorAll("img").forEach((n) => n.remove());
  footer.innerHTML =
    modes() +
    btn("settings", "type") +
    (isReading() ? btn("toc", "list") : btn("info", "scan-line"));
  chrome();
  images();
  progress.value = 4;
  requestAnimationFrame(() => {
    if (t.page !== a) return;
    const position = db.progress[url()];
    const chapter = t.anchors?.find((l) => l.url === url());
    if (chapter && Number.isFinite(position?.chapterTop))
      scrollTo(
        0,
        scrollY + chapter.el.getBoundingClientRect().top - position.chapterTop,
      );
    else if (Number(position) > 0 || !anchor())
      window.scrollTo(0, Number(position) || 0);
    rendering = false;
  });
}
function images() {
  let signal = controller.signal;
  observer = new IntersectionObserver(
    (entries) =>
      entries.forEach(async ({ target: n, isIntersecting }) => {
        if (!isIntersecting || signal.aborted) return;
        observer.unobserve(n);
        try {
          const blob = await load(n.dataset.src, true, signal);
          if (signal.aborted) return;
          const src = URL.createObjectURL(blob);
          objects.push(src);
          n.src = src;
          await n.decode();
          n.alt = n.dataset.caption;
        } catch (e) {
          if (!signal.aborted) {
            n.alt = "圖片無法載入 · " + e.message;
            t.fail++;
          }
        }
      }),
    { rootMargin: "450px" },
  );
  main.querySelectorAll("img[data-src]").forEach((n) => observer.observe(n));
}
let last = 0;
window.onscroll = () => {
  if (!t.page || rendering || t.error || (t.page.local && !strip)) return;
  if (strip) {
    if (
      !strip.isCorrection?.() &&
      db.auto &&
      Math.abs(scrollY - last) > 4 &&
      !$("#jump")?.matches(":active")
    )
      document.body.classList.add("hide");
    last = scrollY;
    syncStrip();
    return;
  }
  if (db.auto && Math.abs(scrollY - last) > 6)
    document.body.classList.toggle("hide", scrollY > 160 && scrollY > last);
  last = scrollY;
  if (t.anchors?.length) {
    let lo = 0,
      hi = t.anchors.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (t.anchors[mid].el.getBoundingClientRect().top <= 150) lo = mid + 1;
      else hi = mid;
    }
    const active = t.anchors[lo - 1];
    if (active && active.url !== url()) recordAnchor(active.url);
  }
  const chapter = t.anchors?.find((l) => l.url === url());
  db.progress[url()] = chapter
    ? { chapterTop: chapter.el.getBoundingClientRect().top }
    : scrollY;
  save();
};
const fields = {
  body: "正文",
  title: "標題",
  cover: "封面",
  images: "圖片",
  chapters: "章節列表",
  directory: "目錄連結",
  prev: "上一章",
  next: "下一章",
  exclude: "排除區域",
};
function rules() {
  popup(
    "網站規則 · " + host(),
    "<p>輸入 CSS 選擇器或從原頁面結構選取元素。儲存後自動套用至相同網域。</p>" +
      Object.entries(fields)
        .map(
          ([k, v]) =>
            "<label>" +
            v +
            '</label><div class="row"><input data-rule="' +
            k +
            '" placeholder="自動辨識" value="' +
            esc(draft[k]) +
            '">' +
            btn("pick-" + k, "crosshair", "選取") +
            "</div>",
        )
        .join("") +
      btn("save", "check", "儲存並套用", "primary") +
      btn("generic", "refresh-cw", "本次使用通用解析"),
  );
}
function collect() {
  for (let n of section.querySelectorAll("[data-rule]"))
    draft[n.dataset.rule] = n.value.trim();
}
let elements = [],
  key,
  visible = [];
function picker(k) {
  collect();
  key = k;
  const d = extract(t.raw.html);
  elements = [...d.querySelectorAll("*")]
    .filter((n) => n.localName === "img" || n.textContent.trim())
    .map((n) => ({
      selector: selector(n),
      info:
        n.localName +
        " " +
        (n.id ? "#" + n.id : "") +
        " " +
        n.className +
        " · " +
        (n.alt || n.textContent.trim().slice(0, 90) || n.getAttribute("src")),
    }));
  popup(
    "選取" + fields[k],
    btn("rulesBack", "arrow-left", "返回規則") +
      '<input id="filter" placeholder="搜尋文字、標籤或 class"><div id="options"></div>',
  );
  function filter() {
    const q = $("#filter").value.toLowerCase();
    visible = elements
      .filter((x) => x.info.toLowerCase().includes(q))
      .slice(0, 150);
    $("#options").innerHTML = visible
      .map((x, i) => btn("choose" + i, "", x.info))
      .join("");
  }
  $("#filter").oninput = filter;
  filter();
}
function smartToggle() {
  return btn(
    "smart",
    "scan-eye",
    "智慧相容模式 · " + (db.smart === false ? "關閉" : "開啟"),
  );
}
function paintInfo(p) {
  const diag = p.paintStats;
  if (!diag) return "";
  const names = {
    transparent: "已辨識透明操作層",
    settled: "畫面穩定後已載入",
    unfinished: "繪圖未完成，請查看該頁提示",
    blank: "原站畫面為單色，未載入此頁",
    clear: "正常顯示",
    position: "繪圖區位置不穩定",
    prompt: "原站視窗或驗證尚未完成",
    overlay: "其他內容遮住繪圖區",
  };
  const layers = [...diag.pages].sort(([a], [b]) => a - b);
  const issues = layers.filter(([, v]) =>
    ["prompt", "overlay", "position", "unfinished", "blank"].includes(v),
  );
  const list = issues.length ? issues : layers.filter(([, v]) => v !== "clear");
  const summary = list
    .slice(0, 3)
    .map(
      ([i, v]) =>
        "第 " +
        (i + 1) +
        " 頁 · " +
        (blockerName(diag.blockers.get(i)) || names[v]),
    )
    .join("<br>");
  return (
    '<div class="paintStats"><b>原站繪圖診斷</b><br>已攔截 ' +
    diag.ads +
    " 次廣告或追蹤請求<br>" +
    (diag.continuity === "reused" && hasChapterSession()
      ? "已沿用同站確認<br>"
      : diag.continuity === "saved" && hasChapterSession()
        ? "已記住同站確認<br>"
        : "") +
    (diag.promo ? "已關閉第三步付款推廣視窗<br>" : "") +
    "原站已繪製 " +
    (layers.length - issues.length) +
    " 頁 · 待處理 " +
    issues.length +
    " 頁" +
    (summary ? "<br>" + summary : "") +
    "</div>" +
    smartToggle() +
    "<small>切換會重新載入本頁。廣告與追蹤網域仍會攔截。</small>"
  );
}
function formatPrefs() {
  const options = [
    ["auto", "自動依網速"],
    ["webp", "WebP 省流量"],
    ["webp-hq", "WebP 高畫質"],
    ["jpeg", "JPEG 快速編碼"],
  ];
  return (
    '<label class="readerPref">嗶哩嗶哩圖像<select id="pageCodec">' +
    options
      .map(
        ([value, text]) =>
          '<option value="' +
          value +
          '"' +
          (db.pageCodec === value ? " selected" : "") +
          ">" +
          text +
          "</option>",
      )
      .join("") +
    "</select></label><small>從下一張新載入的圖片生效。自動模式會在低速連線或省流量模式使用 WebP。</small>"
  );
}
function chapterStatus(page) {
  const decoded = page.paintStats.decoded;
  const formats = new Map();
  let size = 0;
  for (const image of decoded.values()) {
    formats.set(image.name, (formats.get(image.name) || 0) + 1);
    size += image.bytes;
  }
  let first = 0;
  while (first < page.panels.length && decoded.has(first)) first++;
  return (
    '<div class="coverage"><b>已顯示 ' +
    decoded.size +
    " / " +
    page.panels.length +
    ' 頁</b><progress max="' +
    page.panels.length +
    '" value="' +
    decoded.size +
    '"></progress><small>' +
    [...formats].map(([name, n]) => name + " " + n + " 頁").join(" · ") +
    "　" +
    Math.round(size / 1000) +
    " KB</small><div>" +
    (first === page.panels.length
      ? "全章已逐頁顯示"
      : "首張未顯示為第 " + (first + 1) + " 頁") +
    "</div></div>"
  );
}
function storedText(a) {
  return (
    "本機已存 " +
    (a.stored?.size || 0) +
    " / " +
    a.panels.length +
    " 頁" +
    (strip?.storageFailed ? " · 裝置儲存失敗" : "")
  );
}
function info() {
  let p = t.page;
  if (p?.kr && p.paintStats)
    return popup(
      "本卷載入狀態",
      "<h3>" +
        esc(p.title) +
        "</h3>" +
        chapterStatus(p) +
        '<p id="savedCount">' +
        storedText(p) +
        "</p><small>預載會使用網路流量與裝置空間。切至背景或停止操作 90 秒後暫停，繼續閱讀時恢復。</small>" +
        btn(
          "preload",
          db.preload === false ? "play" : "pause",
          db.preload === false ? "開啟持續預載" : "暫停持續預載",
        ) +
        btn("offlineLibrary", "hard-drive", "離線書庫與空間管理") +
        btn("toc", "list", "章節與我的目錄") +
        btn("original", "external-link", "開啟原站"),
    );
  if (p?.bili)
    return popup(
      "嗶哩嗶哩漫畫 · 閱讀診斷",
      "<small>" +
        esc(url()) +
        "</small><h3>" +
        esc(p.title) +
        "</h3><p>原站閱讀器 · " +
        p.panels.length +
        " 頁 · 目錄連結 " +
        p.chapters.length +
        " 個</p>" +
        chapterStatus(p) +
        formatPrefs() +
        paintInfo(p) +
        "<p>私人雲端 Chromium 以未登入狀態載入原站。頁數來自原站閱讀器，只有實際顯示的頁面才會計入完成。</p>" +
        btn("original", "external-link", "開啟原站"),
    );
  popup(
    "網頁解析與診斷",
    (t.corrected && t.corrected === url()
      ? "<p>已移除漫畫櫃網址中多餘的空格。</p>"
      : "") +
      (url() ? "<small>" + esc(url()) + "</small>" : "<p>尚未載入網站</p>") +
      (t.error
        ? "<p>" +
          esc(t.error) +
          " " +
          (shelf(url()) ? "" : esc(diagnostic(t.error))) +
          "</p>"
        : "") +
      (p
        ? "<h3>" +
          esc(p.title) +
          "</h3>" +
          esc(t.raw.source || "HTTP 200") +
          " · " +
          t.raw.size +
          " bytes<br>辨識類型　" +
          p.type +
          (t.type ? "（手動選擇 " + esc(t.type) + "）" : "") +
          "<br>廣告過濾　" +
          (db.ads === false ? "關閉" : "已攔截 " + p.blocked + " 個項目") +
          (p.paint
            ? "<br>原站繪圖已開啟。私人雲端 Chromium 會在隔離分頁載入公開頁面及其繪圖資源。" +
              paintInfo(p)
            : "") +
          "<br>漫畫候選　" +
          p.panels.length +
          " 張" +
          (p.needsNotice
            ? "<p>這個章節會由原站繪圖。原站若再次要求確認，會顯示提示。</p>" +
              btn("original", "external-link", "開啟原站")
            : btn("chooseType", "book-open", "切換閱讀類型") +
              (strip
                ? "<p>遇到橫條錯位可試用原站繪圖。若來源需登入或驗證，請使用原始模式。</p>" +
                  btn(
                    "paint",
                    "paintbrush",
                    p.paint ? "停用原站繪圖" : "啟用原站繪圖",
                  ) +
                  btn("original", "external-link", "開啟原站")
                : "")) +
          "<br>正文　" +
          p.chars +
          " 字元<br>圖片　" +
          p.images.length +
          " 張（載入失敗 " +
          t.fail +
          "）<br>標題　" +
          p.headings.length +
          " 個<br>連結　" +
          p.links.length +
          " 個<p>" +
          esc(p.warnings.join(" / ")) +
          "</p>" +
          btn("rules", "crosshair", "自訂閱讀區域") +
          "<details><summary>全部連結</summary>" +
          linkList(p.links) +
          "</details>"
        : "") +
      "<p>此版本不提供雲端繪圖。若原站不允許直接讀取，請使用原始模式。</p>",
  );
}
function listing(k) {
  popup(
    k === "marks" ? "我的收藏" : "瀏覽紀錄",
    (k === "marks" && url()
      ? btn("siteStar", "globe", "收藏網站首頁") +
        btn("star", "star", "切換本頁收藏")
      : "") +
      '<input type="search" class="localQuery" placeholder="搜尋名稱或網址" aria-label="搜尋名稱或網址">' +
      (db[k]
        .map(
          (x, i) =>
            '<div class="savedResult"><div class="row">' +
            btn(k + i, "", x.title) +
            btn("del-" + k + "-" + i, "x") +
            "</div><small>" +
            esc(x.url) +
            "</small></div>",
        )
        .join("") || "<p>目前沒有項目</p>"),
  );
  localFilter(dialog.querySelector(".localQuery"), dialog, ".savedResult");
}
function settings() {
  const hosts = [
    ...new Set(
      [...db.marks, ...db.quick, ...db.history]
        .map((x) => new URL(x.url).hostname)
        .concat(
          Object.keys(db.rules),
          Object.keys(db.contents || {}).map((u) => new URL(u).hostname),
          Object.keys(db.progress).map((u) => new URL(u).hostname),
        ),
    ),
  ];
  popup(
    "閱讀與隱私設定",
    btn("accounts", "user-round", "帳號與登入設定") +
      '<div id="searchPrefs"></div><small>預設只在裝置上補全。若啟用線上建議，輸入的關鍵字會傳至選定來源。用 yt、wiki、bing 加空格即可指定搜尋網站。</small><p>文字大小</p><input id="font" type="range" min="14" max="32" value="' +
      db.font +
      '">閱讀寬度<input id="width" type="range" min="420" max="1280" step="20" value="' +
      db.width +
      '">' +
      formatPrefs() +
      btn("install", "smartphone", "桌面啟動設定") +
      btn(
        "ads",
        db.ads !== false ? "shield-check" : "shield-off",
        "過濾廣告 · " + (db.ads === false ? "關閉" : "開啟"),
      ) +
      smartToggle() +
      "<small>原站繪圖會辨識透明操作層，等畫面穩定再載入。遇到確認視窗時會暫停，廣告防護保持啟用。</small>" +
      (hasChapterSession()
        ? btn("forgetChapter", "eraser", "清除同站確認") +
          "<small>清除後，下一章會重新詢問。保留閱讀進度和收藏。</small>"
        : "") +
      btn(
        "volume",
        db.volume !== false ? "volume-2" : "volume-x",
        "音量鍵翻頁（需裝置支援） · " + (db.volume === false ? "關閉" : "開啟"),
      ) +
      "<small>若手機只調整音量，請用右側 ‹ › 翻頁。外接鍵盤可用 PageUp、PageDown。部分 Android 瀏覽器會保留音量鍵給系統。</small>" +
      btn("auto", db.auto ? "check-square" : "square", "捲動時隱藏工具列") +
      "<p>收藏、紀錄、規則和進度存於此裝置。此版本直接連線到來源網站，閱讀模式僅支援允許跨來源讀取的網站。請勿輸入含有密碼或權杖的網址。</p>" +
      btn("export", "download", "下載備份") +
      btn("import", "upload", "從備份還原") +
      '<input type="file" hidden accept=".json" id="file">' +
      (hosts.length
        ? '<select id="domain">' +
          hosts.map((h) => "<option>" + esc(h) + "</option>").join("") +
          "</select>" +
          btn("clear", "trash-2", "清除此網域的本機資料")
        : ""),
  );
  searchSettings($("#searchPrefs"), db);
  for (let k of ["font", "width"])
    $("#" + k).oninput = (e) => {
      db[k] = +e.target.value;
      apply();
      save();
    };
  $("#file").onchange = async (e) => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (confirm("覆蓋本機資料？")) restore(data);
    } catch {
      alert("備份格式錯誤");
    }
  };
}
function apply() {
  document.documentElement.style.setProperty("--font", db.font + "px");
  document.documentElement.style.setProperty("--width", db.width + "px");
}
function mark(u, title) {
  let i = db.marks.findIndex((x) => x.url === u);
  if (i < 0) db.marks.unshift({ url: u, title });
  else db.marks.splice(i, 1);
  save();
  chrome();
  dialog.close();
  toast(i < 0 ? "已收藏" : "已取消收藏");
}
function switchTab(a) {
  t = a;
  history.replaceState({ id: t.id, i: t.i }, "");
  openPage(!!t.raw);
}
function viewer(i) {
  const arr = [...main.querySelectorAll("img[data-src]")];
  const n = arr[(i + arr.length) % arr.length];
  popup(
    "圖片瀏覽",
    '<div class="large"><img alt="載入中"><div class="row">' +
      btn("view" + (arr.indexOf(n) - 1), "arrow-left", "上一張") +
      " " +
      (arr.indexOf(n) + 1) +
      " / " +
      arr.length +
      btn("view" + (arr.indexOf(n) + 1), "arrow-right", "下一張") +
      "</div></div>",
  );
  const img = $(".large img");
  if (n.src) img.src = n.src;
  else
    load(n.dataset.src, true, controller.signal)
      .then((blob) => {
        if (img.isConnected) {
          img.src = URL.createObjectURL(blob);
          objects.push(img.src);
        }
      })
      .catch((e) => (img.alt = e.message));
}
function explore(kind, preset) {
  if (kind === "fashion") fashion(popup, db, save, preset);
  else catalog(popup, db, save, preset);
}
function action(k) {
  if(k==="browserHome26"){t.library=null;if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});return go("")}
  if(k==="saved19")return go(albumHome);
  if(k==="scribd19")return go(scHome);
     if(k==="hanList")return go("https://18comic.vip/albums/hanman/sub/chinese");
     if(k==="bfList")return go("https://bingfong.com/forum.php?mod=pic");
  if (k === "igWall") return location.assign("./community.html?start=1");
  if (k === "accounts") {
    popup("帳號與登入設定", "");
    accountSettings(section, url());
    return;
  }
  if (k === "comics" || k === "comicMarks" || k === "offlineLibrary") {
    location.assign(
      "./?" +
        {
          comics: "comics",
          comicMarks: "bookmarks",
          offlineLibrary: "offline",
        }[k],
    );
    return;
  }
  if (k === "preload") {
    db.preload = db.preload === false;
    save();
    strip?.resume?.();
    return info();
  }
  if (k === "markPage" && t.page?.kr) {
    const page = strip.current().page,
      a = t.page;
    const marks = ((db.contents ??= {})[a.kr.book] ??= []);
    if (!marks.some((m) => m.url === a.url && m.page === page)) {
      marks.push({
        name: a.kr.label + " · 第 " + (page + 1) + " 頁",
        page,
        url: a.url,
        count: a.panels.length,
        label: a.kr.label,
      });
      save();
      toast("已加入書籤 · " + a.kr.label + " 第 " + (page + 1) + " 頁");
    } else toast("這一頁已有書籤");
    syncStrip();
    return;
  }
  if (k === "reload") {
    navigator.serviceWorker?.getRegistration().then(reg=>reg?.update()).catch(()=>{});
    const forum=main.querySelector(".bfForum");
    if(forum?.refresh)return forum.refresh();
    if(hanPanel&&!hanPanel.hidden){dropHan();main.hidden=false}
    if(t.page?.kr)t.refresh=true;
  }

  if (k === "kingdom") {
    t.mode = 1;
    return go(kingdom);
  }
  if (k === "biliDir" && t.page?.bili)
    return go(t.page.bili.directory);
  if (k === "mgCopy")
    return navigator.clipboard
      .writeText(url())
      .then(() => toast("已複製網址"))
      .catch(() => {
        address.focus();
        address.select();
      });
  if (k === "mgDOM") return mangaDOM();
  if (k === "mgDevice" && shelf(url())) return openPage(false, true);
  if (k === "localPages" && t.page?.bili) return localManga(true);
  if (k.startsWith("fillPage") && (t.page?.bili || t.page?.kr))
    return localManga(true, Number(k.slice(8)));
  if (k.startsWith("nextPage") && t.page?.bili) {
    strip.jump(Number(k.slice(8)));
    return;
  }
  if (k === "mgFile" && shelf(url())) return localManga();
  if (["fashion", "catalog"].includes(k)) return explore(k);

  const i = Number(k.match(/-?\d+$/)?.[0]);
  if (k === "resume") {
    t.mode = 1;
    return go(db.history.find((x) => x.reading).url);
  }
  if (k === "sample") {
    dialog.close();
    t.mode = 1;
    return go(sample);
  }
  if (k === "windowMode") {
    dialog.close();
    const task = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen({ navigationUI: "hide" });
    task.catch(() => toast("目前瀏覽器不允許全螢幕"));
    return;
  }
  if (k === "paint") {
    if (t.page.kr || t.page.bili || t.page.needsNotice || t.page.local)
      return info();
    const rules = (db.rules[host()] ??= {});
    rules.paint = t.page.paint ? "off" : "on";
    save();
    openPage(true);
    return;
  }
  if (k === "install") return install(popup);
  if (k === "dismissInstall") {
    localStorage.setItem("skipInstall", "1");
    $(".installCard")?.remove();
    return;
  }
  if (k === "forgetChapter") {
    const removing = forgetChapterSession();
    settings();
    removing.then((ok) =>
      toast(ok ? "已清除換章確認" : "已清除本機連結，雲端暫存會自動到期"),
    );
    return;
  }
  if (k === "smart") {
    db.smart = db.smart === false;
    save();
    if (t.page?.paint && strip) openPage(true);
    else settings();
    return;
  }
  if (k === "ads" || k === "volume") {
    db[k] = db[k] === false;
    save();
    if (k === "ads" && t.raw) openPage(true);
    else settings();
    return;
  }
  if (k === "chooseType")
    return t.page?.bili || t.page?.needsNotice ? info() : chooseType();
  if (k === "full") return fullscreen();
  if (k === "fit") {
    const pos = strip.current();
    db.fit = !db.fit;
    save();
    document.body.classList.toggle("fit", db.fit);
    strip.jump(pos.page, pos.ratio);
    return;
  }
  if (k.startsWith("retry")) return strip?.retry(i);
  if (k === "add") {
    tabs.push(blank());
    switchTab(tabs.at(-1));
    address.focus();
  } else if (k.startsWith("remove")) {
    tabs.splice(i, 1);
    if (!tabs.length) tabs.push(blank());
    if (!tabs.includes(t)) switchTab(tabs.at(-1));
    else chrome();
  } else if (k.startsWith("tab")) switchTab(tabs[i]);
  else if (k === "close") dialog.close();
  else if (k === "home") go("");
  else if (k === "back" && t.i) {
    t.i--;
    openPage();
  } else if (k === "forward" && t.i < t.stack.length - 1) {
    t.i++;
    openPage();
  } else if (k === "reload") openPage();
  else if(k==="original"|| (k==="mode0" && url())){ t.mode=0;openPage(); }
  else if (k === "externalOnly") {
    window.open(t.raw?.url || url(), "_blank", "noopener,noreferrer");
    dialog.close();
  } else if (k.startsWith("mode")) {
    t.mode = i;
    if (url()) openPage(true);
    else home();
  } else if (k === "settings") settings();
  else if (k === "auto") {
    db.auto = !db.auto;
    save();
    settings();
  } else if (k === "star")
    url() ? mark(url(), t.page?.title || url()) : listing("marks");
  else if (k === "siteStar") mark(new URL(url()).origin + "/", host());
  else if (k === "history" || k === "bookmarks")
    listing(k === "history" ? k : "marks");
  else if (k.startsWith("del-")) {
    const [, list, index] = k.split("-");
    db[list].splice(+index, 1);
    save();
    listing(list);
    chrome();
  } else if (k.startsWith("marks") || k.startsWith("history")) {
    const entry = db[k.replace(/\d+$/, "")][i];
    if (
      entry.image &&
      (isWallImage(entry.url) ||
        entry.url.startsWith("https://imgs.search.brave.com/") ||
        /^https:\/\/(?:[a-z0-9-]+\.)*(?:cdninstagram\.com|fbcdn\.net)\//i.test(
          entry.url,
        ) ||
        swim.some((x) => x.src === entry.url))
    ) {
      popup(
        "收藏圖片",
        '<div class="large"><img alt="載入中"></div>' +
          btn("bookmarks", "arrow-left", "回到收藏"),
      );
      const img = $(".large img");
      load(entry.url, true, controller.signal)
        .then((blob) => {
          if (img.isConnected) {
            img.src = URL.createObjectURL(blob);
            objects.push(img.src);
          }
        })
        .catch(() => (img.alt = "圖片已失效或無法載入"));
    } else go(entry.url);
  } else if (k === "info") info();
  else if (k === "rules") {
    draft = { ...db.rules[host()] };
    rules();
  } else if (k === "rulesBack") rules();
  else if (k.startsWith("pick-")) picker(k.slice(5));
  else if (k.startsWith("choose")) {
    draft[key] = visible[i].selector;
    rules();
  } else if (k === "save") {
    collect();
    db.rules[host()] = { ...db.rules[host()], ...draft };
    t.generic = false;
    save();
    openPage(true);
  } else if (k === "generic") {
    t.generic = true;
    openPage(true);
  } else if (k === "toc") showToc();
  else if (k === "prev" || k === "next") changeChapter(k);
  else if (k.startsWith("view")) viewer(i);
  else if (k === "menu")
    popup(
      "更多功能",
      btn("home", "house", "首頁") +
        btn("accounts", "user-round", "帳號與登入設定") +
        btn("catalog", "book-image", "寫真集探索") +
        btn("fashion", "shirt", "品牌與穿搭探索") +
        btn("sample", "images", "試讀公開漫畫") +
        btn("install", "smartphone", "桌面啟動設定") +
        (t.page
          ? btn("chooseType", "book-open", "閱讀類型") +
            btn("toc", "list", "目錄")
          : "") +
        btn("add", "plus", "新增分頁") +
        btn("comics", "library-big", "漫畫首頁") +
        btn("comicMarks", "bookmark-check", "漫畫書籤") +
        btn("bookmarks", "bookmark", "收藏") +
        btn("history", "history", "瀏覽紀錄") +
        btn("info", "scan-line", "網頁解析") +
        btn("settings", "settings", "設定") +
        tabs
          .map((a, i) => btn("tab" + i, "layers", a.page?.title || "新分頁"))
          .join(""),
    );
  else if (k.startsWith("site")) go(shortcuts()[i].url);
  else if (k === "shortcut")
    popup(
      "新增捷徑",
      '名稱<input id="name" maxlength="16">網址<input id="link" placeholder="https://">' +
        btn("create", "plus", "新增", "primary"),
    );
  else if (k === "create") {
    try {
      let u = normalize($("#link").value);
      db.quick.push({
        url: u,
        title: $("#name").value.trim() || new URL(u).hostname,
      });
      db.hidden = db.hidden?.filter((x) => x !== u);
      save();
      dialog.close();
      home();
    } catch (e) {
      alert(e.message);
    }
  } else if (k === "edit")
    popup(
      "管理快速存取",
      shortcuts()
        .map((x, i) => btn("hide" + i, "minus-circle", "移除 " + x.title))
        .join("") +
        btn("defaults", "refresh-cw", "恢復預設捷徑") +
        btn("shortcut", "plus", "新增捷徑"),
    );
  else if (k.startsWith("hide")) {
    let u = shortcuts()[i].url;
    db.quick = db.quick.filter((x) => x.url !== u);
    if (sites.some((s) => s[2] === u)) (db.hidden ??= []).push(u);
    save();
    home();
    action("edit");
  } else if (k === "defaults") {
    db.hidden = [];
    save();
    dialog.close();
    home();
  } else if (k === "export") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(db)], { type: "application/json" }),
    );
    a.download = "PrivateBrowser.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } else if (k === "import") $("#file").click();
  else if (k === "clear") {
    let h = $("#domain").value;
    if (
      confirm(
        "清除 " +
          h +
          " 的紀錄、收藏、捷徑、進度、書籤、離線圖片和規則，並關閉相關分頁？",
      )
    ) {
      if(h==="18comic.vip"){dropHan();main.hidden=false;localStorage.removeItem(hanKey);void forgetChapterSession()}
      forgetOriginal(h);
      clearHost(h);
      removeHost(h).catch(() =>
        toast("無法清除離線圖片，請檢查瀏覽器的網站資料設定"),
      );
      tabs = tabs.filter(
        (a) => !a.stack.some((u) => u && new URL(u).hostname === h),
      );
      if (!tabs.length) tabs.push(blank());
      switchTab(tabs.includes(t) ? t : tabs[0]);
    }
  }
}
function turnPage(dir){
 if(!strip||dialog.open)return;
 const pos=strip.current(),delta=dir==="prev"?-1:1;
 const target=pos.page+delta;
 document.body.classList.add("hide");
 $("output").hidden=true;
 if(target>=0&&target<strip.count){
   strip.jump(target);
 }else if(t.page.kr){
   const url=t.page[dir];
   if(!url){toast(delta<0?"已是第一頁":"已到最後一頁");return}
   if(!strip.jumpChapter(url,delta<0?-1:0)){
     if(delta>0){t.pin={chapter:url,page:0};go(url)}
     else changeChapter(dir);
     return;
   }
 }else{changeChapter(dir);return}
 syncStrip();
}
function mountPageKeys(){
 const controls=document.createElement("div");
 controls.className="pageKeys";
 controls.innerHTML='<button type="button" aria-label="上一頁">‹</button><button type="button" aria-label="下一頁">›</button><button type="button" aria-label="顯示或隱藏工具列">⋯</button>';
 document.body.append(controls);
 const signal=controller.signal;
 signal.addEventListener("abort",()=>controls.remove(),{once:true});
 controls.firstChild.onclick=()=>turnPage("prev");
 controls.children[1].onclick=()=>turnPage("next");
 controls.lastChild.onclick=()=>document.body.classList.toggle("hide");
}
let tap14;
document.addEventListener("pointerdown",e=>{
 if(!strip)return;
 tap14=e.isPrimary?{x:e.clientX,y:e.clientY,at:performance.now(),scroll:scrollY}:null;
},{passive:true});
document.addEventListener("pointercancel",()=>tap14=null,{passive:true});
document.addEventListener("pointermove",e=>{
 if(tap14&&Math.hypot(e.clientX-tap14.x,e.clientY-tap14.y)>12)tap14=null;
},{passive:true});
function pageTap(e){
 const tap=tap14;tap14=null;
 if(window.visualViewport?.scale>1.02||e.target.closest(".failed,.krTail,.paused"))return;
 if(!tap||performance.now()-tap.at>500||Math.abs(scrollY-tap.scroll)>8)return;
 turnPage("next");
}

document.onclick = (e) => {
  const k = e.target.closest("[data-act]")?.dataset.act;
  if (k) return action(k);
  if (
    isReading() &&
    main.contains(e.target) &&
    !e.target.closest("a,button,select,summary,input") &&
    !getSelection().toString() &&
    e.detail > 0
  ) {
    if(strip)return pageTap(e);
    const x = e.clientX / innerWidth;
    if (x < 0.2 || x > 0.8) {
      changeChapter(x < 0.2 ? "prev" : "next");
      return;
    }

  }
  if (
    e.target.matches("main img[data-src]") &&
    !e.target.closest(".albumItem")
  ) {
    e.preventDefault();
    return viewer(
      [...main.querySelectorAll("img[data-src]")].indexOf(e.target),
    );
  }
  if (e.target.closest(".sourceNotice")) return;
  const a = e.target.closest("a");
  if (a) {
    e.preventDefault();
    if (a.href) follow(a.href);
    return;
  }

  if (e.target === dialog) dialog.close();
  if (
    t.page &&
    main.contains(e.target) &&
    !e.target.closest("select,summary,input") &&
    !getSelection().toString()
  )
    document.body.classList.toggle("hide");
};
document.onchange = (e) => {
  if (e.target.id === "pageCodec") {
    db.pageCodec = e.target.value;
    save();
    return;
  }
  if (e.target.id === "type") {
    t.type = e.target.value;
    openPage(true);
  }
};
const suggestions = autocomplete({ go, db, shortcuts, explore });
document.onsubmit = (e) => {
  e.preventDefault();
  const input = e.target.querySelector("input");
  if (e.target.id === "googleQuery")
    return window.open(
      "https://www.google.com/search?q=" + encodeURIComponent(input.value),
      "_blank",
      "noopener,noreferrer",
    );
  suggestions.submit(input);
};
function isReading() {
  return !!t.page && ["漫畫", "小說"].includes(t.type || t.page.type);
}
function chooseType() {
  popup(
    "閱讀類型",
    '<label class="readerPref">目前頁面<select id="type"><option value="">自動辨識 · ' +
      esc(t.page.type) +
      "</option>" +
      types
        .map(
          (v) =>
            "<option " +
            (t.type === v ? "selected" : "") +
            ">" +
            v +
            "</option>",
        )
        .join("") +
      "</select></label><p>漫畫只顯示連續圖片，小說保留文字。漫畫點一下翻到下一頁，點「⋯」顯示工具列。</p>" +
      btn("rules", "mouse-pointer-2", "設定圖片與目錄規則") +
      btn("original", "external-link", "開啟原站"),
  );
}
function drawComic(a) {
  document.body.classList.add("immersive", "hide");
  document.body.classList.toggle("fit", !!db.fit);
  footer.innerHTML =
    '<div class="comicTitle"><span>' +
    esc(a.title) +
    "</span>" +
    (a.kr
      ? btn("comics", "library-big", "首頁") +
        btn("comicMarks", "book-marked", "書籤頁")
      : "") +
    btn(
      "paint",
      a.kr ? "layers" : a.paint ? "check" : "paintbrush",
      a.kr
        ? "狀態"
        : a.local
          ? "本機檔案資訊"
          : a.bili || a.needsNotice
            ? "原站繪圖詳情"
            : a.paint
              ? "原站繪圖中"
              : "圖像錯位？原站繪圖",
    ) +
    '</div><div class="progressLine"><span id="number"></span><input id="jump" type="range" min="1" max="' +
    a.panels.length +
    '" aria-label="跳至頁面"></div><div class="comicActions">' +
    btn("prev", "chevron-left", "上一章") +
    btn("toc", "list", "目錄") +
    (a.kr
      ? btn("markPage", "bookmark", "書籤")
      : a.bili || a.needsNotice
        ? btn("original", "external-link", "原站")
        : btn("chooseType", "book-open", "類型")) +
    btn("fit", "move-horizontal", "寬度") +
    btn("full", "maximize", "切換全螢幕") +
    btn("next", "chevron-right", "下一章") +
    "</div>";
  const stats = (a.paintStats = {
    ads: 0,
    pages: new Map(),
    decoded: new Map(),
    blockers: new Map(),
    promo: false,
  });
  const pin = t.pin;
  delete t.pin;
  const resume =
    a.kr && pin?.chapter === a.kr.chapter && pin.page < a.panels.length
      ? { page: pin.page }
      : db.progress[url()] || (a.kr ? { page: a.kr.number - 1 } : null);

  strip = a.kr
    ? continuous(main, a, resume, controller.signal, {
        activate(volume) {
          t.stack[t.i] = volume.url;
          t.page = volume;
          t.raw = { url: volume.url };
          t.toc = volume.chapters;
          $(".comicTitle span").textContent = volume.title;
          $("#jump").max = volume.panels.length;
          chrome();
        },
        sync: syncStrip,
        notice: toast,
        coverage(volume) {
          if (t.page === volume && dialog.open && $(".coverage")) {
            $(".coverage").outerHTML = chapterStatus(volume);
            if ($("#savedCount"))
              $("#savedCount").textContent = storedText(volume);
          }
        },
      })
    : mountStrip(
        main,
        a.panels,
        a.local ? null : resume,
        controller.signal,
        (n) => (t.fail = n),
        a.paint ? a.url : null,
        () => {
          if (t.i > 0) t.i--;
          else t.stack[0] = "";
          openPage();
        },
        () => {
          if (a.bili || a.needsNotice) {
            a.acknowledged = true;
            remember(url(), a.title, true, t.type);
            syncStrip();
          }
        },
        {
          initial: a.bili,

          format: () => pageFormat(db.pageCodec, navigator.connection),
          onDecoded(index, blob, local) {
            if (!a.bili && !a.kr) return;
            const name = local
              ? "本機圖片"
              : {
                  "image/webp": "WebP",
                  "image/jpeg": "JPEG",
                  "image/png": "PNG",
                }[blob.type] || "圖片";
            stats.decoded.set(index, { name, bytes: blob.size });
            if (local) {
              stats.pages.delete(index);
              stats.blockers.delete(index);
            }
            if (dialog.open && $(".coverage"))
              $(".coverage").outerHTML = chapterStatus(a);
          },
          onDisplayed: a.bili || a.kr ? syncStrip : undefined,
          smart: db.smart !== false,
          report({ layer, index, ads, promo, blocker, continuity }) {
            if (continuity) stats.continuity = continuity;
            if (promo) stats.promo = true;
            if (Number.isInteger(index)) {
              if (blockerName(blocker)) stats.blockers.set(index, blocker);
              else stats.blockers.delete(index);
            }
            if (ads !== null) stats.ads = ads;
            if (
              [
                "transparent",
                "unfinished",
                "blank",
                "settled",
                "clear",
                "position",
                "prompt",
                "overlay",
              ].includes(layer)
            )
              stats.pages.set(index, layer);
          },
        },
      );
  mountPageKeys();
  $("#jump").oninput = (e) => {
    strip.jump(+e.target.value - 1);
    syncStrip();
  };
  chrome();
  progress.value = 4;
  rendering = false;
  syncStrip();
  if (a.mg && a.panels.length === 1 && !a.local)
    toast("僅辨識到一張圖。互動翻頁請開啟原站。");
  else if (a.needsNotice) toast("正在啟動原站繪圖，請稍候…");
  else if (a.kr && !localStorage.getItem("krTip")) {
    toast("點圖下一頁 · 右側 ‹ › 翻頁 · ⋯ 工具列");
    localStorage.setItem("krTip", "1");
  } else if (!localStorage.getItem("readerTip")) {
    toast("點圖下一頁 · 右側 ‹ › 翻頁 · ⋯ 工具列");
    localStorage.setItem("readerTip", "1");
  }
}
function syncStrip() {
  const pos = strip.current();
  $("#number").textContent = pos.page + 1 + " / " + strip.count;
  $("#jump").value = pos.page + 1;
  if (t.page.kr) {
    const marked = db.contents?.[t.page.kr.book]?.some(
      (m) => m.url === url() && m.page === pos.page,
    );
    const button = footer.querySelector("[data-act=markPage]");
    button.classList.toggle("marked", !!marked);
    button.setAttribute("aria-pressed", String(!!marked));
  }
  if (
    t.page.local ||
    ((t.page.bili || t.page.kr) && !strip.displayed(pos.page)) ||
    ((t.page.bili || t.page.needsNotice) && !t.page.acknowledged)
  )
    return;
  db.progress[url()] = pos;
  if (t.page.kr && db.history[0]?.url !== url())
    remember(url(), t.page.title, true);
  clearTimeout(progressTimer);
  progressTimer = setTimeout(save, 150);
}
window.addEventListener("pagehide", save);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) save();
});
function changeChapter(k) {
  const a = t.page;
  if (!a) return;
  if (a.directoryReady) {
    toast("正在讀取章節目錄…");
    const signal = controller.signal;
    a.directoryReady.then(() => {
      if (!signal.aborted && t.page === a) changeChapter(k);
    });
    return;
  }
  let u = a[k];
  if (!u && t.toc.length) {
    let at = t.toc.findIndex((x) => x.url === url());
    if (at < 0) at = t.toc.findIndex((x) => x.url === a.url);
    if (at >= 0) u = t.toc[at + (k === "next" ? 1 : -1)]?.url;
    else if (k === "next" && t.anchors?.length) u = t.anchors[0].url;
  }
  if (!u || u === url()) {
    toast("找不到" + (k === "next" ? "下一章" : "上一章") + "，請查看目錄");
    document.body.classList.remove("hide");
    return;
  }
  if (a.kr && strip?.jumpChapter(u, db.progress[u]?.page || 0)) return;
  follow(u);
}
function tocHtml() {
  let links = [...t.toc];
  if (isReading() && !links.some((l) => l.url === url())) {
    links = [
      { url: t.page.prev, label: "上一章" },
      { url: url(), label: t.page.title },
      { url: t.page.next, label: "下一章" },
      ...links,
    ];
  }
  const seen = new Set();
  return (
    '<div class="chapterList">' +
    links
      .filter((l) => l.url && !seen.has(l.url) && seen.add(l.url))
      .map((l) => {
        const active =
          l.url === url() || (!new URL(url()).hash && l.url === t.page.url);
        const pos = db.progress[l.url];
        const status = active
          ? "目前"
          : db.history.some((x) => x.url === l.url)
            ? "讀過"
            : "";
        return (
          '<a class="' +
          (active ? "active" : "") +
          '" href="' +
          esc(l.url) +
          '"><span>' +
          esc(l.label) +
          "</span><small>" +
          status +
          (Number.isInteger(pos?.page)
            ? " · 第 " + (pos.page + 1) + " 頁"
            : "") +
          "</small></a>"
        );
      })
      .join("") +
    "</div>"
  );
}
async function showToc() {
  const a = t.page,
    signal = controller.signal;
  if (a.kr && strip)
    return krContents({
      a,
      strip,
      popup,
      esc,
      signal,
      storeDirectory(items) {
        if (!signal.aborted) {
          t.krDirectory = { book: a.kr.book, items };
          putDirectory(a.kr.book, items).catch(() => toast("無法儲存離線目錄"));
        }
      },
      jump(chapter, page) {
        dialog.close();
        if (strip.jumpChapter(chapter, page ?? db.progress[chapter]?.page ?? 0))
          return;
        if (chapter === a.kr.chapter) {
          strip.jump(page);
          syncStrip();
        } else {
          if (Number.isInteger(page)) t.pin = { chapter, page };
          go(chapter);
        }
      },
    });
  const dir = a.local ? null : a.directory;
  popup(
    "章節目錄",
    '<div id="tocMore"></div><div id="tocItems">' +
      tocHtml() +
      "</div>" +
      (a.bili
        ? btn("biliDir", "external-link", "開啟原站完整目錄")
        : btn("rules", "sliders-horizontal", "設定章節列表")),
  );
  const more = $("#tocMore");
  if (a.bili) {
    if (a.directoryReady) {
      more.textContent = "正在載入章節目錄…";
      await a.directoryReady;
      if (signal.aborted || !more.isConnected) return;
      $("#tocItems").innerHTML = tocHtml();
    }
    more.textContent = a.chapters.length
      ? "這裡只列出原站提供連結的章節。"
      : "暫時無法取得章節連結，請開啟原站完整目錄。";
    return;
  }
  if (!dir || dir === a.url || t.loadedDirectory === a) {
    if (isReading() && !t.toc.length)
      more.textContent = "此頁沒有完整目錄，僅顯示已知章節。";
    return;
  }
  more.textContent = "正在讀取目錄…";
  try {
    const dirRaw = await load(dir, false, signal);
    if (signal.aborted || !more.isConnected) return;
    const data = parse(
      dirRaw,
      db.rules[new URL(dirRaw.url).hostname],
      db.ads !== false,
    );
    if (a.mg && shelf(data.url)?.book !== shelf(a.url)?.book)
      throw Error("目錄不屬於本作品");
    if (!data.chapters.length) throw Error("未辨識到章節連結");
    t.toc = data.chapters;
    t.loadedDirectory = a;
    more.textContent = data.chapters.length + " 個章節";
    $("#tocItems").innerHTML = tocHtml();
    $(".chapterList .active")?.scrollIntoView({ block: "center" });
  } catch (e) {
    if (!signal.aborted)
      more.innerHTML =
        esc(e.message) + ' · <a href="' + esc(dir) + '">查看原目錄</a>';
  }
}
async function fullscreen() {
  comicAttempted=true;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else
      await document.documentElement.requestFullscreen({
        navigationUI: "hide",
      });
    document.body.classList.add("hide");
  } catch {
    toast("此瀏覽器不支援全螢幕，請使用主畫面捷徑");
  }
}
let pressed14="";
 function handleReaderKey(e){
  if (
    !isReading() ||
    document.querySelector("dialog[open]") ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.closest?.("input,textarea,select,[contenteditable]")
  )
    return;
  const map = { ArrowLeft: "prev", ArrowRight: "next" };if(strip)Object.assign(map,{PageUp:"prev",PageDown:"next"});
  if (db.volume !== false)
    Object.assign(map, {
      AudioVolumeUp: "prev",
      VolumeUp: "prev",
      AudioVolumeDown: "next",
      VolumeDown: "next",
      24: "prev",
      25: "next",
      175: "prev",
      174: "next",
    });
  const dir = map[e.key] || map[e.code] || map[e.keyCode];
  if (dir) {
    e.preventDefault();
    if(e.type==="keyup"){
      const held=pressed14;pressed14="";
      if(held===dir||e.key.startsWith("Arrow")||e.key.startsWith("Page"))return;
    }else pressed14=dir;
    if (!e.repeat) strip ? turnPage(dir) : changeChapter(dir);
  }
}
document.addEventListener("keydown",handleReaderKey);
document.addEventListener("keyup",handleReaderKey);
window.addEventListener("blur",()=>pressed14="");
address.onfocus = () => address.select();
apply();
// These shortcuts only open the two specified public chapters. Arbitrary
// addresses still require the reader to press Go.
const paramsAtLaunch = new URLSearchParams(location.search);
const entry = ["comics","bookmarks","offline"].find(k=>paramsAtLaunch.has(k)) || location.search.slice(1);
if (
  !location.hash.startsWith("#address=") &&
  (["comics", "bookmarks", "offline"].includes(entry) ||
    (!navigator.onLine && (!entry || entry === "launch=pwa")))
) {
  t.library = ["comics", "bookmarks", "offline"].includes(entry)
    ? entry
    : "offline";
  openPage();
} else if (
  entry === "launch=pwa" &&
  isKr(db.history.find((x) => x.reading)?.url) &&
  !location.hash
) {
  t.library = "comics";
  openPage();
 } else if(paramsAtLaunch.has("pixnoy")){pixLaunch27()} else if(paramsAtLaunch.has("collections")){history.replaceState(history.state,"",location.pathname);go(albumHome)} else if(paramsAtLaunch.get("setup")==="v2ph"){go(albumHome);setupV2ph32()} else if(["bingfong","collect"].includes(paramsAtLaunch.get("setup"))){go(albumHome);setupCollector()} else if(paramsAtLaunch.has("receive22")){receive22()} else if(paramsAtLaunch.has("receive19")){receiveBf()} else if(paramsAtLaunch.has("scribd")){history.replaceState(history.state,"",location.pathname);go(navigator.onLine?scLaunch24(paramsAtLaunch.get("scribd")):albumHome)} else if (location.search === "?read=kr" && !location.hash) {
  history.replaceState(history.state, "", location.pathname);
  go(krKingdom);
} else if (location.search === "?read=kingdom" && !location.hash) {
  history.replaceState(history.state, "", location.pathname);
  go(kingdom);
} else {
  openPage();
  prefill();
}
// A fragment only fills the field. No remote request until the reader submits.
function prefill() {
  if (location.hash.startsWith("#address=")) {
    const value = new URLSearchParams(location.hash.slice(1)).get("address");
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
    if (value && value.length < 2000 && resolve(value)) {
      $("#hero input").value = value;
      address.value = value;
    }
  }
}
if (location.search === "?accounts=1") {
  history.replaceState(history.state, "", location.pathname);
  action("accounts");
} else if (new URLSearchParams(location.search).get("install") === "1") {
  history.replaceState(history.state, "", location.pathname);
  install(popup, true);
} else if (
  ["books", "bikini", "fashion"].includes(
    new URLSearchParams(location.search).get("explore"),
  )
) {
  const searchAtLaunch = location.search;
  const bikini =
    new URLSearchParams(location.search).get("explore") === "bikini";
  const keyword =
    new URLSearchParams(location.hash.slice(1)).get("keyword") || "";
  history.replaceState(history.state, "", location.pathname);
  explore(
    new URLSearchParams(searchAtLaunch).get("explore") === "fashion"
      ? "fashion"
      : "catalog",
    {
      bikini,
      source: new URLSearchParams(searchAtLaunch).get("source"),
      keyword: keyword.slice(0, 80),
    },
  );
}

window.privateLaunch?.ready?.();
