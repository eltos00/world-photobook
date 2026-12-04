import { extractPersonBody, exactPerson } from './person-data-extractor.ts'
import { parse, type HTMLElement } from 'npm:node-html-parser@7.0.1'
import { parseRobots } from '../wp-engine/net.ts'
import { parseMeasurements, parseBirth, validDate, type Fact } from './measurement-parser.ts'

// 只讀已審核的新聞／官方主機，逐跳檢查 robots，拒絕其他主機及存取限制。
const hosts = new Set([
  'events.ettoday.net', 'star.ettoday.net', 'www.ettoday.net', 'ent.sina.cn', 'hk.on.cc', 'orientaldaily.on.cc',
  'features.ltn.com.tw', 'ent.ltn.com.tw', 'istyle.ltn.com.tw', 'news.tvbs.com.tw', 'ent.ebc.net.tw',
  'www.zaobao.com.sg', 'www.elle.com', 'www.vogue.com.tw', 'www.gq.com.tw', 'www.ntdtv.com', 'twice.jype.com',
  'www.mirrormedia.mg', 'v3-lb.mirrormedia.mg', 'xuan.com.my', 'www.nownews.com',
  'www.momoshop.com.tw',
  'news.cts.com.tw', 'n.yam.com',
])
const headers = { 'User-Agent': 'WorldPhotobook/8.0 (+https://eltos00.github.io/world-photobook/)', Accept: 'text/html, text/plain;q=0.8' }
const clean = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
type Layer = 'structured' | 'meta' | 'table' | 'article' | 'caption'
export type EvidenceLine = { text: string; layer: Layer; adultContext?: boolean }
export type ArticleEvidence = { url: string; title: string; published?: string; lines: EvidenceLine[]; issues?: string[];
  readerVersion?:number; eventProfile?: { year:number; facts:Omit<Fact,'raw'>[] };
  profile?: { name?:string; aliases?: string; nationality?: string; background?: string } }
const gates = /cf-challenge|challenge-platform|captcha-container|線上驗證後繼續|登入後即可閱讀|請登入後繼續閱讀|subscribe to continue reading|sign in to (?:continue reading|read this article)|paywall-overlay/i
const subTitle = /嫩版|越南版|台版|日版|韓版|神似|撞臉|翻版|小(?=(?:昆|周|桂))|lookalike|look-alike/i

