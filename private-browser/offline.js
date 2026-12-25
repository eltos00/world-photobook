// Keep private chapter metadata and decoded, verified page files on this
// device. Nothing in these stores is sent to the preview service.
let opening;
function open() {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("pb-comic-library", 1);
    req.onupgradeneeded = () => {
      for (const store of ["volumes", "images", "directories"])
        req.result.createObjectStore(store);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function access(name, mode, run) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(name, mode);
    const request = run(tx.objectStore(name));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || Error("裝置儲存失敗"));
  });
}
const read = (store, key) =>
  access(store, "readonly", (s) => s.get(key)).catch(() => undefined);
const write = (store, key, data) =>
  access(store, "readwrite", (s) => s.put(data, key));
const range = (url) =>
  IDBKeyRange.bound([url, 0], [url, Number.MAX_SAFE_INTEGER]);
export const imageAt = (chapter, page) => read("images", [chapter, page]);
export const putImage = (chapter, page, value) =>
  write("images", [chapter, page], value);
export const directoryAt = (book) => read("directories", book);
export const putDirectory = (book, items) => write("directories", book, items);
export const volumeAt = (url) => read("volumes", url);
export const pagesAt = (chapter) =>
  access("images", "readonly", (s) => s.getAllKeys(range(chapter)))
    .then((keys) => keys.map((k) => k[1]))
    .catch(() => []);
export function saveVolume(a) {
  const { book, chapter, label, id } = a.kr;
  return write("volumes", chapter, {
    kr: { book, chapter, label, id, number: 1 },
    url: chapter,
    title: a.title,
    next: a.next,
    prev: a.prev,
    directory: book,
    type: "漫畫",
    paint: false,
    panels: a.panels.map(({ source, ratio }) => ({ source, ratio })),
    chapters: [],
    links: [],
    headings: [],
    warnings: [],
    images: [],
  });
}
export async function inventory() {
  const volumes = await access("volumes", "readonly", (s) => s.getAll());
  return Promise.all(
    volumes.map(async (a) => ({ ...a, stored: await pagesAt(a.url) })),
  );
}
export async function removeVolume(url) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["images", "volumes"], "readwrite");
    tx.objectStore("images").delete(range(url));
    tx.objectStore("volumes").delete(url);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
export async function removeHost(host) {
  if (!/^(www\.)?krmanhua\.com$/.test(host)) return;
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      ["images", "volumes", "directories"],
      "readwrite",
    );
    for (const name of tx.objectStoreNames) {
      const cursor = tx.objectStore(name).openKeyCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        const key = row.key;
        if (new URL(Array.isArray(key) ? key[0] : key).hostname === host)
          tx.objectStore(name).delete(key);
        row.continue();
      };
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export async function importLibrary(files) {
 const groups=new Map();
 const sort=new Intl.Collator("zh-TW",{numeric:true});
 for(const file of files){
   if(!/^image\/(png|jpeg|webp|avif|gif)$/.test(file.type))continue;
   const folder=file.webkitRelativePath?.split('/').slice(0,-1).join('/')||'本機圖片';
   if(!groups.has(folder))groups.set(folder,[]);
   groups.get(folder).push(file);
 }
 if(!groups.size)throw Error("找不到可讀取的圖片");
 const book="https://offline.invalid/"+crypto.randomUUID()+"/";
 const rows=[...groups.keys()].sort(sort.compare).map((label,i)=>({label,url:book+(i+1),access:"本機"}));
 const volumes=rows.map(({label,url},i)=>({
  url,kr:{book,chapter:url,id:String(i+1),number:1,label},title:label,
  next:rows[i+1]?.url||"",prev:rows[i-1]?.url||"",directory:book,
  type:"漫畫",paint:false,panels:groups.get(label).map(()=>({})),chapters:rows,
  links:[],headings:[],warnings:[],images:[]
 }));
 const database=await open();
 await new Promise((resolve,reject)=>{
   const tx=database.transaction(["images","volumes","directories"],"readwrite");
   tx.oncomplete=resolve;
   tx.onabort=()=>reject(tx.error||Error("空間不足，無法存入本機"));
   tx.objectStore("directories").put(rows,book);
   for(const v of volumes){
     tx.objectStore("volumes").put(v,v.url);
     groups.get(v.title).sort((a,b)=>sort.compare(a.name,b.name)).forEach((file,i)=>{
       tx.objectStore("images").put({blob:file.slice(0,file.size,file.type),local:true},[v.url,i]);
     });
   }
 });
 return rows[0].url;
}
export async function playable(book){
 const db=await open();
 const saved=await new Promise((resolve,reject)=>{
   const tx=db.transaction("volumes"),store=tx.objectStore("volumes"),ids=new Set();
   const req=store.openCursor(IDBKeyRange.bound(book.url,book.url+"\uffff"));
   req.onsuccess=()=>{const cur=req.result;if(cur){if(cur.value.attached)ids.add(cur.key);cur.continue()}};
   tx.oncomplete=()=>resolve(ids);
   tx.onabort=()=>reject(tx.error);
 }).catch(()=>new Set());
 return book.episodes.filter(c=>c.images||saved.has(c.url));
}
export async function attach(book,row,files){
 const pages=[...files].filter(f=>/^image\/(jpeg|png|webp|gif|avif)$/.test(f.type)).sort((a,b)=>a.name.localeCompare(b.name,"zh-TW",{numeric:true}));
 if(!pages.length)throw Error("請選擇本章圖片");
 const db=await open(),url=row.url;
 await new Promise((ok,no)=>{
  const tx=db.transaction(["volumes","images"],"readwrite");
  tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
  const images=tx.objectStore("images");
  images.delete(range(url));
  pages.forEach((file,i)=>images.put({blob:file.slice(0,file.size,file.type),local:true},[url,i]));
  tx.objectStore("volumes").put({attached:true,url,title:book.title+" · "+row.label,kr:{chapter:url,book:book.url,id:row.id,label:row.label,number:1},directory:book.url,panels:pages.map(()=>({})),type:"漫畫",paint:false,chapters:[],links:[],headings:[],warnings:[],images:[]},url);
 });
}
