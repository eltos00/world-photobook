import { ApiError, gwCall } from '../api'
import { BRAVE_IMAGE_ENDPOINT } from '../photo-browsing/image-search-service'
import { bookSources, editBook, getBook, type Book, type Chapter, type Progress, type Source } from './library'
import { adapterHint, chapterLink, directSource, mergeEntry, openLicense, publicLookupUrl, requestCatalog, sourceUrl, workUrl, type CatalogEntry, type ChapterScan } from './sources'
import { identity, publicMangaMetadata } from './public-metadata'
import { diagnosticUrl, syncStages, withSyncReport, type SearchTrace, type StageKey, type SyncJournal, type SyncTask, type SyncTaskResult } from './sync-diagnostics'
import { runtimeEnvironment } from '../android/platform'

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

const knownWebFields=new Set(['url','page_url','title','desc','description','snippet','host','age','lang','thumb','type','provider','chapter_index','author','originalTitle','genres','publication'])
const knownImageFields=new Set(['title','desc','alt_text','article_title','image_url','page_url','thumb','thumb_url','host','source','provider','width','height','display_allowed','is_cover','license','license_url','author','creator'])
function validResultUrl(input:unknown) {
  const url=sourceUrl(input)
  if(!url||!publicLookupUrl(url))return ''
  const parsed=new URL(url)
  if([...parsed.searchParams.keys()].some(key=>/token|secret|password|credential|signature|session|auth|api[_-]?key|sig|expires/i.test(key)))return ''
  return url
}
function traceUrl(url:string) {return url?diagnosticUrl(url):''}

async function brave(kind:'web'|'images',query:string,journal:SyncJournal) {
  const stage=kind==='web'?'web':'images'
  const startedAt=Date.now()
  const endpoint=kind==='web'?webEndpoint:BRAVE_IMAGE_ENDPOINT
  let http:number|null=null,gatewayHttp:number|null=null,calls:number|null=null,results:number|null=null,gatewayCount:number|null=null
  let code='',message='',items:Hit[]=[],resultFields:string[]=[],envelopeFields:string[]=[]
  const filtered:Record<string,number>={}
  try {
    // 讀取現有閘道原始陣列，保留閘道回傳數量與前端解析結果的差異。
    const signal=AbortSignal.timeout(8500)
    const answer=await gwCall('search',{kind,q:query,prefer:'brave',exclude:['serper','serpapi','gemini'],maxCalls:1,count:kind==='web'?5:8,country:'ALL'},signal)
    gatewayHttp=200
    const failure=rows(answer?.switched).find(row=>row.provider==='brave')
    http=number(answer?.http_status)??number(failure?.http_status)
    calls=number(answer?.api_calls)
    const payload=kind==='web'?answer?.results:answer?.items
    gatewayCount=Array.isArray(payload)?payload.length:null
    items=rows(payload)
    results=number(answer?.raw)
    const allowed=kind==='web'?knownWebFields:knownImageFields
    resultFields=[...new Set(items.flatMap(item=>Object.keys(item)))].filter(key=>allowed.has(key)).sort()
    envelopeFields=Object.keys(answer||{}).filter(key=>['ok','raw','results','items','response_type','api_calls','hidden','http_status','provider','switched'].includes(key))
    for(const [reason,count] of Object.entries(answer?.hidden||{})) {
      if(/^[a-z0-9_]{1,40}$/.test(reason)&&typeof count==='number'&&count>=0)filtered[reason]=count
    }
    if(!answer?.ok) {
      const reason=text(failure?.reason,80)
      code=errorCodes[reason]||(http===403||http===401?'API_PERMISSION_DENIED':http?`HTTP_${http}`:'INVALID_API_RESPONSE')
      message=reason&&errorCodes[reason]?`Brave 回傳 ${reason}`:'Brave 查詢未成功'
    } else if(gatewayCount===null||(gatewayCount>0&&!items.length)) {
      code='SEARCH_RESULT_PARSE_FAILED';message='搜尋閘道回應缺少可解析的結果陣列'
    } else if(gatewayCount===0) {
      code=results===0?'SEARCH_NO_RESULTS':results!==null&&results>0?'SEARCH_NO_ELIGIBLE_RESULTS':'SEARCH_RESULT_PARSE_FAILED'
      message=results===0?'Brave 原始回傳零筆':results!==null&&results>0?'Brave 有回傳資料，但閘道未提供可採用的項目':'閘道沒有回傳原始搜尋筆數'
    }
  } catch(error) {
    gatewayHttp=error instanceof ApiError&&error.status>0?error.status:null
    code=gatewayHttp===401||gatewayHttp===403?'API_PERMISSION_DENIED':gatewayHttp===429?'API_QUOTA_EXCEEDED':gatewayHttp?
      `HTTP_${gatewayHttp}`:error instanceof DOMException&&error.name==='TimeoutError'?'NETWORK_TIMEOUT':'CORS_OR_NETWORK_ERROR'
    message=gatewayHttp?`搜尋閘道回應 HTTP ${gatewayHttp}`:'搜尋閘道未提供可讀取的 HTTP 回應'
    journal.error(stage,code,message,error instanceof ApiError?undefined:error,{module:'manga/sync-work',function:'brave'})
  }
  const endedAt=Date.now()
  if(calls!==null)journal.data.statistics.apiCalls=Number(journal.data.statistics.apiCalls)+calls
  else journal.data.statistics.apiCallsKnown=false
  if(code&&!journal.data.errors.some(entry=>entry.stage===stage&&entry.code===code))journal.error(stage,code,message,undefined,{module:'manga/sync-work',function:'brave'})
  return {items,code,request:{stage,engine:'Brave',endpoint,query,startedAt,endedAt,ms:endedAt-startedAt,http,gatewayHttp,calls,results,
    gatewayCount,parsedCount:0,adoptedCount:0,resultFields,envelopeFields,filtered,code:code||undefined,message:message||undefined,fallback:true} as const}
}