export function subjectMention(text: string, names: string[]) {
  const normalize = (value: string) => value.normalize('NFKC').replace(/淩/g,'凌').toLowerCase()
  const normalized = normalize(text)
  return names.some(name => {
    const value = normalize(name)
    if (/\p{Script=Han}/u.test(value)) return normalized.includes(value)
    const literal = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|[^\\p{L}])${literal}(?![\\p{L}])`,'u').test(normalized)
  })
}
export function relatedSubject(text: string, names: string[]) {
  return subjectMention(text, names) && !subTitle.test(text)
}

function allowed(url: string) {
  try {
    const current = new URL(url)
    if (current.protocol === 'https:' && !current.port && !current.username && !current.password && hosts.has(current.hostname) &&
      (current.hostname !== 'www.momoshop.com.tw' || current.pathname.startsWith('/blog/')) &&
      (current.hostname !== 'n.yam.com' || /^\/Article\/\d+\/?$/i.test(current.pathname))) return current
  } catch { /* 非網頁網址 */ }
  return null
}
export const articleAllowed = (url: string) => !!allowed(url)

export function eventProfileUrl(url: string) {
  try {
    const page = new URL(url)
    const id = page.searchParams.get('no') || ''
    if (!/^https?:$/.test(page.protocol) || page.hostname !== 'events.ettoday.net' || page.username || page.password ||
        page.port || !/^\/star-award2015\/(?:m\/)?lady\.php$/.test(page.pathname) || !/^\d{1,6}$/.test(id)) return ''
    return 'https://events.ettoday.net/star-award2015/lady.php?no=' + id
  } catch { return '' }
}

class ReadError extends Error {}
async function body(response: Response, limit: number) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel(); throw new ReadError('too_large')
  }
  const reader = response.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let used = 0, text = ''
  try {
    while (true) {
      const result = await reader.read()
      if (result.done) return text + decoder.decode()
      used += result.value.byteLength
      if (used > limit) throw new ReadError('too_large')
      text += decoder.decode(result.value, { stream:true })
    }
  } finally { await reader.cancel().catch(() => {}) }
}
const policies = new Map<string,{ at: number; read: Promise<ReturnType<typeof parseRobots>> }>()
async function policy(url: URL, signal: AbortSignal) {
  const entry = policies.get(url.origin)
  if (entry && Date.now()-entry.at < 300_000) return entry.read
  const read = (async () => {
    const robotsUrl = new URL('/robots.txt',url)
    let response = await fetch(robotsUrl, { headers, signal, redirect:'manual' })
    if ([301,302,303,307,308].includes(response.status) && response.headers.has('location')) {
      const redirect = new URL(response.headers.get('location')!,robotsUrl)
      if (redirect.origin === robotsUrl.origin && !redirect.username && !redirect.password) {
        await response.body?.cancel()
        response = await fetch(redirect, { headers, signal, redirect:'manual' })
      }
    }
    if (response.status === 404 || response.status === 410) { await response.body?.cancel(); return parseRobots('') }
    if (!response.ok) { await response.body?.cancel(); throw new ReadError('robots_http_' + response.status) }
    const text = await body(response,128_000)
    if (/<html|<script/i.test(text)) throw new ReadError('robots_not_text')
    return parseRobots(text)
  })().catch(error => {
    policies.delete(url.origin)
    if (error instanceof ReadError) throw error
    throw new ReadError(signal.aborted ? 'robots_timeout' : 'robots_network')
  })
  policies.set(url.origin,{ at:Date.now(),read })
  return read
}
function permitted(url: URL, rules: ReturnType<typeof parseRobots>) {
  if (!rules) return true
  const score = (patterns: string[]) => Math.max(-1,...patterns.map(pattern => {
    const end = pattern.endsWith('$')
    const term = end ? pattern.slice(0,-1) : pattern
    const escaped = term.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*')
    return new RegExp('^'+escaped+(end?'$':'')).test(url.pathname+url.search) ? term.length : -1
  }))
  const deny = score(rules.disallow)
  return deny < 0 || score(rules.allow) >= deny
}
async function articleHtml(raw: string) {
  const signal = AbortSignal.timeout(9_000)
  let url = allowed(raw)
  for (let hop = 0; url && hop < 3; hop++) {
    const rules = await policy(url, signal)
    if (!permitted(url,rules)) throw new ReadError('robots_denied')
    const response = await fetch(url,{ headers,redirect:'manual',signal })
    if ([301,302,303,307,308].includes(response.status)) {
      await response.body?.cancel()
      const location = response.headers.get('location')
      url = location ? allowed(new URL(location,url).href) : null
      if (!url) throw new ReadError('redirect_not_allowed')
      continue
    }
    if (!response.ok || !/text\/html|application\/xhtml/i.test(response.headers.get('content-type') || '')) {
      await response.body?.cancel()
      throw new ReadError(response.ok?'unsupported_content':'http_'+response.status)
    }
    const directives = response.headers.get('x-robots-tag') || ''
    if (/nosnippet/i.test(directives) || (/noarchive/i.test(directives) && !eventProfileUrl(url.href))) {
      await response.body?.cancel(); throw new ReadError('publisher_restricted')
    }
    return { url:url.href, html:await body(response,1_200_000) }
  }
  throw new ReadError('redirect_not_allowed')
}

function linkedNodes(root: HTMLElement) {
  const nodes: Record<string,unknown>[] = []
  const walk = (value: unknown, depth = 0) => {
    if (depth > 7 || nodes.length >= 100 || !value || typeof value !== 'object') return
    if (Array.isArray(value)) { for (const node of value.slice(0,40)) walk(node,depth+1); return }
    const node = value as Record<string, unknown>
    nodes.push(node)
    for (const key of ['@graph','mainEntity','about','hasPart']) walk(node[key],depth+1)
  }
  for (const el of root.querySelectorAll('script[type="application/ld+json"]').slice(0,10)) {
    try { walk(JSON.parse(el.rawText)) } catch { /* 避免解析非 JSON 指令 */ }
  }
  return nodes
}
function heightValue(input: unknown) {
  if (typeof input === 'string') return input
  if (!input || typeof input !== 'object') return ''
  const v = input as { value?: number; unitCode?: string; unitText?: string }
  const unit = ({ CMT:'cm', MTR:'m', INH:'in' } as Record<string,string>)[String(v.unitCode)] || clean(v.unitText)
  return typeof v.value === 'number' && unit ? `${v.value} ${unit}` : ''
}
const dateOnly = (value: string) => validDate(value.slice(0,10)) || parseBirth(value)
const hasData = /身高|身長|신장|height|[上下]?胸[圍围]|腰[圍围]|臀[圍围]|三[圍围]|measurements?|birth|生日|出生|生年月日|bust|waist|hips?|罩杯|尺[碼码]|[A-Z]\s*CUP\b|胸部(?=.{0,12}\d{2,3}[A-Z])/iu
const adultStage = /成年|產後|产后|哺乳|生下|生完|婚後|婚后|現年|现年|年逾|(?:現年|年約)?(?:[2-9]\d)歲|postpartum|after giving birth/iu
const youngerStage = /未成年|兒時|儿时|童年|中學|中学|高中|國中|初中|小學|小学|青少年|未滿|學生時|学生时|teenage|high school|childhood/iu
export function extractArticle(url: string, html: string, names: string[], official = false): ArticleEvidence {
  const root = parse(html)
  const eventUrl = eventProfileUrl(url)
  const robots = root.querySelectorAll('meta[name]').filter(el=>/^(?:robots|googlebot|bingbot|bravebot)$/i.test(el.getAttribute('name') || ''))
    .map(el=>el.getAttribute('content') || '').join(' ')
  if (gates.test(html.slice(0,400_000)) || /nosnippet/i.test(robots) || (/noarchive/i.test(robots) && !eventUrl)) throw new ReadError('publisher_restricted')
  const getMeta = (name: string) => clean(root.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.getAttribute('content'))
  const title = clean(getMeta('og:title') || root.querySelector('h1')?.text || root.querySelector('title')?.text).slice(0,180)
  const nodes = linkedNodes(root)
  if (nodes.some(node => node.isAccessibleForFree === false || node.isAccessibleForFree === 'false' ||
      (Array.isArray(node.hasPart) && node.hasPart.some(part => part?.isAccessibleForFree === false)))) throw new ReadError('publisher_restricted')
  const people = nodes.filter(node => [node['@type']].flat().some(type=>typeof type==='string' && /(?:^|\/)Person$/.test(type)))
  const person = people.find(node => exactPerson(clean(node.name),names))
  const titleMatches = relatedSubject(title,names) || exactPerson(clean(root.querySelector('h1')?.text),names)
  let introSubject: string | undefined
  if (!titleMatches && !person) {
    const intro = root.querySelectorAll(
      '[itemprop="articleBody"] p, article p, .article-content p, .story-content p, #articleContent p, .content-article p, main p',
    ).filter(p=>!p.closest('aside,nav,footer,.related,.recommend,[data-nosnippet]')).slice(0,5)
      .map(p=>clean(p.text).slice(0,300))
    introSubject = names.find(name=>intro.filter(paragraph=>relatedSubject(paragraph,[name])).length >= 2)
    if (!introSubject) throw new ReadError('identity_unconfirmed')
  }
  if (eventUrl) {
    const subject = (value:string) => value.normalize('NFKC').trim().toLocaleLowerCase()
    const profile = root.querySelectorAll('.box_1').filter(box=>names.some(name=>subject(name)===subject(box.querySelector('h3')?.text || '')))
    if (!titleMatches || !title.includes('2015星光大賞') || profile.length !== 1) throw new ReadError('identity_unconfirmed')
    // 只保存主辦方檔案中的結構化數字與原刊尺碼，不快取網頁或原文。
    const facts = profile[0].structuredText.split('\n').filter(line=>/^(?:生日|身高|三圍)\s*[:：]/u.test(line.trim()))
      .flatMap(line=>parseMeasurements(line.trim()).facts.map(({raw: _raw,...fact})=>fact))
    if (facts.filter(fact=>fact.key==='birth').length!==1) throw new ReadError('identity_unconfirmed')
    return { url:eventUrl,title,readerVersion:3,lines:[],eventProfile:{year:2015,facts} }
  }
  const published = [getMeta('article:published_time'),getMeta('datePublished'),clean(root.querySelector('time[itemprop=datePublished],article time')?.getAttribute('datetime')),...nodes.map(node=>clean(node.datePublished))]
    .map(dateOnly).find(Boolean) || validDate(new URL(url).pathname.match(/(?:^|\/)((?:19|20)\d{2})(\d{2})(\d{2})(?:\/|$|\d{4,8}(?:\/|$))/)?.slice(1).join('-') || '')
  const profile: NonNullable<ArticleEvidence['profile']> = {}
  if (introSubject) profile.name = introSubject
  const words = (input: unknown) => (Array.isArray(input) ? input : [input]).map(item=>clean(item?.name || item))
    .filter(item=>item.length > 1 && item.length <= 80 && /^[\p{L}\p{M} .・·’'-]+$/u.test(item)).slice(0,6)
  if (person && (people.length === 1 || official)) {
    profile.name=clean(person.name).slice(0,80)
    const aliases = [...words(person.alternateName), ...words(person.givenName && person.familyName ? '' : person.additionalName)]
    if (aliases.length) profile.aliases = [...new Set(aliases)].join('、')
    const nationality = words(person.nationality)
    if (nationality.length) profile.nationality = nationality.join('、')
    const profession = words(person.jobTitle)
    if (profession.length) profile.background = profession.join('、')
  }
  const lines: EvidenceLine[] = []
  const issues = new Set<string>()
  const push = (text: string,layer: Layer) => {
    if (!text || !hasData.test(text)) return
    const {facts,issues: errors} = parseMeasurements(text,false)
    for (const issue of errors) issues.add(issue)
    // 只保留必要的事實片段，不保存整篇文章。每則網頁最多 20 個英文詞的原文。
    let budget = Math.max(0,20-lines.reduce((sum,line)=>sum+line.text.split(/\s+/).length,0))
    for (const fact of facts) {
      const clip = fact.raw.trim().slice(0,66)
      const count = clip.split(/\s+/).length
      const adultContext = layer==='article' && relatedSubject(text,names) && adultStage.test(text) && !youngerStage.test(text)
      if (count > budget || !clip || lines.some(line=>line.text===clip && line.adultContext===adultContext)) continue
      lines.push({text:clip,layer,adultContext}); budget-=count
      if (lines.length >= 12) break
    }
  }
  if (person) {
    push('出生日期：'+clean(person.birthDate),'structured')
    push('身高：'+heightValue(person.height),'structured')
    if (typeof person.description === 'string' && (people.length===1 || official)) push(person.description,'structured')
  }
  const meta = getMeta('og:description') || getMeta('description')
  if (titleMatches && relatedSubject(meta,names)) push(meta,'meta')
  // 東網的公開頁面以 JSON 字串提供段落，解析字串常值，無需執行網站指令碼。
  if (titleMatches && new URL(url).hostname==='hk.on.cc') {
    for (const el of root.querySelectorAll('script').filter(node=>node.rawText.includes('ONCC.Content.data')).slice(0,1)) {
      for (const match of el.rawText.matchAll(/"paragraph"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
        try {
          const text = clean(JSON.parse(match[1]))
          for (const part of text.split(/[。！？]/u)) if (relatedSubject(part,names)) push(part,'article')
        } catch { /* 只接受有效 JSON 字串 */ }
      }
    }
  }
  extractPersonBody(root,value=>relatedSubject(value,names),value=>exactPerson(value,names),
    {titleMatches,unique:people.every(node=>exactPerson(clean(node.name),names)),structured:!!person,official},push,profile)
  return { url,title,readerVersion:3,published:published || undefined,lines,issues:[...issues],profile }
}

export async function readArticle(url: string, names: string[], official: boolean) {
  try {
    const response = await articleHtml(url)
    const evidence = extractArticle(response.url,response.html,names,official)
    return { ok:true as const,evidence }
  } catch (error) {
    return { ok:false as const,reason:error instanceof ReadError ? error.message : 'network_or_timeout' }
  }
}
export function identityText(html: string) {
  const root = parse(html)
  const meta = (name: string) => clean(root.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.getAttribute('content'))
  if (gates.test(html.slice(0,400_000)) || /nosnippet|noarchive/i.test(meta('robots')) ||
      linkedNodes(root).some(node=>node.isAccessibleForFree===false || node.isAccessibleForFree==='false'))
    throw new ReadError('publisher_restricted')
  const article = root.querySelector('[itemprop=articleBody], .entry-content, article')
  const article_body_lines = (article?.querySelectorAll('p') || [])
    .filter(p=>!p.closest('aside, nav, footer, .related, .recommend, .advertisement'))
    .map(p=>clean(p.text).split(/\s+/).slice(0,8).join(' ').slice(0,80)).filter(Boolean).slice(0,3)
  return {
    article_title:clean(root.querySelector('h1')?.text || root.querySelector('title')?.text).slice(0,180),
    og_title:meta('og:title').slice(0,180),
    article_body_lines,
  }
}
export async function readSourceIdentity(url: string) {
  if (!articleAllowed(url)) return { ok:false, reason:'host_not_enabled' }
  try {
    const source = await articleHtml(url)
    return { ok:true, evidence:identityText(source.html) }
  } catch (error) {
    return { ok:false, reason:error instanceof ReadError ? error.message : 'network_or_timeout' }
  }
}
export function articleFacts(article: ArticleEvidence): (Fact & {layer:Layer;adultContext?:boolean})[] {
  if (article.eventProfile) return article.eventProfile.facts.map(fact=>({...fact,layer:'table',raw:''}))
  return article.lines.flatMap(line=>parseMeasurements(line.text,false).facts.map(fact=>({...fact,layer:line.layer,adultContext:line.adultContext})))
    .filter((fact,i,items)=>items.findIndex(value=>value.key===fact.key && value.value===fact.value && value.standard===fact.standard)===i)
}
