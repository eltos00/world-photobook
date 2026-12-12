import { androidNative, nativePhotobook, readableHttps, type NativePosition } from './platform'
import type { Book } from '../manga/library'

export async function launchManga(book:Book,url?:string,restore=false) {
  if(!androidNative)return
  const original=readableHttps(book.originalUrl||book.url||url)
  const target=readableHttps(url||original)
  if(!original||!target)throw new Error('請使用公開 HTTPS 漫畫網址。')
  return nativePhotobook.openManga({work:book.id,original,url:target,restore})
}
export async function androidMangaHistory(bookId:string):Promise<{latest?:NativePosition;history:NativePosition[]}> {
  if(!androidNative)return {history:[]}
  const value=await nativePhotobook.positions({work:bookId})
  return {latest:value.latest,history:value.history||[]}
}
