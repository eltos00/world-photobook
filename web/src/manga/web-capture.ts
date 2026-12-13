import type { MangaCaptureResult } from '../android/platform'
import { editBook, type Book, type Chapter } from './library'
import { chapterLink, openLicense, publicLookupUrl, sourceUrl, workUrl } from './sources'
import { diagnosticUrl, withSyncReport } from './sync-diagnostics'

export type CaptureChoice = { url:string; title:string; custom?:string; number?:number }
export type CaptureOptions = { expected?:number; order?:'asc'|'desc'; chapters?:CaptureChoice[] }
const clean=(value:unknown,max:number)=>typeof value==='string'?value.trim().slice(0,max):''
function captureUrl(input:unknown){
  const url=sourceUrl(input)
  if(!url||!url.startsWith('https:')||!publicLookupUrl(url))return ''
  try {
    const {pathname,search,hash}=new URL(url)
    return /token|secret|password|credential|signature|session|auth|api.?key|cookie|expires/i.test(decodeURIComponent(pathname+search+hash))?'':url
  } catch {return ''}
}
export function captureNumber(title:string) {
  const match=title.normalize('NFKC').match(/^(?:第\s*|chapter\s*)(\d+(?:\.\d+)?)/i)
  return match?Number(match[1]):undefined
}
export function mergeCapturedChapters(book:Book, rows:CaptureChoice[], page:string, options:CaptureOptions) {
  const chapters=book.chapters.slice()
  const urls=new Map(chapters.flatMap((chapter,index)=>chapter.url?[[chapterLink(chapter.url),index] as const]:[]))
  const seen=new Set<string>()
  let added=0,updated=0,duplicate=0,unchanged=0,invalid=0,renamed=0
  for(const row of rows) {
    const url=captureUrl(row.url), title=clean(row.title,120), custom=clean(row.custom,120)
    if(!url||!title||!page||new URL(url).origin!==new URL(page).origin) {invalid++;continue}
    const key=chapterLink(url)
    if(seen.has(key)){duplicate++;continue}
    seen.add(key)
    const index=urls.get(key)
    const prior=index===undefined?undefined:chapters[index]
    const customTitle=custom||prior?.customTitle
    const number=Number.isFinite(row.number)?row.number:prior?.customTitle?prior.number:captureNumber(title)
    const next:Chapter={...prior,id:prior?.id||crypto.randomUUID(),url:prior?.url||url,title:customTitle||title,
      number,originalTitle:title,customTitle,collectedFrom:page,collectedAt:prior?.collectedAt||Date.now(),
      kind:prior?.kind||(/^(?:番外|特[別别]|前|後|后)篇/.test(title)?'extra':'serial')}
    if(index===undefined){added++;chapters.push(next)}
    else if(JSON.stringify(prior)===JSON.stringify(next))unchanged++
    else {
      if(prior?.originalTitle&&prior.originalTitle!==title)renamed++
      updated++;chapters[index]=next
    }
  }
  return {book:{...book,chapters,expectedChapterCount:options.expected??book.expectedChapterCount,
    chapterOrder:options.order??book.chapterOrder,updated:added?Date.now():book.updated},added,updated,duplicate,unchanged,invalid,renamed}
}

function loadCover(url:string) {
  return new Promise<boolean>(resolve=>{
    const image=new Image()
    const finish=(loaded:boolean)=>{clearTimeout(timer);image.onload=image.onerror=null;resolve(loaded)}
    const timer=setTimeout(()=>{finish(false);image.removeAttribute('src')},4500)
    image.referrerPolicy='no-referrer'
    image.onload=()=>finish(image.naturalWidth>0&&image.naturalHeight>0)
    image.onerror=()=>finish(false)
    image.src=url
  })
}

