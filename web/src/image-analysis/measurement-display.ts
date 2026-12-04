export const measuredInches = (cm: number) => Math.round(cm / 2.54 * 10) / 10
export function centimetres(value: string) {
  const match = /^(\d+(?:\.\d+)?)\s*cm$/i.exec(value.trim())
  return match ? Number(match[1]) : null
}

export function listedBraSize(value: unknown) {
  const label = typeof value==='string' ? value.toUpperCase().replace(/\s+/g,'') : ''
  const parts = /^(\d{2,3})?([A-Z]{1,3})(\d{2,3})?$/.exec(label)
  if (!parts || (parts[1] && parts[3]) || !/^(?:AA|DD|DDD|FF|GG|HH|JJ|KK|[A-Z])$/.test(parts[2])) return
  return {letter:parts[2],size:parts[1] || parts[3] ? label : ''}
}

export const wacoalSizeSource = 'https://wacoal.com.sg/pages/bra-size-chart'
// Wacoal Singapore 公開尺寸表。只在表列區間內顯示其英式標法。
const bandRanges = [[68,72,32],[73,77,34],[78,82,36],[83,87,38],[88,92,40],[93,97,42],[98,107,44]] as const
const cupRanges = [[9,11,'A'],[11.5,13.5,'B'],[14,16,'C'],[16.5,18.5,'D'],[19,21,'E'],[21.5,23.5,'F']] as const
export function fictionalBrandSize(bust: number, under: number) {
  const band = bandRanges.find(([min,max])=>under>=min&&under<=max)?.[2]
  const delta = Math.round((bust-under)*100)/100
  const cup = cupRanges.find(([min,max])=>delta>=min&&delta<=max)?.[2]
  return band && cup ? band + cup : ''
}
