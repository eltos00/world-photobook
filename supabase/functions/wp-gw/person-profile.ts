import { db } from './db.ts'

type Hit = { url: string; title: string; desc: string; age?: string }
type Search = (request: { q: string; kind: 'web'; prefer: 'brave'; exclude: string[]; count: number; maxCalls: number }) =>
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

/** 只查站內已綁定的 Wikidata ID，避免把同名項目的數值寫入人物。 */
export async function wikidataObservation(qid: string, checkedAt: string, expectedNames: string[]) {
  if (!/^Q[1-9]\d{0,13}$/.test(qid)) return null
  const url = 'https://www.wikidata.org/entity/' + qid
  const response = await fetch('https://www.wikidata.org/wiki/Special:EntityData/' + qid + '.json',
    { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'WorldPhotobook/7.1 (public profile lookup)' } })
  if (!response.ok) return null
  const item = (await response.json()).entities?.[qid]
  const active = (key: string) => (item?.claims?.[key] || [])
    .filter((claim: any) => claim.rank !== 'deprecated' && claim.mainsnak?.datavalue?.value != null)
    .sort((a: any, b: any) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'))
  if (!active('P31').some((claim: any) => claim.mainsnak.datavalue.value.id === 'Q5')) return null
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
  const labels = Object.values(item.labels || {}).map((label: any) => label?.value).filter((label): label is string => typeof label === 'string')
  const itemNames = new Set([...labels, ...Object.values(item.aliases || {}).flatMap((items: any) =>
    (Array.isArray(items) ? items : []).map((alias: any) => alias?.value).filter((value: unknown): value is string => typeof value === 'string'))].map(normalize))
  if (!expectedNames.some(name => itemNames.has(normalize(name)))) return null
  const fields: Record<string, string | number> = {}
  const birth = active('P569')[0]?.mainsnak.datavalue.value
  if (birth?.precision >= 11 && /^\+\d{4}-\d{2}-\d{2}T/.test(birth.time)) fields.birth = birth.time.slice(1, 11)
  for (const claim of active('P2048')) {
    const { unit, amount } = claim.mainsnak.datavalue.value
    const cm = Number(amount) * (String(unit).endsWith('/Q11573') ? 100 : String(unit).endsWith('/Q174728') ? 1 : NaN)
    if (cm >= 100 && cm <= 240) { fields.height = Math.round(cm * 10) / 10; break }
  }
  const official = active('P856')[0]?.mainsnak.datavalue.value
  if (typeof official === 'string' && /^https?:\/\//.test(official)) fields.officialUrl = official
  const aliases = Array.from(new Set<string>(['zh', 'en', 'ja', 'ko', 'fr', 'de', 'ru', 'es'].flatMap(lang => [
    item.labels?.[lang]?.value, ...(item.aliases?.[lang] || []).map((alias: any) => alias.value),
  ]).filter((name): name is string => typeof name === 'string'))).slice(0, 25)
  if (aliases.length) fields.aliases = aliases.join('、').slice(0, 500)
  return Object.keys(fields).length ? { url, official: false, checkedAt, updated: undefined, fields } : null
}

export async function lookupPerson(body: Record<string, unknown>, exclude: string[], search: Search) {
  const id = Number(body.personId)
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('人物編號無效')
  const client = db()
  const row = await client.from('wp_people').select('name_zh,name_original,name_en,aliases,merged_into,birth_date,wikidata_id').eq('id', id).single()
  if (row.error || row.data.merged_into) throw new Error('找不到此人物')
  const entry = row.data
  const cutoff = new Date()
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 18)
  if (/^\d{4}-\d{2}-\d{2}$/.test(entry.birth_date || '') && new Date(entry.birth_date) > cutoff) {
    throw new Error('已知未成年人物不執行此查詢')
  }
  const overrides = await client.from('wp_person_field_overrides').select('fields').eq('person_id', id).maybeSingle()
  if (overrides.error) throw new Error(overrides.error.message)
  const manual = overrides.data?.fields?.name
  const allowedNames = typeof manual === 'string' && manual.trim() ? [manual, ...String(overrides.data?.fields?.aliases || '').split(/[、,;；]/)] :
    [entry.name_zh, entry.name_original, entry.name_en, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]
  const names = [...new Set(allowedNames
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} .・·'-]/gu, '').trim().slice(0, 70))
    .filter((value) => value.length >= 2))].slice(0, 4)
  if (!names.length) throw new Error('缺少可查詢的人名')
  const claim = await client.rpc('wp_person_lookup_claim', { pid: id, refresh: body.refresh === true })
  if (claim.error) throw new Error(claim.error.message)
  if (!claim.data) return { ok: true, cached: true, api_calls: 0 }
  const peers = await client.rpc('wp_person_lookup_has_peers', { pid: id, them: names })
  const [result, wikidata] = await Promise.all([search({ kind: 'web', prefer: 'brave', exclude, count: 8, maxCalls: 1,
    q: '(' + names.map((name) => '"' + name + '"').join(' OR ') + ') (profile OR プロフィール OR 個人資料 OR 三圍 OR 프로필)' }),
    wikidataObservation(entry.wikidata_id || '', claim.data, names).catch(() => null),
  ])
  if (!result.ok && !wikidata) {
    await client.from('wp_person_lookup_cache').update({
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    }).eq('person_id', id).eq('looked_up_at', claim.data)
    return { ok: false, api_calls: result.api_calls || 0, error: '公開搜尋目前無法使用' }
  }
  const observations = extractObservations(result.results || [], names, String(overrides.data?.fields?.officialUrl || wikidata?.fields.officialUrl || ''), claim.data, !peers.error && peers.data === false)
  if (wikidata) observations.push(wikidata)
  const saved = await client.from('wp_person_lookup_cache').update({ observations }).eq('person_id', id).eq('looked_up_at', claim.data)
  if (saved.error) throw new Error(saved.error.message)
  return { ok: true, api_calls: result.api_calls || 0, observations }
}
