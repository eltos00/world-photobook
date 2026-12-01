import { gwCall } from '../api'
import { sourceUrl } from './sizes'

type Reference = { url: string; title: string; description: string }
type Cached = { until: number; references: Reference[] }
const cacheKey = 'wp-person-references-v1'
const pending = new Map<string, Promise<Reference[]>>()
const retryAfter = new Map<string, number>()
const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const day = 86_400_000

function readCache(): Record<string, Cached> {
  try { return JSON.parse(localStorage.getItem(cacheKey) || '{}') || {} }
  catch { return {} }
}

export function findProfileReferences(raw: string): Promise<Reference[]> {
  const name = raw.normalize('NFKC').trim().replace(/\s+/g, ' ')
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .・·'’-]{1,59}$/u.test(name)) return Promise.resolve([])
  const key = normalize(name)
  const cached = readCache()[key]
  if (cached?.until > Date.now() && Array.isArray(cached.references)) return Promise.resolve(cached.references)
  const existing = pending.get(key)
  if (existing) return existing
  if ((retryAfter.get(key) || 0) > Date.now()) return Promise.reject(new Error('公開搜尋目前無法使用'))
  retryAfter.delete(key)
  const request = (async () => {
    const result = await gwCall('search', { kind: 'web', prefer: 'brave', exclude: ['serper', 'serpapi', 'gemini'],
      count: 8, q: `"${name}" (profile OR 出生日期 OR 身高 OR 三圍 OR プロフィール OR スリーサイズ OR 프로필 OR height OR measurements)` })
    if (!result?.ok) throw new Error('公開搜尋目前無法使用')
    const references = new Map<string, Reference>()
    for (const hit of Array.isArray(result.results) ? result.results.slice(0, 8) : []) {
      const url = typeof hit?.url === 'string' ? sourceUrl(hit.url) : ''
      const title = typeof hit?.title === 'string' ? hit.title.trim().slice(0, 180) : ''
      if (!url || !normalize(title).includes(key)) continue
      const description = typeof hit.desc === 'string' ? hit.desc.trim().slice(0, 300) : ''
      references.set(url, { url, title, description })
    }
    const hits = [...references.values()].slice(0, 4)
    const cache = Object.entries({ ...readCache(), [key]: { until: Date.now() + 30 * day, references: hits } })
      .filter(([, entry]) => entry?.until > Date.now()).sort(([, a], [, b]) => b.until - a.until).slice(0, 64)
    try { localStorage.setItem(cacheKey, JSON.stringify(Object.fromEntries(cache))) } catch { /* 儲存空間不足 */ }
    return hits
  })().catch((error: unknown) => {
    if (retryAfter.size >= 64) retryAfter.delete(retryAfter.keys().next().value!)
    retryAfter.set(key, Date.now() + 5 * 60_000)
    throw error
  }).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
