type Asset={name?:string;browser_download_url?:string}
type Release={tag_name?:string;html_url?:string;body?:string;prerelease?:boolean;draft?:boolean;assets?:Asset[]}
const releases='https://github.com/eltos00/world-photobook/releases'
const parts=(version:string)=>version.split('.').map(Number)

export async function checkAndroidUpdate(current:string) {
  const response=await fetch('https://api.github.com/repos/eltos00/world-photobook/releases?per_page=25',
    {signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json'},credentials:'omit',cache:'no-store'})
  if(!response.ok)throw new Error('目前無法取得 Android 更新資訊')
  const entries:unknown=await response.json()
  if(!Array.isArray(entries))throw new Error('Android 更新回應格式錯誤')
  const release=entries.find((item:Release)=>!item?.draft&&!item?.prerelease&&/^android-v\d+\.\d+\.\d+$/.test(item?.tag_name||''))
  if(!release)return
  const version=release.tag_name.slice('android-v'.length)
  const target=parts(version), installed=parts(current)
  const position=target.findIndex((value,index)=>value!==installed[index])
  const tag=release.tag_name
  const apk=`world-photobook-${version}.apk`
  const expected=`${releases}/download/${tag}/${apk}`
  const downloadable=release.assets?.some((file:Asset)=>file.name===apk&&file.browser_download_url===expected)
  return {version,newer:position!==-1&&target[position]>installed[position],notes:String(release.body||'').slice(0,4000),
    page:`${releases}/tag/${tag}`,apk:downloadable?expected:undefined}
}
