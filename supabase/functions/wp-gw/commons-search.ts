import { bad } from './filters.ts'

const CANDID = /偷拍|盜拍|非自願|paparazzi|creepshot|hidden camera|voyeur|candid stranger/i
const ALLOW = /^(?:cc0(?:\s|$)|cc[- ]by(?:[- ]sa)?\s+\d|public domain$)/i
const text = (value: unknown) => String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g,' ').trim()
export async function commonsSearch(body: Record<string,unknown>) {
  const q=String(body.q || '').trim().slice(0,160)
  if (!q) throw new Error('缺少搜尋關鍵字')
  const cursor=Number(body.cursor)||0
  if (!Number.isSafeInteger(cursor) || cursor<0 || cursor>10000) throw new Error('分頁位置不正確')
  const params=new URLSearchParams({ action:'query', format:'json', generator:'search', gsrnamespace:'6', gsrlimit:'30',
    gsroffset:String(cursor), gsrsearch:q, prop:'imageinfo', iiprop:'url|size|mime|extmetadata', iiurlwidth:'450',
    iiextmetadatafilter:'LicenseShortName|Artist|ImageDescription|Restrictions' })
  const response=await fetch('https://commons.wikimedia.org/w/api.php?'+params,{
    headers:{ 'User-Agent':'WorldPhotobook/8.0 (https://eltos00.github.io/world-photobook/)' },
    signal:AbortSignal.timeout(10000),
  })
  if (!response.ok) return { ok:false, raw:0, items:[], api_calls:1, error:'Commons HTTP '+response.status }
  const answer=await response.json()
  if (answer.error) return { ok:false, raw:0, items:[], api_calls:1, error:String(answer.error.info||'Commons 搜尋錯誤').slice(0,140) }
  const pages=Object.values(answer.query?.pages || {}) as any[]
  const hidden:Record<string,number>={}
  const items=[]
  for (const page of pages) {
    const info=page.imageinfo?.[0], meta=info?.extmetadata
    const title=text(page.title).replace(/^File:/i,'')
    const description=text(meta?.ImageDescription?.value).slice(0,500)
    const license=text(meta?.LicenseShortName?.value)
    const signal=title+' '+description
    const why=bad(signal) || (CANDID.test(signal) ? '非自願影像線索' : '') ||
      (!info?.mime?.startsWith('image/') || !info.thumburl || !info.url || !info.descriptionurl ? '無可顯示圖片' : '') ||
      (!ALLOW.test(license)||text(meta?.Restrictions?.value) ? '未確認可索引的授權' : '')
    if (why) { hidden[why]=(hidden[why]||0)+1; continue }
    items.push({ image_url:info.url,thumb:info.thumburl,page_url:info.descriptionurl,title,desc:description,
      width:info.width,height:info.height,license,author:text(meta?.Artist?.value).slice(0,160) })
  }
  return { ok:true, provider:'commons',raw:pages.length,items,hidden,api_calls:1,next_cursor:answer.continue?.gsroffset }
}
