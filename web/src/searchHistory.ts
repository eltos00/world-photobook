import { photoSearchContext, resolveTarget, searchContext, type PersonSearchContext } from './image-analysis/person-search-context'

// 搜尋歷史：重新打開不必再次呼叫任何搜尋 API。
// 只保存搜尋結果本身（標題、網址、縮圖網址、尺寸、授權），不下載或保存任何圖片檔。
export interface HistoryEntry {
  id: number
  at: number            // 搜尋時間
  label: string         // 關鍵字或主題
  mode: string          // 搜尋模式說明
  engines: string[]
  criteria?: string     // 完整搜尋條件，可比對相同設定
  savedCount?: number   // 可跨工作階段恢復的照片數
  count: number         // 照片數
  apiCalls: number      // 當時消耗的 API 次數
  cover: string         // 第一張縮圖網址
  personSearch?: PersonSearchContext
  res: any              // 完整結果（items、totals、per_engine…）
}
export interface HistoryMeta extends Omit<HistoryEntry, 'res'> {}

const DB = 'wp-search-history', STORE = 'runs'
let dbp: Promise<IDBDatabase> | null = null
function db() {
  dbp ||= new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => { const s = r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true }); s.createIndex('at', 'at') }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
  return dbp
}
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error) })
const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE)

/** 保存一次搜尋（沒有照片的搜尋不保存） */
export async function saveSearch(e: Omit<HistoryEntry, 'id' | 'at' | 'count' | 'cover' | 'apiCalls'>): Promise<number | null> {
  const items = e.res?.items || []
  if (!items.length) return null
  try {
    // 深拷貝成純資料（移除 Vue 代理），才能存進 IndexedDB
    const res = JSON.parse(JSON.stringify(e.res))
    const licensed = items.filter((item:any)=>{
      try {
        return new URL(item.page_url).hostname==='commons.wikimedia.org' &&
          /^(?:cc0|cc[- ]by(?:[- ]sa)?\s|public domain)/i.test(String(item.license||item.license_name||''))
      } catch { return false }
    })
    res.items=JSON.parse(JSON.stringify(licensed))
    delete res.groups
    delete res.observations
    delete res.results
    const entry = { ...e, res, at: Date.now(), count: items.length, savedCount: licensed.length, apiCalls: Number(e.res?.totals?.api_calls || 0), cover: licensed[0]?.thumb_url || '' }
    const id = await req((await store('readwrite')).add(entry)) as number
    return id
  } catch { return null } // 空間不足或瀏覽器不支援時略過，不影響搜尋
}
/** 列出歷史（新到舊，不含完整結果，讀取較快） */
export async function listSearches(): Promise<HistoryMeta[]> {
  try {
    const all = await req((await store('readonly')).getAll()) as HistoryEntry[]
    return all.map(({ res, ...m }) => ({ ...m, savedCount: m.savedCount ?? res?.items?.length ?? 0 })).sort((a, b) => b.at - a.at)
  } catch { return [] }
}
export async function getSearch(id: number): Promise<HistoryEntry | null> {
  try {
    const entry = await req((await store('readonly')).get(id)) as HistoryEntry | undefined
    if (!entry) return null
    const inferred = entry.personSearch || entry.res?.personSearch || searchContext('history:'+entry.id,entry.label || '',
      entry.engines?.includes('google_images') ? 'google' : entry.engines?.includes('brave_images') ? 'brave' : 'dual')
    const context = await resolveTarget(inferred).catch(()=>inferred)
    return {...entry,personSearch:context,res:{...entry.res,personSearch:context,
      items:(entry.res?.items || []).map((item:any)=>({...item,personSearch:photoSearchContext(item,context)}))}}
  } catch { return null }
}
export async function deleteSearch(id: number) { try { await req((await store('readwrite')).delete(id)) } catch { /* 略過 */ } }
export async function clearSearches() { try { await req((await store('readwrite')).clear()) } catch { /* 略過 */ } }
