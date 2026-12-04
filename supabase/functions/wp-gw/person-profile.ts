import type { EvidenceHit, SearchShape } from './web-search-evidence.ts'
import { db } from './db.ts'

import { parseMeasurements, parseBirth, validDate, type Fact } from './measurement-parser.ts'
import { articleAllowed, articleFacts, readArticle, relatedSubject, type ArticleEvidence } from './profile-article.ts'

type Hit = EvidenceHit
export type Search = (request: { q: string; kind: 'web'; prefer: 'brave' | 'serper'; exclude: string[]; count: number; maxCalls: number; personEvidence: true; lang?: string; country?:string }) =>
  Promise<{ ok: boolean; results?: Hit[]; api_calls?: number; provider?: string; raw?: number; shape?:SearchShape; switched?: { provider: string; reason: string }[] }>
type SourcedFact = Omit<Fact,'raw'> & { raw?: string; layer: string }
export type Observation = { url: string; official: boolean; checkedAt: string; updated?: string; disclosure?:'official'|'event-organizer'|'historical-report'|'search-snippet'|'reference'; fields: Record<string,string|number>; facts?: SourcedFact[] }
const profileTitle = /profile|biograph|プロフィール|프로필|個人資料|个人资料|人物介紹|基本資料|明星資料|演員資料|星光大賞|官方|agency/iu
const protectedFields = new Set(['bust','waist','hip','under','cup','braLabel'])
const bodyFields = new Set(['height','birth',...protectedFields])
export function canonical(value: string) {
  try {
    const url = new URL(value)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return ''
    for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key)
    url.searchParams.sort()
    return url.hostname.toLowerCase().replace(/^www\./, '') + url.pathname.replace(/\/$/, '') + url.search
  } catch { return '' }
}
function makeObservation(url: string, official: boolean, checkedAt: string, updated: string | undefined, facts: SourcedFact[]): Observation {
  const fields: Record<string,string|number> = {}
  for (const fact of facts) fields[fact.key] ??= fact.value
  return { url, official, checkedAt, updated, fields, facts }
}

export function extractObservations(hits: Hit[], names: string[], officialUrl: string, checkedAt: string, unique: boolean, diagnoses = new Map<string,number>()) {
  const note = (reason: string) => diagnoses.set(reason,(diagnoses.get(reason)||0)+1)
  return hits.flatMap(hit => {
    const key = canonical(hit.url)
    if (!key || !relatedSubject(hit.title,names)) { note('identity_unconfirmed'); return [] }
    const official = canonical(officialUrl) === key
    const profile = profileTitle.test(hit.title)
    if (!official && (!unique || (!profile && !articleAllowed(hit.url)))) { note('source_unconfirmed'); return [] }
    const facts: SourcedFact[] = []
    const texts = [{text:hit.title,layer:'title'},{text:hit.desc,layer:'snippet'},...(hit.snippets || []).map(text=>({text,layer:'extra_snippet'})),...(hit.leads || [])]
    for (const {text,layer} of texts) {
      if (!official && !profile && !relatedSubject(text,names)) continue
      const parsed = parseMeasurements(text,false)
      parsed.issues.forEach(note)
      for (const {raw: _raw, ...fact} of parsed.facts) {
        // Brave 只保存正規化事實與其網址。未從原頁核對的私密尺寸不自動採用。
        if (protectedFields.has(fact.key)) { note('needs_article_verification'); continue }
        if (!facts.some(item=>item.key===fact.key&&item.value===fact.value)) facts.push({...fact,layer})
      }
    }
    const updated = validDate((hit.age || '').slice(0,10)) || undefined
    if (!facts.length) { note('no_matching_facts'); return [] }
    return [makeObservation(hit.url,official,checkedAt,updated,facts)]
  })
}
function adultAt(birth: string, when: string) {
  const date = new Date(birth+'T00:00:00Z')
  if (!Number.isFinite(+date)) return false
  date.setUTCFullYear(date.getUTCFullYear()+18)
  return date.toISOString().slice(0,10) <= when
}
const snippetPublishers = new Set(['style.udn.com','news.tvbs.com.tw','news.cts.com.tw','ent.ltn.com.tw','ent.ebc.net.tw',
  'star.ettoday.net','www.nownews.com','www.mirrormedia.mg','n.yam.com'])
