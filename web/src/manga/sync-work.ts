import { ApiError, gwCall } from '../api'
import { BRAVE_IMAGE_ENDPOINT, requestImages } from '../photo-browsing/image-search-service'
import { bookSources, editBook, getBook, type Book, type Chapter, type Source } from './library'
import { adapterHint, chapterLink, directSource, mergeEntry, openLicense, publicLookupUrl, requestCatalog, sourceUrl, workUrl, type CatalogEntry, type ChapterScan } from './sources'
import { diagnosticUrl, syncStages, withSyncReport, type StageKey, type SyncJournal } from './sync-diagnostics'

const webEndpoint='https://api.search.brave.com/res/v1/web/search'
const number=(input:unknown)=>typeof input==='number'&&Number.isFinite(input)?input:null
const text=(input:unknown,max=500)=>typeof input==='string'?input.trim().slice(0,max):''
type Hit=Record<string,unknown>
const rows=(input:unknown):Hit[]=>Array.isArray(input)?input.filter(row=>row&&typeof row==='object'&&!Array.isArray(row)):[]
const errorCodes:Record<string,string>={
  no_key:'API_KEY_MISSING',missing:'API_NOT_CONFIGURED',disabled:'API_DISABLED',image_permission:'API_PERMISSION_DENIED',
  auth:'API_PERMISSION_DENIED',quota:'API_QUOTA_EXCEEDED',cap:'API_QUOTA_EXCEEDED',daily:'API_QUOTA_EXCEEDED',
  monthly:'API_QUOTA_EXCEEDED',total:'API_QUOTA_EXCEEDED',network:'CORS_OR_NETWORK_ERROR',image_payload:'INVALID_API_RESPONSE',
}
const baseStats={
  apiCalls:0,apiCallsKnown:true,metadataObtained:false,metadataUpdated:false,titleObtained:false,authorObtained:false,descriptionObtained:false,
  coverCandidates:0,coverEligible:0,coverLoaded:0,coverUpdated:false,coverUrlObtained:false,rawChapters:0,parsedChapters:0,
  validChapterUrls:0,validChapters:0,duplicateChapters:0,excludedChapters:0,newChapters:0,updatedChapters:0,
  beforeChapters:0,savedChapters:0,indexedDbWritten:false,pageRendered:null as boolean|null,fallback:false,
}

async function brave(kind:'web'|'images',query:string,journal:SyncJournal) {
  const stage=kind==='web'?'web':'images'
  const startedAt=Date.now()
  const endpoint=kind==='web'?webEndpoint:BRAVE_IMAGE_ENDPOINT
  let http:number|null=null,gatewayHttp:number|null=null,calls:number|null=null,results:number|null=null,code='',message='',items:Hit[]=[]
  try {
    // 使用現有寫真閘道的 Brave 設定、權限和額度。兩種查詢各最多一次。
    const signal=AbortSignal.timeout(8500)
    const answer=kind==='web'?await gwCall('search',{
      kind:'web',q:query,prefer:'brave',exclude:['serper','serpapi','gemini'],maxCalls:1,count:5,country:'ALL',
    },signal):await requestImages({provider:'brave',q:query,count:8},signal)
    gatewayHttp=200
    const failure=rows(answer?.switched).find(row=>row.provider==='brave')
    http=number(answer?.http_status)??number(failure?.http_status)
    calls=number(answer?.api_calls)
    items=rows(kind==='web'?answer?.results:answer?.items)
    results=number(answer?.raw)??(answer?.ok?items.length:null)
    if(!answer?.ok) {
      const reason=text(failure?.reason,80)
      code=errorCodes[reason]||(http===403||http===401?'API_PERMISSION_DENIED':http?`HTTP_${http}`:'INVALID_API_RESPONSE')
      // 服務端錯誤有時會回傳上游請求細節，僅記錄固定類型，不保存原始回應或憑證。
      message=reason&&errorCodes[reason]?`Brave 回傳 ${reason}`:'Brave 查詢未成功'
    } else if(!items.length) {
      code='EMPTY_SEARCH_RESULTS'
      message='Brave 無可使用的搜尋結果'
    }
  } catch(error) {
    gatewayHttp=error instanceof ApiError&&error.status>0?error.status:null
    code=gatewayHttp===401||gatewayHttp===403?'API_PERMISSION_DENIED':gatewayHttp===429?'API_QUOTA_EXCEEDED':gatewayHttp?
      `HTTP_${gatewayHttp}`:error instanceof DOMException&&error.name==='TimeoutError'?'NETWORK_TIMEOUT':'CORS_OR_NETWORK_ERROR'
    message=gatewayHttp?`搜尋閘道回應 HTTP ${gatewayHttp}`:'搜尋閘道未提供可讀取的 HTTP 回應'
    // 閘道的錯誤訊息可能含上游憑證，不將原始回應寫入診斷。
    journal.error(stage,code,message,error instanceof ApiError?undefined:error)
  }
  const endedAt=Date.now()
  journal.request({stage,engine:'Brave',endpoint,query,startedAt,endedAt,ms:endedAt-startedAt,http,gatewayHttp,calls,results,
    code:code||undefined,message:message||undefined,fallback:true})
  if(code&&!journal.data.errors.some(entry=>entry.stage===stage&&entry.code===code))journal.error(stage,code,message)
  if(calls!==null)journal.data.statistics.apiCalls=Number(journal.data.statistics.apiCalls)+calls
  else journal.data.statistics.apiCallsKnown=false
  await journal.end(stage,code?(code==='EMPTY_SEARCH_RESULTS'?'partial':'failed'):'success',{http,gatewayHttp,calls,results})
  return items
}

