// 尺碼標記與身體實際圍度分開；只在三個數值有一致且明確的量級時推斷原始單位。
export type MeasureKey = 'height' | 'bust' | 'under' | 'waist' | 'hip' | 'braLabel' | 'cup' | 'birth'
export type Fact = { key: MeasureKey; value: number | string; raw: string; unit?: string; standard?: string; band?: number; letter?: string; inferredUnit?: boolean }
const amount = String.raw`\d{1,3}(?:\.\d{1,2})?`
const unit = String.raw`cm\b|centimet(?:ers|res)\b|公分|厘米|センチ|센티미터|in(?:ch(?:es)?)?\b|英[吋寸]|インチ|인치|["″]`
const sep = String.raw`\s*[-‐‑–—−/／、,・‧·，]\s*|\s+`
const fields = {
  height: String.raw`\bheight\b|身高|身長|신장`,
  bust: String.raw`上胸圍|上胸围|胸圍|胸围|\b(?:upper bust|bust)\b|トップバスト|バスト`,
  under: String.raw`下胸圍|下胸围|\bunder[ -]?bust\b|アンダーバスト`,
  waist: String.raw`腰圍|腰围|\bwaist\b|ウエスト`,
  hip: String.raw`臀圍|臀围|\bhips?\b|ヒップ`,
}
const metric = (u: string) => /^(?:in|英|インチ|인치|["″])/iu.test(u) ? 'in' : 'cm'
const sizeKeys = ['bust','waist','hip'] as const
const rounding = (n: number) => Math.round(n * 100) / 100
const bodyLabel = /(?:三[圍围]|スリーサイズ|3サイズ|\b(?:body )?measurements?\b|\bB\s*[-/–]\s*W\s*[-/–]\s*H\b)\s*[:：=]?\s*$/iu
const standardOf = (s: string) => /日規|日规|\b(?:JIS|Japan(?:ese)?|JP)\b/iu.test(s) ? 'JP' :
  /英規|英规|\b(?:UK|British)\b/iu.test(s) ? 'UK' : /美規|美规|\b(?:US|USA)\b/iu.test(s) ? 'US' :
  /歐規|欧规|\bEU\b/iu.test(s) ? 'EU' : /法規|法码|\b(?:FR|France)\b/iu.test(s) ? 'FR' : 'unknown'

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().startsWith(value) && value >= '1900-01-01' && date <= new Date() ? value : ''
}
export function parseBirth(text: string) {
  const date = text.match(/^(\d{4})\s*[-年/.년]\s*(\d{1,2})\s*[-月/.월]\s*(\d{1,2})(?!\d)/u)
  const eng = text.match(/^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/i)
  const reverse = text.match(/^(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})\b/i)
  const month = (eng?.[1] || reverse?.[2] || '').slice(0,3).toLowerCase()
  const m = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(month)+1
  const parts = date?.slice(1,4) || (m && eng ? [eng[3], String(m), eng[2]] : m && reverse ? [reverse[3], String(m), reverse[1]] : [])
  return parts.length === 3 ? validDate(parts.map((part,i)=>i===0 ? part : part.padStart(2,'0')).join('-')) : ''
}

