// V6 AI 合理性檢查：用「骨架（MediaPipe Pose）」「影像分類（MobileNetV2）」「圖片描述（Qwen3.5，選配）」「原始網頁文字」互相比對，
// 排除明顯違反畫面的結果（例如半身照被當成全身、不同模型對服裝判斷互相矛盾）。只檢查姿勢、景別、服裝、場景與畫質，
// 不評估、不描述照片中人物的身材或體型。
import type { Vision } from '../persona'

export interface Appearance { summary: string; items: { label: string; value: string; note?: string }[]; conflicts: string[]; reliable: boolean }
const CLOTH_WORDS: [RegExp, string][] = [
  [/比基尼|bikini/i, '比基尼'], [/泳裝|泳衣|swimsuit/i, '泳裝'], [/洋裝|連身裙|dress/i, '洋裝'], [/和服|kimono/i, '和服'], [/浴衣/, '浴衣'],
  [/禮服|晚禮服|gown/i, '禮服'], [/襯衫|上衣|T 恤|T恤|shirt/i, '上衣'], [/牛仔/, '牛仔'], [/運動|瑜珈/, '運動服'], [/外套|大衣|風衣/, '外套'], [/內衣|lingerie/i, '內衣'],
]
const SCENE_WORDS: [RegExp, string][] = [
  [/海灘|沙灘|海邊|beach/i, '海灘'], [/泳池|pool/i, '泳池'], [/花園|花叢|garden/i, '花園'], [/棚拍|攝影棚|純色背景|studio/i, '棚拍'],
  [/街道|街頭|城市|street/i, '街頭'], [/室內|房間|臥室|客廳/, '室內'], [/山|森林|草地|戶外/, '戶外自然'], [/夜晚|夜景|夜間/, '夜景'],
]
const pick = (text: string, words: [RegExp, string][]) => words.find(([re]) => re.test(text))?.[1] || ''
const SAME: Record<string, string[]> = { 泳裝: ['比基尼', '泳裝'], 比基尼: ['比基尼', '泳裝'], 禮服: ['禮服', '洋裝'], 洋裝: ['禮服', '洋裝', '迷你裙'] }
const agree = (a: string, b: string) => a === b || (SAME[a] || []).includes(b) || (SAME[b] || []).includes(a)

export function crossCheck(v: Vision | null, caption: string, pageClothing = '', pageStyle = ''): Appearance {
  const conflicts: string[] = []
  const items: Appearance['items'] = []
  if (!v) return { summary: '', items, conflicts, reliable: false }
  const low = v.quality.level === '低' || v.quality.level === '無法判斷'
  // 景別與人數：以骨架為準；描述提到多人而骨架只有一人時標示不確定
  if (v.ok) {
    let shot = v.shot || ''
    if (/半身|上半身|特寫|胸像/.test(caption) && shot === '全身') { shot = '半身（描述與骨架不一致，採保守判斷）'; conflicts.push('景別') }
    if (shot) items.push({ label: '景別', value: shot })
    if (v.pose) items.push({ label: '姿勢', value: v.pose })
    const angle = [v.facing, v.angle].filter(Boolean).join('・')
    if (angle) items.push({ label: '拍攝角度', value: angle })
    const many = /兩人|二人|多人|兩位|幾位|一群/.test(caption)
    if (many && v.people <= 1) conflicts.push('人數')
    if (v.people > 1 || many) items.push({ label: '人數', value: v.people > 1 ? `約 ${v.people} 人` : '多人（描述）' })
  }
  // 服裝：原始網頁文字 ＞ 圖片描述 ＞ 影像分類（信心 ≥ 15%）；描述與分類矛盾時採用描述並標示
  const capCloth = pick(caption, CLOTH_WORDS)
  const cls = v.clothing?.[0] && v.clothing[0].p >= 0.15 ? v.clothing[0].label : ''
  const cloth = pageClothing || capCloth || cls
  if (capCloth && cls && !agree(capCloth, cls)) conflicts.push('服裝')
  if (cloth) items.push({ label: '服裝', value: cloth, note: pageClothing ? '原始網頁' : capCloth ? '圖片描述' : `影像分類 ${Math.round(v.clothing![0].p * 100)}%` })
  // 場景與風格
  const capScene = pick(caption, SCENE_WORDS)
  const sc = v.scene?.[0] && v.scene[0].p >= 0.15 ? v.scene[0].label : ''
  if (capScene && sc && capScene !== sc && !(capScene === '海灘' && /水岸|海岬/.test(sc))) conflicts.push('場景')
  const scene = pageStyle || capScene || sc
  const style = [scene, v.tone].filter(Boolean).join('・')
  if (style) items.push({ label: '攝影風格', value: style })
  items.push({ label: '畫質', value: v.quality.level === '無法判斷' ? '無法判斷' : `${v.quality.level}（${v.quality.w}×${v.quality.h}）` })
  if (v.composition) items.push({ label: '構圖', value: v.composition })
  const reliable = v.ok && !low && conflicts.length < 2
  const summary = items.filter((x) => ['景別', '姿勢', '服裝', '攝影風格'].includes(x.label)).map((x) => x.value.replace(/（.*?）/, '')).join('・')
  return { summary, items, conflicts, reliable }
}
