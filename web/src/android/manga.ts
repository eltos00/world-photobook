import { nativePhotobook, readableHttps, runtimeEnvironment, type BrowserResult, type NativePosition } from './platform'
import { chapterLink } from '../manga/sources'
import type { Book } from '../manga/library'

export type { BrowserResult }
export async function launchManga(book:Book,url?:string,restore=false,pageSession=false,autoPages=false):Promise<BrowserResult|undefined> {
  const runtime=runtimeEnvironment()
  if(runtime.kind!=='android')return undefined
  if(!runtime.pluginAvailable)throw new Error('Android 原生外掛（Photobook）不可用，無法開啟原站閱讀，請更新或重新安裝 App。')
  const original=readableHttps(book.originalUrl||book.url||url)
  const target=readableHttps(url||original)
  if(!original||!target)throw new Error('請使用公開 HTTPS 漫畫網址。')
  return nativePhotobook.openManga({work:book.id,original,url:target,restore,pageSession,autoPages,autoCover:!pageSession&&!book.cover&&!book.coverUrl,
    chapterTitle:book.chapters.find(item=>chapterLink(item.url)===chapterLink(target))?.title})
}
export async function androidMangaHistory(bookId:string):Promise<{latest?:NativePosition;history:NativePosition[]}> {
  const runtime=runtimeEnvironment()
  if(runtime.kind!=='android'||!runtime.pluginAvailable)return {history:[]}
  const value=await nativePhotobook.positions({work:bookId})
  return {latest:value.latestChapter||value.latest,history:value.history||[]}
}
