import { searchEngine } from '../api'
import { evidenceText } from '../image-analysis/person-evidence'
import { normalizeSearchImage } from '../photo-browsing/search-result'
import { indexedMatch } from './collection'
import type { CatalogCover, CoverDiagnostic, CoverFailure } from './cover-types'
import type { Photo } from './store'
import { normalizeName, personNames, type Person } from './import'

const unsuitable=/偷拍|盜拍|paparazzi|creepshot|voyeur|多人|合照|團體照|遠景|全身照|截圖|浮水印|裸照|裸身|裸體|泳裝|比基尼|內衣|性感寫真|集合写真|水着|下着|group photo|full.body|同框|團體合影|全家福|集合写真|two.shot|group portrait|watermark|screenshot|nude|lingerie|bikini|swimsuit/i
const portrait=/人物照|肖像|宣傳照|大頭照|頭像|上半身|人物專訪|プロフィール|宣材|ポートレート|バストアップ|portrait|headshot|studio photo/i
const official=/官方|經紀|出版社|公式|所属|事務所|official|agency|publisher/i
const reusableLicense=/^(?:CC0(?:\s+\d+(?:\.\d+)?)?|CC BY(?:-SA)?(?:\s+\d+(?:\.\d+)?)?|Public Domain(?: Mark)?)$/i
const quota=/daily.cap|monthly.cap|quota|額度|rate.limit|請求太頻繁|請求過多|too many|429/i
export class CoverQuotaError extends Error {
  constructor(message:string,readonly retryAt=Date.now()+60_000){super(message)}
}
export function retryAt(header:string|null|undefined){
  if (!header) return Date.now()+60_000
  const seconds=Number(header)
  return Number.isFinite(seconds) ? Date.now()+Math.max(1,seconds)*1000 : Math.max(Date.now()+1000,Date.parse(header) || Date.now()+60_000)
}

