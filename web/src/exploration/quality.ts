import { preservedPhotoText } from '../image-analysis/person-evidence'
import { normalizeSearchImage } from '../photo-browsing/search-result'
import { imageKey, safeUrl } from '../global-search/results'
import { subjectPatterns, type Intent, type Provider } from './intent'

export type Access = 'licensed' | 'thumbnail' | 'source'
export type Result = {
  key:string; kind:'image'|'source'; url:string; thumb_url:string; image_url:string; page_url:string; author:string; provider:Provider;
  title:string; description:string; host:string; width:number; height:number; access:Access; display:boolean; analysis_allowed:boolean; license:string;
  topics:string[]; country:string; locale:string; album_title:string; site_name:string; alt_text:string; article_title:string;
  at:number; date:string; assetId?:string; source_text?:string; source_text_type?:string; article_summary?:string; caption?:string; favorite?:boolean; albumId?:number; summary?:boolean;
}
export type Preferences = {
  enabled:boolean; scores:Record<string,number>; favorites:Record<string,boolean>; blocked:string[]; excluded:Record<string,boolean>;
}
export type Sort = 'rank' | 'relevant' | 'quality' | 'new'
export const emptyPreferences = ():Preferences => ({enabled:true,scores:{},favorites:{},blocked:[],excluded:{}})

const text = (v:unknown,n=400) => typeof v==='string' ? v.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().slice(0,n) : ''
const normalize = (value:string) => value.normalize('NFKC').toLocaleLowerCase()
const hostOf = (url:string) => new URL(url).hostname.toLowerCase().replace(/^www\./,'')
const verifiedLicense = /^(?:CC0(?:\s|$)|CC[- ]BY(?:[- ]SA)?(?:\s+\d(?:\.\d)?(?:\s|$)|$)|Public domain$)/i
const official = /(?:^|\.)(?:vogue\.[a-z.]+|elle\.[a-z.]+|gq\.[a-z.]+|commons\.wikimedia\.org|[^.]+\.jype\.com|chanel\.com|dior\.com|gucci\.com)$/iu
const professional = /寫真|写真|攝影|摄影|形象照|肖像|封面|封底|專題|雜誌|人像|photoshoot|photography|portrait|editorial|cover|lookbook|studio|화보/iu
const complete = /全套|完整|寫真(?:集|套書)|写真(?:集|本)|圖輯|写真ギャラリー|photo(?:book| gallery| series)|portfolio|collection|lookbook/iu
const offTopic: Array<[string,RegExp]> = [
  ['crowd',/觀眾|观众|群眾|人群|粉絲湧入|crowd|spectators|audience|group of (?:people|fans)/iu],
  ['street',/街景|觀光|景點|旅遊|街道|skyline|street scene|touris[mt]|landscape/iu],
  ['archive',/歷史|歷史資料|歷史檔案|archive|historical|archival/iu],
  ['news',/新聞|新闻|報導|即時|記者會|快訊|news report|press conference|news footage/iu],
  ['video',/截圖|截图|預告片|視頻|重播|screenshot|screen capture|video (?:still|clip)/iu],
  ['catalog',/商品|產品圖|拼貼|型錄|product (?:catalog|listing)|collage/iu],
  ['event',/遠景|全場|典禮|會場|long shot|wide shot/iu],
]
const publishedEditionHost = /(?:^|\.)(?:books\.com\.tw|eslite\.com|kingstone\.com\.tw|photobook\.[a-z]+)$/i
const salesListing = /二手|拍賣|網拍|賣場|購物|購買|搶購|搶購潮|預購|優惠推薦|auction|resale|promotion/iu
const diversion = /尺度|18禁|罩杯|三[圍围]|爆料|身高多少|偷拍|首日|近距離接觸|書展|新聞|unboxing|gossip/iu
const blurred = /模糊|畫質差|blurred|blurry|low quality|低解像/iu

function matchesSocialPost(url:string,scope:Intent['scope']) {
  const {protocol,hostname,pathname}=new URL(url)
  if (protocol!=='https:') return false
  const host=hostname.replace(/^www\./,'')
  return scope==='instagram' ? host==='instagram.com' && /^\/(?:p|reel)\/[a-z0-9_-]+\/?$/i.test(pathname) :
    scope==='threads' && ['threads.com','threads.net'].includes(host) && /^\/(?:@[a-z0-9._]+\/post|t)\/[a-z0-9_-]+\/?$/i.test(pathname)
}

