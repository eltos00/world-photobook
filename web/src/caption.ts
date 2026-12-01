// 本機圖片內容理解（Qwen3.5-0.8B）：模型選擇、下載／載入／刪除、圖片描述（可中止）與結果快取
import { reactive } from 'vue'
import { modelLoaded,modelSettings,modelWork,registerModel } from './model-manager'
import { photoKey } from './persona'
import { diagnostic, recordModelOutput } from './image-analysis/diagnostics'
import { resolveImageInput, type ImageInput } from './image-analysis/image-input'
import { clearSmolModelCache } from './image-analysis/model-cache'

export interface VisionModel { id: string; name: string; size: string; note: string }
export const VISION_MODELS: VisionModel[] = [
  { id: '', name: '不使用', size: '—', note: '只使用內建的姿勢、服裝、場景與畫質分析。' },
  { id: 'smolvlm2-500m', name: 'SmolVLM2 500M', size: '約 314–347 MB', note: '本機結構化圖片理解。支援 WebGPU，無法初始化時使用 WASM。' },
  { id: 'qwen3.5-0.8b', name: 'Qwen3.5-0.8B（圖片內容理解）', size: '約 650～720 MB', note: '用繁體中文描述照片的場景、服裝、姿勢、光線與構圖。建議支援 WebGPU 的手機（Chrome 新版）；第一次需下載模型。' },
]

export const capState = reactive({
  model: (() => { try { return localStorage.getItem('wp-vlm') || '' } catch { return '' } })(),
  auto: (() => { try { return localStorage.getItem('wp-vlm-auto') === '1' } catch { return false } })(),
  status: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  device: '' as '' | 'webgpu' | 'wasm',
  f16: false,
  progress: {} as Record<string, { loaded: number; total: number }>,
  error: '',
})
export function setVisionModel(id: string) { if (id !== capState.model) unloadVision(); capState.model = id; try { localStorage.setItem('wp-vlm', id) } catch { /* 略過 */ } if (!id) unloadVision() }
export function setAutoCaption(on: boolean) { capState.auto = on; try { localStorage.setItem('wp-vlm-auto', on ? '1' : '0') } catch { /* 略過 */ } }
export const capProgress = () => {
  const v = Object.values(capState.progress)
  const t = v.reduce((a, x) => a + x.total, 0), l = v.reduce((a, x) => a + x.loaded, 0)
  return t ? Math.min(100, Math.round((l / t) * 100)) : 0
}

let worker: Worker | null = null
let seq = 0
let readyP: Promise<void> | null = null
let cancelLoad: (() => void) | undefined
let generation = 0
const waiting = new Map<number, { ok: (r: any) => void; fail: (e: Error) => void; partial: (value: string) => void }>()
function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./caption.worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = () => {
    const message = '模型執行程序已停止，可能是記憶體不足'
    cancelLoad?.()
    for (const call of waiting.values()) call.fail(new Error(message))
    waiting.clear()
    worker?.terminate()
    worker = null
    readyP = null
    capState.status = 'error'
    capState.error = message
  }
  worker.onmessage = (e) => {
    const m = e.data
    if (m.type === 'fallback') { capState.device = 'wasm'; capState.progress = {} }
    else if (m.type === 'progress') { if (m.file && m.total) capState.progress[m.file] = { loaded: m.loaded, total: m.total } }
    else if (m.type === 'partial') waiting.get(m.id)?.partial(m.text)
    else if (m.type === 'result') { waiting.get(m.id)?.ok(m); waiting.delete(m.id) }
    else if (m.type === 'error' && m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)!.fail(new Error(m.message)); waiting.delete(m.id) }
  }
  return worker
}
async function detect() {
  if (modelSettings.device==='wasm') return { device:'wasm' as const, f16:false }
  try {
    const a = 'gpu' in navigator ? await (navigator as any).gpu.requestAdapter() : null
    return a ? { device: 'webgpu' as const, f16: !!a.features?.has?.('shader-f16') } : { device: 'wasm' as const, f16: false }
  } catch { return { device: 'wasm' as const, f16: false } }
}

