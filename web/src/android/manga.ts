import { androidNative, nativePhotobook, readableHttps, type BrowserResult, type NativePosition } from './platform'
import { chapterLink } from '../manga/sources'
import type { Book } from '../manga/library'

export async function launchManga(book:Book,url?:string,restore=false) {
  if(!androidNative)return
  const original=readableHttps(book.originalUrl||book.url||url)
  const target=readableHttps(url||original)
  if(!original||!target)throw new Error('請使用公開 HTTPS 漫畫網址。')
  const knownChapter=book.chapters.find(chapter=>chapter.url&&chapterLink(chapter.url)===chapterLink(target))
  return nativePhotobook.openManga({work:book.id,original,url:target,restore,
    workTitle:book.sourceTitle||book.title,knownChapter:knownChapter?.title})
}
export async function androidMangaHistory(bookId:string):Promise<{latest?:NativePosition;diagnostic?:BrowserResult;history:NativePosition[]}> {
  if(!androidNative)return {history:[]}
  const value=await nativePhotobook.positions({work:bookId})
  return {latest:value.latestChapter||value.latest,history:value.history||[],diagnostic:value.diagnostic}
}
