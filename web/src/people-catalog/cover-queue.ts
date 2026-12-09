import { shallowRef } from 'vue'
import { authState } from '../api'
import { CoverQuotaError, searchCover } from './cover-search'
import type { CatalogCover, CoverQueue, CoverTask } from './cover-types'
import type { Person } from './import'
import { catalogOwner, editCoverQueue, getPerson, listPeople, personPhotos, readCoverQueue, updatePerson } from './store'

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
    return {id:'active',generation:crypto.randomUUID(),state:'paused',refreshAuto,skipHidden,provider,concurrency:concurrency===1 ? 1 : 2,
      tasks:people.map(person=>({personId:person.id,name:person.name,status:'pending',attempts:0}))}
  })
}
export async function setCoverQueueState(state:'paused'|'stopped') {
  return edit(current=>current ? {...current,state,reason:undefined} : undefined)
}
export async function skipCoverTask(personId:string) {
  return edit(current=>{
    const task=current?.tasks.find(item=>item.personId===personId)
    if (!current || !task || !['pending','searching','evaluating'].includes(task.status)) return
    Object.assign(task,{status:'skipped',reason:'使用者略過',candidates:undefined})
    return current
  })
}
export async function retryCoverFailures() {
  await edit(current=>{
    if (!current || coverBusy.value || current.state==='running') return
    for (const task of current.tasks) if (task.status==='failed' || task.status==='no_result') Object.assign(task,{status:'pending',attempts:0,reason:undefined})
    return {...current,state:'paused',reason:undefined}
  })
}
export async function acceptCoverCandidate(cover:CatalogCover) {
  await updatePerson(cover.personId,{cover:null,coverLocked:true,catalogCover:{...cover,coverMatchStatus:'confirmed',coverMode:'manual',coverLocked:true,coverUpdatedAt:new Date().toISOString()}})
  await edit(current=>{
    const task=current?.tasks.find(item=>item.personId===cover.personId)
    if (!task || task.status!=='pending_confirmation') return
    Object.assign(task,{status:'completed',reason:'已由使用者確認',candidates:undefined})
    return current
  })
}
export async function runCoverQueue() {
  const queue=await readCoverQueue()
  if (!navigator.onLine || (queue?.provider !== 'commons' && !authState.isOwner)) throw new Error('請登入或選擇 Wikimedia Commons，並確認目前已連線')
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
    if (!current || !current.tasks.some(task=>['pending','searching','evaluating'].includes(task.status))) return
    if (!exclusive && current.lease && current.lease.until>Date.now()) throw new Error('另一分頁正在更新封面或剛離線，請稍後再試')
    for (const task of current.tasks) if (task.status==='searching' || task.status==='evaluating') task.status='pending'
    return {...current,state:'running',reason:undefined,lease:keepLease()}
  },undefined,owner)
  if (!initial || !owns(initial)) return
  const {refreshAuto,skipHidden,provider}=initial
  const heartbeat=window.setInterval(()=>{
    void edit(queue=>queue && owns(queue) ? {...queue,lease:keepLease()} : undefined,undefined,owner).catch(()=>{})
  },8_000)
  async function finish(personId:string,patch:Partial<CoverTask>,cover?:CatalogCover,quota=false) {
    return edit(queue=>{
      if (!queue || !owns(queue) || queue.state==='stopped') return
      const task=queue.tasks.find(item=>item.personId===personId)
      if (!task || !['searching','evaluating'].includes(task.status)) return
      Object.assign(task,patch)
      if(quota){queue.state='paused';queue.reason=patch.reason;queue.concurrency=1}
      return queue
    },cover,owner)
  }
  async function worker(people:Person[]) {
    while (owner===catalogOwner.value && navigator.onLine && (provider==='commons' || authState.isOwner)) {
      let task:CoverTask|undefined
      await edit(queue=>{
        if (!queue || !owns(queue) || queue.state!=='running') return
        task=queue.tasks.find(item=>item.status==='pending')
        if (!task) return
        task.status='searching'
        return queue
      },undefined,owner)
      if (!task) return
      const {personId}=task
      try {
        const person=await getPerson(personId)
        const fallback=person && !refreshAuto && !person.catalogCover && (await personPhotos(personId)).length>0
        if (!person || person.mergedInto || skipHidden && person.isHidden || protectedCover(person) ||
          !refreshAuto && (person.catalogCover || fallback)) {
          await finish(personId,{status:'skipped',reason:'已隱藏、已有封面或找不到人物'})
          continue
        }
        let pending:CatalogCover[]=task.candidates || []
        let reason=''
        for (let attempt=task.attempts;attempt<2;attempt++) {
          const queue=await readCoverQueue()
          const current=queue?.tasks.find(item=>item.personId===personId)
          if (!owns(queue) || owner!==catalogOwner.value || !current || !['searching','evaluating'].includes(current.status)) break
          if (queue?.state!=='running') {
            await finish(personId,{status:'pending',candidates:pending,reason})
            break
          }
          const found=await searchCover(person,people,attempt,async()=>{await finish(personId,{status:'evaluating'})},provider)
          if (found.cover) {await finish(personId,{status:'completed',attempts:attempt+1},found.cover);break}
          pending=[...new Map([...pending,...found.candidates].map(item=>[item.coverPhotoId,item])).values()].slice(0,4)
          reason=found.reason
          if (attempt===1) await finish(personId,{status:pending.length ? 'pending_confirmation' : 'no_result',attempts:attempt+1,candidates:pending,reason})
          else await finish(personId,{attempts:attempt+1,candidates:pending})
        }
      } catch(error) {
        const reason=(error as Error).message
        if (error instanceof CoverQuotaError) await finish(personId,{status:'pending',reason},undefined,true)
        else await finish(personId,{status:'failed',reason})
      }
    }
  }
  try {
    const people=await listPeople()
    await Promise.allSettled(Array.from({length:initial.concurrency},()=>worker(people)))
  } finally {
    window.clearInterval(heartbeat)
    await edit(queue=>{
      if (!queue || !owns(queue)) return
      for (const task of queue.tasks) if (task.status==='searching' || task.status==='evaluating') task.status='pending'
      const waiting=queue.tasks.some(task=>task.status==='pending')
      return {...queue,state:queue.state==='stopped' ? 'stopped' : waiting ? 'paused' : 'done',lease:undefined,
        reason:waiting && !navigator.onLine ? '已離線，請連線後繼續' : queue.reason}
    },undefined,owner)
  }
}
