import { gwCall } from '../api'
import { diagnostic } from './diagnostics'
import { sb } from '../sb'
import { sourceUrl } from './sizes'

export type Person = { id: number; name_zh: string; name_original: string; name_en: string; aliases: string[]; birth_date: string;
  measurements: Record<string, any>; intro_url?: string; profile_fetched_at?: string; merged_into?: number; age_status?: string }
export type ObservedFact = { key: string; value: string | number; raw?: string; unit?: string; standard?: string; band?: number; letter?: string; inferredUnit?: boolean; layer: string }
export type Observation = { url: string; official: boolean; checkedAt: string; updated?: string; disclosure?:'official'|'event-organizer'|'historical-report'|'search-snippet'|'reference'; note?: string; fields: Record<string, string | number>; facts?: ObservedFact[] }
export type LookupAttempt = { at: string; apiCalls: number; successful: number; hits: number; sources: number; fields: string[];
  mode?: 'reparse' | 'search'; rawHits?: number; extraSnippets?: number; filled?: string[]; reasons?: Record<string, number>;
  articles?: { attempted: number; success: number; failed: number; reused: number; outcomes: { url: string; status: string; layers: string[] }[] };
  checks: { query: string; provider: string; status: string; hits: number }[] }
export type Profile = { person: Person; overrides: Record<string, string>; observations: Observation[]; expires: string; lookupHistory?: LookupAttempt[] }
const profiles = new Map<number, { profile: Profile; at: number }>()
let sessionOwner: string | undefined
sb.auth.onAuthStateChange((_event, session) => {
  const owner = session?.user.id
  if (owner !== sessionOwner) profiles.clear()
  sessionOwner = owner
})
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
export function missingPersonaMigration(error: { code?: string } | null) {
  return error?.code === 'PGRST202' || error?.code === 'PGRST205' || error?.code === '42P01'
}
export async function findPeople(value: string): Promise<Person[]> {
  const q = value.trim().replace(/[%_,()\\]/g, ' ').trim().slice(0, 80)
  if (!q) return []
  return data(await sb.from('wp_people').select(columns).is('merged_into', null).ilike('search_text', `%${q}%`).limit(12)) || []
}
export function albumScope(photo: any) {
  return Number.isSafeInteger(Number(photo?.album_id)) && Number(photo?.album_id) > 0 ? 'album:' + Number(photo.album_id) : ''
}
export function photoTagRows(photos: any[]) {
  return [...new Map(photos.flatMap((p) => {
    const key = taggedKey(p)
    return key ? [[key, { photo_key: key, photo: {
      title: String(p.title || '').slice(0, 400), page_url: sourceUrl(p.page_url || ''), image_url: sourceUrl(p.image_url || ''),
      thumb_url: sourceUrl(p.thumb_url || p.thumbnail || ''), display: p.display === true,
    } }]] as const : []
  })).values()]
}
export async function tagPhotos(photos: any[], personId: number | null,
  options: { newName?: string; rememberAlbum?: boolean; formerName?: string; syncFiction?: boolean } = {}) {
  const rows = photoTagRows(photos)
  if (!rows.length) throw new Error('照片沒有可保存的來源識別')
  const scope = options.rememberAlbum && photos.every(p => albumScope(p) === albumScope(photos[0])) ? albumScope(photos[0]) : ''
  const result = await sb.rpc('wp_record_person_tags', { rows, pid: personId, new_name: options.newName || null,
    scope_key: scope || null, former_name: options.formerName || '', sync_fiction: options.syncFiction === true })
  if (!missingPersonaMigration(result.error)) {
    const saved = data(result) as { personId: number | null; count: number }
    return { ...saved, historyAvailable: true }
  }
  let id = personId
  if (options.newName) {
    const name = options.newName.trim().slice(0, 80)
    if (!name || id !== null) throw new Error('請選擇既有人物或建立新人物')
    const person = data(await sb.from('wp_people').insert({
      name_original: name, search_text: name.toLocaleLowerCase(), discovered_by: 'manual', needs_review: true,
    }).select('id').single())
    if (!person) throw new Error('無法建立人物')
    id = person.id
  }
  data(await sb.from('wp_photo_person_tags').upsert(rows.map(row => ({
    ...row, person_id: id, updated_at: new Date().toISOString(),
  }))))
  return { personId: id, count: rows.length, historyAvailable: false }
}
export async function taggedPerson(photo: any) {
  const key = taggedKey(photo)
  if (!key) return photo.person_confirmed && Number(photo.person_id)>0 ? Number(photo.person_id) : undefined
  const imageOnly = taggedKey({image_url:photo?.image_url,thumb_url:photo?.thumb_url})
  const keys = [...new Set([key,imageOnly].filter(Boolean))]
  const rows = data(await sb.from('wp_photo_person_tags').select('photo_key,person_id').in('photo_key',keys)) || []
  const row = rows.find(value=>value.photo_key===key) || rows[0]
  if (row) return row.person_id as number | null
  if (photo.person_confirmed && Number(photo.person_id) > 0) return Number(photo.person_id)
  const scope = albumScope(photo)
  if (!scope || photo.album_identity_status==='mixed') return undefined
  const learned = await sb.from('wp_person_source_associations').select('person_id').eq('scope_key', scope).maybeSingle()
  if (missingPersonaMigration(learned.error)) return undefined
  return data(learned)?.person_id as number | undefined
}
export async function readProfile(id: number, fresh = false): Promise<Profile> {
  const hit = profiles.get(id)
  if (hit && !fresh && Date.now() - hit.at < 15_000) return hit.profile
  const person = data(await sb.from('wp_people').select(columns).eq('id', id).single())
  if (!person) throw new Error('找不到人物')
  if (person.merged_into) return readProfile(person.merged_into, fresh)
  const [override, lookup] = await Promise.all([
    sb.from('wp_person_field_overrides').select('fields').eq('person_id', id).maybeSingle(),
    sb.from('wp_person_lookup_cache').select('observations,expires_at,lookup_history').eq('person_id', id).maybeSingle(),
  ])
  if (lookup.error) diagnostic('公開資料', '人物查詢快取未取得')
  if (override.error) diagnostic('公開資料', '人物手動修正未取得')
  const row = lookup.data
  const profile = { person, overrides: override.error ? hit?.profile.overrides || {} : override.data?.fields || {},
    observations: lookup.error ? hit?.profile.observations || [] : row?.observations || [],
    expires: lookup.error ? hit?.profile.expires || '' : row?.expires_at || '',
    lookupHistory: (lookup.error ? hit?.profile.lookupHistory : row?.lookup_history) as LookupAttempt[] | undefined }
  if (profiles.size >= 100) profiles.delete(profiles.keys().next().value!)
  profiles.set(id, { profile, at: Date.now() })
  return profile
}
export async function lookupPublicProfile(id: number, refresh = false, reparseOnly = false) {
  const result = await gwCall('person_profile', { personId: id, refresh, reparseOnly })
  if (!result?.ok) throw new Error(result?.error || '公開搜尋目前無法使用')
  return { profile: await readProfile(id, true), cached: result.cached === true, attempt: result.attempt as LookupAttempt | undefined }
}
export async function refreshProfile(id: number, refresh = false) {
  return (await lookupPublicProfile(id, refresh)).profile
}
export async function saveCorrection(id: number, field: string, value: string) {
  const result = await sb.rpc('wp_patch_person_correction', { pid: id, field, value })
  if (!missingPersonaMigration(result.error)) {
    const count = data(result) as number
    return { profile: await readProfile(id, true), count }
  }
  if (field === 'aliases' || field === 'locked') throw new Error('此功能需完成資料庫更新')
  const before = await readProfile(id, true)
  const fields = { ...before.overrides, [field]: value }
  data(await sb.rpc('wp_save_person_override', { pid: id, values: fields }))
  return { profile: await readProfile(id, true), count: null }
}
export async function correctionHistory() {
  return data(await sb.from('wp_person_correction_history').select('id,kind,person_id,occurred_at,undone_at')
    .order('id', { ascending: false }).limit(20)) || []
}
export async function revertCorrection(id: number) {
  data(await sb.rpc('wp_revert_person_correction', { history_id: id }))
  profiles.clear()
}

export async function mergePhotoPeople(target: number, source: number) {
  data(await sb.rpc('wp_merge_photo_people', { pid: target, other: source }))
  profiles.clear()
}
export async function forgetPersonScope(photo: unknown) {
  const scope = albumScope(photo)
  if (scope) data(await sb.rpc('wp_forget_person_scope', { scope }))
}

export async function personRelatedCount(photo: unknown, id: number | null) {
  return data(await sb.rpc('wp_person_related_count', { photo_ref: taggedKey(photo), pid: id })) as { confirmed: number; fiction: number } | null
}

export async function rememberSourcePhoto(photo:any, personId:number) {
  const rows=photoTagRows([photo])
  if (!rows.length) return false
  const [row]=rows
  const alternate=taggedKey({image_url:photo.image_url,thumb_url:photo.thumb_url})
  return data(await sb.rpc('wp_remember_source_photo',{rows:[{...row,photo:{...row.photo,identity_basis:'source_text'}}],
    pid:personId,alternate_key:alternate || null})) === true
}
