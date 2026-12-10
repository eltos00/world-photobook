import { reactive } from 'vue'
import { imageEndpoint, requestImages } from '../photo-browsing/image-search-service'
import { get, gwCall } from '../api'
import { sb } from '../sb'
import { readSearchMemory, syncSearchMemory, writeSearchMemory, readLocalSearchPreviews, writeLocalSearchPreviews, deleteLocalSearchPreviews } from '../global-search/memory'
import { capState, describe, getCaption } from '../caption'
import { smolCachedModel } from '../image-analysis/model-cache'
import { resolveImageInput } from '../image-analysis/image-input'
import { limitFor, queryFor, type Depth, type Engine, type Intent, type Job, type Kind, type Provider, type SearchScope } from './intent'
import { emptyPreferences, isBlocked, normalizeResult, preferenceKeys, ResultQualityRanker, type Preferences, type Result, type Sort } from './quality'

type Phase = 'idle'|'sources'|'images'|'refine'|'vision'|'done'|'stopped'|'error'
type Log = Job & { calls:number; received:number; accepted:number; error:string; endpoint?:string; http?:number;
  responseType?:string; rawImages?:number; rawWeb?:number; excluded?:Record<string,number>; ms?:number }
type Run = {
  id:string; key:string; intent:Intent; engine:Engine; depth:Depth; limit:number; target:number; at:number; sort:Sort; group?:string;
  phase:Phase; calls:number; examined:number; results:Result[]; log:Log[]; message:string; omitted:number; vision:number;
  imageCount?:number; thumbnails?:Record<string,'loaded'|'failed'>; storageError?:string;
}
type Options = {engine:Engine;depth:Depth;custom:number;visual:boolean;imageCount?:number}
type Form = {q:string;scope:SearchScope;engine:Engine;depth:Depth;custom:number;visual:boolean;aim:'mixed'|'web'|'images';pageTitle:string;brand:string;country:string;language:string;imageCount:number}
const blankForm = ():Form => ({q:'',scope:'web',engine:'smart',depth:'quick',custom:5,visual:false,aim:'images',imageCount:50,pageTitle:'',brand:'',country:'',language:''})
export const exploration = reactive({ owner:'',ready:false,running:false,active:'', runs:{} as Record<string,Run>,
  form:blankForm(), pref:emptyPreferences(), albums:[] as any[], status:'', usage:[] as any[] })
const runKey = (id:string) => 'explore:run:'+id
const settingsKey = 'explore:settings'
const preferenceKey = 'explore:preferences'
let request:AbortController|undefined
let generation = 0
let syncTimer = 0
let formTimer = 0
let thumbnailTimer=0
let initialized:Promise<void>|undefined

function mergeMemory(records:Awaited<ReturnType<typeof readSearchMemory>>, replace:boolean) {
  const saved = records[settingsKey]?.payload as {form?:Form;active?:string}|undefined
  if (replace && saved?.form) {
    const {person:_legacyPerson,...form}=saved.form as Form & {person?:string}
    exploration.form = {...blankForm(),...form}
  }
  const preferences = records[preferenceKey]?.payload as Preferences|undefined
  if (replace && preferences) exploration.pref = {...emptyPreferences(),...preferences}
  for (const [key,row] of Object.entries(records)) {
    if (!key.startsWith('explore:run:')) continue
    const id = key.slice('explore:run:'.length)
    if (!row.payload) { if (replace) delete exploration.runs[id]; continue }
    if (!exploration.runs[id]) {
      const run = row.payload as Run
      exploration.runs[id] = ['idle','done','stopped','error'].includes(run.phase) ? run : {...run,phase:'stopped'}
    }
  }
  if (!exploration.runs[exploration.active]) exploration.active = saved?.active && exploration.runs[saved.active] ? saved.active :
    Object.values(exploration.runs).sort((a,b)=>b.at-a.at)[0]?.id || ''
}

