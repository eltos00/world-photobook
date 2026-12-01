import type { Vision } from '../persona'
import type { VisualKey } from './visual-language'
import { captionClothing } from './visual-language'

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
  [/\b(?:stage lighting|spotlight|stage backdrop)\b|舞台燈/iu, 'stage lighting'],
  [/\bplain white background\b/i, 'plain white background'],
  [/\beven and bright lighting\b|\blighting (?:appears to be|is) even and bright\b/i, 'even, bright lighting'],
  [/\bsoft side lighting\b/i, 'soft side lighting'],
  [/\bpurple stage light(?:ing|s)?\b/i, 'purple stage lighting'],
  [/\bsheer overlay at the neckline\b/i, 'sheer neckline overlay'],
  [/\blighting (?:appears to be|is) focused on (?:her|his|their|the) face\b/i, 'face-focused lighting'],
]
export function buildStylePrompt(description: string, fields: Partial<Record<VisualKey, string>>, vision: Vision | null, allowSilhouette = true) {
  // 舊快取和模型自由文字只擷取能對應明確可見描述的片語。
  const text = description + ' ' + [fields.scene, fields.genre, fields.lighting].filter(Boolean).join(' ')
  const hair = [fields.hairColor, fields.hairStyle].filter(Boolean).join(' ') ||
    description.match(/\b(?:(?:long|short|dark|black|brown|red|auburn|blonde|straight|wavy|curly)\s+){1,4}hair\b/i)?.[0]
  const legacyClothing = captionClothing(description) || description.match(/\b(?:and|in)\s+(a\s+(?:(?:black|white|red|blue|sleeveless|long|short)\s+){0,3}dress)\b/i)?.[1]
  const face = fields.face || [...description.matchAll(/\b(?:oval face|round face|arched brows|almond-shaped eyes|(?:defined )?eyeliner|(?:(?:pink|red) )?lipstick|make[ -]?up)\b/gi)]
    .map(([phrase]) => phrase).join(', ')
  const details = [face, hair, allowSilhouette && fields.silhouette, fields.clothing || legacyClothing, fields.scene, fields.lighting]
    .filter((value): value is string => !!value)
  const derived = styleTerms.filter(([pattern]) => pattern.test(text)).map(([, phrase]) => phrase)
  if (hair) {
    const dark = derived.indexOf('dark hairstyle')
    if (dark >= 0) derived.splice(dark, 1)
  }
  if (/\b(?:smile|smiling)\b|微笑/iu.test(description) && !fields.face) derived.push('relaxed smile')
  if (vision?.tone === '低飽和柔和' && /\bblack[- ]and[- ]white\b|黑白/iu.test(text)) derived.push('black-and-white photography')
  if (vision?.ok) {
    const { w, h } = vision.quality
    if (w > 0 && h > 0) derived.push(w < h ? 'vertical composition' : w > h ? 'horizontal composition' : 'square composition')
    if (vision.shot === '近照' || /特寫/.test(vision.shot || '')) derived.push('close-up framing')
    else if (/半身/.test(vision.shot || '')) derived.push('upper-body framing')
    else if (vision.shot === '全身') derived.push('full-length framing')
    if (vision.composition?.startsWith('置中')) derived.push('centered subject')
    if (vision.composition?.includes('三分法')) derived.push('rule-of-thirds composition')
    if (vision.angle === '仰拍傾向') derived.push('slightly low camera angle')
    if (vision.angle === '俯拍傾向') derived.push('slightly elevated camera angle')
  }
  const parts = [...new Set([...details, ...derived])]
  return parts.length ? [vision?.people === 0 ? 'photography' : 'portrait photography', ...parts].join(', ') : ''
}

export function originalPose(fields: Partial<Record<VisualKey, string>>, vision: Vision | null, description = '') {
  const described = description.match(/\b(?:standing upright|standing with (?:arms crossed|hands at (?:their|her|his) sides)|seated|sitting|walking|turning (?:her|his|their) head)\b[^.,;]{0,36}/i)?.[0]
  if (fields.pose || described) return fields.pose || described || ''
  if (vision?.pose === '坐姿') return 'seated pose'
  if (vision?.pose === '站姿') return 'standing pose'
  return ''
}
