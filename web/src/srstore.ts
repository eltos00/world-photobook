// AI 超高清成果庫：只存在這支裝置的瀏覽器資料庫（IndexedDB），不上傳雲端。
// 同一張照片（不論從哪次搜尋、哪個頁面打開）只要修復過，就直接顯示保存的超高清版本，避免重複運算。
import { reactive } from 'vue'

export interface SrItem {
  key: string            // 主鍵：原圖網址正規化
  keys: string[]         // 其他可對應的網址（縮圖、原站大圖等）
  blob: Blob
  w: number; h: number
  title: string
  page_url: string
  image_url: string
  thumb_url: string
  created: number
}

const DB = 'wp-sr', STORE = 'items'
let dbp: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  if (dbp) return dbp
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(STORE, { keyPath: 'key' })
      s.createIndex('keys', 'keys', { multiEntry: true })
      s.createIndex('created', 'created')
    }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  return dbp
}
const tx = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE)
const done = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })

/** 網址正規化：去掉協定、查詢參數與常見尺寸後綴，讓同一張圖的不同網址能對上 */
export function normKey(u: string) {
  if (!u) return ''
  return u.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '')
    .replace(/[-_](\d{2,4}x\d{2,4}|w\d{2,4}|thumb|small|medium|large)(?=\.\w+$)/, '')
}
export const keysOf = (p: any) => [...new Set([p?.image_url, p?.large_url, p?.thumb_url].filter(Boolean).map(normKey).filter(Boolean))]

// 所有已保存的鍵（啟動時讀一次），供格子列表顯示「超高清」標記
export const srIndex = reactive({ keys: new Set<string>(), count: 0, ready: false })
export async function loadIndex() {
  try {
    const all: SrItem[] = await done((await tx('readonly')).getAll())
    srIndex.keys = new Set(all.flatMap((x) => [x.key, ...x.keys]))
    srIndex.count = all.length
  } catch { /* 不支援 IndexedDB */ }
  srIndex.ready = true
}
export const hasSr = (p: any) => keysOf(p).some((k) => srIndex.keys.has(k))

export async function findSr(p: any): Promise<SrItem | null> {
  try {
    const s = await tx('readonly')
    for (const k of keysOf(p)) {
      const hit = await done(s.index('keys').get(k)) as SrItem | undefined
      if (hit) return hit
    }
  } catch { /* 略過 */ }
  return null
}

export async function saveSr(p: any, blob: Blob, w: number, h: number) {
  const keys = keysOf(p)
  if (!keys.length) return
  const item: SrItem = { key: keys[0], keys, blob, w, h, title: String(p.title || '').slice(0, 200), page_url: p.page_url || '', image_url: p.image_url || '', thumb_url: p.thumb_url || '', created: Date.now() }
  try {
    await done((await tx('readwrite')).put(item))
    for (const k of keys) srIndex.keys.add(k)
    srIndex.count++
    // 請求瀏覽器不要自動清除這些資料
    try { await (navigator.storage as any)?.persist?.() } catch { /* 略過 */ }
  } catch { /* 空間不足 */ }
}

export async function listSr(): Promise<SrItem[]> {
  try { return ((await done((await tx('readonly')).getAll())) as SrItem[]).sort((a, b) => b.created - a.created) } catch { return [] }
}
export async function deleteSr(key: string) {
  await done((await tx('readwrite')).delete(key))
  await loadIndex()
}
export async function clearSr() {
  await done((await tx('readwrite')).clear())
  await loadIndex()
}
export async function usageMB() {
  try { const e = await navigator.storage.estimate(); return { used: Math.round((e.usage || 0) / 1048576), quota: Math.round((e.quota || 0) / 1048576) } } catch { return { used: 0, quota: 0 } }
}
loadIndex()