function scheduleSync(owner:string) {
  clearTimeout(syncTimer)
  syncTimer = window.setTimeout(async()=>{
    try {
      const bag = await syncSearchMemory(owner)
      if (owner===exploration.owner && !exploration.running) mergeMemory(bag,false)
    } catch { /* 本機資料仍可使用 */ }
  },750)
}

async function persist(values:Record<string,unknown>, owner=exploration.owner) {
  if (!owner || owner!==exploration.owner) return
  try { await writeSearchMemory(owner,values); scheduleSync(owner);return true }
  catch { if (owner===exploration.owner) {exploration.status='本機儲存暫不可用。';return false} }
}
function savedRun(run:Run) {
  // Brave 搜尋結果與短期外部縮圖不進入永久儲存。Commons 只保存經 API 核對可索引的照片資訊。
  const results = run.results.filter(item=>item.albumId || (item.access==='licensed' && item.provider==='commons'))
  return {...run,results,group:results.some(item=>item.page_url===run.group)?run.group:'',omitted:run.omitted + run.results.length-results.length}
}
function localPreview(item:Result) {
  if (item.kind!=='image' || item.provider!=='serper' || item.access!=='thumbnail') return false
  try {
    const thumb=new URL(item.thumb_url)
    const page=new URL(item.page_url)
    return thumb.protocol==='https:' && /^encrypted-tbn\d+\.gstatic\.com$/i.test(thumb.hostname) &&
      !thumb.username && !thumb.password && /^(https?):$/.test(page.protocol) && !page.username && !page.password
  } catch {return false}
}
export async function restoreExplorationPhotos(run:Run) {
  const owner=exploration.owner
  if (!owner) return
  try {
    const saved=await readLocalSearchPreviews<Result>(owner,run.id)
    if (owner!==exploration.owner || exploration.runs[run.id]!==run || !saved?.length) return
    const keys=new Set(run.results.map(item=>item.key))
    const restored=saved.filter(item=>localPreview(item) && !keys.has(item.key))
    run.results.push(...restored)
    run.omitted=Math.max(0,run.omitted-restored.length)
  } catch {
    if (owner===exploration.owner) run.storageError='無法讀取這筆紀錄的本機縮圖'
  }
}
const formRecord = () => ({form:exploration.form,active:exploration.active})
export function saveExploreForm(immediate = false) {
  clearTimeout(formTimer)
  const owner = exploration.owner
  if (immediate) return persist({[settingsKey]:formRecord()},owner)
  formTimer = window.setTimeout(()=>void persist({[settingsKey]:formRecord()},owner),200)
}
async function checkpoint(run:Run,owner:string) {
  if (!owner || owner!==exploration.owner || exploration.runs[run.id]!==run) return
  const previews=run.results.filter(localPreview).map(item=>({...item,image_url:'',display:false,analysis_allowed:false}))
  const saved=await Promise.allSettled([
    persist({[runKey(run.id)]:savedRun(run),[settingsKey]:formRecord()},owner),
    previews.length ? writeLocalSearchPreviews(owner,run.id,previews) : Promise.resolve(),
  ])
  if (saved.some(result=>result.status==='rejected' || result.value===false))
    run.storageError='探索結果無法寫入本機紀錄'
}
export function recordExploreThumbnail(run:Run,key:string,loaded:boolean) {
  const value=loaded ? 'loaded' : 'failed'
  run.thumbnails ||= {}
  if (run.thumbnails[key]===value) return
  run.thumbnails[key]=value
  window.clearTimeout(thumbnailTimer)
  const owner=exploration.owner
  thumbnailTimer=window.setTimeout(()=>void checkpoint(run,owner),500)
}
export function explorationDiagnostics(run:Run,shown:number,available:number) {
  const thumbnails=Object.values(run.thumbnails || {})
  const sum=(field:'rawImages'|'rawWeb'|'accepted'|'ms')=>run.log.reduce((count,entry)=>count+(entry[field] || 0),0)
  return {search:run.intent.query,mode:run.intent.aim,apiCalls:run.calls,rawImages:sum('rawImages'),rawWeb:sum('rawWeb'),
    parsedImages:run.log.filter(entry=>entry.kind==='images').reduce((count,entry)=>count+entry.accepted,0),
    loadedThumbnails:thumbnails.filter(value=>value==='loaded').length,failedThumbnails:thumbnails.filter(value=>value==='failed').length,
    shown,availablePhotos:available,sessionOnlyOmitted:run.omitted,ms:sum('ms'),storageError:run.storageError,requests:run.log}
}
const onAuth = () => sb.auth.onAuthStateChange((_event,session) => {
  if (!exploration.owner || session?.user.id===exploration.owner) return
  request?.abort()
  sessionExcluded.clear()
  sessionFavorites.clear()
  generation++
  clearTimeout(formTimer)
  clearTimeout(thumbnailTimer)
  clearTimeout(syncTimer)
  initialized = undefined
  Object.assign(exploration,{owner:'',ready:false,running:false,active:'',runs:{},form:blankForm(),pref:emptyPreferences(),albums:[],status:'',usage:[]})
})

