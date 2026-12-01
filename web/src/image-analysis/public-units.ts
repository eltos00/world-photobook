export function publicBirth(text: string) {
  const value=text.normalize('NFKC').trim()
  const match=value.match(/^\+?(\d{4})\s*[-/.年년]\s*(\d{1,2})\s*[-/.月월]\s*(\d{1,2})(?=\D|$)/u)
  const english=value.match(/^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})(?=\D|$)/i)
  const month=english ? 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(english[1].slice(0,3).toLowerCase())+1 : 0
  const parts=match?match.slice(1,4):english&&month?[english[3],String(month),english[2]]:[]
  if (parts.length!==3 || Number(parts[0])<1900) return ''
  const iso=parts.map((part,index)=>index===0?part:part.padStart(2,'0')).join('-')
  const date=new Date(iso+'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().slice(0,10)===iso && +date<=Date.now()?iso:''
}
export function publicCm(text: string, minimum: number, maximum: number) {
  const value=text.replace(/″/g,'"').replace(/′/g,"'").normalize('NFKC').trim().replace(/(\d),(\d)/g,'$1.$2')
  const feet=value.match(/^(\d)\s*(?:['′]|ft|feet)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:["″]|in|inches))?/i)
  const metric=value.match(/^(\d{1,3}(?:\.\d+)?)\s*(cm\b|m\b|公分|厘米|センチ(?:メートル)?|mm\b|in(?:ches)?\b|["″])/iu)
  if (!feet && !metric) return undefined
  const unit=(metric?.[2]||'').toLowerCase()
  const n=feet ? (+feet[1]*12+Number(feet[2]||0))*2.54 :
    Number(metric?.[1])*(unit==='m'?100:unit==='mm'?.1:/^(?:in|["″])/.test(unit)?2.54:1)
  return n>=minimum && n<=maximum ? Math.round(n*10)/10 : undefined
}
