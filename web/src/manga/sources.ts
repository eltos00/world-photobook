import { androidNative } from '../android/platform'
import { loadConverter, norm } from '../query'
import { fetchNativeCatalog, runtimeEnvironment } from '../android/platform'
import { bookSources, makeBook, putBook, putSource, listBooks, editBook, type Book, type Chapter, type Source } from './library'

export function sourceUrl(input: unknown, base?: string) {
  if (typeof input!=='string' || !input.trim()) return ''
  try {
    const url=new URL(input.trim(),base)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return ''
    return url.href
  } catch { return '' }
}
export type CatalogEntry={ externalId:string; title:string; originalTitle?:string; metadataSources?:string[]; url?:string; coverUrl?:string; coverCredit?:string; coverLicense?:string; author?:string; description?:string; genres?:string[]; publication?:string; latestTitle?:string; sourceUpdated?:string; coverUnavailable?:boolean; scan?:ChapterScan; chapters:Chapter[] }
export type ChapterScan={raw:number;parsed:number;invalid:number;duplicate:number;excluded:number}
const chapterScan=():ChapterScan=>({raw:0,parsed:0,invalid:0,duplicate:0,excluded:0})
type Catalog={adapter?:string;scan?:ChapterScan;mode:Source['mode']; entries:CatalogEntry[]; capabilities:string[]; note?:string}
export interface MangaSourceAdapter {
  accepts(type:string, body:string):boolean
  read(source:Source,body:string):Catalog
}
const string=(value:unknown,length=300)=>typeof value==='string'?value.trim().slice(0,length):''
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const rows=(value:unknown)=>Array.isArray(value)?value.filter(record):[]
const boolDenied=(value:Record<string,unknown>)=>value.isAccessibleForFree===false || value.isAccessibleForFree==='false' || value.restricted===true
export const openLicense=(license:unknown)=>typeof license==='string'&&/^https:\/\/creativecommons\.org\/(?:licenses\/(?:by|by-sa)\/4\.0|publicdomain\/(?:zero|mark)\/1\.0)\/?$/i.test(license)
function approvedUrl(value:unknown,base:string) {
  const url=sourceUrl(value,base)
  return url&&new URL(url).origin===new URL(base).origin?url:''
}

export function workUrl(input: unknown, base?: string) {
  const safe=sourceUrl(input,base)
  if(!safe) return ''
  const url=new URL(safe)
  url.hash=''
  if(isManhuaren(url)) {
    url.searchParams.delete('from')
    if(!url.pathname.endsWith('/')) url.pathname+='/'
  }
  if(isManhuagui(url)&&/^\/comic\/\d+$/.test(url.pathname))url.pathname+='/'
  for(const name of Array.from(url.searchParams.keys())) {
    if(/^utm_/i.test(name)||name==='fbclid') url.searchParams.delete(name)
  }
  return url.href
}