export function normalizeResult(raw:any, provider:Provider, kind:'web'|'images', intent:Intent):Result|null {
  const url = safeUrl(kind==='web' ? raw.url : raw.page_url)
  if (!url || ['paid','repost'].includes(raw.type)) return null
  const socialScope=intent.scope==='instagram' || intent.scope==='threads'
  if (socialScope ? !matchesSocialPost(url,intent.scope) : raw.type==='social') return null
  const host = hostOf(url)
  const license = text(raw.license,120)
  const original = safeUrl(raw.image_url)
  const thumb = safeUrl(raw.thumb_url || raw.thumb)
  const licensed = !socialScope && provider==='commons' && raw.display_allowed!==false && host==='commons.wikimedia.org' &&
    !!thumb && [original,thumb].filter(Boolean).every(src=>hostOf(src)==='upload.wikimedia.org') && verifiedLicense.test(license)
  const image = kind==='images' ? normalizeSearchImage({...raw,page_url:url,display:licensed}) : undefined
  if (kind==='images' && !image && !socialScope) return null
  if (raw.age_review==='pending' || raw.age_review==='rejected' || raw.person_minor===true || raw.age_status==='minor') return null
  const access:Access = image ? image.display ? 'licensed' : 'thumbnail' : 'source'
  const title = text(raw.title) || (image ? host : '')
  if (!title && !socialScope) return null
  const description = typeof (raw.desc || raw.description) === 'string' ? (raw.desc || raw.description).trim().slice(0, 1000) : ''
  const articleTitle = text(raw.article_title)
  const alt = text(raw.alt_text)
  const key = image?.resultId || imageKey(url)
  const topics = Object.entries(subjectPatterns).filter(([,pattern])=>pattern.test([title,alt,articleTitle,description].join(' '))).map(([name])=>name)
  return {key,kind:image ? 'image' : 'source',url,thumb_url:image?.thumbnailUrl || '',image_url:image?.display ? image.imageUrl : '',page_url:url,
    provider,title:title || host,description,host,width:Math.max(0,Number(raw.width)||0),height:Math.max(0,Number(raw.height)||0),access,
    display:access==='licensed',analysis_allowed:access==='licensed',author:text(raw.author,220),license:licensed ? license : '',topics,country:intent.country,locale:intent.language,
    album_title:text(raw.album_title || articleTitle),site_name:text(raw.site_name)||host,
    ...preservedPhotoText(raw), assetId:image?.assetId, source_text:image?.source_text, source_text_type:image?.source_text_type, article_summary:image?.article_summary, alt_text:alt || text(raw.altText),article_title:articleTitle || text(raw.articleTitle || raw.page_title),at:Date.now(),date:text(raw.date || raw.age || raw.published_at,48)}
}

