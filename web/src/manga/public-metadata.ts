import type { CatalogEntry } from './sources'
import type { SyncJournal } from './sync-diagnostics'

const endpoint='https://www.wikidata.org/w/api.php'
const mangaTypes=new Set(['Q8274','Q21198342'])
const entityId=/^Q\d{1,12}$/
const labelLetters=/[\p{L}\p{N}]/gu
export function identity(title:string) {
  return title.normalize('NFKC').toLowerCase().match(labelLetters)?.join('')||''
}
type Label={value?:string}
type Claim={rank?:string;mainsnak?:{datavalue?:{value?:{id?:string;text?:string;language?:string}|string}}}
type Entity={id:string;labels?:Record<string,Label>;descriptions?:Record<string,Label>;claims?:Record<string,Claim[]>;sitelinks?:Record<string,{title?:string}>}
type SearchHit={id:string;label?:string;match?:{text?:string};description?:string}
type ResponseData={search?:SearchHit[];entities?:Record<string,Entity>;query?:{pages?:Record<string,{pageid?:number;extract?:string}>}}
const labels=(entity:Entity)=>entity.labels?.['zh-hant']?.value||entity.labels?.zh?.value||entity.labels?.ja?.value||entity.labels?.en?.value||''
function claims(entity:Entity,key:string) {
  return (entity.claims?.[key]||[]).filter(row=>row.rank!=='deprecated').flatMap(row=>{
    const value=row.mainsnak?.datavalue?.value
    return value?[value]:[]
  })
}
function ids(entity:Entity,key:string) {
  return claims(entity,key).flatMap(value=>typeof value==='object'&&value.id&&entityId.test(value.id)?[value.id]:[])
}
async function read(params:Record<string,string>,journal:SyncJournal,api=endpoint) {
  const startedAt=Date.now()
  let http:number|null=null,data:ResponseData|undefined
  try {
    const query=new URLSearchParams({...params,format:'json',origin:'*'})
    const response=await fetch(api+'?'+query,{signal:AbortSignal.timeout(5500),credentials:'omit',referrerPolicy:'no-referrer'})
    http=response.status
    if(response.ok)data=await response.json() as ResponseData
  } catch { /* 其它作品來源仍可繼續。 */ }
  const endedAt=Date.now()
  journal.request({stage:'metadata',engine:api===endpoint?'Wikidata':'維基百科',endpoint:api,query:params.search||params.ids||params.titles,startedAt,endedAt,ms:endedAt-startedAt,
    http,calls:1,results:data?.search?.length??(data?.entities?Object.keys(data.entities).length:data?.query?.pages?Object.keys(data.query.pages).length:null),
    code:data?undefined:http?`HTTP_${http}`:'CORS_OR_NETWORK_ERROR'})
  return data
}
export async function publicMangaMetadata(title:string,journal:SyncJournal):Promise<CatalogEntry|undefined> {
  if(identity(title).length<2||title.length>100)return
  const locale=/[\u3040-\u30ff]/u.test(title)?'ja':/[\u3400-\u9fff]/u.test(title)?'zh':'en'
  const search=await read({action:'wbsearchentities',search:title,language:locale,limit:'8',type:'item'},journal)
  const exact=(search?.search||[]).filter(row=>entityId.test(row.id)&&identity(row.match?.text||row.label||'')===identity(title))
  if(!exact.length)return
  const detail=await read({action:'wbgetentities',ids:exact.map(row=>row.id).join('|'),props:'labels|claims|descriptions|sitelinks',sitefilter:'zhwiki',languages:'zh-hant|zh|ja|en'},journal)
  const matches=Object.values(detail?.entities||{}).filter(entity=>entityId.test(entity.id)&&ids(entity,'P31').some(id=>mangaTypes.has(id)))
  // 同名漫畫有多筆時不自動採用。電影、動畫及其他媒體實體不符合漫畫類型。
  if(matches.length!==1)return
  const work=matches[0]
  const authorIds=ids(work,'P50'),genreIds=ids(work,'P136'), references=[...new Set([...authorIds,...genreIds])].slice(0,12)
  const topic=work.sitelinks?.zhwiki?.title
  const [names,article]=await Promise.all([
    references.length?read({action:'wbgetentities',ids:references.join('|'),props:'labels',languages:'zh-hant|zh|ja|en'},journal):undefined,
    topic?read({action:'query',prop:'extracts',titles:topic,exintro:'1',explaintext:'1',exsentences:'3'},journal,'https://zh.wikipedia.org/w/api.php'):undefined,
  ])
  const namesFor=(keys:string[])=>keys.flatMap(id=>names?.entities?.[id]&&labels(names.entities[id])?[labels(names.entities[id])]:[])
  const literal=claims(work,'P1476').find(value=>typeof value==='object'&&value.language?.startsWith('ja'))
  const urls=[`https://www.wikidata.org/wiki/${work.id}`,...claims(work,'P856').flatMap(value=>typeof value==='string'&&/^https:\/\//.test(value)?[value]:[])]
  const articlePage=Object.values(article?.query?.pages||{}).find(page=>typeof page.pageid==='number'&&page.pageid>0&&page.extract?.trim())
  if(articlePage)urls.push(`https://zh.wikipedia.org/?curid=${articlePage.pageid}`)
  const summary=articlePage?.extract?.trim()
  return {externalId:work.id,title:labels(work)||title,originalTitle:typeof literal==='object'?literal.text:work.labels?.ja?.value,
    description:summary?(summary.length>800?summary.slice(0,800)+'…':summary):work.descriptions?.['zh-hant']?.value||work.descriptions?.zh?.value,
    author:namesFor(authorIds).join('、'),genres:namesFor(genreIds),metadataSources:urls,chapters:[]}
}
