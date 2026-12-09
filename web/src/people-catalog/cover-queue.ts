import { shallowRef } from 'vue'
import { authState } from '../api'
import { CoverQuotaError, createCoverWikiLookup, searchCover, verifyCoverImage } from './cover-search'
import { isActiveCover, type CatalogCover, type CoverDiagnostic, type CoverQueue, type CoverTask } from './cover-types'
import type { Person } from './import'
import { catalogOwner, editCoverQueue, getPerson, listPeople, personPhotos, readCoverMiss, readCoverQueue, recordCoverCard, rememberCoverMiss, updatePerson } from './store'

export const coverQueue=shallowRef<CoverQueue>()
export const coverBusy=shallowRef(false)
const leaseMs=30_000

export async function loadCoverQueue() {
  const owner=catalogOwner.value
  const queue=await readCoverQueue()
  if (owner===catalogOwner.value) coverQueue.value=queue
}
async function edit(change:Parameters<typeof editCoverQueue>[0],cover?:CatalogCover,owner=catalogOwner.value) {
  if (owner!==catalogOwner.value) return
  const saved=await editCoverQueue(change,cover)
  if (owner===catalogOwner.value) coverQueue.value=saved
  return saved
}
export function protectedCover(person:Person) {
  return Boolean(person.cover || person.coverLocked || person.catalogCover?.coverLocked || person.catalogCover?.coverMode==='manual')
}
export async function createCoverQueue(people:Person[],refreshAuto:boolean,skipHidden:boolean,concurrency:number,provider:CoverQueue['provider']='union') {
  if (coverBusy.value || !people.length) return
  await edit(current=>{
    if (current?.state==='running' && current.lease && current.lease.until>Date.now()) throw new Error('目前仍有封面更新任務，請先暫停或停止')
    return {id:'active',generation:crypto.randomUUID(),state:'paused',refreshAuto,skipHidden,provider,concurrency:Math.max(1,Math.min(20,Math.floor(concurrency) || 10)),
      tasks:[...new Map(people.map(person=>[person.id,person])).values()].map(person=>({personId:person.id,name:person.name,status:'pending',attempts:0}))}
  })
}
export async function setCoverQueueState(state:'paused'|'stopped') {
  return edit(current=>current ? {...current,state,reason:undefined} : undefined)
}
export async function skipCoverTask(personId:string) {
  return edit(current=>{
    const task=current?.tasks.find(item=>item.personId===personId)
    if (!current || !task || (task.status!=='pending' && (!isActiveCover(task.status) || task.status==='writing'))) return
    Object.assign(task,{status:'skipped',reason:'使用者略過',candidates:undefined})
    return current
  })
}
export async function retryCoverFailures() {
  await edit(current=>{
    if (!current || coverBusy.value || current.state==='running') return
    for (const task of current.tasks) if (task.status==='failed' || task.status==='no_result') Object.assign(task,{status:'pending',attempts:0,ignoreCache:true,reason:undefined,failure:undefined,stored:undefined,card:undefined})
    return {...current,state:'paused',reason:undefined}
  })
}
export async function updateCoverCard(cover:CatalogCover,displayed:boolean) {
  const owner=catalogOwner.value
  const saved=await recordCoverCard(cover,displayed)
  if (saved && owner===catalogOwner.value) coverQueue.value=saved
}
export async function acceptCoverCandidate(cover:CatalogCover) {
  const verified=await verifyCoverImage({...cover,coverMatchStatus:'confirmed'},AbortSignal.timeout(12_000))
  const person=await updatePerson(cover.personId,{cover:null,coverLocked:true,catalogCover:{...verified,coverMatchStatus:'confirmed',coverMode:'manual',coverLocked:true,coverUpdatedAt:new Date().toISOString()}})
  await edit(current=>{
    const task=current?.tasks.find(item=>item.personId===cover.personId)
    if (!task || task.status!=='pending_confirmation') return
    Object.assign(task,{status:'completed',reason:'已由使用者確認',candidates:undefined,decoded:true,stored:true,card:'waiting',source:verified.coverSourceUrl,coverUpdatedAt:person.catalogCover?.coverUpdatedAt})
    return current
  })
}
export async function runCoverQueue() {
  const queue=await readCoverQueue()
  if (!navigator.onLine || (queue?.provider !== 'commons' && !authState.isOwner)) throw new Error('請登入或選擇 Wikimedia Commons，並確認目前已連線')
  if (queue?.resumeAfter && queue.resumeAfter>Date.now()) throw new Error('請於 '+new Date(queue.resumeAfter).toLocaleTimeString('zh-TW')+' 後繼續')
  if (coverBusy.value) return
  const owner=catalogOwner.value
  coverBusy.value=true
  try {
    if (navigator.locks) await navigator.locks.request('wp-cover:'+owner,{ifAvailable:true},async lock=>{
      if (!lock) throw new Error('另一分頁正在更新封面')
      await processCoverQueue(owner,true)
    })
    else await processCoverQueue(owner,false)
  } finally {coverBusy.value=false}
}

