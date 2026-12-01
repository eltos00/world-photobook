import { buildPersona, getUser, pageInfo, type Field, type Vision } from '../persona'
import { ageFromBirth, fieldValue } from './profile-fields'
import { evidenceText, namesFromPhoto } from './person-evidence'
import { sourceUrl } from './sizes'

export const sizeKeys = ['height', 'bust', 'waist', 'hip', 'cup'] as const
export const publicFactKeys = ['age', ...sizeKeys] as const
const unknown: Field = { value: '—', src: 'none' }
const validCm = (value?: string) => /^\d+(\.\d+)?$/.test(value || '') && Number(value) > 0 && Number(value) <= 300
const dimensions = {
  height: /(?:身長|身高|height|신장)\s*[:：]?\s*(\d{3}(?:\.\d{1,2})?)\s*(?:cm|公分|厘米|センチ)/iu,
  bust: /(?:胸圍|胸围|バスト|bust|가슴둘레)\s*[:：]?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:cm|公分|厘米|センチ)/iu,
  waist: /(?:腰圍|腰围|ウエスト|waist|허리둘레)\s*[:：]?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:cm|公分|厘米|センチ)/iu,
  hip: /(?:臀圍|臀围|ヒップ|hips?|엉덩이둘레)\s*[:：]?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:cm|公分|厘米|センチ)/iu,
}

export function browsePersona(photo: Parameters<typeof buildPersona>[0], vision: Vision | null) {
  const persona = buildPersona(photo, vision, {}, { exactPhotoUser: true })
  const published = pageInfo(photo)
  const publicSource = photo?.source_kind === 'official' || photo?.official ? 'official' : 'page'
  const measured = getUser(photo)?.data
  const evidence = namesFromPhoto(photo || {})
  const singleSubject = evidence.candidates.length <= 1
  const sourceText = singleSubject && sourceUrl(photo?.page_url || '') && evidence.name
    ? evidenceText(photo).join(' ｜ ').normalize('NFKC') : ''
  const birth = sourceText && sourceText.match(/(?:出生日期|生年月日|birth date|date of birth|born|생년월일)\s*[:：]?\s*(\d{4})[-年./]\s*(\d{1,2})[-月./]\s*(\d{1,2})/iu)
  if (!singleSubject && persona.fields.age.src !== 'user') persona.fields.age = unknown
  if (birth) {
    const age = ageFromBirth([birth[1], birth[2].padStart(2, '0'), birth[3].padStart(2, '0')].join('-'))
    if (age != null && age <= 125) {
      persona.minor ||= age < 18
      if (persona.fields.age.src !== 'user') {
        persona.fields.age = { value: age + ' 歲', src: publicSource, note: '原始來源出生日期' }
      }
    }
  }
  const japaneseCup = /(?:日規|日本規格|JIS|カップ)/i.test([photo?.title, photo?.desc, photo?.description].join(' ')) ||
    /^(?:https?:\/\/)[^/]+\.jp(?:[/:?#]|$)/i.test(photo?.page_url || '')
  for (const key of sizeKeys) {
    const reported = singleSubject && (key !== 'cup' || japaneseCup)
      ? published[key] ?? (key === 'cup' ? '' : fieldValue(key, sourceText.match(dimensions[key])?.[1])) : undefined
    const raw = key === 'cup'
      ? /^(AA|[A-K]|K 以上)$/.test(measured?.cup || '') && measured?.cup
      : validCm(measured?.[key]) && measured?.[key]
    const unit = key === 'cup' ? '' : ' cm'
    persona.fields[key] = persona.minor ? unknown
      : raw ? { value: raw + unit, src: 'user', note: '手動修正' }
      : reported ? { value: String(reported) + unit, src: publicSource, note: key === 'cup' ? '原始來源標示，規格以原文為準' : undefined }
      : unknown
  }

  const available = [published.names.length > 0, ...publicFactKeys.map((key) => ['official', 'page'].includes(persona.fields[key].src))]
  const publicCount = available.filter(Boolean).length
  const sizeCount = sizeKeys.filter((key) => persona.fields[key].src !== 'none').length
  return {
    ...persona,
    publicStatus: publicCount === available.length ? '已取得' : publicCount ? '部分資料可用' : '未取得可用資料',
    sizeStatus: persona.minor ? '已隱藏' : sizeCount === sizeKeys.length ? '已取得' : sizeCount ? '部分資料可用' : '未知',
  }
}
