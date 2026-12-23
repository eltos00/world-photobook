import { ref } from 'vue'
import { decodeAlbumFiles } from '../photo-browsing/device-albums'

export type Mode = 'rtl' | 'ltr' | 'vertical' | 'double' | 'webtoon'
export type ReaderSettings = {
  mode: Mode; doubleDirection: 'rtl' | 'ltr'; fit: 'contain' | 'width' | 'height' | 'native'; trim: boolean
  preload: 1 | 3 | 5 | 10; brightness: number; warm: number; light: boolean; night: boolean; gap: number
  animate: boolean; wake: boolean; volumeKeys?: boolean; hand: 'left' | 'right'; autoNext: boolean
}
export const readerDefaults: ReaderSettings = { mode:'rtl', doubleDirection:'rtl', fit:'contain', trim:false, preload:3, brightness:100, warm:0, light:false, night:false, gap:8, animate:true, wake:false, hand:'right', autoNext:false }
export type ShelfSettings = { layout: '2'|'3'|'4'|'list'; sort: 'manual'|'title'|'recent'|'updated'; autoCheck: boolean; cacheMB: 128|256|512|1024|2048 }
export type Progress = { chapterId:string; workId:string; sourceId?:string; page:number; total:number|null; offset:number; mode:Mode; at:number; percent:number|null; externalUrl?:string }
export type ChapterCache = {partial?:boolean;expected?:number;owner:string;batch:string;count:number;expires:number;bytes:number}
export type PageLink = {number:number;url:string;image:string}
export type Chapter = { cloud?:ChapterCache;collectedPages?:PageLink[];linkPages?:string[];linkCount?:number; id:string; title:string; sourceId?:string; sourceKey?:string; url?:string; date?:string; number?:number; originalTitle?:string; customTitle?:string; collectedFrom?:string; collectedAt?:number; kind?:'serial'|'extra'; added?:boolean; remotes?:string[]; local?: {width:number;height:number}[] }
export type Book = {
  id:string; title:string; url?:string; originalUrl?:string; sourceId?:string; externalId?:string; cover?:Blob; coverUrl?:string; coverCredit?:string; coverLicense?:string; coverSource?:string; webCover?:{kind:string;updatedAt:number;manual:boolean;loaded:boolean;source:string}; expectedChapterCount?:number
  sourceTitle?:string; originalTitle?:string; metadataSources?:string[]; chapterProbe?:{url:string; retryAfter:number}; latestTitle?:string; sourceUpdated?:string; sourceChapterCount?:number; syncNote?:string; author?:string; description?:string; genres?:string[]; publication?:string; chapters:Chapter[]; shelf:boolean; favorite:boolean
  state:'new'|'reading'|'finished'|'paused'; hidden:boolean; category:string; order:number; updated:number; created:number
  sourceRefs?:{sourceId:string; externalId:string}[]; checked?:number; added?:number; chapterOrder?:'asc'|'desc'; read:string[]; bookmarks:Record<string,number>
  progress?:Progress; externalPositions?:Record<string,Progress>; externalBookmarks?:Record<string,Progress>; positions:Record<string,Progress>; reader:ReaderSettings; aliases?:string[]
}
export type Source = {
  id:string; name:string; url:string; icon:string; enabled:boolean; order:number; mode:'A'|'B'|'C'; checked?:number; note?:string
  capabilities?:string[]
}
export const changes = ref(0)
export const mangaFileAccept = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,.pdf,.zip,.cbz,application/pdf,application/zip'
let connection: Promise<IDBDatabase> | undefined
function open() {
  return connection ??= new Promise((resolve,reject)=>{
    const req=indexedDB.open('wp-manga-library',2)
    req.onupgradeneeded=()=>{
      for(const name of ['books','sources','pages','cache','sync-diagnostics']) {
        if(!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name)
      }
    }
    req.onsuccess=()=>{ req.result.onversionchange=()=>{req.result.close();connection=undefined};resolve(req.result) }
    req.onerror=()=>{connection=undefined;reject(req.error)}
  })
}
function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
async function transact(names:string[], run:(tx:IDBTransaction)=>void) {
  const db=await open()
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(names,'readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error || new Error('無法儲存漫畫資料'))
    try {run(tx)} catch(error){tx.abort();reject(error)}
  })
  if (names.some(name=>name!=='cache'&&name!=='sync-diagnostics')) changes.value++
}
async function get<T>(name:string,key:IDBValidKey):Promise<T|undefined> {
  return result((await open()).transaction(name).objectStore(name).get(key))
}
async function list<T>(name:string):Promise<T[]> {
  return result((await open()).transaction(name).objectStore(name).getAll())
}
export const bookSources=(book:Book)=>book.sourceRefs|| (book.sourceId&&book.externalId?[{sourceId:book.sourceId,externalId:book.externalId}]:[])
export const listBooks=()=>list<Book>('books')
export const listSources=()=>list<Source>('sources')
export const getBook=(id:string)=>get<Book>('books',id)
export const putBook=(book:Book)=>transact(['books'],tx=>{tx.objectStore('books').put(book,book.id)})
export const putSource=(source:Source)=>transact(['sources'],tx=>{tx.objectStore('sources').put(source,source.id)})
export const removeSource=(id:string)=>transact(['sources'],tx=>{tx.objectStore('sources').delete(id)})
type DiagnosticKey={sessionId:string;workId:string;startedAt:number}
const diagnosticStore='sync-diagnostics'
export const listMangaDiagnostics=<T extends DiagnosticKey>()=>list<T>(diagnosticStore)
export function saveMangaDiagnostic(report:DiagnosticKey,trim=false) {
  return transact([diagnosticStore],tx=>{
    const store=tx.objectStore(diagnosticStore)
    store.put(report,report.sessionId)
    if(!trim)return
    const entries=store.getAll()
    entries.onsuccess=()=>{
      const counts=new Map<string,number>()
      const ordered=(entries.result as DiagnosticKey[]).sort((a,b)=>b.startedAt-a.startedAt)
      for(const [index,entry] of ordered.entries()) {
        const count=(counts.get(entry.workId)||0)+1
        counts.set(entry.workId,count)
        if(index>=300||count>30) store.delete(entry.sessionId)
      }
    }
  })
}
export function clearMangaDiagnostics(workId?:string) {
  return transact([diagnosticStore],tx=>{
    const store=tx.objectStore(diagnosticStore)
    if(!workId){store.clear();return}
    const request=store.openCursor()
    request.onsuccess=()=>{
      const cursor=request.result
      if(!cursor)return
      if(cursor.value.workId===workId)cursor.delete()
      cursor.continue()
    }
  })
}
export async function editBook(id:string, edit:(book:Book)=>Book) {
  await transact(['books'],tx=>{
    const store=tx.objectStore('books'), req=store.get(id)
    req.onsuccess=()=>{if(req.result) store.put(edit(req.result),id)}
  })
}
export function makeBook(title:string):Book {
  const now=Date.now()
  return {id:crypto.randomUUID(),title,chapters:[],shelf:true,favorite:false,state:'new',hidden:false,category:'',order:now,
    updated:now,created:now,read:[],bookmarks:{},positions:{},reader:{...readerDefaults}}
}
const bookPageRange=(id:string)=>IDBKeyRange.bound([id],[id,[]])
export function deleteBook(id:string) {
  return transact(['books','pages'],tx=>{
    tx.objectStore('books').delete(id)
    tx.objectStore('pages').delete(bookPageRange(id))
  })
}
export async function mergeBooks(targetId:string, otherId:string) {
  if(targetId===otherId) return
  await transact(['books','pages'],tx=>{
    const books=tx.objectStore('books'), pages=tx.objectStore('pages')
    const target=books.get(targetId), other=books.get(otherId)
    function merge() {
      if(target.readyState!=='done'||other.readyState!=='done'||!target.result||!other.result) return
      const a=target.result as Book,b=other.result as Book
      const ids=new Set(a.chapters.map(c=>c.id))
      const chapters=b.chapters.filter(c=>!ids.has(c.id))
      const rows=pages.openCursor(bookPageRange(b.id))
      rows.onsuccess=()=>{
        const row=rows.result
        if(row){const [,chapter,index]=row.key as [string,string,number]; pages.put(row.value,[a.id,chapter,index]);row.delete();row.continue()}
      }
      const mergedExternal=(field:'externalPositions'|'externalBookmarks')=>Object.fromEntries(
        Object.entries({...b[field],...a[field]}).map(([id,progress])=>[id,{...progress,workId:a.id}]))
      const positions={...b.positions,...a.positions}
      for(const progress of Object.values(positions)) progress.workId=a.id
      const recent=[a.progress,b.progress].filter(Boolean).sort((x,y)=>y!.at-x!.at)[0]
      const progress=recent ? {...recent,workId:a.id} : undefined
      const refs=[...new Map([...bookSources(a),...bookSources(b)].map(ref=>[JSON.stringify(ref),ref])).values()]
      books.put({...a,sourceRefs:refs,chapters:[...a.chapters,...chapters],read:[...new Set([...a.read,...b.read])],positions,progress,
        externalPositions:mergedExternal('externalPositions'),externalBookmarks:mergedExternal('externalBookmarks'),
        bookmarks:{...b.bookmarks,...a.bookmarks},aliases:[...new Set([...(a.aliases||[]),b.title,...(b.aliases||[])])]},a.id)
      books.delete(b.id)
    }
    target.onsuccess=merge
    other.onsuccess=merge
  })
}
export async function importChapter(book:Book,title:string,files:File[],progress:(done:number,detail?:string)=>void) {
  const id=crypto.randomUUID()
  const sorted=files.slice().sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name,undefined,{numeric:true}))
  const decoded=await decodeAlbumFiles(id,sorted,progress)
  if(!decoded.photos.length) return decoded.skipped.length ? decoded.skipped : ['沒有可閱讀的頁面']
  const chapter:Chapter={id,title,local:decoded.photos.map(p=>({width:p.width,height:p.height}))}
  await transact(['books','pages'],tx=>{
    const books=tx.objectStore('books'), req=books.get(book.id)
    req.onsuccess=()=>{
      const latest=(req.result||book) as Book
      books.put({...latest,cover:latest.cover||decoded.photos[0].thumbnail,updated:Date.now(),chapters:[...latest.chapters,chapter]},book.id)
      const pages=tx.objectStore('pages')
      for(const [i,photo] of decoded.photos.entries()) pages.put(photo.original,[book.id,chapter.id,i])
    }
  })
  return decoded.skipped
}
export function readProgress(book:Book,chapter:Chapter,page:number,offset:number,settings:ReaderSettings,knownTotal?:number|null) {
  const total=knownTotal===null?null:knownTotal || chapter.local?.length || chapter.remotes?.length || null
  const progress:Progress={workId:book.id,sourceId:chapter.sourceId||book.sourceId,chapterId:chapter.id,page,total,offset,mode:settings.mode,
    at:Date.now(),percent:total ? Math.round((page+1)/total*100) : null}
  return editBook(book.id,current=>({...current,state:current.state==='new'?'reading':current.state,reader:settings,progress,
    positions:{...current.positions,[chapter.id]:progress}}))
}
export function openExternalChapter(book:Book,chapter:Chapter) {
  return editBook(book.id,current=>{
    const saved=current.externalPositions?.[chapter.id]
    const progress:Progress=saved?{...saved,at:Date.now()}:{workId:book.id,sourceId:chapter.sourceId||book.sourceId,chapterId:chapter.id,page:-1,total:null,
      offset:0,mode:current.reader.mode,at:Date.now(),percent:null,externalUrl:chapter.url}
    return {...current,state:current.state==='new'?'reading':current.state,progress,
      externalPositions:{...current.externalPositions,[chapter.id]:progress}}
  })
}
export function shelfSettings():ShelfSettings {
  const defaults:ShelfSettings={layout:'3',sort:'recent',autoCheck:false,cacheMB:256}
  try { return {...defaults,...JSON.parse(localStorage.getItem('wp-manga-prefs')||'{}')} } catch { return defaults }
}
export function setShelfSettings(settings:ShelfSettings) { localStorage.setItem('wp-manga-prefs',JSON.stringify(settings)) }
export const clearMangaCache=()=>transact(['cache'],tx=>{tx.objectStore('cache').clear()})
export function trimMangaCache(limitMB:number) {
  return transact(['cache'],tx=>{
    const store=tx.objectStore('cache'),request=store.getAll()
    request.onsuccess=()=>{
      const ordered=(request.result as CachedPage[]).sort((a,b)=>a.used-b.used)
      let bytes=ordered.reduce((sum,item)=>sum+item.blob.size,0)
      for(const item of ordered){
        if(bytes<=limitMB*1024*1024)break
        store.delete(item.key);bytes-=item.blob.size
      }
    }
  })
}
export function chapterImage(book:Book,chapter:Chapter,index:number) {
  return chapter.local ? get<Blob>('pages',[book.id,chapter.id,index]) : chapter.remotes?.[index]
}

