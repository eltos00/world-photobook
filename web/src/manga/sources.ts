import { loadConverter, norm } from '../query'
import { bookSources, makeBook, putSource, listBooks, editBook, type Book, type Chapter, type Source } from './library'

export function sourceUrl(input: unknown, base?: string) {
  if (typeof input!=='string' || !input.trim()) return ''
  try {
    const url=new URL(input.trim(),base)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return ''
    return url.href
  } catch { return '' }
}
type CatalogEntry={ externalId:string; title:string; url?:string; coverUrl?:string; author?:string; description?:string; genres?:string[]; publication?:string; chapters:Chapter[] }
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
          date:Number.isFinite(Date.parse(date))?date:undefined,remotes:remote.length&&remote.every(Boolean)?remote:undefined})
      }
      entries.push({externalId,title,url:approvedUrl(work.url,source.url)||source.url,author:string(work.author)||undefined,
        description:string(work.description,4000)||undefined,genres:Array.isArray(work.genres)?work.genres.map(x=>string(x,50)).filter(Boolean):[],
        publication:string(work.status,70)||undefined,coverUrl:licensed?approvedUrl(work.cover,source.url)||undefined:undefined,chapters})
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
      return [{id:JSON.stringify([source.id,url]),sourceId:source.id,sourceKey:source.url,title,url,date:string(part.datePublished)||undefined}]
    })
    return {mode:'B',entries:[{externalId:source.url,title,description:string(work.description,4000),url:source.url,
      author:record(work.author)?string(work.author.name):string(work.author),chapters}], capabilities:['作品名稱',...(chapters.length?['章節目錄']:[])]}
  },
}

function fallback(note='此來源可保存網址並開啟原站'): Catalog { return {mode:'C',entries:[],capabilities:[],note} }
const limits=new Map<string,{at:number,result:Promise<Catalog>}>()
async function fetchCatalog(source:Source) {
  const url=sourceUrl(source.url)
  if (!url||!source.enabled) return fallback('來源未啟用')
  try {
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!response.ok||!response.body||/nosnippet|noarchive/i.test(response.headers.get('x-robots-tag')||'')) return fallback()
    const read=response.body.getReader()
    const decoder=new TextDecoder()
    let body='',bytes=0
    try {
      while(true){
        const item=await read.read()
        if(item.done) break
        bytes+=item.value.byteLength
        if(bytes>1_250_000) return fallback('可讀取的來源資料超出大小上限')
        body+=decoder.decode(item.value,{stream:true})
      }
      body+=decoder.decode()
    } finally {await read.cancel().catch(()=>undefined)}
    const adapter=[feed,html].find(a=>a.accepts(response.headers.get('content-type')||'',body))
    return adapter?.read(source,body)||fallback()
  } catch { return fallback('原站資料無法直接讀取，可開啟原站') }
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
  static async updates(sources:Source[], only?:string) {
    const books=(await listBooks()).filter(x=>x.shelf&&(!only||x.id===only))
    let added=0
    for(const source of sources.filter(x=>x.enabled&&books.some(book=>bookSources(book).some(ref=>ref.sourceId===x.id)))){
      const catalog=await this.inspect(source)
      for(const book of books.filter(x=>bookSources(x).some(ref=>ref.sourceId===source.id))){
        const ids=new Set(bookSources(book).filter(ref=>ref.sourceId===source.id).map(ref=>ref.externalId))
        const records=catalog.entries.filter(entry=>ids.has(entry.externalId))
        await editBook(book.id,current=>{
          const relevant=(chapter:Chapter)=>chapter.sourceId===source.id&&ids.has(chapter.sourceKey||'')
          const replacements=new Map(records.flatMap(entry=>entry.chapters).map(chapter=>[chapter.id,chapter]))
          const chapters=current.chapters.map(chapter=>{
            if(!relevant(chapter)) return chapter
            const updated=replacements.get(chapter.id)
            replacements.delete(chapter.id)
            return updated||{...chapter,remotes:undefined}
          })
          const count=replacements.size
          added+=count
          chapters.push(...replacements.values())
          const primary=records.find(entry=>source.id===current.sourceId&&entry.externalId===current.externalId)
          return {...current,...primary,chapters,checked:Date.now(),added:(current.added||0)+count,updated:count?Date.now():current.updated}
        })
      }
    }
    return added
  }
}
