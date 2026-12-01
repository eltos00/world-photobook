import { db } from './db.ts'

type Hit = { url: string; title: string; desc: string; age?: string }
type Search = (request: { q: string; kind: 'web'; prefer: 'brave'; exclude: string[]; count: number }) =>
  Promise<{ ok: boolean; results?: Hit[]; api_calls?: number }>
const keyPatterns = {
  height: /(?:height|身高|身長|신장)\s*[:：]?\s*(\d{3}(?:\.\d+)?)\s*(?:cm|公分|センチ)/iu,
  bust: /(?:bust|胸圍|胸围|バスト)\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:cm|公分|センチ)/iu,
  waist: /(?:waist|腰圍|腰围|ウエスト)\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:cm|公分|センチ)/iu,
  hip: /(?:hips?|臀圍|臀围|ヒップ)\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)\s*(?:cm|公分|センチ)/iu,
  cup: /(?:日規(?:罩杯)?\s*[:：]?\s*(AA|[A-K])\b|(AA|[A-K])\s*カップ)/iu,
  birth: /(?:出生日期|生年月日|出生|born|birth date|생년월일)\s*[:：]?\s*(\d{4})[-年/.]\s*(\d{1,2})[-月/.]\s*(\d{1,2})/iu,
}
const profile = /profile|biograph|プロフィール|プロフィル|프로필|個人資料|个人资料|人物介紹|基本資料|官方|agency/iu
function canonical(value: string) {
  try {
    const url = new URL(value)
    for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key)
    url.searchParams.sort()
    return url.hostname.toLowerCase().replace(/^www\./, '') + url.pathname.replace(/\/$/, '') + url.search
  } catch { return '' }
}

export function extractObservations(hits: Hit[], names: string[], officialUrl: string, checkedAt: string, unique: boolean) {
  return hits.flatMap((hit) => {
    if (!names.some((name) => hit.title.normalize('NFKC').toLocaleLowerCase().includes(name.toLocaleLowerCase()))) return []
    const official = !!canonical(officialUrl) && canonical(officialUrl) === canonical(hit.url)
    if (!official && (!unique || !profile.test(hit.title))) return []
    // 僅保留明示的事實、來源及日期，搜尋摘要不永久保存。
    const fields: Record<string, string | number> = {}
    const text = hit.desc.normalize('NFKC')
    for (const [key, pattern] of Object.entries(keyPatterns)) {
      const found = text.match(pattern)
      if (!found) continue
      if (key === 'cup') {
        if (official) fields.cup = (found[1] || found[2]).toUpperCase()
      } else if (key === 'birth') {
        const y = Number(found[1]), m = Number(found[2]), d = Number(found[3])
        const date = new Date(Date.UTC(y, m - 1, d))
        if (y >= 1900 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d && date < new Date()) fields.birth = date.toISOString().slice(0, 10)
      } else {
        const value = Number(found[1])
        if (value >= (key === 'height' ? 100 : 40) && value <= (key === 'height' ? 240 : 220)) fields[key] = value
      }
    }
    const measures = text.match(/(?:\bB\s*[:：]?|三圍\s*[:：])\s*(\d{2,3})\s*(?:[・/、, -]*W\s*[:：]?|[・/、-])\s*(\d{2,3})\s*(?:[・/、, -]*H\s*[:：]?|[・/、-])\s*(\d{2,3})/iu)
    if (measures) {
      for (const [i, key] of ['bust', 'waist', 'hip'].entries()) {
        const value = Number(measures[i + 1])
        if (value >= 40 && value <= 220) fields[key] ??= value
      }
    }
    const updated = /^\d{4}-\d{2}-\d{2}$/.test(hit.age || '') ? hit.age : undefined
    return [{ url: hit.url, official, checkedAt, updated, fields }]
  })
}

export async function lookupPerson(body: Record<string, unknown>, exclude: string[], search: Search) {
  const id = Number(body.personId)
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('人物編號無效')
  const client = db()
  const row = await client.from('wp_people').select('name_zh,name_original,name_en,aliases,merged_into,birth_date').eq('id', id).single()
  if (row.error || row.data.merged_into) throw new Error('找不到此人物')
  const entry = row.data
  const cutoff = new Date()
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 18)
  if (/^\d{4}-\d{2}-\d{2}$/.test(entry.birth_date || '') && new Date(entry.birth_date) > cutoff) {
    throw new Error('已知未成年人物不執行此查詢')
  }
  const names = [...new Set([entry.name_zh, entry.name_original, entry.name_en, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} .・·'-]/gu, '').trim().slice(0, 70))
    .filter((value) => value.length >= 2))].slice(0, 4)
  if (!names.length) throw new Error('缺少可查詢的人名')
  const claim = await client.rpc('wp_person_lookup_claim', { pid: id, refresh: body.refresh === true })
  if (claim.error) throw new Error(claim.error.message)
  if (!claim.data) return { ok: true, cached: true, api_calls: 0 }
  const overrides = await client.from('wp_person_field_overrides').select('fields').eq('person_id', id).maybeSingle()
  const peers = await client.rpc('wp_person_lookup_has_peers', { pid: id, them: names })
  const result = await search({ kind: 'web', prefer: 'brave', exclude, count: 8,
    q: '(' + names.map((name) => '"' + name + '"').join(' OR ') + ') (profile OR プロフィール OR 個人資料 OR 프로필)' })
  if (!result.ok) {
    if (!result.api_calls) await client.from('wp_person_lookup_cache').update({
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    }).eq('person_id', id).eq('looked_up_at', claim.data)
    return { ok: false, api_calls: result.api_calls || 0, error: '公開搜尋目前無法使用' }
  }
  const observations = extractObservations(result.results || [], names, String(overrides.data?.fields?.officialUrl || ''), claim.data, !peers.error && peers.data === false)
  const saved = await client.from('wp_person_lookup_cache').update({ observations }).eq('person_id', id).eq('looked_up_at', claim.data)
  if (saved.error) throw new Error(saved.error.message)
  return { ok: true, api_calls: result.api_calls, observations }
}
