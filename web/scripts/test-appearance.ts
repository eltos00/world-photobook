// 輪廓為可重現的合成遮罩，測試欄位門檻及合理性。
import assert from 'node:assert/strict'
import { appearanceConflict } from '../src/image-analysis/appearance-consistency'
import type { Vision } from '../src/persona'
import { appearanceFields } from '../src/image-analysis/modules/appearance-geometry'

const width = 160, height = 512
const mask = new Float32Array(width * height)
for (let y = 25; y <= 472; y++) {
  const half = y < 95 ? 27 : y < 117 ? 12 : y < 180 ? 45 : y < 206 ? 42 : y < 268 ? 27 : 38
  mask.fill(1, y * width + 80 - half, y * width + 80 + half)
}
const points = Array.from({ length: 33 }, () => ({ x: .5, y: .45, z: 0, visibility: 1 }))
const at = (i: number, x: number, y: number) => { points[i] = { x, y, z: 0, visibility: .95 } }
at(0,.5,.125); at(7,.355,.14); at(8,.645,.14)
at(11,.25,.265); at(12,.75,.265); at(23,.36,.56); at(24,.64,.56)
at(25,.36,.73); at(26,.64,.73); at(27,.36,.895); at(28,.64,.895); at(31,.36,.915); at(32,.64,.915)
const front = { shot: '全身', facing: '正面', pose: '站姿', angle: '平視' }
const measured = appearanceFields(mask, width, height, points, front)
assert.equal(measured.framing.value, '頭至腳可見')
assert.ok(measured.shoulders.range?.includes(118))
assert.equal(measured.waist.value, '外輪廓在腰線處收窄')
assert.equal(measured.waistHip.value, 71)
assert.ok(measured.head.range && measured.legs.range && measured.halves.value)
for (const [key, spec] of Object.entries(measured)) {
  assert.ok(!['height','bust','hip','cup'].includes(key))
  if (typeof spec.value === 'number') assert.ok(spec.range && spec.unit === '%')
}
assert.equal(appearanceFields(mask, width, height, points, { ...front, pose: '坐姿' }).legs, undefined)
assert.equal(appearanceFields(mask, width, height, points, { ...front, facing: '斜側面' }).shoulders, undefined)
assert.equal(appearanceFields(mask, width, height, points, { ...front, angle: '仰拍傾向' }).head, undefined)
assert.equal(appearanceFields(mask, width, height, points, { ...front, shot: '半身' }).legs, undefined)
assert.equal(appearanceFields(mask, width, height, points, { ...front, clothing: [{ label:'風衣', p:.8 }] }).waistHip, undefined)
const cropped = mask.slice()
cropped.fill(1, 75, 85)
assert.equal(appearanceFields(cropped, width, height, points, front).head, undefined)
const semantic: Vision = { ok: true, ms: 1, people: 1, shot: '全身', quality: { level: '高', w: width, h: height, sharp: 100, luma: 120 },
  clothing: [{ label: '風衣', p: 0.8 }] }
assert.equal(appearanceConflict(semantic, '人物穿著長外套。'), false)
assert.equal(appearanceConflict(semantic, '畫面是半身照。'), true)
assert.equal(appearanceConflict(semantic, '人物穿著泳裝。'), true)
assert.equal(appearanceConflict(semantic, '畫面有兩人。'), true)
console.log('V6 合成遮罩：比例、裁切、側身、坐姿、透視及厚衣交叉門檻均通過。')
