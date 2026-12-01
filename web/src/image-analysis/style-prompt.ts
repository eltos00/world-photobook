import type { Vision } from '../persona'
import type { VisualKey } from './visual-language'

export function cleanImageDescription(value: string) {
  const deduplicated = value.trim().replace(/\b((?:[a-z]+\s+){1,4}[a-z]+)(?:\s*[,;/]?\s+\1\b)+/gi, '$1')
  const seen = new Set<string>()
  return deduplicated.split(/[,，;；\n]+/).map(x => x.trim()).filter(part => {
    const key = part.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim()
    if (!key || seen.has(key) || /\b\d{2}\s*(?:years? old|cm)\b|\b(?:bra size|cup size|measurements)\b|身材|身高|三圍|罩杯|腰圍|臀圍|胸圍|\d+\s*歲/iu.test(part)) return false
    seen.add(key)
    return true
  }).join(', ')
}

// 只從模型實際回報的文字與圖片構圖取用可複用的攝影條件。
const styleTerms: [RegExp, string][] = [
  [/\b(?:window light|light through (?:a |the )?window)\b|窗光/iu, 'soft window light'],
  [/\bnatural light\b|自然光/iu, 'natural light'],
  [/\b(?:green plants|plant.s?|foliage|greenery|potted plant)\b|植栽|綠植/iu, 'green foliage in the background'],
  [/\b(?:indoor|interior|room)\b|室內/iu, 'indoor setting'],
  [/\b(?:outdoors|garden|park)\b|戶外|花園/iu, 'outdoor setting'],
  [/\b(?:studio|seamless backdrop)\b|棚拍/iu, 'studio setting'],
  [/\b(?:black|dark)(?: short)? hair\b|黑髮/iu, 'dark hairstyle'],
  [/\b(?:braid|braided hair|plait)\b|辮髮|麻花辮/iu, 'braided hairstyle'],
  [/\b(?:bangs|fringe)\b|瀏海/iu, 'bangs'],
  [/\b(?:lavender|lilac)\b|淡紫/iu, 'lavender color accent'],
  [/\b(?:blue shirt|blue top|藍色上衣)\b/iu, 'blue top'],
  [/\b(?:knit|knitted|knitwear)\b|針織/iu, 'knit texture'],
  [/\b(?:smile|smiling)\b|微笑/iu, 'relaxed smile'],
  [/\bblack and white\b|黑白/iu, 'black-and-white photography'],
]
export function buildStylePrompt(description: string, fields: Partial<Record<VisualKey, string>>, vision: Vision | null) {
  const text = [description, fields.scene, fields.genre, fields.hairStyle, fields.clothing, fields.fashion].filter(Boolean).join(' ')
  const derived = styleTerms.filter(([pattern]) => pattern.test(text)).map(([, phrase]) => phrase)
  if (vision?.ok) {
    const { w, h } = vision.quality
    if (w > 0 && h > 0) derived.push(w < h ? 'vertical composition' : w > h ? 'horizontal composition' : 'square composition')
    if (vision.shot === '近照' || /特寫/.test(vision.shot || '')) derived.push('close-up framing')
    else if (/半身/.test(vision.shot || '')) derived.push('upper-body framing')
    else if (vision.shot === '全身') derived.push('full-length framing')
    if (vision.composition?.startsWith('置中')) derived.push('centered subject')
    if (vision.composition?.includes('三分法')) derived.push('rule-of-thirds composition')
    if (vision.pose === '坐姿') derived.push('seated pose')
    if (vision.pose === '站姿') derived.push('standing pose')
    if (vision.angle === '仰拍傾向') derived.push('slightly low camera angle')
    if (vision.angle === '俯拍傾向') derived.push('slightly elevated camera angle')
  }
  return derived.length ? [vision?.people === 0 ? 'photography' : 'portrait photography', ...new Set(derived)].join(', ') : ''
}
