// 固定合成輪廓與明示文字短測。此處沒有真人影像或人體實測資料。
import assert from 'node:assert/strict'
import { angularCoverage, hullMesh, hullSection, type MaskView } from '../src/image-analysis/hull'
import { checkedCandidate, evidenceText, namesFromPhoto } from '../src/image-analysis/person-evidence'
import { ageFromBirth, fieldValue, profileFacts } from '../src/image-analysis/profile-fields'
import { jpCup } from '../src/persona'
import type { Profile } from '../src/image-analysis/people-store'

assert.equal(namesFromPhoto({ title: '模特兒林予安（28）棚拍｜攝影：陳小明' }).name, '林予安')
assert.equal(namesFromPhoto({ article_title: '田中美久の写真集' }).name, '田中美久')
assert.equal(namesFromPhoto({ alt_text: '모델 김민수 프로필' }).name, '김민수')
assert.equal(namesFromPhoto({ title: 'Model: Jane Doe | Photography by John Smith', subject_names: ['Jane Doe'] }).name, 'Jane Doe')
assert.equal(checkedCandidate('John Smith', evidenceText({ title: 'Editorial, Photography by John Smith' })), '')
assert.equal(checkedCandidate('Invented Name', evidenceText({ title: 'Jane Doe | profile' })), '')
assert.equal(ageFromBirth('2000-12-02', new Date('2026-12-01T00:00:00Z')), 25)
assert.equal(ageFromBirth('2000-02-31'), null)
assert.equal(jpCup(Infinity, 70), '')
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

const rx = 17, rz = 11, pxPerCm = 2.5, width = 128, height = 512, center = 64, floor = 480
const views: MaskView[] = [0, 30, 60, 90, 120, 150].map((angle) => {
  const rad = angle * Math.PI / 180
  const halfSpan = Math.hypot(rx * Math.cos(rad), rz * Math.sin(rad)) * pxPerCm
  const mask = new Float32Array(width * height)
  for (let y = 20; y <= floor; y++) for (let x = 0; x < width; x++) if (Math.abs(x - center) <= halfSpan) mask[y * width + x] = 1
  return { angle, center, floor, pixelsPerCm: pxPerCm, width, height, mask }
})
assert.equal(angularCoverage(views.slice(0, 2)), false)
assert.equal(angularCoverage(views), true)
const started = performance.now()
const section = hullSection(views, 95)
const mesh = hullMesh(views, 172)
assert.ok(section && mesh)
const expectedPerimeter = Math.PI * (3 * (rx + rz) - Math.sqrt((3 * rx + rz) * (rx + 3 * rz)))
assert.ok(Math.abs(section.width - 2 * rx) < 0.5)
assert.ok(Math.abs(section.depth - 2 * rz) < 0.5)
assert.ok(Math.abs(section.perimeter - expectedPerimeter) < 3)
assert.ok(mesh.faces.every((face) => face.every((index) => index > 0 && index <= mesh.points.length)))
console.log(JSON.stringify({ meshVertices: mesh.points.length, faces: mesh.faces.length, width: section.width, depth: section.depth,
  perimeter: section.perimeter, analyticPerimeter: expectedPerimeter, errorCm: section.perimeter - expectedPerimeter, ms: performance.now() - started }))
