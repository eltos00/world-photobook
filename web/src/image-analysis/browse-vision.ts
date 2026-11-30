import type { Vision } from '../persona'
import type { AnalysisResult } from './types'

export interface BrowseResult {
  vision: Vision & { clsError?: string }
  outline?: Blob
  outlineMissing: boolean
  ms: number
}

const cache = new Map<string, BrowseResult>()
const cacheKey = (src: string, minor: boolean) => JSON.stringify([src, minor])
export const cachedBrowse = (src: string, minor: boolean) => cache.get(cacheKey(src, minor))

function workerResult<T>(worker: Worker, signal: AbortSignal, send: () => void) {
  return new Promise<T>((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
    }
    function abort() { cleanup(); reject(signal.reason) }
    const timer = setTimeout(() => { cleanup(); reject(new Error('本機分析逾時')) }, 20_000)
    if (signal.aborted) { abort(); return }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({ data }: MessageEvent<T>) => { cleanup(); resolve(data) }
    worker.onerror = worker.onmessageerror = () => { cleanup(); reject(new Error('無法執行本機模型')) }
    try { send() } catch (error) { cleanup(); reject(error) }
  })
}

export async function analyzeBrowse(src: string, minor: boolean, signal: AbortSignal): Promise<BrowseResult> {
  const start = performance.now()
  const url = new URL(src, location.href)
  if (!['https:', 'http:', 'blob:', 'data:'].includes(url.protocol)) throw new Error('沒有可分析的圖片')
  const response = await fetch(url, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('無法讀取來源圖片')
  const original = await createImageBitmap(await response.blob())
  let bitmap: ImageBitmap | undefined
  let poseBitmap: ImageBitmap | undefined
  try {
    signal.throwIfAborted()
    const { width, height } = original
    const scale = Math.min(1, 512 / Math.max(width, height))
    bitmap = await createImageBitmap(original, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'medium',
    })
    original.close()
    poseBitmap = minor ? bitmap : await createImageBitmap(bitmap)
    signal.throwIfAborted()
    const base = new URL(import.meta.env.BASE_URL, document.baseURI).href
    const worker = new Worker(new URL('./browse-vision.worker.ts', import.meta.url), { type: 'module' })
    const poseInput = poseBitmap
    const { result: vision } = await workerResult<{ result: BrowseResult['vision'] }>(worker, signal, () => {
      worker.postMessage({ type: 'init', base })
      worker.postMessage({ id: 1, bmp: poseInput, srcW: width, srcH: height }, [poseInput])
    })
    let outline: Blob | undefined
    if (!minor && vision.people === 1) {
      signal.throwIfAborted()
      const segmentInput = bitmap
      try {
        const segmentWorker = new Worker(new URL('./modules/body-outline.worker.ts', import.meta.url), { type: 'module' })
        const result = await workerResult<AnalysisResult>(segmentWorker, signal, () => {
          segmentWorker.postMessage({ bitmap: segmentInput, base, preview: true }, [segmentInput])
        })
        outline = result.outline
      } catch { signal.throwIfAborted() }
    }
    signal.throwIfAborted()
    const result = { vision, outline, outlineMissing: !minor && !outline, ms: Math.round(performance.now() - start) }
    // 暫存當前圖片版本，快取不包含個人量測資料。
    if ((vision.ok || vision.error === '畫面中沒有偵測到人物') && !vision.clsError && (outline || minor || vision.people !== 1)) {
      if (cache.size >= 16) cache.delete(cache.keys().next().value!)
      cache.set(cacheKey(src, minor), result)
    }
    return result
  } finally {
    original.close()
    if (poseBitmap !== bitmap) poseBitmap?.close()
    bitmap?.close()
  }
}
