export const locales = {
  'zh-hant': ['繁中', 'TW'], 'zh-hans': ['簡中', 'CN'], en: ['English', 'US'], ja: ['日本語', 'JP'], ko: ['한국어', 'KR'],
  fr: ['Français', 'FR'], de: ['Deutsch', 'DE'], es: ['Español', 'ES'], th: ['ไทย', 'TH'], pt: ['Português', 'BR'],
} as const
export type Locale = keyof typeof locales
export const themes = ['時尚寫真', '明星偶像', '專業模特', '泳裝寫真', '內衣型錄', '雜誌攝影', '藝術人像', '戶外寫真', '品牌代言', '高畫質攝影']
const terminology: Record<Locale, string[]> = {
  'zh-hant': ['時裝大片／時尚專題', '明星寫真／藝人形象照', '模特兒作品集／官方模特檔案', '泳裝系列／海灘泳裝形象', '內衣品牌型錄／內衣新品形象', '雜誌封面攝影／時尚雜誌專題', '藝術肖像／棚拍人像', '戶外人像／自然光寫真', '品牌形象攝影／代言形象', '高解析度人像／攝影師作品集'],
  'zh-hans': ['时尚大片／时装专题', '明星写真／艺人官宣照', '模特卡／模特作品集', '泳装大片／泳衣新品画册', '内衣新品画册／品牌内衣型录', '杂志封面大片／时装杂志写真', '艺术肖像／棚拍人像', '户外人像／自然光写真', '品牌形象大片／品牌代言照', '高清原图人像／摄影作品集'],
  en: ['fashion editorial／runway portrait', 'celebrity photoshoot／official press portrait', 'official model portfolio／agency model book', 'swimwear campaign／resort swim catalogue', 'lingerie lookbook／lingerie brand catalogue', 'magazine cover shoot／editorial portrait', 'fine art portrait／studio portrait photography', 'outdoor portrait photography／natural light editorial', 'brand ambassador campaign／fashion campaign portraits', 'high resolution portrait photography／large format portrait'],
  ja: ['ファッション特集／ルックブック', '俳優 写真集／公式宣材写真', 'モデル 写真集／モデル事務所 プロフィール', '水着 ファッション／スイムウェア コレクション', 'ランジェリー カタログ／下着 ブランド ルックブック', '雑誌 表紙 撮影／ファッション誌 特集', 'ポートレート作品／スタジオ 人物写真', 'ロケ撮影 ポートレート／自然光 写真', 'ブランド アンバサダー／広告 ビジュアル', '高解像度 ポートレート／写真家 作品'],
  ko: ['패션 화보／시즌 룩북', '배우 공식 프로필／연예인 화보', '모델 에이전시 포트폴리오／모델 프로필', '수영복 패션 화보／수영복 컬렉션', '란제리 브랜드 룩북／속옷 카탈로그', '잡지 화보 촬영／매거진 표지', '인물 사진 작품／스튜디오 인물 사진', '야외 인물 촬영／자연광 화보', '브랜드 앰버서더 화보／광고 화보', '고해상도 인물 사진／사진작가 포트폴리오'],
  fr: ['éditorial mode／série mode', 'portrait officiel célébrité／séance photo actrice', 'portfolio mannequin agence／book mannequin', 'campagne maillots de bain／collection plage', 'catalogue lingerie／lookbook lingerie', 'couverture magazine mode／série photo magazine', 'portrait artistique／portrait studio', 'portrait extérieur／portrait lumière naturelle', 'campagne égérie marque／campagne publicitaire mode', 'portrait haute définition／portfolio photographe'],
  de: ['Modeeditorial／Mode Lookbook', 'Promi Fotoshooting／offizielles Presseporträt', 'Modelagentur Portfolio／Model Sedcard', 'Bademode Kampagne／Bademoden Kollektion', 'Dessous Katalog／Wäsche Lookbook', 'Magazin Cover Shooting／Mode Magazin Editorial', 'Künstlerisches Porträt／Studioporträt', 'Outdoor Porträt／Porträt im Tageslicht', 'Markenbotschafter Kampagne／Mode Werbekampagne', 'hochauflösendes Porträt／Fotograf Portfolio'],
  es: ['editorial de moda／lookbook de moda', 'retrato oficial celebridad／sesión fotográfica actriz', 'portafolio agencia modelos／book de modelo', 'campaña trajes de baño／colección moda playa', 'catálogo lencería／colección marca lencería', 'portada revista moda／reportaje fotográfico revista', 'retrato artístico／retrato en estudio', 'retrato al aire libre／retrato luz natural', 'embajadora de marca campaña／campaña de moda', 'retrato alta resolución／portafolio de fotografía'],
  th: ['แฟชั่นเซ็ต／ถ่ายแบบแฟชั่น', 'ภาพถ่ายดารา／ภาพโปรโมตนักแสดง', 'พอร์ตโฟลิโอนางแบบ／เอเจนซี่นางแบบ', 'แฟชั่นชุดว่ายน้ำ／คอลเลกชันชุดว่ายน้ำ', 'แคตตาล็อกชุดชั้นใน／แฟชั่นชุดชั้นในแบรนด์', 'แฟชั่นปกนิตยสาร／ถ่ายแฟชั่นนิตยสาร', 'ภาพถ่ายบุคคลศิลปะ／ภาพบุคคลสตูดิโอ', 'ภาพถ่ายบุคคลกลางแจ้ง／ถ่ายภาพแสงธรรมชาติ', 'แคมเปญแบรนด์แฟชั่น／แบรนด์แอมบาสเดอร์', 'ภาพถ่ายบุคคลความละเอียดสูง／ผลงานช่างภาพ'],
  pt: ['editorial de moda／lookbook de moda', 'retrato oficial celebridade／ensaio fotográfico atriz', 'portfólio agência modelos／book de modelo', 'campanha moda praia／coleção de biquínis', 'catálogo lingerie／coleção de lingerie', 'capa de revista moda／ensaio de revista', 'retrato artístico／retrato de estúdio', 'retrato ao ar livre／retrato luz natural', 'campanha embaixadora da marca／campanha publicitária moda', 'retrato em alta resolução／portfólio de fotografia'],
}
export const sources = ['commons', 'brave', 'serper', 'serpapi'] as const
export type Source = typeof sources[number]
export const sourceNames: Record<Source, string> = { commons:'Wikimedia Commons', brave:'Brave', serper:'Google Serper', serpapi:'SerpApi' }
export type Mode = 'smart' | 'favorite' | 'fresh' | 'balanced' | 'custom'
export const modes: Record<Mode, string> = { smart:'智慧推薦', favorite:'最愛優先', fresh:'新鮮探索', balanced:'全球均衡', custom:'自訂搜尋' }
export type Settings = { topics: number[]; languages: Locale[]; providers: Source[]; target: number; imageCount?:number; maxCalls: number; q: string; mode: Mode; minEdge: number; region: string }
export type Task = { query: string; locale: Locale; country: string; topic: number; source: Source; page: number; cursor?: number }
export type Preference = { scores: Record<string, number>; recent: Record<string, number>; blocked: string[]; locked: string[]; paused: boolean; ratios: number[] }
export const preferenceWeights = { favorite:10, search:8, person:8, series:6, zoom:3, revisit:3, view:1, dislike:-10 } as const
export const defaultPreference = (): Preference => ({ scores:{}, recent:{}, blocked:[], locked:[], paused:false, ratios:[70,20,10] })
export const defaultSettings = (): Settings => ({ topics:[0,1,2,3,4,5,6,7,8,9], languages:['zh-hant','en','ja','ko'], providers:['commons','brave'], target:100, imageCount:50, maxCalls:12, q:'', mode:'smart', minEdge:0, region:'' })
export function learn(p: Preference, action: keyof typeof preferenceWeights, key: string, item: string, now = Date.now()) {
  const event = JSON.stringify([action,key,item])
  if (p.paused || p.locked.includes(key) || (p.recent[event] != null && now - p.recent[event] < 300_000)) return
  p.scores[key] = Math.min(100, Math.max(-100, (p.scores[key] || 0) + preferenceWeights[action]))
  p.recent = { ...Object.fromEntries(Object.entries(p.recent).filter(([, at]) => now - at < 300_000)), [event]:now }
}
export function plan(settings: Settings, pref: Preference): Task[] {
  const topics = [...settings.topics]
  if (settings.mode !== 'balanced' && settings.mode !== 'custom') {
    const direction = settings.mode === 'fresh' ? -1 : 1
    topics.sort((a,b) => direction * ((pref.scores['topic:'+b] || 0) - (pref.scores['topic:'+a] || 0)))
    if (settings.mode === 'smart' && topics.length > 2) {
      const [known, nearby, novel] = [topics.slice(0, Math.ceil(topics.length/2)), topics.slice(Math.ceil(topics.length/2), -1), topics.slice(-1)]
      const groups = [known, nearby, novel]
      const weight = pref.ratios.map(value => Math.max(0, value) / (pref.ratios.reduce((a,b)=>a+Math.max(0,b),0) || 100))
      const used = groups.map(()=>0)
      topics.length = 0
      while (groups.some(group=>group.length)) {
        const group = groups.map((group,index)=>({ index, priority:group.length ? (topics.length+1)*(weight[index] || 0)-used[index] : -Infinity }))
          .sort((a,b)=>b.priority-a.priority)[0].index
        topics.push(groups[group].shift()!)
        used[group]++
      }
    }
  }
  const tasks: Task[] = []
  for (const variant of [0,1]) for (const [index, topic] of topics.entries()) {
    const languages = [...settings.languages.slice(index % settings.languages.length), ...settings.languages.slice(0,index % settings.languages.length)]
    for (const locale of languages) {
      const phrase = terminology[locale][topic]?.split('／')[variant]
      const query = settings.mode === 'custom' && settings.q ? settings.q : [settings.q, phrase].filter(Boolean).join(' ')
      if (!query) continue
      for (const source of settings.providers) tasks.push({ query, locale, country:settings.region || locales[locale][1], topic, source, page:1 })
    }
  }
  return [...new Map(tasks.map(t => [JSON.stringify([t.query,t.locale,t.country,t.source]),t])).values()]
}