function comparable(input:unknown) {
  const url=workUrl(input)
  if(!url)return ''
  const parsed=new URL(url)
  if(/^(?:m\.|www\.)?manhuagui\.com$/.test(parsed.hostname))parsed.hostname='manhuagui.com'
  return parsed.host+parsed.pathname.replace(/\/$/,'')+parsed.search
}
function coverCandidates(items:Hit[],url:string) {
  return items.flatMap(row=>{
    const cover=row.is_cover===true||/(?:封面|表紙|\bcover\b)/i.test([row.title,row.alt_text,row.desc].filter(value=>typeof value==='string').join(' '))
    if(!cover||row.display_allowed!==true||comparable(row.page_url)!==comparable(url))return []
    const license=row.license_url||row.license
    const source=sourceUrl(row.image_url)
    const credit=text(row.author||row.creator)
    if(!source||!publicLookupUrl(source)||!openLicense(license)||String(license).includes('/licenses/')&&!credit)return []
    return [{coverUrl:source,coverLicense:String(license),coverCredit:credit}]
  })
}
async function decodeCover(url:string) {
  const image=new Image()
  image.referrerPolicy='no-referrer'
  image.src=url
  let timer:ReturnType<typeof setTimeout>|undefined
  try {
    await Promise.race([image.decode(),new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new DOMException('封面讀取逾時','TimeoutError')),4500)
    })])
    if(!image.naturalWidth)throw new Error('封面沒有可用的圖片尺寸')
  } finally {clearTimeout(timer);image.removeAttribute('src')}
}

function mergeChapterCandidates(entries:CatalogEntry[]) {
  let duplicate=0,invalid=0,urls=0
  const seen=new Set<string>()
  const accepted=entries.map(entry=>({...entry,chapters:entry.chapters.flatMap(chapter=>{
    const url=sourceUrl(chapter.url)
    if(!url&&!chapter.remotes?.length){invalid++;return []}
    const key=url?chapterLink(url):chapter.id
    if(seen.has(key)){duplicate++;return []}
    seen.add(key)
    if(url)urls++
    return [{...chapter,url:url||undefined}]
  })}))
  return {accepted,duplicate,invalid,urls,count:seen.size}
}
function sumScans(scans:ChapterScan[]) {
  return scans.reduce((out,scan)=>({raw:out.raw+scan.raw,parsed:out.parsed+scan.parsed,invalid:out.invalid+scan.invalid,
    duplicate:out.duplicate+scan.duplicate,excluded:out.excluded+scan.excluded}),{raw:0,parsed:0,invalid:0,duplicate:0,excluded:0})
}
const metadataKeys=['sourceTitle','author','description','genres','publication','latestTitle','sourceUpdated'] as const

