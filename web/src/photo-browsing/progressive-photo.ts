import { shallowReactive } from 'vue'
import type { PhotoTier } from './photo-source'

export type DecodedPhoto = PhotoTier & { image:HTMLImageElement; width:number; height:number }
export type PhotoFailure = PhotoTier & { reason:'network'|'decode'|'timeout' }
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
    let timer:number
    const detach=()=>{ clearTimeout(timer); image.onload=null; image.onerror=null; signal.removeEventListener('abort',abort) }
    const stop=(reason:'aborted'|'timeout')=>{ detach(); image.removeAttribute('src'); reject(reason) }
    const abort=()=>stop('aborted')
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
    timer=window.setTimeout(()=>stop('timeout'),8000)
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
      const previous=prior?.frame.base && tiers.some(tier=>tier.url===prior.frame.base?.url) ? prior.frame.base : undefined
      if (prior) discard(index)
      const controller=new AbortController()
      const frame=shallowReactive<Frame>({base:previous,failures:[],settled:false})
      const job={key,main,frame,controller}
      const signal=controller.signal
      jobs.set(index,job)
      frames.set(index,frame)
      const preview=tiers.find(tier=>tier.kind==='thumb') || tiers.find(tier=>tier.kind==='preview')
      const candidates=!main && preview ? [preview] : !main ? tiers.slice(0,1) : tiers
      const requests=new Map<string,Promise<DecodedPhoto | undefined>>()
      const previousRank=previous ? candidates.findIndex(tier=>tier.url===previous.url) : -1
      let best=previousRank<0 ? Infinity : previousRank
      if (previous && previousRank>=0) requests.set(previous.url,Promise.resolve(previous))
      const request=(tier:PhotoTier,rank:number,priority:'high'|'low'|'auto')=>{
        if (!requests.has(tier.url)) requests.set(tier.url,decode(tier,signal,priority).then(result=>{
          if (!signal.aborted && rank<best) {
            const old=frame.base
            const getsSharper=!old || result.kind==='original' || result.kind==='ai' || Math.max(result.width,result.height)>=Math.max(old.width,old.height)
            if (getsSharper) { best=rank; frame.base=result }
          }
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
        const cached=candidates.slice(1).find(tier=>tier.kind==='thumb') || candidates.slice(1).find(tier=>tier.kind==='preview')
        if (cached) void request(cached,candidates.indexOf(cached),'high')
        const primary=request(first,0,main && !cached ? 'high' : 'auto')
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