export function openExploration() {
  if (initialized) return initialized
  const token = generation
  initialized = (async()=>{
    const { data } = await sb.auth.getSession()
    if (token!==generation) return
    const owner = data.session?.user.id
    if (!owner) { initialized=undefined; return }
    exploration.owner=owner
    const safe = ()=>owner===exploration.owner && generation===token
    try { const bag=await readSearchMemory(owner); if (safe()) mergeMemory(bag,true) }
    catch { if (safe()) exploration.status='瀏覽器紀錄暫不可用。' }
    if (!safe()) return
    exploration.ready=true
    const draft = JSON.stringify(exploration.form)
    void syncSearchMemory(owner).then(bag=>{
      if (safe() && !exploration.running) mergeMemory(bag,JSON.stringify(exploration.form)===draft)
    }).catch(()=>{})
    void Promise.allSettled([get('/favorites',{type:'album'}),get('/home')]).then(([favorites,home])=>{
      if (!safe()) return
      const mine=favorites.status==='fulfilled' ? (favorites.value.items || []).flatMap((item:any)=>item.album?[{...item.album,ownFavorite:true}]:[]) : []
      const shelf=home.status==='fulfilled' ? (home.value.sections || []).flatMap((section:any)=>section.items || []) : []
      exploration.albums=[...new Map<number,any>([...shelf,...mine].map(item=>[Number(item.id),item])).values()]
    })
    void refreshExploreQuota()
  })().catch(()=>{ if (token===generation) { exploration.status='登入狀態暫不可用。'; initialized=undefined } })
  return initialized
}
onAuth()

export async function refreshExploreQuota() {
  const owner=exploration.owner
  try {
    const result=await gwCall('status')
    if (owner===exploration.owner) exploration.usage=(result?.providers || []).filter((item:any)=>['serper','brave'].includes(item.key))
  } catch { /* 既有查詢操作仍可使用 */ }
}

function configKey(intent:Intent,options:Options) {
  const values=[intent.query,intent.pageTitle,intent.person,intent.brand,intent.language,intent.country,intent.aim,
    options.engine,options.depth,limitFor(options.depth,options.custom),options.imageCount || 50]
  if (intent.scope && intent.scope!=='web') values.push(intent.scope)
  return JSON.stringify(values)
}
export const explorationRanker = (run:Run) => new ResultQualityRanker(run.intent,exploration.pref)
function initialProviders(mode:Engine,scope:Intent['scope']): ('serper'|'brave')[] {
  return mode==='google' ? ['serper'] : mode==='brave' ? ['brave'] : scope==='instagram' || scope==='threads' ? ['serper','brave'] : ['brave','serper']
}
const jobKey = (job:Job) => JSON.stringify([job.provider,job.kind,job.query,job.page || 1])
export function explorationPhotoRecoveryJobs(run:Run) {
  const jobs=new Map<string,Job>()
  for (const entry of run.log) {
    if (entry.provider!=='serper' || entry.kind!=='images' || !entry.accepted || entry.error || !entry.query?.trim()) continue
    const job:Job={provider:'serper',kind:'images',query:entry.query,page:entry.page}
    jobs.set(jobKey(job),job)
  }
  return [...jobs.values()]
}