export function parseMeasurements(input: string, allowBare = true) {
  const text = input.normalize('NFKC')
  const facts: Fact[] = []
  const issues = new Set<string>()
  function add(fact: Fact) {
    if (!facts.some(f => f.key === fact.key && f.value === fact.value && f.standard === fact.standard)) facts.push(fact)
  }
  function dimension(key: typeof sizeKeys[number] | 'under' | 'height', raw: string, n: number, original: string, inferredUnit = false) {
    const value = rounding(n * (original === 'in' ? 2.54 : original === 'm' ? 100 : 1))
    if (value < (key === 'height' ? 100 : 35) || value > (key === 'height' ? 240 : 220)) { issues.add('out_of_range'); return }
    add({ key, value, raw, unit: original, ...(inferredUnit ? { inferredUnit } : {}) })
  }
  function bra(size: string, raw: string, context: string) {
    const match = /^((?:\d{2,3})?)([A-Z]{1,3})(\d{2,3})?$/i.exec(size.replace(/\s/g,''))
    if (!match || (match[1] && match[3])) return
    const letter = match[2].toUpperCase()
    const band = Number(match[1] || match[3]) || undefined
    if (!/^(?:AA|DD|DDD|FF|GG|HH|JJ|KK|[A-Z])$/.test(letter) || (band && (band < 24 || band > 150))) return
    let standard = standardOf(context)
    if (band && (standard === 'US' || standard === 'UK') && band > 58) standard = 'unknown'
    if (band && (standard === 'JP' || standard === 'EU' || standard === 'FR') && band < 60) standard = 'unknown'
    if (standard === 'unknown') issues.add('size_standard_unknown')
    add({ key: 'braLabel', value: size.replace(/\s/g,'').toUpperCase(), raw, standard, band, letter })
    if (standard === 'JP') add({ key: 'cup', value: letter + (band || ''), raw, standard, band, letter })
  }
  for (const [key, label] of Object.entries(fields) as [keyof typeof fields,string][]) {
    const re = new RegExp(`(${label})\\s*[:：=]?\\s*(?:(?:顯示為|显示为|約|约|為|为|達|达|是|about|stands at|is)\\s*)?(${amount})\\s*(${unit}${key==='height'?'|m\\b|米':''})?`,'giu')
    for (const match of text.matchAll(re)) {
      if (key === 'bust' && /(?:下|under[ -]?)$/i.test(text.slice(Math.max(0, match.index! - 7), match.index))) continue
      if (!match[3]) { issues.add('unit_unknown'); continue }
      dimension(key, match[0], Number(match[2]), match[3] === 'm' || match[3] === '米' ? 'm' : metric(match[3]))
    }
  }
  for (const height of text.matchAll(/(?:height|身高|身長)\s*[:：]?\s*(\d)\s*(?:['’′]|ft|feet)\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″]|in(?:ches)?\b)?/giu)) {
    if (+height[2] < 12) dimension('height',height[0],+height[1]*12 + +height[2],'in')
  }
  const threePatterns = [
    new RegExp(`\\bB\\s*[:=]?\\s*(${amount})\\s*[-/・, ]*W\\s*[:=]?\\s*(${amount})\\s*[-/・, ]*H\\s*[:=]?\\s*(${amount})\\s*(${unit})?`,'giu'),
    new RegExp(`(?<![\\d.])(${amount}(?:[A-Z]{1,3})?)(?:${sep})(${amount})(?:${sep})(${amount})(?!\\d|\\.\\d)\\s*[（(]?\\s*(${unit})?`,'giu'),
  ]
  for (const [i,re] of threePatterns.entries()) for (const match of text.matchAll(re)) {
    const before = text.slice(Math.max(0,match.index! - 35), match.index)
    const whole = allowBare && !before.trim() && !text.slice(match.index! + match[0].length).trim()
    if (i===1 && !bodyLabel.test(before) && !whole) continue
    if (match[4] && /["″]/.test(match[4]) && text[match.index! + match[0].length] === '=') continue
    const mixed = /[A-Z]$/i.test(match[1])
    const values = match.slice(1,4).map(Number)
    const test = mixed ? values.slice(1) : values
    const known = match[4] ? metric(match[4]) : ''
    const inferred = test.every(n => n >= 18 && n <= 58) ? 'in' : test.every(n => n >= 55 && n <= 220) ? 'cm' : ''
    const actual = known || inferred
    const raw = (before.match(bodyLabel)?.[0] || '') + match[0].trim()
    if (mixed) bra(match[1],raw,before)
    if (!actual) { issues.add('unit_unknown'); continue }
    for (const [index,key] of sizeKeys.entries()) {
      if (index === 0 && mixed) continue
      dimension(key, raw, values[index], actual, !known)
    }
  }
  const code = String.raw`(?:\d{2,3}\s*[A-Z]{1,3}|[A-Z]{1,3}\s*\d{2,3}|AA|[A-Z])`
  const labeled = new RegExp(`(?:\\b(?:bra size|cup size)\\b|胸罩尺[碼码]|[內内]衣尺[碼码]|日[規规](?:罩杯|尺[碼码])?|英[規规]|美[規规]|歐[規规]|法[規规]|罩杯|\\b(?:UK|US|EU|JP|FR|JIS)\\b)\\s*[:：=]?\\s*(${code})(?![A-Z0-9])`,'giu')
  for (const match of text.matchAll(labeled)) bra(match[1], match[0], match[0])
  for (const match of text.matchAll(/(?<![A-Z0-9])(AA|[A-Z])\s*(?:罩杯|\bCUP\b)/giu)) bra(match[1],match[0],'')
  for (const match of text.matchAll(/(?:胸部|胸圍|胸围|罩杯|內衣尺碼)(?:尺寸|尺碼)?\s*(?:從|从|由)\s*(\d{2,3}[A-Z]{1,3})\s*(?:躍升|跃升|升|增|縮|缩|降|換|换|變|变)?[到至為为]\s*(\d{2,3}[A-Z]{1,3})(?![A-Z0-9])/giu)) {
    bra(match[1],match[0],'')
    bra(match[2],match[0],'')
  }
  for (const match of text.matchAll(/\b(AA|[A-Z])\s*カップ/giu)) bra(match[1],match[0],'JP')
  const standalone = allowBare && text.trim().match(new RegExp(`^(${code})$`,'i'))
  if (standalone) bra(standalone[1],standalone[0],'')
  for (const match of text.matchAll(/(?:出生日期|出生年月日|生年月日|生日|出生|\bborn\b|birth\s*date|date of birth|birthday|생년월일|생일)[\s:：,，]*(?:on\s+)?[（(]?\s*(.{8,40})/giu)) {
    const value = parseBirth(match[1])
    if (value) add({ key: 'birth', value, raw: match[0].slice(0,60) })
  }
  return { facts, issues: [...issues] }
}
