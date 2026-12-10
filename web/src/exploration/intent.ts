export const engines = { smart: '智慧搜尋', google: 'Google 搜尋', brave: 'Brave 搜尋', dual: '雙引擎搜尋' } as const
export type Engine = keyof typeof engines
export const depths = { quick: '快速探索', deep: '深度探索', custom: '自訂探索' } as const
export type Depth = keyof typeof depths
export const aims = { mixed:'相簿與照片', web:'人物與來源', images:'照片' } as const
export type Aim = keyof typeof aims
export const scopes={web:'全網',instagram:'Instagram',threads:'Threads'} as const
export type SearchScope=keyof typeof scopes
export type Provider = 'serper' | 'brave' | 'commons'
export type Kind = 'web' | 'images'
export type Job = { provider: Provider; kind: Kind; query: string; page?: number }
export type Target = { person: string; brand: string; country: string; language: string }
export type Intent = Target & { query:string; pageTitle?:string; scope?:SearchScope; topics:string[]; aim:Aim; minEdge:number; complete:boolean; period:'new'|'classic'|''; excludes:string[] }

const regions: Array<[RegExp,string,string]> = [
  [/台灣|臺灣|台湾|\btaiwan\b/iu,'TW','zh-hant'], [/日本|\bjapan(?:ese)?\b/iu,'JP','jp'],
  [/韓國|韩国|\bkorea(?:n)?\b/iu,'KR','ko'], [/香港|\bhong kong\b/iu,'HK','zh-hant'],
  [/泰國|泰国|\bthailand\b/iu,'','th'], [/越南|\bvietnam\b/iu,'VN','vi'],
  [/美國|美国|\b(?:usa|united states)\b/iu,'US','en'], [/法國|法国|\bfrance\b/iu,'FR','fr'],
  [/巴西|\bbrazil\b/iu,'BR','pt-br'],
]
export const subjectPatterns = {
  cheer: /啦啦隊|啦啦队|cheerleaders?|cheer team|プロ野球チア|치어리더|passion sisters|rakuten girls|fubon angels|uni[- ]girls/iu,
  editorial: /時尚|时尚|高級訂製|fashion|editorial|モード|패션/iu,
  portrait: /寫真|写[真照]|人像|portrait|photoshoot|photo shoot|화보|グラビア/iu,
  book: /寫真(?:集|套書)|写真集|作品集|photobook|photo book|圖輯|作品輯/iu,
  magazine: /雜誌|杂志|封面|magazine|vogue|harper.s bazaar|エディトリアル/iu,
  portfolio: /攝影師|摄影师|個人相簿|portfolio|photographer/iu,
  campaign: /品牌|代言|形象照|campaign|lookbook/iu,
  sports: /比賽|賽事|球賽|運動|sports|match day/iu,
  news: /新聞|新闻|報導|記者會|press conference|news report/iu,
  crowd: /觀眾|观众|群眾|群衆|人群|crowd|spectators|audience/iu,
  street: /街景|街拍|観光|觀光|觀光景點|旅行|street|travel|tourism/iu,
  archive: /歷史|历史|典藏|檔案|史料|archive|historical/iu,
  event: /活動|活动|走秀|時裝週|event|fashion week|runway/iu,
  video: /截圖|截图|影片|視頻|影片截圖|video|screenshot|still frame/iu,
  catalog: /商品|型錄|型录|產品|目錄|product catalog|catalogue|collage|拼貼/iu,
  studio: /棚拍|攝影棚|布景|studio|studio portrait/iu,
  indoor: /室內|室内|indoor|in a room/iu,
  outdoor: /室外|戶外|户外|outdoor|outside/iu,
  swim: /泳裝|泳装|泳衣|比基尼|bikini|swimwear|水着/iu,
} satisfies Record<string,RegExp>

const clean = (value: string, max = 160) => value.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max)

