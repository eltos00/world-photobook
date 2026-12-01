import { getVision, putVision, type Vision } from './persona'
import { modelLoaded,modelRuntime,modelSettings,modelWork,registerModel } from './model-manager'
import type { AppearanceContext } from './image-analysis/modules/appearance-geometry'
import { resolveImageInput, type ImageInput } from './image-analysis/image-input'
import type { AnalysisResult } from './image-analysis/types'
let worker:Worker|undefined, seq=0
const pending=new Map<number,(error:Error|null,value?:unknown)=>void>()
export function unloadVisualModels() {
  worker?.terminate()
  worker=undefined
  for (const callback of pending.values()) callback(new Error('本機視覺模型已釋放'))
  pending.clear()
  modelRuntime.visual.state='idle'
}
registerModel('visual',unloadVisualModels)
function getWorker() {
  if (worker) return worker
  worker=new Worker(new URL('./vision.worker.ts',import.meta.url),{type:'module'})
  worker.onmessage=({data})=>pending.get(data.id)?.(data.error?new Error(data.error):null,data.result)
  worker.onerror=()=>{ unloadVisualModels(); modelRuntime.visual.error='本機視覺模型處理程序已停止' }
  const base=new URL(import.meta.env.BASE_URL || './',document.baseURI).href
  worker.postMessage({type:'init',base,ortBase:(globalThis as any).__WP_ORT_BASE__})
  return worker
}
function infer<T>(type:string, values:Record<string,unknown>, bmp?:ImageBitmap) {
  const fresh=!worker
  const current=getWorker(), id=++seq
  if (fresh) modelRuntime.visual.state='loading'
  return new Promise<T>((resolve,reject)=>{
    const finish=(error:Error|null,result?:unknown)=>{
      window.clearTimeout(timer)
      pending.delete(id)
      if (error) {
        if (fresh) modelRuntime.visual.state='error'
        reject(error); return
      }
      if (fresh || modelRuntime.visual.state!=='ready') modelLoaded('visual')
      resolve(result as T)
    }
    const timer=window.setTimeout(()=>{finish(new Error('本機視覺模型逾時'));unloadVisualModels()},60_000)
    pending.set(id,finish)
    try { current.postMessage({type,id,bmp,...values},bmp?[bmp]:[]) }
    catch (error) { finish(error as Error) }
  })
}
const fail=(error:string):Vision=>({ok:false,error,ms:0,people:0,quality:{level:'無法判斷',w:0,h:0,sharp:0,luma:0}})
export function warmVisualModels() { return modelWork('visual',undefined,()=>infer('warm',{classifier:modelSettings.classifier})) }
export async function analyze(p:any, source:string | ImageInput, signal?:AbortSignal):Promise<Vision> {
  const cached=getVision(p)
  if (cached) return cached
  try {
    const input = typeof source === 'string' ? await resolveImageInput(p || {}, source, signal || new AbortController().signal) : source
    if (!input) return fail('沒有可供本機分析的圖片')
    const full=await createImageBitmap(input.blob)
    const {width:srcW,height:srcH}=full
    const scale=Math.min(1,512/Math.max(srcW,srcH))
    let bitmap:ImageBitmap=full
    try {
      if (scale<1) bitmap=await createImageBitmap(full,{resizeWidth:Math.max(1,Math.round(srcW*scale)),resizeHeight:Math.max(1,Math.round(srcH*scale))})
      const result=await modelWork('visual',signal,()=>infer<Vision>('analyze',{srcW,srcH,classifier:modelSettings.classifier},bitmap))
      if (result.ok || /沒有偵測到人物/.test(result.error || '')) putVision(p,result)
      return result
    } finally { if (bitmap!==full) bitmap.close(); full.close() }
  } catch (error) { return fail(signal?.aborted?'已取消':String((error as Error)?.message || error).slice(0,140)) }
}
export async function analyzeOutline(input:ImageBitmap,signal:AbortSignal,appearance:AppearanceContext) {
  if (!modelSettings.segmenter) return {module:'appearance',version:'1.0.0',ok:false,ms:0,fields:{},error:'輪廓模型已關閉'} as AnalysisResult
  const bitmap=await createImageBitmap(input)
  try { return await modelWork('visual',signal,()=>infer<AnalysisResult>('outline',{appearance},bitmap)) }
  finally { bitmap.close() }
}