const directions: [RegExp, number][] = [
  [/時尚|時裝|lookbook|fashion|แฟชั่น|ファッション|패션/i,0], [/明星|偶像|藝人|celebrity|俳優|연예인/i,1],
  [/模特|portfolio|model agency|モデル|에이전시/i,2], [/泳裝|泳衣|swimwear|bikini|水着|수영복/i,3],
  [/內衣|内衣|lingerie|ランジェリー|란제리/i,4], [/雜誌|杂志|magazine|雑誌|잡지/i,5],
  [/藝術|艺术|fine art|studio|棚拍/i,6], [/戶外|户外|自然光|outdoor|location|야외/i,7],
  [/品牌|代言|campaign|アンバサダー/i,8], [/高畫質|高解析|4k|高清|high.resolution/i,9],
]
const regions: [RegExp, Locale][] = [[/日本|日文|japan|日本語/i,'ja'],[/韓國|韩国|韓文|korea|한국/i,'ko'],
  [/繁中|台灣|臺灣|香港/i,'zh-hant'],[/簡中|简中|中國大陸|中国大陆/i,'zh-hans'],[/泰國|泰国|thailand|ไทย/i,'th'],
  [/法國|法国|france|français/i,'fr'],[/德國|德国|germany|deutsch/i,'de'],[/西班牙|spain|español/i,'es'],
  [/巴西|brazil|português/i,'pt'],[/英語|英文|english/i,'en']]
export function suggestDirection(q:string): Partial<Settings> {
  const topics=directions.filter(([pattern])=>pattern.test(q)).map(([,key])=>key)
  const languages=regions.filter(([pattern])=>pattern.test(q)).map(([,locale])=>locale)
  return { ...(topics.length?{topics}:{}), ...(languages.length?{languages,region:languages.length===1?locales[languages[0]][1]:''}:{}),
    ...(/高畫質|高解析|高清|high.resolution|4k/i.test(q)?{minEdge:2048}:{}) }
}
