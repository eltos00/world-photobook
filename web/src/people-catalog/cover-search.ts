import { freeCall } from '../api'
import { evidenceText } from '../image-analysis/person-evidence'
import { normalizeSearchImage } from '../photo-browsing/search-result'
import { indexedMatch } from './collection'
import type { CatalogCover } from './cover-types'
import { normalizeName, personNames, type Person } from './import'

const unsuitable=/偷拍|盜拍|paparazzi|creepshot|voyeur|多人|合照|團體照|遠景|全身照|截圖|浮水印|裸照|裸身|裸體|泳裝|比基尼|內衣|性感寫真|集合写真|水着|下着|group photo|full.body|watermark|screenshot|nude|lingerie|bikini|swimsuit/i
const portrait=/人物照|肖像|宣傳照|大頭照|頭像|上半身|人物專訪|プロフィール|宣材|ポートレート|バストアップ|portrait|headshot|studio photo/i
const official=/官方|經紀|出版社|公式|所属|事務所|official|agency|publisher/i
const reusableLicense=/^(?:CC0(?:\s+\d+(?:\.\d+)?)?|CC BY(?:-SA)?(?:\s+\d+(?:\.\d+)?)?|Public Domain(?: Mark)?)$/i
const quota=/daily.cap|quota|額度|rate.limit|too many|429/i
export class CoverQuotaError extends Error {}

