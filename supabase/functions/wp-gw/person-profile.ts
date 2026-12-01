import { db } from './db.ts'

type Hit = { url: string; title: string; desc: string; age?: string }
type Search = (request: { q: string; kind: 'web'; prefer: 'brave'; exclude: string[]; count: number; maxCalls: number }) =>
  Promise<{ ok: boolean; results?: Hit[]; api_calls?: number; provider?: string; raw?: number; switched?: { provider: string; reason: string }[] }>
const keyPatterns = {
  height: /(?:\bheight\b|身高|身長|신장|키)\s*[:：]?\s*(?:約|约|為|为|about\b|is\b)?\s*([^;；｜]{1,32})/iu,
  bust: /(?:bust|胸圍|胸围|バスト|가슴둘레)\s*[:：]?\s*([^;；｜]{1,32})/iu,
  waist: /(?:waist|腰圍|腰围|ウエスト|허리둘레)\s*[:：]?\s*([^;；｜]{1,32})/iu,
  hip: /(?:hips?|臀圍|臀围|ヒップ|엉덩이둘레)\s*[:：]?\s*([^;；｜]{1,32})/iu,
  cup: /(?:日規(?:罩杯|尺碼)?\s*[:：]?\s*((?:AA|[A-Z])(?:\s*(?:[6-9]\d|1[0-4]\d))?)\b|(AA|[A-Z])\s*カップ)/iu,
  birth: /(?:出生日期|出生年月日|生年月日|生日|出生|born|birth\s*date|date of birth|birthday|생년월일|생일)\s*[:：]?\s*(?:on\s+)?(.{8,40})/iu,
}
function dateOf(value: string) {
  const date=value.match(/^(\d{4})\s*[-年/.년]\s*(\d{1,2})\s*[-月/.월]\s*(\d{1,2})(?=\D|$)/u)
  const eng=value.match(/^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})(?=\D|$)/i)
  const reverse=value.match(/^(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})(?=\D|$)/i)
  const month=eng?.[1] || reverse?.[2]
  const m=month ? 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(month.slice(0,3).toLowerCase())+1 : 0
  const parts=date?date.slice(1,4):eng&&m?[eng[3],String(m),eng[2]]:reverse&&m?[reverse[3],String(m),reverse[1]]:[]
  if (parts.length!==3 || +parts[0]<1900) return ''
  const iso=parts.map((part,i)=>i===0?part:part.padStart(2,'0')).join('-')
  const parsed=new Date(iso+'T00:00:00Z')
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10)===iso && +parsed<=Date.now()?iso:''
}
function cm(value: string) {
  const normalized=value.replace(/(\d),(\d)/g,'$1.$2')
  const feet=normalized.match(/^(\d)\s*(?:['’′]|ft|feet)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:["”″]|′′|in|inches))?/i)
  if (feet) return (+feet[1]*12+Number(feet[2]||0))*2.54
  const metric=normalized.match(/^(\d{1,3}(?:\.\d+)?)\s*(cm\b|m\b|mm\b|in(?:ches)?\b|["″]|′′|公分|厘米|センチ)/iu)
  if (!metric) return NaN
  return +metric[1]*(metric[2].toLowerCase()==='m'?100:metric[2].toLowerCase()==='mm'?.1:/^(?:in|["″]|′′)/i.test(metric[2])?2.54:1)
}
const profile = /profile|biograph|プロフィール|プロフィル|프로필|個人資料|个人资料|人物介紹|基本資料|明星資料|演員資料|星光大賞|官方|agency/iu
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
        fields.cup = (found[1] || found[2]).replace(/\s+/g, '').toUpperCase()
      } else if (key === 'birth') {
        const date=dateOf(found[1])
        if (date) fields.birth=date
      } else {
        const value=cm(found[1])
        if (value >= (key === 'height' ? 100 : 40) && value <= (key === 'height' ? 240 : 220)) fields[key]=Math.round(value*10)/10
      }
    }
    const measures = text.match(/(?:\bB\s*[:：]?|三圍\s*[:：])\s*(\d{2,3})\s*(?:[・/、, -]*W\s*[:：]?|[・/、-])\s*(\d{2,3})\s*(?:[・/、, -]*H\s*[:：]?|[・/、-])\s*(\d{2,3})/iu)
    if (measures) {
      for (const [i, key] of ['bust', 'waist', 'hip'].entries()) {
        const value = Number(measures[i + 1])
        if (value >= 40 && value <= 220) fields[key] ??= value
      }
    }
    // 只有明示英吋的舊式三圍才換算。帶杯別的 32B 等是內衣尺碼，不能當上胸圍。
    const imperial = text.match(/(?:三圍|三围|スリーサイズ|measurements?)\s*[:：]?\s*(\d{2}(?:\.\d+)?)([A-Z]{1,3})?\s*[、,・/-]\s*(\d{2}(?:\.\d+)?)\s*[、,・/-]\s*(\d{2}(?:\.\d+)?)\s*[（(]?\s*(?:英吋|英寸|インチ|in(?:ches)?\b)/iu)
    if (imperial) {
      if (imperial[2]) fields.braLabel = (imperial[1] + imperial[2]).toUpperCase()
      for (const [key, raw] of [['bust', imperial[2] ? '' : imperial[1]], ['waist', imperial[3]], ['hip', imperial[4]]]) {
        const value = Number(raw) * 2.54
        if (value >= 40 && value <= 220) fields[key] = Math.round(value * 10) / 10
      }
    }
    const listed = text.match(/(?:\bbra size\b|內衣尺碼|内衣尺码|胸罩尺碼|胸罩尺码|(?:罩杯|三圍|三围)\s*[:：])\s*[:：]?\s*(\d{2,3}\s*[A-Z]{1,3}|[A-Z]{1,3}\s*\d{2,3}|AA|[A-Z])(?![A-Z0-9])/iu)
    if (listed) fields.braLabel ??= listed[1].replace(/\s+/g, '').toUpperCase()
    const updated = /^\d{4}-\d{2}-\d{2}$/.test(hit.age || '') ? hit.age : undefined
    return Object.keys(fields).length ? [{ url: hit.url, official, checkedAt, updated, fields }] : []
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
  const previous = await client.from('wp_person_lookup_cache').select('observations,lookup_history').eq('person_id', id).single()
  if (previous.error) throw new Error(previous.error.message)
  const quoted = '"' + names[0] + '"'
  const distinctAlias = names.find(name => /[a-z]/i.test(name) && name.toLowerCase() !== names[0].toLowerCase())
  const queries = [
    quoted + ' (身高 OR 身長 OR height OR 三圍 OR 胸圍 OR 罩杯 OR measurements)',
    '"' + (distinctAlias || names[0]) + '" (出生日期 OR 生日 OR 生年月日 OR birthday OR "date of birth" OR profile OR 프로필)',
  ]
  const [responses, wikidata] = await Promise.all([
    Promise.all(queries.map(q => search({ kind: 'web', prefer: 'brave', exclude, count: 12, maxCalls: 1, q })
      .catch((): Awaited<ReturnType<Search>> => ({ ok: false, switched: [{ provider: 'gateway', reason: 'network' }] })))),
    wikidataObservation(entry.wikidata_id || '', claim.data, names).catch(() => null),
  ])
  const results = responses.flatMap(result => result.results || [])
  const found = extractObservations(results, names, String(overrides.data?.fields?.officialUrl || wikidata?.fields.officialUrl || ''), claim.data, !peers.error && peers.data === false)
  if (wikidata) found.push(wikidata)
  const merged = new Map<string, typeof found[number]>()
  const earlier = Array.isArray(previous.data.observations) ? previous.data.observations : []
  for (const hit of [...earlier, ...found]) {
    const key = canonical(hit?.url)
    if (!key || !hit.fields || !Object.keys(hit.fields).length) continue
    const old = merged.get(key)
    merged.set(key, old ? { ...old, ...hit, official: old.official || hit.official,
      updated: hit.updated || old.updated, fields: { ...old.fields, ...hit.fields } } : hit)
  }
  const observations = [...merged.values()].sort((a,b) => Number(b.official) - Number(a.official) || String(b.checkedAt).localeCompare(String(a.checkedAt))).slice(0, 80)
  const attempt = {
    at: claim.data, apiCalls: responses.reduce((n,r) => n + (r.api_calls || 0), 0),
    successful: responses.filter(r => r.ok).length, hits: results.length,
    sources: new Set(found.map(hit => canonical(hit.url))).size,
    fields: [...new Set(found.flatMap(hit => Object.keys(hit.fields)))],
    checks: responses.map((r,index) => ({ query: queries[index], provider: r.provider || r.switched?.at(-1)?.provider || '',
      status: r.ok ? 'ok' : r.switched?.at(-1)?.reason || 'unavailable', hits: r.results?.length || 0 })),
  }
  const history = Array.isArray(previous.data.lookup_history) ? previous.data.lookup_history : []
  const saved = await client.from('wp_person_lookup_cache').update({
    observations, lookup_history: [attempt, ...history].slice(0, 20),
    ...(!attempt.successful ? { expires_at: new Date(Date.now() + 5 * 60_000).toISOString() } : {}),
  }).eq('person_id', id).eq('looked_up_at', claim.data)
  if (saved.error) throw new Error(saved.error.message)
  return { ok: true, api_calls: attempt.apiCalls, observations, attempt }
}
