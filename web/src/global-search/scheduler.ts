import { plan, type Preference, type Settings, type Task } from './plan'
import { collect, type Photo, type Sort } from './results'
export type State = 'paused' | 'running' | 'stopped' | 'done'
export type Diagnostic = Task & { raw:number; accepted:number; calls:number; excluded:Record<string,number>; error:string; ms:number; remaining?:number }
export type Round = { id:string; at:number; settings:Settings; tasks:Task[]; index:number; status:State; keys:string[]; records:Diagnostic[]; sort:Sort; scroll:number; filter:string }
export function createRound(settings:Settings,pref:Preference):Round {
  return { id:crypto.randomUUID(),at:Date.now(),settings:JSON.parse(JSON.stringify(settings)),tasks:plan(settings,pref),
    index:0,status:'paused',keys:[],records:[],sort:'personal',scroll:0,filter:'' }
}
export const recoveredRound = (s:Round):Round => ({...s,status:s.status==='running'?'paused':s.status})
type IO = {
  active:()=>boolean; signal:AbortSignal; fetch:(task:Task,signal:AbortSignal)=>Promise<any>;
  publish:(photos:Photo[])=>void; checkpoint:(round:Round,photos:Photo[])=>Promise<void>; working:(task:Task)=>void;
}
export async function schedule(round:Round,pref:Preference,seen:Set<string>,io:IO) {
  let attempts=0
  const unavailable=new Set<string>()
  while (io.active() && round.index<round.tasks.length && round.keys.length<round.settings.target && attempts<round.settings.maxCalls) {
    const task=round.tasks[round.index], start=performance.now()
    if (unavailable.has(task.source)) { round.index++; await io.checkpoint(round,[]); continue }
    io.working(task)
    let raw:any
    try { raw=await io.fetch(task,io.signal) }
    catch (error) {
      if (!io.active() || io.signal.aborted) return
      raw={ok:false,error:error instanceof Error?error.message:String(error)}
    }
    if (!io.active() || io.signal.aborted) return
    raw ||= {ok:false,error:'來源沒有回傳結果'}
    const { photos,rejected }=collect(raw,task,seen,round.settings.minEdge,pref)
    const used=Math.max(0,Number(raw.api_calls)||0)
    attempts+=1
    if (!raw.ok && !used && raw.switched?.some((switching:any)=>['disabled','no_key','quota','missing','image_permission','daily_cap','monthly_cap','total_cap'].includes(switching.reason))) {
      unavailable.add(task.source)
    }
    round.keys.push(...photos.map(p=>p.key))
    round.records.push({...task, raw:Number(raw.raw)||0, accepted:photos.length, calls:used, excluded:rejected,
      error:raw.ok?'':String(raw.error || raw.switched?.map((r:any)=>r.message).join('、') || '來源暫不可用'), ms:Math.round(performance.now()-start),
      remaining:raw.quota?.remaining?.monthly })
    round.index++
    const cursor=Number(raw.next_cursor)
    const next=task.source==='commons' && Number.isSafeInteger(cursor) && cursor>(task.cursor || 0)?{...task,cursor,page:task.page+1}:
      (task.source==='serper'||task.source==='serpapi') && raw.ok && (raw.raw || 0)>=10 && task.page<5?{...task,page:task.page+1}:null
    if (next && !round.tasks.some(entry=>entry.source===next.source && entry.query===next.query &&
      entry.locale===next.locale && entry.country===next.country && entry.page===next.page)) round.tasks.splice(round.index+1,0,next)
    if (photos.length) io.publish(photos)
    await io.checkpoint(round,photos)
  }
}