export function chapterLink(input:unknown) {
  const url=sourceUrl(input)
  return url?workUrl(url)+new URL(url).hash.replace(/^#p=[1-9]\d{0,4}$/,''):''
}

function isManhuaren(url:URL) {
  return (url.hostname==='www.manhuaren.com'||url.hostname==='manhuaren.com')&&/^\/manhua-[a-z0-9-]+\/?$/i.test(url.pathname)
}

function isManhuagui(url:URL) {
  return /^(?:m\.|www\.)?manhuagui\.com$/i.test(url.hostname)
}

export function chapterNumber(title:string) {
  const match=title.normalize('NFKC').match(/(?:^|第\s*)(\d+(?:\.\d+)?)/)
  return match ? Number(match[1]) : undefined
}

function knownDate(value:unknown) {
  const date=string(value,60)
  return date&&Number.isFinite(Date.parse(date))?date:undefined
}

function readManhuaren(doc:DocumentFragment,source:Source):Catalog {
  const text=(selector:string,length=300)=>string(doc.querySelector(selector)?.textContent,length)
  const title=text('.detail-main-info-title')
  if(!title) return fallback()
  const url=workUrl(source.url)
  const chapters:Chapter[]=[]
  const seen=new Set<string>()
  const scan=chapterScan()
  for(const kind of ['serial','extra'] as const) {
    const section=kind==='serial'?1:3
    for(const node of doc.querySelectorAll(`#detail-list-select-${section} a.chapteritem[href]`)) {
      scan.raw++
      const link=approvedUrl(node.getAttribute('href'),url)
      const name=string(node.textContent)
      if(!name){scan.excluded++;continue}
      scan.parsed++
      if(!link||!/^\/m\d+\/$/.test(new URL(link).pathname)){scan.invalid++;continue}
      if(seen.has(link)){scan.duplicate++;continue}
      seen.add(link)
      chapters.push({id:JSON.stringify([source.id,link]),sourceId:source.id,sourceKey:url,title:name,url:link,kind,number:chapterNumber(name)})
    }
  }
  return {adapter:'manhuaren',scan,mode:'B',capabilities:['作品名稱','作者／簡介',...(chapters.length?['章節目錄']:[])],entries:[{
    externalId:url,url,title,chapters,scan,
    author:text('.detail-main-info-author a'),
    description:text('.detail-desc',4000),
    genres:[...doc.querySelectorAll('.detail-main-info-class a')].map(node=>string(node.textContent,50)).filter(Boolean),
    publication:text('.detail-list-title-1',70),
    latestTitle:text('.detail-list-title-2'),
    sourceUpdated:text('.detail-list-title-3',70),
    coverUnavailable:!!doc.querySelector('.detail-main-cover img[src]'),
  }]}
}

const feed: MangaSourceAdapter={
  accepts:(type)=>type.includes('json'),
  read(source,body){
    const data:unknown=JSON.parse(body)
    if (!record(data)||data.format!=='wp-manga-v1'||boolDenied(data)) return fallback()
    const entries:CatalogEntry[]=[]
    const seen=new Set<string>()
    for(const work of rows(data.works)){
      const externalId=string(work.id)
      const title=string(work.title)
      if (!externalId||!title||seen.has(externalId)||boolDenied(work)) continue
      seen.add(externalId)
      const licensed=work.displayAllowed===true&&openLicense(work.license)&&
        (!String(work.license).includes('/licenses/')||!!string(work.author))
      const chapters:Chapter[]=[]
      const scan=chapterScan()
      const chapterIds=new Set<string>()
      if(Array.isArray(work.chapters))scan.raw+=work.chapters.length
      for(const chapter of rows(work.chapters)){
        const id=string(chapter.id), name=string(chapter.title)
        if (!id||!name||boolDenied(chapter)){scan.excluded++;continue}
        scan.parsed++
        if(chapterIds.has(id)){scan.duplicate++;continue}
        chapterIds.add(id)
        const remote=Array.isArray(chapter.pages)&&chapter.pages.length<=1500&&licensed&&chapter.displayAllowed!==false
          ? chapter.pages.map(url=>approvedUrl(url,source.url)) : []
        const url=approvedUrl(chapter.url,source.url)
        if(!url&&!(remote.length&&remote.every(Boolean))){scan.invalid++;continue}
        const date=string(chapter.date,60)
        chapters.push({id:JSON.stringify([source.id,externalId,id]),sourceId:source.id,sourceKey:externalId,title:name,url:url||undefined,
          kind:chapter.kind==='extra'?'extra':'serial',number:typeof chapter.number==='number'&&Number.isFinite(chapter.number)?chapter.number:chapterNumber(name),
          date:knownDate(date),remotes:remote.length&&remote.every(Boolean)?remote:undefined})
      }
      entries.push({externalId,title,url:approvedUrl(work.url,source.url)||source.url,author:string(work.author)||undefined,
        description:string(work.description,4000)||undefined,genres:Array.isArray(work.genres)?work.genres.map(x=>string(x,50)).filter(Boolean):[],
        originalTitle:string(work.originalTitle)||undefined,publication:string(work.status,70)||undefined,coverUrl:licensed?approvedUrl(work.cover,source.url)||undefined:undefined,
        coverCredit:licensed?string(work.author):undefined,coverLicense:licensed?string(work.license):undefined,
        coverUnavailable:!!work.cover&&!licensed,latestTitle:string(work.latestTitle)||undefined,sourceUpdated:knownDate(work.dateModified),chapters,scan})
    }
    if(!entries.length) return fallback()
    const chapterRows=entries.flatMap(x=>x.chapters)
    const canRead=chapterRows.some(x=>x.remotes?.length)
    const capabilities=['作品搜尋','作品名稱']
    if(entries.some(x=>x.author||x.description)) capabilities.push('作者／簡介')
    if(entries.some(x=>x.coverUrl)) capabilities.push('封面')
    if(chapterRows.length) capabilities.push('章節目錄')
    if(chapterRows.some(x=>x.date)) capabilities.push('更新日期')
    if(canRead) capabilities.push('授權圖片及頁序')
    return {adapter:'wp-manga-v1',mode:canRead?'A':'B',entries,capabilities}
  },
}

const html: MangaSourceAdapter={
  accepts:(type)=>type.includes('html'),
  read(source,body) {
    if (/cf-challenge|paywall-overlay|subscribe to continue reading|登入後即可閱讀/i.test(body)) return fallback()
    const template=document.createElement('template')
    template.innerHTML=body
    const doc=template.content
    if (/nosnippet|noarchive/i.test(doc.querySelector('meta[name="robots"]')?.getAttribute('content')||'')) return fallback()
    if(isManhuaren(new URL(source.url))) return readManhuaren(doc,source)
    const metadata=rows([...doc.querySelectorAll('script[type="application/ld+json"]')].slice(0,12).flatMap(node=>{
      try {
        const value=JSON.parse(node.textContent||'')
        return Array.isArray(value)?value:[value,...(Array.isArray(value?.['@graph'])?value['@graph']:[])]
      } catch { return [] }
    }))
    const work=metadata.find(node=>[node['@type']].flat().some(type=>typeof type==='string'&&/(?:^|\/)(ComicSeries|ComicStory|BookSeries|Book)$/.test(type)))
    if (!work||boolDenied(work)) return fallback()
    const title=string(work.name)
    if (!title) return fallback()
    const graph=new Map(metadata.flatMap(node=>{
      const id=string(node['@id'])
      return id?[[id,node] as const]:[]
    }))
    const resolvePart=(part:unknown)=>{
      const id=typeof part==='string'?part:record(part)?string(part['@id']):''
      return id&&graph.has(id)?graph.get(id)!:record(part)?part:undefined
    }
    const parts=[work.hasPart].flat().filter(Boolean).flatMap(part=>{
      const node=resolvePart(part)
      return Array.isArray(node?.itemListElement)?node.itemListElement:[part]
    }).slice(0,3000)
    const scan=chapterScan()
    scan.raw=parts.length
    const chapters=parts.flatMap(part=>{
      const row=resolvePart(part)
      const item=row&&resolvePart(row.item)
      const chapter=item||row
      if(!chapter||boolDenied(chapter)||row&&boolDenied(row)){scan.excluded++;return []}
      const title=string(chapter.name)
      if(!title){scan.excluded++;return []}
      scan.parsed++
      const url=approvedUrl(chapter.url||row?.url||chapter['@id'],source.url)
      const explicit=!!(chapter.url||row?.url)
      if(!url||url===source.url||!explicit&&workUrl(url)===workUrl(source.url)){scan.invalid++;return []}
      return [{id:JSON.stringify([source.id,chapterLink(url)]),sourceId:source.id,sourceKey:source.url,title,url,kind:'serial' as const,
        number:chapterNumber(title),date:knownDate(chapter.datePublished)}]
    })
    const image=[work.image].flat().find(item=>record(item)&&openLicense(item.license)&&
      (!String(item.license).includes('/licenses/')||!!string(item.creditText))&&!!approvedUrl(item.contentUrl||item.url,source.url))
    const coverUrl=record(image)?approvedUrl(image.contentUrl||image.url,source.url):undefined
    const authors=[work.author].flat().map(author=>record(author)?string(author.name):string(author)).filter(Boolean)
    return {adapter:'schema.org',scan,mode:'B',entries:[{externalId:source.url,title,description:string(work.description,4000),url:source.url,coverUrl,
      coverUnavailable:!coverUrl&&!!(work.image||doc.querySelector('meta[property="og:image"]')),
      genres:[work.genre].flat().map(genre=>string(genre,50)).filter(Boolean),publication:string(work.creativeWorkStatus,70),sourceUpdated:knownDate(work.dateModified),
      coverCredit:record(image)?string(image.creditText):undefined,coverLicense:record(image)?string(image.license):undefined,
      author:authors.join('、'),chapters,scan}],capabilities:['作品名稱',...(coverUrl?['封面']:[]),...(chapters.length?['章節目錄']:[])]}
  },
}

function fallback(note='此來源可保存網址並開啟原站'): Catalog { return {mode:'C',entries:[],capabilities:[],note} }
const maxSourceBytes=1_250_000
const limits=new Map<string,{at:number,result:Promise<Catalog>}>()
export type CatalogTransport='file'|'android-native'|'pwa-fetch'|'none'
export type NativeCall={ok:boolean;status?:number;ms?:number;bytes?:number;redirect?:string;errorCode?:string}
export type CatalogRequest={catalog:Catalog;startedAt:number;endedAt:number;http:number|null;attempted:boolean;code?:string;message?:string;redirect:string;error?:unknown;
  transport:CatalogTransport;pluginAvailable?:boolean;nativeCall?:NativeCall}
export async function requestCatalog(source:Source,file?:File):Promise<CatalogRequest> {
  const startedAt=Date.now()
  const runtime=runtimeEnvironment()
  let http:number|null=null,redirect='unknown',attempted=false
  let transport:CatalogTransport='none',nativeCall:NativeCall|undefined
  const finish=(catalog:Catalog,code?:string,error?:unknown):CatalogRequest=>
    ({catalog,startedAt,endedAt:Date.now(),http,attempted,code,message:catalog.note,redirect,error,
      transport,pluginAvailable:runtime.pluginAvailable,nativeCall})
  const fail=(code:string,note:string,error?:unknown)=>finish(fallback(note),code,error)
  const url=sourceUrl(source.url)
  if(!url||!source.enabled) return fail('SOURCE_NOT_SUPPORTED','來源網址無效或未啟用')
  // 傳輸選擇優先序：使用者 HTML 檔案 > Android 原生公開目錄讀取 > PWA／瀏覽器 fetch。
  if(file) {
    transport='file'
    redirect='not_applicable'
    if(file.size>maxSourceBytes)return fail('SOURCE_TOO_LARGE','HTML 檔案超出 1.25 MB 上限')
    try {return finish(html.read(source,await file.text()))}
    catch(error){return fail('CHAPTER_PARSE_FAILED','無法讀取 HTML 檔案',error)}
  }
  if(!publicLookupUrl(url))return fail('SOURCE_NOT_SUPPORTED','請使用公開來源網址')
  if(runtime.kind==='android') {
    transport='android-native'
    if(!runtime.pluginAvailable) {
      // Android 環境不得默默退回瀏覽器 fetch；明確回報並改以原站閱讀模式開啟。
      redirect='not_applicable'
      nativeCall={ok:false,errorCode:'plugin-unavailable'}
      return fail('NATIVE_PLUGIN_UNAVAILABLE','Android 原生外掛（Photobook）不可用，未改用瀏覽器讀取原站；將以原站閱讀模式開啟，請更新或重新安裝 App 後再同步目錄')
    }
    attempted=true
    let result:Awaited<ReturnType<typeof fetchNativeCatalog>>
    try {result=await fetchNativeCatalog(url)}
    catch(error) {
      const nativeCode=record(error)&&typeof error.code==='string'?error.code:'unknown'
      nativeCall={ok:false,errorCode:nativeCode}
      if(nativeCode==='timeout')return fail('NETWORK_TIMEOUT','Android 原生讀取原站逾時',error)
      if(nativeCode==='too-large')return fail('SOURCE_TOO_LARGE','可讀取的來源資料超出大小上限',error)
      if(nativeCode==='invalid-url')return fail('SOURCE_NOT_SUPPORTED','原站網址不支援 Android 原生讀取，將以原站閱讀模式開啟',error)
      if(nativeCode==='network')return fail('NATIVE_NETWORK_ERROR','Android 原生讀取原站失敗，網路連線中斷',error)
      return fail('NATIVE_CATALOG_FAILED','Android 原生讀取原站失敗，將以原站閱讀模式開啟',error)
    }
    http=result.status
    redirect=result.redirect
    nativeCall={ok:true,status:result.status,ms:result.ms,bytes:result.bytes,redirect:result.redirect}
    if(result.redirect==='blocked'||result.status>=300&&result.status<400)
      return fail('REDIRECT_FAILED','原站要求重新導向，請改用最終作品網址')
    if(result.status<200||result.status>=300)
      return fail(`HTTP_${result.status}`,`原站回應 HTTP ${result.status}`)
    if(result.bytes>maxSourceBytes)return fail('SOURCE_TOO_LARGE','可讀取的來源資料超出大小上限')
    // 原生契約不提供 x-robots-tag；html adapter 仍檢查 meta robots 的 nosnippet/noarchive。
    const adapter=[feed,html].find(item=>item.accepts(result.contentType||'',result.body||''))
    if(!adapter||result.body===undefined)return fail('SOURCE_NOT_SUPPORTED','原站回傳的資料格式沒有相容模組')
    try {
      const catalog=adapter.read(source,result.body)
      return catalog.entries.length?finish(catalog):fail('SOURCE_NOT_SUPPORTED',catalog.note||'來源未提供可辨識的作品資料')
    } catch(error) {return fail('CHAPTER_PARSE_FAILED','來源作品資料格式有誤',error)}
  }
  transport='pwa-fetch'
  let response:Response
  try {
    attempted=true
    response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)})
  } catch(error) {
    return error instanceof DOMException&&error.name==='TimeoutError'
      ?fail('NETWORK_TIMEOUT','讀取原站逾時',error)
      :fail('CORS_OR_NETWORK_ERROR','瀏覽器無法跨網域讀取原站資料，或網路連線中斷',error)
  }
  if(response.type==='opaqueredirect'||response.status>=300&&response.status<400){
    redirect='blocked'
    return fail('REDIRECT_FAILED','原站要求重新導向，請改用最終作品網址')
  }
  redirect='none'
  http=response.status
  if(!response.ok)return fail(`HTTP_${response.status}`,`原站回應 HTTP ${response.status}`)
  if(!response.body||/nosnippet|noarchive/i.test(response.headers.get('x-robots-tag')||''))
    return fail('SOURCE_NOT_SUPPORTED','來源限制讀取或保存作品資料')
  const read=response.body.getReader(), decoder=new TextDecoder()
  let body='',bytes=0
  try {
    while(true) {
      const item=await read.read()
      if(item.done)break
      bytes+=item.value.byteLength
      if(bytes>maxSourceBytes)return fail('SOURCE_TOO_LARGE','可讀取的來源資料超出大小上限')
      body+=decoder.decode(item.value,{stream:true})
    }
    body+=decoder.decode()
  } catch(error) {
    return error instanceof DOMException&&(error.name==='TimeoutError'||error.name==='AbortError')
      ?fail('NETWORK_TIMEOUT','讀取原站內容逾時',error):fail('CORS_OR_NETWORK_ERROR','原站內容讀取中斷',error)
  } finally {await read.cancel().catch(()=>undefined)}
  const adapter=[feed,html].find(item=>item.accepts(response.headers.get('content-type')||'',body))
  if(!adapter)return fail('SOURCE_NOT_SUPPORTED','原站回傳的資料格式沒有相容模組')
  try {
    const catalog=adapter.read(source,body)
    return catalog.entries.length?finish(catalog):fail('SOURCE_NOT_SUPPORTED',catalog.note||'來源未提供可辨識的作品資料')
  } catch(error) {return fail('CHAPTER_PARSE_FAILED','來源作品資料格式有誤',error)}
}
export async function fetchCatalog(source:Source) {return (await requestCatalog(source)).catalog}

