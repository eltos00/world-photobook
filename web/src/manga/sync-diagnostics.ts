import { ref } from 'vue'
import { pwaState } from '../pwa'
import { capacitorCoreVersion, nativeInfo, runtimeEnvironment, type BrowserResult, type RuntimeEnvironment } from '../android/platform'
import { listMangaDiagnostics, saveMangaDiagnostic } from './library'

declare const __WP_BUILD__: {version:string;buildCommit:string|null;builtAt:string}
export const syncStages={
  validate:'檢查來源網址', canonical:'標準化作品網址', adapter:'辨識漫畫來源', source:'讀取來源公開資料',
  metadata:'解析作品資訊', web:'執行 Brave 網頁備援搜尋', images:'執行 Brave 圖片搜尋', candidates:'取得封面候選',
  index:'解析章節索引', links:'驗證章節網址', duplicate:'排除重複章節', cover:'載入封面圖片',
  write:'寫入 IndexedDB', render:'更新作品頁面',
} as const
export type SyncTask='metadata'|'cover'|'chapters'
export type SyncTaskResult={task:SyncTask;status:StageStatus;startedAt:number;endedAt?:number;saved?:boolean;count?:number}
export type SearchTrace={title:string;url:string;domain:string;summary?:string;matchesWork:boolean;workInformation?:boolean;publicChapterIndex?:boolean|null;adopted:boolean;reason:string;license?:string;width?:number;height?:number;image?:string}
export type StageKey=keyof typeof syncStages
export type StageStatus='pending'|'running'|'success'|'partial'|'failed'|'not_run'|'skipped'|'cancelled'
type FinalStatus='running'|'success'|'partial'|'failed'|'interrupted'|'cancelled'
type Details=Record<string,string|number|boolean|null|Record<string,number>>
type Stage={id:StageKey;status:StageStatus;startedAt?:number;endedAt?:number;ms?:number;details?:Details}
type Fault={stage:StageKey;code:string;message:string;name?:string;stack?:string;module?:string;function?:string}
export type SyncNativeCall={ok:boolean;status?:number;ms?:number;bytes?:number;redirect?:string;errorCode?:string}
export type SyncRequest={stage:StageKey;engine:string;endpoint:string;query?:string;startedAt:number;endedAt:number;ms:number;http:number|null;calls:number|null;results:number|null;code?:string;message?:string;redirect?:string;fallback?:boolean;gatewayHttp?:number|null;gatewayCount?:number|null;parsedCount?:number;adoptedCount?:number;eligibleCount?:number;resultFields?:string[];envelopeFields?:string[];filtered?:Record<string,number>;
  transport?:string;pluginAvailable?:boolean;nativeCall?:SyncNativeCall}
// 原生原站閱讀結果（章節識別／保存）。同步流程本身不開啟原站閱讀，
// 僅在呼叫端取得 openManga 結果時以 recordNativeReading 記錄；未記錄時欄位不存在。
export type NativeReadingDiagnostic={identified?:boolean;chapter?:string;chapterNumber?:string|number;
  saveResult?:string;restoreResult?:string;navigationCount?:number;httpStatus?:number;title?:string;url?:string;
  shelf?:boolean;saved?:boolean;load?:string;restore?:string}
export type NativeEnvironment={version:string|null;versionCode:number|null;commit:string|null;
  android:string|null;webView:string|null;debug:boolean|null}
export type SyncReport={
  schemaVersion:1|2|3;tasks?:SyncTaskResult[];webResults?:SearchTrace[];coverResults?:SearchTrace[];sourceCapabilities?:string[];appVersion:string;buildCommit:string|null;builtAt:string
  // runtime/native/capacitor 欄位為 schema 3 新增；舊紀錄（1/2）可能不存在。
  // capacitorCoreVersion 為 build 時打包的 @capacitor/core 套件版本，非原生端即時回報。
  environment:{browser:string;platform:string;workerVersion:string|null;workerCommit:string|null;workerScript:string|null;cacheVersions:string[];waitingUpdate:boolean|null;latestVersion:string|null;
    runtime?:RuntimeEnvironment;capacitorCoreVersion?:string;capacitorVersionSource?:'bundled-package';native?:NativeEnvironment|null}
  imageCollection?:import('./page-diagnostics').ImageRecord[]
  nativeReading?:NativeReadingDiagnostic
  source:{originalUrl:string;canonicalUrl:string;title:string;domain:string;adapter:string;methods:string[]}
  sessionId:string;workId:string;startedAt:number;updatedAt:number;endedAt?:number;ms?:number
  stages:Stage[];requests:SyncRequest[];statistics:Record<string,number|boolean|string|null>;errors:Fault[];finalStatus:FinalStatus
}
export const diagnosticsChanged=ref(0)
const active=new Set<string>()

