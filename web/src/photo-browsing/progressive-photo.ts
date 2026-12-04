import { shallowReactive } from 'vue'
import type { PhotoTier } from './photo-source'

export type DecodedPhoto = PhotoTier & { image:HTMLImageElement; width:number; height:number }
export type PhotoFailure = PhotoTier & { reason:'network'|'decode' }
type Frame = { base?:DecodedPhoto; extra?:DecodedPhoto; failures:PhotoFailure[]; settled:boolean }
type Job = { key:string; main:boolean; frame:Frame; controller:AbortController; extra?:AbortController }

function decode(tier:PhotoTier,signal:AbortSignal,priority:'high'|'low'|'auto') {
  return new Promise<DecodedPhoto>((resolve,reject)=>{
    const image=new Image()
    image.referrerPolicy='no-referrer'
    image.decoding='async'
    image.fetchPriority=priority
    image.alt=''
    image.draggable=false
    const detach=()=>{ image.onload=null; image.onerror=null; signal.removeEventListener('abort',abort) }
    const abort=()=>{ detach(); image.removeAttribute('src'); reject('aborted') }
    image.onerror=()=>{ detach(); reject('network') }
    image.onload=async()=>{
      try {
        await image.decode()
        if (!signal.aborted && image.naturalWidth>0) resolve({...tier,image,width:image.naturalWidth,height:image.naturalHeight})
        else if (!signal.aborted) reject('decode')
      } catch { if (!signal.aborted) reject('decode') }
      finally { detach() }
    }
    if (signal.aborted) return abort()
    signal.addEventListener('abort',abort,{once:true})
    image.src=tier.url
  })
}

export function progressivePhotos() {
  const frames=shallowReactive(new Map<number,Frame>())
  const jobs=new Map<number,Job>()

  function discard(index:number) {
    const job=jobs.get(index)
    job?.controller.abort()
    job?.extra?.abort()
    jobs.delete(index)
    frames.delete(index)
  }
  function sync(items:{index:number;tiers:PhotoTier[]}[],current:number) {
    const keep=new Set(items.map(item=>item.index))
    for (const index of jobs.keys()) if (!keep.has(index)) discard(index)
    for (const {index,tiers} of items) {
      const key=JSON.stringify(tiers)
      const main=index===current
      const prior=jobs.get(index)
      const reusable=prior?.key===key ? prior : undefined
      if (reusable && (!main || reusable.main || reusable.frame.base?.url===tiers[0]?.url)) continue
      const previous=reusable?.frame.base
      if (prior) discard(index)
      const controller=new AbortController()
      const frame=shallowReactive<Frame>({base:previous,failures:[],settled:false})
      const job={key,main,frame,controller}
      const signal=controller.signal
      jobs.set(index,job)
      frames.set(index,frame)
      const candidates=!main && tiers.some(tier=>tier.kind==='high') ? tiers.filter(tier=>tier.kind!=='original') : tiers
      const requests=new Map<string,Promise<DecodedPhoto | undefined>>()
      const previousRank=previous ? candidates.findIndex(tier=>tier.url===previous.url) : -1
      let best=previousRank<0 ? Infinity : previousRank
      if (previous && previousRank>=0) requests.set(previous.url,Promise.resolve(previous))
      const request=(tier:PhotoTier,rank:number,priority:'high'|'low'|'auto')=>{
        if (!requests.has(tier.url)) requests.set(tier.url,decode(tier,signal,priority).then(result=>{
          if (!signal.aborted && rank<best) { best=rank; frame.base=result }
          return result
        }).catch(reason=>{
          if (!signal.aborted) frame.failures=[...frame.failures,{...tier,reason}]
          return undefined
        }))
        return requests.get(tier.url)
      }
      void (async()=>{
        const first=candidates[0]
        if (!first) { frame.settled=true; return }
        const primary=request(first,0,index===current ? 'high' : 'low')
        const cached=candidates.slice(1).find(tier=>tier.kind==='thumb') || candidates.slice(1).find(tier=>tier.kind==='preview')
        if (cached) void request(cached,candidates.indexOf(cached),'auto')
        if (!await primary) for (let i=1;i<candidates.length && !signal.aborted;i++) if (await request(candidates[i],i,'auto')) break
        if (!signal.aborted) frame.settled=true
      })()
    }
  }
  function enhance(index:number,tier?:PhotoTier) {
    const job=jobs.get(index)
    if (!job) return
    if (tier && job.frame.extra?.url===tier.url) return
    job.extra?.abort()
    job.frame.extra=undefined
    if (!tier) return
    const controller=job.extra=new AbortController()
    void decode(tier,controller.signal,'high').then(result=>{
      if (!controller.signal.aborted) job.frame.extra=result
    }).catch(reason=>{
      if (!controller.signal.aborted) job.frame.failures=[...job.frame.failures,{...tier,reason}]
    })
  }
  function clear() { for (const index of jobs.keys()) discard(index) }
  return {frames,sync,enhance,clear}
}
