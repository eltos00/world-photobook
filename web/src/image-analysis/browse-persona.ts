import { buildPersona, getUser, pageInfo, type Field, type Vision } from '../persona'

// V6：資料優先序＝手動修正 ＞ 公開資料（原始網頁明示）＞ 未知。AI 不產生任何圍度、罩杯或身高數字。
export const sizeKeys = ['height', 'bust', 'waist', 'hip', 'cup'] as const
const unknown: Field = { value: '—', src: 'none' }
const validCm = (value?: string) => /^\d+(\.\d+)?$/.test(value || '') && Number(value) > 0 && Number(value) <= 300

export function browsePersona(photo: Parameters<typeof buildPersona>[0], vision: Vision | null) {
  const persona = buildPersona(photo, vision)
  const published = pageInfo(photo)
  const publicSource = photo?.source_kind === 'official' || photo?.official ? 'official' : 'page'
  const edited = getUser(photo)?.data
  const japaneseCup = /(?:日規|日本規格|JIS|カップ)/i.test([photo?.title, photo?.desc, photo?.description].join(' ')) ||
    /^(?:https?:\/\/)[^/]+\.jp(?:[/:?#]|$)/i.test(photo?.page_url || '')
  for (const key of sizeKeys) {
    const reported = published.names.length <= 1 && (key !== 'cup' || japaneseCup) ? published[key] : undefined
    const mine = key === 'cup' ? (/^(AA|[A-K]|K 以上)$/.test(edited?.cup || '') ? edited!.cup : '') : validCm(edited?.[key]) ? edited![key] : ''
    const unit = key === 'cup' ? '' : ' cm'
    persona.fields[key] = persona.minor ? unknown
      : mine ? { value: mine + unit, src: 'user', note: '手動修正' }
      : reported ? { value: String(reported) + unit, src: publicSource, note: key === 'cup' ? '原始來源標示，規格以原文為準' : '原始網頁明示' }
      : unknown
  }
  const sizeCount = sizeKeys.filter((key) => persona.fields[key].src !== 'none').length
  return { ...persona, sizeStatus: persona.minor ? '已隱藏' : sizeCount === sizeKeys.length ? '已取得' : sizeCount ? '部分資料' : '沒有公開資料' }
}
