// 人物資料短測：姓名擷取、公開資料優先序與年齡換算（只用明示文字，沒有真人影像）
import assert from 'node:assert/strict'
import { checkedCandidate, evidenceText, namesFromPhoto } from '../src/image-analysis/person-evidence'
import { ageFromBirth, fieldValue, profileFacts } from '../src/image-analysis/profile-fields'
import type { Profile } from '../src/image-analysis/people-store'

assert.equal(namesFromPhoto({ title: '模特兒林予安（28）棚拍｜攝影：陳小明' }).name, '林予安')
assert.equal(namesFromPhoto({ article_title: '田中美久の写真集' }).name, '田中美久')
assert.equal(namesFromPhoto({ alt_text: '모델 김민수 프로필' }).name, '김민수')
assert.equal(namesFromPhoto({ title: 'Model: Jane Doe | Photography by John Smith', subject_names: ['Jane Doe'] }).name, 'Jane Doe')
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

console.log('人物資料短測通過：姓名擷取、公開資料優先序、年齡換算')
