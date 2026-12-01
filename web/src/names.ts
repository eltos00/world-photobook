// 跨語言人名自動轉換：使用者輸入任何語言的姓名（中文、日文、韓文、英文），
// 自動找出同一人物在各語言的正式名稱，並一起拿去搜尋；不需使用者自行翻譯。
// 來源：本機人物別名（wp_name_lookup）＋ Wikidata 公開多語言標籤（免費、可跨網域呼叫）
import { sb } from './sb'
import { loadConverter, norm } from './query'

export interface NameHit {
  label: string
  names: string[]
  qid?: string
  local_id?: number
  description?: string
  in_db: boolean
  female?: boolean
  adult?: boolean
  source: 'local' | 'wikidata'
}

const cache = new Map<string, NameHit | null>()
const LANGS = 'zh-tw|zh-hant|zh-hk|zh|zh-hans|zh-cn|ja|ko|en|th|vi|ru|fr|de|es|it|pt|id'

function langOf(s: string) {
  if (/[぀-ヿ]/.test(s)) return 'ja'
  if (/[가-힯]/.test(s)) return 'ko'
  if (/[฀-๿]/.test(s)) return 'th'
  if (/[Ѐ-ӿ]/.test(s)) return 'ru'
  if (/[一-鿿]/.test(s)) return 'zh-tw'
  return 'en'
}

async function wd(params: Record<string, string>) {
  const u = new URL('https://www.wikidata.org/w/api.php')
  for (const [k, v] of Object.entries({ ...params, format: 'json', origin: '*' })) u.searchParams.set(k, v)
  const r = await fetch(u.href)
  if (!r.ok) throw new Error(`Wikidata ${r.status}`)
  return r.json()
}

function adultFrom(claims: any): boolean | undefined {
  const t = claims?.P569?.[0]?.mainsnak?.datavalue?.value?.time
  const m = String(t || '').match(/^\+?(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return undefined
  const b = new Date(Date.UTC(+m[1], Math.max(0, +m[2] - 1), Math.max(1, +m[3])))
  const now = new Date()
  let age = now.getUTCFullYear() - b.getUTCFullYear()
  if (now.getUTCMonth() < b.getUTCMonth() || (now.getUTCMonth() === b.getUTCMonth() && now.getUTCDate() < b.getUTCDate())) age--
  return age >= 18
}

// 判斷輸入是否「看起來像人名」：2～40 字、不是純類別詞（類別詞已由字典處理）
export function looksLikeName(s: string) {
  const t = s.trim()
  return t.length >= 2 && t.length <= 40 && !/https?:/.test(t)
}

export async function resolveName(q: string, allowExternal = false): Promise<NameHit | null> {
  const key = norm(q)
  if (!looksLikeName(key)) return null
  const cacheKey = (allowExternal ? 'web:' : 'local:') + key
  if (cache.has(cacheKey)) return cache.get(cacheKey)!
  const c = await loadConverter()
  const variants = new Set([key, norm(c.s2t(key)), norm(c.t2s(key))])
  let hit: NameHit | null = null

  // 1) 本機人物（含各語言別名）
  try {
    const { data } = await sb.rpc('wp_name_lookup', { q: key, lim: 5 })
    const exact = (data || []).find((p: any) => [p.name_zh, p.name_original, p.name_en, ...(p.aliases || [])].some((a: string) => a && variants.has(norm(a))))
    if (exact) {
      hit = { label: exact.name_zh || exact.name_original, names: [...new Set([exact.name_zh, exact.name_original, exact.name_en, ...(exact.aliases || [])].filter(Boolean))].slice(0, 12),
        qid: exact.wikidata_id || undefined, local_id: exact.id, in_db: true, source: 'local' }
    }
  } catch { /* 未登入或無資料時略過 */ }

  // 2) Wikidata（完全符合姓名或別名的人物）
  if (!hit && allowExternal) {
    try {
      const lang = langOf(key)
      const s = await wd({ action: 'wbsearchentities', search: q.trim(), language: lang, uselang: 'zh-tw', type: 'item', limit: '7' })
      const cands = (s.search || []).filter((x: any) => [x.label, x.match?.text, ...(x.aliases || [])].some((a: string) => a && variants.has(norm(c.s2t(a))) || variants.has(norm(a || ''))))
      if (cands.length) {
        const ids = cands.slice(0, 5).map((x: any) => x.id).join('|')
        const e = await wd({ action: 'wbgetentities', ids, props: 'labels|aliases|claims|descriptions', languages: LANGS })
        for (const x of cands) {
          const ent = e.entities?.[x.id]
          const p31 = (ent?.claims?.P31 || []).map((cl: any) => cl.mainsnak?.datavalue?.value?.id)
          if (!p31.includes('Q5')) continue
          const labels = Object.values<any>(ent.labels || {}).map((l) => l.value)
          const aliases = Object.values<any>(ent.aliases || {}).flat().map((a: any) => a.value)
          const zh = ent.labels?.['zh-tw']?.value || ent.labels?.['zh-hant']?.value || ent.labels?.zh?.value || x.label
          const sex = (ent?.claims?.P21 || []).map((cl: any) => cl.mainsnak?.datavalue?.value?.id)
          hit = { label: zh, names: [...new Set([...labels, ...aliases])].slice(0, 16), qid: x.id,
            description: ent.descriptions?.['zh-tw']?.value || ent.descriptions?.zh?.value || ent.descriptions?.en?.value || x.description || '',
            in_db: false, female: sex.includes('Q6581072') || sex.includes('Q1052281'), adult: adultFrom(ent.claims), source: 'wikidata' }
          // 若此人物其實已收錄（以 Wikidata 編號比對）
          const { data: local } = await sb.from('wp_people').select('id,name_zh').eq('wikidata_id', x.id).maybeSingle()
          if (local) { hit.in_db = true; hit.local_id = local.id }
          break
        }
      }
    } catch { /* 網路錯誤時只用本機資料 */ }
  }
  if (hit || allowExternal) cache.set(cacheKey, hit)
  return hit
}
