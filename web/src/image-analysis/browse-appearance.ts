import { runAppearance } from './modules/body-outline'
import type { AppearanceContext } from './modules/appearance-geometry'
import type { AnalysisResult } from './types'

const cache = new Map<string, AnalysisResult>()
export function forgetAppearance(src: string) { cache.delete(src) }
export async function browseAppearance(src: string, context: AppearanceContext, signal: AbortSignal) {
  const stored = cache.get(src)
  if (stored) return stored
  const response = await fetch(src, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('無法讀取目前圖片')
  const original = await createImageBitmap(await response.blob())
  try {
    signal.throwIfAborted()
    const scale = Math.min(1, 512 / Math.max(original.width, original.height))
    const small = await createImageBitmap(original, {
      resizeWidth: Math.max(1, Math.round(original.width * scale)),
      resizeHeight: Math.max(1, Math.round(original.height * scale)),
    })
    try {
      const result = await runAppearance(small, signal, context)
      signal.throwIfAborted()
      if (result.ok) {
        if (cache.size >= 16) cache.delete(cache.keys().next().value!)
        cache.set(src, result)
      }
      return result
    } finally { small.close() }
  } finally { original.close() }
}