export function publicLookupUrl(url:string) {
  const host=new URL(url).hostname
  return host.includes('.')&&!/^(?:\d+\.){3}\d+\.?$|(?:\.localhost|\.local|\.internal)\.?$/i.test(host)
}
export function adapterHint(url:string) {
  const parsed=new URL(url)
  if(isManhuaren(parsed))return 'manhuaren'
  if(isManhuagui(parsed))return 'manhuagui（無公開章節相容模組）'
  return 'wp-manga-v1 / schema.org'
}

export function mergeEntry(book:Book,entry:CatalogEntry) {
  const chapters=book.chapters.slice()
  const ids=new Map(chapters.map((chapter,index)=>[chapter.id,index]))
  const links=new Map(chapters.flatMap((chapter,index)=>chapter.url?[[chapterLink(chapter.url),index] as const]:[]))
  let count=0,updated=0
  for(const chapter of entry.chapters) {
    const link=chapterLink(chapter.url)
    const index=ids.get(chapter.id)??(link?links.get(link):undefined)
    if(index!==undefined) {
      const stored=chapters[index]
      const next={...stored,...chapter,id:stored.id,local:stored.local,added:stored.added}
      if(JSON.stringify(stored)!==JSON.stringify(next))updated++
      chapters[index]=next
    } else {
      ids.set(chapter.id,chapters.length)
      if(link) links.set(link,chapters.length)
      chapters.push({...chapter,added:book.checked!==undefined||book.chapters.length>0})
      count++
    }
  }
  return {book:{...book,chapters,sourceTitle:entry.title,originalTitle:entry.originalTitle||book.originalTitle,metadataSources:[...new Set([...(book.metadataSources||[]),...(entry.metadataSources||[])])],latestTitle:entry.latestTitle||book.latestTitle,
    sourceUpdated:entry.sourceUpdated||book.sourceUpdated,sourceChapterCount:entry.chapters.length||book.sourceChapterCount,
    author:entry.author||book.author,description:entry.description||book.description,
    genres:entry.genres?.length?entry.genres:book.genres,publication:entry.publication||book.publication,
    coverUrl:book.cover?book.coverUrl:entry.coverUrl||book.coverUrl,
    coverCredit:entry.coverUrl?entry.coverCredit:book.coverCredit,coverLicense:entry.coverUrl?entry.coverLicense:book.coverLicense,
    syncNote:entry.coverUnavailable?'來源有封面，尚未確認展示授權，可自訂封面。':undefined,
    checked:Date.now(),updated:count?Date.now():book.updated,added:(book.added||0)+count},count,updated}
}