export function preferenceKeys(item:Result) {
  return [...item.topics.map(topic=>'topic:'+topic), ...(item.country ? ['region:'+item.country]:[]), 'host:'+item.host]
}
export const isBlocked = (host:string, pref:Preferences) => pref.blocked.some(domain=>host===domain || host.endsWith('.'+domain))
export const resolution = (item:Result) => item.width && item.height ? Math.min(1,Math.log2(Math.max(256,item.width,item.height)/256)/4) : 0
const clamp = (n:number) => Math.max(0,Math.min(1,n))
const matchTarget = (s:string,name:string) => !!name && normalize(s).includes(normalize(name))
function published(item:Result) {
  const exact = item.date.match(/\b(19\d\d|20\d\d)(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?\b/)
  return exact ? Date.UTC(Number(exact[1]),Number(exact[2] || 1)-1,Number(exact[3] || 1)) : 0
}

export class ResultQualityRanker {
  constructor(readonly intent:Intent, readonly preference:Preferences) {}
  breakdown(item:Result, inSet:number) {
    const text = [item.title,item.description,item.article_title,item.alt_text,item.host].join(' ')
    const imageText = [item.title,item.alt_text,item.caption].join(' ')
    const requested = this.intent.topics
    const targets = [this.intent.person,this.intent.brand].filter(Boolean)
    const observed = item.caption ? Object.entries(subjectPatterns)
      .filter(([,pattern])=>pattern.test(item.caption || '')).map(([key])=>key) : []
    const themes = new Set([...item.topics,...observed])
    const overlap = requested.filter(topic=>themes.has(topic)).length
    const terms = normalize(this.intent.query).match(/\p{Script=Han}{2,}|[a-z\d]{3,}/gu) || []
    const matches = terms.filter(term=>normalize(text).includes(term)).length
    const penalties = offTopic.filter(([key,pattern])=>!requested.includes(key) &&
      !(key==='archive' && this.intent.period==='classic') && pattern.test(imageText))
    const publicationIntent = requested.includes('book')
    const primaryEdition = publicationIntent && publishedEditionHost.test(item.host) && complete.test(item.title)
    const commercialIntent = salesListing.test(this.intent.query) || requested.includes('catalog')
    const diversionPenalty = !this.intent.topics.includes('news') && !this.intent.topics.includes('event') && diversion.test(item.title) ? .23 : 0
    const salesPenalty = !commercialIntent && !primaryEdition && salesListing.test(item.title) ? .29 : 0
    const profession = professional.test(imageText)
    const groupPenalty = penalties.reduce((value,[key])=>value+(key==='crowd'||key==='video' ? .38 : .18),0)
    const targetMatch = targets.filter(target=>matchTarget(text,target)).length
    const exact = normalize(text).includes(normalize(this.intent.query))
    const emphasis = requested.filter(topic=>['cheer','editorial','magazine','book','swim'].includes(topic))
    const emphasisMiss = emphasis.length && !emphasis.some(topic=>themes.has(topic)) ? .25 : 0
    const relevance = clamp((requested.length ? overlap / requested.length * .72 : targets.length ? 0 : .22) +
      (targets.length ? targetMatch / targets.length * .68 : 0) + (terms.length ? matches / terms.length * .36 : 0) + (exact ? .20 : 0) - groupPenalty - emphasisMiss - diversionPenalty - salesPenalty + (primaryEdition ? .27 : 0))
    const weights = preferenceKeys(item).map(key=>this.preference.scores[key] || 0)
    const preferred = this.preference.enabled ? clamp(.5 + weights.reduce((sum,weight)=>sum+weight,0)/36 + (this.preference.favorites[item.key] ? .28 : 0)) : .5
    const composition = clamp((profession ? .74 : .38) + (item.caption && professional.test(item.caption) ? .12 : 0) -
      (blurred.test(imageText) ? .42 : 0) - groupPenalty)
    const completeness = clamp((primaryEdition ? .93 : complete.test(text) ? .65 : .12) + (Math.min(6,inSet)-1)/13)
    const reliable = item.access==='licensed' || official.test(item.host) || primaryEdition ? 1 : /\.gov\.|\.edu\./.test(item.host) ? .70 : .35
    const age = published(item)
    const recent = Date.now()-age < 365*86400000
    const period = age && this.intent.period ? (recent === (this.intent.period==='new') ? .04 : -.04) : 0
    return { relevance, preferred, composition, completeness, resolution:resolution(item), reliable,
      score:.35*relevance + .25*preferred + .15*composition + .10*completeness + .10*resolution(item) + .05*reliable + period }
  }
  rank(items:Result[], sort:Sort = 'rank') {
    const allowed = items.filter(item=>!isBlocked(item.host,this.preference) && !(this.preference.enabled && this.preference.excluded[item.key])
      && !this.intent.excludes.some(word=>matchTarget([item.title,item.description].join(' '),word)))
    const grouped = new Map<string,number>()
    for (const item of allowed) grouped.set(item.page_url,(grouped.get(item.page_url)||0)+1)
    return allowed.map(item=>({ item, ...this.breakdown(item,grouped.get(item.page_url) || 1) })).filter(row=>{
      if (this.intent.minEdge && row.item.kind==='image' && row.item.width && row.item.height && Math.max(row.item.width,row.item.height)<this.intent.minEdge) return false
      if (row.item.kind==='image' || this.intent.scope==='instagram' || this.intent.scope==='threads') return true
      const matches = [this.intent.person,this.intent.brand].filter(Boolean).every(target=>matchTarget([row.item.title,row.item.description,row.item.article_title,row.item.alt_text,row.item.host].join(' '),target))
      return matches && row.relevance >= (this.intent.topics.length || this.intent.person || this.intent.brand ? .19 : .13)
    }).sort((a,b)=>{
      const primary = sort==='new' ? published(b.item)-published(a.item) :
        sort==='relevant' ? b.relevance-a.relevance : sort==='quality' ? b.resolution-a.resolution : b.score-a.score
      return primary || b.score-a.score || a.item.key.localeCompare(b.item.key)
    })
  }
}
