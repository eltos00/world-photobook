import { jpCup } from '../../persona'

export const bodyTypes = [
  '嬌小型', '纖細型', '修長型', '勻稱型', '運動型', '健壯型', '曲線型', '豐潤型',
  '高大型', '大尺碼型', '寬肩型', '窄肩型', '長腿型', '短身型', '自訂混合型',
] as const
// 各列為身高、下胸圍、上下胸圍差、腰圍、臀圍的起點；每軸各有十個整數級距。
const bases = [
  [145, 60, 9, 55, 76], [155, 60, 8, 54, 79], [169, 65, 8, 58, 84],
  [156, 67, 11, 62, 88], [160, 70, 10, 65, 89], [163, 75, 10, 71, 95],
  [155, 67, 16, 61, 95], [157, 77, 21, 73, 103], [176, 75, 12, 70, 96],
  [158, 90, 20, 91, 113], [165, 76, 10, 65, 88], [150, 61, 12, 58, 84],
  [166, 68, 11, 62, 90], [150, 72, 14, 65, 92], [159, 72, 12, 66, 93],
]
export const templatesPerType = 100_000
export const templateCapacity = bodyTypes.length * templatesPerType
type Dimensions = { height: number; bust: number; waist: number; hip: number; under: number }
export function fictionalTemplate(seed: number, typeIndex: number) {
  const type = Math.max(0, Math.min(bodyTypes.length - 1, Math.trunc(typeIndex)))
  const n = (seed >>> 0) % templatesPerType
  const [height, under, difference, waist, hip] = bases[type].map((base, axis) => base + Math.floor(n / 10 ** axis) % 10 * 2)
  const values: Dimensions = { height, bust: under + difference, waist, hip, under }
  return { ...values, type, templateId: `v1-${type}-${n}`, templateSeed: n, cup: jpCup(values.bust, values.under) }
}
export const fictionalCup = (bust: number, under: number) => jpCup(bust, under)

// 參考 https://www.wacoal.jp/advice/contents/post-15.html 的差值中心與底圍級距。
export function fictionalJapaneseSize(bust: number, under: number) {
  const cup = fictionalCup(bust, under)
  const band = Math.round(under / 5) * 5
  if (!cup || band < 60 || band > 120) return ''
  return cup === 'K 以上' ? 'K 以上・底圍 ' + band : cup + band
}
