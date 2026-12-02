export const measuredInches = (cm: number) => Math.round(cm / 2.54 * 10) / 10
export function centimetres(value: string) {
  const match = /^(\d+(?:\.\d+)?)\s*cm$/i.exec(value.trim())
  return match ? Number(match[1]) : null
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