function coverQuery(person:Person) {
  const jp=person.region==='JP'
  const subject=preferredName(person).replace(/["\r\n]/g,' ').trim()
  return {q:`"${subject}" ${jp ? 'プロフィール' : '人物照'}`,lang:jp ? 'ja' : 'zh-hant',region:person.region.toLowerCase()}
}

function nameInSource(line:string,name:string) {
  if (!name) return false
  const source=line.normalize('NFKC').toLowerCase()
  const subject=name.trim().normalize('NFKC').toLowerCase()
  if (!source.includes(subject)) return false
  const escaped=subject.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  if (/^[a-z]/.test(subject)) return new RegExp('(?:^|[^a-z])'+escaped+'(?:$|[^a-z])','i').test(source)
  if (/^\p{Script=Han}{2}$/u.test(subject)) {
    // 避免把短姓名套到較長的同名前綴，例如「李雪」與「李雪琴」。
    return new RegExp(escaped+'(?=$|[^\\p{L}\\p{M}]|照片|肖像|專訪|檔案|演員|歌手|出席|分享|談|受訪|亮相)','u').test(source)
  }
  return true
}
const braveThumbnail=(src:string)=>/^https:\/\/(?:imgs|cdn)\.search\.brave\.com\//i.test(src)
function readImage(src:string,cors=false,signal?:AbortSignal) {
  return new Promise<HTMLImageElement>((resolve,reject)=>{
    const image=new Image()
    if (cors) image.crossOrigin='anonymous'
    image.referrerPolicy='no-referrer'
    const cancel=()=>finish(signal?.reason || new Error('已停止'))
    const timer=window.setTimeout(()=>finish(new Error('圖片載入逾時（5 秒）')),5000)
    function finish(error?:unknown) {
      clearTimeout(timer)
      image.onload=image.onerror=null
      signal?.removeEventListener('abort',cancel)
      if (error) {image.removeAttribute('src');reject(error)}
      else resolve(image)
    }
    if (signal?.aborted) {cancel();return}
    signal?.addEventListener('abort',cancel,{once:true})
    image.onload=()=>void image.decode().then(()=>finish(),()=>finish(new Error('圖片無法解碼')))
    image.onerror=()=>finish(new Error('圖片無法載入'))
    image.src=src
  })
}
function thumbnails(image:HTMLImageElement, maximum?:number) {
  const max=Math.min(image.naturalWidth,image.naturalHeight*.75)
  const sizes=[240,360,480].filter(width=>width<=max && (!maximum || width===maximum))
  return (sizes.length ? sizes : [Math.floor(Math.min(max,maximum || max))]).map(width=>{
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
type CommonsFile={title:string;imageinfo?:{mime:string;url:string;thumburl?:string;descriptionurl:string;width:number;height:number;
  extmetadata?:Record<string,{value:string}>}[]}
type WikiPage={title:string;missing?:boolean;pageimage?:string;fullurl?:string;pageprops?:{disambiguation?:string};categories?:{title:string}[]}
type Row=Record<string,unknown>
type Gate=<T>(source:'wikimedia'|'gateway',signal:AbortSignal,work:()=>Promise<T>)=>Promise<T>
const plain=(value:unknown)=>String(value || '').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()
function commonsRow(page:CommonsFile):Row|undefined {
  const info=page.imageinfo?.[0]
  const meta=info?.extmetadata
  const license=plain(meta?.LicenseShortName?.value)
  if (!info || !/^image\/(jpeg|png|webp|avif)$/.test(info.mime) ||
    !reusableLicense.test(license) || plain(meta?.Restrictions?.value)) return
  return {title:plain(page.title).replace(/^File:/i,'').replace(/\.[a-z]+$/i,''),
    description:plain(meta?.ImageDescription?.value).slice(0,500),image_url:info.url,thumb_url:info.thumburl || info.url,
    page_url:info.descriptionurl,width:info.width,height:info.height,license,
    author:plain(meta?.Artist?.value).slice(0,200),engine:'commons',display:true}
}
async function mediaWiki(host:string,params:Record<string,string>,signal:AbortSignal) {
  const url=new URL('https://'+host+'/w/api.php')
  url.search=new URLSearchParams({origin:'*',action:'query',format:'json',formatversion:'2',...params}).toString()
  const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])})
  if (response.status===429 || response.status===503) throw new CoverQuotaError(host+' 暫時限制請求',retryAt(response.headers.get('Retry-After')))
  if (!response.ok) throw new Error(host+' HTTP '+response.status)
  const data=await response.json()
  if (['ratelimited','maxlag'].includes(data.error?.code)) throw new CoverQuotaError(host+' 暫時限制請求')
  if (data.error) throw new Error(host+' '+String(data.error.code || '搜尋失敗'))
  return data.query?.pages || []
}
const preferredName=(person:Person)=>person.region==='JP' ? person.original || person.name : person.name
const commonsProps={prop:'imageinfo',iiprop:'url|size|mime|extmetadata',iiurlwidth:'500',
  iiextmetadatafilter:'LicenseShortName|Artist|ImageDescription|Restrictions'}
type WikiLookup=<T>(host:string,titles:string[],params:Record<string,string>,signal:AbortSignal,category?:string)=>Promise<T[]>
export function createCoverWikiLookup(gate:Gate):WikiLookup {
  type Request={titles:string[];signal:AbortSignal;category?:string;resolve:(value:unknown[])=>void;reject:(error:unknown)=>void}
  const batches=new Map<string,Request[]>()
  return <T>(host:string,titles:string[],params:Record<string,string>,signal:AbortSignal,category?:string)=>new Promise<T[]>((resolve,reject)=>{
    const isBiography=params.prop?.includes('categories')
    // 相同語言的人物頁合成一個開放 API 查詢，每次最多 50 個頁名。
    // Commons 授權資料也合併查詢，不另外提高上游請求併發。
    const key=JSON.stringify([host,params])
    let batch=batches.get(key)
    if (!batch) {
      batch=[]
      batches.set(key,batch)
      window.setTimeout(()=>{
        const requests=batches.get(key) || []
        batches.delete(key)
        const active=requests.filter(item=>{
          if (!item.signal.aborted) return true
          item.reject(item.signal.reason)
          return false
        })
        const max=isBiography ? 10 : 50
        for (let offset=0;offset<active.length;offset+=max) {
          const group=active.slice(offset,offset+max)
          const names=[...new Set(group.flatMap(item=>item.titles))]
          const categories=[...new Set(group.flatMap(item=>item.category || []))]
          const query={...params,titles:names.join('|'),...(categories.length ? {clcategories:categories.join('|')} : {})}
          void gate('wikimedia',AbortSignal.timeout(12_000),()=>mediaWiki(host,query,AbortSignal.timeout(8000)))
            .then((pages:unknown[])=>group.forEach(item=>item.signal.aborted ? item.reject(item.signal.reason) : item.resolve(pages)),
              error=>group.forEach(item=>item.reject(error)))
        }
      },55)
    }
    batch.push({titles,signal,category,resolve:value=>resolve(value as T[]),reject})
  })
}
async function wikiPage(person:Person,signal:AbortSignal,lookup:WikiLookup) {
  const year=person.birth?.slice(0,4)
  const name=preferredName(person)
  const jp=person.region==='JP'
  const roles=jp ? ['俳優','モデル','歌手'] : ['演員','歌手','藝人','台灣演員']
  const titles=[name,...roles.map(role=>name+' ('+role+')')]
  if (!year) return []
  const birthCategory=jp ? 'Category:'+year+'年生' : 'Category:'+year+'年出生'
  const pages=await lookup<WikiPage>((jp ? 'ja' : 'zh')+'.wikipedia.org',titles,{
    redirects:'1',prop:'pageimages|pageprops|categories|info',inprop:'url',pilicense:'free',piprop:'name',cllimit:'max',
  },signal,birthCategory)
  const names=personNames(person).map(normalizeName)
  const matching=pages.filter(page=>!page.missing && page.pageimage && page.fullurl &&
    page.pageprops?.disambiguation===undefined && page.categories?.some(category=>category.title===birthCategory) &&
    names.includes(normalizeName(page.title.replace(/\s*[（(][^）)]+[）)]$/,''))))
  if (matching.length!==1) return []
  const [article]=matching
  const fileName=normalizeName(article.pageimage || '')
  const files=await lookup<CommonsFile>('commons.wikimedia.org',['File:'+article.pageimage],commonsProps,signal)
  return files.flatMap(file=>{
    if (normalizeName(file.title.replace(/^File:/i,''))!==fileName) return []
    const row=commonsRow(file)
    return row ? [{...row,wikiTitle:article.title,wikiUrl:article.fullurl}] : []
  })
}
async function publicCommons(q:string,signal:AbortSignal) {
  const pages=await mediaWiki('commons.wikimedia.org',{generator:'search',gsrnamespace:'6',gsrlimit:'10',gsrsearch:q,...commonsProps},signal) as CommonsFile[]
  return {rows:pages.flatMap(page=>{const row=commonsRow(page);return row ? [row] : []}),count:pages.length}
}
export async function verifyCoverImage(cover:CatalogCover,signal?:AbortSignal):Promise<CatalogCover> {
  let image:HTMLImageElement
  // 可重製來源走同一個縮圖請求，原站不支援 CORS 時仍可驗證合法預覽。
  const reusable=cover.coverMatchStatus==='confirmed' && reusableLicense.test(cover.license || '') &&
    /^(?:commons\.wikimedia\.org|openverse\.org)$/i.test(cover.image?.sourceDomain || '')
  if (reusable) {
    try {
      image=await readImage(cover.coverThumbnail,true,signal)
      if (Math.min(image.naturalWidth,image.naturalHeight)<240) throw new Error('圖片短邊不足 240px')
      const [variant]=thumbnails(image,360)
      if (variant) {
        await readImage(variant.url,false,signal)
        return {...cover,coverThumbnail:variant.url,thumbnails:[variant]}
      }
    } catch(error) {if (signal?.aborted) throw error}
  }
  const urls=[...new Set([cover.coverThumbnail,cover.coverImageUrl])].filter(Boolean)
  let error:unknown
  for (const url of urls) {
    try {
      image=await readImage(url,false,signal)
      const minimum=cover.coverMatchStatus==='probable' ? 120 : 240
      if (Math.min(image.naturalWidth,image.naturalHeight)<minimum) throw new Error('圖片短邊不足 '+minimum+'px')
      return {...cover,coverThumbnail:url}
    } catch(reason) {error=reason;if (signal?.aborted) throw reason}
  }
  throw error || new Error('沒有可顯示的圖片網址')
}

