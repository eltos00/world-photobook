import type { AppearanceContext } from './appearance-geometry'
import type { AnalysisResult } from '../types'

export async function runAppearance(input: ImageBitmap, signal: AbortSignal, appearance: AppearanceContext) {
  // 登錄表可能把同一張圖交給其他模組，僅轉移這個副本。
  const bitmap = await createImageBitmap(input)
  try {
    if (signal.aborted) throw new Error('分析已取消')
    const worker = new Worker(new URL('./body-outline.worker.ts', import.meta.url), { type: 'module' })
    try {
      return await new Promise<AnalysisResult>((resolve, reject) => {
        const finish = (callback: () => void) => {
          clearTimeout(timeout)
          signal.removeEventListener('abort', abort)
          callback()
        }
        const abort = () => finish(() => reject(new Error('分析已取消')))
        const timeout = window.setTimeout(() => finish(() => reject(new Error('模型載入或分析逾時，請重試'))), 30_000)
        signal.addEventListener('abort', abort, { once: true })
        worker.onmessage = (event: MessageEvent<AnalysisResult>) => finish(() => resolve(event.data))
        worker.onerror = () => finish(() => reject(new Error('無法啟動本機分析，請確認瀏覽器支援 Web Worker 與 WebAssembly')))
        worker.onmessageerror = () => finish(() => reject(new Error('無法讀取本機分析結果')))
        try {
          worker.postMessage({ bitmap, appearance, base: new URL(import.meta.env.BASE_URL, document.baseURI).href }, [bitmap])
        } catch (error) { finish(() => reject(error)) }
      })
    } finally { worker.terminate() }
  } finally { bitmap.close() }
}