export function parseIntent(input:string, target:Target, aim:Aim):Intent {
  const query = clean(input)
  const tagged = (label:RegExp) => clean(query.match(label)?.[1] || '',70)
  const person = clean(target.person,70) || tagged(/(?:人物|藝人|演員|person|model)\s*[:：]\s*[「"']?([^」"'，,;；\n]{2,45})/iu) ||
    (query.match(/^[「『“"]([^」』”"]{2,35})[」』”"]\s*(?:的|寫真|相簿|profile|photobook|portrait)/iu)?.[1] || '')
  const brand = clean(target.brand,70) || tagged(/(?:品牌|brand)\s*[:：]\s*[「"']?([^」"'，,;；\n]{2,45})/iu) ||
    (query.match(/\b(?:CHANEL|Dior|Gucci|Prada|Burberry|Louis Vuitton|Saint Laurent|Nike|Adidas)\b/iu)?.[0] || '')
  const region = regions.find(([regex])=>regex.test(query))
  const inferred = /[ぁ-ヿ]/u.test(query) ? 'jp' : /[가-힣]/u.test(query) ? 'ko' :
    /[ก-๛]/u.test(query) ? 'th' : /[\u3400-\u9fff]/u.test(query) ? (/[队摄杂专]/u.test(query) && !/[隊攝雜專]/u.test(query) ? 'zh-hans' : 'zh-hant') : 'en'
  const minEdge = /4k|3840/iu.test(query) ? 3840 : /2k|2048/iu.test(query) ? 2048 :
    /1080|高畫質|高解析|高清|high.resolution/iu.test(query) ? 1080 : 0
  const topics = Object.entries(subjectPatterns).filter(([,pattern])=>pattern.test(query)).map(([key])=>key)
  return {query,person,brand,country:target.country || region?.[1] || '', language:target.language || region?.[2] || inferred,
    topics,aim,minEdge,complete:/完整|全套|全本|official photobook|full (?:album|gallery)|complete/iu.test(query),
    period:/最新|近期|今年|最新刊|recent|latest/iu.test(query) ? 'new' : /經典|经典|復古|classic|vintage/iu.test(query) ? 'classic' : '',
    excludes:[...query.matchAll(/(?:排除|不要|不含|exclude)\s*[「"']?([^，,。；;」"'\s]{2,24})/giu)].map(value=>value[1])}
}

export function possiblePersonMention(intent:Intent) {
  if (intent.person) return intent.person
  return intent.query.match(/^(?:搜尋|尋找)?\s*([\p{Script=Han}]{2,4}?)(?:的|最新|完整|官方|正式)?\s*(?:寫真集|寫真|相簿|人物資料|身高|出生日期)/u)?.[1] ||
    intent.query.match(/^([\p{Lu}][\p{L}'’-]+(?: [\p{Lu}][\p{L}'’-]+){1,3}) (?:official |full )?(?:profile|portrait|photo album|photobook)/u)?.[1] || ''
}

function phrase(s:string) { return /\s/.test(s) ? '"' + s.replace(/"/g,'') + '"' : s }
export function queryFor(intent:Intent, kind:Kind, phase:number) {
  const explicit = [intent.pageTitle,intent.person,intent.brand].filter((value):value is string=>!!value && !intent.query.toLowerCase().includes(value.toLowerCase())).map(phrase)
  const raw = intent.query.replace(/^(?:請幫我|幫我|請)?\s*(?:搜尋|找出|尋找|找找|想找|search for|find)\s*/iu,'')
  const site=intent.scope==='instagram' ? 'site:instagram.com' : intent.scope==='threads' ? '(site:threads.com OR site:threads.net)' : ''
  const base = [raw,...explicit,site].filter(Boolean).join(' ')
  if (phase === 0) return base
  const group = intent.language.startsWith('zh') ? 'zh' : intent.language
  const direction = {
    zh:{ web: intent.topics.includes('book')?'正式寫真集':intent.aim==='web' && intent.person?'官方人物檔案':'官方照片 相簿', images:intent.topics.includes('editorial')?'攝影作品':'人像圖輯' },
    jp:{ web:'公式 写真集', images:'撮り下ろし' }, ko:{ web:'공식 화보집', images:'화보 촬영' },
    en:{ web: intent.aim==='web' && intent.person?'official biography':'official photo gallery', images:'portrait photo series' },
  }[group] || {web:'official photo gallery',images:'photo series'}
  if (phase === 1) return [base,direction[kind]].join(' ')
  // 下一輪從已確認的主題調整搜尋方式，維持使用者明示的對象、地區及排除條件。
  const suffix = phase % 2 === 0
    ? (group === 'zh' ? '攝影系列' : 'photo gallery')
    : (group === 'zh' ? '攝影專題' : 'photography feature')
  return kind === 'images' ? base : [base,suffix].join(' ')
}

export function limitFor(depth:Depth, count:number) {
  return depth==='quick' ? 3 : depth==='deep' ? 10 : Math.min(50,Math.max(1,Math.floor(Number(count) || 1)))
}
