import { reactive } from 'vue'
import { sb, SUPABASE_KEY, SUPABASE_URL } from '../sb'
import { createRound,recoveredRound,schedule,type Round } from './scheduler'
import { defaultPreference,defaultSettings,learn,sources,type Settings,type Task,type preferenceWeights } from './plan'
import { canKeepPhoto,type Photo } from './results'
import { readSearchMemory,writeSearchMemory,syncSearchMemory } from './memory'

export const searchState=reactive({ owner:'', current:'' as string, rounds:{} as Record<string,Round>, photos:{} as Record<string,Photo>,
  settings:defaultSettings(), pref:defaultPreference(), running:false, working:null as Task|null, ready:false, error:'', sync:'' })
let job:AbortController|undefined
let syncTimer:number|undefined
let ownerGeneration=0
const applied=new Map<string,number>()
const keyFor=(id:string)=>'run:'+id
function read(bag:Awaited<ReturnType<typeof readSearchMemory>>, owner:string) {
  if (owner!==searchState.owner) return
  const note=bag.settings?.revision !== applied.get('settings') ? bag.settings?.payload as {settings:Settings;current:string}|undefined : undefined
  const pref=bag.preference?.revision !== applied.get('preference') ? bag.preference?.payload as ReturnType<typeof defaultPreference>|undefined : undefined
  if (note?.settings && !searchState.running) { searchState.settings=note.settings; applied.set('settings',bag.settings.revision) }
  if (pref?.scores && !searchState.running) { searchState.pref=pref; applied.set('preference',bag.preference.revision) }
  for (const row of Object.values(bag)) {
    if (row.revision <= (applied.get(row.item_key) || 0) || searchState.running) continue
    if (row.item_key.startsWith('photo:')) {
      const key=row.item_key.slice(6)
      if (row.payload) searchState.photos[key]=row.payload as Photo
      else delete searchState.photos[key]
      applied.set(row.item_key,row.revision)
    } else if (row.item_key.startsWith('run:')) {
      const id=row.item_key.slice(4)
      if (!row.payload) { if (id!==searchState.current || !searchState.running) delete searchState.rounds[id] }
      else searchState.rounds[id]=recoveredRound(row.payload as Round)
      applied.set(row.item_key,row.revision)
    }
  }
  if (!searchState.running && note?.current && searchState.rounds[note.current]) searchState.current=note.current
  if (!searchState.current || !searchState.rounds[searchState.current]) {
    searchState.current=Object.values(searchState.rounds).sort((a,b)=>b.at-a.at)[0]?.id || ''
  }
}
function syncSoon() {
  window.clearTimeout(syncTimer)
  const owner=searchState.owner
  if (!owner) return
  syncTimer=window.setTimeout(async()=>{
    if (owner!==searchState.owner) return
    try { read(await syncSearchMemory(owner),owner); if (owner===searchState.owner) searchState.sync='已同步' }
    catch { if (owner===searchState.owner) searchState.sync='同步暫不可用，本機進度已保留' }
  },500)
}
async function memory(values:Record<string,unknown>,owner=searchState.owner) {
  if (!owner || owner!==searchState.owner) return
  try {
    const bag=await writeSearchMemory(owner,values)
    if (owner===searchState.owner) {
      for (const key of Object.keys(values)) applied.set(key,bag[key].revision)
      syncSoon()
    }
  }
  catch { if (owner===searchState.owner) searchState.sync='本機儲存失敗，請檢查瀏覽器空間' }
}
export async function openSearchMemory(owner:string) {
  if (searchState.owner===owner && searchState.ready) return
  job?.abort(); job=undefined
  window.clearTimeout(syncTimer)
  applied.clear()
  const generation=++ownerGeneration
  Object.assign(searchState,{ owner,current:'',rounds:{},photos:{},running:false,working:null,ready:false,error:'',sync:'',settings:defaultSettings(),pref:defaultPreference() })
  if (!owner) return
  try {
    read(await readSearchMemory(owner),owner)
    if (generation===ownerGeneration) { searchState.ready=true; syncSoon() }
  } catch { if (generation===ownerGeneration) { searchState.ready=true; searchState.sync='瀏覽器儲存暫不可用' } }
}
function settingsRecord() { return {settings:searchState.settings,current:searchState.current} }
function savedRound(round:Round) {
  return {...round,keys:round.keys.filter(key=>key.length<2100 && searchState.photos[key] && canKeepPhoto(searchState.photos[key]))}
}
function checkpoint(round:Round,photos:Photo[]=[],owner=searchState.owner) {
  const entries=Object.fromEntries(photos.filter(p=>canKeepPhoto(p) && p.key.length<2100).map(p=>['photo:'+p.key,p]))
  return memory({...entries,[keyFor(round.id)]:savedRound(round),settings:settingsRecord(),preference:searchState.pref},owner)
}
async function fetchStep(task:Task, signal:AbortSignal) {
  const body=task.source==='commons'?{action:'commons_search',q:task.query,cursor:task.cursor}:
    { action:'search',kind:'images',q:task.query,lang:task.locale==='zh-hant'||task.locale==='zh-hans'?'zh':task.locale,
      country:task.country,page:task.page,prefer:task.source,exclude:[...sources.filter(s=>s!==task.source),'gemini'],count:30,maxCalls:1 }
  const {data}=await sb.auth.getSession()
  signal.throwIfAborted()
  const token=data.session?.access_token
  if (!token) throw new Error('請先登入')
  const result=await fetch(SUPABASE_URL+'/functions/v1/wp-gw',{
    method:'POST',signal,headers:{ apikey:SUPABASE_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json' },body:JSON.stringify(body),
  })
  const payload=await result.json()
  if (!result.ok) throw new Error(payload.error || payload.message || '搜尋失敗 HTTP '+result.status)
  return payload
}
export async function startRound() {
  if (!searchState.owner || !searchState.ready || searchState.running) return
  const {settings,pref}=searchState
  if (!settings.topics.length || !settings.languages.length || !settings.providers.length) {
    searchState.error='請至少選擇一個主題、語言及來源'
    return
  }
  const safe={...settings,target:Math.max(1,Math.min(5000,Math.floor(settings.target)||100)),
    maxCalls:Math.max(1,Math.min(100,Math.floor(settings.maxCalls)||12))}
  const round=createRound(safe,pref)
  searchState.current=round.id
  searchState.rounds[round.id]=round
  return resumeRound()
}
export async function resumeRound() {
  const round=searchState.rounds[searchState.current]
  if (!round || searchState.running || round.status==='done' || !searchState.owner) return
  const owner=searchState.owner
  const ctl=new AbortController()
  job=ctl
  const active=()=>job===ctl&&!ctl.signal.aborted&&owner===searchState.owner
  round.status='running'
  searchState.running=true
  searchState.error=''
  try {
    await checkpoint(round,[],owner)
    await schedule(round,searchState.pref,new Set(round.keys),{
      active,signal:ctl.signal,fetch:fetchStep,working(task) { searchState.working=task },
      publish(photos) {
        for (const photo of photos) {
          const prev=searchState.photos[photo.key]
          searchState.photos[photo.key]=prev && canKeepPhoto(prev) ? prev : {...photo,favorite:prev?.favorite,viewedAt:prev?.viewedAt}
        }
        if (photos.length) {
          const task=searchState.working!
          learn(searchState.pref,'search','topic:'+task.topic,round.id)
          learn(searchState.pref,'search','lang:'+task.locale,round.id)
        }
      },
      checkpoint:(r,p)=>checkpoint(r,p,owner),
    })
    if (active()) {
      round.status=round.index>=round.tasks.length||round.keys.length>=round.settings.target?'done':'paused'
      await checkpoint(round,[],owner)
    }
  } finally {
    if (job===ctl) { job=undefined; searchState.running=false; searchState.working=null }
  }
}
export function stopRound(status:'paused'|'stopped'='stopped') {
  const round=searchState.rounds[searchState.current]
  if (round?.status!=='running') return
  job?.abort(); job=undefined
  round.status=status
  searchState.running=false
  searchState.working=null
  void checkpoint(round)
}
export function selectRound(id:string) {
  if (!searchState.rounds[id]||searchState.running) return
  searchState.current=id
  void memory({ settings:settingsRecord() })
}
export function savePreferences() { return memory({preference:searchState.pref,settings:settingsRecord()}) }
export function changePhoto(photo:Photo,action:'view'|'favorite'|'dislike') {
  const target=searchState.photos[photo.key]
  if (!target || (action==='view' && sessionStorage.getItem('wp-private')==='1')) return
  if (action==='favorite') {
    target.favorite=!target.favorite
    if (!target.favorite) { if (canKeepPhoto(target)) void memory({['photo:'+target.key]:target}); return }
  }
  const actual=action==='view'&&target.viewedAt?'revisit':action
  if (action==='view') target.viewedAt=Date.now()
  for (const key of ['topic:'+target.topic,'host:'+target.host,'lang:'+target.locale]) learn(searchState.pref,actual,key,target.key)
  void memory({ preference:searchState.pref,...(canKeepPhoto(target)?{['photo:'+target.key]:target}:{}) })
}
export function rememberView(round:Round) { return checkpoint(round) }
export async function deleteRounds(ids:string[]) {
  if (searchState.running) return
  for (const id of ids) delete searchState.rounds[id]
  if (!searchState.rounds[searchState.current]) searchState.current=Object.keys(searchState.rounds)[0]||''
  const referenced=new Set(Object.values(searchState.rounds).flatMap(round=>round.keys))
  const removed=Object.values(searchState.photos).filter(p=>!referenced.has(p.key)&&!p.favorite)
  for (const p of removed) delete searchState.photos[p.key]
  await memory({...Object.fromEntries(ids.map(id=>[keyFor(id),null])),
    ...Object.fromEntries(removed.filter(canKeepPhoto).map(p=>['photo:'+p.key,null])), settings:settingsRecord() })
}
export async function deletePhoto(key:string) {
  if (searchState.running || searchState.photos[key]?.favorite) return
  delete searchState.photos[key]
  const records:Record<string,unknown>={['photo:'+key]:null}
  for (const round of Object.values(searchState.rounds)) if (round.keys.includes(key)) {
    round.keys=round.keys.filter(value=>value!==key)
    records[keyFor(round.id)]=savedRound(round)
  }
  await memory(records)
}

export function recordSearchPreference(action:keyof typeof preferenceWeights,key:string,entry:string) {
  if (!searchState.owner || !searchState.ready || sessionStorage.getItem('wp-private')==='1') return
  learn(searchState.pref,action,key,entry)
  void memory({preference:searchState.pref})
}