export async function recoverExplorationPhotos(run:Run) {
  if (exploration.running || !exploration.ready || exploration.active!==run.id) return
  const owner=exploration.owner
  const jobs=explorationPhotoRecoveryJobs(run)
  if (!owner || !jobs.length) return
  const ctl=request=new AbortController()
  const active=()=>request===ctl && exploration.owner===owner && !ctl.signal.aborted
  exploration.running=true
  run.storageError=undefined
  const keys=new Set(run.results.map(item=>item.key))
  let added=0
  let failed=''
  try {
    for (const [index,job] of jobs.entries()) {
      if (!active()) break
      run.message=`正在補建歷史照片 ${index+1}／${jobs.length}`
      const response=await requestImages({provider:job.provider,q:job.query,lang:run.intent.language,
        country:run.intent.country,page:job.page,count:run.imageCount || 50},ctl.signal)
      if (!active()) break
      if (!response.ok) {
        failed=response.error || 'Google 圖片搜尋暫不可用'
        break
      }
      const photos:Result[]=[]
      for (const row of response.items) {
        const item=normalizeResult(row,job.provider,job.kind,run.intent)
        if (!item || !localPreview(item) || keys.has(item.key) || isBlocked(item.host,exploration.pref)) continue
        keys.add(item.key)
        photos.push(item)
      }
      run.results.push(...photos)
      added+=photos.length
      run.omitted=Math.max(0,run.omitted-photos.length)
      await checkpoint(run,owner)
    }
  } catch(error) {
    if (active()) failed=(error as Error).message
  } finally {
    if (request===ctl && exploration.owner===owner) {
      run.message=added ? `已為這筆紀錄補建 ${added} 張照片。${failed ? '後續查詢停止：'+failed : ''}` :
        ctl.signal.aborted ? '已停止補建照片。' : failed || 'Google 這次沒有回傳可保存的縮圖。'
      await checkpoint(run,owner)
      if (request===ctl) {
        request=undefined
        exploration.running=false
      }
    }
  }
}

const targetFor=(depth:Depth)=>depth==='quick' ? 20 : 48
function photoCount(run:Run) {
  return explorationRanker(run).rank(run.results).filter(({item})=>item.kind==='image' && item.access!=='source' &&
    run.thumbnails?.[item.key]!=='failed' && !sessionExcluded.has(item.key)).length
}