function comparable(input:unknown) {
  const url=workUrl(input)
  if(!url)return ''
  const parsed=new URL(url)
  if(/^(?:m\.|www\.)?manhuagui\.com$/.test(parsed.hostname))parsed.hostname='manhuagui.com'
  if(/^(?:www\.)?manhuaren\.com$/.test(parsed.hostname))parsed.hostname='manhuaren.com'
  return parsed.host+parsed.pathname.replace(/\/$/,'')+parsed.search
}
function pageTitle(title:string) {
  return title.split(/\s+[|｜–—-]\s+|[|｜]/u)[0].replace(/(?:漫畫|漫画|manga)\s*$/iu,'').trim()
}
function titleMatches(title:string,work:string) {
  return !!identity(work)&&identity(pageTitle(title))===identity(work)
}
type CoverChoice={url:string;title:string;source:string;thumbnail?:string;coverUrl?:string;coverLicense?:string;coverCredit?:string;width?:number;height?:number;reason:string;matchesWork:boolean;duplicateCount?:number}
export type { CoverChoice }
function inspectCover(row:Hit,url:string,title:string,knownSource?:string):CoverChoice {
  const page=validResultUrl(row.page_url),image=validResultUrl(row.image_url)
  const caption=text(row.title,160),article=text(row.article_title,160)
  const cleanTitle=(value:string)=>pageTitle(value.normalize('NFKC'))
    .replace(/(?:漫畫?|漫画?|manga)?\s*(?:封面|表紙|cover)\s*$/iu,'')
    .replace(/\s*(?:\(\s*\d{1,4}\s*\)|第\s*\d{1,4}\s*[卷冊集]|vol\.?\s*\d{1,4})\s*$/iu,'').trim()
  const named=[caption,article,text(row.alt_text,160)].find(value=>titleMatches(cleanTitle(value),title))
  const label=named||caption||article||title
  const matching=!!page&&(comparable(page)===comparable(url)||!!knownSource&&comparable(page)===comparable(knownSource)||!!named)
  const marked=row.is_cover===true||/(?:封面|表紙|\bcover\b)/i.test([row.title,row.alt_text,row.desc].filter(value=>typeof value==='string').join(' '))
  const license=row.license_url||row.license,credit=text(row.author||row.creator)
  const licensed=row.display_allowed===true&&openLicense(license)&&(!String(license).includes('/licenses/')||!!credit)
  const reason=!page||!image?'圖片或來源網址無效':!matching?'無法確認屬於指定作品':!licensed?'未確認展示授權':!marked?'缺少作品封面標示':'已確認授權'
  const eligible=reason==='已確認授權'
  return {url:page,title:label,source:page?new URL(page).hostname:'',reason,matchesWork:matching,width:number(row.width)||undefined,height:number(row.height)||undefined,
    thumbnail:eligible?validResultUrl(row.thumb_url||row.thumb)||image:undefined,coverUrl:eligible?image:undefined,
    coverLicense:eligible?String(license):undefined,coverCredit:eligible?credit:undefined}
}
function groupCoverChoices(candidates:CoverChoice[]) {
  const groups=new Map<string,CoverChoice>()
  const score=(choice:CoverChoice)=>Number(!!choice.coverUrl)*2+Number(choice.matchesWork)
  for(const [index,choice] of candidates.entries()){
    const key=choice.coverUrl?chapterLink(choice.coverUrl):choice.url?comparable(choice.url):`invalid:${index}`
    const previous=groups.get(key)
    const preferred=previous&&score(previous)>=score(choice)?previous:choice
    groups.set(key,{...preferred,duplicateCount:previous?(previous.duplicateCount||0)+1:0})
  }
  return [...groups.values()].sort((a,b)=>score(b)-score(a))
}
function inspectWeb(row:Hit,url:string,title:string):{trace:SearchTrace;entry?:CatalogEntry} {
  const page=validResultUrl(row.url||row.page_url),name=text(row.title,200),summary=text(row.desc||row.description||row.snippet)
  const exact=!!page&&comparable(page)===comparable(url)
  const matches=exact||!!page&&titleMatches(name,title)
  const usable=!!(name||summary)
  const trace={url:traceUrl(page),domain:page?new URL(page).hostname:'',title:name,summary,matchesWork:matches,workInformation:usable,
    publicChapterIndex:null,adopted:false,reason:!page?'網頁網址無效':!matches?'與作品網址或名稱不符':!usable?'沒有可解析的作品資訊':!exact?'同名網頁待核對來源':'可採用原站索引文字'}
  // 只有原站同一作品頁的索引文字可直接採用。跨來源資料須由公開實體資料另行確認漫畫類型。
  return {trace,entry:exact&&usable&&name?{externalId:url,title:pageTitle(name),description:summary,metadataSources:[page],chapters:[]}:undefined}
}
async function reportSearch(journal:SyncJournal,result:Awaited<ReturnType<typeof brave>>,parsed:number,adopted:number) {
  let code=result.code
  if(!code&&!parsed)code='SEARCH_RESULT_PARSE_FAILED'
  else if(!code&&!adopted)code='SEARCH_NO_ELIGIBLE_RESULTS'
  if(code&&!result.code)journal.error(result.request.stage,code,
    code==='SEARCH_RESULT_PARSE_FAILED'?'閘道項目沒有可解析的標題或網址':'已解析搜尋資料，但沒有符合比對或授權條件的項目',
    undefined,{module:'manga/sync-work',function:'reportSearch'})
  journal.request({...result.request,parsedCount:parsed,adoptedCount:adopted,code:code||undefined})
  const {http,gatewayHttp,calls,results,gatewayCount}=result.request
  await journal.end(result.request.stage,code==='SEARCH_NO_ELIGIBLE_RESULTS'?'partial':code?'failed':'success',{http,gatewayHttp,calls,results,gatewayCount,parsed,adopted})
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
const metadataKeys=['sourceTitle','originalTitle','metadataSources','author','description','genres','publication','latestTitle','sourceUpdated'] as const
const cooldown=6*60*60*1000

export function syncMangaWork(book:Book,sources:Source[],notify:(stage:string)=>void,file?:File,render?:(book:Book)=>Promise<boolean>,allowSearch=true,only?:SyncTask,forceSource=false) {
  return withSyncReport(book,async journal=>{
    const runtime=runtimeEnvironment()
    // 章節識別／保存結果屬原生原站閱讀流程，同步本身無法取得，先明確記為 null。
    const stats=journal.data.statistics={...baseStats,beforeChapters:book.chapters.length,savedChapters:book.chapters.length,
      runtimeKind:runtime.kind,pluginAvailable:runtime.pluginAvailable,transport:'none',
      nativeChapterIdentified:null,nativeChapterSaved:null}
    const start=(stage:StageKey)=>{notify(syncStages[stage]+'…');return journal.start(stage)}
    const refs=bookSources(book)
    const configured=sources.filter(source=>source.enabled&&refs.some(ref=>ref.sourceId===source.id))
    const wanted=only?[only]:['metadata','chapters','cover'] as const
    const choices:CoverChoice[]=[]
    let count=0,received=0,missingCover=false,note:string|undefined
    let latest=book,writeFailed=false
    async function save(update:(current:Book)=>Book) {
      try {
        if(!stats.indexedDbWritten)await start('write')
        let written=false
        await editBook(book.id,current=>{written=true;return update(current)})
        const stored=await getBook(book.id)
        if(!written||!stored)throw new Error('找不到寫入後的作品')
        latest=stored
        stats.savedChapters=stored.chapters.length
        stats.indexedDbWritten=true
        await journal.end('write','success',{after:stats.savedChapters,added:count})
        if(render) {
          await start('render')
          try {
            stats.pageRendered=await render(stored)
            await journal.end('render',stats.pageRendered?'success':'skipped')
          } catch(error) {
            journal.error('render','VIEW_UPDATE_FAILED','已保存資料，作品頁無法刷新',error)
            await journal.end('render','failed')
          }
        } else await journal.end('render','skipped',{reason:'同步由書架執行'})
        return true
      } catch(error) {
        writeFailed=true
        journal.error('write','INDEXEDDB_WRITE_FAILED','IndexedDB 寫入失敗',error)
        await journal.end('write','failed')
        return false
      }
    }
    async function task(name:SyncTask,run:()=>Promise<Pick<SyncTaskResult,'status'|'saved'|'count'>>) {
      const item:SyncTaskResult={task:name,startedAt:Date.now(),status:'running'}
      journal.data.tasks!.push(item)
      await journal.persist()
      try { Object.assign(item,await run()) }
      catch(error) {
        item.status='failed'
        journal.error(name==='chapters'?'index':name,'UNKNOWN_ERROR','同步此項資料失敗',error,{module:'manga/sync-work',function:name})
      }
      item.endedAt=Date.now()
      await journal.persist()
    }

    try {
      await start('validate')
      const original=sourceUrl(book.originalUrl||book.url||configured[0]?.url)
      if(!original||!publicLookupUrl(original)) {
        journal.error('validate','SOURCE_NOT_SUPPORTED','作品沒有有效的公開 HTTP／HTTPS 原站網址')
        await journal.end('validate','failed')
        await journal.finish('failed','原站網址驗證失敗')
        return {count,received,missingCover,choices,note:'作品沒有有效的公開原站網址',status:'failed' as const}
      }
      journal.data.source.originalUrl=diagnosticUrl(original)
      await journal.end('validate','success')
      await start('canonical')
      const url=workUrl(book.url||original)||workUrl(original)
      const host=new URL(url).hostname
      journal.data.source.canonicalUrl=diagnosticUrl(url)
      journal.data.source.domain=host
      await journal.end('canonical','success')

      await start('adapter')
      journal.data.source.adapter=file?'本機 HTML':adapterHint(url)
      await journal.end('adapter','success',{adapter:journal.data.source.adapter})
      const entries:CatalogEntry[]=[]
      const scans:ChapterScan[]=[]
      // 近期確認沒有來源目錄時，單獨同步章節可以直接回覆，不再打原站或搜尋 API。
      const probe=latest.chapterProbe
      const blocked=only==='chapters'&&!forceSource&&!file&&!configured.length&&probe?.url===url&&probe.retryAfter>Date.now()
      let sourceNote=''
      let canCacheIndex=true
      if(blocked) {
        sourceNote='沿用上次檢查結果，本次未重新請求原站'
        journal.data.sourceCapabilities!.push('origin-only')
        await journal.end('source','skipped',{reason:sourceNote})
      } else {
        await start('source')
        const requested=file?[directSource(url)]:configured.length?configured:refs.length?[]:[directSource(url)]
        let sourceFailures=0
        for(const source of requested) {
          const reply=await requestCatalog(source,file)
          stats.transport=reply.transport
          const method=reply.code==='NATIVE_PLUGIN_UNAVAILABLE'?'Android 原生外掛不可用（原站閱讀）'
            :reply.transport==='android-native'?'Android 原生公開目錄讀取'
            :reply.transport==='file'?'使用者檔案'
            :reply.transport==='pwa-fetch'?'PWA 瀏覽器讀取':'未執行來源讀取'
          if(!journal.data.source.methods.includes(method))journal.data.source.methods.push(method)
          if(reply.catalog.adapter)journal.data.source.adapter=reply.catalog.adapter
          const matching=configured.length&&!file
            ?reply.catalog.entries.filter(entry=>refs.some(ref=>ref.sourceId===source.id&&ref.externalId===entry.externalId))
            :reply.catalog.entries.filter(entry=>comparable(entry.url)===comparable(url))
          scans.push(...matching.flatMap(entry=>entry.scan?[entry.scan]:[]))
          entries.push(...matching.map(entry=>({...entry,metadataSources:[entry.url||source.url]})))
          if(reply.code||!matching.length) {
            sourceFailures++
            sourceNote=reply.message||'未取得與此作品相符的來源資料'
            // 外掛不可用或原生網路失敗屬暫時狀態，不快取探查結果，修復後可立即重試。
            if(reply.code==='NETWORK_TIMEOUT'||reply.code==='NATIVE_PLUGIN_UNAVAILABLE'||
              reply.code==='NATIVE_NETWORK_ERROR'||reply.code==='NATIVE_CATALOG_FAILED'||
              reply.http!==null&&reply.http>=500)canCacheIndex=false
            journal.error('source',reply.code||'SOURCE_ADAPTER_UNSUPPORTED',sourceNote,reply.error,{module:'manga/sources',function:'requestCatalog'})
          } else journal.data.sourceCapabilities!.push(reply.catalog.adapter==='wp-manga-v1'?'public-api':'public-index',...reply.catalog.capabilities)
          journal.request({stage:'source',engine:method,endpoint:file?'本機 HTML':diagnosticUrl(source.url),startedAt:reply.startedAt,
            endedAt:reply.endedAt,ms:reply.endedAt-reply.startedAt,http:reply.http,calls:Number(reply.attempted),results:reply.http||file?matching.length:null,
            code:reply.code,message:reply.message,redirect:reply.redirect,
            transport:reply.transport,pluginAvailable:reply.pluginAvailable,nativeCall:reply.nativeCall})
          await journal.persist()
        }
        if(!requested.length){sourceNote='作品來源已停用';journal.error('source','SOURCE_ADAPTER_UNSUPPORTED',sourceNote)}
        if(!entries.length)journal.data.sourceCapabilities!.push('origin-only')
        journal.data.sourceCapabilities=[...new Set(journal.data.sourceCapabilities)]
        await journal.end('source',!entries.length?'failed':sourceFailures?'partial':'success',
          {works:entries.length,reason:sourceNote,transport:String(stats.transport),pluginAvailable:runtime.pluginAvailable})
      }

      const sourceEntry=entries[0]
      if(wanted.includes('metadata'))await task('metadata',async()=>{
        await start('metadata')
        let selected:CatalogEntry|undefined=sourceEntry
        const title=text(sourceEntry?.title||latest.sourceTitle||latest.title,100)
        if(!sourceEntry&&allowSearch&&!file) {
          stats.fallback=true
          journal.data.source.methods.push('Brave 網頁搜尋')
          await start('web')
          const publicPath=new URL(diagnosticUrl(url)).pathname
          const result=await brave('web',title&&title!==host?`${title} 漫畫 作者 作品`:`site:${host}${publicPath}`,journal)
          const candidates=result.items.map(row=>inspectWeb(row,url,title))
          const adopted=candidates.find(candidate=>candidate.entry)
          selected=adopted?.entry
          if(adopted)adopted.trace.adopted=true
          journal.data.webResults!.push(...candidates.map(candidate=>candidate.trace))
          await reportSearch(journal,result,candidates.filter(candidate=>candidate.trace.url&&(candidate.trace.title||candidate.trace.summary)).length,adopted?1:0)
        } else await journal.end('web','skipped',{reason:sourceEntry?'已取得原站資料':'本次不使用搜尋額度'})
        // 結構化開放資料補足作者、原文名與分類，不採用普通同名網頁。
        if(allowSearch&&!file&&(!selected?.author||!selected?.genres?.length)) {
          const lookupTitle=sourceEntry?.title||(!selected?title:pageTitle(selected.title)||title)
          if(lookupTitle&&lookupTitle!==host) {
            journal.data.source.methods.push('Wikidata 公開作品資料')
            const wikidata=await publicMangaMetadata(lookupTitle,journal)
            if(wikidata)selected=selected?{...wikidata,...selected,description:selected.description||wikidata.description,
              author:selected.author||wikidata.author,genres:selected.genres?.length?selected.genres:wikidata.genres,
              originalTitle:selected.originalTitle||wikidata.originalTitle,
              metadataSources:[...(selected.metadataSources||[]),...(wikidata.metadataSources||[])]}:wikidata
          }
        }
        stats.titleObtained=!!selected?.title
        stats.authorObtained=!!selected?.author
        stats.descriptionObtained=!!selected?.description
        stats.metadataObtained=stats.titleObtained||stats.authorObtained||stats.descriptionObtained
        await journal.end('metadata',selected?'success':'failed',{title:stats.titleObtained,author:stats.authorObtained,description:stats.descriptionObtained})
        if(!selected)return {status:'failed'}
        const before=latest
        const metadata=selected
        const saved=await save(current=>mergeEntry(current,{...metadata,chapters:[],coverUrl:undefined,coverCredit:undefined,coverLicense:undefined}).book)
        stats.metadataUpdated=saved&&metadataKeys.some(key=>JSON.stringify(before[key])!==JSON.stringify(latest[key]))
        return {status:saved?'success':'failed',saved}
      })

      if(wanted.includes('chapters'))await task('chapters',async()=>{
        await start('index')
        const scan=sumScans(scans)
        stats.rawChapters=scan.raw
        stats.parsedChapters=scan.parsed
        const {accepted,duplicate,invalid,urls,count:found}=mergeChapterCandidates(entries)
        received=found
        if(!found) {
          const code=scan.raw?'CHAPTER_PARSE_FAILED':entries.length?'CHAPTER_INDEX_UNAVAILABLE':'SOURCE_ADAPTER_UNSUPPORTED'
          note=blocked?'沿用上次檢查結果。可點「重新檢查原站」，或直接記錄原站閱讀進度。':'這次未取得公開章節索引，可直接記錄原站閱讀進度或批次貼上連結。'
          journal.error('index',code,note,undefined,{module:'manga/sync-work',function:'mergeChapterCandidates'})
          await journal.end('index','failed',{raw:scan.raw,parsed:scan.parsed,reason:sourceNote||note})
          await journal.end('links','not_run',{reason:note})
          await journal.end('duplicate','skipped')
          if(!blocked&&!file&&canCacheIndex&&!configured.length) {
            // 僅保存探查結果，不動作品資料、閱讀進度或同步成功統計。
            try {
              await editBook(book.id,current=>({...current,chapterProbe:{url,retryAfter:Date.now()+cooldown}}))
              journal.data.statistics.chapterProbeCached=true
            } catch {/* 探查快取不是作品同步結果。 */}
          }
          return {status:'failed',count:0}
        }
        await journal.end('index','success',{raw:scan.raw,parsed:scan.parsed,excluded:scan.excluded})
        await start('links')
        stats.validChapters=received
        stats.validChapterUrls=urls
        stats.excludedChapters=scan.excluded+scan.invalid+invalid
        if(scan.invalid||invalid)journal.error('links','CHAPTER_URL_INVALID','已排除無有效連結或授權頁面的章節')
        await journal.end('links',scan.invalid||invalid?'partial':'success',{valid:received,urls,invalid:scan.invalid+invalid})
        await start('duplicate')
        stats.duplicateChapters=scan.duplicate+duplicate
        await journal.end('duplicate','success',{removed:stats.duplicateChapters})
        let added=0,updated=0
        const saved=await save(current=>{
          let next={...current,chapterProbe:undefined} as Book
          for(const entry of accepted) {
            const chapterRows=file?entry.chapters.filter(chapter=>!current.chapters.some(stored=>
              stored.remotes?.length&&stored.url&&chapterLink(stored.url)===chapterLink(chapter.url))):entry.chapters
            // 只更新章節與來源最新話，避免章節任務覆蓋使用者的作品資訊。
            const merge=mergeEntry(next,{externalId:entry.externalId,title:next.sourceTitle||next.title,chapters:chapterRows,
              latestTitle:entry.latestTitle,sourceUpdated:entry.sourceUpdated})
            next={...merge.book,sourceTitle:next.sourceTitle,syncNote:next.syncNote}
            added+=merge.count;updated+=merge.updated
          }
          return next
        })
        if(saved){count+=added;stats.newChapters=count;stats.updatedChapters=updated}
        return {status:saved?'success':'failed',saved,count:saved?added:0}
      })

      if(wanted.includes('cover'))await task('cover',async()=>{
        const sourceCover=entries.find(entry=>entry.coverUrl)
        if(sourceCover)choices.push({url:sourceCover.url||original,title:sourceCover.title,source:new URL(sourceCover.url||original).hostname,
          thumbnail:sourceCover.coverUrl,coverUrl:sourceCover.coverUrl,coverLicense:sourceCover.coverLicense,coverCredit:sourceCover.coverCredit,reason:'來源確認授權',matchesWork:true})
        if(!choices.length&&allowSearch&&!file&&(only==='cover'||!latest.cover&&!latest.coverUrl)) {
          stats.fallback=true
          journal.data.source.methods.push('Brave 圖片搜尋')
          await start('images')
          const title=text(latest.sourceTitle||sourceEntry?.title||latest.title,100)
          const query=title&&title!==host?`${title} 漫畫 封面`:`site:${host}${new URL(diagnosticUrl(url)).pathname} 漫畫封面`
          const result=await brave('images',query,journal)
          const knownSource=latest.metadataSources?.find(value=>!value.includes('wikidata.org/'))
          const inspected=result.items.map(row=>inspectCover(row,url,title,knownSource))
          choices.push(...groupCoverChoices(inspected))
          journal.data.statistics.coverDuplicates=inspected.length-choices.length
          journal.data.coverResults!.push(...inspected.map(choice=>({title:choice.title,url:traceUrl(choice.url),domain:choice.source,
            matchesWork:choice.matchesWork,adopted:false,reason:choice.reason,
            license:choice.coverLicense||'未確認',width:choice.width,height:choice.height,
            image:choice.coverUrl?traceUrl(choice.coverUrl):undefined})))
          await reportSearch(journal,result,inspected.filter(choice=>!!choice.url).length,choices.filter(choice=>!!choice.coverUrl).length)
          const request=journal.data.requests.find(item=>item.stage==='images')
          if(request){request.eligibleCount=request.adoptedCount;request.adoptedCount=0}
          if(choices.length&&!choices.some(choice=>choice.coverUrl))journal.error('images','COVER_LICENSE_UNVERIFIED','搜尋結果沒有已確認可用的封面')
        } else await journal.end('images','skipped',{reason:sourceCover?'原站已提供授權封面':'保留原有封面或本次未用搜尋'})
        const eligible=choices.filter(choice=>choice.coverUrl)
        stats.coverCandidates=choices.length
        stats.coverEligible=eligible.length
        stats.coverUrlObtained=!!eligible.length
        missingCover=!latest.cover&&!latest.coverUrl&&!eligible.length
        await start('candidates')
        await journal.end('candidates',eligible.length?'success':missingCover?'partial':'skipped',{eligible:eligible.length})
        // 舊封面由使用者在候選面板明確選擇後才替換。
        if(latest.cover||latest.coverUrl||!eligible.length) {
          await journal.end('cover','skipped',{reason:latest.cover||latest.coverUrl?'保留原有封面，等待使用者選擇':'沒有可展示的封面'})
          return {status:eligible.length&&only==='cover'?'success':latest.cover||latest.coverUrl?'skipped':'failed'}
        }
        await start('cover')
        for(const candidate of eligible.slice(0,2)) {
          const startedAt=Date.now()
          let code:string|undefined
          try { await decodeCover(candidate.coverUrl!) }
          catch(error) {
            code='COVER_LOAD_FAILED'
            journal.error('cover',code,'授權封面無法載入',error,{module:'manga/sync-work',function:'decodeCover'})
          }
          const endedAt=Date.now()
          journal.request({stage:'cover',engine:'瀏覽器圖片解碼',endpoint:traceUrl(candidate.coverUrl!),startedAt,endedAt,
            ms:endedAt-startedAt,http:null,calls:1,results:code?0:1,code})
          if(code)continue
          stats.coverLoaded=1
          await journal.end('cover','success',{loaded:1})
          const saved=await save(current=>current.cover||current.coverUrl?current:{...current,coverUrl:candidate.coverUrl,
            coverLicense:candidate.coverLicense,coverCredit:candidate.coverCredit,syncNote:undefined,checked:Date.now()})
          stats.coverUpdated=saved&&latest.coverUrl===candidate.coverUrl
          const trace=journal.data.coverResults!.find(item=>item.image===traceUrl(candidate.coverUrl!))
          if(trace)trace.adopted=stats.coverUpdated
          const imageSearch=journal.data.requests.find(item=>item.stage==='images')
          if(imageSearch&&stats.coverUpdated)imageSearch.adoptedCount=1
          return {status:saved?'success':'failed',saved,count:stats.coverUpdated?1:0}
        }
        await journal.end('cover','failed',{loaded:0})
        return {status:'failed'}
      })

      const tasks=journal.data.tasks!
      const successful=tasks.filter(task=>task.status==='success').length
      const failed=tasks.some(task=>task.status==='failed')
      const status=successful?(failed?'partial':'success'):failed?'failed':'partial'
      if(writeFailed&&!stats.indexedDbWritten)note='IndexedDB 寫入失敗'
      else if(only==='cover'&&choices.length&&!stats.coverEligible)note='已列出去重後的來源。授權未確認的圖片可到原站查看，也可以上傳你有權使用的封面。'
      else if(status==='failed'&&!note)note='未取得可用資料，請查看同步紀錄。'
      else if(only==='metadata'&&status==='success')note='已同步作品資訊'
      else if(status==='partial'&&note)note='部分同步完成 · '+note
      await journal.finish(status,note||'同步已完成')
      return {count,received,missingCover,choices,note,status}
    } catch(error) {
      const current=journal.data.stages.find(stage=>stage.status==='running')?.id||'validate'
      journal.error(current,'UNKNOWN_ERROR','同步流程發生未預期錯誤',error)
      await journal.finish(stats.indexedDbWritten?'partial':'failed','同步流程發生未預期錯誤')
      return {count,received,missingCover,choices,note:'同步出現錯誤，請查看診斷紀錄',status:stats.indexedDbWritten?'partial' as const:'failed' as const}
    }
  })
}

export async function chooseMangaCover(bookId:string,choice:CoverChoice) {
  if(!choice.coverUrl||!openLicense(choice.coverLicense))throw new Error('此候選沒有可確認的封面授權')
  await decodeCover(choice.coverUrl)
  await editBook(bookId,current=>({...current,cover:undefined,coverUrl:choice.coverUrl,coverLicense:choice.coverLicense,
    coverCredit:choice.coverCredit,coverSource:choice.url,syncNote:undefined}))
}

export function parseChapterLinks(input:string,kind:Chapter['kind']) {
  const chapters:Chapter[]=[]
  let invalid=0,duplicate=0
  const seen=new Set<string>()
  for(const line of input.split(/\r?\n/).map(value=>value.trim()).filter(Boolean)) {
    const links=[...line.matchAll(/https?:\/\/[^\s<>]+/gi)]
    const link=links[0]?.[0].replace(/[)）>,，;；]+$/u,'')||''
    const url=validResultUrl(link)
    if(!url||links.length!==1){invalid++;continue}
    const key=chapterLink(url)
    if(seen.has(key)){duplicate++;continue}
    seen.add(key)
    const title=line.replace(links[0][0],'').replace(/^[\s|｜,，:：;；()[\]（）【】–-]+|[\s|｜,，:：;；()[\]（）【】–-]+$/gu,'').slice(0,150)
    chapters.push({id:crypto.randomUUID(),title:title||`原站章節 ${chapters.length+1}`,url,kind})
  }
  chapters.sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true}))
  return {chapters,invalid,duplicate}
}
export async function addExternalChapters(book:Book,input:string,kind:Chapter['kind']) {
  const {chapters,invalid,duplicate}=parseChapterLinks(input,kind)
  let added=0,skipped=duplicate
  if(chapters.length)await editBook(book.id,current=>{
    const existing=new Set(current.chapters.map(chapter=>chapterLink(chapter.url)))
    const incoming=chapters.filter(chapter=>!existing.has(chapterLink(chapter.url)))
    added=incoming.length;skipped+=chapters.length-added
    return added?{...current,chapters:[...current.chapters,...incoming],updated:Date.now()}:current
  })
  return {added,invalid,duplicate:skipped}
}
export async function addExternalChapter(book:Book,title:string,input:string,kind:Chapter['kind']) {
  const result=await addExternalChapters(book,`${title} ${input}`,kind)
  if(result.invalid)throw new Error('請輸入有效的公開 HTTP／HTTPS 章節網址')
}