export function syncMangaWork(book:Book,sources:Source[],notify:(stage:string)=>void,file?:File,render?:(book:Book)=>Promise<boolean>,allowSearch=true) {
  return withSyncReport(book,async journal=>{
    let databaseVerified=false
    const stats=journal.data.statistics={...baseStats,beforeChapters:book.chapters.length,savedChapters:book.chapters.length}
    const start=(stage:StageKey)=>{notify(syncStages[stage]+'…');return journal.start(stage)}
    const refs=bookSources(book)
    const configured=sources.filter(source=>source.enabled&&refs.some(ref=>ref.sourceId===source.id))
    let count=0,received=0,missingCover=false
    try {
      await start('validate')
      const original=sourceUrl(book.originalUrl||book.url||configured[0]?.url)
      if(!original||!publicLookupUrl(original)) {
        journal.error('validate','SOURCE_NOT_SUPPORTED','作品沒有有效的公開 HTTP／HTTPS 原站網址')
        await journal.end('validate','failed')
        await journal.finish('failed','原站網址驗證失敗')
        return {count,received,missingCover,note:'作品沒有有效的公開原站網址',status:'failed' as const}
      }
      journal.data.source.originalUrl=diagnosticUrl(original)
      await journal.end('validate','success')

      await start('canonical')
      const url=workUrl(book.url||original)
      journal.data.source.canonicalUrl=diagnosticUrl(url)
      journal.data.source.domain=new URL(url).hostname
      await journal.end('canonical','success')

      await start('adapter')
      journal.data.source.adapter=file?'本機 HTML':adapterHint(url)
      await journal.end('adapter','success',{adapter:journal.data.source.adapter})

      await start('source')
      const requested=file?[directSource(url)]:configured.length?configured:refs.length?[]:[directSource(url)]
      const entries:CatalogEntry[]=[]
      const scans:ChapterScan[]=[]
      let sourceFailures=0
      let sourceNote=''
      for(const source of requested) {
        const reply=await requestCatalog(source,file)
        const method=file?'使用者選取的 HTML':'瀏覽器直接讀取原站'
        if(!journal.data.source.methods.includes(method))journal.data.source.methods.push(method)
        if(reply.catalog.adapter)journal.data.source.adapter=reply.catalog.adapter
        const matching=configured.length&&!file
          ?reply.catalog.entries.filter(entry=>refs.some(ref=>ref.sourceId===source.id&&ref.externalId===entry.externalId))
          :reply.catalog.entries.filter(entry=>comparable(entry.url)===comparable(url))
        scans.push(...matching.flatMap(entry=>entry.scan?[entry.scan]:[]))
        entries.push(...matching)
        if(reply.code||!matching.length) {
          sourceFailures++
          sourceNote=reply.message||'未取得與此作品相符的來源資料'
          journal.error('source',reply.code||'SOURCE_NOT_SUPPORTED',sourceNote,reply.error)
        }
        journal.request({stage:'source',engine:method,endpoint:file?'本機 HTML':diagnosticUrl(source.url),startedAt:reply.startedAt,
          endedAt:reply.endedAt,ms:reply.endedAt-reply.startedAt,http:reply.http,calls:Number(reply.attempted),results:reply.http||file?matching.length:null,
          code:reply.code,message:reply.message,redirect:reply.redirect})
        await journal.persist()
      }
      if(!requested.length){sourceNote='作品來源已停用';journal.error('source','SOURCE_NOT_SUPPORTED',sourceNote)}
      await journal.end('source',!entries.length?'failed':sourceFailures?'partial':'success',{works:entries.length,reason:sourceNote})

      await start('metadata')
      const sourceEntry=entries.find(entry=>entry.title)
      await journal.end('metadata',sourceEntry?'success':'partial',{title:!!sourceEntry?.title,
        author:entries.some(entry=>!!entry.author),description:entries.some(entry=>!!entry.description),reason:sourceEntry?'':'原站未提供作品資料'})

      // 限定搜尋精確作品網址。搜尋結果僅提供作品文字，章節索引須由來源實際提供。
      if(!sourceEntry&&allowSearch&&!file) {
        stats.fallback=true
        journal.data.source.methods.push('Brave 網頁搜尋')
        await start('web')
        const parsed=new URL(url)
        const publicPath=new URL(diagnosticUrl(url).replace(/#chapter(?:-\d+)?$/,'')).pathname
        const hits=await brave('web',`site:${parsed.hostname}${publicPath}`,journal)
        const hit=hits.find(item=>comparable(item.url)===comparable(url)&&text(item.title))
        if(hit)entries.push({externalId:url,url,title:text(hit.title,200),description:text(hit.desc),chapters:[]})
        else if(hits.length) {
          journal.error('web','NO_MATCHING_WORK','搜尋結果沒有與原始作品網址相符的資料')
          await journal.end('web','partial',{reason:'搜尋結果沒有與原始作品網址相符的資料'})
        }
      } else {
        await journal.end('web','skipped',{reason:sourceEntry?'已從來源取得作品資料':file?'本機 HTML 同步':'背景檢查不使用搜尋額度'})
      }

      stats.titleObtained=entries.some(entry=>!!entry.title)
      stats.authorObtained=entries.some(entry=>!!entry.author)
      stats.descriptionObtained=entries.some(entry=>!!entry.description)
      stats.metadataObtained=stats.titleObtained||stats.authorObtained||stats.descriptionObtained
      const sourceCover=entries.find(entry=>entry.coverUrl)
      let candidates=sourceCover?[{coverUrl:sourceCover.coverUrl!,coverLicense:sourceCover.coverLicense,coverCredit:sourceCover.coverCredit}]:[]
      if(!book.cover&&!book.coverUrl&&!candidates.length&&allowSearch&&!file) {
        stats.fallback=true
        journal.data.source.methods.push('Brave 圖片搜尋')
        await start('images')
        const chosenTitle=text(entries[0]?.title||book.sourceTitle||book.title,100)
        const query=chosenTitle&&chosenTitle!==new URL(url).hostname?`${chosenTitle} 漫畫 封面`:`site:${new URL(url).hostname}${new URL(diagnosticUrl(url)).pathname} 漫畫封面`
        const hits=await brave('images',query,journal)
        stats.coverCandidates=hits.length
        candidates=coverCandidates(hits,url).slice(0,2)
        if(hits.length&&!candidates.length) {
          journal.error('images','COVER_LICENSE_UNVERIFIED','搜尋結果沒有同作品且具明示展示授權的封面')
          await journal.end('images','partial',{reason:'未驗證封面來源或授權',candidates:hits.length})
        }
      } else {
        stats.coverCandidates=candidates.length
        await journal.end('images','skipped',{reason:book.cover?'保留自訂封面':book.coverUrl?'已有來源封面':candidates.length?'來源已提供授權封面':file?'本機 HTML 同步':'背景檢查不使用搜尋額度'})
      }

      await start('candidates')
      stats.coverEligible=candidates.length
      stats.coverUrlObtained=!!candidates.length
      missingCover=!book.cover&&!book.coverUrl&&!candidates.length
      await journal.end('candidates',candidates.length?'success':missingCover?'partial':'skipped',{eligible:candidates.length,
        reason:missingCover?'沒有已確認授權的封面':book.cover?'保留自訂封面':''})

      await start('index')
      const scan=sumScans(scans)
      stats.rawChapters=scan.raw
      stats.parsedChapters=scan.parsed
      if(!scan.parsed)journal.error('index',scan.raw?'CHAPTER_PARSE_FAILED':'SOURCE_NOT_SUPPORTED',
        scan.raw?'來源提供的章節索引無法解析':'沒有取得可供自動同步的公開章節索引')
      await journal.end('index',scan.parsed?'success':'failed',{raw:scan.raw,parsed:scan.parsed,excluded:scan.excluded})
      await start('links')
      const chapters=mergeChapterCandidates(entries)
      received=chapters.count
      stats.validChapters=received
      stats.validChapterUrls=chapters.urls
      stats.excludedChapters=scan.excluded+scan.invalid+chapters.invalid
      if(scan.invalid||chapters.invalid)journal.error('links','CHAPTER_URL_INVALID','已排除無有效連結或授權頁面的章節')
      await journal.end('links',received?scan.invalid||chapters.invalid?'partial':'success':'not_run',
        {valid:received,urls:chapters.urls,invalid:scan.invalid+chapters.invalid,reason:received?'':'未取得可驗證的章節資料'})
      await start('duplicate')
      stats.duplicateChapters=scan.duplicate+chapters.duplicate
      await journal.end('duplicate',received?'success':'skipped',{removed:stats.duplicateChapters})

      let usableCover:typeof candidates[number]|undefined
      if(!book.cover&&candidates.length) {
        await start('cover')
        for(const candidate of candidates) {
          const startedAt=Date.now()
          let code:string|undefined
          try {
            await decodeCover(candidate.coverUrl)
            usableCover=candidate
            stats.coverLoaded=1
            break
          } catch(error) {
            code='COVER_LOAD_FAILED'
            journal.error('cover',code,'授權封面無法解碼或載入',error)
          } finally {
            const endedAt=Date.now()
            journal.request({stage:'cover',engine:'瀏覽器圖片解碼',endpoint:diagnosticUrl(candidate.coverUrl),startedAt,endedAt,
              ms:endedAt-startedAt,http:null,calls:1,results:code?0:1,code})
            await journal.persist()
          }
        }
        await journal.end('cover',usableCover?'success':'failed',{loaded:stats.coverLoaded})
      } else await journal.end('cover','skipped',{reason:book.cover?'保留自訂封面':'無合格封面候選'})

      const incoming=chapters.accepted
      if(!incoming.length&&!usableCover) {
        const note=`${sourceNote||'沒有取得可更新的作品資料'}。此來源目前無法自動同步章節，可查看原站章節。`
        await journal.finish('failed',note)
        return {count,received,missingCover,note,status:'failed' as const}
      }
      let before=book,after:Book|undefined
      let stage:StageKey='write'
      await start(stage)
      try {
        await editBook(book.id,current=>{
          before=current
          let next=current
          for(const entry of incoming) {
            const chapterRows=file?entry.chapters.filter(chapter=>!current.chapters.some(stored=>
              stored.remotes?.length&&stored.url&&chapterLink(stored.url)===chapterLink(chapter.url))):entry.chapters
            const merge=mergeEntry(next,{...entry,chapters:chapterRows,coverUrl:undefined,coverCredit:undefined,coverLicense:undefined})
            next=merge.book
            count+=merge.count
            stats.updatedChapters=Number(stats.updatedChapters)+merge.updated
          }
          if(usableCover&&!next.cover)next={...next,...usableCover,syncNote:undefined,checked:Date.now()}
          after=next
          return next
        })
        const stored=await getBook(book.id)
        if(!after||!stored)throw new Error('找不到寫入後的作品')
        stats.beforeChapters=before.chapters.length
        stats.savedChapters=stored.chapters.length
        stats.newChapters=count
        stats.coverUpdated=!!usableCover&&stored.coverUrl===usableCover.coverUrl&&stored.coverUrl!==before.coverUrl
        stats.metadataUpdated=metadataKeys.some(key=>JSON.stringify(before[key])!==JSON.stringify(stored[key]))
        stats.indexedDbWritten=true
        databaseVerified=true
        await journal.end('write','success',{before:stats.beforeChapters,after:stats.savedChapters,added:count,updated:stats.updatedChapters,coverUpdated:stats.coverUpdated})
        stage='render'
        if(render) {
          await start(stage)
          stats.pageRendered=await render(stored)
          await journal.end(stage,stats.pageRendered?'success':'skipped',{reason:stats.pageRendered?'':'作品頁已關閉或未顯示'})
        } else await journal.end(stage,'skipped',{reason:'同步由書架執行，詳細頁未開啟'})
      } catch(error) {
        journal.error(stage,stage==='write'?'INDEXEDDB_WRITE_FAILED':'VIEW_UPDATE_FAILED','無法驗證同步結果',error)
        await journal.end(stage,'failed')
        const note=stage==='write'?'IndexedDB 寫入失敗':'已保存資料，作品畫面未能更新'
        await journal.finish('failed',note)
        return {count:stage==='write'?0:count,received,missingCover,note,status:'failed' as const}
      }
      const status=received?(stats.coverLoaded||book.cover||book.coverUrl?'success':'partial'):
        stats.coverUpdated||stats.coverLoaded||stats.metadataUpdated?'partial':'failed'
      const note=!received?`${status==='failed'?'同步失敗，未取得可更新資料':'部分同步完成'} · 此來源目前無法自動同步章節，可查看原站章節。`:undefined
      await journal.finish(status,note||'同步已保存')
      return {count,received,missingCover,note,status}
    } catch(error) {
      const current=journal.data.stages.find(stage=>stage.status==='running')?.id||'validate'
      journal.error(current,'UNKNOWN_ERROR','同步流程發生未預期錯誤',error)
      await journal.finish('failed','同步流程發生未預期錯誤')
      return {count:databaseVerified?count:0,received,missingCover,note:'同步失敗，請查看診斷紀錄',status:'failed' as const}
    }
  })
}

export async function addExternalChapter(book:Book,title:string,input:string,kind:Chapter['kind']) {
  const url=sourceUrl(input)
  if(!url||!publicLookupUrl(url))throw new Error('請輸入有效的公開 HTTP／HTTPS 章節網址')
  await editBook(book.id,current=>{
    const duplicate=current.chapters.some(chapter=>chapter.url&&chapterLink(chapter.url)===chapterLink(url))
    if(duplicate)return current
    return {...current,chapters:[...current.chapters,{id:crypto.randomUUID(),title,url,kind}],updated:Date.now()}
  })
}