function chooseJob(run:Run, ready:Provider[], failed:Set<string>, baseJobs:number):Job|undefined {
  const completed=new Map(run.log.map(entry=>[jobKey(entry),entry]))
  const available=(kind:Kind)=>ready.filter(provider=>!failed.has(provider+':'+kind))
  const photoProviders=available('images')
  const candidates:Job[]=[]
  const add=(provider:Provider|undefined,kind:Kind,phase=0,page=1)=>{
    if (provider) candidates.push({provider,kind,query:queryFor(run.intent,kind,phase),...(page>1 ? {page} : {})})
  }
  const next=()=>candidates.find(job=>!completed.has(jobKey(job)))
  if (run.intent.aim==='web') {
    for (const phase of [0,1,2,3]) for (const provider of available('web')) add(provider,'web',phase)
    return next()
  }
  const count=photoCount(run)
  const social=run.intent.scope==='instagram' || run.intent.scope==='threads'
  const searchedWeb=run.log.slice(baseJobs).some(entry=>entry.kind==='web')
  const sourcesFound=run.results.some(item=>item.kind==='source')
  if (social && run.intent.aim==='mixed' && !count && !sourcesFound && !searchedWeb &&
      run.log.length>baseJobs && run.log.length-baseJobs+1>=run.limit) {
    add(available('web')[0],'web')
    if (next()) return next()
  }
  const needsOther=run.engine==='dual' && photoProviders.some(provider=>!run.log.some(entry=>entry.provider===provider && entry.kind==='images'))
  if (count<run.target || needsOther) {
    for (const provider of photoProviders) add(provider,'images')
    if (next()) return next()
    // 先延伸有回傳圖片的 Google 查詢。Brave 圖片沒有分頁。
    for (const phase of [0,1]) {
      if (!photoProviders.includes('serper')) break
      const query=queryFor(run.intent,'images',phase)
      for (let page=2;page<=5;page++) {
        const previous=completed.get(jobKey({provider:'serper',kind:'images',query,page:page-1}))
        if (!previous || previous.error || (previous.rawImages ?? previous.received)<10) break
        add('serper','images',phase,page)
      }
      if (phase===0) add('serper','images',1)
    }
    if (next()) return next()
    const braveYield=run.log.some(entry=>entry.provider==='brave' && entry.kind==='images' && entry.accepted>0)
    if (photoProviders.includes('brave') && (!count || braveYield || run.engine==='brave')) add('brave','images',1)
    if (next()) return next()
    if (!count && run.engine==='smart' && (!run.intent.scope || run.intent.scope==='web') && !failed.has('commons:images')) add('commons','images')
    if (next()) return next()
  }
  // 混合模式最多用一筆查詢補來源，且只在圖片已達目標或已無可用圖片工作後執行。
  if (run.intent.aim==='mixed' && (count || social && !sourcesFound) && !searchedWeb) {
    add(available('web')[0],'web')
  }
  return next()
}

function enough(run:Run) {
  return run.intent.aim==='web' && explorationRanker(run).rank(run.results).filter(row=>row.item.kind==='source').length>=5
}
function ageSort(current:Run,newer:Run) { return newer.at-current.at }
export function selectExploration(id:string) {
  if (!exploration.runs[id]) return
  exploration.active=id
  void saveExploreForm(true)
}
export async function removeExploration(id:string) {
  if (exploration.running) return
  delete exploration.runs[id]
  if (exploration.active===id) exploration.active=Object.values(exploration.runs).sort(ageSort)[0]?.id || ''
  await deleteLocalSearchPreviews(exploration.owner,id).catch(()=>{exploration.status='無法移除本機縮圖索引'})
  await persist({[runKey(id)]:null,[settingsKey]:formRecord()})
}
export async function sortExploration(run:Run,sort:Sort) {
  run.sort=sort
  await checkpoint(run,exploration.owner)
}
export async function groupExploration(run:Run,group:string) {
  run.group=group
  await checkpoint(run,exploration.owner)
}
export function stopExploration() { request?.abort() }

