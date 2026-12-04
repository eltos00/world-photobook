// 本機 AI 助手：模型清單、下載／載入／刪除，以及翻譯與多語言搜尋詞擴充
import { reactive } from 'vue'
import { modelLoaded,modelSettings,modelWork,registerModel } from './model-manager'

export interface AiModel { id: string; name: string; size: string; note: string }
export const MODELS: AiModel[] = [
  { id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5 0.5B（輕量）', size: '約 500 MB', note: '中日韓英皆可，速度最快，一般手機建議使用。' },
  { id: 'onnx-community/Qwen2.5-1.5B-Instruct', name: 'Qwen2.5 1.5B（較準確）', size: '約 1.2 GB', note: '翻譯品質較好；建議 8 GB 以上記憶體且支援 WebGPU 的裝置。' },
]

export const aiState = reactive({
  status: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  model: localStorage.getItem('wp-ai-model') || '',
  device: '' as '' | 'webgpu' | 'wasm',
  webgpu: null as null | boolean,
  progress: {} as Record<string, { loaded: number; total: number }>,
  error: '',
  busy: false,
})

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, { ok: (t: string) => void; fail: (e: Error) => void }>()
let readyWaiters: { ok: () => void; fail: (e: Error) => void }[] = []

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./ai.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const m = e.data
    if (m.type === 'progress') {
      if (m.file && m.total) aiState.progress[m.file] = { loaded: m.loaded, total: m.total }
    } else if (m.type === 'ready') {
      aiState.status = 'ready'; aiState.error = ''; modelLoaded('text')
      readyWaiters.forEach((w) => w.ok()); readyWaiters = []
    } else if (m.type === 'result') {
      waiting.get(m.id)?.ok(m.text); waiting.delete(m.id)
    } else if (m.type === 'error') {
      if (m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)!.fail(new Error(m.message)); waiting.delete(m.id) }
      else { aiState.status = 'error'; aiState.error = m.message; readyWaiters.forEach((w) => w.fail(new Error(m.message))); readyWaiters = [] }
    }
  }
  return worker
}

export async function detectWebGPU() {
  if (aiState.webgpu !== null) return aiState.webgpu
  try { aiState.webgpu = !!('gpu' in navigator && (await (navigator as any).gpu.requestAdapter())) } catch { aiState.webgpu = false }
  return aiState.webgpu
}

export const totalProgress = () => {
  const v = Object.values(aiState.progress)
  const t = v.reduce((a, x) => a + x.total, 0), l = v.reduce((a, x) => a + x.loaded, 0)
  return t ? Math.min(100, Math.round((l / t) * 100)) : 0
}

// 下載（第一次）或從快取載入模型
export async function loadModel(id: string) {
  const gpu = await detectWebGPU()
  const device = gpu && modelSettings.device !== 'wasm' ? 'webgpu' : 'wasm'
  if (aiState.model===id && aiState.device===device && aiState.status==='ready') return
  if (aiState.status==='loading') {
    if (aiState.model!==id) throw new Error('另一個文字模型正在載入')
    return new Promise<void>((ok,fail)=>readyWaiters.push({ok,fail}))
  }
  aiState.model = id; aiState.device = device
  aiState.status = 'loading'; aiState.progress = {}; aiState.error = ''
  localStorage.setItem('wp-ai-model', id)
  const p = new Promise<void>((ok, fail) => readyWaiters.push({ ok, fail }))
  getWorker().postMessage({ type: 'load', model: id, device: aiState.device })
  return p
}

export const aiReady = () => aiState.status === 'ready'
export const hasChosenModel = () => !!aiState.model

async function ensure() {
  if (aiState.status === 'ready') return
  if (!aiState.model) throw new Error('尚未選擇本機 AI 模型，請到「本機 AI 助手」下載')
  if (aiState.status === 'loading') return new Promise<void>((ok, fail) => readyWaiters.push({ ok, fail }))
  await loadModel(aiState.model)
}

export async function aiChat(messages: { role: string; content: string }[], max_new_tokens = 400, options?: {readyOnly?:boolean; signal?:AbortSignal}): Promise<string> {
  return modelWork('text',options?.signal,async()=>{
    if (options?.readyOnly && !aiReady()) return ''
    await ensure()
    const id=++seq
    aiState.busy=true
    try {
      return await new Promise<string>((ok,fail)=>{
        waiting.set(id,{ok,fail})
        getWorker().postMessage({type:'generate',id,messages,max_new_tokens})
      })
    } finally { aiState.busy=false }
  })
}

export async function aiTranslate(text: string, target = '繁體中文（台灣用語）') {
  const chunks = text.match(/[^。．.!?！？\n]+[。．.!?！？\n]?/g) || [text]
  const parts: string[] = []
  let buf = ''
  for (const c of chunks) { if ((buf + c).length > 380) { parts.push(buf); buf = '' } buf += c }
  if (buf) parts.push(buf)
  const out: string[] = []
  for (const p of parts.slice(0, 6)) {
    out.push(await aiChat([
      { role: 'system', content: `你是專業翻譯。把使用者提供的文字翻譯成${target}。人名保留原文常用寫法，不要增加任何原文沒有的資訊，只輸出譯文。` },
      { role: 'user', content: p },
    ], 500))
  }
  return out.join('')
}

// 把搜尋詞翻成日、韓、英（人名以外的主題詞），供搜尋外部來源
export async function aiExpandQuery(q: string): Promise<string[]> {
  const t = await aiChat([
    { role: 'system', content: '把使用者的寫真／攝影搜尋詞分別翻譯成日文、韓文、英文。只輸出 JSON 陣列，例如 ["日文","韓文","英文"]。不要虛構人名或網站。' },
    { role: 'user', content: q },
  ], 120)
  try { return (JSON.parse(t.match(/\[[\s\S]*\]/)?.[0] || '[]') as any[]).map(String).filter((x) => x && x.length < 80).slice(0, 4) } catch { return [] }
}

export async function unloadModel() {
  worker?.postMessage({ type: 'unload' })
  worker?.terminate(); worker = null
  aiState.status = 'idle'
  const error=new Error('文字模型已釋放')
  readyWaiters.forEach(item=>item.fail(error)); readyWaiters=[]
  for (const item of waiting.values()) item.fail(error)
  waiting.clear()
}

// 刪除已下載的模型檔（瀏覽器快取）
registerModel('text',()=>{void unloadModel()})
export async function deleteModels() {
  await unloadModel()
  for (const k of await caches.keys()) {
    if (!/transformers/i.test(k)) continue
    const cache=await caches.open(k)
    for (const request of await cache.keys()) if (/Qwen2\.5-(?:0\.5|1\.5)B-Instruct/i.test(request.url)) await cache.delete(request)
  }
  aiState.model = ''; localStorage.removeItem('wp-ai-model')
}

export async function cachedSizeMB(): Promise<number> {
  try {
    if (typeof caches !== "undefined") {
      let size = 0
      for (const k of await caches.keys()) {
        if (!/transformers/i.test(k)) continue
        const c = await caches.open(k)
        for (const req of await c.keys()) { if (!/Qwen2\.5-(?:0\.5|1\.5)B-Instruct/i.test(req.url)) continue; const r = await c.match(req); const n = Number(r?.headers.get('content-length') || 0); size += n }
      }
      return Math.round(size / 1048576)
    }
  } catch { /* 略過 */ }
  return 0
}
