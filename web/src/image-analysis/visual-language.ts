export const visualLabels = {
  hairStyle: '髮型', hairColor: '髮色', clothing: '服裝', fashion: '服裝風格',
  genre: '寫真類型', scene: '場景', silhouette: '可見輪廓', text: '圖片文字', watermark: '浮水印',
}
export type VisualKey = keyof typeof visualLabels
export function readVisualDescription(output: string) {
  const fields: Partial<Record<VisualKey, string>> = {}
  let source: unknown
  try { source = JSON.parse(output.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')) }
  catch { return fields }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return fields
  for (const key of Object.keys(visualLabels) as VisualKey[]) {
    const value = (source as Record<string, unknown>)[key]
    if (typeof value !== 'string') continue
    const cleaned = value.trim()
    if (!cleaned || cleaned.length > (key === 'text' || key === 'watermark' ? 100 : 60) ||
        /^(?:none|null|unknown|unclear|n\/?a|not visible|無法判斷|未知|無)[.。]?$/i.test(cleaned) ||
        /[<>\n\r]|\d\s*(?:歲|公分|cm\b|years? old)|三圍|罩杯|bust size|cup size/i.test(cleaned)) continue
    if (key === 'silhouette' && !/full|partial|upper|visible|crop|outline|profile|silhouette|輪廓|半身|全身/i.test(cleaned)) continue
    fields[key] = cleaned
  }
  return fields
}

/** SmolVLM2 短描述的服裝片語。只採用模型實際描述的可見服裝。 */
export function captionClothing(output: string) {
  const wearing = output.match(/\b(?:wearing|dressed in) (.{3,70}?)(?=[,.;]| (?:standing|sitting|holding|with|against|in front)\b|$)/i)?.[1]
  const first = output.replace(/^(?:outfit|clothing):\s*/i, '').split(/[,;.\n]/, 1)[0]
  const phrase = (wearing || first).trim()
  if (phrase.length > 70 || (!wearing && /\b(?:scene|person|image|shows|features)\b/i.test(phrase))) return ''
  if (!/\b(?:shirt|pants|jeans|dress|jacket|coat|top|skirt|suit|sweater|hoodie|blouse|tee|shorts|uniform|vest|clothing|outfit)\b/i.test(phrase) ||
      /\d|[<>\n\r]|size|body|underwear|top of|\b(?:head|hair|forehead|scalp)\b/i.test(phrase)) return ''
  return phrase
}
