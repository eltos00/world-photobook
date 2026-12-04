import type { Field } from '../persona'
import type { Observation, Profile } from './people-store'
import { sourceUrl } from './sizes'

export const publicLabels = { birth: '出生日期', height: '身高', bust: '上胸圍', under: '下胸圍', waist: '腰圍', hip: '臀圍', cup: '日規罩杯' }
export const profileKeys = Object.keys(publicLabels) as (keyof typeof publicLabels)[]
export function ageFromBirth(value: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const birth = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(+birth) || birth.toISOString().slice(0, 10) !== value || birth > now) return null
  const year = now.getUTCFullYear() - birth.getUTCFullYear()
  return year - (now.toISOString().slice(5, 10) < value.slice(5, 10) ? 1 : 0)
}
export function fieldValue(key: string, value: unknown): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (key === 'age') return /^\d{1,3}$/.test(text) && Number(text) <= 125 ? text : ''
  if (key === 'birth') return ageFromBirth(text) == null ? '' : text
  if (key === 'cup') return /^(?:(?:AA|[A-Z])(?:[6-9]\d|1[0-4]\d)?|\d{2}(?:AA|DD|DDD|FF|GG|HH|JJ|[A-Z])|K 以上)$/i.test(text) ? text.toUpperCase() : ''
  return /^\d{2,3}(?:\.\d{1,2})?$/.test(text) && Number(text) >= (key === 'height' ? 100 : 35) && Number(text) <= 300 ? text : ''
}
export function profileFacts(profile: Profile, matchOriginal: boolean) {
  const output: Record<string, { field: Field; history: Observation[] }> = {}
  const p = profile.person
  const stored = p.measurements || {}
  const dbSources = Array.isArray(stored.sources) ? stored.sources.filter((s: any) => sourceUrl(s?.url || '')) : []
  const dbUrl = dbSources[0]?.url || sourceUrl(p.intro_url || '')
  const knownBirth = fieldValue('birth', p.birth_date)
  const dbFields: Record<string, any> = knownBirth && dbUrl ? { birth: knownBirth } : {}
  if (dbSources.length) {
    for (const key of ['height', 'bust', 'waist', 'hip']) dbFields[key] = stored[key + '_cm']
  }
  const dbSource: Observation = { url: dbUrl, checkedAt: p.profile_fetched_at || '', official: false, fields: dbFields }
  const references: Observation[] = Array.isArray(stored.reference_observations) ? stored.reference_observations.filter((entry: unknown): entry is Observation => {
    if (!entry || typeof entry !== 'object') return false
    const source = entry as Observation
    return typeof source.url === 'string' && !!sourceUrl(source.url) &&
      !!source.fields && typeof source.fields === 'object' && typeof source.checkedAt === 'string'
  }) : []
  const entries = [dbSource, ...references, ...profile.observations].filter(entry => sourceUrl(entry.url))
  const grade = (entry: Observation, key: string) => {
    const layer = entry.facts?.find(fact => fact.key === key && fact.value === entry.fields[key])?.layer || ''
    return layer === 'structured' || layer === 'table' || layer === 'article' ? 2 : layer === 'meta' ? 1 : 0
  }
  const rank = (key: string) => (a: Observation, b: Observation) =>
    Number(b.official) - Number(a.official) || grade(b,key) - grade(a,key) ||
    String(b.updated || b.checkedAt).localeCompare(String(a.updated || a.checkedAt))
  for (const key of profileKeys) {
    const history = entries.filter(entry => (key==='birth' || key==='height' || (entry.disclosure!=='historical-report' && entry.disclosure!=='search-snippet')) &&
      fieldValue(key, entry.fields[key])).sort(rank(key))
    const explicit = fieldValue(key, profile.overrides[key])
    const source = matchOriginal ? history[0] : undefined
    const raw = explicit || (source ? fieldValue(key, source.fields[key]) : '')
    if (!raw) continue
    const value = key === 'birth' ? ageFromBirth(raw) + ' 歲' : key === 'cup' ? raw : raw + ' cm'
    const origin = { src: explicit ? 'user' as const : source?.official ? 'official' as const : 'page' as const,
      note: explicit ? '使用者修正' : source?.official ? '公開參考資料' : source?.note || '網路參考資料' }
    if (key === 'birth') output.birth = { field: { value: raw, ...origin }, history }
    output[key === 'birth' ? 'age' : key] = { field: { value, ...origin }, history }
  }
  const manualAge = fieldValue('age', profile.overrides.age)
  if (manualAge) {
    output.age = { field: { value: manualAge + ' 歲', src: 'user', note: '使用者修正' }, history: output.age?.history || [] }
  }
  if (matchOriginal && !output.cup) {
    const listed = entries.filter(entry => entry.disclosure!=='historical-report' && entry.disclosure!=='search-snippet' &&
      /^(?:\d{2,3}[A-Z]{1,3}|[A-Z]{1,3}\d{2,3}|AA|[A-Z])$/.test(String(entry.fields.braLabel ?? '')))
      .sort(rank('braLabel'))
    const best = listed[0]
    if (best) output.cup = { field: { value: String(best.fields.braLabel), src: best.official ? 'official' : 'page', note: '原刊尺碼' }, history: listed }
  }
  return output
}
