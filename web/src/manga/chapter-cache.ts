import { nativePhotobook } from '../android/platform'
import { sb } from '../sb'
import { authState } from '../api'
import { editBook, type Chapter, type ChapterCache, type PageLink } from './library'
import { publicLookupUrl } from './sources'

const storage = () => sb.storage.from('wp-chapter-temp')
const limit = 8*1024*1024
export function pageLinks(start:string, rows:PageLink[]) {
  const byNumber=new Map<number,PageLink>()
  const root=start.replace(/#p=[1-9]\d{0,4}$/,'')
  for(const row of rows) {
    try {
      const image=new URL(row.image)
      const number=Number(row.url.match(/#p=([1-9]\d{0,4})$/)?.[1]||1)
      if(row.url.replace(/#p=[1-9]\d{0,4}$/,'')!==root || row.number!==number || number>500 ||
         image.protocol!=='https:'||image.username||image.password||image.search||image.hash||!publicLookupUrl(image.href)||
         /token|signature|password|cookie|secret|credential|session|api.?key/i.test(decodeURIComponent(image.pathname))) continue
      byNumber.set(number,{number,url:row.url,image:image.href})
    } catch { /* 不接受無效或含驗證參數的圖片 */ }
  }
  return [...byNumber.values()].sort((a,b)=>a.number-b.number)
}
export function activeCache(chapter?:Chapter) {
  const cache=chapter?.cloud
  return cache && cache.owner===authState.userId && authState.isOwner && cache.expires>Date.now() ? cache : undefined
}
export function completeCache(chapter:Chapter){
  const cache=activeCache(chapter)
  return !!cache&&!cache.partial
}
function path(cache:ChapterCache,i:number){
  if(cache.owner!==authState.userId || !authState.isOwner || !/^[0-9a-f-]{36}$/.test(cache.batch)||i<0||i>=cache.count) throw new Error('無法存取私人暫存')
  return cache.owner+'/'+cache.batch+'/'+String(i+1).padStart(4,'0')+'.webp'
}
export async function privatePage(cache:ChapterCache,i:number) {
  const {data,error}=await storage().download(path(cache,i))
  if(error||!data) throw new Error('暫存已到期或無法下載')
  return data
}
export async function discard(cache:ChapterCache) {
  const {error}=await storage().remove(Array.from({length:cache.count},(_,i)=>path(cache,i)))
  if(error)throw new Error('刪除暫存失敗，請稍後再試')
}
async function directImage(url:string) {
  if(!url.startsWith('https://')||!publicLookupUrl(url))throw new Error('圖片網址不支援')
  const response=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(16000)})
  if(!response.ok||!response.body||/no-store/i.test(response.headers.get('cache-control')||''))throw new Error('來源未提供可暫存的圖片')
  const stream=response.body.getReader(), parts:Uint8Array[]=[]
  let size=0
  try {
    while(true){
      const {value,done}=await stream.read()
      if(done)break
      size+=value.length
      if(size>limit*2)throw new Error('原圖超過 16 MB')
      parts.push(value)
    }
  } finally {await stream.cancel().catch(()=>{})}
  return new Blob(parts,{type:response.headers.get('content-type')?.split(';')[0]||''})
}
export async function asWebP(blob:Blob) {
  if(!blob.size||blob.size>limit*2)throw new Error('原圖大小無效')
  const header=await blob.slice(0,12).text()
  const original=header.startsWith('RIFF')&&header.endsWith('WEBP')
  const bitmap=await createImageBitmap(blob)
  try {
    if(bitmap.width*bitmap.height>24000000)throw new Error('圖片尺寸過大')
    if(original && blob.size<=limit)return blob.slice(0,blob.size,'image/webp')
    if(original)throw new Error('WebP 原圖超過 8 MB')
    const canvas=document.createElement('canvas')
    canvas.width=bitmap.width;canvas.height=bitmap.height
    try {
      const context=canvas.getContext('2d')
      if(!context)throw new Error('此裝置無法轉檔')
      context.drawImage(bitmap,0,0)
      const encoded=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',0.95))
      if(!encoded||encoded.type!=='image/webp'||encoded.size>limit)throw new Error('無法轉成 8 MB 以內的 WebP')
      return encoded
    } finally {canvas.width=canvas.height=0}
  } finally {bitmap.close()}
}
export async function uploadPages(work:string,chapter:Chapter,pages:(string|Blob|(()=>Promise<Blob>))[],progress:(n:number)=>void,signal:AbortSignal,partial?:{expected?:number},step?:(stage:import('./page-diagnostics').StorageStep,page:number,http?:number)=>void) {
  if(!authState.isOwner||!authState.userId)throw new Error('請登入擁有者帳號')
  if(!pages.length||pages.length>500)throw new Error('每次限 1 至 500 頁')
  const cache:ChapterCache={owner:authState.userId,batch:crypto.randomUUID(),count:pages.length,expires:Date.now()+7*86400000,bytes:0}
  if(partial){
    const previous=activeCache(chapter)
    if(previous&&(!previous.partial||previous.count>=pages.length))throw Error('保留原有較完整的暫存')
    cache.partial=true
    cache.expected=partial.expected
  }
  let sent=0
  try {
    for(const [i,entry] of pages.entries()){
      progress(i+1)
      signal.throwIfAborted()
      step?.(typeof entry==='string'?'fetch':'transfer',i+1)
      const raw=typeof entry==='function'?await entry():typeof entry==='string'?await directImage(entry):entry
      step?.('webp',i+1)
      const image=await asWebP(raw)
      cache.bytes+=image.size
      if(cache.bytes>128*1024*1024)throw new Error('單章上限 128 MB')
      signal.throwIfAborted()
      step?.('upload',i+1)
      const {error}=await storage().upload(path(cache,i),image,{contentType:'image/webp',cacheControl:'0',upsert:false})
      if(error){
        const code=String((error as {statusCode?:unknown}).statusCode||'')
        step?.('upload',i+1,Number(code))
        throw new Error('私人空間寫入失敗'+(/^\d{3}$/.test(code)?' HTTP '+code:'')+'，請檢查登入或容量')
      }
      sent++
      step?.('uploaded',sent)
    }
    signal.throwIfAborted()
    step?.('index',sent)
    let saved=false
    await editBook(work,book=>{
      const target=book.chapters.find(c=>c.id===chapter.id)
      if(target && target.url===chapter.url && target.cloud?.batch===chapter.cloud?.batch && cache.owner===authState.userId) {
        target.cloud=cache
        saved=true
      }
      return book
    })
    if(!saved)throw new Error('章節已變更，請重試')
  } catch (error) {
    if(sent)await discard({...cache,count:sent}).then(()=>step?.('rollback',sent),()=>step?.('rollbackFailed',sent))
    throw error
  }
  step?.('committed',sent)
  if(chapter.cloud)await discard(chapter.cloud).catch(()=>{})
  return cache
}

export async function readPage(batch:string,page:number,signal:AbortSignal){
  const parts:Uint8Array[]=[]
  let offset=0
  while(offset<16777216){
    signal.throwIfAborted()
    const part=await nativePhotobook.chapterPart({batch,page,offset})
    const raw=atob(part.bytes)
    if(!raw.length)break
    const bytes=new Uint8Array(raw.length)
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
    parts.push(bytes)
    offset+=bytes.length
    if(part.last)return new Blob(parts)
  }
  throw Error('本機分頁不完整')
}
