import { gwCall } from '../api'
import { namesFromPhoto, NAME_PARSER_VERSION } from './person-evidence'
import { browsePersona, publicFactKeys } from './browse-persona'
import type { Field } from '../persona'
import { diagnostic } from './diagnostics'
import { sourceUrl } from './sizes'

type Reference = { url: string; title: string; description?: string; fields?: Record<string, Field> }
type Cached = { until: number; references: Reference[] }
const cacheKey = 'wp-person-references-v2'
const pending = new Map<string, Promise<Reference[]>>()
const retryAfter = new Map<string, number>()
const normalize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const day = 86_400_000

function readCache(): Record<string, Cached> {
  try { return JSON.parse(localStorage.getItem(cacheKey) || '{}') || {} }
  catch { return {} }
}

export function cachedProfileReferences(raw: string): Reference[] {
  const value = readCache()[normalize(raw)]
  return value?.until > Date.now() && Array.isArray(value.references) ? value.references : []
}

export const profileReferenceQuery = (name: string) =>
  `"${normalize(name)}" (profile OR 出生日期 OR 身高 OR 三圍 OR プロフィール OR スリーサイズ OR 프로필 OR height OR measurements)`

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
      count: 8, q: profileReferenceQuery(name) })
    if (!result?.ok) {
      diagnostic('公開資料', 'Brave 未回傳可用結果')
      throw new Error('公開搜尋目前無法使用')
    }
    diagnostic('公開資料', '已收到 Brave 搜尋回應')
    const references = new Map<string, Reference>()
    for (const hit of Array.isArray(result.results) ? result.results.slice(0, 8) : []) {
      const url = typeof hit?.url === 'string' ? sourceUrl(hit.url) : ''
      const title = typeof hit?.title === 'string' ? hit.title.trim().slice(0, 180) : ''
      if (!url || !normalize(title).includes(key)) continue
      const description = typeof hit.desc === 'string' ? hit.desc.trim().slice(0, 300) : ''
      // 只有人物專頁樣式的標題才整理欄位，網頁一般提及不視為人物檔案。
      const isProfile = /biograph|profile|official|プロフィール|プロフィル|個人資料|个人资料|人物介紹|프로필|經紀/i.test(title)
      const profile = isProfile ? browsePersona({ title, desc: description, page_url: url, subject_names: [name] }, null) : null
      const fields = profile && !profile.minor ? Object.fromEntries(publicFactKeys
        .filter(field => profile.fields[field]?.src === 'page').map(field => [field, profile.fields[field]])) : undefined
      references.set(url, { url, title, description, fields })
    }
    const hits = [...references.values()].slice(0, 4)
    const cache = Object.entries({ ...readCache(), [key]: { until: Date.now() + 30 * day, references: hits.filter(hit => hit.fields && Object.keys(hit.fields).length).map(({ url, fields }) => ({ url, title: new URL(url).hostname, fields })) } })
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

type SourceNameResult = {names:string[];apiCalls:number;error?:string}
const sourceRequests = new Map<string, Promise<SourceNameResult>>()
export function findSourcePersonCandidates(raw:string, provider='google', retry=false):Promise<SourceNameResult> {
  const url=sourceUrl(raw)
  if (!url) return Promise.resolve({names:[],apiCalls:0})
  const page=new URL(url)
  if (page.pathname==='/' || page.pathname.length<4) return Promise.resolve({names:[],apiCalls:0})
  const prefer=provider==='brave' ? 'brave' : 'serper'
  const queryKey=JSON.stringify([NAME_PARSER_VERSION,prefer,page.href])
  const prior=sourceRequests.get(queryKey)
  if (prior && !retry) return prior.then(result=>({...result,apiCalls:0}))
  const stable=(value:URL)=> {
    const parsed=new URL(value)
    for (const key of [...parsed.searchParams.keys()]) if (/^(?:utm_.*|from|chdtv|ref)$/i.test(key)) parsed.searchParams.delete(key)
    parsed.searchParams.sort()
    return parsed.hostname.replace(/^www\./,'')+parsed.pathname.replace(/\/$/,'')+parsed.search
  }
  const request=gwCall('search',{kind:'web',prefer,exclude:['serpapi','gemini',prefer==='brave' ? 'serper' : 'brave'],
    count:5,maxCalls:1,personEvidence:true,q:(page.origin+page.pathname).replace(/["\s]/g,'').slice(0,360)})
    .then(result=>{
      const apiCalls=Number(result?.api_calls || 0)
      if (!result?.ok) return {names:[],apiCalls,error:'來源搜尋暫不可用（'+(result?.switched?.slice(-1)[0]?.reason || 'unavailable')+'）'}
      const candidates=[...new Set<string>((Array.isArray(result.results) ? result.results : []).flatMap((row:{url:string;title:string;desc:string;snippets?:string[]})=>{
        const matched=sourceUrl(row.url)
        if (!matched || stable(new URL(matched))!==stable(page)) return []
        return namesFromPhoto({title:row.title,desc:row.desc,search_excerpt:row.snippets?.[0]}).candidates
      }))].slice(0,6)
      return {names:candidates,apiCalls}
    }).catch(error=>{sourceRequests.delete(queryKey);throw error})
  if (sourceRequests.size>=64) sourceRequests.delete(sourceRequests.keys().next().value!)
  sourceRequests.set(queryKey,request)
  return request
}
export function publicQueryUrl(query?: string, provider?: string) {
  if (!query?.trim()) return ''
  const endpoint = provider === 'brave' ? 'https://search.brave.com/search' :
    provider === 'serper' || provider === 'serpapi' || provider === 'google' ? 'https://www.google.com/search' : ''
  if (!endpoint) return ''
  const url = new URL(endpoint)
  url.searchParams.set('q', query)
  return url.href
}
