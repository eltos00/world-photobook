// 沿用網站已收錄的模型與同站執行檔。
import { measurementAllowed } from '../registry'
import type { AppearanceContext } from './appearance-geometry'
import type { AnalysisModule, AnalysisResult } from '../types'

export const bodyModuleId = 'body-outline'
export const bodyModuleVersion = '1.0.0'

export const bodyOutline: AnalysisModule = {
  id: bodyModuleId,
  version: bodyModuleVersion,
  label: '本機人體輪廓與二維比例',
  models: [
    { file: 'pose_landmarker_lite.task', bytes: 5777746, license: 'Apache-2.0' },
    { file: 'selfie_segmenter.tflite', bytes: 249537, license: 'Apache-2.0' },
  ],
  accepts: measurementAllowed,
  async run(input, signal) {
    if (!measurementAllowed(input) || signal.aborted) throw new Error('分析已取消或缺少校準同意')
    return runOutline(input.bitmap, signal)
  },
}

export async function runOutline(input: ImageBitmap, signal: AbortSignal, appearance?: AppearanceContext) {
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
