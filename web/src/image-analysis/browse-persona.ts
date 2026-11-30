import { buildPersona, getUser, jpCup, pageInfo, type Field, type Vision } from '../persona'

export const sizeKeys = ['height', 'bust', 'waist', 'hip', 'cup'] as const
const unknown: Field = { value: '—', src: 'none' }
const validCm = (value?: string) => /^\d+(\.\d+)?$/.test(value || '') && Number(value) > 0 && Number(value) <= 300

export function browsePersona(photo: Parameters<typeof buildPersona>[0], vision: Vision | null) {
  const persona = buildPersona(photo, vision)
  const published = pageInfo(photo)
  const publicSource = photo?.source_kind === 'official' || photo?.official ? 'official' : 'page'
  const measured = getUser(photo)?.data
  const japaneseCup = /(?:日規|日本規格|JIS|カップ)/i.test([photo?.title, photo?.desc, photo?.description].join(' ')) ||
    /^(?:https?:\/\/)[^/]+\.jp(?:[/:?#]|$)/i.test(photo?.page_url || '')
  for (const key of sizeKeys) {
    const reported = published.names.length <= 1 && (key !== 'cup' || japaneseCup) ? published[key] : undefined
    const raw = key === 'cup'
      ? validCm(measured?.bust) && validCm(measured?.under) && jpCup(Number(measured?.bust), Number(measured?.under))
      : validCm(measured?.[key]) && measured?.[key]
    const unit = key === 'cup' ? '' : ' cm'
    persona.fields[key] = persona.minor ? unknown
      : reported ? { value: String(reported) + unit, src: publicSource, note: key === 'cup' ? '原始來源標示，規格以原文為準' : undefined }
      : measured?.consent && raw ? { value: raw + unit, src: 'user', note: key === 'cup' ? '以本人同意的皮尺資料換算' : '本人同意的皮尺實測' }
      : unknown
  }

  const available = [published.names.length > 0, published.age != null, !!published.clothing, !!published.style, ...sizeKeys.map((key) => published[key] != null)]
  const publicCount = available.filter(Boolean).length
  const sizeCount = sizeKeys.filter((key) => persona.fields[key].src !== 'none').length
  return {
    ...persona,
    publicStatus: publicCount === available.length ? '已取得' : publicCount ? '部分資料可用' : '未取得可用資料',
    sizeStatus: persona.minor ? '已隱藏' : sizeCount === sizeKeys.length ? '已取得' : sizeCount ? '部分資料可用' : '未知',
  }
}
