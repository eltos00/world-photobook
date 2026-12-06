import { evidenceText, namesFromPhoto } from '../image-analysis/person-evidence'
import { sourceUrl } from '../image-analysis/sizes'
import { normalizeName, personNames, type Person } from './import'
import { normalizeSearchImage, type SearchImage } from '../photo-browsing/search-result'
import type { Photo } from './store'

export type Preset={id:string;zh:string;ja:string}
export type CollectionMode='quick'|'batch'|'work'|'custom'
export type CollectionJob={q:string;lang:'zh-hant'|'ja';provider:string}
export type CollectionHit={id:string;title:string;url:string;photo?:Photo;image?:SearchImage;workId?:string;temporary?:true;
  searchQuery?:string;searchSessionId?:string;targetPersonId?:string;matchedPersonId?:string;
  matchStatus?:'matched'|'pending'|'source';createdAt?:string;queries?:string[];sources?:{query:string;engine:string;url:string}[]}
export type CollectionSnapshot={name:string; aliases:string[]; presets:Preset[]; custom:string;
  template?:{id:string;name:string}; mode:CollectionMode; providers:string[]; engine:string; workId?:string}
export type BatchDiagnostic={index:number;status:'ok'|'error';raw:number;images:number;links:number;duplicates:number;restricted:number;
  engines:{engine:string;status:string;raw:number}[];reason?:string}
export function collectionImage(hit:CollectionHit) {return hit.image || (hit.photo ? normalizeSearchImage(hit.photo) : undefined)}
export function collectionStats(run:CollectionRun) {
  return {images:run.hits.filter(collectionImage).length,links:run.hits.filter(hit=>!collectionImage(hit)).length,
    raw:run.diagnostics?.reduce((n,batch)=>n+batch.raw,0) ?? run.hits.length,
    duplicates:run.diagnostics?.reduce((n,batch)=>n+batch.duplicates,0) || 0,
    pending:run.hits.filter(hit=>hit.matchStatus==='pending').length}
}
export type CollectionRun={
  id:string;personId:string;created:string;updated:string;mode:CollectionMode;workId?:string
  jobs:CollectionJob[];next:number;apiCalls:number;hits:CollectionHit[];snapshot?:CollectionSnapshot;diagnostics?:BatchDiagnostic[];
  status:'running'|'paused'|'stopped'|'done'|'error';error?:string
}
export const engines=[
  {key:'union',label:'聯合搜尋'},{key:'google_images',label:'Google 圖片'},{key:'brave_images',label:'Brave 圖片'},
  {key:'openverse',label:'Openverse'},{key:'commons',label:'Wikimedia Commons'},
  {key:'unsplash',label:'Unsplash'},{key:'pixabay',label:'Pixabay'},
]
export const maxJobs=12
const clean=(value:string)=>value.replace(/["\r\n]+/g,' ').trim()
const quoted=(value:string)=>'"'+clean(value)+'"'
export async function loadPresets():Promise<Preset[]> {
  const response=await fetch(new URL(import.meta.env.BASE_URL+'data/persons/search-presets.json',document.baseURI))
  if (!response.ok) throw new Error('搜尋提示詞暫時無法讀取')
  return response.json()
}
export function buildJobs(person:Person,mode:CollectionMode,presets:Preset[],custom:string,providers:string[],work?:string,aliases:string[]=[]):CollectionJob[] {
  const lang:CollectionJob['lang']=person.region==='JP' ? 'ja' : 'zh-hant'
  const name=(lang==='ja' && person.original) || person.name
  const chosen=providers.length ? providers : ['union']
  const termsFor=(locale:CollectionJob['lang'])=>[
    ...presets.map(p=>locale==='ja' ? p.ja : p.zh).filter(Boolean),
    ...[clean(custom)].filter(Boolean),
  ]
  const names=[...new Set([name,...personNames(person).filter(alias=>aliases.includes(alias) && normalizeName(alias)!==normalizeName(name))])]
  const subject=names.map(quoted).join(' OR ')
  const base: {q:string;lang:CollectionJob['lang']}[]=mode==='custom' ? [{q:custom,lang}] : mode==='work' ?
    [{q:quoted(name)+' '+quoted(work || '')+' '+(lang==='ja' ? '表紙' : '封面'),lang}] :
    mode==='quick' ? [{q:(names.length>1 ? '('+subject+')' : subject)+' '+termsFor(lang).join(' '),lang}] :
    names.flatMap(alias=>{
      const locale=lang==='ja' && name!==person.name && alias===person.name ? 'zh-hant' : lang
      const terms=termsFor(locale)
      return (terms.length ? terms : ['']).map(term=>({q:quoted(alias)+(term ? ' '+term : ''),lang:locale}))
    })
  const jobs=base.flatMap(({q,lang:locale})=>
    (mode==='batch' ? chosen : chosen.slice(0,1)).map(provider=>({q:q.trim(),lang:locale,provider})))
  return [...new Map(jobs.map(job=>[JSON.stringify(job),job])).values()]
}
export function indexedMatch(raw:Record<string,unknown>, person:Person, otherPeople:Person[]) {
  const evidence=namesFromPhoto(raw)
  const target=new Set(personNames(person).map(normalizeName))
  const mentions=evidence.candidates.map(normalizeName)
  if (evidence.association!=='image' || !target.has(normalizeName(evidence.name)) || mentions.some(name=>!target.has(name))) return false
  const label=evidenceText(raw).slice(0,4).map(normalizeName).join('|')
  return !otherPeople.some(other=>other.id!==person.id && personNames(other).some(alias=>{
    const key=normalizeName(alias)
    return key.length>=2 && (key===normalizeName(evidence.name) || (!target.has(key) && label.includes(key)))
  }))
}
export function resultLink(raw:Record<string,unknown>,photo:Photo|undefined,run:CollectionRun,job:CollectionJob):CollectionHit|undefined {
  const url=sourceUrl(String(raw.page_url || raw.sourcePageUrl || raw.source_url || ''))
  const image=normalizeSearchImage(raw)
  const id=image?.resultId || url
  if (id) return {id,url,title:String(raw.title || ''),photo,image,temporary:raw.temp_display ? true : undefined,workId:run.workId,searchQuery:job.q,
    searchSessionId:run.id,targetPersonId:run.personId,createdAt:new Date().toISOString(),queries:[job.q],sources:[{query:job.q,engine:image?.searchEngine || job.provider,url}],matchStatus:image ? 'pending' : 'source'}
}
