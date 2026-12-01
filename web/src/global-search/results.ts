import type { Preference, Source, Task } from './plan'
export type Photo = { key: string; image_url:string; thumb_url:string; page_url:string; title:string; description:string;
  article_title?:string; alt_text?:string; search_excerpt?:string; album_title?:string; brand?:string; site_name?:string; subject_names?:string[];
  width:number; height:number; source:Source; host:string; license:string; author:string; topic:number; locale:string; at:number; relevance:number; favorite?:boolean; viewedAt?:number; display:true }
export type Sort = 'personal' | 'relevant' | 'new' | 'quality' | 'random'
export function safeUrl(value: unknown) {
  try { const u = new URL(String(value || '')); if (!['https:','http:'].includes(u.protocol) || u.username || u.password) return ''; u.hash=''; return u.href }
  catch { return '' }
}
export function imageKey(value: string) {
  const u = new URL(value)
  for (const key of [...u.searchParams.keys()]) if (/^(?:utm_.+|fbclid|gclid)$/i.test(key)) u.searchParams.delete(key)
  u.searchParams.sort()
  if (u.hostname === 'upload.wikimedia.org') u.pathname = u.pathname.replace('/thumb/', '/').replace(/\/\d+px-[^/]+$/, '')
  return u.href
}
export function collect(raw: any, task: Task, seen: Set<string>, minEdge: number, pref: Preference) {
  const rejected: Record<string,number> = { ...raw.hidden }
  const photos: Photo[] = []
  const reject = (why: string) => { rejected[why] = (rejected[why] || 0) + 1 }
  const words = task.query.toLowerCase().split(/\s+/).filter(word=>word.length>1)
  for (const row of raw.items || []) {
    const url=safeUrl(row.image_url), page=safeUrl(row.page_url), thumb=safeUrl(row.thumb_url || row.thumb)
    if (!url || !page || !thumb) { reject('無可用圖片或來源網址'); continue }
    const host=new URL(page).hostname
    if (pref.blocked.some(block=>host === block || host.endsWith('.'+block))) { reject('已封鎖的來源'); continue }
    if (row.display_allowed === false || ['paid','social','repost'].includes(row.type)) { reject('來源或展示限制'); continue }
    const key=imageKey(url)
    if (seen.has(key)) { reject('重複圖片'); continue }
    const width=Number(row.width)||0, height=Number(row.height)||0
    if (minEdge && width && height && Math.max(width,height)<minEdge) { reject('低於指定解析度'); continue }
    const title=String(row.title||'').slice(0,400), description=String(row.desc || row.description || '').slice(0,500)
    const text=(title+' '+description).toLowerCase()
    const relevance=words.length ? words.filter(word=>text.includes(word)).length / words.length : 0
    const sourceText = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
    seen.add(key)
    photos.push({ key,image_url:url,thumb_url:thumb,page_url:page,title,description,width,height,
      article_title:sourceText(row.article_title), alt_text:sourceText(row.alt_text || row.alt), search_excerpt:sourceText(row.search_excerpt),
      album_title:sourceText(row.album_title), brand:sourceText(row.brand), site_name:sourceText(row.site_name) || host,
      subject_names:Array.isArray(row.subject_names) ? row.subject_names.map(sourceText).filter(Boolean).slice(0, 6) : undefined,source:task.source,host,
      license:String(row.license || ''),author:String(row.author || ''),topic:task.topic,locale:task.locale,at:Date.now(),relevance,display:true })
  }
  return { photos, rejected }
}
export function canKeepPhoto(p: Photo) {
  if (p.source!=='commons' || !/^(?:cc0(?:\s|$)|cc[- ]by(?:[- ]sa)?\s+\d|public domain$)/i.test(p.license)) return false
  try {
    return new URL(p.page_url).hostname==='commons.wikimedia.org' &&
      [p.image_url,p.thumb_url].every(value=>new URL(value).hostname==='upload.wikimedia.org')
  } catch { return false }
}
const quality = (p:Photo) => Math.min(1,Math.max(0,Math.log2(Math.max(p.width,p.height,1)/256)/4))
export function rank(photos: Photo[], sort: Sort, pref: Preference, seed = 0) {
  const value = (p:Photo) => {
    if (sort==='new') return p.at
    if (sort==='quality') return quality(p)
    if (sort==='random') return Array.from(p.key).reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619),seed || 2166136261) >>> 0
    const like=(pref.scores['topic:'+p.topic] || 0) + (pref.scores['host:'+p.host] || 0) + (pref.scores['lang:'+p.locale] || 0)
    return .30*p.relevance+.15*quality(p)+(p.license?.trim() ? .10:0)+.10*(1/(1+Math.max(0,Date.now()-p.at)/86400000))+
      (sort==='personal' ? .35*Math.max(-1,Math.min(1,like/30))+(p.favorite ? .12:0):.35*p.relevance)
  }
  const grouped=new Map<string,number>()
  return photos.map(p=>({p, score:value(p)})).sort((a,b)=>b.score-a.score || a.p.key.localeCompare(b.p.key)).map(row=>{
    const n=grouped.get(row.p.host)||0; grouped.set(row.p.host,n+1)
    return {...row,score: row.score-(sort==='personal'||sort==='relevant' ? Math.min(.20,n*.02):0)}
  }).sort((a,b)=>b.score-a.score).map(({p})=>p)
}
