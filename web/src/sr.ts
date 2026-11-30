// 本機 AI 高清化的主執行緒介面：檢查瀏覽器能否讀取圖片資料（CORS），再交給 sr.worker 處理
// 不能讀取的網站不會改走伺服器轉送（不代理圖片），而是直接告知原因
export type SrKey = 'x2' | 'x4'
export class SrError extends Error { kind: string; constructor(kind: string, msg: string) { super(msg); this.kind = kind } }

let worker: Worker | null = null
let seq = 0
const waiting = new Map<number, { onProgress: (m: any) => void; resolve: (v: any) => void; reject: (e: any) => void }>()
let gpu: { device: 'webgpu' | 'wasm'; f16: boolean } | null = null

const BLOCK_KEY = 'wp-sr-blocked'
const blocked = new Set<string>(JSON.parse(sessionStorage.getItem(BLOCK_KEY) || '[]'))
const hostOf = (u: string) => { try { return new URL(u).hostname } catch { return '' } }
export const corsBlocked = (u: string) => blocked.has(hostOf(u))

async function detect() {
  if (gpu) return gpu
  try {
    const a = 'gpu' in navigator ? await (navigator as any).gpu.requestAdapter() : null
    gpu = a ? { device: 'webgpu', f16: !!a.features?.has?.('shader-f16') } : { device: 'wasm', f16: false }
  } catch { gpu = { device: 'wasm', f16: false } }
  return gpu
}
export async function srDevice() { return (await detect()).device }

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./sr.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const m = e.data
    const w = waiting.get(m.id)
    if (!w) return
    if (m.type === 'result') { waiting.delete(m.id); w.resolve(m) }
    else if (m.type === 'error') { waiting.delete(m.id); w.reject(new SrError('model', m.error)) }
    else w.onProgress(m)
  }
  return worker
}

/** 依原圖大小自動選擇倍率：小圖用 ×4，中圖用 ×2；長邊已 ≥ 2000 視為高畫質不處理 */
export function pickScale(edge: number): SrKey | null {
  if (!edge || edge >= 2000) return null
  return edge <= 700 ? 'x4' : 'x2'
}

export async function upscale(url: string, key: SrKey, onProgress: (m: any) => void, ultra = false): Promise<{ url: string; w: number; h: number; blob: Blob }> {
  let blob: Blob
  try {
    const r = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!r.ok) throw new SrError('http', `原站回應 ${r.status}，無法讀取圖片`)
    blob = await r.blob()
  } catch (e) {
    if (e instanceof SrError) throw e
    blocked.add(hostOf(url)); sessionStorage.setItem(BLOCK_KEY, JSON.stringify([...blocked]))
    throw new SrError('cors', '這個網站不允許瀏覽器讀取圖片資料（CORS），無法在本機做 AI 處理；為了不代理圖片，不會改由伺服器轉送')
  }
  const g = await detect()
  const id = ++seq
  return new Promise((resolve, reject) => {
    waiting.set(id, { onProgress, reject, resolve: (m: any) => resolve({ url: URL.createObjectURL(m.blob), w: m.w, h: m.h, blob: m.blob }) })
    getWorker().postMessage(ultra ? { id, blob, scale: 4, device: g.device, model: 'ultra', maxIn: 1024 } : { id, blob, scale: key === 'x4' ? 4 : 2, device: g.device, model: 'fast' })
  })
}

/** 取消：直接結束執行緒（模型已存在瀏覽器快取，下次載入很快） */
export function cancelUpscale() {
  if (worker) { worker.terminate(); worker = null }
  for (const w of waiting.values()) w.reject(new SrError('cancel', '已取消'))
  waiting.clear()
}