function learn(keys:string[],weight:number) {
  if (!exploration.pref.enabled) return
  for (const key of keys) exploration.pref.scores[key]=Math.max(-20,Math.min(20,(exploration.pref.scores[key] || 0)+weight))
}
export function exploreFeedback(item:Result,action:'like'|'less'|'ignore'|'view') {
  if (sessionStorage.getItem('wp-private')==='1' || !exploration.pref.enabled) return
  const pref = exploration.pref
  const liked = pref.favorites[item.key] || sessionFavorites.has(item.key)
  if (action==='like') {
    if (liked) { delete pref.favorites[item.key];sessionFavorites.delete(item.key) }
    else if (item.access==='licensed') pref.favorites[item.key]=true
    else sessionFavorites.add(item.key)
  }
  if (action==='ignore' && item.access==='licensed') pref.excluded[item.key]=true
  if (action==='ignore' && item.access!=='licensed') {
    // 受保存限制的 API 回應只在本工作階段排除，不送到雲端。
    if (!sessionExcluded.has(item.key)) sessionExcluded.add(item.key)
  }
  learn(preferenceKeys(item),action==='like' ? (liked?-4:4) : action==='less' ? -3 : action==='ignore' ? -6 : 1)
  void persist({[preferenceKey]:pref})
}
export const sessionExcluded=reactive(new Set<string>())
export const sessionFavorites=reactive(new Set<string>())
export function learnExploreAlbum(album:any) {
  if (!exploration.pref.enabled || sessionStorage.getItem('wp-private')==='1') return
  const host=String(album.source_host || '').trim()
  const country=String(album.country || '').toUpperCase()
  const tags=(Array.isArray(album.categories) ? album.categories : []).map((category:string)=>
    'topic:'+({fashion:'editorial',cheerleader:'cheer',gravure:'portrait',swimsuit:'swim',bikini:'swim'} as Record<string,string>)[category]).filter((key:string)=>!key.endsWith('undefined'))
  learn([...tags,...(country?['region:'+country]:[]),...(host?['host:'+host]:[])],album.ownFavorite?3:1)
  void persist({[preferenceKey]:exploration.pref})
}
export function blockExploreHost(value:string) {
  const host = value.trim().toLowerCase().replace(/^www\./,'')
  if (!/^(?:[a-z\d-]+\.)+[a-z]{2,63}$/i.test(host) || exploration.pref.blocked.includes(host)) return false
  exploration.pref.blocked.push(host)
  void persist({[preferenceKey]:exploration.pref})
  return true
}
export function removeExploreHost(host:string) {
  exploration.pref.blocked=exploration.pref.blocked.filter(value=>value!==host)
  void persist({[preferenceKey]:exploration.pref})
}
export function changePersonalization(on:boolean) {
  exploration.pref.enabled=on
  void persist({[preferenceKey]:exploration.pref})
}
export function resetExplorePreferences() {
  const enabled=exploration.pref.enabled
  exploration.pref={...emptyPreferences(),enabled}
  sessionExcluded.clear()
  sessionFavorites.clear()
  void persist({[preferenceKey]:exploration.pref})
}

async function visionPass(run:Run, signal:AbortSignal) {
  if (capState.model!=='smolvlm2-500m') { run.message='已依來源文字排序。';return }
  const top=explorationRanker(run).rank(run.results).filter(row=>row.item.access==='licensed').slice(0,3)
  if (!top.length) { run.message='沒有可供本機分析的授權圖片，已使用來源文字排序。';return }
  const pending=top.map(row=>row.item).filter(item=>{
    if (item.caption) return false
    const prior=getCaption(item)
    if (!prior?.text) return true
    item.caption=prior.text
    run.vision++
    return false
  })
  if (pending.length && capState.status!=='ready' && !(await smolCachedModel())) {
    run.message=run.vision ? '已使用本機判讀快取；其餘照片依來源文字排序。' : '裝置尚無完整的 SmolVLM2 快取，已使用來源文字排序。'
    return
  }
  run.phase='vision'
  run.message='正在分析排名較高的授權照片'
  for (const item of pending) {
    signal.throwIfAborted()
    const input=await resolveImageInput(item,item.thumb_url,signal).catch(()=>null)
    if (!input || signal.aborted) continue
    const result=await describe(item,input,signal).catch(()=>null)
    if (result?.text) { item.caption=result.text;run.vision++ }
  }
  run.message=run.vision ? '已加入本機照片判讀' : '照片無法讀取，已使用來源文字排序。'
}
export async function analyzeExploration(run:Run) {
  if (exploration.running || !run.results.some(item=>item.kind==='image')) return
  exploration.running=true
  const ctl=request=new AbortController()
  try { await visionPass(run,ctl.signal) }
  catch { /* 保留來源文字與已判讀結果 */ }
  finally { if (request===ctl) { run.phase=ctl.signal.aborted?'stopped':'done';exploration.running=false;request=undefined;await checkpoint(run,exploration.owner) } }
}