export async function recordExternalProgress(book:Book,input:{title:string;url:string;page?:number;total?:number;read:boolean;bookmark?:boolean}) {
  const url=validResultUrl(input.url)
  if(!url)throw new Error('請貼上公開的 HTTP／HTTPS 章節網址。')
  const title=input.title.trim()
  if(!title)throw new Error('請填寫章節名稱。')
  const {page,total}=input
  if(page!==undefined&&(!Number.isSafeInteger(page)||page<1))throw new Error('目前頁數須為正整數。')
  if(total!==undefined&&(!Number.isSafeInteger(total)||total<1||page===undefined||page>total))
    throw new Error('請填寫目前頁數，並確認總頁數不小於目前頁數。')
  let written=false
  await editBook(book.id,current=>{
    const stored=current.chapters.find(chapter=>chapterLink(chapter.url)===chapterLink(url))
    const chapter=stored||{id:crypto.randomUUID(),title,url,kind:'serial' as const}
    const progress:Progress={workId:current.id,sourceId:chapter.sourceId||current.sourceId,chapterId:chapter.id,
      page:page===undefined?-1:page-1,total:total??null,offset:0,mode:current.reader.mode,at:Date.now(),
      percent:page!==undefined&&total!==undefined?Math.round(page/total*100):null,externalUrl:url}
    written=true
    return {...current,chapters:stored?current.chapters:[...current.chapters,chapter],progress,
      externalPositions:{...current.externalPositions,[chapter.id]:progress},
      externalBookmarks:input.bookmark?{...current.externalBookmarks,[chapter.id]:progress}:current.externalBookmarks,state:current.state==='new'?'reading':current.state,
      read:input.read?[...new Set([...current.read,chapter.id])]:current.read}
  })
  if(!written)throw new Error('找不到要記錄的作品。')
}
