import { loadConverter, norm } from '../query'
import { bookSources, makeBook, putBook, putSource, listBooks, editBook, type Book, type Chapter, type Source } from './library'

export function sourceUrl(input: unknown, base?: string) {
  if (typeof input!=='string' || !input.trim()) return ''
  try {
    const url=new URL(input.trim(),base)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return ''
    return url.href
  } catch { return '' }
}
export type CatalogEntry={ externalId:string; title:string; url?:string; coverUrl?:string; coverCredit?:string; coverLicense?:string; author?:string; description?:string; genres?:string[]; publication?:string; latestTitle?:string; sourceUpdated?:string; coverUnavailable?:boolean; chapters:Chapter[] }
type Catalog={mode:Source['mode']; entries:CatalogEntry[]; capabilities:string[]; note?:string}
export interface MangaSourceAdapter {
  accepts(type:string, body:string):boolean
  read(source:Source,body:string):Catalog
}
const string=(value:unknown,length=300)=>typeof value==='string'?value.trim().slice(0,length):''
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const rows=(value:unknown)=>Array.isArray(value)?value.filter(record):[]
const boolDenied=(value:Record<string,unknown>)=>value.isAccessibleForFree===false || value.isAccessibleForFree==='false' || value.restricted===true
const openLicense=(license:unknown)=>typeof license==='string'&&/^https:\/\/creativecommons\.org\/(?:licenses\/(?:by|by-sa)\/4\.0|publicdomain\/(?:zero|mark)\/1\.0)\/?$/i.test(license)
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
  for(const name of Array.from(url.searchParams.keys())) {
    if(/^utm_/i.test(name)||name==='fbclid') url.searchParams.delete(name)
  }
  return url.href
}

