export type PhotoKind = 'original' | 'high' | 'preview' | 'thumb' | 'ai'
export type PhotoTier = { url: string; kind: PhotoKind }

const restrictedHost = /(^|\.)(fbsbx\.com|fbcdn\.net|facebook\.com|fb\.com|cdninstagram\.com|instagram\.com|threads\.net|threads\.com|tiktokcdn\.com|tiktok\.com|tiktokcdn-us\.com)$/i
const url = (...values:unknown[]) => {
  for (const value of values) if (typeof value === 'string' && value) {
    try {
      const parsed = new URL(value,globalThis.location?.href || 'https://example.invalid/')
      if (/^(?:https?:|blob:)$/.test(parsed.protocol) && !parsed.username && !parsed.password) return parsed.href
    } catch { /* 資料中可能有無效網址 */ }
  }
  return ''
}
function allowedImage(value:string) {
  return !!value && !restrictedHost.test(new URL(value).hostname)
}
function commonsOriginal(value:string) {
  if (!value) return ''
  const parsed=new URL(value)
  if (parsed.protocol!=='https:' || parsed.hostname!=='upload.wikimedia.org') return ''
  const match=parsed.pathname.match(/^(\/wikipedia\/[a-z_-]+)\/thumb(\/[0-9a-f]\/[0-9a-f]{2}\/[^/]+)\/[^/]+$/i)
  return match ? parsed.origin + match[1] + match[2] : ''
}
const dim = (...values:unknown[]) => values.map(Number).find(value=>Number.isFinite(value) && value>0) || 0

/** 保留新舊格式的角色與授權。搜尋結果中的原站網址可以用於連結。 */
export function resolvePhotoSource(photo:Record<string,unknown>) {
  const localAi=url(photo.aiUrl)
  const thumbnailUrl=url(photo.thumbnailUrl,photo.thumb_url,photo.thumbnail,photo.thumb)
  const sourcePageUrl=url(photo.sourcePageUrl,photo.page_url,photo.source_url)
  const original=url(photo.originalUrl,photo.original_url,photo.image_url)
  const allowed=photo.age_review!=='pending' && photo.age_review!=='rejected' &&
    photo.display!==false && photo.display_allowed!==false && photo.display_allowed!==0 &&
    photo.access!=='source' && photo.access!=='thumbnail' &&
    (photo.display===true || photo.display_allowed===true || photo.display_allowed===1 || photo.access==='licensed')
  let previewUrl=allowed ? url(photo.previewUrl,photo.preview_url) : ''
  let highUrl=allowed ? url(photo.highResolutionUrl,photo.high_url,photo.large_url) : ''
  let originalUrl=allowed ? original : ''
  const provider=String(photo.engine || photo.provider || '')
  const fromThumbnail=commonsOriginal(thumbnailUrl)
  const fallbackOriginal=commonsOriginal(original) || (!original ? fromThumbnail : '')
  if (allowed && fromThumbnail && (!original || original===fromThumbnail || original===thumbnailUrl) && !highUrl) {
    const thumbnailPath=new URL(thumbnailUrl).pathname
    if (/\/\d+px-[^/]+$/.test(thumbnailPath)) highUrl=thumbnailUrl.replace(/\/\d+px-([^/?]+)(?:\?.*)?$/, '/1920px-$1')
  }
  if (allowed && fallbackOriginal) {
    if (originalUrl!==thumbnailUrl) highUrl ||=originalUrl
    originalUrl=fallbackOriginal
  }
  if (provider==='pixabay' && !photo.originalUrl && !photo.original_url) {
    highUrl ||=originalUrl
    originalUrl=''
  }
  if (provider==='unsplash' && !photo.originalUrl && !photo.original_url &&
      originalUrl && /[?&]w=2560(?:&|$)/.test(originalUrl)) {
    highUrl ||=originalUrl
    originalUrl=''
  }
  if (originalUrl===thumbnailUrl && !fallbackOriginal && !photo.originalUrl && !photo.original_url) originalUrl=''
  if (originalUrl && originalUrl===previewUrl) previewUrl=''
  const tiers:PhotoTier[]=[]
  const choices:PhotoTier[]=localAi.startsWith('blob:') ? [{url:localAi,kind:'ai'}] : [{url:originalUrl,kind:'original'},{url:highUrl,kind:'high'},{url:previewUrl,kind:'preview'},{url:thumbnailUrl,kind:'thumb'}]
  for (const candidate of choices) if (candidate.url!==sourcePageUrl && allowedImage(candidate.url) &&
      !(candidate.kind!=='thumb' && candidate.url===thumbnailUrl && !(candidate.kind==='original' && (photo.originalUrl || photo.original_url))) && !tiers.some(item=>item.url===candidate.url)) tiers.push(candidate)
  return {thumbnailUrl,previewUrl,originalUrl,sourcePageUrl,originLink:original!==thumbnailUrl && original!==sourcePageUrl ? original : '',
    imageWidth:dim(photo.imageWidth,photo.width),imageHeight:dim(photo.imageHeight,photo.height),tiers}
}

export function resolutionLabel(width:number,height:number) {
  const edge=Math.max(width,height)
  if (edge>=3840) return '4K'
  if (edge>=2048) return '2K'
  if (edge>=1080) return '1080+'
  return ''
}
