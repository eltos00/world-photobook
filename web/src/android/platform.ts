import { Capacitor, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'
// build 時打包進來的 @capacitor/core 套件版本（非原生端即時回報值），供診斷辨識前端橋接版本。
import { version as capacitorCoreVersion } from '@capacitor/core/package.json'

export { capacitorCoreVersion }
export const androidNative=Capacitor.getPlatform()==='android'
export type RuntimeKind='android'|'pwa'|'web'
export type RuntimeEnvironment={kind:RuntimeKind;platform:string;isNativePlatform:boolean;pluginAvailable:boolean}
// 明確判定執行環境：Android APK（原生橋接）／已安裝 PWA（standalone）／一般網頁。
// pluginAvailable 只代表 Photobook 原生外掛已註冊，不代表平台本身。
export function runtimeEnvironment():RuntimeEnvironment {
  const platform=Capacitor.getPlatform()
  const isNativePlatform=Capacitor.isNativePlatform()
  const pluginAvailable=Capacitor.isPluginAvailable('Photobook')
  const standalone=typeof window!=='undefined'&&
    (window.matchMedia?.('(display-mode: standalone)').matches===true||
      (navigator as Navigator&{standalone?:boolean}).standalone===true)
  const kind:RuntimeKind=platform==='android'?'android':standalone?'pwa':'web'
  return {kind,platform,isNativePlatform,pluginAvailable}
}
export type NativePosition={
  workId:string;url:string;original?:string;title:string;chapter?:string;chapterNumber?:string
  page:number|null;scrollY:number;mode:'scroll'|'chapter-only';restore:string;at:number
}
export type MangaCaptureResult={
  diagnostic?:{attempts?:number;imageReads?:number;files?:number;startedAt?:number;endedAt?:number;first?:unknown;last?:unknown}
  batch?:string;number?:number;captured?:number
  pages?:{number:number;url:string;image:string}[]
  mode?:'pages'|'auto'|'chapters'|'cover'|'work';state:string;loaded?:string;page?:string;diagnosticUrl?:string
  title?:string;total?:number;ms?:number;excluded?:Record<string,number>
  links?:{url:string;title:string;suggested:boolean}[]
  covers?:{url:string;kind:'original'|'thumbnail'|'preview';license?:string;credit?:string}[]
}
export type BrowserResult={shelf:boolean;saved:boolean;load:string;restore:string;url?:string;
  navigationCount?:number;chapter?:string;chapterNumber?:string|number;identified?:boolean;
  saveResult?:string;restoreResult?:string;httpStatus?:number;title?:string;capture?:MangaCaptureResult}
// 原生公開目錄讀取結果：任何 HTTP 狀態都 resolve，body 僅 2xx 且 html/json 時提供；
// 失敗（invalid-url/timeout/network/too-large）以 reject 的 error.code 回報。
export type NativeCatalogResult={status:number;contentType:string;body?:string;bytes:number;ms:number;
  redirect:'none'|'blocked';redirectUrl?:string;finalUrl:string;transport:'android-native'}
export type NativeInfo={version:string;versionCode:number;android:string;webView?:string;commit:string;debug:boolean}
export type PhotobookNative={
  incomingImages(input:{action:'list'|'stage'|'clear';id?:string}):Promise<{id?:string;names?:string[];batch?:string}>
  chapterPart(input:{batch:string;page?:number;offset?:number;clear?:boolean}):Promise<{bytes:string;last:boolean}>
  openPhotoSite(input:{url:string}):Promise<void>
  openManga(input:{work:string;original:string;url:string;restore:boolean;autoCover?:boolean;pageSession?:boolean;autoPages?:boolean;chapterTitle?:string}):Promise<BrowserResult>
  fetchPublicCatalog(input:{url:string}):Promise<NativeCatalogResult>
  positions(input:{work:string}):Promise<{latest?:NativePosition;latestChapter?:NativePosition;history?:NativePosition[]}>
  immersive(input:{enabled:boolean}):Promise<void>
  mangaControls(input:{volumeKeys:boolean;wake:boolean}):Promise<void>
  info():Promise<NativeInfo>
  shareText(input:{text:string;title:string}):Promise<void>
  session(input:{key:string;action:'get'|'set'|'remove';value?:string}):Promise<{value?:string}>
  beginShare(input:{mime:string}):Promise<{id:string}>
  beginExport(input:{name:string;mime:string}):Promise<{id:string}>
  exportChunk(input:{id:string;data:string;last:boolean}):Promise<void>
  cancelExport(input:{id:string}):Promise<void>
}
export const nativePhotobook=registerPlugin<PhotobookNative>('Photobook')
// 原生目錄讀取封裝。呼叫前應先以 runtimeEnvironment().pluginAvailable 確認外掛可用，
// 不可用時不得默默退回瀏覽器 fetch（由呼叫端回報並改走原站閱讀模式）。
export function fetchNativeCatalog(url:string):Promise<NativeCatalogResult> {
  return nativePhotobook.fetchPublicCatalog({url})
}
// 安全取得原生資訊：非 Android、外掛不可用或呼叫失敗時回 undefined，不 throw。
export async function nativeInfo():Promise<NativeInfo|undefined> {
  const runtime=runtimeEnvironment()
  if(runtime.kind!=='android'||!runtime.pluginAvailable)return undefined
  try {return await nativePhotobook.info()} catch {return undefined}
}
export const nativeSessionStorage=androidNative?{
  async getItem(key:string){return (await nativePhotobook.session({key,action:'get'})).value??null},
  async setItem(key:string,value:string){await nativePhotobook.session({key,value,action:'set'})},
  async removeItem(key:string){await nativePhotobook.session({key,action:'remove'})},
}:undefined

export function listenAndroidBack(onBack:(canGoBack:boolean)=>void) {
  return androidNative?App.addListener('backButton',event=>onBack(event.canGoBack)):undefined
}
export function readableHttps(input:string|undefined) {
  if(!input)return ''
  try {
    const url=new URL(input)
    return url.protocol==='https:'&&!url.username&&!url.password?url.href:''
  } catch {return ''}
}
const exportChunkSize=240_000
export async function saveFile(blob:Blob,name:string){
  if(!androidNative) {
    const url=URL.createObjectURL(blob)
    const link=document.createElement('a')
    link.href=url;link.download=name;link.click()
    setTimeout(()=>URL.revokeObjectURL(url),2000)
    return
  }
  await transferFile(blob,nativePhotobook.beginExport({name,mime:blob.type}))
}
export function shareNativePhoto(blob:Blob) {
  return transferFile(blob,nativePhotobook.beginShare({mime:blob.type}))
}
async function transferFile(blob:Blob,start:Promise<{id:string}>) {
  const {id}=await start
  try {
    for(let offset=0;offset<blob.size||offset===0;offset+=exportChunkSize) {
      const end=Math.min(blob.size,offset+exportChunkSize)
      const bytes=new Uint8Array(await blob.slice(offset,end).arrayBuffer())
      let binary=''
      for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
      await nativePhotobook.exportChunk({id,data:btoa(binary),last:end===blob.size})
    }
  } catch(error) {
    await nativePhotobook.cancelExport({id}).catch(()=>undefined)
    throw error
  }
}
