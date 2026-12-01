import { sourceUrl } from './sizes'

type AlbumPhoto = { image_url: string; title?: string; description?: string }
type IndexedPhoto = AlbumPhoto & { person_id: number | null; person_confirmed: boolean; identity_basis: string }
type IndexedPerson = { id: number; name_zh: string; name_original: string; name_en: string; aliases: string[] | null }

function imageKey(value: string) {
  const url = sourceUrl(value)
  if (!url) return ''
  const key = new URL(url)
  for (const param of [...key.searchParams.keys()]) {
    if (/^utm_/i.test(param)) key.searchParams.delete(param)
  }
  key.searchParams.sort()
  return key.href
}

const words = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

function supportsPerson(photo: IndexedPhoto, person?: IndexedPerson) {
  if (!person) return false
  const title = words(photo.title || '')
  const description = words(photo.description || '')
  return [person.name_zh, person.name_original, person.name_en, ...person.aliases || []]
    .filter(Boolean).map(words).some(name => {
      if (name.length < 2) return false
      if (/\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(name)) {
        return title.includes(name) || description.includes(name)
      }
      return name.includes(' ') && [title, description].some(value => (' ' + value + ' ').includes(' ' + name + ' '))
    })
}

export function enrichAlbumPhotos<T extends AlbumPhoto>(photos: T[], index: IndexedPhoto[], people: IndexedPerson[]) {
  const candidates = new Map<string, IndexedPhoto[]>()
  for (const photo of index) {
    const key = imageKey(photo.image_url)
    if (key) candidates.set(key, [...(candidates.get(key) || []), photo])
  }
  const persons = new Map(people.map(person => [person.id, person]))
  return photos.map(photo => {
    const matches = candidates.get(imageKey(photo.image_url))
    if (matches?.length !== 1) return photo
    const record = matches[0]
    // 分類索引可能包含同分類的非人物照片。保留單張的明確人物關聯。
    const id = record.person_confirmed && record.person_id &&
      (!/category/i.test(record.identity_basis || '') || supportsPerson(record, persons.get(record.person_id)))
      ? record.person_id : null
    return { ...photo, title: record.title || photo.title, description: record.description || photo.description,
      ...(id ? { person_id: id, person_confirmed: true } : {}) }
  })
}