export async function startExploration(intent:Intent,options:Options,resume?:Run,force=false) {
  if (exploration.running || !exploration.ready || !(intent.query || intent.pageTitle || intent.person || intent.brand)) return
  const owner=exploration.owner
  const signature=configKey(intent,options)
  const existing=Object.values(exploration.runs).sort(ageSort).find(run=>run.key===signature)
  if (!force && !resume && existing?.results.some(item=>item.kind==='image' || intent.aim==='web')) {
    selectExploration(existing.id)
    existing.message='已開啟歷史結果。點「繼續搜尋」取得更多照片。'
    return
  }
  const limit=limitFor(options.depth,options.custom)
  if (options.engine==='dual' && limit<2) { exploration.status='雙引擎探索最少需要 2 次查詢。';return }
  const ctl=request=new AbortController()
  exploration.running=true
  const run=reactive<Run>(resume || {id:crypto.randomUUID(),key:signature,intent,engine:options.engine,depth:options.depth,limit,target:targetFor(options.depth),at:Date.now(),sort:'rank',imageCount:options.imageCount || 50,
    phase:'idle',calls:0,examined:0,results:[],log:[],message:'',omitted:0,vision:0})
  exploration.runs[run.id]=run
  exploration.active=run.id
  if (resume) run.target=Math.max(run.target+targetFor(run.depth),photoCount(run)+targetFor(run.depth))
  const baseCalls=run.calls
  const baseJobs=run.log.length
  const providers=initialProviders(run.engine,run.intent.scope)
  const failed=new Set<string>()
  const index=new Map(run.results.map(item=>[item.key,item]))
  const albums=recommendedAlbums()
  if (run.intent.aim!=='images' && (!run.intent.scope || run.intent.scope==='web')) for (const album of albums) {
    const result=albumResult(album)
    if (result && explorationRanker(run).rank([result]).length && !index.has(result.key)) index.set(result.key,result)
  }
  run.message='已整理搜尋對象及主題'
  run.phase='sources'
  if (sessionStorage.getItem('wp-private')!=='1') {
    learn(run.intent.topics.map(topic=>'topic:'+topic),1)
    if (run.intent.country) learn(['region:'+run.intent.country],1)
    void persist({[preferenceKey]:exploration.pref},owner)
  }
  await checkpoint(run,owner)
  async function execute(job:Job) {
    const started=performance.now()
    const options={provider:job.provider,q:job.query,lang:run.intent.language,country:run.intent.country,page:job.page||1,count:run.imageCount || 50}
    const response=await (job.kind==='images' ? requestImages(options,ctl.signal) : gwCall('explore_search',{...options,kind:'web'},ctl.signal))
      .catch((err:Error & {status?:number})=>({ok:false,error:err.message,http_status:err.status}))
    if (ctl.signal.aborted) return
    const calls=Number(response?.api_calls || 0)
    run.calls+=calls
    const data=job.kind==='web' ? response?.results : response?.items
    const raw=Array.isArray(data) ? data : []
    const rawCount=Number(response?.raw ?? raw.length)
    run.examined+=rawCount
    let accepted=0
    const excluded:Record<string,number>={...response?.hidden}
    const reject=(reason:string)=>{excluded[reason]=(excluded[reason] || 0)+1}
    const admitted:Record<string,unknown>[]=[]
    for (const value of raw) {
      if (!value || typeof value!=='object') {reject('無效資料列');continue}
      const result=normalizeResult(value,job.provider,job.kind,run.intent)
      if (!result) {reject('無可展示圖片或來源受限');continue}
      if (isBlocked(result.host,exploration.pref)) {reject('封鎖來源');continue}
      const previous=index.get(result.key)
      if (previous) {reject('重複圖片或來源');continue}
      index.set(result.key,result)
      if (result.access==='licensed' && job.kind==='images') admitted.push({...value,...result})
      if (result.kind!=='source' || job.kind==='web') accepted++
    }
    run.results=[...index.values()]
    if (admitted.length) void import('../people-catalog/associate')
      .then(({indexPersonPhotos})=>indexPersonPhotos(admitted,ctl.signal)).catch(()=>{run.storageError='人物照片索引寫入失敗'})
    if (!response?.ok || response?.http_status===429) failed.add(job.provider+':'+job.kind)
    run.log.push({...job,calls,received:raw.length,accepted,excluded,rawImages:job.kind==='images'?rawCount:0,rawWeb:job.kind==='web'?rawCount:0,
      endpoint:job.kind==='images' ? imageEndpoint(job.provider) : job.provider==='brave' ? 'https://api.search.brave.com/res/v1/web/search' : 'https://google.serper.dev/search',
      http:response?.http_status,ms:Math.round(performance.now()-started),responseType:response?.response_type || (response?.ok ? job.kind : 'error'),
      error:response?.ok?'':response?.error || response?.switched?.at(-1)?.message || '搜尋來源暫不可用'})
    await checkpoint(run,owner)
  }
  try {
    // 每次執行只派發單一供應商。服務端也限制每個工作最多一個付費來源。
    while (!ctl.signal.aborted && run.calls-baseCalls<limit && run.log.length-baseJobs<limit && !enough(run)) {
      const job=chooseJob(run,providers,failed,baseJobs)
      if (!job) break
      run.phase=run.log.length>2?'refine':job.kind==='web'?'sources':'images'
      run.message=run.phase==='refine'?'根據結果品質補充搜尋':job.kind==='web'?'正在尋找公開人物及相簿來源':'正在取得照片'
      await execute(job)
    }
    if (options.visual && run.results.some(item=>item.access==='licensed') && !ctl.signal.aborted) await visionPass(run,ctl.signal)
  } catch (e) {
    if (!ctl.signal.aborted) run.message=(e as Error).message
  } finally {
    if (request===ctl) {
      const count=explorationRanker(run).rank(run.results).filter(row=>run.intent.aim==='web' ? row.item.kind==='source' : row.item.kind==='image').length
      run.phase=ctl.signal.aborted?'stopped':count || !run.log.some(log=>log.error)?'done':'error'
      if (ctl.signal.aborted) run.message='已停止，保留已取得的結果。'
      else if (run.phase==='error') run.message=run.log.find(log=>log.error)?.error || '搜尋服務暫不可用。'
      else if (!count && (run.intent.scope==='instagram' || run.intent.scope==='threads') && run.results.some(result=>result.kind==='source')) run.message='已找到公開貼文，可從來源分頁開啟原文。'
      else if (!count) run.message=run.intent.aim==='web' ? '未找到符合條件的來源。' :
        run.log.some(log=>log.rawImages) ? '圖片回應已收到，但解析或來源過濾後沒有可顯示的照片。' : '圖片 API 沒有回傳照片。'
      else if (!run.vision) run.message=run.intent.aim==='web' ? '搜尋完成' : `本次找到 ${photoCount(run)} 張可瀏覽照片。`
      exploration.running=false
      request=undefined
      await checkpoint(run,owner)
      void refreshExploreQuota()
    }
  }
}

export function recommendedAlbums() {
  const { albums,pref } = exploration
  const score=(a:any)=>!pref.enabled?0:(a.ownFavorite?6:0)+(pref.scores['region:'+String(a.country||'').toUpperCase()] || 0) +
    Object.entries(pref.scores).filter(([key])=>key.startsWith('topic:')&& JSON.stringify(a.categories||[]).includes(key.slice(6))).reduce((total,[,v])=>total+v,0)
  return [...albums].filter(a=>!a.source_host || !isBlocked(a.source_host,pref)).sort((a,b)=>score(b)-score(a))
}
function albumResult(album:any):Result|null {
  if (!album.id) return null
  const url='https://eltos00.github.io/world-photobook/#/album/'+album.id
  const result=normalizeResult({url:album.url,title:album.title_zh || album.title,desc:album.description},'commons','web',{country:String(album.country||'').toUpperCase(),language:''} as Intent)
  if (!result) return null
  return {...result,key:'album:'+album.id,url,albumId:album.id,summary:true}
}
