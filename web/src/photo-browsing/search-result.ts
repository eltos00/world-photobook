import { sourceUrl } from '../image-analysis/sizes'
import { resolvePhotoSource } from './photo-source'

const previewHost=/^(?:encrypted-tbn\d+\.gstatic\.com|(?:imgs|cdn)\.search\.brave\.com)$/i
const string=(value:unknown)=>typeof value==='string' ? value : ''
export function searchAssetKey(value:string) {
  if (!value) return ''
  const url=new URL(value)
  url.hash=''
  for (const key of [...url.searchParams.keys()]) if (/^(utm_.*|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key)
  url.searchParams.sort()
  return url.href
}

function fingerprint(text:string) {
  let hash=0xcbf29ce484222325n
  for (const letter of text) hash=BigInt.asUintN(64,(hash ^ BigInt(letter.codePointAt(0)!))*0x100000001b3n)
  return hash.toString(36)
}

/** 搜尋卡與檢視器共用資料。第三方來源只使用搜尋服務提供的縮圖。 */
export function normalizeSearchImage(raw:Record<string,unknown>) {
  const page=sourceUrl(string(raw.sourcePageUrl || raw.page_url || raw.source_url))
  const source=resolvePhotoSource({...raw,page_url:page})
  const full=source.tiers.find(tier=>tier.kind==='original' || tier.kind==='high' || tier.kind==='preview')
  const thumb=sourceUrl(source.tiers.find(tier=>tier.kind==='thumb')?.url || '')
  const allowed=raw.display!==false && raw.display_allowed!==false && raw.display_allowed!==0 && raw.access!=='source' && raw.access!=='thumbnail' &&
    (raw.display===true || raw.display_allowed===true || raw.display_allowed===1 || raw.access==='licensed')
  if (!page || raw.age_review==='pending' || raw.age_review==='rejected' || raw.person_minor===true || raw.age_status==='minor') return
  const canPreview=thumb && (allowed || previewHost.test(new URL(thumb).hostname)) && thumb!==page
  const main=allowed ? sourceUrl(full?.url || (canPreview ? thumb : '')) : ''
  if (!canPreview && !main) return
  const thumbnailUrl=canPreview ? thumb : main
  const imageUrl=main || thumbnailUrl
  const externalPhoto=sourceUrl(string(raw.image_url || raw.originalUrl))
  const key=searchAssetKey(externalPhoto && externalPhoto!==page ? externalPhoto : imageUrl)
  // 不保存僅供原站讀取的圖片網址。
  const assetId=fingerprint(key)
  const resultId=allowed ? key : 'preview:'+assetId
  return {resultId,assetId,imageUrl,thumbnailUrl,sourcePageUrl:page,sourceTitle:string(raw.sourceTitle || raw.title),
    sourceDomain:new URL(page).hostname,description:string(raw.description || raw.desc || raw.snippet),
    source_text:raw.source_text_type==='post' ? string(raw.source_text) : '',source_text_type:raw.source_text_type==='post' ? 'post' : undefined,
    article_summary:string(raw.article_summary || raw.article_excerpt),snippet:string(raw.snippet),
    width:source.imageWidth,height:source.imageHeight,searchEngine:string(raw.searchEngine || raw.engine || raw.provider),
    display:allowed,originalUrl:allowed ? source.originalUrl : '',previewUrl:allowed ? source.previewUrl : '',
    highResolutionUrl:allowed ? source.tiers.find(tier=>tier.kind==='high')?.url : undefined}
}
export type SearchImage=NonNullable<ReturnType<typeof normalizeSearchImage>>

export function searchViewerPhoto(image:SearchImage) {
  return { ...image, id:image.resultId, title:image.sourceTitle, image_url:image.display ? image.imageUrl : '', original_url:image.originalUrl,
    page_url:image.sourcePageUrl,thumb_url:image.thumbnailUrl,engine:image.searchEngine }
}
