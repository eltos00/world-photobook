import { resolvePhotoSource } from './photo-source'
import { searchAssetKey } from './search-result'

type Photo = Record<string, unknown>
export type SourceCaption = { text: string; type: 'post' | 'summary' | 'title' }
export type SourceAlbum = { id: string; page: string; platform: string; indices: number[]; caption?: SourceCaption }

const value = (input: unknown) => typeof input === 'string' ? input.trim() : ''

export function sourceCaption(photo: Photo): SourceCaption | undefined {
  const post = value(photo.source_text_type === 'post' ? photo.source_text : '')
  if (post) return { text: post, type: 'post' }
  const summary = [photo.article_summary, photo.article_excerpt, photo.description, photo.snippet, photo.search_excerpt, photo.og_description, photo.desc].map(value).find(Boolean)
  if (summary) return { text: summary, type: 'summary' }
  const title = [photo.sourceTitle, photo.article_title, photo.title].map(value).find(Boolean)
  if (title) return { text: title, type: 'title' }
}

export function canonicalSource(page: string) {
  if (!page || !/^https?:\/\//.test(page)) return ''
  const url = new URL(searchAssetKey(page))
  url.hostname = url.hostname.replace(/^www\./, '')
  if (url.hostname === 'threads.net') url.hostname = 'threads.com'
  if (['threads.com', 'instagram.com'].includes(url.hostname)) {
    url.search = ''
    url.pathname = url.pathname.replace(/\/+$/, '')
  }
  return url.href
}

export function sourceAlbums(photos: Photo[]) {
  const list: SourceAlbum[] = []
  const byPhoto: SourceAlbum[] = []
  const groups = new Map<string, SourceAlbum>()
  const seen = new Map<SourceAlbum, Set<string>>()
  const priority = { post: 3, summary: 2, title: 1 }
  photos.forEach((photo, index) => {
    const page = canonicalSource(resolvePhotoSource(photo).sourcePageUrl)
    const id = page || 'photo:' + index
    const caption = sourceCaption(photo)
    let album = groups.get(id)
    if (!album) {
      album = { id, page, platform: page ? new URL(page).hostname : '', indices: [], caption }
      groups.set(id, album)
      list.push(album)
      seen.set(album, new Set())
    }
    if (caption && (!album.caption || priority[caption.type] > priority[album.caption.type])) album.caption = caption
    const identity = sourcePhotoId(photo)
    const unique = seen.get(album)!
    if (!identity || !unique.has(identity)) {
      unique.add(identity)
      album.indices.push(index)
    }
    byPhoto[index] = album
  })
  return { list, byPhoto }
}

export function sourcePhotoId(photo: Photo) {
  const tier = resolvePhotoSource(photo).tiers[0]
  return value(photo.assetId || photo.key || photo.id) || (tier ? searchAssetKey(tier.url) : '')
}

// 只保存搜尋來源目前位置的雜湊，圖片沿用既有搜尋歷史保存權限。
export function sourceDigest(value: string) {
  let hash = 0xcbf29ce484222325n
  for (const ch of value) hash = BigInt.asUintN(64, (hash ^ BigInt(ch.codePointAt(0)!)) * 0x100000001b3n)
  return hash.toString(36)
}
const positionKey = 'wp-source-album-positions-v1'
function positions(): Record<string, { photo: string; at: number }> {
  try { return JSON.parse(localStorage.getItem(positionKey) || '{}') || {} }
  catch { return {} }
}
export function restoreSourcePosition(album: SourceAlbum, indices: number[], photoAt: (index: number) => Photo, owner: string) {
  const last = positions()[sourceDigest(owner + ':' + album.id)]?.photo
  return indices.find(index => sourceDigest(sourcePhotoId(photoAt(index))) === last) ?? indices[0]
}
export function saveSourcePosition(album: SourceAlbum, photo: Photo, owner: string) {
  if (!album.page) return
  try {
    const previous = positions()
    previous[sourceDigest(owner + ':' + album.id)] = { photo: sourceDigest(sourcePhotoId(photo)), at: Date.now() }
    localStorage.setItem(positionKey, JSON.stringify(Object.fromEntries(Object.entries(previous).sort(([, a], [, b]) => b.at - a.at).slice(0, 200))))
  } catch { /* 私密模式或儲存空間不足時仍可瀏覽 */ }
}
