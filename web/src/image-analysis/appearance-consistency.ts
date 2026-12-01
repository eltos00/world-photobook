// 圖片描述只作交叉查核。與骨架或分類不同時，省略有疑慮的可見比例。
import type { Vision } from '../persona'

const groups: [RegExp, RegExp][] = [
  [/比基尼|泳裝|泳衣|bikini|swimsuit/i, /比基尼|泳裝|泳衣|bikini|swimsuit/i],
  [/禮服|洋裝|連身裙|dress|gown/i, /禮服|洋裝|連身裙|迷你裙|dress|gown/i],
  [/外套|大衣|風衣|皮草|coat|jacket/i, /外套|大衣|風衣|皮草|coat|jacket/i],
]
export function appearanceConflict(vision: Vision | null, caption: string) {
  if (!vision) return false
  if (vision.quality.level === '低' || vision.quality.level === '無法判斷') return true
  if (vision.shot === '全身' && /半身|上半身|特寫|胸像|close.up/i.test(caption)) return true
  if (vision.people === 1 && /兩人|二人|兩位人物|多人|一群人|two people/i.test(caption)) return true
  const category = vision.clothing?.find(({ p }) => p >= 0.27)?.label
  const detected = category && groups.findIndex(([, label]) => label.test(category))
  const described = groups.findIndex(([pattern]) => pattern.test(caption))
  return typeof detected === 'number' && detected >= 0 && described >= 0 && detected !== described
}
