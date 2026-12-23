import type { BrowserResult } from '../android/platform'
import type { Chapter } from './library'
import type { SyncJournal } from './sync-diagnostics'

type Value=string|number|boolean|null
type Fields=Record<string,Value>
export type ImageRecord={
  index:number;chapter:string;startedAt:number;endedAt?:number;first?:Fields;last?:Fields
  native:Fields;storage:Fields;outcome:'running'|'failed'|'partial'|'success'|'cancelled'
}
export type StorageStep='transfer'|'fetch'|'webp'|'upload'|'uploaded'|'index'|'committed'|'rollback'|'rollbackFailed'
const integer=(n:unknown,min=0,max=Number.MAX_SAFE_INTEGER)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max?n:null
const safeNames=new Set('ready uncertain ambiguous restricted waiting unavailable load not_run request response body ok drawing encoding failed TypeError AbortError SecurityError NetworkError TimeoutError InvalidStateError Other'.split(' '))
function fields(input:unknown):Fields|undefined {
  if(!input||typeof input!=='object')return
  const raw=input as Record<string,unknown>
  const out:Fields={http:integer(raw.http,100,599),webViewHttp:integer(raw.webViewHttp,400,599),networkCode:integer(raw.networkCode,-20,-1)}
  for(const key of ['width','height','fetchMs','bytes','page','fileBytes','startedAt','endedAt'])out[key]=integer(raw[key])
  for(const key of ['visible','online','crossOrigin','blob','redirected','corsHint','cspHint'])out[key]=typeof raw[key]==='boolean'?raw[key]:null
  for(const key of ['inspection','fetch','canvas','fetchError','canvasError']){
    const value=raw[key]
    if(typeof value==='string'&&safeNames.has(value))out[key]=value
  }
  return out
}
export function imageSummary(entry:ImageRecord){
  const page=entry.last
  const http=page?.http??page?.webViewHttp
  const code=entry.native.result
  if(entry.storage.failure)return '第 '+entry.storage.page+' 頁 · '+entry.storage.failure+(entry.storage.http?' HTTP '+entry.storage.http:'')
  if(typeof http==='number'&&http>=400)return '圖片 HTTP '+http+'，可確認請求失敗，原因仍需依來源說明判斷。'
  if(page?.corsHint)return 'WebView 出現跨來源政策（CORS）提示。無法據此斷定原站拒絕下載。'
  if(page?.cspHint)return 'WebView 出現內容安全政策（CSP）提示。'
  if(code==='pixel-denied')return '圖片已顯示，原檔請求失敗，畫布禁止讀取像素。'+(http?'':'圖片 HTTP 未知，無法判定原站是否封鎖。')
  if(code==='restricted')return '偵測到頁面限制或禁止保存的回應，已停止。'
  if(entry.outcome==='cancelled')return '使用者取消或 App 離開前景'
  if(entry.outcome==='success')return '圖片與章節索引已保存'
  return String(code||'尚未取得原生結果')
}
export class PageDiagnostics {
  current?:ImageRecord
  constructor(public log:SyncJournal){
    const d=log.data
    d.imageCollection=[]
    d.stages=d.stages.filter(s=>['validate','source','write'].includes(s.id))
    d.source.adapter='Android ChapterCollector'
    d.statistics={apiCalls:0,savedPages:0,complete:0,partial:0,failed:0}
    d.appVersion=d.environment.native?.version||d.appVersion
    d.buildCommit=d.environment.native?.commit||d.buildCommit
  }
  async begin(item:Chapter,index:number){
    const d=this.log.data
    const method=item.remotes?.length?'直接讀取章節圖片':'Android WebView'
    if(!d.source.methods.includes(method))d.source.methods.push(method)
    try{d.source.domain=new URL(item.url||'').hostname}catch{d.source.domain=''}
    const entries=d.imageCollection!
    // 僅留最近八章的首尾證據，不記錄圖片路徑、參數、檔名或第三方錯誤原文。
    if(entries.length>=8)entries.shift()
    this.current={index,chapter:item.title.slice(0,100),startedAt:Date.now(),native:{method},storage:{step:'not_run',uploaded:0,saved:0},outcome:'running'}
    entries.push(this.current)
    await this.log.persist()
  }
  async received(result?:BrowserResult){
    const entry=this.current!
    const capture=result?.capture, trace=capture?.diagnostic
    const state=capture?.state||'missing'
    const known='complete cancelled restricted network navigation counter stale ambiguous uncertain next limit size disk format unavailable timeout waiting pixel-denied image-timeout changed decode encode load handoff-write-failed'.split(' ')
    const code=known.includes(state)||/^http-[1-5]\d{2}$/.test(state)?state:'unknown'
    Object.assign(entry.native,{returned:!!result,mainHttp:integer(result?.httpStatus,100,599),navigationCount:integer(result?.navigationCount),
      result:code,page:integer(capture?.number),total:integer(capture?.total,1),captured:integer(capture?.captured)??0,
      receivedAt:Date.now(),attempts:integer(trace?.attempts),imageReads:integer(trace?.imageReads),files:integer(trace?.files),
      startedAt:integer(trace?.startedAt),endedAt:integer(trace?.endedAt)})
    entry.first=fields(trace?.first)
    entry.last=fields(trace?.last)
    if(code!=='complete'&&code!=='cancelled'){
      this.log.error('source','IMAGE_'+code.toUpperCase().replace(/-/g,'_'),imageSummary(entry),undefined,{module:'android/ChapterCollector',function:'finish'})
    }
    await this.log.persist()
  }
  step=(step:StorageStep,page:number,http?:number)=>{
    const s=this.current!.storage
    const now=Date.now()
    if(typeof s.updatedAt==='number'&&typeof s.step==='string'){
      const key=s.step+'Ms'
      s[key]=Number(s[key]||0)+Math.max(0,now-s.updatedAt)
    }
    if(!s.startedAt)s.startedAt=now
    s.updatedAt=now
    if(step==='rollback'||step==='rollbackFailed'){s.rollback=step;return}
    s.page=page;s.step=step
    if(http)s.http=integer(http,100,599)
    if(step==='uploaded')s.uploaded=page
    if(step==='committed')s.saved=page
  }
  async end(cancelled:boolean){
    const e=this.current!
    e.endedAt=Date.now()
    const s=e.storage,d=this.log.data
    const saved=Number(s.saved)
    e.outcome=saved?(e.native.result&&e.native.result!=='complete'?'partial':'success'):cancelled?'cancelled':'failed'
    if(!saved&&!cancelled){
      if(s.step!=='not_run'){
        const reason:Record<string,string>={transfer:'Android 分頁傳輸失敗',fetch:'章節圖片讀取失敗',webp:'WebP 轉檔或容量檢查失敗',upload:'私人暫存上傳失敗',index:'本機書架寫入失敗'}
        s.failure=reason[String(s.step)]||'儲存未完成'
        this.log.error('write','PAGE_SAVE_FAILED',imageSummary(e),undefined,{module:'manga/chapter-cache',function:'uploadPages'})
      }else if(!e.native.result||e.native.result==='complete'){
        this.log.error('source','PAGE_HANDOFF_FAILED','未能啟動原生模組、取得有效分頁或開始儲存',undefined,{module:'manga/AutoChapters',function:'start'})
      }
    }
    const field=e.outcome==='success'?'complete':e.outcome
    d.statistics[field]=Number(d.statistics[field]||0)+1
    d.statistics.savedPages=Number(d.statistics.savedPages)+saved
    await this.log.persist()
  }
}