async function processCoverQueue(owner:string,exclusive:boolean) {
  const token=crypto.randomUUID()
  const owns=(queue:CoverQueue|undefined)=>queue?.lease?.token===token
  const keepLease=()=>({token,until:Date.now()+leaseMs})
  const initial=await edit(current=>{
    if (!current || !current.tasks.some(task=>task.status==='pending' || isActiveCover(task.status))) return
    if (!exclusive && current.lease && current.lease.until>Date.now()) throw new Error('另一分頁正在更新封面或剛離線，請稍後再試')
    for (const task of current.tasks) if (isActiveCover(task.status)) task.status='pending'
    return {...current,state:'running',reason:undefined,resumeAfter:undefined,lease:keepLease()}
  },undefined,owner)
  if (!initial || !owns(initial)) return
  const {refreshAuto,skipHidden,provider}=initial
  const heartbeat=window.setInterval(()=>{
    void edit(queue=>queue && owns(queue) ? {...queue,lease:keepLease()} : undefined,undefined,owner).catch(()=>{})
  },8_000)
  async function finish(personId:string,patch:Partial<CoverTask>,cover?:CatalogCover,quota?:CoverQuotaError) {
    return edit(queue=>{
      if (!queue || !owns(queue) || queue.state==='stopped') return
      const task=queue.tasks.find(item=>item.personId===personId)
      if (!task || !isActiveCover(task.status)) return
      Object.assign(task,patch)
      if (quota) {
        queue.state='paused'
        queue.resumeAfter=Math.max(queue.resumeAfter || 0,quota.retryAt)
        queue.reason=quota.message+'，可於 '+new Date(queue.resumeAfter).toLocaleTimeString('zh-TW')+' 後繼續'
        queue.adaptiveLimit=Math.max(1,Math.floor(concurrency/2))
      }
      return queue
    },cover,owner)
  }
  const network=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection
  const deviceLimit=network?.saveData || /2g/.test(network?.effectiveType || '') ? 2 :
    navigator.hardwareConcurrency>0 && navigator.hardwareConcurrency<=2 ? 5 : 20
  const concurrency=Math.min(initial.concurrency,initial.adaptiveLimit || 20,deviceLimit)
  const sources={wikimedia:{active:0,limit:1,next:0,spacing:180},gateway:{active:0,limit:2,next:0,spacing:300}}
  let throttled:CoverQuotaError|undefined
  let storageError=false
  let cursor=0
  const controllers=new Map<string,AbortController>()
  const runnable=()=>owner===catalogOwner.value && navigator.onLine && (provider==='commons' || authState.isOwner)
  async function gate<T>(source:keyof typeof sources,signal:AbortSignal,work:()=>Promise<T>) {
    const slot=sources[source]
    for (;;) {
      signal.throwIfAborted()
      if (throttled) throw throttled
      if (!runnable() || !owns(coverQueue.value) || coverQueue.value?.state!=='running') throw new DOMException('佇列已暫停','AbortError')
      if (slot.active<slot.limit && Date.now()>=slot.next) break
      await new Promise(resolve=>window.setTimeout(resolve,Math.max(40,slot.next-Date.now())))
    }
    slot.active++
    slot.next=Date.now()+slot.spacing
    try {return await work()}
    catch(error){if (error instanceof CoverQuotaError) throttled=error;throw error}
    finally {slot.active--}
  }
  const wikiLookup=createCoverWikiLookup(gate)
  async function worker(people:Person[]) {
    while (runnable() && !throttled && !storageError) {
      let task:CoverTask|undefined
      await edit(queue=>{
        if (!queue || !owns(queue) || queue.state!=='running') return
        while (cursor<queue.tasks.length && queue.tasks[cursor].status!=='pending') cursor++
        task=queue.tasks[cursor++]
        if (!task) return
        task.status='searching'
        return queue
      },undefined,owner)
      if (!task) return
      const {personId}=task
      const diagnostics:CoverDiagnostic[]=[]
      const controller=new AbortController()
      controllers.set(personId,controller)
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20_000)])
      let writing=false
      try {
        const person=await getPerson(personId)
        if (!person || person.mergedInto) {
          await finish(personId,{status:'skipped',failure:'missing',reason:'找不到現行人物紀錄'});continue
        }
        if (skipHidden && person.isHidden) {
          await finish(personId,{status:'skipped',failure:'hidden',reason:'已隱藏人物'});continue
        }
        if (protectedCover(person) || !refreshAuto && person.catalogCover && !person.catalogCover.needsRepair) {
          await finish(personId,{status:'skipped',failure:protectedCover(person) ? 'locked' : 'existing',reason:'已保留既有封面'});continue
        }
        if (!refreshAuto && !task.ignoreCache && ((await readCoverMiss(personId,provider || 'union'))?.until || 0)>Date.now()) {
          await finish(personId,{status:'no_result',failure:'cached',reason:'近期查無可用封面，可從重試略過快取'});continue
        }
        const photos=await personPhotos(personId)
        const found=await searchCover(person,people,photos,signal,gate,diagnostics,wikiLookup,async()=>{await finish(personId,{status:'evaluating'})},provider)
        if (found.cover) {
          writing=true
          await finish(personId,{status:'writing',diagnostics,decoded:true,source:found.cover.coverSourceUrl})
          await finish(personId,{status:'completed',failure:undefined,reason:found.cover.coverMatchStatus==='probable' ? 'Brave 參考封面，人物尚未確認' : undefined,attempts:diagnostics.length,diagnostics,candidates:undefined},found.cover)
        } else {
          if (!found.failure && !found.candidates.length) await rememberCoverMiss(personId,provider || 'union').catch(()=>{})
          await finish(personId,{status:found.candidates.length ? 'pending_confirmation' : found.failure ? 'failed' : 'no_result',
            attempts:diagnostics.length,candidates:found.candidates,reason:found.reason,failure:found.failure,diagnostics})
        }
      } catch(error) {
        if (error instanceof CoverQuotaError) await finish(personId,{status:'pending',reason:error.message,diagnostics},undefined,error)
        else if (coverQueue.value?.state!=='running' || controller.signal.aborted || !runnable()) {
          await finish(personId,{status:'pending',diagnostics})
        } else {
          await finish(personId,{status:'failed',failure:writing ? 'storage' : signal.aborted ? 'timeout' : 'search',diagnostics,
            stored:writing ? false : undefined,reason:writing ? '封面無法寫入或讀回 IndexedDB' : signal.aborted ? '單人處理超過 20 秒' : '搜尋或來源驗證失敗'})
        }
      } finally {controllers.delete(personId)}
    }
  }
  const stop=()=>{for (const controller of controllers.values()) controller.abort()}
  window.addEventListener('pagehide',stop)
  try {
    const people=await listPeople()
    await Promise.allSettled(Array.from({length:concurrency},()=>worker(people).catch(()=>{storageError=true;stop()})))
  } finally {
    window.removeEventListener('pagehide',stop)
    window.clearInterval(heartbeat)
    await edit(queue=>{
      if (!queue || !owns(queue)) return
      for (const task of queue.tasks) if (isActiveCover(task.status)) task.status='pending'
      const waiting=queue.tasks.some(task=>task.status==='pending')
      return {...queue,state:queue.state==='stopped' ? 'stopped' : waiting ? 'paused' : 'done',lease:undefined,
        reason:storageError ? 'IndexedDB 未能保存任務進度' : waiting && !navigator.onLine ? '已離線，請連線後繼續' : queue.reason}
    },undefined,owner)
  }
}
