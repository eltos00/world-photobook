import { namesFromPhoto, preservedPhotoText, mergePhotoEvidence } from './person-evidence'
import { sourceUrl } from './sizes'
import { imageKey as canonicalImage } from '../global-search/results'

type AlbumPhoto = { image_url: string; title?: string; description?: string; alt_text?:string; page_url?:string; person_id?:number|null; person_confirmed?:boolean }
type IndexedPhoto = AlbumPhoto & { person_id: number | null; person_confirmed: boolean; identity_basis: string; canonical_key?:string }
type IndexedPerson = { id: number; name_zh: string; name_original: string; name_en: string; aliases: string[] | null; merged_into?:number|null }
type Album = { id:number; title?:string; title_zh?:string; title_original?:string; person_id?:number|null; person_name?:string; url?:string; trustedPersonId?:number|null }

function imageKey(value: string) {
  const url=sourceUrl(value)
  return url ? canonicalImage(url) : ''
}
const words = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const namesOf = (person?:IndexedPerson) => [...new Set([person?.name_zh,person?.name_original,person?.name_en,...(person?.aliases || [])].filter((value):value is string=>!!value))]
function supportsPerson(photo:AlbumPhoto, person?:IndexedPerson) {
  const evidence = [photo.title,photo.description,photo.alt_text].map(value=>words(value || ''))
  return namesOf(person).map(words).some(name => {
    if (name.length < 2) return false
    if (/\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(name))
      return evidence.some(value=>value.includes(name))
    return evidence.some(value=>(' '+value+' ').includes(' '+name+' '))
  })
}

export function enrichAlbumPhotos<T extends AlbumPhoto>(photos: T[], index: IndexedPhoto[], people: IndexedPerson[], album?:Album) {
  const indexed = new Map<string,IndexedPhoto[]>()
  for (const photo of index) {
    const key=imageKey(photo.image_url)
    if (key) indexed.set(key,[...(indexed.get(key) || []),photo])
  }
  const persons = new Map(people.filter(person=>!person.merged_into).map(person=>[person.id,person]))
  const primary = album?.trustedPersonId || album?.person_id || null
  const albumPerson = primary ? persons.get(primary) : undefined
  const albumTitle = album?.title_zh || album?.title || album?.title_original || ''
  const mixed = /合照|\bgroup photo\b|多人|群像|all members|團體合影|集合写真/iu.test(albumTitle) ||
    !!primary && index.some(row=>row.person_confirmed && row.person_id && row.person_id!==primary)
  return photos.map(photo=>{
    const matches = indexed.get(imageKey(photo.image_url)) || []
    const record = matches.length===1 ? matches[0] : undefined
    const merged = mergePhotoEvidence({...photo,...preservedPhotoText(photo)},record ? {
      ...preservedPhotoText(record),title:record.title,description:record.description,
    } : {}) as T
    const evidence = namesFromPhoto(merged,namesOf(albumPerson))
    const own = photo.person_confirmed && photo.person_id || (record?.person_confirmed && record.person_id &&
      (!/category/i.test(record.identity_basis) || supportsPerson(merged,persons.get(record.person_id))) ? record.person_id : null)
    const other = !!primary && people.some(person=>person.id!==primary && supportsPerson(merged,person))
    const individualMedia = /合照|多人|\bgroup photo\b|團體|集合写真/iu.test([merged.title,merged.description].join(' '))
    const mayInherit = !own && !!albumPerson && matches.length<=1 && !other && !individualMedia && evidence.association!=='ambiguous'
    const confirmedAlbum = mayInherit && (!!album?.trustedPersonId && !mixed || supportsPerson(merged,albumPerson))
    const id = own || (confirmedAlbum ? primary : null)
    const person = id ? persons.get(id) : undefined
    const source = own ? record?.identity_basis || 'photo' : confirmedAlbum ? (album?.trustedPersonId ? 'owner_album' : 'album_with_photo_evidence') : ''
    return {...merged,
      ...(album ? { album_id:album.id,album_title:albumTitle,album_person_id:primary,album_source_url:album.url || '',
        album_identity_status:mixed || other || individualMedia || evidence.association==='ambiguous' ? 'mixed' : confirmedAlbum ? 'confirmed' : 'candidate',
        album_person_name:mayInherit && !mixed ? namesOf(albumPerson)[0] || album.person_name || '' : '',
        album_person_name_en:albumPerson?.name_en || '',album_person_aliases:albumPerson?.aliases || [] } : {}),
      ...(record?.canonical_key ? {canonical_key:record.canonical_key} : {}),
      ...(id ? { person_id:id,person_confirmed:true,identity_basis:source,person_name:namesOf(person)[0] || '',person_name_en:person?.name_en || '',person_aliases:person?.aliases || [] } : {}),
    }
  })
}