function isManhuaren(url:URL) {
  return (url.hostname==='www.manhuaren.com'||url.hostname==='manhuaren.com')&&/^\/manhua-[a-z0-9-]+\/?$/i.test(url.pathname)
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
  for(const kind of ['serial','extra'] as const) {
    const section=kind==='serial'?1:3
    for(const node of doc.querySelectorAll(`#detail-list-select-${section} a.chapteritem[href]`)) {
      const link=approvedUrl(node.getAttribute('href'),url)
      const name=string(node.textContent)
      if(!link||!/^\/m\d+\/$/.test(new URL(link).pathname)||!name||seen.has(link)) continue
      seen.add(link)
      chapters.push({id:JSON.stringify([source.id,link]),sourceId:source.id,sourceKey:url,title:name,url:link,kind,number:chapterNumber(name)})
    }
  }
  return {mode:'B',capabilities:['作品名稱','作者／簡介',...(chapters.length?['章節目錄']:[])],entries:[{
    externalId:url,url,title,chapters,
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
      const chapterIds=new Set<string>()
      for(const chapter of rows(work.chapters)){
        const id=string(chapter.id), name=string(chapter.title)
        if (!id||!name||chapterIds.has(id)||boolDenied(chapter)) continue
        chapterIds.add(id)
        const remote=Array.isArray(chapter.pages)&&chapter.pages.length<=1500&&licensed&&chapter.displayAllowed!==false
          ? chapter.pages.map(url=>approvedUrl(url,source.url)) : []
        const url=approvedUrl(chapter.url,source.url)
        const date=string(chapter.date,60)
        chapters.push({id:JSON.stringify([source.id,externalId,id]),sourceId:source.id,sourceKey:externalId,title:name,url:url||undefined,
          kind:chapter.kind==='extra'?'extra':'serial',number:typeof chapter.number==='number'&&Number.isFinite(chapter.number)?chapter.number:chapterNumber(name),
          date:knownDate(date),remotes:remote.length&&remote.every(Boolean)?remote:undefined})
      }
      entries.push({externalId,title,url:approvedUrl(work.url,source.url)||source.url,author:string(work.author)||undefined,
        description:string(work.description,4000)||undefined,genres:Array.isArray(work.genres)?work.genres.map(x=>string(x,50)).filter(Boolean):[],
        publication:string(work.status,70)||undefined,coverUrl:licensed?approvedUrl(work.cover,source.url)||undefined:undefined,
        coverCredit:licensed?string(work.author):undefined,coverLicense:licensed?string(work.license):undefined,
        coverUnavailable:!!work.cover&&!licensed,latestTitle:string(work.latestTitle)||undefined,sourceUpdated:knownDate(work.dateModified),chapters})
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
    return {mode:canRead?'A':'B',entries,capabilities}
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
    const chapters=rows(Array.isArray(work.hasPart)?work.hasPart:[work.hasPart]).flatMap(part=>{
      const title=string(part.name), url=approvedUrl(part.url||part['@id'],source.url)
      if(!title||!url||boolDenied(part)) return []
      return [{id:JSON.stringify([source.id,url]),sourceId:source.id,sourceKey:source.url,title,url,kind:'serial' as const,number:chapterNumber(title),date:knownDate(part.datePublished)}]
    })
    const image=[work.image].flat().find(item=>record(item)&&openLicense(item.license)&&
      (!String(item.license).includes('/licenses/')||!!string(item.creditText))&&!!approvedUrl(item.contentUrl||item.url,source.url))
    const coverUrl=record(image)?approvedUrl(image.contentUrl||image.url,source.url):undefined
    const authors=[work.author].flat().map(author=>record(author)?string(author.name):string(author)).filter(Boolean)
    return {mode:'B',entries:[{externalId:source.url,title,description:string(work.description,4000),url:source.url,coverUrl,
      coverUnavailable:!coverUrl&&!!(work.image||doc.querySelector('meta[property="og:image"]')),
      genres:[work.genre].flat().map(genre=>string(genre,50)).filter(Boolean),publication:string(work.creativeWorkStatus,70),sourceUpdated:knownDate(work.dateModified),
      coverCredit:record(image)?string(image.creditText):undefined,coverLicense:record(image)?string(image.license):undefined,
      author:authors.join('、'),chapters}],capabilities:['作品名稱',...(coverUrl?['封面']:[]),...(chapters.length?['章節目錄']:[])]}
  },
}

function fallback(note='此來源可保存網址並開啟原站'): Catalog { return {mode:'C',entries:[],capabilities:[],note} }
const maxSourceBytes=1_250_000
const limits=new Map<string,{at:number,result:Promise<Catalog>}>()
async function fetchCatalog(source:Source) {
  const url=sourceUrl(source.url)
  if (!url||!source.enabled) return fallback('來源未啟用')
  const host=new URL(url).hostname
  if(!host.includes('.')||/^(?:\d+\.){3}\d+$|(?:\.localhost|\.local|\.internal)\.?$/i.test(host)) return fallback('請使用公開來源網址')
  try {
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!response.ok) return fallback(`原站回應 HTTP ${response.status}，可開啟原站`)
    if(!response.body||/nosnippet|noarchive/i.test(response.headers.get('x-robots-tag')||'')) return fallback('來源限制讀取或保存作品資料，可開啟原站')
    const read=response.body.getReader()
    const decoder=new TextDecoder()
    let body='',bytes=0
    try {
      while(true){
        const item=await read.read()
        if(item.done) break
        bytes+=item.value.byteLength
        if(bytes>maxSourceBytes) return fallback('可讀取的來源資料超出大小上限')
        body+=decoder.decode(item.value,{stream:true})
      }
      body+=decoder.decode()
    } finally {await read.cancel().catch(()=>undefined)}
    const adapter=[feed,html].find(a=>a.accepts(response.headers.get('content-type')||'',body))
    if(!adapter) return fallback('原站回傳的資料格式無法解析，可開啟原站')
    try { return adapter.read(source,body) }
    catch { return fallback('來源作品資料格式有誤，可開啟原站') }
  } catch(error) {
    return fallback(error instanceof DOMException&&error.name==='TimeoutError'
      ? '讀取原站逾時，可稍後重試或開啟原站'
      : '瀏覽器無法跨網域讀取原站資料，或連線、重新導向受限。可開啟原站或選取已儲存的 HTML。')
  }
}

function mergeEntry(book:Book,entry:CatalogEntry) {
  const chapters=book.chapters.slice()
  const ids=new Map(chapters.map((chapter,index)=>[chapter.id,index]))
  const links=new Map(chapters.flatMap((chapter,index)=>chapter.url?[[workUrl(chapter.url),index] as const]:[]))
  let count=0
  for(const chapter of entry.chapters) {
    const link=workUrl(chapter.url)
    const index=ids.get(chapter.id)??(link?links.get(link):undefined)
    if(index!==undefined) {
      const stored=chapters[index]
      chapters[index]={...stored,...chapter,id:stored.id,local:stored.local,added:stored.added}
    } else {
      ids.set(chapter.id,chapters.length)
      if(link) links.set(link,chapters.length)
      chapters.push({...chapter,added:book.checked!==undefined||book.chapters.length>0})
      count++
    }
  }
  return {book:{...book,chapters,sourceTitle:entry.title,latestTitle:entry.latestTitle||book.latestTitle,
    sourceUpdated:entry.sourceUpdated||book.sourceUpdated,sourceChapterCount:entry.chapters.length,
    author:entry.author||book.author,description:entry.description||book.description,
    genres:entry.genres?.length?entry.genres:book.genres,publication:entry.publication||book.publication,
    coverUrl:book.cover?book.coverUrl:entry.coverUrl||(entry.coverUnavailable?undefined:book.coverUrl),
    coverCredit:entry.coverUrl?entry.coverCredit:book.coverCredit,coverLicense:entry.coverUrl?entry.coverLicense:book.coverLicense,
    syncNote:entry.coverUnavailable?'來源有封面，尚未確認展示授權，可自訂封面。':undefined,
    checked:Date.now(),updated:count?Date.now():book.updated,added:(book.added||0)+count},count}
}

function directSource(url:string):Source {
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
    if(!url) return {url,note:'請輸入有效的 HTTP 或 HTTPS 作品網址。'}
    const source=directSource(url)
    let catalog:Catalog
    if(file) {
      if(file.size>maxSourceBytes) return {url,note:'HTML 檔案超出 1.25 MB 上限。'}
      try { catalog=html.read(source,await file.text()) }
      catch { return {url,note:'無法讀取 HTML 檔案。'} }
    } else catalog=await this.catalog(source)
    const matches=catalog.entries.filter(entry=>workUrl(entry.url)===url)
    const entry=matches.length===1?matches[0]:catalog.entries.length===1?catalog.entries[0]:undefined
    return {url,entry,note:entry?undefined:catalog.note||'來源沒有可辨識的單一作品資料，可手動儲存原站網址。'}
  }
  static async saveWork(url:string,title:string,entry?:CatalogEntry) {
    const canonical=workUrl(entry?.url||url)
    const existing=(await listBooks()).find(book=>!!canonical&&workUrl(book.url)===canonical)
    if(existing) {
      await editBook(existing.id,current=>({...(entry?mergeEntry(current,entry).book:current),shelf:true}))
      return existing.id
    }
    const book={...makeBook(title),url:canonical,chapterOrder:'desc' as const}
    await putBook(entry?mergeEntry(book,entry).book:book)
    return book.id
  }
  static async syncWork(book:Book,sources:Source[],stage:(text:string)=>void,file?:File) {
    stage('正在取得作品資料…')
    const records=bookSources(book)
    const configured=sources.filter(source=>source.enabled&&records.some(ref=>ref.sourceId===source.id))
    if(!file&&records.length&&!configured.length) return {count:0,note:'作品來源未啟用'}
    let entries:CatalogEntry[]=[]
    let note:string|undefined
    if(configured.length&&!file) {
      for(const source of configured) {
        const catalog=await this.catalog(source)
        entries.push(...catalog.entries.filter(entry=>records.some(ref=>ref.sourceId===source.id&&ref.externalId===entry.externalId)))
        note=catalog.note||note
      }
    } else if(book.url) {
      const preview=await this.preview(book.url,file)
      entries=preview.entry?[preview.entry]:[]
      note=preview.note
    }
    if(!entries.length) return {count:0,note:note||'來源未提供相符的作品資料'}
    if(file&&records.length) {
      // A local saved page can supplement links without replacing configured reader sources.
      entries=entries.map(entry=>({...entry,chapters:entry.chapters.filter(chapter=>!book.chapters.some(stored=>stored.remotes?.length&&workUrl(stored.url)===workUrl(chapter.url)))}))
    }
    stage('正在檢查封面資料…')
    const missingCover=entries.some(entry=>entry.coverUnavailable)
    stage('正在同步章節…')
    let count=0
    await editBook(book.id,current=>{
      let updated=current
      for(const entry of entries) {
        const merged=mergeEntry(updated,entry)
        count+=merged.count
        updated=merged.book
      }
      return updated
    })
    return {count,received:entries.reduce((total,entry)=>total+entry.chapters.length,0),missingCover,note:undefined}
  }
  static async updates(sources:Source[],only?:string,progress?:(status:string)=>void,includeDirect=true) {
    const books=(await listBooks()).filter(book=>book.shelf&&(!only||book.id===only)&&
      (bookSources(book).some(ref=>sources.some(source=>source.enabled&&source.id===ref.sourceId))||(includeDirect&&!!book.url&&!bookSources(book).length)))
    let count=0,synced=0,failed=0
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
        const result=await this.syncWork(book,sources,()=>{})
        count+=result.count
        if(result.note) failed++
        else synced++
      } catch { failed++ }
    }
    return {count,synced,failed}
  }
}