export async function saveWebCapture(book:Book,capture:MangaCaptureResult,options:CaptureOptions={}) {
  return withSyncReport(book,async journal=>{
    const {data}=journal
    const state=capture.state||'unavailable'
    const page=captureUrl(capture.page)
    const rows=options.chapters||[]
    const candidates=Array.isArray(capture.links)?capture.links:[]
    const covers=Array.isArray(capture.covers)?capture.covers:[]
    const stats=data.statistics
    const manual=capture.mode==='cover'
    data.source.methods=['Android WebView 本機擷取']
    data.source.adapter='目前作品頁面'
    data.source.canonicalUrl=capture.diagnosticUrl?diagnosticUrl(capture.diagnosticUrl):page?diagnosticUrl(page):''
    if(page)data.source.domain=new URL(page).hostname
    Object.assign(stats,{apiCalls:0,apiCallsKnown:true,nativeWebView:true,pageLoad:capture.loaded||'unknown',
      captureMs:capture.ms||0,captureState:state,scannedLinks:capture.total||0,candidateLinks:candidates.length,
      coverCandidates:covers.length,originalFound:covers.some(item=>item.kind==='original'),
      thumbnailFound:covers.some(item=>item.kind==='thumbnail'),
      originalLoaded:false,thumbnailLoaded:false,expectedChapters:options.expected??book.expectedChapterCount??null,
      validChapters:0,added:0,updated:0,duplicateChapters:capture.excluded?.duplicate||0,savedChapters:book.chapters.length,
      indexedDbWritten:false,coverLoaded:0,coverUpdated:false,coverDisplayed:false})
    await journal.start('source')
    await journal.end('source',state==='ok'?'success':'failed',{reason:state,links:capture.total||0,excluded:capture.excluded||{}})
    if(state!=='ok'||!page){
      journal.error('source',state.toUpperCase().replace(/-/g,'_'),'無法從目前頁面擷取，仍可手動貼上章節連結')
      await journal.finish('failed','目前頁面不可擷取')
      return stats
    }

    // 目錄與封面分開寫入，圖檔失效也不影響章節及原有閱讀狀態。
    const title=clean(capture.title,150)
    const captureTitle=(capture.mode==='work'||capture.mode==='auto')&&title&&book.title===new URL(book.url||page).hostname
    if(options.chapters||captureTitle){
      await journal.start('write')
      try {
        await editBook(book.id,current=>{
          const result=mergeCapturedChapters(current,rows,page,options)
          Object.assign(stats,{validChapters:rows.length-result.invalid-result.duplicate,added:result.added,updated:result.updated,
            sourceNamesChanged:result.renamed,existing:result.unchanged,invalidLinks:result.invalid,
            duplicateChapters:result.duplicate+(capture.excluded?.duplicate||0),savedChapters:result.book.chapters.length})
          if(captureTitle&&current.title===new URL(current.url||page).hostname){
            result.book={...result.book,title,sourceTitle:title}
            stats.metadataUpdated=true
          }
          return result.book
        })
        stats.indexedDbWritten=true
        await journal.end('write','success',{saved:Number(stats.savedChapters)})
      } catch (error) {
        journal.error('write','INDEXEDDB_WRITE_FAILED','無法保存章節連結',error)
        await journal.end('write','failed')
      }
    }
    if(covers.length&&!options.chapters&&(!book.cover&&!book.webCover?.manual||manual)){
      await journal.start('cover')
      for(const item of covers.slice(0,8)){
        const url=captureUrl(item.url)
        if(!url||!manual&&(!openLicense(item.license)||item.license!.includes('/licenses/')&&!item.credit))continue
        if(!await loadCover(url))continue
        stats.coverLoaded=1
        stats.coverDisplayed=true
        stats.coverType=item.kind
        if(item.kind==='original')stats.originalLoaded=true
        if(item.kind==='thumbnail')stats.thumbnailLoaded=true
        try {
          await editBook(book.id,current=>{
            if(!manual&&(current.cover||current.webCover?.manual))return current
            stats.coverUpdated=true
            return {...current,cover:manual?undefined:current.cover,coverUrl:url,coverSource:page,
              coverLicense:openLicense(item.license)?item.license:undefined,
              coverCredit:clean(item.credit,120)||undefined,
              webCover:{kind:item.kind,updatedAt:Date.now(),manual,loaded:true,source:page}}
          })
          if(stats.coverUpdated)stats.indexedDbWritten=true
          break
        } catch(error){journal.error('write','INDEXEDDB_WRITE_FAILED','無法保存封面',error);break}
      }
      if(!stats.coverUpdated)journal.error('cover','COVER_LOAD_OR_SAVE_FAILED','封面無法直接展示或儲存，已保留既有封面')
      await journal.end('cover',stats.coverUpdated?'success':'failed',{loaded:Number(stats.coverLoaded)})
    }
    if(!stats.coverUpdated&&covers.length===0&&(capture.mode==='auto'||capture.mode==='cover'||capture.mode==='work'))
      journal.error('cover','NO_REUSABLE_COVER','目前頁面未提供可用封面')
    const saved=!!stats.coverUpdated||!!stats.indexedDbWritten
    await journal.finish(saved?(data.errors.length?'partial':'success'):options.chapters?'failed':'partial','本機章節與封面擷取')
    return stats
  })
}
