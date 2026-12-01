// 人物資料短測：姓名擷取、公開資料優先序與年齡換算（只用明示文字，沒有真人影像）
import assert from 'node:assert/strict'
import { checkedCandidate, evidenceText, mergePhotoEvidence, namesFromPhoto } from '../src/image-analysis/person-evidence'
import { ageFromBirth, fieldValue, profileFacts } from '../src/image-analysis/profile-fields'
import { setUser } from '../src/persona'
import { browsePersona } from '../src/image-analysis/browse-persona'
import { enrichAlbumPhotos } from '../src/image-analysis/album-photo-metadata'
import { sourceUrl } from '../src/image-analysis/sizes'
import { buildStylePrompt, cleanImageDescription } from '../src/image-analysis/style-prompt'
import { captionClothing } from '../src/image-analysis/visual-language'
import type { Profile } from '../src/image-analysis/people-store'

assert.equal(namesFromPhoto({ title: '模特兒林予安（28）棚拍｜攝影：陳小明' }).name, '林予安')
assert.equal(namesFromPhoto({ article_title: '田中美久の写真集' }).name, '田中美久')
assert.equal(namesFromPhoto({ alt_text: '모델 김민수 프로필' }).name, '김민수')
assert.equal(namesFromPhoto({ title: 'Model: Jane Doe | Photography by John Smith', subject_names: ['Jane Doe'] }).name, 'Jane Doe')
assert.deepEqual(namesFromPhoto({ title: 'Hannah Quinlivan vogue Vogue Taiwan Vogue Cover' }), {
  name: '', candidates: ['Hannah Quinlivan'],
})
assert.deepEqual(namesFromPhoto({ title: 'Hannah Quinlivan Chanel Fashion Show FW18 in Paris' }).candidates, ['Hannah Quinlivan'])
assert.equal(mergePhotoEvidence({ article_title: '原始標題' }, { article_title: '' }).article_title, '原始標題')
assert.equal(captionClothing('A person wearing a blue shirt and black pants, standing by a wall.'), 'a blue shirt and black pants')
assert.equal(captionClothing('Top of head, black short hair'), '')
assert.equal(captionClothing('Black jacket and white shirt; gray background.'), 'Black jacket and white shirt')
assert.ok(namesFromPhoto({ title: '台灣啦啦隊女孩「小晴」登上寫真封面' }).candidates.includes('小晴'))
const style = cleanImageDescription('Black short hair, black short hair, soft window light, green plants, 22 years old')
assert.equal(style, 'Black short hair, soft window light, green plants')
assert.equal(buildStylePrompt(style, {}, null), 'portrait photography, soft window light, green foliage in the background, dark hairstyle')
assert.equal(buildStylePrompt('Unconfirmed outfit', {}, null), '')
assert.equal(checkedCandidate('John Smith', evidenceText({ title: 'Editorial, Photography by John Smith' })), '')
assert.equal(checkedCandidate('Invented Name', evidenceText({ title: 'Jane Doe | profile' })), '')
assert.equal(ageFromBirth('2000-12-02', new Date('2026-12-01T00:00:00Z')), 25)
assert.equal(ageFromBirth('2000-02-31'), null)
assert.equal(fieldValue('cup', 'K 以上'), 'K 以上')

const profile: Profile = {
  person: { id: 1, name_zh: '', name_original: '測試', name_en: '', aliases: [], birth_date: '', measurements: {} },
  overrides: { bust: '84' }, expires: '', observations: [
    { url: 'https://example.invalid/page', checkedAt: '2026-12-01', official: false, fields: { height: 172, bust: 89 } },
    { url: 'https://example.invalid/official', checkedAt: '2026-10-01', official: true, fields: { height: 168, bust: 86 } },
  ],
}
const fields = profileFacts(profile, true)
assert.equal(fields.height.field.value, '168 cm')
assert.equal(fields.bust.field.value, '84 cm')
assert.equal(fields.bust.history.length, 2)
const historical = profileFacts({ ...profile, overrides: {}, observations: [], person: { ...profile.person,
  measurements: { reference_observations: [{ url: 'https://example.invalid/2015', checkedAt: '2026-12-02',
    updated: '2015', official: false, fields: { height: 164, waist: 58.4, hip: 87.6 } }] } } }, true)
assert.equal(historical.height.field.value, '164 cm')
assert.equal(historical.waist.field.value, '58.4 cm')
assert.equal(historical.hip.field.value, '87.6 cm')
assert.equal(historical.bust, undefined)
assert.equal(historical.cup, undefined)

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => store.get(key) || null,
  setItem: (key: string, value: string) => store.set(key, value),
} })
const photo = { image_url: 'https://example.invalid/one.jpg', page_url: 'https://example.jp/profile', title: 'グラビアアイドル・大川成美（28） B88(G)・W58・H86' }
assert.equal(browsePersona(photo, null).fields.cup.value, 'G')
setUser(photo, { bust: '90', under: '60' })
assert.equal(browsePersona(photo, null).fields.bust.src, 'user')
assert.equal(browsePersona(photo, null).fields.cup.value, 'G')
assert.equal(browsePersona({ title: '普通肖像' }, null).fields.cup.src, 'none')
const published = browsePersona({ title: 'Model: Jane Doe | Profile', page_url: 'https://example.invalid/profile',
  desc: 'Date of birth: 1990-12-02. Height: 171 cm. Bust 85 cm. Waist 62 cm. Hips 90 cm.' }, null)
assert.equal(published.fields.age.value, ageFromBirth('1990-12-02') + ' 歲')
assert.equal(published.fields.height.value, '171 cm')
assert.equal(published.fields.bust.value, '85 cm')
assert.equal(published.fields.waist.value, '62 cm')
assert.equal(published.fields.hip.value, '90 cm')
assert.equal(published.fields.cup.src, 'none')
const ambiguous = browsePersona({ title: 'Model: Jane Doe | Profile', alt_text: 'Model: Anne Rye | Portrait',
  page_url: 'https://example.invalid/profile', desc: '25 years old. Height: 171 cm.' }, null)
assert.equal(ambiguous.fields.age.src, 'none')
assert.equal(ambiguous.fields.height.src, 'none')
assert.equal(sourceUrl('https://test:password@example.invalid'), '')
assert.equal(sourceUrl('https://example.invalid/photo#session'), 'https://example.invalid/photo')
const albumPhoto = { image_url: 'https://upload.wikimedia.org/portrait.jpg?utm_source=commons', id: 101 }
const truck = { image_url: 'https://upload.wikimedia.org/truck.jpg', id: 102 }
const sourcePhoto = { image_url: 'https://upload.wikimedia.org/portrait.jpg', title: 'Gwei Lun-mei 20220611',
  person_id: 20, person_confirmed: true, identity_basis: 'wikidata_category' }
const people = [{ id: 20, name_zh: '桂綸鎂', name_original: '桂綸鎂', name_en: 'Kwai Lun-Mei', aliases: ['Gwei Lun-Mei'] }]
const images = enrichAlbumPhotos([albumPhoto, truck], [sourcePhoto, { ...sourcePhoto, image_url: truck.image_url, title: 'PCSC truck' }], people)
assert.deepEqual(images[0], { ...albumPhoto, title: 'Gwei Lun-mei 20220611', description: undefined, person_id: 20, person_confirmed: true })
assert.equal('person_id' in images[1], false)
assert.deepEqual(enrichAlbumPhotos([albumPhoto], [sourcePhoto, { ...sourcePhoto, person_id: 21 }], people), [albumPhoto])
console.log('人物資料短測通過：姓名擷取、公開資料優先序、年齡換算')