/** 下載（第一次）或從快取載入模型 */
export function loadVision(): Promise<void> {
  if (!capState.model) return Promise.reject(new Error('尚未選擇圖片理解模型'))
  if (capState.status === 'ready' && readyP) return readyP
  if (readyP && capState.status === 'loading') return readyP
  const selection = capState.model
  const token = generation
  capState.status = 'loading'; capState.error = ''; capState.progress = {}
  diagnostic('模型載入', '正在下載或初始化')
  readyP = (async () => {
    const g = await detect()
    if (token !== generation) throw new Error('模型已卸載')
    capState.device = g.device; capState.f16 = g.f16; capState.status = 'loading'; capState.error = ''; capState.progress = {}
    const w = getWorker()
    await new Promise<void>((ok, fail) => {
      const clear = () => { w.removeEventListener('message', h); cancelLoad = undefined }
      const h = (e: MessageEvent) => {
        if (e.data.type === 'ready') { clear(); capState.device = e.data.device; ok() }
        else if (e.data.type === 'error' && e.data.id === undefined) { clear(); fail(new Error(e.data.message)) }
      }
      cancelLoad = () => { clear(); fail(new Error('模型已卸載')) }
      w.addEventListener('message', h)
      w.postMessage({ type: 'load', device: g.device, f16: g.f16, selection })
    })
    if (token === generation) { capState.status = 'ready'; modelLoaded('caption'); diagnostic('模型載入', '模型已就緒') }
  })().catch((e) => {
    if (token !== generation) throw e
    const m = String(e?.message || e)
    capState.status = 'error'
    capState.error = /fetch|import|network|Failed/i.test(m) ? `無法下載本機 AI 程式庫或模型，請確認網路連線後再試（${m.slice(0, 80)}）` : /memory|OOM|allocation/i.test(m) ? '手機記憶體不足，無法載入圖片理解模型；請關閉其他 App 後再試' : m
    readyP = null
    diagnostic('模型載入', '下載或初始化失敗')
    throw new Error(capState.error)
  })
  return readyP
}
export function unloadVision() {
  generation++; cancelLoad?.()
  worker?.terminate(); worker = null; readyP = null
  for (const [, w] of waiting) w.fail(new Error('模型已卸載')); waiting.clear()
  capState.status = 'idle'
}
/** 刪除已下載的 Qwen3.5 模型檔（只刪這個模型，不影響文字 AI） */
registerModel('caption',unloadVision)
export async function deleteVisionModel() {
  const smol = capState.model === 'smolvlm2-500m'
  const pattern = smol ? /SmolVLM2-500M-Video-Instruct/i : /Qwen3\.5-0\.8B/i
  unloadVision()
  if (smol) await clearSmolModelCache()
  try {
    for (const k of await caches.keys()) {
      if (!/transformers/i.test(k)) continue
      const c = await caches.open(k)
      for (const r of await c.keys()) if (pattern.test(r.url)) await c.delete(r)
    }
  } catch { /* 略過 */ }
}

// ── 描述結果快取（只存在這支裝置）──
const CKEY = 'wp-caption-v8.1'
const itemKey = (p: any) => JSON.stringify([capState.model === 'smolvlm2-500m' ? 'smolvlm2-500m:portrait-1' : capState.model, photoKey(p), p?.image_url || ''])
const load = (): Record<string, { text: string; ms: number; at: number }> => { try { return JSON.parse(localStorage.getItem(CKEY) || '{}') } catch { return {} } }
export const getCaption = (p: any) => load()[itemKey(p)] || null
export function forgetCaption(p: any) { const all = load(); delete all[itemKey(p)]; try { localStorage.setItem(CKEY, JSON.stringify(all)) } catch { /* 略過 */ } }
function putCaption(p: any, v: { text: string; ms: number }) {
  const all = load(); all[itemKey(p)] = { ...v, at: Date.now() }
  const ks = Object.keys(all); if (ks.length > 300) for (const k of ks.slice(0, ks.length - 300)) delete all[k]
  try { localStorage.setItem(CKEY, JSON.stringify(all)) } catch { /* 略過 */ }
}

/** 描述一張照片；signal 中止時立即停止生成（翻頁時使用）。圖片由瀏覽器直接向原站讀取，不經代理。 */
export async function describe(p: any, source: ImageInput | string, signal: AbortSignal, onPartial?: (text: string) => void): Promise<{ text: string; ms: number }> {
  const hit = getCaption(p); if (hit) return hit
  const input = typeof source === 'string' ? await resolveImageInput(p || {}, source, signal) : source
  if (!input) throw new Error('目前沒有可供本機理解的圖片')
  signal.throwIfAborted()
  const selection = capState.model
  const res = await modelWork('caption',signal,async()=>{
    await loadVision()
    signal.throwIfAborted()
    if (selection!==capState.model) throw new Error('模型已切換')
    diagnostic('圖片推論', '開始預處理與推論')
    const id=++seq, w=getWorker()
    return new Promise<any>((ok, fail) => {
      const clear = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        waiting.delete(id)
      }
      const onAbort = () => {
        clear()
        w.postMessage({ type: 'interrupt', id })
        fail(new Error('已取消'))
      }
      let received = false
      const timer = setTimeout(() => {
        clear()
        if (received) w.postMessage({ type: 'interrupt', id })
        else unloadVision()
        fail(new Error(received ? '圖片理解逾時，已保留目前的描述' : '圖片理解超時，已沿用輕量分析'))
      }, selection === 'smolvlm2-500m' ? 95_000 : 75_000)
      signal.addEventListener('abort', onAbort, { once: true })
      waiting.set(id, { ok: (r) => { clear(); ok(r) }, fail: (e) => { clear(); fail(e) },
        partial: (value) => { if (value.length >= 35) { received = true; onPartial?.(value) } } })
      w.postMessage({ type: 'describe', id, blob: input.blob })
    })
  })
  if (res.interrupted || signal.aborted) throw new Error('已取消')
  if (!res.text) throw new Error('模型沒有產生描述')
  recordModelOutput(res.text)
  const v = { text: res.text, ms: res.ms }
  if (selection === capState.model) putCaption(p, v)
  return v
}
