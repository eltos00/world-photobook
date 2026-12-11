import { resolvePhotoSource, type PhotoTier } from './photo-source'
import { searchAssetKey } from './search-result'

export type CommonsSource = { tiers: PhotoTier[]; count: 1 }
const files = new Map<string, CommonsSource>()
const license = /^(?:CC BY(?:-SA)?(?:\s|$)|CC0(?:\s|$)|Public domain$)/i
function mediaUrl(raw: unknown) {
  if (typeof raw !== 'string') return ''
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && url.hostname === 'upload.wikimedia.org' && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

// Commons 檔案頁有單一正式檔案，僅用 API 補充已獲准顯示的同一張照片。
export async function commonsSource(photo: Record<string, unknown>, signal: AbortSignal): Promise<CommonsSource | undefined> {
  if (photo.display !== true && photo.display_allowed !== true && photo.access !== 'licensed') return
  const source = resolvePhotoSource(photo)
  if (!source.sourcePageUrl || !source.tiers.length) return
  const page = new URL(source.sourcePageUrl)
  if (page.protocol !== 'https:' || page.hostname !== 'commons.wikimedia.org' || !page.pathname.startsWith('/wiki/File:')) return
  const title = decodeURIComponent(page.pathname.slice('/wiki/'.length))
  const known = files.get(title)
  if (known) return known
  const api = new URL('https://commons.wikimedia.org/w/api.php')
  api.search = new URLSearchParams({ origin: '*', action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo',
    iiprop: 'url|extmetadata', iiurlwidth: '1440', titles: title }).toString()
  const response = await fetch(api, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) return
  const info = (await response.json())?.query?.pages?.[0]?.imageinfo?.[0]
  const original = mediaUrl(info?.url), high = mediaUrl(info?.thumburl)
  const matched = original && source.tiers.find(tier => searchAssetKey(tier.url) === searchAssetKey(original))
  if (!matched || !license.test(info?.extmetadata?.LicenseShortName?.value || '')) return
  const tiers: PhotoTier[] = [{ kind: 'original', url: matched.url }]
  if (high && searchAssetKey(high) !== searchAssetKey(original)) tiers.push({ kind: 'high', url: high })
  const result: CommonsSource = { count: 1, tiers }
  if (files.size >= 100) files.delete(files.keys().next().value!)
  files.set(title, result)
  return result
}
