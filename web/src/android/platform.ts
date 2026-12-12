import { Capacitor, registerPlugin } from '@capacitor/core'
import { version as capacitorVersion } from '@capacitor/core/package.json'
import { App } from '@capacitor/app'

export const androidNative=Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android'
export const photobookRegistered=()=>androidNative&&Capacitor.isPluginAvailable('Photobook')
export type NativePosition={
  workId:string;url:string;original?:string;title:string;chapter?:string;chapterNumber?:string
  confirmedChapter?:boolean;page:null;scrollY:number;mode:'scroll'|'chapter-only';restore:string;at:number
}
export type BrowserResult={shelf:boolean;saved:boolean;load:string;restore:string;url?:string;diagnosticSaved?:boolean;events?:{event:string;at:number;ms:number;url?:string;result?:string}[]}
type NativeCatalogReply={http:number|null;attempted:boolean;redirect:string;body?:string;type?:string;code?:string}
type PhotobookNative={
  openManga(input:{work:string;original:string;url:string;restore:boolean;workTitle?:string;knownChapter?:string}):Promise<BrowserResult>
  positions(input:{work:string}):Promise<{latest?:NativePosition;latestChapter?:NativePosition;diagnostic?:BrowserResult;history?:NativePosition[]}>
  requestMangaCatalog(input:{url:string}):Promise<NativeCatalogReply>
  immersive(input:{enabled:boolean}):Promise<void>
  mangaControls(input:{volumeKeys:boolean;wake:boolean}):Promise<void>
  info():Promise<{version:string;versionCode:number;android:string;webView?:string;commit:string;debug:boolean;mangaCatalog?:boolean}>
  shareText(input:{text:string;title:string}):Promise<void>
  session(input:{key:string;action:'get'|'set'|'remove';value?:string}):Promise<{value?:string}>
  beginShare(input:{mime:string}):Promise<{id:string}>
  beginExport(input:{name:string;mime:string}):Promise<{id:string}>
  exportChunk(input:{id:string;data:string;last:boolean}):Promise<void>
  cancelExport(input:{id:string}):Promise<void>
}
export function mangaRuntime() {
  const registered=photobookRegistered()
  const base={runtime:androidNative?'android':'web',registered,capacitor:capacitorVersion}
  return registered
    ? nativePhotobook.info().then(info=>({...base,probe:'resolved',...info}),()=>({...base,probe:'rejected'}))
    : Promise.resolve({...base,probe:'not-called'})
}
export const nativePhotobook=registerPlugin<PhotobookNative>('Photobook')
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
