import { db } from './db.ts'
import { extractObservations, measurementSnippetObservations, measurementSnippetPublisher, mergeObservations, articleObservation, canonical, encyclopediaObservation, wikidataObservation, type Observation, type Search } from './person-profile.ts'
import { articleAllowed, eventProfileUrl, readArticle, relatedSubject, type ArticleEvidence } from './profile-article.ts'
import { exactPerson } from './person-data-extractor.ts'
import type { EvidenceHit } from './web-search-evidence.ts'
import { validDate } from './measurement-parser.ts'

const terms: Record<string, Record<string, string>> = {
  name: { zh: '本名', en: 'official biography', ja: 'プロフィール', ko: '공식 프로필', vi: 'tên thật', th: 'ชื่อจริง' },
  birth: { zh: '出生日期', en: 'date of birth', ja: '生年月日', ko: '생년월일', vi: 'ngày sinh', th: 'วันเกิด' },
  height: { zh: '身高', en: 'height', ja: '身長', ko: '신장', vi: 'chiều cao', th: 'ส่วนสูง' },
  background: { zh: '官方人物檔案', en: 'agency profile', ja: '所属事務所', ko: '소속사', vi: 'tiểu sử', th: 'ประวัติ' },
  measurements: { zh:'三圍', en:'body measurements', ja:'スリーサイズ', ko:'신체 사이즈', vi:'số đo ba vòng', th:'สัดส่วน' },
  braLabel: { zh:'內衣尺碼', en:'bra size', ja:'ブラサイズ', ko:'브라 사이즈', vi:'cỡ áo ngực', th:'ขนาดเสื้อชั้นใน' },
}
const sizes = new Set(['bust','under','waist','hip','cup','braLabel'])
const cleanName = (value: unknown) => String(value ?? '').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} .・·’'-]/gu, '').trim().slice(0, 70)
function language(name: string, hint: unknown) {
  const locale = String(hint || '').split(/[_-]/)[0].toLowerCase()
  if (locale==='jp') return 'ja'
  if (/^(zh|ja|ko|vi|th|en)$/.test(locale)) return locale
  if (/[ぁ-ゟァ-ヿ]/u.test(name)) return 'ja'
  if (/[가-힣]/u.test(name)) return 'ko'
  if (/[ก-๛]/u.test(name)) return 'th'
  return /\p{Script=Han}/u.test(name) ? 'zh' : 'en'
}
export function taskQuery(field: string, names: string[], attempt: number, hint?: unknown) {
  const first = names[0]
  const alias = names.slice(1).find(name => /^[\p{Script=Latin}\p{M} .’'-]+$/u.test(name)) || names[1]
  const name = attempt === 1 && alias ? alias : first
  const lang = language(name, name === first ? hint : '')
  const task = sizes.has(field) && field!=='braLabel' ? 'measurements' : field
  if (task === 'measurements' && attempt === 0) {
    const hanName = names.find(value => /^\p{Script=Han}{2,5}$/u.test(value))
    if (hanName && !['ja','ko'].includes(language(hanName,hint))) return '"' + hanName + '" 三圍'
  }
  const term = terms[task]?.[lang] || terms[task]?.en
  return '"' + name + '" ' + (attempt === 0 ? term : attempt === 1 && alias ? term :
    attempt === 1 ? (lang === 'zh' ? term + ' 人物資料' : term + ' profile') :
      (lang === 'zh' ? term + ' 官方' : term + ' official'))
}
type ResearchResult = { observations?: Observation[]; articles?: ArticleEvidence[]; visited?: string[]; checks?: Record<string,unknown>[]; referenceVersion?: number; cupVersion?:number; braSizeChecked?:boolean; failure?:boolean; quota?:string; leads?:{url:string;title:string;aiCitation?:boolean}[]; articleReads?:{url:string;status:string;fields:string[]}[] }
const articleFactsPresent=(evidence:ArticleEvidence|undefined)=>!!(evidence?.lines?.length || evidence?.eventProfile)
const valuesFor = (field: string) => field === 'measurements' ? [...sizes] : field === 'name' ? ['aliases'] :
  field === 'background' ? ['background','nationality'] : [field]

export async function researchPerson(body: Record<string, unknown>, search: Search) {
  const requested = String(body.field || '')
  const focusedBraSize = requested==='braLabel'
  const field = sizes.has(requested) ? 'measurements' : requested
  const measurements = field === 'measurements'
  if (!Object.hasOwn(terms, field)) throw new Error('無效的調查欄位')
  const client = db()
  const id = Number(body.personId)
  const confirmed = Number.isSafeInteger(id) && id > 0
  const source = typeof body.source === 'string' ? body.source.slice(0,1200) : ''
  const candidate = cleanName(body.name)
  let key = confirmed ? 'person:' + id : String(body.subject || '')
  if (!confirmed) {
    const targetOnly = body.targetOnly===true
    if (!candidate || (!targetOnly && !canonical(source))) throw new Error('缺少來源文字關聯')
    const evidence = targetOnly ? '' : new URL(source).href.split('#')[0] + '\n'
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(evidence + candidate.toLowerCase()))
    key = (targetOnly ? 'target:' : 'source:') + Array.from(new Uint8Array(digest), x=>x.toString(16).padStart(2,'0')).join('')
  }
  const [person, manual, cached, legacy, sharedArticles] = await Promise.all([
    confirmed ? client.from('wp_people').select('name_zh,name_original,name_en,aliases,merged_into,birth_date,wikidata_id,age_status,intro_url,measurements').eq('id',id).single() : null,
    confirmed ? client.from('wp_person_field_overrides').select('fields').eq('person_id',id).maybeSingle() : null,
    client.from('wp_person_research_tasks').select('*').eq('subject',key),
    confirmed ? client.from('wp_person_lookup_cache').select('observations,article_evidence').eq('person_id',id).maybeSingle() : null,
    client.from('wp_person_research_articles').select('evidence,status,url_key').eq('subject',key).limit(100),
  ])
  if (cached.error || person?.error || manual?.error || legacy?.error || sharedArticles.error) throw new Error('無法載入人物調查紀錄')
  if (person?.data?.merged_into) throw new Error('人物已重新關聯')
  const entry = person?.data
  const correction = manual?.data?.fields || {}
  if (correction.locked === '1' || (!measurements && valuesFor(field).some(name => correction[name])) || (field === 'birth' && correction.age))
    return { state:'locked', apiCalls:0 }
  const names = [...new Set((confirmed ? (correction.name ? [correction.name,...String(correction.aliases || '').split('、')] :
    [entry?.name_zh, entry?.name_original, entry?.name_en, ...(entry?.aliases || [])]) : [candidate]).map(cleanName).filter(Boolean))].slice(0,8)
  if (!names.length) throw new Error('缺少可查詢的人名')
  const now = new Date()
  const cutoff = new Date(now)
  cutoff.setUTCFullYear(now.getUTCFullYear()-18)
  const current = cached.data.find(row=>row.field === field)
  const prior = current?.attempted || 0
  const former: ResearchResult = current?.result || {}
  const allRows = cached.data.map(row=>row.result as ResearchResult)
  const encyclopediaReferences = allRows.flatMap(row=>row.observations || [])
    .filter(item=>{
      const key = canonical(item.url)
      return /^wikidata\.org\/entity\/Q[1-9]\d*$/.test(key) &&
        (item.fields.encyclopediaUrl || key === 'wikidata.org/entity/'+entry?.wikidata_id)
    })
  const referenceBirths = new Set(encyclopediaReferences
    .map(item=>validDate(String(item.fields.birth || ''))).filter(Boolean))
  const knownBirth = validDate(correction.birth || entry?.birth_date ||
    (measurements && referenceBirths.size === 1 ? [...referenceBirths][0] : ''))
  const matchesBirth = (item: Observation) => !knownBirth || !item.fields.birth || item.fields.birth === knownBirth
  const history = mergeObservations([...(legacy?.data?.observations || []), ...allRows.flatMap(row=>row.observations || [])].filter(matchesBirth))
  const has = (items: Observation[]) => items.some(item => (!measurements || confirmed ||
    item.disclosure==='official' || item.disclosure==='event-organizer' || item.disclosure==='historical-report' || item.disclosure==='search-snippet') &&
    (focusedBraSize ? [item.fields.braLabel,item.fields.cup,...(item.facts || []).filter(fact=>fact.key==='braLabel').map(fact=>fact.value)]
      .some(value=>/^(?:\d{2,3}[A-Z]{1,3}|[A-Z]{1,3}\d{2,3})$/i.test(String(value ?? '').replace(/\s/g,''))) :
      valuesFor(field).some(value => item.fields[value])))
  if (!body.refresh && ((!measurements && has(history)) || (field === 'birth' && knownBirth))) return { state:'cached', apiCalls:0, observations:history }
  const referenceRepair = !body.refresh && field === 'birth' && current?.state === 'missing' && !former.referenceVersion
  const cupRepair = measurements && ((former.cupVersion || 0) < 5 || focusedBraSize && !former.braSizeChecked)
  if (focusedBraSize && !body.refresh && has(history)) return {state:'cached',apiCalls:0,observations:history}
  if (!body.refresh && !referenceRepair && !cupRepair && current && ['found','missing'].includes(current.state))
    return { state:current.state, apiCalls:0, result:{...former,observations:former.observations?.filter(matchesBirth)} }
  if (!body.refresh && former.quota) return {state:'quota',apiCalls:0,result:former}
  if (!body.refresh && former.failure) return {state:'api-error',apiCalls:0,result:former}
  const officialReferences = confirmed ? history : encyclopediaReferences.filter(item=>item.fields.birth===knownBirth)
  const officialUrl = String(correction.officialUrl || officialReferences.find(item=>item.fields.officialUrl)?.fields.officialUrl || '')
  const official = canonical(officialUrl)
  if (knownBirth && new Date(knownBirth) > cutoff || (measurements && (confirmed ?
    (!knownBirth && (!official || entry?.age_status !== 'confirmed_adult')) : !knownBirth)))
    return { state:'missing', apiCalls:0, reason: measurements ? '缺少已核對的成人身分' : '已知未成年' }
  const claim = await client.rpc('wp_claim_person_research',{ k:key, f:field, manual:body.refresh === true || referenceRepair || cupRepair, prior })
  if (claim.error) throw new Error('無法排入人物調查')
  if (!claim.data) return { state:'cached', apiCalls:0 }
  const at = now.toISOString()
  const visited = new Set<string>(allRows.flatMap(row=>row.visited || []).filter(url=>!eventProfileUrl('https://' + url)))
  const stored = [...(legacy?.data?.article_evidence || []),...allRows.flatMap(row=>row.articles || []),
    ...(sharedArticles.data || []).filter(row=>row.status==='ok').map(row=>row.evidence)] as ArticleEvidence[]
  const articles = [...new Map(stored.map(article=>[canonical(article.url),article])).values()]
  for (const article of articles) visited.add(canonical(article.url))
  const articleStatuses = new Map(sharedArticles.data.map(row=>[row.url_key,row.status as string]))
  const diagnoses = new Map<string,number>()
  let observations: Observation[] = []
  let apiCalls = 0
  let failure = false
  let quota = ''
  const outcomes:NonNullable<ResearchResult['articleReads']>=[]
  const leads=new Map([...allRows.flatMap(row=>(row.leads || []).filter(item=>item.aiCitation || measurements && measurementSnippetPublisher(item.url))),...(former.leads || [])]
    .map(item=>[canonical(item.url),item]))
  const checks = [...(former.checks || [])]
  let reason = ''
  try {
    const peerCheck = confirmed ? await client.rpc('wp_person_lookup_has_peers',{pid:id,them:names}) : null
    const canResolveByName = (!confirmed || peerCheck?.data === false) && field === 'birth'
    const wikidata = confirmed && entry?.wikidata_id
      ? (!history.some(item=>item.url.includes('/entity/' + entry.wikidata_id))
        ? await wikidataObservation(entry.wikidata_id,at,names).catch(()=>null) : null)
      : canResolveByName && !former.referenceVersion
        ? await encyclopediaObservation(names[0],language(names[0],body.language),at,names).catch(()=>null) : null
    if (wikidata) observations.push(wikidata)
    const effectiveOfficialUrl = officialUrl || String(wikidata?.fields.officialUrl || '')
    const effectiveOfficial = canonical(effectiveOfficialUrl)
    const matched = !confirmed || (!!peerCheck && !peerCheck.error && peerCheck.data === false)
    for (const article of articles) if (relatedSubject(article.title,names) || exactPerson(article.profile?.name || '',names) || canonical(article.url) === effectiveOfficial)
      observations.push(articleObservation(article,effectiveOfficial,at,knownBirth,entry?.age_status === 'confirmed_adult',diagnoses,true))
    async function readSources(sourceUrls:string[]) {
      if (body.readArticles === false) return
      const needsReread = (row:NonNullable<typeof sharedArticles.data>[number]) => row.status==='ok' &&
        (row.evidence?.readerVersion || 0)<3 && (measurements || !articleFactsPresent(row.evidence))
      const urls = [...new Map(sourceUrls.map(url=>eventProfileUrl(url) || url).filter(articleAllowed).map(url=>[canonical(url),url])).entries()]
        .filter(([key])=>!visited.has(key) || (sharedArticles.data || []).some(row=>row.url_key===key &&
          (needsReread(row) || body.refresh===true && /^(?:robots_unavailable|robots_timeout|robots_network|robots_http_5\d\d|network_or_timeout)$/.test(row.status)))).slice(0,3)
      const reads = await Promise.all(urls.map(async ([key,url])=>{
        const oldRow = sharedArticles.data?.find(row=>row.url_key===key)
        const oldStatus = oldRow?.status
        const retrySource = (body.refresh === true && /^(?:robots_unavailable|robots_timeout|robots_network|robots_http_5\d\d|network_or_timeout)$/.test(oldStatus || '')) ||
          (!!oldRow && needsReread(oldRow))
        const claim = retrySource
          ? await client.from('wp_person_research_articles').update({status:'reading'}).eq('subject',keyForArticles).eq('url_key',key).eq('status',oldStatus).select('url_key')
          : await client.from('wp_person_research_articles').upsert({subject:keyForArticles,url_key:key},{onConflict:'subject,url_key',ignoreDuplicates:true}).select('url_key')
        if (claim.error || !claim.data?.length) return null
        const result = await readArticle(url,names,key === effectiveOfficial)
        await client.from('wp_person_research_articles').update({ evidence:result.ok ? result.evidence : {}, status:result.ok ? 'ok' : result.reason })
          .eq('subject',keyForArticles).eq('url_key',key)
        return { key,url,result }
      }))
      for (const read of reads) {
        if (!read) continue
        const {key,result} = read
        visited.add(key)
        articleStatuses.set(key,result.ok ? 'ok' : result.reason)
        if (!result.ok) {
          diagnoses.set(result.reason,(diagnoses.get(result.reason)||0)+1)
          outcomes.push({url:read.url,status:result.reason,fields:[]})
          continue
        }
        articles.push(result.evidence)
        const entryObservation=articleObservation(result.evidence,effectiveOfficial,at,knownBirth,entry?.age_status === 'confirmed_adult',diagnoses,true)
        outcomes.push({url:result.evidence.url,status:'ok',fields:Object.keys(entryObservation.fields)})
        observations.push(entryObservation)
      }
    }
    const keyForArticles = key
    const savedLeads = [...leads.values()]
    await readSources([effectiveOfficialUrl,...savedLeads.filter(item=>item.aiCitation).map(item=>item.url),source,...savedLeads.map(item=>item.url)])
    if ((!has(observations.filter(matchesBirth)) || measurements && body.forceSearch===true) && body.allowSearch !== false && !referenceRepair) {
      const pass = Math.min(2,Math.max(0,Number(body.attempt)||0))
      const alias = names.slice(1).find(name=>name.toLowerCase()!==names[0].toLowerCase())
      const baseQuery = taskQuery(focusedBraSize ? requested : field,names,pass>0 && alias && body.provider!=='dual' ? 1 : 0,body.language)
      const lang = baseQuery.endsWith(' 三圍') ? 'zh' : language(names[0],body.language)
      const traditional = !/hans|zh[-_]cn/i.test(String(body.language))
      const prefer = body.provider === 'brave' || (body.provider==='dual' && pass%2===1) ? 'brave' : 'serper'
      const exclude = prefer==='brave' ? ['serper','serpapi','gemini'] : ['brave','serpapi','gemini']
      const langCode=({ja:'jp',zh:traditional?'zh-hant':'zh-hans'} as Record<string,string>)[lang] || lang
      const already=(query:string,includeOlder=false)=>allRows.some(row=>row.checks?.some(check=>check.provider===prefer &&
        (includeOlder || !cupRepair || check.snippetVersion===1) &&
        String(check.query).normalize('NFKC').toLowerCase().replace(/\s+/g,' ')===query.toLowerCase() &&
        Number(check.apiCalls)>0 && Date.parse(String(check.at))>now.getTime()-30*86400000))
      const publisher = measurements && already(baseQuery,true) ?
        [source,...savedLeads.filter(item=>relatedSubject(item.title,names)).map(item=>item.url)]
          .sort((a,b)=>Number(articleAllowed(a))-Number(articleAllowed(b)))
          .map(measurementSnippetPublisher).find(site=>site && !already(baseQuery+' site:'+site,true)) : ''
      const q = publisher ? baseQuery+' site:'+publisher : measurements && already(baseQuery) ?
        baseQuery+' '+({zh:'罩杯',ja:'カップ',ko:'컵',vi:'cỡ áo ngực',th:'คัพ'}[lang] || 'bra size') : baseQuery
      const signature=[prefer,langCode,q.normalize('NFKC').toLowerCase().replace(/\s+/g,' '),...(measurements ? ['snippet-v1'] : [])].join('|')
      const receipt=already(q) ? null : await client.rpc('wp_claim_person_query',{k:key,fingerprint:signature})
      if (receipt?.error) throw new Error('query_receipt')
      if (!receipt?.data) reason='已使用相同搜尋紀錄'
      else {
        let response:Awaited<ReturnType<Search>>
        try {
          response = await search({ kind:'web',q,prefer,exclude,count:8,maxCalls:1,personEvidence:true,
            country:lang==='zh' && traditional ? 'TW' : undefined,
            lang: ({ja:'jp',zh:traditional?'zh-hant':'zh-hans'} as Record<string,string>)[lang] || lang })
          const accepted=Number(response.api_calls)>0
          const receiptRows=client.from('wp_person_query_receipts')
          const saveReceipt=accepted ? receiptRows.update({sent:true}) : receiptRows.delete()
          const completed=await saveReceipt.eq('subject',key).eq('signature',signature).eq('lease',receipt.data)
          if (completed.error) diagnoses.set('receipt_save_failed',1)
        } catch (error) {
          await client.from('wp_person_query_receipts').update({sent:true}).eq('subject',key).eq('signature',signature).eq('lease',receipt.data)
          throw error
        }
        apiCalls = response.api_calls || 0
        const hits = response.results || []
        const related = hits.filter(hit=>hit.aiCitation || relatedSubject(hit.title,names))
          .sort((a,b)=>Number(!!b.aiCitation)-Number(!!a.aiCitation))
        for (const hit of related.slice(0,10)) {
          const key=canonical(hit.url)
          leads.set(key,{url:hit.url,title:hit.title,aiCitation:hit.aiCitation || leads.get(key)?.aiCitation})
        }
        observations.push(...extractObservations(hits,names,effectiveOfficialUrl,at,matched,diagnoses))
        if (measurements && matched) observations.push(...measurementSnippetObservations(hits,names,knownBirth,at))
        const relatedUrls=related.map((hit:EvidenceHit)=>hit.url)
        if ((matched || measurements) && !has(observations.filter(item=>item.disclosure!=='search-snippet' && matchesBirth(item))))
          await readSources(measurements ? [...relatedUrls.filter(eventProfileUrl),...relatedUrls] : relatedUrls)
        const sources=related.slice(0,10).map(hit=>({url:eventProfileUrl(hit.url) || hit.url,title:hit.title,aiCitation:hit.aiCitation,
          status:articleStatuses.get(canonical(eventProfileUrl(hit.url) || hit.url)) || (articleAllowed(hit.url) ? 'not_needed_or_limit' : 'host_not_enabled')}))
        checks.push({query:q,provider:response.provider || response.switched?.at(-1)?.provider || prefer,
          status:response.ok ? 'ok' : response.switched?.at(-1)?.reason || 'unavailable',
          hits:hits.length,apiCalls,at,shape:response.shape,sources,...(measurements ? {snippetVersion:1} : {})})
        if (!response.ok) {
          const code=response.switched?.at(-1)?.reason || 'unavailable'
          if (['daily_cap','monthly_cap','total_cap'].includes(code)) {
            quota=code
            reason=code==='daily_cap' ? '搜尋引擎今日額度已達上限' : '搜尋引擎額度已達上限'
          } else { failure=true; reason='搜尋來源暫不可用（'+code+'）' }
        }
      }
    }
  } catch { failure = true; reason = '讀取來源或搜尋服務失敗' }
  observations = mergeObservations([...(former.observations || []),...observations].filter(matchesBirth))
  const state = has(observations) ? 'found' : failure || quota || (!apiCalls && (measurements || body.allowSearch===false && !referenceRepair)) ? 'stopped' : 'missing'
  const result = { observations, referenceVersion:field === 'birth' ? 1 : former.referenceVersion, cupVersion:measurements && (apiCalls || has(observations)) ? 5 : former.cupVersion,
    braSizeChecked:focusedBraSize && !!apiCalls && !quota && !failure || former.braSizeChecked, visited:[...visited].slice(-100), checks:checks.slice(-24),
    reasons:Object.fromEntries(diagnoses), reason:state === 'found' ? '' : reason ||
      (state === 'stopped' ? '本次未送出搜尋' : measurements && diagnoses.has('adult_at_source_unverified') ?
        '讀到尺碼線索，仍無法核對報導中的成年時期或資料歸屬' : '未取得可靠來源'),
    ...(failure && state!=='found' ? {failure:true} : {}),...(quota && state!=='found' ? {quota} : {}),
    leads:[...leads.values()].slice(0,12),articleReads:outcomes,at }
  const saved = await client.from('wp_person_research_tasks').update({ state, attempted:prior+1, result, lease:null }).eq('subject',key).eq('field',field).eq('lease',claim.data)
  if (saved.error) throw new Error('無法保存本次調查')
  return { state:state!=='found' && quota ? 'quota' : failure && state!=='found' ? 'api-error' : state, apiCalls, result }
}