export function coverQuery(person:Person,attempt:number) {
  const jp=person.region==='JP'
  const preferred=jp ? person.original || person.name : person.name
  const alias=person.locked ? person.aliases.find(name=>normalizeName(name)!==normalizeName(preferred)) : undefined
  const subject=(attempt ? alias || preferred : preferred).replace(/["\r\n]/g,' ').trim()
  const term=jp ? (attempt ? '宣材写真 ポートレート' : '公式プロフィール写真') : (attempt ? '肖像照 上半身' : '官方人物照')
  return {q:`"${subject}" ${term}`,lang:jp ? 'ja' : 'zh-hant',region:person.region.toLowerCase()}
}

function readImage(src:string,cors=false) {
  return new Promise<HTMLImageElement>((resolve,reject)=>{
    const image=new Image()
    if (cors) image.crossOrigin='anonymous'
    image.referrerPolicy='no-referrer'
    const timer=window.setTimeout(()=>finish(false),6500)
    function finish(ok:boolean) {
      clearTimeout(timer)
      image.onload=image.onerror=null
      if (ok) resolve(image)
      else reject(new Error('圖片無法載入'))
    }
    image.onload=()=>finish(true)
    image.onerror=()=>finish(false)
    image.src=src
  })
}
function thumbnails(image:HTMLImageElement) {
  const max=Math.min(image.naturalWidth,image.naturalHeight*.75)
  const sizes=[240,360,480].filter(width=>width<=max)
  return (sizes.length ? sizes : [Math.floor(max)]).map(width=>{
    const canvas=document.createElement('canvas')
    canvas.width=width
    canvas.height=Math.round(width*4/3)
    const context=canvas.getContext('2d')!
    const cropHeight=max*4/3
    context.drawImage(image,(image.naturalWidth-max)/2,(image.naturalHeight-cropHeight)*.25,max,cropHeight,0,0,width,canvas.height)
    return {url:canvas.toDataURL('image/webp',.84),width}
  })
}
export async function uploadedCover(personId:string,file:File):Promise<CatalogCover>{
  if (!/^image\/(jpeg|png|webp|avif|gif)$/.test(file.type) || file.size>15*1024*1024) throw new Error('請選擇 15 MB 以下的 JPG、PNG、WebP、AVIF 或 GIF')
  const object=URL.createObjectURL(file)
  try {
    const image=await readImage(object)
    if (Math.min(image.naturalWidth,image.naturalHeight)<100) throw new Error('封面短邊至少需 100px')
    const variants=thumbnails(image)
    const preview=variants[Math.min(1,variants.length-1)].url
    return {personId,coverPhotoId:'upload:'+crypto.randomUUID(),coverImageUrl:preview,coverThumbnail:preview,thumbnails:variants,
      coverSourceUrl:'',coverSourceTitle:'本機自訂封面',coverMatchStatus:'confirmed',coverUpdatedAt:new Date().toISOString(),coverLocked:true,coverMode:'manual'}
  } finally {URL.revokeObjectURL(object)}
}
export async function embedCoverThumbnails(cover:CatalogCover) {
  // 只在來源明示允許重製時建立本機衍生圖。
  if (!cover.image?.display || !reusableLicense.test(cover.license || '') ||
      !/^(?:commons\.wikimedia\.org|openverse\.org)$/i.test(cover.image.sourceDomain)) return cover
  try {
    const image=await readImage(cover.coverImageUrl,true)
    const variants=thumbnails(image)
    return {...cover,coverThumbnail:variants[Math.min(1,variants.length-1)].url,thumbnails:variants}
  } catch { return cover }
}
type CommonsFile={title:string;imageinfo?:{mime:string;url:string;thumburl:string;descriptionurl:string;width:number;height:number;
  extmetadata?:Record<string,{value:string}>}[]}
async function publicCommons(person:Person,attempt:number) {
  const preferred=(person.region==='JP' ? person.original || person.name : person.name).replace(/["\r\n]/g,' ').trim()
  const alternate=person.locked ? person.aliases.find(name=>normalizeName(name)!==normalizeName(preferred)) : undefined
  const subject=(attempt ? alternate || preferred : preferred).replace(/["\r\n]/g,' ').trim()
  const qualifier=attempt ? (person.region==='JP' ? ' 写真 OR portrait' : ' 肖像 OR portrait') : ''
  const params=new URLSearchParams({origin:'*',action:'query',format:'json',formatversion:'2',generator:'search',
    gsrnamespace:'6',gsrlimit:'12',gsrsearch:`"${subject}"${qualifier} filetype:bitmap`,prop:'imageinfo',
    iiprop:'url|size|mime|extmetadata',iiurlwidth:'500',iiextmetadatafilter:'LicenseShortName|Artist|ImageDescription|Restrictions'})
  const response=await fetch('https://commons.wikimedia.org/w/api.php?'+params,{signal:AbortSignal.timeout(10_000)})
  if (response.status===429 || response.status===503) throw new CoverQuotaError('Wikimedia Commons 請求受限，任務已暫停')
  if (!response.ok) throw new Error('Wikimedia Commons HTTP '+response.status)
  const data=await response.json()
  if (data.error) throw new Error('Wikimedia Commons '+String(data.error.code || '搜尋失敗'))
  const trim=(value:unknown)=>String(value || '').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()
  const pages=(data.query?.pages || []) as CommonsFile[]
  const items=pages.flatMap(page=>{
    const info=page.imageinfo?.[0]
    const meta=info?.extmetadata
    const license=trim(meta?.LicenseShortName?.value)
    if (!info || !/^image\/(jpeg|png|webp|avif)$/.test(info.mime) ||
      !reusableLicense.test(license) || trim(meta?.Restrictions?.value)) return []
    const title=trim(page.title).replace(/^File:/i,'').replace(/\.[a-z]+$/i,'')
    const desc=trim(meta?.ImageDescription?.value).slice(0,600)
    return [{title,description:desc,image_url:info.url,thumb_url:info.thumburl,page_url:info.descriptionurl,
      width:info.width,height:info.height,license,author:trim(meta?.Artist?.value).slice(0,200),engine:'commons',display:true}]
  })
  return {items,per_engine:{commons:{status:'ok'}},totals:{api_calls:1}}
}
export async function searchCover(person:Person,people:Person[],attempt:number,onEvaluate:()=>Promise<void>,provider:'union'|'commons'='union') {
  let response
  try {
    response=provider==='commons' ? await publicCommons(person,attempt) : await freeCall('union',{...coverQuery(person,attempt),mode:'union',theme:'custom',target:12,
      engines:['google_images','commons','brave_images'],brave_calls:1,exclude_seen:false})
  } catch(error){if (quota.test(String(error))) throw new CoverQuotaError(String(error));throw error}
  const reports=Object.values(response?.per_engine || {}) as {status?:string;note?:string;hint?:string}[]
  const rows=(Array.isArray(response?.items) ? response.items : []) as Record<string,unknown>[]
  const notices=reports.map(report=>[report.status,report.note,report.hint].filter(Boolean).join(' '))
  if (!rows.length && notices.some(notice=>quota.test(notice))) throw new CoverQuotaError('圖片搜尋服務額度已達上限，任務已暫停')
  if (!rows.length && reports.length && reports.every(report=>['not_configured','unavailable','failed','disabled','not_used','off_by_user'].includes(report.status || ''))) {
    throw new Error('目前沒有可用的圖片搜尋來源')
  }
  await onEvaluate()
  const names=personNames(person).map(normalizeName).filter(Boolean)
  const candidates=rows.flatMap(raw=>{
    if (raw.temp_display) return []
    const image=normalizeSearchImage(raw)
    if (!image) return []
    const source=[...evidenceText(raw),image.sourceTitle,image.description].join(' ')
    if (unsuitable.test(source) || !names.some(name=>normalizeName(source).includes(name))) return []
    const short=Math.min(image.width,image.height)
    if (short && short<200) return []
    const ratio=image.height && image.width ? image.width/image.height : 0
    if (ratio>2.05 || (ratio && ratio<.42)) return []
    const verified=indexedMatch(raw,person,people)
    const clearlyPortrait=portrait.test(source)
    const confirmed=verified && clearlyPortrait && image.display
    const cover:CatalogCover={personId:person.id,coverPhotoId:image.assetId,coverImageUrl:image.imageUrl,
      coverThumbnail:image.thumbnailUrl,coverSourceUrl:image.sourcePageUrl,coverSourceTitle:image.sourceTitle,
      coverMatchStatus:confirmed ? 'confirmed' : 'pending',coverUpdatedAt:new Date().toISOString(),coverLocked:false,coverMode:'auto',
      license:String(raw.license || raw.license_name || ''),author:String(raw.author || raw.artist || '').slice(0,200),image}
    const score=Number(confirmed)*100+Number(clearlyPortrait)*25+Number(official.test(source))*14+Number(short>=480)*12+Number(ratio>=.55 && ratio<=1.15)*9
    return [{cover,score}]
  }).sort((a,b)=>b.score-a.score)
  const unique=[...new Map(candidates.slice().reverse().map(item=>[item.cover.coverPhotoId,item])).values()].reverse()
  const usable=await Promise.all(unique.slice(0,5).map(async({cover})=>{
    try {
      const thumb=await readImage(cover.coverThumbnail)
      if (Math.min(thumb.naturalWidth,thumb.naturalHeight)<100) return undefined
      return cover
    } catch {return undefined}
  }))
  const valid=usable.filter((cover):cover is CatalogCover=>!!cover)
  const confirmed=valid.find(cover=>cover.coverMatchStatus==='confirmed')
  return {cover:confirmed ? await embedCoverThumbnails(confirmed) : undefined,candidates:valid.slice(0,3),
    reason:rows.length ? '來源文字、使用條件或圖片品質不足' : '圖片搜尋未回傳結果'}
}
