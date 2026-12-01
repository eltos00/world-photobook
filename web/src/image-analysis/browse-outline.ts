import { runOutline } from './modules/body-outline'
import type { AnalysisResult } from './types'

const cache = new Map<string, AnalysisResult>()
export async function browseOutline(src: string, signal: AbortSignal) {
  const stored = cache.get(src)
  if (stored) return stored
  const response = await fetch(src, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('無法讀取顯示中的圖片')
  const full = await createImageBitmap(await response.blob())
  try {
    signal.throwIfAborted()
    const factor = Math.min(1, 512 / Math.max(full.width, full.height))
    const small = await createImageBitmap(full, {
      resizeWidth: Math.max(1, Math.round(full.width * factor)),
      resizeHeight: Math.max(1, Math.round(full.height * factor)),
    })
    try {
      const result = await runOutline(small, signal)
      signal.throwIfAborted()
      if (result.ok) {
        if (cache.size >= 16) cache.delete(cache.keys().next().value!)
        cache.set(src, result)
      }
      return result
    } finally { small.close() }
  } finally { full.close() }
}
