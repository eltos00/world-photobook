// 短測：使用固定的合成遮罩及測試尺寸表驗證功能邊界。
import assert from 'node:assert/strict'
import { buildPersona, setUser } from '../src/persona'
import { browsePersona } from '../src/image-analysis/browse-persona'
import { bodyRatios, drawOutline } from '../src/image-analysis/modules/body-geometry'
import { measurementAllowed } from '../src/image-analysis/registry'
import { evaluateSizes, parseChart } from '../src/image-analysis/sizes'

const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
})
const calibration = { consent: true, adultConfirmed: true, heightCm: 170 } as const
assert.equal(measurementAllowed({ origin: 'own_upload', calibration }), true)
assert.equal(measurementAllowed({ origin: 'search', calibration }), false)
assert.equal(measurementAllowed({ origin: 'own_upload' }), false)
assert.equal(measurementAllowed({ origin: 'own_upload', calibration: { ...calibration, heightCm: Infinity } }), false)
const photo = { image_url: 'https://example.invalid/person.jpg' }
setUser(photo, { age: '17', bust: '85' })
assert.equal(buildPersona(photo, null).minor, true)
assert.equal(buildPersona(photo, null).fields.bust.src, 'none')

const width = 128, height = 128
const mask = new Float32Array(width * height)
const fill = (y: number, inset: number) => mask.fill(0.95, y * width + inset, (y + 1) * width - inset)
for (let y = 20; y < 100; y++) fill(y, y < 40 ? 38 : y < 55 ? 42 : y < 73 ? 46 : 40)
const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
points[11] = { x: 0.34, y: 0.25, visibility: 0.9 }
points[12] = { x: 0.66, y: 0.25, visibility: 0.9 }
points[23] = { x: 0.36, y: 0.65, visibility: 0.9 }
points[24] = { x: 0.64, y: 0.65, visibility: 0.9 }
const ratios = bodyRatios(mask, width, height, points)
assert.deepEqual(Object.values(ratios).map((ratio) => ratio.value), [85, 69, 92])
assert.deepEqual(ratios.chestRatio.range, [84, 85])
const rgba = new Uint8ClampedArray(mask.length * 4)
assert.ok(drawOutline(mask, width, height, rgba) > 0)
assert.equal(rgba[(20 * width + 38) * 4 + 3], 255)
assert.equal(rgba[(38 * width + 60) * 4 + 3], 0)
points[11].visibility = 0.1
assert.equal(bodyRatios(mask, width, height, points).chestRatio.value, null)

const cups = ['AA', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'K 以上']
for (const [index, cup] of cups.entries()) {
  const bust = 77.5 + index * 2.5
  assert.equal(evaluateSizes({ bust: [bust, bust], under: [70, 70] }, null).cup, cup)
}
const under = [70, 70] as [number, number]
assert.equal(evaluateSizes({ bust: [76.24, 76.24], under }, null).cup, '')
assert.equal(evaluateSizes({ bust: [76.25, 76.25], under }, null).cup, 'AA')
assert.equal(evaluateSizes({ bust: [106.25, 106.25], under }, null).cup, 'K 以上')
assert.equal(evaluateSizes({ bust: [87, 90], under }, null).cup, '')
assert.equal(evaluateSizes({ bust: [90, 90] }, null).cup, '')
const chart = parseChart(JSON.stringify({
  brand: '測試用尺寸表', source: 'https://example.invalid/size',
  bra: [{ size: 'L70', under: [68, 72], difference: [36.25, 38.75] }],
  clothing: [{ size: 'M', bust: [104, 110], waist: [68, 72], hip: [89, 93] }],
}))
const fit = evaluateSizes({ bust: [107, 107], under, waist: [69, 71], hip: [91, 91] }, chart)
assert.deepEqual(fit, { cup: 'K 以上', bra: ['L70'], clothing: ['M'] })
assert.deepEqual(evaluateSizes({ bust: [106, 108], under }, chart).bra, [])
assert.throws(() => parseChart(JSON.stringify({ ...chart, source: 'javascript:alert(1)' })))
console.log('已通過本人上傳與成年檢查、輪廓與二維比例、AA 至 K 以上換算及品牌尺寸邊界。')

// 瀏覽面板只採用明示公開尺寸或同一張照片的本人實測。
const published = { image_url: 'https://example.invalid/published.jpg', title: '模特兒林予安 28歲', desc: '身高 168 cm、D罩杯' }
setUser(published, { height: '177', bust: '85', under: '70' })
assert.equal(browsePersona(published, null).fields.height.value, '168 cm')
assert.equal(browsePersona(published, null).fields.bust.value, '—')
assert.equal(browsePersona(published, null).fields.cup.value, '—')
assert.equal(browsePersona({ ...published, desc: '日規D罩杯' }, null).fields.cup.value, 'D')
setUser(published, { bust: '85', under: '70', consent: true })
assert.equal(browsePersona(published, null).fields.cup.value, 'C')
assert.equal(browsePersona({ ...published, title: '17歲' }, null).sizeStatus, '已隱藏')
