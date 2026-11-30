import { jpCup } from '../persona'

export const sizeLabels = { bust: '胸圍', under: '下胸圍', waist: '腰圍', hip: '臀圍' }
export type SizeKey = keyof typeof sizeLabels
export type Range = [number, number]
export type Measurements = Partial<Record<SizeKey, Range>>
interface BraRow { size: string; under: Range; difference: Range }
interface ClothingRow { size: string; bust: Range; waist: Range; hip: Range }
export interface BrandChart { brand: string; source: string; bra: BraRow[]; clothing: ClothingRow[] }

export function sourceUrl(value: string): string {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch { /* 無效網址 */ }
  return ''
}

export function parseChart(text: string): BrandChart {
  const error = '尺寸表格式不正確，請確認品牌、來源網址、尺碼與區間。'
  if (text.length > 100_000) throw new Error('尺寸表過大')
  const chart = JSON.parse(text) as BrandChart
  const interval = (v: unknown, minimum: number) => Array.isArray(v) && v.length === 2 &&
    v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= minimum && x <= 300) && v[0] <= v[1]
  if (!chart || typeof chart.brand !== 'string' || !chart.brand.trim() || chart.brand.length > 80 ||
      typeof chart.source !== 'string' || !sourceUrl(chart.source) || !Array.isArray(chart.bra) ||
      !Array.isArray(chart.clothing) || !chart.bra.length && !chart.clothing.length ||
      chart.bra.length + chart.clothing.length > 500 ||
      !chart.bra.every((row) => row && typeof row.size === 'string' && /^(AA|[A-Z]{1,3})\s*\d{2,3}$/.test(row.size) &&
        interval(row.under, 1) && interval(row.difference, 0)) ||
      !chart.clothing.every((row) => row && typeof row.size === 'string' && !!row.size.trim() && row.size.length <= 40 &&
        interval(row.bust, 1) && interval(row.waist, 1) && interval(row.hip, 1))) throw new Error(error)
  return { ...chart, brand: chart.brand.trim(), source: sourceUrl(chart.source) }
}

export function evaluateSizes(values: Measurements, chart: BrandChart | null) {
  const { bust, under, waist, hip } = values
  const contains = (target: Range, input: Range) => target[0] <= input[0] && input[1] <= target[1]
  const difference: Range | null = bust && under && bust[0] >= under[1] ? [bust[0] - under[1], bust[1] - under[0]] : null
  const cups = difference?.map((d) => jpCup(d + 100, 100))
  return {
    cup: cups?.[0] && cups[0] === cups[1] ? cups[0] : '',
    bra: chart && under && difference ? [...new Set(chart.bra.filter((row) =>
      contains(row.under, under) && contains(row.difference, difference) &&
      // 估算跨過相鄰尺碼時略過單一推薦。
      !chart.bra.some((other) => other.size !== row.size &&
        other.under[0] <= under[1] && under[0] <= other.under[1] &&
        other.difference[0] <= difference[1] && difference[0] <= other.difference[1])
    ).map((row) => row.size))] : [],
    clothing: chart && bust && waist && hip ? [...new Set(chart.clothing.filter((row) =>
      contains(row.bust, bust) && contains(row.waist, waist) && contains(row.hip, hip)).map((row) => row.size))] : [],
  }
}