type CachedPage = { key:string; blob:Blob; used:number }
export async function remotePage(url:string, signal:AbortSignal) {
  const cached=await get<CachedPage>('cache',url)
  if(cached) {
    void transact(['cache'],tx=>{tx.objectStore('cache').put({...cached,used:Date.now()},url)}).catch(()=>{})
    return cached.blob
  }
  const response=await fetch(url,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
  const type=(response.headers.get('content-type')||'').split(';')[0]
  if (!response.ok||!response.body||!/^image\/(?:jpeg|png|webp|avif|gif|bmp)$/i.test(type)) throw new Error('圖片無法取得')
  const reader=response.body.getReader(), chunks:Uint8Array[]=[]
  let size=0
  try {
    while(true){
      const item=await reader.read()
      if(item.done) break
      size+=item.value.byteLength
      if(size>32*1024*1024) throw new Error('此頁圖片超出讀取大小')
      chunks.push(item.value)
    }
  } finally {await reader.cancel().catch(()=>{})}
  const blob=new Blob(chunks,{type})
  void transact(['cache'],tx=>{
    const store=tx.objectStore('cache'), items=store.getAll()
    items.onsuccess=()=>{
      const limit=shelfSettings().cacheMB*1024*1024
      const all=(items.result as CachedPage[]).filter(x=>x.key!==url).sort((a,b)=>a.used-b.used)
      let bytes=all.reduce((sum,item)=>sum+item.blob.size,blob.size)
      for(const old of all){if(bytes<=limit) break;store.delete(old.key);bytes-=old.blob.size}
      if(blob.size<=limit) store.put({key:url,blob,used:Date.now()},url)
    }
  }).catch(()=>{})
  return blob
}
