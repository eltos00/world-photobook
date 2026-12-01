import { diagnostic, requestHost } from './diagnostics'

type PhotoInput = { image_url?: unknown; thumb_url?: unknown; thumb?: unknown; analysis_image_url?: unknown }
type InputKind = '原圖' | '來源縮圖' | '本機圖片' | '授權資源'
export type ImageInput = { blob: Blob; kind: InputKind; identity: string }
const memory = new Map<string, ImageInput>()
const maxBytes = 16 * 1024 * 1024

function allowedUrl(value: unknown) {
  if (typeof value !== 'string' || !value) return ''
  try {
    const url = new URL(value, location.href)
    if (url.protocol === 'blob:') return url.origin === location.origin ? url.href : ''
    if ((url.protocol === 'https:' || url.origin === location.origin) && !url.username && !url.password) {
      url.hash = ''
      return url.href
    }
  } catch { /* 無效網址 */ }
  return ''
}

async function readImage(response: Response) {
  if (!response.ok || response.type === 'opaque') return null
  const contentType = response.headers.get('Content-Type')?.split(';')[0] || ''
  if (!contentType.startsWith('image/') || contentType === 'image/svg+xml' ||
      Number(response.headers.get('Content-Length')) > maxBytes || !response.body) return null
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.byteLength
      if (bytes > maxBytes) return null
      parts.push(new Uint8Array(part.value))
    }
  } finally { await reader.cancel().catch(() => undefined) }
  if (!bytes) return null
  const blob = new Blob(parts, { type: contentType })
  try {
    const decoded = await createImageBitmap(blob)
    decoded.close()
    return blob
  } catch { return null }
}

async function loadNetwork(url: string, kind: InputKind, signal: AbortSignal) {
  const host = requestHost(url)
  const timer = AbortSignal.timeout(5500)
  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, timer]), mode: 'cors',
      credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!response.ok) {
      diagnostic('圖片輸入', kind + '無法讀取', { host, http: response.status })
      return null
    }
    const blob = await readImage(response)
    signal.throwIfAborted()
    diagnostic('圖片輸入', kind + (blob ? '已讀取' : '格式、大小或解碼不符'), { host, http: response.status })
    return blob ? { blob, kind, identity: url } : null
  } catch {
    signal.throwIfAborted()
    diagnostic('圖片輸入', kind + (timer.aborted ? '讀取逾時' : '瀏覽器未提供回應（跨來源、網路或網站政策）'), { host })
    return null
  }
}

export async function resolveImageInput(photo: PhotoInput, displayed: string, signal: AbortSignal): Promise<ImageInput | null> {
  const current = allowedUrl(displayed)
  const primary = allowedUrl(photo.image_url) || (!current.startsWith('blob:') ? current : '')
  const thumb = allowedUrl(photo.thumb_url || photo.thumb)
  const local = current.startsWith('blob:') ? current : ''
  const official = allowedUrl(photo.analysis_image_url)
  const key = JSON.stringify([primary, thumb, local, official])
  signal.throwIfAborted()
  const prior = memory.get(key)
  if (prior) {
    diagnostic('圖片輸入', '已重用' + prior.kind + '資料')
    return prior
  }
  const visited = new Set<string>()
  const read = async (url: string, kind: InputKind) => {
    if (!url || visited.has(url)) return null
    visited.add(url)
    return loadNetwork(url, kind, signal)
  }
  const cache = async () => {
    for (const url of [primary, thumb].filter(Boolean)) {
      signal.throwIfAborted()
      // 只使用站內已由瀏覽器以合法可讀回應保存的縮圖快取。
      if (requestHost(url) !== 'upload.wikimedia.org') continue
      try {
        const response = await caches.match(url, { cacheName: 'wp-thumbs-cors-v2' })
        const blob = response ? await readImage(response) : null
        if (blob) {
          diagnostic('圖片輸入', '已使用可讀的本機圖片快取', { host: requestHost(url) })
          return { blob, kind: '本機圖片' as const, identity: url }
        }
      } catch { /* 本機沒有可讀取的快取 */ }
    }
    return null
  }
  const result = await read(primary, '原圖') || await read(thumb, '來源縮圖') ||
    await read(local, '本機圖片') || await cache() || await read(official, '授權資源')
  signal.throwIfAborted()
  if (result && result.blob.size <= 4 * 1024 * 1024) {
    if (memory.size >= 4) memory.delete(memory.keys().next().value!)
    memory.set(key, result)
  }
  return result
}