export async function searchCover(person:Person,people:Person[],photos:Photo[],signal:AbortSignal,gate:Gate,
  diagnostics:CoverDiagnostic[],lookup:WikiLookup,onEvaluate:()=>Promise<void>,provider:'union'|'commons'='union') {
  const preferred=preferredName(person).replace(/["\r\n]/g,' ').trim()
  const names=personNames(person).map(normalizeName).filter(Boolean)
  const target=new Set(names)
  const aliases=people.filter(other=>other.id!==person.id && !other.mergedInto).flatMap(other=>personNames(other).map(normalizeName))
    .filter(name=>name.length>=2 && !target.has(name) && !names.some(targetName=>targetName.includes(name)))
  const ambiguous=people.some(other=>other.id!==person.id && !other.mergedInto && personNames(other).some(name=>normalizeName(name)===normalizeName(preferred)))
  const pending:CatalogCover[]=[]
  const mainNames=[person.name,person.original,person.english].filter((name):name is string=>!!name)
  const competingNames=people.filter(other=>other.id!==person.id && !other.mergedInto)
    .flatMap(other=>[other.name,other.original,other.english]).filter((name):name is string=>!!name && !target.has(normalizeName(name)))
  let failedImage=false,failedSearch=false
  const safe=(text:string)=>!unsuitable.test(text)
  async function stage(source:string,query:string,work:()=>Promise<{rows:Row[];count:number;status?:string}>,linked=false,brave=false) {
    signal.throwIfAborted()
    const report:CoverDiagnostic={provider:source,query,status:'搜尋中',ms:0,count:0,rejected:{}}
    diagnostics.push(report)
    const started=performance.now()
    let result
    try {result=await work()}
    catch(error) {
      report.status=error instanceof CoverQuotaError ? '限流／額度' : error instanceof DOMException && ['TimeoutError','AbortError'].includes(error.name) ? '搜尋逾時或已取消' : '搜尋請求失敗'
      if (error instanceof CoverQuotaError || signal.aborted || error instanceof DOMException && error.name==='AbortError') throw error
      failedSearch=true
      return
    } finally {report.ms=Math.round(performance.now()-started)}
    report.count=result.count
    report.status=result.status || (result.rows.length ? '收到圖片資料' : result.count ? '無可授權使用的圖片' : '未回傳圖片')
    const reject=(reason:string)=>{const counts=report.rejected!;counts[reason]=(counts[reason] || 0)+1}
    const candidates=result.rows.flatMap(raw=>{
      const image=normalizeSearchImage(raw)
      if (!image || raw.temp_display || (brave ? image.searchEngine!=='brave_images' || !braveThumbnail(image.thumbnailUrl) : !image.display)) {
        reject('沒有允許站內展示的圖片或 Brave 縮圖');return []
      }
      const identity=[...evidenceText(raw),image.sourceTitle,image.description].join(' ')
      if (!safe(identity)) {reject('非一般單人肖像');return []}
      const normalized=normalizeName(identity)
      const isWiki=typeof raw.wikiTitle==='string'
      if (!linked && !isWiki && !names.some(name=>normalized.includes(name))) {reject('來源未提及人物');return []}
      const short=Math.min(image.width,image.height)
      if (short && short<(brave ? 120 : 240)) {reject('圖片尺寸過小');return []}
      const ratio=image.width/image.height
      const clearlyPortrait=portrait.test(identity)
      const label=isWiki ? normalizeName(image.sourceTitle) : normalized
      const conflicting=aliases.some(name=>label.includes(name))
      const verified=linked || isWiki || (!ambiguous && clearlyPortrait && indexedMatch(raw,person,people))
      const confirmed=verified && !conflicting
      const headline=plain(raw.article_title || raw.source_title || image.sourceTitle)
      const caption=plain(raw.image_caption || raw.alt_text || raw.caption || raw.alt)
      const hit=(text:string)=>mainNames.some(name=>nameInSource(text,name))
      const headlineHit=brave && hit(headline)
      const captionHit=brave && hit(caption)
      const mentionsOther=brave && competingNames.some(name=>nameInSource(headline,name) || nameInSource(caption,name))
      const probable=brave && !ambiguous && !mentionsOther && (captionHit || headlineHit)
      if (brave && !probable) {
        reject(mentionsOther ? '來源提及多位人物' : '標題或圖片說明沒有足夠的人物證據')
        return []
      }
      const match=probable ? 'probable' : confirmed ? 'confirmed' : 'pending'
      const cover:CatalogCover={personId:person.id,coverPhotoId:image.assetId,coverImageUrl:probable ? image.thumbnailUrl : image.imageUrl,
        coverThumbnail:image.thumbnailUrl,coverSourceUrl:image.sourcePageUrl,
        coverSourceTitle:image.sourceTitle,coverMatchStatus:match,
        coverUpdatedAt:new Date().toISOString(),coverLocked:false,coverMode:'auto',
        license:probable ? '' : plain(raw.license || raw.license_name),author:plain(raw.author || raw.artist).slice(0,200),
        image:probable ? {...image,resultId:'preview:'+image.assetId,imageUrl:image.thumbnailUrl,display:false,originalUrl:'',previewUrl:'',highResolutionUrl:undefined} : image}
      if (match==='pending') reject('來源關聯或肖像類型待確認')
      const score=Number(captionHit)*45+Number(headlineHit)*30+Number(confirmed)*100+Number(clearlyPortrait)*25+Number(official.test(identity))*14+Number(short>=480)*12+Number(ratio>=.55 && ratio<=1.15)*9
      return [{cover,score}]
    }).sort((a,b)=>b.score-a.score)
    if (!candidates.length) return
    await onEvaluate()
    const seen=new Set(pending.map(cover=>cover.coverPhotoId))
    for (const {cover} of candidates.slice(0,4)) {
      if (seen.has(cover.coverPhotoId)) continue
      seen.add(cover.coverPhotoId)
      if (cover.coverMatchStatus==='pending' && pending.length>=2) continue
      try {
        const verified=await verifyCoverImage(cover,signal)
        if (verified.coverMatchStatus!=='pending') return verified
        pending.push(verified)
      } catch(error) {
        if (signal.aborted) throw error
        failedImage=true
        reject(error instanceof Error ? error.message : '圖片驗證失敗')
      }
    }
  }
  const local=photos.slice(0,8).map(photo=>({...photo,author:photo.artist,engine:photo.provider || '本機已確認相片'}))
  let cover=await stage('本機已確認相片',person.id,async()=>({rows:local,count:local.length}),true)
  if (!cover && provider==='union') {
    const query=coverQuery(person)
    cover=await stage('Brave 圖片',query.q,async()=>{
      const data=await gate('gateway',signal,async()=>{
        try {return await searchEngine('multi_search',{...query,mode:'brave',engines:['brave_images'],
          theme:'custom',target:12,max_calls:1,exclude_seen:false},AbortSignal.any([signal,AbortSignal.timeout(8000)]))}
        catch(error){
          const api=error as {status?:number;message?:string;retryAfter?:string}
          if (api.status===429 || quota.test(api.message || '')) throw new CoverQuotaError('Brave 已達速率或額度限制',retryAt(api.retryAfter))
          throw error
        }
      })
      const report=data.per_engine?.brave_images
      const rows=Array.isArray(data.items) ? data.items as Row[] : []
      const errors=Array.isArray(data.errors) ? data.errors.map((error:{message?:string})=>error.message || '') : []
      if (errors.some((message:string)=>quota.test(message)) || quota.test(report?.note || '')) {
        throw new CoverQuotaError('Brave 已達速率或額度限制')
      }
      if (!rows.length && (!report?.ok || errors.length)) failedSearch=true
      return {rows,count:rows.length,status:report?.status==='not_used' ? 'Brave 已停用'
        : report?.status==='not_configured' ? 'Brave 未設定金鑰'
        : errors.length ? 'Brave 請求失敗' : report?.ok ? (rows.length ? '收到 Brave 圖片' : '未回傳圖片') : 'Brave 未回報請求成功'}
    },false,true)
  }
  if (!cover) cover=await stage('Wikipedia／Wikimedia Commons',preferred,async()=>{
    const rows=await wikiPage(person,signal,lookup)
    return {rows,count:rows.length}
  })
  const commonsQuery='"'+preferred+'" filetype:bitmap'
  if (!cover) cover=await stage('Wikimedia Commons',commonsQuery,()=>gate('wikimedia',signal,()=>publicCommons(commonsQuery,signal)))
  if (cover || pending.length) return {cover,candidates:pending,reason:pending.length ? '找到可顯示的候選照片，仍需確認來源關聯' : ''}
  const failure:CoverFailure|undefined=failedImage ? 'image' : failedSearch ? 'search' : undefined
  return {candidates:pending,failure,reason:failure==='image' ? '候選圖片未通過載入、解碼或尺寸驗證'
    : failure==='search' ? '至少一個搜尋來源未能回傳可用結果' : '沒有可展示且符合人物來源的封面'}
}
