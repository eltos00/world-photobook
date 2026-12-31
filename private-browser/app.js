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
async function saveSet(title,source,items,notify){
 if(!items.length)throw Error('這篇沒有可收錄的圖片。');
 notify(0,items.length);
 const cache=await readyPictures();
 const key=crypto.randomUUID(),pages=new Array(items.length).fill(false);
 let cursor=0,done=0;
 const write=()=>localStorage.setItem(albumPrefix+key,JSON.stringify({title,key,source,pages,time:Date.now()}));
 async function worker(){
  while(cursor<items.length){
   const n=cursor++,item=items[n],path=storedPath(key,n);
   try{
    if(!isBfPicture(item)&&!item.startsWith('blob:'+location.origin+'/'))throw Error();
    const response=await fetch(item,{mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(25000)});
    if(!response.ok&&response.type!=='opaque')throw Error();
    await cache.put(path,response);
    // A cross-origin opaque response can be an error page. Decode the saved copy.
    const check=new Image();
    check.src=path;
    await check.decode();
    if(check.naturalWidth<16||check.naturalHeight<16)throw Error();
    pages[n]=true;
    check.removeAttribute('src');
   }catch(e){console.warn('picture save',e.name,e.message);await cache.delete(path).catch(()=>{})}
   notify(++done,items.length);
  }
 }
 await Promise.all([worker(),worker()]);
 const saved=pages.filter(Boolean).length;
 if(!saved)throw Error('未能儲存圖片，請檢查網路、儲存空間或原站權限。');
 try{write()}catch{await discardSet(key,cache);throw Error('裝置可用空間不足。')}
 return {key,saved,total:items.length};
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
   label.textContent='儲存中';
   const result=await saveSet(title,source,items,(n,total)=>label.textContent=n?n+'/'+total:'準備中');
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
 if(a){
  panel.className='paper bfForum';
  panel.innerHTML='<div class="bfTools"><button class="savedBack">‹ 我的收錄</button><button class="savedFull">全螢幕</button></div><h2>'+esc(a.title)+'</h2><p>本機收錄 '+a.pages.filter(Boolean).length+' / '+a.pages.length+' 張</p>';
  panel.querySelector('.savedBack').onclick=()=>go(albumHome);
  const full=panel.querySelector('.savedFull');
  edgeReader(panel,full);
  a.pages.forEach((ok,n)=>{
   const missing=()=>{const text=document.createElement('div');text.className='missing19';text.textContent='第 '+(n+1)+' 張未儲存';return text};
   if(!ok){panel.append(missing());return}
   const img=document.createElement('img');
   img.loading=n?'lazy':'eager';img.alt='第 '+(n+1)+' 張';img.src=storedPath(a.key,n);
   img.onerror=()=>img.replaceWith(missing());panel.append(img);
  });
  if(navigator.userActivation?.isActive)full.click();
  return true;
 }
 panel.className='saved19';
 panel.innerHTML='<div class="scHeading">'+icon('images')+'<h1>我的收錄</h1></div><p>儲存在此瀏覽器。清除網站資料也會移除圖片。</p><button class="tool19">設定冰楓原站收錄工具</button>';
 panel.querySelector('.tool19').onclick=bookmarkHelp;
 if(!sets.length)panel.insertAdjacentHTML('beforeend','<p>進入冰楓圖文，點右側「收錄」就能保存整篇附圖。</p>'+btn('bfList','images','前往冰楓論壇'));
 for(const album of sets){
  const row=document.createElement('div');
  row.className='album19';
  row.innerHTML='<button><img alt="" loading="lazy"><span>'+esc(album.title)+'<small>'+album.pages.filter(Boolean).length+' / '+album.pages.length+' 張 · '+new Date(album.time).toLocaleDateString('zh-TW')+'</small></span></button><button aria-label="刪除收錄">'+icon('trash-2')+'</button>';
  const img=row.querySelector('img');
  img.src=storedPath(album.key,album.pages.indexOf(true));img.onerror=()=>img.hidden=true;
  row.firstChild.onclick=()=>go(albumHome+'/'+album.key);
  row.lastChild.onclick=async()=>{
   if(!confirm('確定刪除「'+album.title+'」的本機圖片？'))return;
   try{await discardSet(album.key,await caches.open(albumCache));if(panel.isConnected)albumPage(value)}
   catch{toast('無法刪除，請再試一次')}
  };
  panel.append(row);
 }
 icons();return true;
}
// This standalone function runs only when the user opens the saved bookmark on Bingfong.
function collectBfHere(destination){
 if(location.origin!=='https://bingfong.com'){alert('請在冰楓文章內啟動這個書籤。');return}
 const old=document.getElementById('pb-collect-here');
 if(old)old.remove();
 const b=document.createElement('button');
 b.type='button';b.id='pb-collect-here';b.textContent='收錄';
 b.style.cssText='position:fixed;right:8px;top:42%;z-index:2147483647;border:0;border-radius:24px;padding:13px;background:#534bd9;color:white;font:600 15px sans-serif;box-shadow:0 3px 14px #1114';
 b.onclick=()=>{
  const urls=new Set();
  const post=document.querySelectorAll('[id^=postmessage_] img,.postmessage img,.t_f img');
  for(const img of post){
   if(!img.getClientRects().length||getComputedStyle(img).visibility!=='visible')continue;
   for(const attr of ['zoomfile','file','id','src']){
    const raw=img.getAttribute(attr);
    if(!raw)continue;
    let u;
    try{u=new URL(raw,location.href)}catch{continue}
    if(/^https:\/\/(?:bingfong\.com\/data\/attachment\/forum|img\.bingfong\.com\/bingfeng\/forum)\/(?:[\w-]+\/)+[\w-]+(?:\.[\w-]+)*\.(?:jpe?g|png|webp|gif)$/i.test(u.href)){urls.add(u.href);break}
   }
  }
  if(!urls.size){alert('目前沒有可收錄的冰楓附圖，請先打開圖片再試。');return}
  const tab=window.open(destination,'_blank');
  if(!tab){alert('無法返回 Private Browser，請允許本次開啟分頁。');return}
  const origin=new URL(destination).origin;
  const receive=e=>{
   if(e.source!==tab||e.origin!==origin||e.data!=='pb-receive-19')return;
   removeEventListener('message',receive);
   tab.postMessage({type:'pb-pics-19',title:document.querySelector('#thread_subject,h1')?.textContent||document.title,urls:[...urls]},origin);
   b.textContent='已送出';
  };
  addEventListener('message',receive);
  setTimeout(()=>removeEventListener('message',receive),60000);
 };
 document.body.append(b);
}
function bookmarkHelp(){
 const dest=new URL('./?receive19=1&recover=20',location.href).href;
 const code='javascript:'+encodeURIComponent('('+collectBfHere.toString()+')('+JSON.stringify(dest)+');void 0');
 popup('冰楓原站收錄工具','<div class="how19"><p>首次使用時，將下方工具加入瀏覽器書籤。</p><ol><li>複製書籤網址，在手機瀏覽器新增或編輯書籤，名稱填「冰楓收錄」，網址貼上剛才的內容。電腦也能拖曳下方連結到書籤列。</li><li>打開冰楓原站文章，從網址列輸入「冰楓收錄」，點選儲存的書籤。</li><li>按右側「收錄」，等待 Private Browser 顯示儲存結果。</li></ol><p>工具只傳送目前頁面可見文章中的冰楓附圖網址與標題。若瀏覽器停用書籤程式，請在站內直接收錄或開啟本機圖片。</p><button class="primary">複製書籤網址</button><a draggable="true">冰楓收錄</a><textarea readonly hidden aria-label="書籤網址"></textarea></div>');
 const box=section.querySelector('.how19'),a=box.querySelector('a');
 a.href=code;a.onclick=e=>{e.stopPropagation();e.preventDefault()};
 box.querySelector('button').onclick=async e=>{
  const el=e.currentTarget;
  try{await navigator.clipboard.writeText(code);el.textContent='已複製書籤網址'}
  catch{const field=box.querySelector('textarea');field.hidden=false;field.value=code;field.select();el.textContent='請長按複製下方網址'}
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
 const timeout=setTimeout(()=>{note.textContent='未收到圖片清單，請從冰楓原站重新啟動收錄工具。';window.removeEventListener('message',listen)},18000);
 async function listen(e){
  if(e.source!==sender||!sender||e.origin!==origin||e.data?.type!=='pb-pics-19')return;
  clearTimeout(timeout);window.removeEventListener('message',listen);
  window.opener=null;
  const links=e.data.urls;
  if(!Array.isArray(links)||!links.length||links.length>1500||!links.every(isBfPicture)){note.textContent='無法辨識冰楓圖片。';return}
  const title=String(e.data.title||'冰楓收錄').trim().slice(0,160);
  try{
   const result=await saveSet(title,origin,[...new Set(links)],(n,total)=>note.textContent='已處理 '+n+' / '+total+' 張');
   if(panel.isConnected)go(albumHome+'/'+result.key);
  }catch(e){note.textContent=e.message}
 }
 if(sender){
  window.addEventListener('message',listen,{signal});
  sender.postMessage('pb-receive-19',origin);
 }
}

const scribdDocs=[["771045694","Claiming Your Trust Credits Guide",0,"Claim-Your-Credits-Kyia-s-Guide-v2","1-f","53ce96a1c7/1794107944"],["517809694","Acknowledgement Receipt Template",0,"Acknowledgement-Receipt","2-f","6189ea061c/1794989246"],["915496021","How to Invest $50 to $5,000 Guide",0,"How-to-Invest-50-5000-Nancy-Dunnan","1-f","2735e491bc/1785365187"],["463211398","Birth Certificate Bond Redemption Process",0,"TDA-Birth-Certificate-bond-instructions","2-f","717cb50557/1797971517"],["705543238","The Only Technical Analysis Book You Will Ever Need",0,"The-Only-Technical-Analysis-Book-You-Will-Ever-Need","1-f","3cf3d5a75a/1798679781"],["422027810","Auto Insurance Identification Card Template",0,"auto-insurance-card-template-pdf","2-f","7840be9871/1787068067"],["670624867","Life Insurance Exam Q&A Guide PDF",0,"Life-Insurance-Exam-Questions-and-Answers-PDF","2-f","6fd4b1c53a/1776814221"],["632080067","SIE QuickSheet, 2E PDF (Secured)",0,"SIE-QuickSheet-2E-PDF-Secured","1-f","71bbbe4dd0/1785239657"],["630802108","Birth Certificate Bonds Explained",0,"Take-Back-Your-Strawman-YOUR-BIRTH-CERTIFICATE-BOND-IS-WORTH-BILLIONS-United-Truth-Seekers","1-f","60300b6ac8/1797775816"],["701306757","Stamp Duty Regulations of 1863",0,"PATH2FRDM-UPU-TREATY-U-S-Stamp-Duties-1863","1-f","2e7f4f7ffa/1776814083"],["462173133","The Options Playbook - Brian Overby PDF",0,"The-Options-Playbook-Brian-Overby-pdf","2-f","bac65427aa/1795434335"],["394177421","1099-A and 1099-OID Filing Guide",0,"how-to-File-1096-1099a-1099oid-to-Pay-Utility-Bills","1-f","4cd6db67d6/1771459898"],["650479230","Guide to Securing US Loans Online",0,"How-To-Get-US-Loans","2-f","e51733716d/1785546689"],["634376486","Accounting Ebook Chapter 7 - Answers",0,"Accounting-Ebook-Chapter-7-Answers","1-f","0e52085b60/1710551109"],["742742883","Investment Funds in Canada Course Guide",0,"IFC-TXT-2021-12-EN-V01","1-f","daf620045e/1787328871"],["880648235","MSCS 2025 Legislative Report Overview",0,"2025-Legislative-Report-June-2025","2-f","165239fde8/1750873382"],["674384176","Non VBV BINs List for 2025",0,"Non-VbV-Bins","2-f","5c819c61cc/1785100046"],["1026415073","IRS Disaster Relief News Release",0,"IRS-Disaster-Relief-News-Release","1-f","c7adb2995b/1780071160"],["889109175","Krafton Lawsuit Over Subnautica 2 Delay",0,"Fortis-Advisors-v-Krafton-via-Aftermath","2-f","d5248fbad2/1768839614"],["926676556","Fund Balance Concerns in FCPS",0,"Exchange-between-Williams-and-Jackson","1-f","8f040e6e4e/1759353119"],["701875560","Circular Flow and GDP Overview",0,"Answer-Key-Macro-Topic-2-1-The-Circular-Flow-and-GDP-pdf-docx-1","1-f","a3ede5a5d2/1742774748"],["678697610","Yahoo Bitcoin Investment Latest Format PDF Bitcoin Spamming",0,"Yahoo-Bitcoin-Investment-Latest-Format-PDF-Bitcoin-Spamming","1-f","39581a393c/1795950675"],["936489839","IRS: A Private Foreign Financial Entity",0,"Historical-Origins-of-the-IRS","2-f","78a560b5d4/1774287997"],["814138566","AP Macroeconomics Unit 3 Test Review",0,"Unit-3-practice-test","1-f","c64ad49517/1774153567"],["375693228","IFR Magazine March 31 2018",0,"IFR-Magazine-March-31-2018","1-f","0b349dd325/1523022663"],["489340923","Trial Balance and Final Accounts Preparation",0,"The-following-trial-balance-have-been-taken-out-from-the-books-of-XYZ-as-on-31st-December","1-f","c435860e63/1710555390"],["902905087","Starbucks Partner Handbook 2025",0,"STAR002-Employee-Handbook-1-1","1-f","4d2d2af138/1773040191"],["961460832","Unit 3 Progress Check FRQ PDF",0,"Unit-3-Progress-Check-FRQ-pdf","2-f","a3d5e4638a/1764944669"],["597381122","AP Macro Unit 4 MCQ Practice Test",0,"AP-Macro-Unit-4-Multiple-Choice-Questions","1-f","1351cbee33/1793819931"],["140920727","Advanced Vocabulary Word List",1,"1500-Vocabulary-Words","1-f","b7e72b797b/1798688547"],["351637479","Mega.nz Links Collection",1,"Link-Importante","1-f","50a07b15f2/1794535114"],["511362460","Common Interview Questions & Answers PDF",1,"Most-common-interview-questions-and-answers","2-f","5ac103705f/1786132978"],["427048608","AT&T Phone Diagnostic and USSD Codes",1,"282878654-Phone-Codes","2-f","cc131f9780/1797087526"],["873785677","LaFargeville Central School Class of 2025 Leaders",1,"LaFargeville-Central-School-2025-Class-Leaders","1-f","0665f31b59/1794281287"],["974505187","Leadership Theory and Practice PDF Download",1,"Leadership-Theory-and-Practice-10th-Edition-PDF","1-f","81c5a168a6/1796195037"],["928926644","Lawsuit Against Arbors at Sylvania",1,"Arbors-and-Sylvania-Official-Complaint","2-f","33b79530af/1759765855"],["905274537","Introduction to Kinesiology, 6th Edition",1,"Introduction-to-Kinesiology-Studying-Physical-Activity-6th-Edition-Knudson-PDF","2-f","6e5bd499e7/1790002288"],["559085696","365 Days With Self-Discipline - 365 Life-Altering Thoughts On Self-Control, Mental Resilience, and Success (PDFDrive)",1,"365-Days-With-Self-Discipline-365-Life-Altering-Thoughts-on-Self-Control-Mental-Resilience-And-Success-PDFDrive","2-f","af8e033347/1797925662"],["677512842","MBA Candidates with Diverse Expertise",1,"Resume-Template-Darden-Class-2001","1-f","9929f88c56/1795699163"],["360048526","ISCO-08 Job Title Classifications",1,"ISCO-08-Index-of-occupational-titles","1-f","4f43cba289/1793798416"],["857711292","Class of 2025 Leaders Announced",1,"Sackets-Harbor-Central-School-2025-Class-Leaders-Announced","2-f","331c87cf68/1746471685"],["787240125","Amazon Interview Question Bank PDF",1,"e7f116d8a600f0a05faa1941f1ff98e17ca2cb61bc50e5710483fd7fda2bbdd0","1-f","6e1ad0fce7/1797438206"],["621576814","Amazon Interview Question Bank Guide",1,"Consolidated-AIQB-Reference-Guide-GLO-En","2-f","8f224144b7/1788462138"],["974702648","Leadership Concepts & Practice PDF",1,"Introduction-to-Leadership-Concepts-and-Practice-6th-Edition-PDF","2-f","eceb6325b3/1789152945"],["869358874","Copenhagen Central School Class of 2025 Leaders",1,"Copenhagen-Central-announces-Class-of-2025-leaders","1-f","0a083c1d8e/1748685235"],["872209683","2025 Valedictorian and Salutatorian Announced",1,"Indian-River-Central-announces-Class-of-2025-leaders","2-f","f49cc8bd4b/1749128057"],["865622088","Carthage Class of 2025 Academic Leaders",1,"Carthage-High-School-Class-of-2025-leaders","1-f","3d9e5c7ea9/1797261032"],["815719728","The Let Them Theory by Mel Robbins",1,"Article-143690-2025-01-10","2-f","d07d4798e8/1785600831"],["61871341","50 Fruits of Pride by Brent Detwiler",1,"50-Fruits-of-Pride","2-f","26a7bc6f62/1786993714"],["307745929","Fourth of July Trivia Questions & Answers",1,"Fourth-of-July-Trivia-Questions","2-f","c66c3c81a7/1460333580"],["707386478","Period 8 EXAM PDF",1,"Period-8-EXAM-pdf","1-f","00bb31ecbb/1776998706"],["870780678","Let Them Theory: Take Back Your Power",1,"4","2-f","d0243c74b0/1794281238"],["928663667","Esquire's 100 Rules for Men",1,"html2pdf-1755192631","2-f","665149658c/1798688681"],["909788278","Amazon Assessment Test Guide",1,"Amazon-Assessment-Test-Questions-and-Answers","2-f","85613ab5fd/1777304796"],["76284312","Top 20 Interview Questions & Answers",1,"Top-20-Common-Interview-Questions-and-Answers","2-f","7cbd28d1f5/1796090943"],["1045311912","Copenhagen Central School Class of 2026 Class Leaders",1,"Copenhagen-Central-School-Class-of-2026-Class-Leaders","1-f","ef699b87ae/1780258011"],["940147227","Manifesting Wealth and Success Codes",1,"Grabovoi-Codes","2-f","eda998b8a4/1787894707"],["790330453","The Crossover by Kwame Alexander",2,"The-Crossover-By-Kwame-Alexander","2-f","3bcad74740/1793665638"],["753862013","ACLS Pretest Answers and Explanations",2,"ACLS-Pretest-Answers-2024","2-f","614be60e9e/1788374625"],["704811944","Secret Language of Relationships Guide",2,"The-Secret-Language-of-Relationships","1-f","2e31f492dc/1795331145"],["738574328","Mastering People Reading Skills",2,"Read-People-Like-a-Book-by-Patrick-King-edited-Copy","1-f","3d105d851f/1797963256"],["735112323","Canadian Lifesaving Manual 9780920326466",2,"Canadian-Lifesaving-Manual-9780920326466","2-f","3173e0ba6d/1778696259"],["464732572","ACLS Exam Version A",2,"ACLS-Exam-Version-A-docx","1-f","d0f43b301c/1798434267"],["872558161","Taylor's Classical Mechanics Overview",2,"Classical-Mechanics-John-Taylor","1-f","cc1d248b35/1798137745"],["900282784","ACLS Exam A 2025: Key Questions & Answers",2,"ACLS-Exam-a-2025-Question-With-Proven-Answers","1-f","6a11db4cc7/1784887612"],["576956701","Kepler's Laws of Orbital Motion Answer Key",2,"Orbital-Motion-Kepler-s-Laws","2-f","001dbf5875/1767368911"],["666229490","ACLS Precourse Self-Assessment Answers",2,"AHA-ACLS-Precourse-Self-Assessment-Answers-2023","1-f","dc14a28220/1785933903"],["867491336","NCLEX Exam Study Notes 2025-2026",2,"Nclex-Study-Notes-2025-2026","1-f","7d042366c7/1798405769"],["752840501","AP Biology Unit 2 Quiz: MCQ Practice",2,"AP-BIO-Unit-2-Quiz","2-f","4c0d73624e/1788916346"],["40918080","Uveit Foster",2,"Uveit-Foster","1-f","6a0cc2311a/1798221104"],["372346190","Dr. Paul Thomas Vaccine Schedule",2,"Vaccine-Friendly-plan","1-f","caa611c2a5/1725479809"],["54282490","Alexander Crain: A Case of Filial Violence",2,"Alexander-Crain","2-f","dc98bde6df/1553530502"],["898158968","Grade 11 Life and Career Skills Module",2,"Life-and-Career-Skills-1stq-Reviewer-Grade-11","1-f","92b6d97b5c/1790756639"],["177931383","Pokémon Locations in Sacred Gold & Storm Silver",2,"Pokemon-Locations","2-f","16352058d7/1798137777"],["648467959","ACLS Pre Test Rhythm and Pharmacology Answers",2,"ACLS-Pre-Test-Answers","1-f","7fc81c8cce/1781866072"],["901658223","ACLS 2025 Exam Answer Key",2,"AHA-ACLS-Post-Test-Answer-Key-2025","2-f","c4de74a1ea/1794254721"],["943036586","Anomalous Coffee Machine Word List",2,"Anomalous-Coffee-Machine-Transformations-Keywords","1-f","2cb7215a25/1795199458"],["934126085","Preliminary Report: N218VB Crash",2,"Macon-County-Plane-Crash-Prelim-Report","1-f","683a8d161c/1760659152"],["1042329194","Lab Report",2,"Lab-Report","2-f","f0864d114c/1779513362"],["630036586","Cell Division Gizmo Exploration Guide",2,"Untitled","2-f","306cca870d/1774380977"],["855556450","AP Biology Unit 7 MCQ and FRQs",2,"AP-BIO-UNIT-7-Q-A","2-f","cc98a5689e/1779362085"],["361635911","Ledak 388 Login and References",2,"DAFTAR-PUSTAKA","1-f","6d60b90801/1798706855"],["875674138","NANDA Nursing Diagnoses 2024-2026",2,"Nanda-Nursing-Diagnoses-250318-182926","2-f","34c718817e/1796297504"],["946295524","Vetmedin Dosage Chart for Dogs",2,"Vetmedin-Chewables-Dosing-Chart-Detailer","2-f","16e1867b79/1762763472"],["369693187","Byford Dolphin Incident Autopsy Report",2,"Autposy-Report-Yeah","2-f","3e0695efa2/1794242750"],["856846831","Overview of Microbial Groups in Microbiology",2,"Microbiology-Groups-and-Classifications","1-f","d4e5861d33/1746282290"],["481663984","Jim Stoppani Shortcut To Size PDF",3,"141023899-Jim-Stoppani-Shortcut-to-Size-pdf","2-f","c8d1472512/1791650355"],["705826188","Livingood, Blake - Livingood Daily Your 21-Day Guide To Experience Real Health",3,"Livingood-Blake-Livingood-Daily-Your-21-Day-Guide-to-Experience-Real-Health","1-f","2f6f43bc5c/1782139334"],["818158643","Natural Healing Handbook",3,"Natural-Healing-Handbook","2-f","8d5490fed0/1798061396"],["798865743","21-Day Anti-Inflammatory Meal Plan",3,"21-Day-Anti-Inflammatory-Diet-Meal-Plan-PDF","2-f","715cadc3bc/1778580402"],["456892659","Project Blue Beam: Conspiracy Overview",3,"Blue-Beam-Project","1-f","7abc531c7b/1781296271"],["692129259","Kris Gethins 12 Week Muscle Builder Ebook",3,"Kris-Gethins-12-Week-Muscle-Builder-eBook","2-f","c721fc5c34/1790276070"],["393961886","Jim Stoppani's 6-Week Shred Plan",3,"shortcut-to-shred-e-book-revised-9-9-2015-pdf","1-f","8fbdccfa37/1798137913"],["321311753","Book of Enoch PDF Download Guide",3,"AllBooksOfEnoch-pdf","1-f","d579595202/1796375340"],["820812891","Parasite Detox Protocol Guide",3,"PARASITES-ARE-DEMONS-FULL-PARASITE-CLEANSE-3","2-f","8effdc8545/1786802227"],["670179037","The Hold Me Tight Workbook - Dr. Sue Johnson",3,"The-Hold-Me-Tight-Workbook-Dr-Sue-Johnson","2-f","b46b486ad6/1787896460"],["857630350","Jacob McLay's Bible Health Insights",3,"Bible-Health-Book-v10","1-f","b6f75dda81/1779739268"],["328670826","Submissive Training and Conditioning Guide",3,"Submissive-Training-and-Development-2014","2-f","7cbf334e31/1797903102"],["629046681","Food Handlers Final Exam Answers Guide",3,"360-Training-Food-Handlers-Final-Exam-Answers-PDF-Latest-PDFDownloadables","1-f","4fabf68ed7/1796943155"],["586881551","Atomic Habits Workbook & Journal Guide",3,"Workbook","2-f","3a0fa62ada/1798710478"],["145736026","A Critique of Low-Carbohydrate Ketogenic - Ok - Ok PDF",3,"A-critique-of-Low-Carbohydrate-Ketogenic-Ok-Ok-pdf","1-f","fe1a8514a2/1789026956"],["739939970","Understanding the Destiny Matrix Chart",3,"Destiny-Matrix-Meaning","2-f","74c6654b5d/1797691196"],["861233492","Toni Fine's 2-Week Detox Plan",3,"58769254-A124-48EE-8512-470F4F76BA45","1-f","4502ab27b9/1768488005"],["557733377","Greek God: Muscle Building Program",3,"Original","2-f","5ab8c3bb8f/1798137270"],["677042229","Nutella Cafe Chicago Menu & Hours",3,"nutella-cafe-menu","2-f","65d0a71a35/1798711318"],["884692888","Korean Glow Diet for Radiant Skin",3,"Glow-Diet-Plan","1-f","69c1da0f7e/1797090106"],["888936793","Dr. Stacy Sims Home Workout Plan",3,"Athletic-Training-Women","2-f","506d668a87/1789387849"],["986157303","Tai Chi Walking for Balance & Strength",3,"Walking-On-Thin-Ice","2-f","ab1519f0f0/1783630584"],["895907717","Comprehensive Assessment of Tina Jones",3,"Comprehensive-Tina-Jones-SOAP-1","1-f","2b30d2f434/1797063061"],["342004774","Memomed 2014 Partea II",3,"Memomed-2014-Partea-II","1-f","6010fdd881/1610286246"],["904780396","MOTS-C Peptide Dosing Protocol Guide",3,"MOTs-C-Guide","1-f","e9532dcc6d/1793316319"],["985563409","Complete Grabovoi Codes for Manifestation",3,"Grabovoli-Codes","2-f","eb76731f3d/1790042541"],["790110450","Roland's Prayer of Loving Sorrow",3,"Roland-s-Prayer-for-Loving-Sorrow","1-f","f622a1105c/1798015244"],["330782970","John Deere Gator Serial Number Guide",4,"John-Deere-Gator-manufactured-year-from-serial-number-lookup-table","1-f","3e50b0c173/1722819838"],["428928583","OSHA 30 Construction Exam Answers Guide",4,"OSHA-30-Construction-Final-Test-Answer-Key","1-f","8e114a391f/1790202646"],["691000955","4chan Insights on UFOs and Drones",4,"4chan-ufo","1-f","47bb94e00a/1773567081"],["363355827","Stephen King's \"It\": Full Text Access",4,"It-Stephen-King-s-pdf","1-f","bbde2356bc/1795251782"],["602427248","Downloader Codes for Firestick 2025",4,"DOWNLOADER-CODES-LIST","2-f","1c8f135d8a/1788129697"],["390629843","Kenworth Wiring Diagrams Manual",4,"Kenworth-Wiring-Diagrams-t4-t6-t9-Conventional-Models","2-f","a77d909c71/1779985939"],["491586863","Ford E-Series Wiring Diagrams Guide",4,"Ford-E-series-Electrical-Wiring-Diagrams-PDF-pdf","1-f","4cf4870be9/1789849048"],["396892981","OSHA 10 Construction Exam Answers",4,"OSHA-10-Construction-Final-Exam-Answer-Key","1-f","69c58f29ab/1798666899"],["480702832","Isuzu N-Series Fuse Box Diagram",4,"Print-Version-Isuzu-N-Series-fuse-box-diagram-pdf","2-f","8c7d22378a/1795336506"],["498980417","Mercury 60 HP 4-Stroke Service Manual",4,"MERCURY-Outboard-40-50-60-4-Stroke-Service-Manual","2-f","21a091d202/1746159928"],["581833646","Mansion Days Cheat Codes Guide",4,"00040000001B5500","2-f","db6512feb1/1789866625"],["325468088","Johnson - Evinrude 1990-2001 Service Manual PDF",4,"johnson-evinrude-1990-2001-service-manual-pdf","1-f","2e2db8277e/1779675829"],["729608810","Lifemaster 7675 User Manual",4,"lifemaster-7675-user-manual","1-f","a16b4b1010/1733264232"],["709538908","HautePad M Series User Manual",4,"Haute42-Instruction-Manual","1-f","b689b18452/1785412086"],["489625660","XXXX XXXXXXXX: X X X X X XX",4,"toyairplane-1","2-f","f1fe6e7f6d/1798416713"],["681872497","Alberta Class 7 Learner Test Guide",4,"Alberta-Learners-Practice-Q-A-1005","1-f","f2e4d79d66/1795387289"],["448388049","OSHA 10 Hour Construction Exam Answers",4,"OSHA-10-Construction-Final-Exam-Answer-Key","1-f","416a77865b/1778518176"],["903150005","Bestway 58498E Sand Filter Manual",4,"58498e-Flowclear-Sand-Filter-Manual","2-f","565a4f49b3/1755540162"],["891649960","Piper PA-18 Accident Report: St. Mary's",4,"Eugene-Peltola-Jr-final-NTSB-crash-report","2-f","1a2e199f29/1753214137"],["288422627","R134a Refrigerant Chart Guide",4,"r134a-Refrigerant-Chart-Guide","1-f","367f9f1293/1791152379"],["448368755","Daniel Schroeder - Instructor Solutions Manual Thermal Physics (2001)",4,"Daniel-Schroeder-Instructor-Solutions-Manual-Thermal-Physics-2001","2-f","71ec95ca93/1767819443"],["396339911","Volkswagen Passat B7 Fuse Diagrams",4,"Volkswagen-Passat-B7-2010-2014-Fuse-Box-Diagram","1-f","72d9edbbfe/1759333577"],["866410084","EaseUS Data Recovery License Codes",4,"earseus-key","2-f","e458850d52/1791997841"],["415420456","Marriott Corporate Discount Codes List",5,"Marriott-Hotels-Corporate-and-Discount-Codes-Full-List-Hotel-Corporate-Codes","2-f","dae596f6b6/1751609842"],["927033857","Smart Serve Practice Test Answers 2024",5,"Smart-Serve-Exam-Questions-and-100-Verified-Answers-2025","1-f","8538204417/1779638008"],["434520260","Chilton Repair Manuals Overview",5,"REPAIR-MANUALS-CHILTON-MANUALES","2-f","6cb36c3cad/1759077593"],["857854454","Third Rock PMP Cheat Sheet Overview",5,"PMP-Cheat-Sheet-3rd-rock","1-f","62ccd2375e/1783008757"],["502512570","4L60E Transmission Tag Identification",5,"GM-4L60E-ID-codes-2-1-1","1-f","f4cd2c1eac/1781009933"],["740483171","Dollar General Employee Handbook 2025",5,"293508174-Dollar-General-Employee-Handbook","2-f","e13301f3a8/1787364168"],["658089596","Freightliner M2 106 Electrical Diagram",5,"Freightliner-Bussiness-Class-m2-Electrical-Schematic","2-f","9484584050/1792312209"],["489107876","Johnson Repair Manual 1971-89 Outboard 1 To 60hp PDF",5,"Johnson-Repair-Manual-1971-89-outboard-1-to-60hp-pdf","2-f","451da63d91/1782128083"],["466350283","Owner Information for Phone Numbers",5,"all-numbers","2-f","e43bb24556/1798505355"],["336953914","Chevy Engine Block Casting Numbers Guide",5,"Casting-Numbers-Chevy","2-f","cec57d66d3/1797276180"],["682473591","AP Classroom Unit 2 FRQ Scoring Guide",5,"AP-Classroom-Unit-2-FRQ-Scoring-Guide","2-f","ac3f1b2426/1759639278"],["927174269","Ford F-150 Fuse Box Diagrams (2015-2020)",5,"Fuse-Box-Diagram-Ford-F-150-2015-2020","2-f","2d31b528df/1790273659"],["784772306","Xtream IPTV Codes for 2026",5,"Xtream-IPTV-Activation-Codes-2026","1-f","497d9342dd/1797161788"],["875670137","Madison County Food Establishment Ratings",5,"Madison-County-Scores-and-Inspection-Notes","1-f","2d5ad36b2d/1749836470"],["455681169","Urgent Support for UK Tech Sector",5,"Letter-to-the-Chancellor","1-f","89ad7aaa0f/1586424824"],["479600433","Aerotyne International Sales Script",5,"TRANSCRIPT-OF-THE-WOLF-ON-THE-WALL-STREET-AEROTYNE-PHONE-SALE","2-f","86738706ab/1770716965"],["869130980","Raising Cane's Crewmember Handbook",5,"Crewmember-Handbook","1-f","f010f43283/1760048019"],["805437821","Unit 4 Progress Check: AP Stats FRQ",5,"AP-Classroom-Unit-4-FRQ-Scoring-Guide","1-f","2f14c5e8be/1764900097"],["938072117","Digital SAT Prep Guide 2026",5,"Digital-SAT-SAT-Exam-Prep-2026","1-f","6ec18e248b/1798649145"],["867699509","Family Error Rate in Banking Analysis",5,"Unit-7-Progress-Check-FRQ","1-f","159d164466/1748318942"],["732107145","Unlimited Vacation Club Sales Training Guide",5,"Unlimited-Vacation-Club-Sales-Training-Manual","2-f","79ad99eec7/1715617759"],["528017616","CorelDRAW X7 Serial Numbers & Codes",5,"Corel-Draw-X7-Serial-Number-Activation-Code-Cracksmania-net","1-f","0a5d47a173/1789917818"],["923842369","Puma: Evaluating Athletic Footwear & Apparel",5,"Puma-Company-Limited","1-f","c0e07c5271/1758943987"],["920980225","ZIMSEC O Level Project Topics 2025",5,"ZIMSEC-O-Level-Projects","1-f","8766c3005e/1790228204"],["425462697","Mega Links Collection for Download",5,"Dragon-Ball","2-f","a85116ff90/1797439914"],["849853883","Clue On Stage HS Edition",6,"Clue-on-Stage-HS-Edition","2-f","bce901d7eb/1787059560"],["711294039","Brandon Lake's \"Gratitude\" Chords",6,"Gratitude-Live-Brandon-Lake-Chord-Chart-G-2-Column-Layout","2-f","22139fcffb/1791788498"],["558978851","The 48 Laws of Power (PDFDrive)",6,"The-48-Laws-of-Power-PDFDrive","1-f","f94da75d08/1797711020"],["495112641","1001 Songs",6,"1001-Songs","1-f","af6d6ffd17/1796961125"],["885986334","Kiss The Villain: Dark MM Romance",6,"Kiss-the-Villain-Rina-Kent","2-f","87d9235349/1790347508"],["880726728","Something Rotten Jr. Musical Script",6,"Something-Rotten-JR-Libretto-Formatted","2-f","f6f9e7f6ee/1788049263"],["459460618","The Manual of Nude Photography PDF",6,"The-Manual-of-Nude-Photography-pdf","1-f","4ec77aa737/1798432733"],["937417922","Living with Art: 13th Edition PDF Guide",6,"Living-With-Art-13th-edition-PDF","2-f","bb1c659e3e/1792279629"],["702358625","48 Laws of Power Overview",6,"48-Laws-of-Power-The-Robert-Greene-Joost-Elffers","2-f","74c1451e5e/1796105886"],["788276843","Ulta Beauty Dress Code Policy 2023",6,"Dress-Code","1-f","5bf9622385/1795239559"],["869130973","Raising Cane's Uniform Policy 2025",6,"Dress-and-Appearance-Guidelines-and-Uniform-Policy","1-f","78f584423d/1748557737"],["808121219","Overwatch Skin Codes and Prices",6,"Untitled-Pastecode-Io","2-f","352a10fe38/1786996646"],["970434990","Vampire: The Masquerade Succubus Club Guide",6,"V5-Live-From-The-Succubus-Club","2-f","cece6ce534/1783359572"],["745177727","Edinburgh Directions Activity Guide",6,"giving-directions-fun-activities-games-7171","1-f","741b51cfc4/1787146832"],["464525989","Brett Waterman: Career, Net Worth, Personal Life",6,"Brett-Waterman","1-f","136fb1c894/1710586026"],["368975775","Clothing and Accessories A-Z List",6,"Clothing-and-Accessories","2-f","2d3d378c84/1716991491"],["537738481","Become Someone Game Walkthrough Guide",6,"711821-Become-Someone-V5-Walkthrough","2-f","66060b5a84/1759796458"],["737741231","Moonwalk by Michael Jackson",6,"Pdfcoffee-com-Moonwalk-by-Michael-Jackson","1-f","1199dfd571/1793241752"],["967524341","Drive Mad Game Overview and Details",6,"Ultimate-Game-Stash-File","1-f","8b8b813e1b/1774028878"],["850318810","Heritage Project at Sizane High School",6,"Heritage-Studies-Project-Sizane-High-School-Full","1-f","aa91ae23ba/1788876576"],["628274839","Riddles with Answers for All Ages",6,"List-of-riddles","2-f","49247fbe60/1792421224"],["411390841","Bermuda Half Marathon Results 2023",6,"Bermuda-Half-Marathon-Derby-May-24-2019","1-f","6ba9d6beca/1558738461"],["1027776249","!mon Potongo (2024) (+FullMovie!) IBOMMA Mp4moviez Filmy4wap",6,"Mon-Potongo-2024-FullMovie-IBOMMA-Mp4moviez-Filmy4wap","1-f","ef16c29874/1786398313"],["1037889869","Things To Do Alone: To Remember Who You Are",6,"0de625b6-904f-423e-924d-7c81616d71b1-978d1e5a-22dd-40d7-a41c-dfd8b27cd9a7","2-f","dab2f962ad/1798143784"],["932349413","ZIMSEC O Level Maths Projects Overview",6,"Maths-Project-3","1-f","ae9c1cf861/1795675255"],["1051248148","FAMOSOS",6,"FAMOSOS","2-f","483c68952e/1781525015"],["537742423","BLS Manual 2020",7,"BLS-Manual-2020","1-f","f85a17bb70/1788086217"],["690114370","Saxon Algebra 2 Solutions Manual",7,"Algebra-2","1-f","0714739f6f/1794015654"],["477482730","11 Sexy Texting Games for Couples",7,"11-Fun-And-Sexy-Texting-Games-To-Play-With-Your-Partner-Love-Dignity","2-f","634bc87e39/1779605919"],["751701771","You Become What You Think: Insights for Growth",7,"YOU-BECOME-WHAT-YOU-THINK","2-f","8c74a1958c/1796375127"],["559085025","Demystifying Academic Writing Moves",7,"TheySayISay","2-f","2a69940f4c/1788736228"],["604567594","Introduction To Geometry",7,"Introduction-to-Geometry","1-f","dc14ead39d/1790251842"],["697566087","Olelo Noeau",7,"olelo-noeau","1-f","30d04bc70f/1790189748"],["575029260","The Art of Problem Solving Intermediate Algebra",7,"The-Art-of-Problem-Solving-Intermediate-Algebra","2-f","90aeec557e/1783480889"],["638451112","170+ Dirty Sleepover Questions To Ask Friends - Juicy, Spicy, Freaky 2022",7,"Untitled","1-f","a52b715cc1/1762917380"],["514925792","Iready at Home Math Answer Key",7,"iReady-At-Home-Math-answer-key","1-f","5d2790b316/1788620367"],["695606018","Nelson Chemistry 11 Textbook",7,"Nelson-Chemistry-11-Textbook","2-f","a1b3ee0dd4/1787697649"],["441480158","LED Digital Clock User Manual",7,"User-Manual-for-LED-Digital-Clock","2-f","3add63d883/1785294578"],["754400758","Exponential Functions Test: Topics 2.1-2.6",7,"Test-2-1-2-6-Exponential-Functions-and-Models","1-f","2ec487325d/1774340656"],["826840611","Blooket Cheats and Hacks by 05Konz",7,"Blooket-Hacks","1-f","78f9d398dc/1789442029"],["474106558","Alif Baa 3rd Edition-Compressed PDF",7,"Alif-baa-3rd-edition-compressed-pdf","1-f","e141998fc5/1797812143"],["752029915","AP Calculus Ab 2018 International Practice Exam FRQ Scoring Guidelines",7,"AP-Calculus-Ab-2018-International-Practice-Exam-Frq-Scoring-Guidelines","2-f","08c9e1634a/1778434544"],["913586526","AP Lit Practice Exam #1 Overview",7,"AP-English-Lit-PE1","2-f","24ab92bad1/1798696169"],["933124053","Jamaican Swear Words Explained",7,"Jamaican-Swear-Word-List","1-f","fba00e23ed/1789380858"],["736111368","Special Training in Human Body Animation",7,"Animation-Human-Body-Structure-Special-Training-in-Performance-Techniques","1-f","239a33c9a5/1798137427"],["729583486","2018 AP Calc. BC 2",7,"2018-AP-Calc-BC-2","2-f","0353ff8e29/1798314576"],["655504659","Ap Calculus Ab 2019 Practice Exam FRQ",7,"ap-calculus-ab-2019-practice-exam-frq","1-f","17fc6fe78a/1778485019"],["832344026","AP Lang 2020 Practice 2 PDF",7,"AP-Lang-2020-Practice-2-PDF","2-f","679bd28fd5/1795255261"],["723322461","Challenging Gaokao Math Sample Questions",7,"gaokao-mathematics-questions","1-f","57d8ee4306/1798307359"],["580740002","Lawsuit Against Huntsville Schools for Bullying",7,"Original-Complaint-in-Mountain-Gap-Elementary-lawsuit","1-f","406891f0cc/1693857603"],["860100256","Polar Function Graphs Worksheet A",7,"Worksheet-A-Key-Topic-3-14-Polar-Function-Graphs-1","1-f","a41e031221/1774484373"],["856952846","AP Precalculus Unit 2 MCQ Review",7,"Unit-2-MCQ-AP-Precalculus-Exam-Review-1","2-f","b49f89a8e6/1794834988"],["962513523","AP Precalculus Exam 3 MCQ Review",7,"AP-Precalculus-Test-Booklet-Practice-Exam-3-Mcq-Review","2-f","7ebca91212/1777524231"],["823411449","Sinusoidal Function Graphs Worksheet",7,"3-4-3-5-Sin-and-Cos-Funct-Graphs","1-f","6207cb2b32/1738592603"],["735524129","Online Stores Accepting Bank Payments",8,"Websites-That-Accept-Bank-Account-Payments-A-Complete-List","2-f","b35cc99b52/1793104733"],["942959690","Investigation of Burn Bags in Room 9582",8,"Comey-Burn-Bags","1-f","66458b139e/1763041065"],["968913638","Mobile Police Operation \"DIP Jingle\" Results",8,"Operation-DIP-Jingle","2-f","e1f7f2d022/1766173526"],["491653623","Reclaim Your Securities - 363pgs New Condensed",8,"2-Reclaim-Your-Securities-363pgs-New-condensed","1-f","5c30b29214/1781609127"],["871045947","Search Warrant Application for Buona Forchetta",8,"Buona-Forchetta-Search-Warrant-Application","2-f","3db9fa3c9e/1748925961"],["500379052","UCC1 Filing and Strawman Redemption Guide",8,"Filing-a-UCC1-With-the-Treasury-Department-and-Redeeming-Strawman-Account-HubPages-PDF-1","1-f","d4e88d65c6/1798357795"],["692136799","The Butchers Masquerade by Matt",8,"The-Butchers-Masquerade-by-Matt-Dinniman-pdfread-net","2-f","cd99ef3e94/1796455561"],["599913615","Notice of Extraneous Offenses: Taylor Parker",8,"Third-Supplement-to-Notice-of-Intent-to-Use-Extraneous-Offenses","1-f","8e14441d6e/1665962562"],["553731261","McKamey Manor Waiver Agreement",8,"mckamey-waiver","2-f","4ad0791064/1710575914"],["965048548","Federal Election Records Compliance Case",8,"Complaint-Us-v-Che-Alexander-of-Fulton-County","1-f","c998f6bf3d/1765550933"],["1069828234","Awakening Love... Reborn",8,"Awakening-Love-Reborn","2-f","898e9190aa/1795108943"],["920823384","Goolsby v. Toledo Fire Department Lawsuit",8,"KOMAKO-GOOLSBY-lawsuit","2-f","99b61f3b78/1758553247"],["889454157","Case 18CI1:25-cv-00036 Documents Summary",8,"Chris-Johnson-File","2-f","773162fff7/1752765805"],["852180716","Roblox 18+ Script for Players",8,"SEX-SCRIPT-18","1-f","31006beb01/1797671174"],["959309222","Road Closure Schedule for December 2025",8,"Road-Closure-Grid-2025-SATX-Marathon-Half-Marathon","1-f","3cb32618ed/1764619346"],["481868111","Joint and Solidary Obligations Explained",8,"Art-1207-1226-Joint-and-Solidary-Reviewer","2-f","87494fdcd4/1745390716"],["932563097","Contact List of Individuals with Emails",8,"758025087-DATA-SHEET-3-1","2-f","3c94498050/1794889281"],["1038830593","Criminal Complaint Against Igor Mykhaylovych Lytvynchuk",8,"Criminal-Complaint-against-Igor-Mykhaylovych-Lytvynchuk","2-f","090c0ff87a/1778768174"],["1054752634","Carone Indictment",8,"Carone-Indictment","2-f","655e3787ee/1783979362"],["1039174946","2026 IRONMAN Jacksonville Traffic Impacts",8,"2026-IRONMAN-Jacksonville-Traffic-Impacts","2-f","c504407a5b/1778795740"],["923638849","Rubin and Powers: BDSM Trafficking Case",8,"Rubin","2-f","3a45ecbfa2/1758899499"],["1014499997","ATF Says Brace Rule Case Is Moot, Warns Some Braced Pistols Still Face NFA Enforcement",8,"ATF-Says-Brace-Rule-Case-Is-Moot-Warns-Some-Braced-Pistols-Still-Face-NFA-Enforcement","1-f","e8f24a54a7/1774041387"],["1075221539","Jeanie Buss opposes Lakers stake sale: Letter",8,"Jeanie-Buss-opposes-Lakers-stake-sale-Letter","2-f","d34c2c96ae/1787002752"],["1044082111","David Rush Affidavit",8,"David-Rush-Affidavit","2-f","dd98d7a17c/1779939391"],["1042326828","Sit Rep, Western Inc 05-22",8,"Sit-Rep-Western-Inc-05-22","1-f","6fdd4a80bf/1779512103"],["1036166509","Lawsuit Filed Against Nix",8,"Lawsuit-filed-against-Nix","1-f","7a0a8b98b6/1782301480"],["919264293","Huntsville's 708 Bar & Grille Nuisance Case",8,"708-Bar-Grille-complaint","2-f","98165323b5/1758247506"],["914946552","Criminal Complaint: DeCarlos Brown Jr.",8,"US-v-Brown-September-9-2025-Criminal-Complaint","2-f","d0a73a7700/1757505365"],["137500062","Startup Planning Guide 2013 Edition",9,"The-Startup-Guide-Create-a-Business-Plan","1-f","65cf0c49ac/1796209496"],["175330313","Grant Proposal Development Guide",9,"How-to-Develop-and-Write-a-Grant-Proposal","2-f","f12082edb6/1798236314"],["96882378","Trademark License Agreement Overview",9,"Trademark-License-Agreement","2-f","1846521941/1784771139"],["82508680","Independent Contractor Agreement Template",9,"Independent-Contractor-Agreements","2-f","7815e9598c/1786473877"],["104915100","Company A Business Plan Overview",9,"Business-Plan-Template-Professional-Business-Plan","1-f","4053cb7751/1798717188"],["82508644","Noncompete Agreement Overview",9,"Noncompete-Agreement","2-f","5a7a47c58e/1793817039"],["137661156","Venture Capital Strategies for Startups",9,"The-Startup-Guide-Raising-Venture-Capital","2-f","694d99892c/1798637091"],["292143337","Startup Accelerator Program Guide",9,"Startup-Accelerator-Programmes-A-practice-guide","1-f","f858317374/1798138000"],["35749556","Salesforce CRM Getting Started Workbook",9,"Salesforce-CRM-getting-started-workbook","1-f","88cce8f32f/1746519708"],["56814951","Social Investment Guide for Entrepreneurs",9,"Social-Investment-Manual","2-f","00150cfa87/1776119233"],["92321805","RFP for Bumblebee Electric Aircraft Project",9,"Request-for-Proposal","1-f","c0e68d78ed/1766016521"],["90403141","Social Media Strategy for Libraries",9,"Social-Media-Strategy","1-f","405ab807eb/1798676283"]],scGroups=['財經理財','職涯成長','科學數學','健康生活','科技工程','商業管理','藝術','教學資源','法律','商用範本'];
const scHome='https://www.scribd.com/docs',scState=new WeakMap();
function scRoute(value){
 let u;
 try{u=new URL(value)}catch{return}
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/^((www|[a-z]{2}|m)\.)?scribd\.com$/.test(u.hostname))return;
 const id=u.pathname.match(/^\/(?:document|doc|embeds|mobile\/doc)\/(\d{1,15})(?:\/|$)/i)?.[1];
 if(id)return id;
 if(/^\/(docs\/?)?$/.test(u.pathname))return 'list';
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
  site.innerHTML='<div class="embeddedBar"><button class="scBack">'+icon("chevron-left")+'文件庫</button><span>'+esc(title)+'</span><button class="scFull">'+icon("maximize")+'全螢幕</button></div><div class="scFrame"></div><small>可讀頁數依 Scribd 授權而定。<a rel="noopener noreferrer" target="_blank" href="https://www.scribd.com/document/'+id+'">原站查看 ↗</a></small>';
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
  remember(value,title);icons();return true;
 }
 const state=scState.get(t)||{query:'',group:'',page:1};
 scState.set(t,state);
 site.className='scLibrary';
 site.innerHTML='<div class="scHeading">'+icon('files')+'<h1>Scribd 文件庫</h1></div><form>'+icon('search')+'<input aria-label="搜尋文件或貼上 Scribd 網址" type="search" placeholder="搜尋標題或貼上 Scribd 網址"><button>開啟</button></form><div class="scOptions"><select aria-label="文件分類"><option value="">所有分類</option>'+scGroups.map((g,i)=>'<option value="'+i+'">'+g+'</option>').join('')+'</select><span role="status"></span></div><div class="scGrid"></div><div class="bfPager"><button>‹ 上一頁</button><b></b><button data-delta="1">下一頁 ›</button></div>';
 const input=site.querySelector('input'),group=site.querySelector('select'),grid=site.querySelector('.scGrid'),pager=site.querySelector('.bfPager');
 input.value=state.query;group.value=state.group;
 const docLink=r=>'https://www.scribd.com/document/'+r[0]+'/'+r[3];
 function render(){
  const q=state.query.trim().toLowerCase(),rows=scribdDocs.filter(r=>(!state.group||state.group===String(r[2]))&&[r[0],r[1],scGroups[r[2]]].join(' ').toLowerCase().includes(q));
  const total=Math.max(1,Math.ceil(rows.length/12));
  state.page=Math.min(state.page,total);
  site.querySelector('[role=status]').textContent='收錄 '+rows.length+' 份文件';
  pager.hidden=total<2;
  pager.querySelector('b').textContent=state.page+' / '+total;
  pager.firstChild.disabled=state.page===1;pager.lastChild.disabled=state.page===total;
  grid.replaceChildren();
  if(!rows.length)grid.textContent=scRoute(q)?'按「開啟」閱讀這份文件。':'找不到符合的文件。也可以貼上 Scribd 文件網址。';
  rows.slice((state.page-1)*12,state.page*12).forEach(r=>{
   const b=document.createElement('button');
   b.innerHTML='<div><img loading="lazy" referrerpolicy="no-referrer" alt="" src="https://imgv2-'+r[4]+'.scribdassets.com/img/document/'+r[0]+'/original/216x287/'+r[5]+'?v=1"></div><small>'+scGroups[r[2]]+'</small><b>'+esc(r[1])+'</b>';
   b.querySelector('img').onerror=()=>b.firstChild.textContent='Scribd';
   b.onclick=()=>go(docLink(r));grid.append(b);
  });
 }
 pager.firstChild.onclick=()=>{state.page--;render();scrollTo(0,0)};
 pager.lastChild.onclick=()=>{state.page++;render();scrollTo(0,0)};
 input.oninput=group.onchange=()=>{state.page=1;state.group=group.value;state.query=input.value;render()};
 site.querySelector('form').onsubmit=e=>{
  e.preventDefault();
  const value=input.value.trim(),route=scRoute(value);
  if(route&&route!=='list'){state.query='';go(value)}
  else if(grid.childElementCount===1)grid.firstChild.click();
  else input.blur();
 };
 remember(value,'Scribd 文件庫');render();icons();return true;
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
import {topics} from "./pages-index.js?recover=20";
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
  site.querySelector(".bfCount").innerHTML=summary+'　'+link('thread-'+id+'-1-1.html','全文與回覆');
  const advertised=Number(row.title.match(/(\d+)\s*[pP張]/)?.[1]||0);
  const fragment=advertised>count;
  const controls=site.querySelector('.bfLocal');
  controls.hidden=!local&&!count&&!row.cover&&!advertised;
  controls.classList.toggle('bfLimited',!local&&(fragment||count<2));
  controls.querySelector('.bfSource').hidden=!local;
  controls.querySelector('small').textContent=local?'依檔名排序，按右側「收錄」保存到這台裝置。':
   (fragment?'標題標示 '+advertised+' 張，本站只收錄 '+count+' 張公開附圖。':'')+
   (fragment||count<2?'可用原站收錄工具，或開啟下載的圖片。':'已下載的圖片也可以在這裡連續觀看。');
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
  tool.textContent='原站收錄工具';tool.className='bfSourceTool';
  pick.before(tool);
  tool.onclick=async()=>{
   if(document.fullscreenElement===site)await document.exitFullscreen().catch(()=>{});
   site.classList.remove('edge11');bookmarkHelp();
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
} from "./account-sites.js?recover=20";
import { isWallImage } from "./taiwan-wall.js?recover=20";
import { drawShelf } from "./album-shelf.js?recover=20";
import { swim } from "./swim.js?recover=20";
import { krContents } from "./kr-toc.js?recover=20";
import { krKingdom, isKr } from "./kr.js?recover=20";
import { chapterData, continuous } from "./kr-flow.js?recover=20";
import { putDirectory, removeHost } from "./offline.js?recover=20";
import { library } from "./library.js?recover=20";
import { biliChapter, openBili, pageFormat } from "./bili.js?recover=20";
import { shelf, sameBookChapter, repairShelfAddress } from "./manhuagui.js?recover=20";
import { savedManga } from "./saved-manga.js?recover=20";
import { catalog } from "./catalog.js?recover=20";
import { fashion } from "./fashion.js?recover=20";
import { localFilter } from "./engines.js?recover=20";
import { autocomplete, searchSettings } from "./suggest.js?recover=20";
import {
  blockerName,
  hasChapterSession,
  forgetChapterSession,
} from "./paint.js?recover=20";
import { mountStrip } from "./strip.js?recover=20";
import { install, showShortcut } from "./install.js?recover=20";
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
import { load, resolve, parse, render, selector, extract } from "./core.js?recover=20";
import { sites } from "./sites.js?recover=20";
import { db, save, remember, restore, clearHost } from "./db.js?recover=20";
import { waves } from "./waves.js?recover=20";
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
    btn("comicMarks", "bookmark", "漫畫書籤") + '</div><div class="libSwitch">' + btn("hanList","library","韓漫選書") + btn("bfList","messages-square","冰楓論壇") + '</div><div class="libSwitch extras19">' + btn("scribd19","files","Scribd 文件") + btn("saved19","images","我的收錄") +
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
  if(!imported && (albumPage(u)||scribdPage(u)||forumPage(u)))return;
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
} else if(paramsAtLaunch.has("receive19")){receiveBf()} else if(paramsAtLaunch.has("scribd")){go(scHome)} else if (location.search === "?read=kr" && !location.hash) {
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