export function directSource(url:string):Source {
  return {id:`direct:${new URL(url).origin}`,url,name:new URL(url).hostname,icon:'',enabled:true,mode:'C',order:0}
}

export function chapterSourceEnabled(sourceId:string|undefined,sources:Source[]) {
  return !sourceId||sourceId.startsWith('direct:')||sources.some(source=>source.id===sourceId&&source.enabled)
}

export class MangaSourceService {
  static catalog(source:Source) {
    if(!source.enabled) return Promise.resolve(fallback('來源未啟用'))
    const key=source.id+':'+source.url
    const prior=limits.get(key)
    if(prior&&Date.now()-prior.at<30_000) return prior.result
    const result=fetchCatalog(source)
    limits.set(key,{at:Date.now(),result})
    if (limits.size>50) limits.delete(limits.keys().next().value!)
    return result
  }
  static async inspect(source:Source) {
    const catalog=await this.catalog(source)
    await putSource({...source,mode:catalog.mode,checked:Date.now(),note:catalog.note,capabilities:catalog.capabilities})
    return catalog
  }
  static async search(sources:Source[], query:string) {
    const converter=await loadConverter()
    const normalized=norm(query), simplified=converter.t2s(normalized)
    const results:{book:Book; source:Source}[]=[]
    for (const source of sources.filter(x=>x.enabled)) {
      const catalog=await this.catalog(source)
      for (const work of catalog.entries) {
        const text=norm([work.title,work.author,work.description,...(work.genres||[])].join(' '))
        if (text.includes(normalized)||converter.t2s(text).includes(simplified)) results.push({source,book:{...makeBook(work.title),...work,sourceId:source.id,shelf:false}})
      }
    }
    return results
  }
  static async preview(input:string,file?:File) {
    const url=workUrl(input)
    const originalUrl=sourceUrl(input)
    if(!url) return {url,originalUrl,note:'請輸入有效的 HTTP 或 HTTPS 作品網址。'}
    const source=directSource(url)
    let catalog:Catalog
    if(file) {
      if(file.size>maxSourceBytes) return {url,originalUrl,note:'HTML 檔案超出 1.25 MB 上限。'}
      try { catalog=html.read(source,await file.text()) }
      catch { return {url,originalUrl,note:'無法讀取 HTML 檔案。'} }
    } else catalog=await this.catalog(source)
    const matches=catalog.entries.filter(entry=>workUrl(entry.url)===url)
    const entry=matches.length===1?matches[0]:catalog.entries.length===1?catalog.entries[0]:undefined
    return {url,originalUrl,entry,note:entry?undefined:catalog.note||'來源沒有可辨識的單一作品資料，可手動儲存原站網址。'}
  }
  static async saveWork(url:string,title:string,entry?:CatalogEntry) {
    const originalUrl=sourceUrl(url)
    const canonical=workUrl(entry?.url||originalUrl)
    const existing=(await listBooks()).find(book=>!!canonical&&workUrl(book.url)===canonical)
    if(existing) {
      await editBook(existing.id,current=>({...(entry?mergeEntry(current,entry).book:current),shelf:true,originalUrl:originalUrl||current.originalUrl}))
      return existing.id
    }
    const book={...makeBook(title),url:canonical,originalUrl,chapterOrder:'desc' as const}
    await putBook(entry?mergeEntry(book,entry).book:book)
    return book.id
  }
  static async syncWork(book:Book,sources:Source[],stage:(text:string)=>void,file?:File,render?:(current:Book)=>Promise<boolean>,allowSearch=true,task?:import('./sync-diagnostics').SyncTask,forceSource=false) {
    const {syncMangaWork}=await import('./sync-work')
    return syncMangaWork(book,sources,stage,file,render,allowSearch&&!androidNative,task,forceSource)
  }
  static async updates(sources:Source[],only?:string,progress?:(status:string)=>void,includeDirect=true) {
    const books=(await listBooks()).filter(book=>book.shelf&&(!only||book.id===only)&&
      (bookSources(book).some(ref=>sources.some(source=>source.enabled&&source.id===ref.sourceId))||(includeDirect&&!!book.url&&!bookSources(book).length)))
    let count=0,synced=0,partial=0,failed=0
    const lastOrigin=new Map<string,number>()
    for(const [index,book] of books.entries()) {
      const url=sourceUrl(book.url)
      if(url) {
        const origin=new URL(url).origin
        const wait=800-(Date.now()-(lastOrigin.get(origin)||0))
        if(wait>0) await new Promise(resolve=>setTimeout(resolve,wait))
        lastOrigin.set(origin,Date.now())
      }
      progress?.(`同步 ${index+1}／${books.length} · ${book.title}`)
      try {
        const result=await this.syncWork(book,sources,()=>{},undefined,undefined,includeDirect)
        count+=result.count
        if(result.status==='failed') failed++
        else if(result.status==='partial') partial++
        else synced++
      } catch { failed++ }
    }
    return {count,synced,partial,failed}
  }
}
