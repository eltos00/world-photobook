import { normalizeSearchImage, searchViewerPhoto } from './search-result'
import { sourceCaption, type SourceCaption } from './source-album'

type GalleryPhoto = ReturnType<typeof searchViewerPhoto> & { license: string; author: string }
export type PublicSourceGallery = { photos: GalleryPhoto[]; complete: boolean; caption?: SourceCaption }
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const string = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value ? [value] : []
const typeIs = (node: Record<string, unknown>, type: string) => list(node['@type']).some(value => value === type || value === 'https://schema.org/' + type)
const denied = (node: Record<string, unknown>) => [node.isAccessibleForFree, node.isFamilyFriendly].some(value => value === false || value === 'false')
const openLicense = /^https:\/\/creativecommons\.org\/(?:licenses\/(?:by|by-sa)\/\d\.\d|publicdomain\/(?:zero|mark)\/1\.0)\/?$/i

function photoFromEntry(entry: Record<string, unknown>, page: URL): GalleryPhoto | undefined {
  if (!typeIs(entry, 'ImageObject') || denied(entry)) return
  const license = string(entry.license)
  if (!openLicense.test(license) || !string(entry.contentUrl)) return
  const title = string(entry.name || entry.caption)
  if (/\b(?:advertisement|logo|icon|banner)\b|網站標誌|廣告/i.test(title)) return
  try {
    const original = new URL(string(entry.contentUrl), page)
    if (original.origin !== page.origin) return
    const preview = new URL(string(entry.thumbnailUrl) || original.href, page)
    if (preview.origin !== page.origin) return
    const author = isRecord(entry.creator) ? string(entry.creator.name) : string(entry.creator || entry.creditText)
    if (/\/licenses\//.test(license) && !author) return
    const image = normalizeSearchImage({ originalUrl: original.href, thumbnailUrl: preview.href,
      page_url: page.href, display: true, title, description: string(entry.caption), width: entry.width, height: entry.height })
    if (image) return { ...searchViewerPhoto(image), license, author }
  } catch { /* 忽略不合法的結構化圖片網址 */ }
}

export function supportsPublicGallery(page: string) {
  if (!page) return false
  const url = new URL(page)
  return url.protocol === 'https:' && !url.port && /\.[a-z]{2,}$/i.test(url.hostname) &&
    !/(^|\.)(?:instagram\.com|threads\.(?:net|com)|facebook\.com|tiktok\.com|fbsbx\.com|fbcdn\.net|cdninstagram\.com|tiktokcdn(?:-us)?\.com|fb\.com)$/i.test(url.hostname)
}

export async function getPublicSourceGallery(page: string, signal: AbortSignal): Promise<PublicSourceGallery | undefined> {
  if (!supportsPublicGallery(page)) return
  const response = await fetch(page, { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/html') ||
      /nosnippet|noarchive/i.test(response.headers.get('x-robots-tag') || '')) {
    await response.body?.cancel()
    return
  }
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let html = '', length = 0
  try {
    while (length <= 320_000) {
      const part = await reader.read()
      if (part.done) break
      length += part.value.byteLength
      if (length > 320_000) return
      html += decoder.decode(part.value, { stream: true })
    }
    html += decoder.decode()
  } finally { await reader.cancel().catch(() => undefined) }

  const documentFragment = document.createElement('template')
  documentFragment.innerHTML = html
  const content = documentFragment.content
  if (/nosnippet|noarchive/i.test(content.querySelector('meta[name=robots]')?.getAttribute('content') || '') ||
      /cf-challenge|paywall-overlay|登入後即可閱讀|subscribe to continue reading/i.test(html)) return
  const nodes = [...content.querySelectorAll('script[type="application/ld+json"]')].slice(0, 16).flatMap(script => {
    try {
      return list(JSON.parse(script.textContent || '')).flatMap(node => isRecord(node) ? [node, ...list(node['@graph']).filter(isRecord)] : [])
    } catch { return [] }
  })
  if (nodes.some(denied)) return
  const source = new URL(page)
  const gallery = nodes.find(node => typeIs(node, 'ImageGallery'))
  const entries = list(gallery?.image)
  const photos: GalleryPhoto[] = []
  if (entries.length <= 96) for (const item of entries) {
    const entry = isRecord(item) && Object.keys(item).length > 1 ? item : nodes.find(node => node['@id'] === (isRecord(item) ? item['@id'] : item))
    const photo = entry && photoFromEntry(entry, source)
    if (photo && !photos.some(known => known.assetId === photo.assetId)) photos.push(photo)
  }
  const post = nodes.find(node => typeIs(node, 'SocialMediaPosting'))
  const caption = sourceCaption({ source_text_type: post ? 'post' : undefined,
    source_text: string(post?.articleBody || post?.text).slice(0, 4000),
    article_summary: string(content.querySelector('meta[property="og:description"], meta[name=description]')?.getAttribute('content')).slice(0, 1000) })
  if (!photos.length && !caption) return
  const declared = Number(gallery?.numberOfItems)
  return { photos, caption, complete: Number.isSafeInteger(declared) && declared > 0 && declared === photos.length && photos.length === entries.length }
}

const storageKey = 'wp-public-source-galleries-v1'
type GalleryCache = Record<string, { at: number; gallery: PublicSourceGallery }>
function cachedEntries(): GalleryCache {
  try { return JSON.parse(localStorage.getItem(storageKey) || '{}') || {} }
  catch { return {} }
}
export function cachedPublicGallery(key: string) {
  const entry = cachedEntries()[key]
  if (entry && Date.now() - entry.at < 7 * 86_400_000 && Array.isArray(entry.gallery?.photos)) return entry.gallery
}
export function cachePublicGallery(key: string, gallery: PublicSourceGallery) {
  if (!gallery.photos.length) return
  try {
    const entries = cachedEntries()
    entries[key] = { gallery, at: Date.now() }
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(
      Object.entries(entries).sort(([, a], [, b]) => b.at - a.at).slice(0, 12))))
  } catch { /* 快取空間不足時仍可瀏覽目前相簿 */ }
}
