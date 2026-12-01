import assert from 'node:assert/strict'
import { fictionalName, nameCapacity, sourceLanguage, type NameLanguage } from '../src/image-analysis/fiction/names'
import { bodyTypes, fictionalJapaneseSize, fictionalTemplate, templateCapacity, templatesPerType } from '../src/image-analysis/fiction/templates'
import { fictionalProfile, isFictionProfile, photoSeed, regenerate, upgradeFictionName } from '../src/image-analysis/fiction/profile'
import { readVisualDescription } from '../src/image-analysis/visual-language'

const minimum: Partial<Record<NameLanguage, number>> = { ja: 40000, en: 40000, zh: 30000, ko: 20000, ru: 15000,
  fr: 10000, de: 10000, it: 10000, sea: 10000, es: 10000, other: 5000 }
const counts: Partial<Record<NameLanguage, number>> = {}
const started = performance.now()
for (const language of [...Object.keys(minimum), 'uk', 'pl', 'th', 'id'] as NameLanguage[]) {
  const unique = new Set(Array.from({ length: nameCapacity(language) }, (_, i) => fictionalName(language, i)))
  assert.ok(unique.size >= (minimum[language] || 1_000), language + ': ' + unique.size)
  counts[language] = unique.size
}
const uniqueBodies = new Set<string>()
for (let i = 0; i < templatesPerType; i++) {
  const p = fictionalTemplate(i, 0)
  assert.ok(p.cup && p.under < p.bust)
  uniqueBodies.add([p.height, p.bust, p.under, p.waist, p.hip].join(','))
}
assert.equal(uniqueBodies.size, 100_000)
assert.equal(bodyTypes.length, 15)
assert.equal(templateCapacity, 1_500_000)
assert.equal(sourceLanguage('', 'https://example.jp/album', '新作写真集'), 'ja')
assert.equal(sourceLanguage('ko-KR', '', ''), 'ko')
assert.equal(sourceLanguage('', 'https://example.com', ''), '')
assert.equal(fictionalJapaneseSize(87, 72), 'C70')
assert.equal(fictionalJapaneseSize(99, 74), 'G75')
assert.equal(fictionalJapaneseSize(112, 75), 'K 以上・底圍 75')
assert.equal(fictionalJapaneseSize(68, 52), '')
const seed = photoSeed('photo:test')
const p = fictionalProfile(seed, 'ja', 1)
assert.doesNotMatch(fictionalProfile(seed, '').name, /^角色 /)
assert.ok(fictionalProfile(seed, '').age >= 20 && fictionalProfile(seed, '').age <= 29)
assert.ok(fictionalProfile(seed, '', 3, '50–59').age >= 50)
assert.equal(regenerate({ ...p, locks: ['age'] }, 'age', 'ja', p.type, '60–69').age, p.age)
const legacy = { ...p, language: '' as const, name: '角色 1XZVFKR' }
assert.notEqual(upgradeFictionName(legacy).name, legacy.name)
assert.equal(upgradeFictionName(legacy).bust, legacy.bust)
assert.equal(upgradeFictionName({ ...legacy, locks: ['name'] }).name, legacy.name)
assert.equal(upgradeFictionName({ ...legacy, name: '林若彤' }).name, '林若彤')
assert.deepEqual(p, fictionalProfile(seed, 'ja', 1))
assert.deepEqual(fictionalProfile(seed, 'fr', 1).templateId, p.templateId)
const locked = regenerate({ ...p, locks: ['name', 'age', 'height'] }, 'all', 'fr', 2)
assert.equal(locked.name, p.name)
assert.equal(locked.age, p.age)
assert.equal(locked.height, p.height)
assert.ok(isFictionProfile(locked))
assert.ok(!isFictionProfile({ ...p, age: 17 }))
assert.deepEqual(readVisualDescription('{"scene":"studio","clothing":"white dress","silhouette":"90 cm","age":"22"}'), { scene: 'studio', clothing: 'white dress' })
assert.deepEqual(readVisualDescription('invalid answer'), {})
console.log(JSON.stringify({ counts, totalNames: Object.values(counts).reduce((a, b) => a + b, 0),
  templates: templateCapacity, uniqueInOneType: uniqueBodies.size, verificationMs: Math.round(performance.now() - started) }))
