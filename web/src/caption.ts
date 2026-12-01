// 本機圖片內容理解（Qwen3.5-0.8B）：模型選擇、下載／載入／刪除、圖片描述（可中止）與結果快取
import { reactive } from 'vue'
import { photoKey } from './persona'

export interface VisionModel { id: string; name: string; size: string; note: string }
export const VISION_MODELS: VisionModel[] = [
  { id: '', name: '不使用', size: '—', note: '只使用內建的姿勢、服裝、場景與畫質分析。' },
  { id: 'qwen3.5-0.8b', name: 'Qwen3.5-0.8B（圖片內容理解）', size: '約 650～720 MB', note: '用繁體中文描述照片的場景、服裝、姿勢、光線與構圖。建議支援 WebGPU 的手機（Chrome 新版）；第一次需下載模型。' },
]

export const capState = reactive({
  model: (() => { try { return localStorage.getItem('wp-vlm') || '' } catch { return '' } })(),
  auto: (() => { try { return localStorage.getItem('wp-vlm-auto') !== '0' } catch { return true } })(), // V6：預設自動描述
  status: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  device: '' as '' | 'webgpu' | 'wasm',
  f16: false,
  progress: {} as Record<string, { loaded: number; total: number }>,
  error: '',
})
export function setVisionModel(id: string) { capState.model = id; try { localStorage.setItem('wp-vlm', id) } catch { /* 略過 */ } if (!id) unloadVision() }
export function setAutoCaption(on: boolean) { capState.auto = on; try { localStorage.setItem('wp-vlm-auto', on ? '1' : '0') } catch { /* 略過 */ } }
export const capProgress = () => {
  const v = Object.values(capState.progress)
  const t = v.reduce((a, x) => a + x.total, 0), l = v.reduce((a, x) => a + x.loaded, 0)
  return t ? Math.min(100, Math.round((l / t) * 100)) : 0
}

let worker: Worker | null = null
let seq = 0
let readyP: Promise<void> | null = null
const waiting = new Map<number, { ok: (r: any) => void; fail: (e: Error) => void }>()
function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./caption.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const m = e.data
    if (m.type === 'progress') { if (m.file && m.total) capState.progress[m.file] = { loaded: m.loaded, total: m.total } }
    else if (m.type === 'result') { waiting.get(m.id)?.ok(m); waiting.delete(m.id) }
    else if (m.type === 'error' && m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)!.fail(new Error(m.message)); waiting.delete(m.id) }
  }
  return worker
}
async function detect() {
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
  readyP = (async () => {
    const g = await detect()
    capState.device = g.device; capState.f16 = g.f16; capState.status = 'loading'; capState.error = ''; capState.progress = {}
    const w = getWorker()
    await new Promise<void>((ok, fail) => {
      const h = (e: MessageEvent) => {
        if (e.data.type === 'ready') { w.removeEventListener('message', h); ok() }
        else if (e.data.type === 'error' && e.data.id === undefined) { w.removeEventListener('message', h); fail(new Error(e.data.message)) }
      }
      w.addEventListener('message', h)
      w.postMessage({ type: 'load', device: g.device, f16: g.f16 })
    })
    capState.status = 'ready'
  })().catch((e) => {
    const m = String(e?.message || e)
    capState.status = 'error'
    capState.error = /fetch|import|network|Failed/i.test(m) ? `無法下載本機 AI 程式庫或模型，請確認網路連線後再試（${m.slice(0, 80)}）` : /memory|OOM|allocation/i.test(m) ? '手機記憶體不足，無法載入 Qwen3.5-0.8B；請關閉其他 App 後再試' : m
    readyP = null
    throw new Error(capState.error)
  })
  return readyP
}
export function unloadVision() {
  worker?.terminate(); worker = null; readyP = null
  for (const [, w] of waiting) w.fail(new Error('模型已卸載')); waiting.clear()
  capState.status = 'idle'
}
/** 刪除已下載的 Qwen3.5 模型檔（只刪這個模型，不影響文字 AI） */
export async function deleteVisionModel() {
  unloadVision()
  try {
    for (const k of await caches.keys()) {
      if (!/transformers/i.test(k)) continue
      const c = await caches.open(k)
      for (const r of await c.keys()) if (/Qwen3\.5-0\.8B/i.test(r.url)) await c.delete(r)
    }
  } catch { /* 略過 */ }
}

// ── 描述結果快取（只存在這支裝置）──
const CKEY = 'wp-caption'
const load = (): Record<string, { text: string; ms: number; at: number }> => { try { return JSON.parse(localStorage.getItem(CKEY) || '{}') } catch { return {} } }
export const getCaption = (p: any) => load()[photoKey(p)] || null
export function forgetCaption(p: any) { const all = load(); delete all[photoKey(p)]; try { localStorage.setItem(CKEY, JSON.stringify(all)) } catch { /* 略過 */ } }
function putCaption(p: any, v: { text: string; ms: number }) {
  const all = load(); all[photoKey(p)] = { ...v, at: Date.now() }
  const ks = Object.keys(all); if (ks.length > 300) for (const k of ks.slice(0, ks.length - 300)) delete all[k]
  try { localStorage.setItem(CKEY, JSON.stringify(all)) } catch { /* 略過 */ }
}

/** 描述一張照片；signal 中止時立即停止生成（翻頁時使用）。圖片由瀏覽器直接向原站讀取，不經代理。 */
export async function describe(p: any, url: string, signal: AbortSignal): Promise<{ text: string; ms: number }> {
  const hit = getCaption(p); if (hit) return hit
  let blob: Blob
  if (url.startsWith('blob:')) blob = await (await fetch(url)).blob()
  else {
    try {
      const r = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal })
      if (!r.ok) throw new Error(`原網站回應 ${r.status}`)
      blob = await r.blob()
    } catch (e: any) {
      if (signal.aborted) throw new Error('已取消')
      throw new Error('原網站不允許讀取圖片資料，無法在本機描述（不改用代理）')
    }
  }
  if (signal.aborted) throw new Error('已取消')
  await loadVision()
  if (signal.aborted) throw new Error('已取消')
  const id = ++seq
  const w = getWorker()
  const res = await new Promise<any>((ok, fail) => {
    const onAbort = () => w.postMessage({ type: 'interrupt' })
    signal.addEventListener('abort', onAbort, { once: true })
    waiting.set(id, { ok: (r) => { signal.removeEventListener('abort', onAbort); ok(r) }, fail: (e) => { signal.removeEventListener('abort', onAbort); fail(e) } })
    w.postMessage({ type: 'describe', id, blob })
  })
  if (res.interrupted || signal.aborted) throw new Error('已取消')
  if (!res.text) throw new Error('模型沒有產生描述')
  const v = { text: res.text, ms: res.ms }
  putCaption(p, v)
  return v
}
