import { sb } from '../sb'
import { sourceUrl } from './sizes'

export type Person = { id: number; name_zh: string; name_original: string; name_en: string; aliases: string[]; birth_date: string;
  measurements: Record<string, any>; intro_url?: string; profile_fetched_at?: string; merged_into?: number; age_status?: string }
export type Observation = { url: string; official: boolean; checkedAt: string; updated?: string; fields: Record<string, string | number> }
export type Profile = { person: Person; overrides: Record<string, string>; observations: Observation[]; expires: string }
const profiles = new Map<number, Profile>()
const columns = 'id,name_zh,name_original,name_en,aliases,birth_date,measurements,intro_url,profile_fetched_at,merged_into,age_status'
export const personName = (p: Person) => p.name_zh || p.name_original || p.name_en
export function taggedKey(photo: any) {
  if (typeof photo?.canonical_key === 'string' && photo.canonical_key) return ('canonical:' + photo.canonical_key).slice(0, 2000)
  const direct = sourceUrl(photo?.image_url || '') || sourceUrl(photo?.thumb_url || '')
  if (!direct) return ''
  const url = new URL(direct)
  url.hash = ''
  url.searchParams.sort()
  return url.href.length <= 2000 ? url.href : ''
}
function data<T>(result: { data: T; error: { message: string } | null }) {
  if (result.error) throw new Error(result.error.message)
  return result.data
}
export async function findPeople(value: string): Promise<Person[]> {
  const q = value.trim().replace(/[%_,()\\]/g, ' ').trim().slice(0, 80)
  if (!q) return []
  return data(await sb.from('wp_people').select(columns).is('merged_into', null).ilike('search_text', `%${q}%`).limit(12)) || []
}
export async function createPerson(name: string, by: 'manual' | 'auto_photo' = 'manual') {
  const clean = name.trim().slice(0, 80)
  if (!clean) throw new Error('請填入人物姓名')
  const person = data(await sb.from('wp_people').insert({ name_original: clean, search_text: clean.toLocaleLowerCase(), discovered_by: by, needs_review: true }).select(columns).single())
  if (!person) throw new Error('無法建立人物')
  return person
}
export async function tagPhotos(photos: any[], personId: number | null) {
  const rows = [...new Map(photos.flatMap((p) => {
    const key = taggedKey(p)
    return key ? [[key, { photo_key: key, person_id: personId, updated_at: new Date().toISOString(), photo: {
      title: String(p.title || '').slice(0, 400), page_url: sourceUrl(p.page_url || ''), image_url: sourceUrl(p.image_url || ''),
      thumb_url: sourceUrl(p.thumb_url || p.thumbnail || ''), display: p.display === true,
    } }]] as const : []
  })).values()]
  if (!rows.length) throw new Error('照片沒有可保存的來源識別')
  data(await sb.from('wp_photo_person_tags').upsert(rows))
}
export async function taggedPerson(photo: any) {
  const key = taggedKey(photo)
  if (!key) return undefined
  const row = data(await sb.from('wp_photo_person_tags').select('person_id').eq('photo_key', key).maybeSingle())
  return row ? row.person_id as number | null : undefined
}
export async function readProfile(id: number, fresh = false): Promise<Profile> {
  const hit = profiles.get(id)
  if (hit && !fresh) return hit
  const person = data(await sb.from('wp_people').select(columns).eq('id', id).single())
  if (!person) throw new Error('找不到人物')
  if (person.merged_into) return readProfile(person.merged_into, fresh)
  const [override, lookup] = await Promise.all([
    sb.from('wp_person_field_overrides').select('fields').eq('person_id', id).maybeSingle(),
    sb.from('wp_person_lookup_cache').select('observations,expires_at').eq('person_id', id).maybeSingle(),
  ])
  const row = data(lookup)
  const profile = { person, overrides: data(override)?.fields || {}, observations: row?.observations || [], expires: row?.expires_at || '' }
  if (profiles.size >= 100) profiles.delete(profiles.keys().next().value!)
  profiles.set(id, profile)
  return profile
}
export async function refreshProfile(id: number, refresh = false) {
  const result = data(await sb.functions.invoke('wp-gw', { body: { action: 'person_profile', personId: id, refresh } }))
  if (!result?.ok) throw new Error(result?.error || '公開搜尋目前無法使用')
  return readProfile(id, true)
}
export async function saveOverride(id: number, fields: Record<string, string>) {
  data(await sb.rpc('wp_save_person_override', { pid: id, values: fields }))
  return readProfile(id, true)
}

/** 依姓名找唯一的站內人物（姓名、原名、英文名或別名完全相同，且只有一位） */
export async function exactPerson(name: string): Promise<Person | null> {
  const n = name.normalize('NFKC').toLocaleLowerCase().trim()
  if (n.length < 2) return null
  const list = (await findPeople(name)).filter((p) => [p.name_zh, p.name_original, p.name_en, ...(p.aliases || [])]
    .some((alias) => alias?.normalize('NFKC').toLocaleLowerCase().trim() === n))
  return list.length === 1 ? list[0] : null
}