// 網址僅保留公開路徑與非敏感章節定位。查詢參數、使用者資訊及其他片段一律省略。
export function diagnosticUrl(value:string) {
  try {
    const url=new URL(value)
    if(!['http:','https:'].includes(url.protocol))return '[隱藏網址]'
    const path=url.pathname.split('/')
    return url.origin+path.map((part,index)=>{
      let decoded=part
      try {decoded=decodeURIComponent(part)} catch { /* 保留編碼供篩選 */ }
      return /(?:token|secret|password|credential|signature|session|auth(?:orization)?|api[_-]?key)/i.test(decoded)
        || /^(?:token|secret|password|credentials?|signature|session|auth|keys?)$/i.test(path[index-1]||'')
        || /[=;@\s?#]/.test(decoded)||/[\da-f]{24,}/i.test(decoded)||/[\w+\/-]{26,}/.test(decoded)?'[隱藏]':part
    }).join('/')+(/^#chapter(?:-\d+)?$/i.test(url.hash)?url.hash:'')
  } catch {return '[無效網址]'}
}
function clean(value:string) {
  return value.replace(/https?:\/\/[^\s<>"'()`]+/gi,url=>diagnosticUrl(url))
    .replace(/\b(?:authorization|x-subscription-token|api[-_ ]?key|set-cookie|cookie|password|session[-_ ]?token|access[-_ ]?token|refresh[-_ ]?token|secret|signature)\b\s*["']?\s*[:=]\s*[^\n]+/gi,'[隱藏憑證]')
    .replace(/\bBearer\s+[^\s,]+/gi,'[隱藏憑證]')
    .replace(/\b(?:[A-Za-z0-9_+-]{21,}\.[A-Za-z0-9_+-]{15,}(?:\.[A-Za-z0-9_+-]{15,})?|[A-Za-z0-9_+/-]{24,})\b/g,'[隱藏值]').slice(0,1600)
}
const freeText=new Set(['title','summary','message','stack','query','reason','browser','platform',
  'endpoint','engine','chapter','saveResult','restoreResult','load','restore','transport','errorCode'])
function scrub<T>(value:T,key=''):T {
  if(typeof value==='string')return (freeText.has(key)?clean(value):value) as T
  if(Array.isArray(value))return value.map(item=>scrub(item,key)) as T
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([field,item])=>[field,scrub(item,field)])) as T
  return value
}
export const diagnosticJson=(value:SyncReport|SyncReport[])=>JSON.stringify(scrub(value),null,2)

// 原生版本字串僅保留安全字元與長度，避免異常值夾帶憑證或查詢參數進入診斷。
const safeVersion=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._+\- ]{0,79}$/.test(value.trim())?value.trim():null
async function nativeEnvironment():Promise<NativeEnvironment|null> {
  const info=await nativeInfo()
  if(!info)return null
  return {version:safeVersion(info.version),versionCode:Number.isSafeInteger(info.versionCode)?info.versionCode:null,
    commit:safeVersion(info.commit),android:safeVersion(info.android),webView:safeVersion(info.webView),
    debug:typeof info.debug==='boolean'?info.debug:null}
}
// 將 openManga 結果去敏後供診斷記錄：網址去 query/片段（保留 #chapter），文字欄位過 scrub。
export function scrubNativeReading(result:BrowserResult):NativeReadingDiagnostic {
  return scrub({identified:result.identified,chapter:result.chapter,chapterNumber:result.chapterNumber,
    saveResult:result.saveResult,restoreResult:result.restoreResult,navigationCount:result.navigationCount,
    httpStatus:result.httpStatus,title:result.title,url:result.url?diagnosticUrl(result.url):undefined,
    shelf:result.shelf,saved:result.saved,load:result.load,restore:result.restore})
}

async function workerInfo() {
  const service=navigator.serviceWorker, worker=service?.controller
  const [registration,names]=await Promise.all([service?.getRegistration().catch(()=>undefined),globalThis.caches?.keys().catch(()=>[])])
  const build=worker?await new Promise<{version?:string;buildCommit?:string}|null>(resolve=>{
    const channel=new MessageChannel()
    const finish=(reply:null|{version?:string;buildCommit?:string})=>{channel.port1.close();clearTimeout(timeout);resolve(reply)}
    const timeout=setTimeout(()=>finish(null),450)
    channel.port1.onmessage=event=>finish(event.data)
    try {worker.postMessage({type:'WP_RELEASE_INFO'},[channel.port2])} catch {finish(null)}
  }):null
  return {browser:navigator.userAgent,platform:navigator.platform,workerVersion:build?.version||null,workerCommit:build?.buildCommit||null,
    workerScript:worker?.scriptURL?diagnosticUrl(worker.scriptURL):null,
    cacheVersions:(names||[]).filter(name=>name.startsWith('workbox-')||name.startsWith('wp-')),
    waitingUpdate:worker||registration?!!registration?.waiting||pwaState.needRefresh:null,latestVersion:pwaState.latestVersion||null,
    runtime:runtimeEnvironment(),capacitorCoreVersion,capacitorVersionSource:'bundled-package' as const,
    native:await nativeEnvironment()}
}

export async function withSyncReport<T>(book:{id:string;title:string;url?:string;originalUrl?:string},run:(report:SyncJournal)=>Promise<T>) {
  const journal=new SyncJournal(book)
  const execute=async()=>{
    active.add(journal.data.sessionId)
    try {
      await journal.persist()
      journal.data.environment=await workerInfo()
      if(journal.data.environment.workerVersion&&journal.data.environment.workerVersion!==journal.data.appVersion) {
        journal.error('validate','CACHE_VERSION_MISMATCH','頁面及控制中的 Service Worker 版本不同')
      }
      const runtime=journal.data.environment.runtime
      if(runtime?.kind==='android'&&runtime.pluginAvailable&&!journal.data.environment.native) {
        journal.error('validate','NATIVE_INFO_UNAVAILABLE','Android 原生外掛可用，但無法取得 APK 版本資訊')
      }
      return await run(journal)
    } finally {active.delete(journal.data.sessionId)}
  }
  return navigator.locks?navigator.locks.request('wp-manga-sync:'+journal.data.sessionId,execute):execute()
}

export class SyncJournal {
  data:SyncReport
  private initial=true
  constructor(book:{id:string;title:string;url?:string;originalUrl?:string}) {
    const startedAt=Date.now()
    this.data={schemaVersion:3,tasks:[],webResults:[],coverResults:[],sourceCapabilities:[],appVersion:__WP_BUILD__.version,buildCommit:__WP_BUILD__.buildCommit,builtAt:__WP_BUILD__.builtAt,
      sessionId:crypto.randomUUID(),workId:book.id,startedAt,updatedAt:startedAt,
      environment:{browser:navigator.userAgent,platform:navigator.platform,workerVersion:null,workerCommit:null,workerScript:null,cacheVersions:[],waitingUpdate:null,latestVersion:null,
        runtime:runtimeEnvironment(),capacitorCoreVersion,capacitorVersionSource:'bundled-package',native:null},
      source:{title:clean(book.title),originalUrl:book.originalUrl||book.url?diagnosticUrl(book.originalUrl||book.url||''):'',canonicalUrl:'',domain:'',adapter:'',methods:[]},
      stages:Object.keys(syncStages).map(id=>({id:id as StageKey,status:'pending'})),requests:[],statistics:{},errors:[],finalStatus:'running'}
  }
  async persist() {
    this.data.updatedAt=Date.now()
    try {
      await saveMangaDiagnostic(scrub(this.data),this.initial)
      this.initial=false
      recentUnsaved.delete(this.data.sessionId)
    }
    catch {
      if(!this.data.errors.some(error=>error.code==='DIAGNOSTIC_STORAGE_FAILED'))
        this.error('write','DIAGNOSTIC_STORAGE_FAILED','無法保存診斷紀錄')
      recentUnsaved.set(this.data.sessionId,scrub(this.data))
      while(recentUnsaved.size>10)recentUnsaved.delete(recentUnsaved.keys().next().value!)
    }
    diagnosticsChanged.value++
  }
  async start(id:StageKey) {
    const stage=this.data.stages.find(item=>item.id===id)!
    Object.assign(stage,{status:'running',startedAt:Date.now()})
    await this.persist()
  }
  async end(id:StageKey,status:StageStatus,details:Details={}) {
    const stage=this.data.stages.find(item=>item.id===id)!
    const endedAt=Date.now()
    Object.assign(stage,{status,startedAt:stage.startedAt??endedAt,endedAt,ms:endedAt-(stage.startedAt??endedAt),details:scrub(details)})
    await this.persist()
  }
  error(stage:StageKey,code:string,message:string,original?:unknown,location?:{module:string;function:string}) {
    // 僅保留瀏覽器堆疊的呼叫列，排除例外第一列可能附帶的請求內容。
    const js=original instanceof Error?{name:original.name,message:original.message,stack:original.stack?.split('\n').filter(line=>/^\s*(at\s|[^\s]+@https?:)/.test(line)).slice(0,8).join('\n')}:undefined
    this.data.errors.push(scrub({module:location?.module||'manga/sync-work',function:location?.function||stage,stage,code,message:js?.message?`${message} · ${js.message}`:message,name:js?.name,stack:js?.stack}))
  }
  request(entry:SyncRequest) {this.data.requests.push(scrub(entry))}
  // 記錄原生原站閱讀的章節識別／保存結果（同步流程外取得時由呼叫端寫入）。
  async recordNativeReading(result:BrowserResult) {
    this.data.nativeReading=scrubNativeReading(result)
    await this.persist()
  }
  async finish(status:FinalStatus,reason:string) {
    this.data.finalStatus=status
    this.data.endedAt=Date.now()
    this.data.ms=this.data.endedAt-this.data.startedAt
    for(const stage of this.data.stages) if(stage.status==='pending'||stage.status==='running') {
      stage.status=stage.status==='pending'?'not_run':status==='cancelled'?'cancelled':'failed'
      stage.endedAt=this.data.endedAt
      if(stage.startedAt!==undefined)stage.ms=stage.endedAt-stage.startedAt
      stage.details={reason}
    }
    await this.persist()
  }
}

const recentUnsaved=new Map<string,SyncReport>()
export function clearUnsavedDiagnostics(workId?:string) {
  for(const [id,entry] of recentUnsaved) if(!workId||entry.workId===workId)recentUnsaved.delete(id)
}
export async function readSyncReports(workId?:string) {
  const persisted=await listMangaDiagnostics<SyncReport>().catch(()=>[])
  const entries=[...new Map([...persisted,...recentUnsaved.values()].map(entry=>[entry.sessionId,entry])).values()]
    .filter(entry=>!workId||entry.workId===workId).sort((a,b)=>b.startedAt-a.startedAt)
  for(const entry of entries) {
    if(entry.finalStatus!=='running'||active.has(entry.sessionId))continue
    const mark=async()=>{
      entry.finalStatus='interrupted'
      for(const task of entry.tasks||[])if(task.status==='running'){task.status='cancelled';task.endedAt=entry.updatedAt}
      entry.endedAt=entry.updatedAt
      entry.ms=entry.endedAt-entry.startedAt
      for(const stage of entry.stages) if(stage.status==='running'||stage.status==='pending') {
        stage.status=stage.status==='running'?'cancelled':'not_run'
        stage.details={reason:'同步中斷，未取得此階段結果'}
      }
      await saveMangaDiagnostic(entry).catch(()=>undefined)
    }
    if(navigator.locks) await navigator.locks.request('wp-manga-sync:'+entry.sessionId,{ifAvailable:true},lock=>lock?mark():undefined)
    else if(Date.now()-entry.updatedAt>120_000) await mark()
  }
  return entries
}
