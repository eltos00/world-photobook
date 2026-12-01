import { fictionalName, nameLanguages, type NameLanguage } from './names'
import { bodyTypes, fictionalCup, fictionalTemplate } from './templates'

export const fictionFields = {
  name: '虛構姓名', age: '設定年齡', height: '設定身高', bust: '設定胸圍', waist: '設定腰圍',
  hip: '設定臀圍', under: '設定下胸圍',
}
export type FictionField = keyof typeof fictionFields
export type FictionProfile = ReturnType<typeof fictionalTemplate> & {
  seed: number; name: string; language: NameLanguage | ''; age: number; locks: FictionField[];
}
export function photoSeed(value: string) {
  let seed = 2166136261
  for (const c of value) seed = Math.imul(seed ^ c.codePointAt(0)!, 16777619)
  return seed >>> 0
}
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
export const fictionAgeRanges = { '20–29': [20, 29], '30–39': [30, 39], '40–49': [40, 49], '50–59': [50, 59], '60–69': [60, 69], '成人全範圍': [18, 71] } as const
export type FictionAgeRange = keyof typeof fictionAgeRanges
export function fictionalProfile(seed: number, language: NameLanguage | '', type?: number, range: FictionAgeRange = '20–29'): FictionProfile {
  const template = fictionalTemplate(photoSeed(`body:${seed}`), type ?? photoSeed(`type:${seed}`) % bodyTypes.length)
  const [min, max] = fictionAgeRanges[range]
  return { ...template, seed, language, name: fictionalName(language || 'zh', photoSeed(`name:${seed}`)), age: min + photoSeed(`age:${seed}`) % (max - min + 1), locks: [] }
}
export function upgradeFictionName(profile: FictionProfile): FictionProfile {
  if (profile.language || profile.locks.includes('name') || !/^角色 [0-9A-Z]{7}$/.test(profile.name)) return profile
  return { ...profile, name: fictionalName('zh', photoSeed('legacy:' + profile.name)) }
}
export function regenerate(current: FictionProfile, target: 'all' | 'name' | 'age' | 'body', language = current.language, type = current.type, range: FictionAgeRange = '20–29') {
  const next = fictionalProfile(randomSeed(), language, type, range)
  const output: FictionProfile = {
    ...current,
    ...(target === 'all' || target === 'body' ? {
      templateId: next.templateId, templateSeed: next.templateSeed, type: next.type,
      height: next.height, bust: next.bust, waist: next.waist, hip: next.hip, under: next.under,
    } : {}),
    ...(target === 'all' || target === 'name' ? { name: next.name, language: next.language } : {}),
    ...(target === 'all' || target === 'age' ? { age: next.age } : {}),
  }
  for (const field of current.locks) Object.assign(output, { [field]: current[field] })
  if (current.locks.includes('name')) output.language = current.language
  if (output.bust - output.under < 6.25) {
    if (!current.locks.includes('bust')) output.bust = output.under + 7
    else if (!current.locks.includes('under')) output.under = output.bust - 7
  }
  return { ...output, cup: fictionalCup(output.bust, output.under) }
}
export function isFictionProfile(value: unknown): value is FictionProfile {
  if (!value || typeof value !== 'object') return false
  const p = value as FictionProfile
  return typeof p.name === 'string' && !!p.name.trim() && p.name.length <= 80 &&
    Number.isInteger(p.seed) && Number.isInteger(p.type) && p.type >= 0 && p.type < bodyTypes.length &&
    (p.language === '' || Object.prototype.hasOwnProperty.call(nameLanguages, p.language)) && Array.isArray(p.locks) &&
    p.locks.every((field) => Object.prototype.hasOwnProperty.call(fictionFields, field)) &&
    Number.isInteger(p.age) && p.age >= 18 && p.age <= 125 &&
    ([p.height, p.bust, p.waist, p.hip, p.under].every((v) => Number.isFinite(v) && v >= 35 && v <= 300)) &&
    p.height >= 100 && p.cup === fictionalCup(p.bust, p.under) && !!p.cup
}
