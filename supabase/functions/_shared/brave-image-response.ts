export const BRAVE_IMAGES_ENDPOINT='https://api.search.brave.com/res/v1/images/search'

export type BraveImageHit={
  page_url:string; image_url:string; thumb:string; title:string; desc:string; alt_text:string;
  article_title:string; site_name:string; width:number|null; height:number|null
}

const object=(value:unknown):Record<string,unknown>=>value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {}
const text=(value:unknown,limit:number)=>typeof value==='string' ? value.replace(/<[^>]+>/g,' ').trim().slice(0,limit) : ''
function url(value:unknown) {
  try {
    if (typeof value!=='string') return ''
    const valueUrl=new URL(value)
    return ['https:','http:'].includes(valueUrl.protocol) && !valueUrl.username && !valueUrl.password ? valueUrl.href : ''
  } catch {return ''}
}
const dim=(value:unknown)=>typeof value==='number' && Number.isSafeInteger(value) && value>0 ? value : null

export function parseBraveImages(payload:unknown) {
  const result=object(payload)
  if (!Array.isArray(result.results)) return null
  const items:BraveImageHit[]=[]
  for (const entry of result.results) {
    const row=object(entry), properties=object(row.properties)
    const page=url(row.url)
    const thumb=url(object(row.thumbnail).src)
    if (!page || !thumb || page===thumb) continue
    const original=url(properties.url)
    items.push({page_url:page,thumb,image_url:original===page ? '' : original,title:text(row.title,400),desc:text(row.description,500),
      alt_text:text(properties.alt || row.alt,300),article_title:text(row.page_title || object(row.source).title,400),
      site_name:text(object(row.meta_url).hostname || row.source,150),width:dim(properties.width),height:dim(properties.height)})
  }
  return {items,raw:result.results.length}
}