export function measurementSnippetPublisher(value: string) {
  if (!canonical(value)) return ''
  const url = new URL(value)
  if (url.protocol!=='https:' || url.port || !snippetPublishers.has(url.hostname) ||
    (url.hostname==='style.udn.com' && !/^\/style\/story\/\d+\/\d+\/?$/.test(url.pathname))) return ''
  return url.hostname
}
export function measurementSnippetObservations(hits: Hit[], names: string[], birth: string, checkedAt: string): Observation[] {
  if (!validDate(birth)) return []
  const unsuitable = /高中|國中|初中|小學|童年|未成年|學生時|high school|childhood|(?:\bteenage)|加入購物車|商品尺碼|尺碼表|size chart|shop now/iu
  return hits.flatMap(hit=>{
    if (!measurementSnippetPublisher(hit.url) || !relatedSubject(hit.title,names) || unsuitable.test(hit.title)) return []
    const updated = parseBirth((hit.age || '').trim())
    if (!updated || !adultAt(birth,updated)) return []
    const facts = [hit.desc,...hit.snippets || []].flatMap(text=>{
      if (!text || unsuitable.test(text) || !relatedSubject(text,names)) return []
      const parsed = parseMeasurements(text,false).facts
      if (parsed.some(fact=>fact.key==='birth' && fact.value!==birth)) return []
      return parsed.filter(fact=>protectedFields.has(fact.key))
        .map(({raw: _raw,...fact})=>({...fact,layer:'snippet'}))
    })
    if (!facts.length) return []
    return [{...makeObservation(hit.url,false,checkedAt,updated,facts),disclosure:'search-snippet'}]
  })
}
export function articleObservation(article: ArticleEvidence, canonicalOfficial: string, checkedAt: string, birth: string, confirmedAdult: boolean, diagnoses: Map<string,number>, officialSizesOnly = false) {
  const ranks: Record<string,number> = {structured:4,table:3,article:2,caption:2,meta:1}
  const extracted = articleFacts(article).sort((a,b)=>ranks[b.layer]-ranks[a.layer])
  const official = !!canonicalOfficial && canonical(article.url)===canonicalOfficial
  const event = article.eventProfile
  const sameBirth = !!birth && extracted.some(fact=>fact.key==='birth' && fact.value===birth)
  if (event && !sameBirth) {
    diagnoses.set('identity_unconfirmed',(diagnoses.get('identity_unconfirmed')||0)+1)
    return makeObservation(article.url,false,checkedAt,undefined,[])
  }
  const adult = event ? adultAt(birth,event.year+'-01-01') : article.published ? adultAt(birth,article.published) : confirmedAdult && official
  const facts = extracted.filter(fact=>!protectedFields.has(fact.key)||(adult &&
    (!officialSizesOnly || official || !!event || (!!article.published && articleAllowed(article.url) && fact.adultContext))))
  if (facts.length < extracted.length) diagnoses.set('adult_at_source_unverified',(diagnoses.get('adult_at_source_unverified')||0)+1)
  const observation = makeObservation(article.url,official,checkedAt,article.published,facts)
  observation.disclosure=official ? 'official' : event ? 'event-organizer' :
    officialSizesOnly && facts.some(fact=>protectedFields.has(fact.key)) ? 'historical-report' : 'reference'
  for (const [key,value] of Object.entries(article.profile || {})) if (value) observation.fields[key] = value
  return observation
}
export function mergeObservations(all: Observation[]) {
  const result = new Map<string, Observation>()
  for (const item of all) {
    const urlKey=canonical(item?.url)
    const key=urlKey+'|'+(item.updated || '')+(item.disclosure==='search-snippet' ? '|snippet' : '')
    if (!urlKey || !item.fields || !Object.keys(item.fields).length) continue
    const old = result.get(key)
    const merged = [...(item.facts||[]),...(old?.facts||[])].filter((fact,i,items)=>items.findIndex(other=>other.key===fact.key&&other.value===fact.value&&other.standard===fact.standard)===i)
    result.set(key, old ? {...old,...item,official:old.official||item.official,updated:item.updated||old.updated,
      fields:{...old.fields,...item.fields},...(merged.length?{facts:merged.slice(0,30)}:{})} : item)
  }
  return [...result.values()].sort((a,b)=>Number(b.official)-Number(a.official)||b.checkedAt.localeCompare(a.checkedAt)).slice(0,80)
}
/** 只查站內已綁定的 Wikidata ID，避免把同名項目的數值寫入人物。 */
export async function wikidataObservation(qid: string, checkedAt: string, expectedNames: string[]) {
  if (!/^Q[1-9]\d{0,13}$/.test(qid)) return null
  const url = 'https://www.wikidata.org/entity/' + qid
  const response = await fetch('https://www.wikidata.org/wiki/Special:EntityData/' + qid + '.json',
    { signal: AbortSignal.timeout(4000), headers: { 'User-Agent': 'WorldPhotobook/7.1 (public profile lookup)' } })
  if (!response.ok) return null
  const item = (await response.json()).entities?.[qid]
  const active = (key: string) => (item?.claims?.[key] || [])
    .filter((claim: any) => claim.rank !== 'deprecated' && claim.mainsnak?.datavalue?.value != null)
    .sort((a: any, b: any) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'))
  if (!active('P31').some((claim: any) => claim.mainsnak.datavalue.value.id === 'Q5')) return null
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
  const labels = Object.values(item.labels || {}).map((label: any) => label?.value).filter((label): label is string => typeof label === 'string')
  const itemNames = new Set([...labels, ...Object.values(item.aliases || {}).flatMap((items: any) =>
    (Array.isArray(items) ? items : []).map((alias: any) => alias?.value).filter((value: unknown): value is string => typeof value === 'string'))].map(normalize))
  if (!expectedNames.some(name => itemNames.has(normalize(name)))) return null
  const fields: Record<string, string | number> = {}
  const birth = active('P569')[0]?.mainsnak.datavalue.value
  if (birth?.precision >= 11 && /^\+\d{4}-\d{2}-\d{2}T/.test(birth.time)) fields.birth = birth.time.slice(1, 11)
  for (const claim of active('P2048')) {
    const { unit, amount } = claim.mainsnak.datavalue.value
    const cm = Number(amount) * (String(unit).endsWith('/Q11573') ? 100 : String(unit).endsWith('/Q174728') ? 1 : NaN)
    if (cm >= 100 && cm <= 240) { fields.height = Math.round(cm * 10) / 10; break }
  }
  const official = active('P856')[0]?.mainsnak.datavalue.value
  if (typeof official === 'string' && /^https?:\/\//.test(official)) fields.officialUrl = official
  const aliases = Array.from(new Set<string>(['zh', 'en', 'ja', 'ko', 'fr', 'de', 'ru', 'es'].flatMap(lang => [
    item.labels?.[lang]?.value, ...(item.aliases?.[lang] || []).map((alias: any) => alias.value),
  ]).filter((name): name is string => typeof name === 'string'))).slice(0, 25)
  if (aliases.length) fields.aliases = aliases.join('、').slice(0, 500)
  return Object.keys(fields).length ? { url, official: false, checkedAt, updated: undefined, fields } : null
}

/** 以維基百科精確條目連結查結構化資料，候選參考不會改寫照片的人物關聯。 */
export async function encyclopediaObservation(name: string, locale: string, checkedAt: string, expectedNames: string[]): Promise<Observation | null> {
  const wiki = ({zh:'zh',ja:'ja',ko:'ko',vi:'vi',th:'th',en:'en'} as Record<string,string>)[locale]
  if (!wiki) return null
  const url = new URL(`https://${wiki}.wikipedia.org/w/api.php`)
  url.search = new URLSearchParams({ action:'query', titles:name, prop:'pageprops', ppprop:'wikibase_item|disambiguation', redirects:'1', format:'json', formatversion:'2' }).toString()
  const response = await fetch(url, { signal:AbortSignal.timeout(4500), headers:{ 'User-Agent':'WorldPhotobook/8.0 (+https://eltos00.github.io/world-photobook/)' } })
  if (!response.ok) return null
  const page = (await response.json())?.query?.pages?.[0]
  const props = page?.pageprops
  if (!props || Object.hasOwn(props,'disambiguation') || page.ns !== 0) return null
  const observation = await wikidataObservation(String(props.wikibase_item || ''),checkedAt,expectedNames)
  if (!observation) return null
  return { ...observation, fields:{ ...observation.fields, encyclopediaUrl:`https://${wiki}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g,'_'))}` } }
}

export async function lookupPerson(body: Record<string, unknown>, exclude: string[], search: Search) {
  const id = Number(body.personId)
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('人物編號無效')
  const client = db()
  const row = await client.from('wp_people').select('name_zh,name_original,name_en,aliases,merged_into,birth_date,wikidata_id,age_status,measurements').eq('id', id).single()
  if (row.error || row.data.merged_into) throw new Error('找不到此人物')
  const entry = row.data
  const cutoff = new Date()
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 18)
  if (/^\d{4}-\d{2}-\d{2}$/.test(entry.birth_date || '') && new Date(entry.birth_date) > cutoff) {
    throw new Error('已知未成年人物不執行此查詢')
  }
  const overrides = await client.from('wp_person_field_overrides').select('fields').eq('person_id', id).maybeSingle()
  if (overrides.error) throw new Error(overrides.error.message)
  if (overrides.data?.fields?.locked === '1') return {ok:true,cached:true,api_calls:0}
  const manual = overrides.data?.fields?.name
  const allowedNames = typeof manual === 'string' && manual.trim() ? [manual, ...String(overrides.data?.fields?.aliases || '').split(/[、,;；]/)] :
    [entry.name_zh, entry.name_original, entry.name_en, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]
  const names = [...new Set(allowedNames
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} .・·'-]/gu, '').trim().slice(0, 70))
    .filter((value) => value.length >= 2))].slice(0, 4)
  if (!names.length) throw new Error('缺少可查詢的人名')
  const reparse = body.reparseOnly === true
  const claim = reparse ? null : await client.rpc('wp_person_lookup_claim', { pid: id, refresh: body.refresh === true })
  if (claim?.error) throw new Error(claim.error.message)
  if (!reparse && !claim?.data) return { ok: true, cached: true, api_calls: 0 }
  const previous = await client.from('wp_person_lookup_cache').select('observations,lookup_history,article_evidence,looked_up_at').eq('person_id', id).maybeSingle()
  if (previous.error) throw new Error(previous.error.message)
  if (!previous.data) return { ok:true,cached:true,api_calls:0 }
  const checkedAt = claim?.data || new Date().toISOString()
  const quoted = '"' + names[0] + '"'
  const distinctAlias = names.find(name => /[a-z]/i.test(name) && name.toLowerCase() !== names[0].toLowerCase())
  const queries = [
    quoted + ' (身高 OR 身長 OR height OR 三圍 OR 胸圍 OR 罩杯 OR measurements)',
    '"' + (distinctAlias || names[0]) + '" (出生日期 OR 生日 OR 生年月日 OR birthday OR "date of birth" OR profile OR 프로필)',
  ]
  const [responses,wikidata,peers] = reparse ? [[],null,null] as const : await Promise.all([
    Promise.all(queries.map(q => search({ kind:'web',prefer:'brave',exclude,count:12,maxCalls:1,q,personEvidence:true })
      .catch((): Awaited<ReturnType<Search>> => ({ok:false,switched:[{provider:'gateway',reason:'network'}]})))),
    wikidataObservation(entry.wikidata_id || '',checkedAt,names).catch(()=>null),
    client.rpc('wp_person_lookup_has_peers',{pid:id,them:names}),
  ])
  const results = responses.flatMap(result=>result.results || [])
  const officialUrl = String(overrides.data?.fields?.officialUrl || wikidata?.fields.officialUrl || '')
  const official = canonical(officialUrl)
  const diagnoses = new Map<string,number>()
  const note=(reason:string)=>diagnoses.set(reason,(diagnoses.get(reason)||0)+1)
  const unique = !!peers && !peers.error && peers.data===false
  const found = extractObservations(results,names,officialUrl,checkedAt,unique,diagnoses)
  if (wikidata) found.push(wikidata)
  const previousArticles = Array.isArray(previous.data.article_evidence) ? previous.data.article_evidence.filter((item:ArticleEvidence) =>
    item?.url && Array.isArray(item.lines) && (relatedSubject(item.title || '',names) || (!!official && canonical(item.url)===official))) as ArticleEvidence[] : []
  // 先讀已核對的官方網址及站內參考，再按搜尋相關性挑不同主機；每次最多五篇文章。
  const known = (Array.isArray(entry.measurements?.profile_sources) ? entry.measurements.profile_sources : [])
    .filter((url:unknown):url is string=>typeof url==='string').slice(0,3)
  const candidateUrls = reparse ? [] : [officialUrl,...(unique ? known : []),...results.filter(hit=>{
    const matched=relatedSubject(hit.title,names)
    if (!matched) return false
    if (!articleAllowed(hit.url)) note('article_host_not_enabled')
    return unique && matched
  }).sort((a,b)=>Number(/身高|三圍|三围|measurements|身長|height/i.test(b.title+' '+b.desc))-Number(/身高|三圍|三围|measurements|身長|height/i.test(a.title+' '+a.desc))).map(hit=>hit.url)]
  const visited = new Set<string>()
  const sites = new Set<string>()
  const urls = candidateUrls.filter(url=>{
    const key=canonical(url)
    if (!key || !articleAllowed(url) || visited.has(key)) return false
    const host=new URL(url).hostname
    if (sites.has(host)) return false
    visited.add(key); sites.add(host); return true
  }).slice(0,5)
  const reads = await Promise.all(urls.map(async url=>({url,result:await readArticle(url, names,canonical(url)===official)})))
  const articles = new Map(previousArticles.map(item=>[canonical(item.url),item]))
  for (const {result} of reads) {
    if (!result.ok) { note(result.reason); continue }
    if (!result.evidence.lines.length) note('article_no_matching_facts')
    if (result.evidence.lines.length) articles.set(canonical(result.evidence.url),result.evidence)
  }
  const storedArticles = [...articles.values()].slice(-24)
  const sourcedBirth = validDate(entry.birth_date || '') || validDate(String(wikidata?.fields.birth || '')) ||
    validDate(String(storedArticles.flatMap(articleFacts).find(fact=>fact.key==='birth')?.value || ''))
  const adult = adultAt(sourcedBirth,checkedAt.slice(0,10)) || entry.age_status === 'confirmed_adult'
  for (const article of storedArticles) {
    article.issues?.forEach(note)
    const observation=articleObservation(article,official,checkedAt,sourcedBirth,adult,diagnoses)
    if (Object.keys(observation.fields).length) found.push(observation)
  }
  const earlier = Array.isArray(previous.data.observations) ? previous.data.observations as Observation[] : []
  const observations = mergeObservations([...earlier,...found])
  const fields = [...new Set(found.flatMap(hit=>Object.keys(hit.fields)))].filter(key=>bodyFields.has(key))
  const locked = Object.keys(overrides.data?.fields || {}).filter(key=>String(overrides.data?.fields[key] ?? '').trim())
  for (const field of fields) if (locked.includes(field)) note('manual_value_preserved')
  const attempt = {
    at:checkedAt, mode:reparse?'reparse':'search',
    apiCalls:responses.reduce((n,r)=>n+(r.api_calls||0),0),successful:responses.filter(r=>r.ok).length,
    rawHits:responses.reduce((n,r)=>n+(r.raw??r.results?.length??0),0), hits:results.length,
    extraSnippets:results.reduce((n,hit)=>n+(hit.snippets?.length||0),0),
    sources:new Set(found.map(hit=>canonical(hit.url))).size, fields,
    filled:fields.filter(key=>!locked.includes(key) && (key!=='braLabel'||!locked.includes('cup'))),
    articles:{ attempted:urls.length, success:reads.filter(r=>r.result.ok).length, failed:reads.filter(r=>!r.result.ok).length,
      reused:storedArticles.filter(item=>!reads.some(x=>x.result.ok && canonical(x.result.evidence.url)===canonical(item.url))).length,
      outcomes:reads.map(({url,result})=>({url,status:result.ok?'ok':result.reason,layers:result.ok?[...new Set(result.evidence.lines.map(line=>line.layer))]:[]})) },
    reasons:Object.fromEntries(diagnoses),
    checks:responses.map((r,index)=>({query:queries[index],provider:r.provider||r.switched?.at(-1)?.provider||'',
      status:r.ok?'ok':r.switched?.at(-1)?.reason||'unavailable',hits:r.results?.length||0})),
  }
  const history = Array.isArray(previous.data.lookup_history) ? previous.data.lookup_history : []
  const saved = await client.from('wp_person_lookup_cache').update({
    observations, article_evidence:storedArticles, lookup_history:[attempt,...history].slice(0,20),
    ...(!reparse&&!attempt.successful?{expires_at:new Date(Date.now()+5*60_000).toISOString()}:{}),
  }).eq('person_id',id).eq('looked_up_at',previous.data.looked_up_at)
  if (saved.error) throw new Error(saved.error.message)
  return {ok:true,api_calls:attempt.apiCalls,observations,attempt}
}
