import { reactive } from 'vue'

type Device = 'auto'|'webgpu'|'wasm'
type Runtime = 'visual'|'text'|'caption'
const saved=(key:string)=>{try{return localStorage.getItem(key)||''}catch{return ''}}
const selected=saved('wp-model-device')
export const modelSettings=reactive({
  device:(['auto','webgpu','wasm'].includes(selected)?selected:'auto') as Device,
  idle:Math.max(0,Math.min(120,Number(saved('wp-model-idle'))||0)),
  classifier:saved('wp-model-classifier')!=='0',
  segmenter:saved('wp-model-segment')!=='0',
})
export const modelRuntime=reactive<Record<Runtime,{loads:number;jobs:number;ms:number;error:string;state:string}>>({
  visual:{loads:0,jobs:0,ms:0,error:'',state:'idle'}, text:{loads:0,jobs:0,ms:0,error:'',state:'idle'}, caption:{loads:0,jobs:0,ms:0,error:'',state:'idle'},
})
export function saveModelSettings() {
  localStorage.setItem('wp-model-device',modelSettings.device)
  localStorage.setItem('wp-model-idle',String(modelSettings.idle))
  localStorage.setItem('wp-model-classifier',modelSettings.classifier?'1':'0')
  localStorage.setItem('wp-model-segment',modelSettings.segmenter?'1':'0')
}
const timers=new Map<Runtime,number>()
const disposers=new Map<Runtime,()=>void>()
export function registerModel(runtime:Runtime, dispose:()=>void) { disposers.set(runtime,dispose) }
function idle(runtime:Runtime) {
  window.clearTimeout(timers.get(runtime))
  if (modelSettings.idle>0) timers.set(runtime,window.setTimeout(()=>{
    if (modelRuntime[runtime].state!=='loading') { disposers.get(runtime)?.(); modelRuntime[runtime].state='idle' }
  },modelSettings.idle*60_000))
}
export function modelLoaded(runtime:Runtime) {
  modelRuntime[runtime].loads++
  modelRuntime[runtime].state='ready'
  modelRuntime[runtime].error=''
  idle(runtime)
}
let chain=Promise.resolve()
export function modelWork<T>(runtime:Runtime, signal:AbortSignal|undefined, action:()=>Promise<T>) {
  const pending=chain.then(async()=>{
    signal?.throwIfAborted()
    window.clearTimeout(timers.get(runtime))
    const started=performance.now()
    try {
      const result=await action()
      signal?.throwIfAborted()
      modelRuntime[runtime].ms=Math.round(performance.now()-started)
      modelRuntime[runtime].jobs++
      return result
    } catch (error) {
      if (!signal?.aborted) modelRuntime[runtime].error=error instanceof Error?error.message:String(error)
      throw error
    } finally { idle(runtime) }
  })
  chain=pending.then(()=>undefined,()=>undefined)
  return pending
}
