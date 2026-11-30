// V3.0 本機 AI 全球寫真探索代理人
// 本機 AI（可選）只負責「理解需求 → 產生受限制的 JSON 計畫」；實際搜尋、網站檢查、畫質確認都由後端工具執行，
// 結果全部來自工具回傳的真實資料，模型不能自行產生網站或成果。
import { reactive } from 'vue'
import { agentCall, freeCall, gwCall } from './api'
import { aiChat, aiState } from './ai'

export type Task = 'find' | 'discover' | 'images' | 'repair' | 'check' | 'organize' | 'library' | 'stock'
export type Mode = 'quick' | 'deep' | 'custom'
export const MODE_CALLS: Record<Mode, number> = { quick: 3, deep: 10, custom: 5 }
export const FREE_LABEL: Record<string, string> = { A: '完整免費公開瀏覽', B: '部分免費公開瀏覽', C: '免費試閱', D: '需要免費註冊或登入', E: '需要付費', F: '來源失效或尚未確認' }

export interface Plan { task: Task; regions: string[]; themes: string[]; hq: boolean; nologin: boolean; extra: string[]; parsedBy: 'ai' | 'rules'; q: string }
export interface Step { key: string; label: string; state: 'pending' | 'running' | 'done' | 'skipped' | 'error'; detail: string }
export interface LogItem { tool: string; args: string; ok: boolean; ms: number; summary: string }
export interface Card {
  id: string; kind: 'site' | 'image' | 'source' | 'group'; title: string; sub: string; url: string; host: string; thumb: string;
  level?: string; levelLabel?: string; evidence?: string[]; images?: number; quality?: string; edge?: number; login?: boolean;
  sample?: { url: string; w: number | null; alt?: string }[]; status?: string; sourceId?: number; photoIds?: number[]; theme?: string; added?: boolean; albumId?: number; note?: string
}
export interface Run {
  id: number; prompt: string; mode: Mode; maxCalls: number; plan: Plan | null; steps: Step[]; log: LogItem[]; cards: Card[]; queries: string[];
  stats: { sites: number; albums: number; photos: number; api: number; pages: number; ms: number }; excluded: Record<string, number>;
  status: 'running' | 'paused' | 'stopped' | 'done' | 'error'; summary: string; error: string; startedAt: number
  // V3.2：目前使用的搜尋來源、剩餘額度、自動切換紀錄、離線備援
  engine: string; quota: any; switches: { at: number; from: string; reason: string; to: string }[]; dead: string[]; done: string[]
  offline: boolean; fallback: { google: { q: string; url: string }[]; resetAt: string } | null
}

export const agent = reactive({ runs: [] as Run[], usage: null as any })
let runSeq = 0
const control = { stop: false, pause: false, resume: null as null | (() => void) }

// ── 1. 需求解析：規則（一定可用）＋ 本機 AI（已載入時）──
const REGION_RE: [RegExp, string][] = [[/日本|日系|japan|japanese|東京/i, 'jp'], [/韓國|韓系|korea|korean|首爾/i, 'kr'], [/台灣|臺灣|taiwan/i, 'tw'],
  [/泰國|thai/i, 'th'], [/巴西|brazil/i, 'br'], [/歐美|美國|歐洲|西方|western|usa|europe/i, 'west'], [/全球|世界|國際|global|world/i, 'global']]
const THEME_RE: [RegExp, string][] = [[/泳裝|泳衣|swim/i, 'swimwear'], [/比基尼|bikini/i, 'bikini'], [/內衣|lingerie|ランジェリー/i, 'lingerie'], [/時尚|fashion|服裝/i, 'fashion'],
  [/lookbook|型錄/i, 'lookbook'], [/雜誌|magazine/i, 'magazine'], [/活動|攝影會|走秀|展覽|show|event/i, 'event'], [/寫真|写真|gravure|グラビア/i, 'gravure']]
export function parseRules(q: string): Plan {
  const task: Task = /unsplash|pixabay|openverse|commons|維基|internet archive|典藏|圖庫|收藏集|免費圖片|免費照片|高畫質圖片/i.test(q) ? 'stock' : /修復|修理|repair/i.test(q) ? 'repair' : /(檢查|查看).{0,8}(失效|來源|網站)|失效.{0,6}來源/.test(q) ? 'check'
    : /整理.{0,10}(照片|搜尋到|圖片)|照片.{0,4}整理/.test(q) ? 'organize' : /發掘|新網站|未收錄|尚未收錄|沒收錄|新的.{0,6}(網站|來源)|新來源/.test(q) ? 'discover'
    : /資料庫|已收錄|我的收藏|庫裡/.test(q) ? 'library'
    : /(圖片|照片)/.test(q) && !/(相簿|寫真集|網站|lookbook|作品集|專輯)/i.test(q) ? 'images' : 'find'
  const regions = [...new Set(REGION_RE.filter(([re]) => re.test(q)).map(([, k]) => k))]
  let themes = [...new Set(THEME_RE.filter(([re]) => re.test(q)).map(([, k]) => k))]
  if (!themes.length) themes = ['gravure', 'fashion']
  return { task, regions: regions.length ? regions : task === 'discover' ? ['jp', 'kr', 'global'] : ['global'], themes, hq: /高畫質|高解析|4k|2k|大圖/i.test(q), nologin: /不需要登入|免登入|不用登入|無須登入|免費/.test(q), extra: [], parsedBy: 'rules', q }
}
const TASKS: Task[] = ['find', 'discover', 'images', 'repair', 'check', 'organize', 'library', 'stock']
const REGIONS = ['jp', 'kr', 'tw', 'th', 'br', 'west', 'global']
const THEMES = ['swimwear', 'bikini', 'lingerie', 'fashion', 'lookbook', 'magazine', 'event', 'gravure']
async function parseWithAi(q: string, base: Plan): Promise<Plan> {
  if (aiState.status !== 'ready') return base
  try {
    const t = await aiChat([{ role: 'system', content: `你是寫真搜尋規劃器。只輸出一個 JSON 物件，不要其他文字。格式：
{"task":"find|discover|images|repair|check|organize|library|stock","regions":["jp|kr|tw|th|br|west|global"],"themes":["swimwear|bikini|lingerie|fashion|lookbook|magazine|event|gravure"],"hq":true/false,"nologin":true/false,"keywords":["最多3個英文或當地語言的攝影主題搜尋詞"]}
規則：不要輸出人名、網站名稱或網址；不要虛構任何搜尋結果。` }, { role: 'user', content: q }], 220)
    const j = JSON.parse(t.match(/\{[\s\S]*\}/)?.[0] || '{}')
    const pick = (arr: any, allow: string[]) => (Array.isArray(arr) ? arr.map(String).filter((x) => allow.includes(x)) : [])
    const kw = (Array.isArray(j.keywords) ? j.keywords : []).map(String).map((s: string) => s.trim())
      .filter((s: string) => s.length > 1 && s.length < 60 && !/https?:|www\.|\.com|\.jp/i.test(s) && !/nude|naked|leak|流出|未成年|teen/i.test(s)).slice(0, 3)
    const r = pick(j.regions, REGIONS), th = pick(j.themes, THEMES)
    return { ...base, task: TASKS.includes(j.task) && base.task === 'find' ? j.task : base.task, regions: r.length ? [...new Set([...base.regions.filter((x) => x !== 'global'), ...r])] : base.regions,
      themes: th.length && base.themes.join() === 'gravure,fashion' ? th : base.themes, hq: base.hq || j.hq === true, nologin: base.nologin || j.nologin === true, extra: kw, parsedBy: 'ai' }
  } catch { return base }
}

// ── 2. 多國語言搜尋詞（偏向完整相簿／Lookbook／攝影專題，而不是單張圖）──
const WORD: Record<string, Record<string, string>> = {
  swimwear: { ja: '水着', ko: '수영복', zh: '泳裝', en: 'swimwear', th: 'ชุดว่ายน้ำ', pt: 'moda praia' },
  bikini: { ja: 'ビキニ', ko: '비키니', zh: '比基尼', en: 'bikini', th: 'บิกินี่', pt: 'biquíni' },
  lingerie: { ja: 'ランジェリー', ko: '란제리', zh: '內衣', en: 'lingerie', th: 'ชุดชั้นใน', pt: 'lingerie' },
  fashion: { ja: 'ファッション', ko: '패션', zh: '時尚', en: 'fashion', th: 'แฟชั่น', pt: 'moda' },
  lookbook: { ja: 'ルックブック', ko: '룩북', zh: 'Lookbook', en: 'lookbook', th: 'lookbook', pt: 'lookbook' },
  magazine: { ja: '雑誌 撮り下ろし', ko: '잡지 화보', zh: '雜誌 專題 攝影', en: 'magazine editorial', th: 'นิตยสาร ถ่ายแบบ', pt: 'editorial revista' },
  event: { ja: '撮影会', ko: '촬영회', zh: '攝影會', en: 'fashion show', th: 'แฟชั่นโชว์', pt: 'desfile' },
  gravure: { ja: 'グラビア', ko: '화보', zh: '寫真', en: 'photoshoot', th: 'ถ่ายแบบ', pt: 'ensaio fotográfico' },
}
const THEME_EXTRA: Record<string, string[]> = { swimwear: ['swimsuit', 'swim', 'bikini', 'ビキニ', 'スイムウェア', '비키니', '比基尼', '泳衣', 'beachwear', 'biquíni'], bikini: ['swim', '水着', '泳裝'],
  lingerie: ['bra', 'underwear', '下着', 'インナー', '속옷', '内衣', 'lencería'], fashion: ['runway', 'collection', 'コレクション', '컬렉션', 'editorial'], lookbook: ['ルックブック', '룩북', 'look book'],
  magazine: ['vogue', 'elle', 'harper', 'グラビア', '화보', 'editorial'], event: ['runway', 'week', 'ショー', '쇼'], gravure: ['グラビア', '写真集', '화보', '寫真', 'photoshoot', 'editorial'] }
const PATTERNS: Record<string, string[]> = {
  ja: ['{t} ブランド ルックブック', '{t} 撮影 オフショット 写真', '{t} コレクション キャンペーン ビジュアル', '{t} 写真 ギャラリー 公式'],
  ko: ['{t} 화보 공개', '{t} 룩북 컬렉션', '{t} 브랜드 화보 촬영'],
  zh: ['{t} 品牌 形象照 Lookbook', '{t} 攝影 相簿 公開', '{t} 時尚 攝影 專題'],
  en: ['{t} lookbook {y}', '{t} campaign photoshoot gallery', '{t} editorial photo gallery', '{t} collection lookbook photos'],
  th: ['{t} ถ่ายแบบ แกลเลอรี่', '{t} lookbook'], pt: ['{t} ensaio galeria', '{t} lookbook campanha'],
}
const DISCOVER_PATTERNS: Record<string, string[]> = {
  ja: ['{t} フォトグラファー 作品 撮影', '{t} 撮り下ろし 写真 公開'], ko: ['{t} 사진작가 포트폴리오', '{t} 화보 촬영 공개'],
  zh: ['{t} 攝影師 作品集', '{t} 攝影 作品 公開'], en: ['{t} photographer portfolio', '{t} magazine editorial story', 'independent {t} photography magazine'],
  th: ['{t} ช่างภาพ ผลงาน'], pt: ['{t} fotógrafo portfólio'],
}
const REG: Record<string, { langs: string[]; country: string; lang: Record<string, string>; enWord: string }> = {
  jp: { langs: ['ja', 'en'], country: 'JP', lang: { ja: 'jp', en: 'en' }, enWord: 'japanese' },
  kr: { langs: ['ko', 'en'], country: 'KR', lang: { ko: 'ko', en: 'en' }, enWord: 'korean' },
  tw: { langs: ['zh', 'en'], country: 'TW', lang: { zh: 'zh-hant', en: 'en' }, enWord: 'taiwan' },
  th: { langs: ['th', 'en'], country: 'ALL', lang: { th: 'th', en: 'en' }, enWord: 'thai' },
  br: { langs: ['pt', 'en'], country: 'BR', lang: { pt: 'pt-br', en: 'en' }, enWord: 'brazilian' },
  west: { langs: ['en'], country: 'US', lang: { en: 'en' }, enWord: '' },
  global: { langs: ['en'], country: 'ALL', lang: { en: 'en' }, enWord: '' },
}
const NEG: Record<string, string> = { ja: ' -コスプレ -まとめ', ko: ' -코스프레', zh: ' -cosplay', en: ' -cosplay -anime', th: '', pt: '' }
export interface Q { q: string; country: string; lang: string }
export function buildQueries(p: Plan): Q[] {
  const y = String(new Date().getFullYear())
  const themes = p.themes.slice(0, 3)
  const lists: Q[][] = []
  for (const r of p.regions) {
    const R = REG[r] || REG.global
    for (const l of R.langs) {
      const list: Q[] = []
      const PT = p.task === 'discover' ? DISCOVER_PATTERNS : PATTERNS
      for (const pat of PT[l] || PT.en) for (const t of themes) {
        let q = pat.replace('{t}', WORD[t]?.[l] || WORD[t]?.en || t).replace('{y}', y)
        if (l === 'en' && R.enWord) q = `${R.enWord} ${q}`
        if (p.task === 'find' && (l === 'en')) q = q.replace('photoshoot gallery', 'photoshoot full gallery')
        list.push({ q: q + (NEG[l] || ''), country: R.country, lang: R.lang[l] || 'en' })
      }
      lists.push(list)
    }
  }
  for (const k of p.extra) lists.push([{ q: k + ' -cosplay', country: (REG[p.regions[0]] || REG.global).country, lang: 'en' }])
  // 交錯排列：每個地區／語言輪流，前幾次請求就涵蓋所有地區
  const out: Q[] = [], seen = new Set<string>()
  for (let i = 0; out.length < 40; i++) {
    let any = false
    for (const l of lists) if (l[i]) { any = true; if (!seen.has(l[i].q)) { seen.add(l[i].q); out.push(l[i]) } }
    if (!any) break
  }
  return out
}

// ── 工具呼叫（每次都記錄到工具執行紀錄）──
async function waitIfPaused(run: Run) {
  if (control.stop) throw new Error('__stopped__')
  if (control.pause) { run.status = 'paused'; await new Promise<void>((r) => { control.resume = r }); run.status = 'running'; if (control.stop) throw new Error('__stopped__') }
}
const METERED = ['unsplash', 'pixabay', 'brave_images']
async function tool(run: Run, name: string, args: any, summarize: (d: any) => string, via: 'agent' | 'free' = 'agent') {
  await waitIfPaused(run)
  const t0 = Date.now()
  const short = JSON.stringify(args, (k, v) => (k === 'images' || k === 'items' || k === 'photo_ids' ? `[${v.length}]` : typeof v === 'string' && v.length > 80 ? v.slice(0, 80) + '…' : v))
  let r: any
  try { r = await (via === 'free' ? freeCall : agentCall)('tool', { name, args }) } catch (e: any) { r = { ok: false, error: e.message } }
  const api = r?.data?.per_engine ? METERED.reduce((a, k) => a + (r.data.per_engine[k]?.calls || 0), 0) : r?.data?.api_calls || 0
  run.stats.api += api
  run.log.unshift({ tool: name, args: short, ok: !!r?.ok, ms: r?.ms ?? Date.now() - t0, summary: r?.ok ? summarize(r.data) : `失敗：${r?.error || '未知錯誤'}` })
  run.stats.ms = Date.now() - run.startedAt
  if (!r?.ok) { const e: any = new Error(r?.error || '工具失敗'); e.kind = r?.kind; throw e }
  return r.data
}
function step(run: Run, key: string, state: Step['state'], detail = '') {
  const s = run.steps.find((x) => x.key === key)
  if (s) { s.state = state; if (detail) s.detail = detail }
  run.stats.ms = Date.now() - run.startedAt
}
const STEPS: Record<string, [string, string][]> = {
  find: [['analyze', '分析需求及攝影類型'], ['keywords', '產生多國語言搜尋關鍵字'], ['search', '搜尋相關網站及公開相簿'], ['free', '確認是否可免費完整瀏覽'],
    ['album', '分析公開相簿結構'], ['quality', '確認圖片數量及畫質'], ['exclude', '排除重複及無效來源'], ['organize', '整理寫真集與推薦網站']],
  stock: [['analyze', '分析需求及攝影類型'], ['source', 'AI 判斷適合的免費圖庫'], ['keywords', '產生多國語言搜尋關鍵字'], ['search', '搜尋免費圖庫'],
    ['exclude', '排除重複、插畫、未成年及不適當內容'], ['organize', '依攝影師整理成虛擬寫真集']],
  images: [['analyze', '分析需求及攝影類型'], ['keywords', '產生多國語言搜尋關鍵字'], ['search', '免費圖庫優先搜尋，不足再由 Brave 補充'], ['exclude', '排除重複及不適當內容'], ['organize', '依來源網站整理']],
  repair: [['analyze', '分析需求'], ['library', '查詢目前來源狀態'], ['repair', '自動偵測 RSS／Sitemap 並修復'], ['verify', '確認修復結果'], ['organize', '整理修復報告']],
  check: [['analyze', '分析需求'], ['library', '查詢目前來源狀態'], ['organize', '列出失效來源與修復建議']],
  organize: [['analyze', '分析需求'], ['library', '讀取已搜尋到的照片'], ['dedupe', '照片去重'], ['group', '依來源網站／主題分組'], ['organize', '整理成可建立的寫真集']],
  library: [['analyze', '分析需求'], ['library', '查詢既有資料庫'], ['organize', '整理結果']],
}

export function newRun(prompt: string, mode: Mode, customCalls: number): Run {
  const run: Run = reactive({
    id: ++runSeq, prompt, mode, maxCalls: mode === 'custom' ? Math.max(1, Math.min(50, customCalls)) : MODE_CALLS[mode], plan: null, steps: [], log: [], cards: [], queries: [],
    stats: { sites: 0, albums: 0, photos: 0, api: 0, pages: 0, ms: 0 }, excluded: {}, status: 'running', summary: '', error: '', startedAt: Date.now(),
    engine: '', quota: null, switches: [], dead: [], done: [], offline: false, fallback: null,
  }) as Run
  agent.runs.unshift(run)
  return run
}
export function pauseRun() { control.pause = true }
export function resumeRun() { control.pause = false; control.resume?.(); control.resume = null }
export function stopRun() { control.stop = true; control.pause = false; control.resume?.(); control.resume = null }
export async function refreshUsage() { try { agent.usage = await gwCall('status') } catch { /* 略過 */ } }

// ── 搜尋閘道：總請求數（所有引擎合計）受模式上限控制；同一次探索不重複相同查詢；
//    非 Brave 來源的結果在本分頁暫存 1 小時（Brave 方案沒有儲存權，不暫存）；額度不足時自動切換來源 ──
const SW_REASON: Record<string, string> = { daily_cap: '已達今日上限', monthly_cap: '已達本月上限', total_cap: '免費額度已用完', no_key: '未設定金鑰', disabled: '已停用',
  not_confirmed: '未確認為免費專案', quota: '官方額度不足', auth: '金鑰無效或無權限', network: '連線失敗', http: '服務暫時無法使用' }
const SESSION_TTL = 3600e3
function cacheGet(k: string) { try { const v = JSON.parse(sessionStorage.getItem('wp-gw:' + k) || 'null'); return v && Date.now() - v.at < SESSION_TTL ? v.d : null } catch { return null } }
function cacheSet(k: string, d: any) { try { if (d.provider !== 'brave') sessionStorage.setItem('wp-gw:' + k, JSON.stringify({ at: Date.now(), d })) } catch { /* 空間不足略過 */ } }
export async function gwSearch(run: Run, kind: 'web' | 'images' | 'context', args: any): Promise<any> {
  await waitIfPaused(run)
  const key = `${kind}|${args.q}|${args.country || ''}|${args.lang || ''}`
  if (run.done.includes(key)) return { ok: true, duplicate: true, results: [], items: [], sources: [], api_calls: 0 }
  run.done.push(key)
  const hit = cacheGet(key)
  if (hit) { run.log.unshift({ tool: `search_${kind}`, args: args.q, ok: true, ms: 0, summary: `使用本分頁 1 小時內的快取（${hit.name}，不消耗額度）` }); return { ...hit, cached: true, api_calls: 0 } }
  if (run.stats.api >= run.maxCalls) return { ok: false, budget: true, api_calls: 0 }
  const t0 = Date.now()
  let r: any
  try { r = await gwCall('search', { kind, ...args, exclude: run.dead }) } catch (e: any) { r = { ok: false, all_unavailable: true, switched: [{ provider: 'gateway', name: '搜尋閘道', reason: 'network', message: e.message }] } }
  run.stats.api += r.api_calls || 0
  for (const sw of r.switched || []) {
    if (!run.dead.includes(sw.provider) && sw.reason !== 'network' && sw.reason !== 'http') run.dead.push(sw.provider)
    if (!run.switches.some((x) => x.from === sw.name)) run.switches.push({ at: Date.now(), from: sw.name, reason: SW_REASON[sw.reason] || sw.message, to: r.ok ? r.name : '本機資料庫與已驗證來源' })
  }
  if (r.ok) { run.engine = r.name; run.quota = r.quota; cacheSet(key, r) }
  const n = kind === 'web' ? r.results?.length : kind === 'images' ? r.items?.length : r.sources?.length
  run.log.unshift({ tool: `search_${kind}`, args: args.q, ok: !!r.ok, ms: Date.now() - t0,
    summary: r.ok ? `${r.name}：${n} 筆${r.switched?.length ? `（已自動切換，略過 ${r.switched.map((x: any) => x.name).join('、')}）` : ''}` : `外部搜尋來源皆不可用：${(r.switched || []).map((x: any) => `${x.name} ${SW_REASON[x.reason] || x.message}`).join('、')}` })
  run.stats.ms = Date.now() - run.startedAt
  if (!r.ok && r.all_unavailable) { run.offline = true; run.fallback ||= { google: [], resetAt: r.daily_reset_at || '' } }
  return r
}
const SITE_HOME: Record<string, string> = { 'commons.wikimedia.org': 'https://commons.wikimedia.org/', 'archive.org': 'https://archive.org/details/image', 'api.openverse.org': 'https://openverse.org/' }
function siteHome(u: string) { try { const h = new URL(u).hostname; return SITE_HOME[h] || new URL(u).origin + '/' } catch { return '' } }
const switchNote = (run: Run) => run.switches.length ? `正在切換搜尋來源：${run.switches.map((x) => `${x.from}（${x.reason}）`).join('、')} → ${run.engine || '本機資料庫'}` : ''

// ── 所有外部搜尋來源都不可用：改用本機資料庫及已驗證來源，並提供 Google 手動搜尋與匯入 ──
async function offlineFallback(run: Run, plan: Plan, qs: { q: string }[]) {
  run.fallback = { google: qs.slice(0, 4).map((x) => ({ q: x.q, url: `https://www.google.com/search?q=${encodeURIComponent(x.q)}` })), resetAt: run.fallback?.resetAt || '' }
  const word = (WORD[plan.themes[0]] || {}).zh || plan.themes[0] || ''
  const [src, ph] = await Promise.all([
    tool(run, 'search_library', { what: 'sources', limit: 200 }, (d) => `${d.sources.length} 個已收錄來源`).catch(() => ({ sources: [] })),
    tool(run, 'search_library', { what: 'photos', q: word, limit: 60 }, (d) => `${d.photos.length} 張已收錄照片`).catch(() => ({ photos: [] })),
  ])
  const ok = (src.sources || []).filter((s: any) => s.enabled && ['ok', 'ok_no_new'].includes(s.status))
  run.cards = [
    ...ok.filter((s: any) => s.site_url || s.base_url).slice(0, 12).map((s: any) => ({ id: 'src' + s.id, kind: 'source' as const, title: s.name, sub: '已驗證來源', url: siteHome(s.site_url || s.base_url), host: '', thumb: '', status: s.status, sourceId: s.id, evidence: [s.status_detail || '來源正常'] })),
    ...(ph.photos || []).filter((x: any) => x.display_allowed && x.age_review !== 'pending').slice(0, 40).map((x: any) => ({ id: 'ph' + x.id, kind: 'image' as const, title: x.title, sub: x.group_title || '本機資料庫', url: x.page_url, host: '', thumb: x.thumb_url || x.image_url, edge: Math.max(x.width || 0, x.height || 0), quality: x.width ? `${x.width}×${x.height}` : '' })),
  ]
  run.stats.sites = ok.length
  run.summary = `所有外部搜尋來源目前都無法使用（${run.switches.map((x) => `${x.from}：${x.reason}`).join('；')}）。已改用本機資料庫：${ok.length} 個已驗證來源、${(ph.photos || []).length} 張已收錄照片。` +
    `你也可以用下方按鈕直接開啟 Google 搜尋，找到公開相簿後貼上網址手動匯入。${run.fallback.resetAt ? `Brave 每日額度將於 ${new Date(run.fallback.resetAt).toLocaleString('zh-TW', { hour12: false })} 重置。` : ''}`
}

const ex = (run: Run, k: string, n = 1) => { run.excluded[k] = (run.excluded[k] || 0) + n }
const LEVEL_ORDER = 'ABCDEF'

export async function runAgent(run: Run) {
  control.stop = false; control.pause = false
  try {
    const mk = (t: Task) => (STEPS[t === 'discover' ? 'find' : t] || STEPS.find).map(([key, label]) => ({ key, label, state: 'pending' as const, detail: '' }))
    let plan = parseRules(run.prompt)
    run.steps = mk(plan.task)
    step(run, 'analyze', 'running', aiState.status === 'ready' ? '本機 AI 解析中…' : '規則解析中（載入本機 AI 可更精準）…')
    const first = plan.task
    plan = await parseWithAi(run.prompt, plan)
    if (plan.task !== first) { run.steps = mk(plan.task); step(run, 'analyze', 'running') }
    run.plan = plan
    const TASK_ZH: Record<Task, string> = { find: '尋找公開攝影相簿', stock: '免費圖庫搜尋', discover: '發掘未收錄的新網站', images: '搜尋公開圖片', repair: '修復失效來源', check: '檢查來源狀態', organize: '整理已搜尋照片', library: '查詢資料庫' }
    step(run, 'analyze', 'done', `${TASK_ZH[plan.task]}｜地區：${plan.regions.join('、')}｜主題：${plan.themes.join('、')}${plan.hq ? '｜高畫質優先' : ''}${plan.nologin ? '｜只要免登入' : ''}（${plan.parsedBy === 'ai' ? '本機 AI 解析' : '規則解析'}）`)
    if (plan.task === 'repair' || plan.task === 'check') await taskRepair(run, plan.task === 'repair')
    else if (plan.task === 'organize') await taskOrganize(run)
    else if (plan.task === 'library') await taskLibrary(run)
    else if (plan.task === 'images') await taskImages(run, plan)
    else if (plan.task === 'stock') await taskStock(run, plan)
    else await taskFind(run, plan)
    run.status = 'done'
  } catch (e: any) {
    if (e.message === '__stopped__') { run.status = 'stopped'; run.summary ||= '已停止；以下是停止前已完成的結果。' }
    else { run.status = 'error'; run.error = e.message }
    for (const s of run.steps) if (s.state === 'running') s.state = run.status === 'stopped' ? 'skipped' : 'error'
  } finally {
    run.stats.ms = Date.now() - run.startedAt
    for (const s of run.steps) if (s.state === 'pending') s.state = 'skipped'
    refreshUsage()
  }
}

// 教學、指南、修圖、AI 生成工具等文章不是攝影來源
const HOWTO = /\bhow to\b|\bguide\b|\btips\b|ideas for|\bideas\b.*\b(brands?|creators?)\b|workflow|tutorial|lightroom|presets?\b|step[- ]by[- ]step|checklist|\bai (fashion|photo|model|lookbook)|ai[- ]generated|作り方|撮り方|コツ|やり方|方法|가이드|방법|촬영 팁|教學|技巧|怎麼拍|如何拍/i
// ── 尋找公開攝影相簿／發掘新網站 ──
async function taskFind(run: Run, plan: Plan) {
  const discover = plan.task === 'discover'
  step(run, 'keywords', 'running')
  const qs = buildQueries(plan)
  run.queries = qs.map((x) => x.q)
  step(run, 'keywords', 'done', `${qs.length} 組（${[...new Set(qs.map((x) => x.lang))].join('、')}），本次最多使用 ${run.maxCalls} 組`)
  const known = discover ? new Set<string>((await agentCall('known_hosts')).hosts || []) : new Set<string>()
  step(run, 'search', 'running')
  const results = new Map<string, any>()
  let used = 0
  for (const q of qs) {
    if (used >= run.maxCalls) break
    if (run.stats.api >= run.maxCalls) break
    step(run, 'search', 'running', `${run.engine ? `【${run.engine}】` : ''}第 ${run.stats.api + 1}／${run.maxCalls} 次：${q.q}${switchNote(run) ? `｜${switchNote(run)}` : ''}`)
    try {
      const d = await gwSearch(run, 'web', { q: q.q, country: q.country, lang: q.lang, count: 20 })
      if (d.duplicate) continue
      if (!d.ok) { if (d.all_unavailable) break; if (d.budget) break; continue }
      used++
      for (const [k, v] of Object.entries(d.hidden || {})) ex(run, k === 'repost' ? '轉載整理站' : k === 'minor' ? '疑似未成年' : k === 'art' ? '動漫／cosplay' : '裸露／外流', v as number)
      for (const r of d.results) {
        if (results.has(r.url)) continue
        if (HOWTO.test(r.title)) { ex(run, '教學／指南文章'); continue }
        if (r.type === 'social') { ex(run, '社群平台（請到原站）'); continue }
        if (discover && [...known].some((h) => r.host === h || r.host.endsWith('.' + h))) { ex(run, '已收錄的來源'); continue }
        results.set(r.url, { ...r, q: q.q })
      }
      run.stats.sites = new Set([...results.values()].map((x) => x.host)).size
    } catch { used++ }
  }
  if (run.offline && !results.size) {
    step(run, 'search', 'done', `外部搜尋來源皆不可用，改用本機資料庫及已驗證來源｜${switchNote(run)}`)
    for (const k of ['free', 'album', 'quality', 'exclude']) step(run, k, 'skipped', '外部搜尋暫停，略過')
    step(run, 'organize', 'running')
    await offlineFallback(run, plan, qs)
    step(run, 'organize', 'done', `${run.cards.length} 筆本機結果`)
    return
  }
  step(run, 'search', 'done', `${used} 次搜尋（${run.engine || '—'}），找到 ${results.size} 個網頁、${run.stats.sites} 個網站${switchNote(run) ? `｜${switchNote(run)}` : ''}`)
  // 依「像不像完整相簿」排序，並讓每個網站最多 2 頁進入檢查
  const ALBUM = /lookbook|gallery|album|collection|campaign|editorial|photoshoot|ギャラリー|写真|撮影|ルックブック|コレクション|화보|룩북|갤러리|相簿|寫真|攝影|形象|ensaio|galeria|แกลเลอรี่/i
  // 主題相關度：標題／說明／網址含有該主題的任一語言字詞；「什麼是 Lookbook」「製作方法」這類文章扣分
  const THEME = new RegExp(plan.themes.flatMap((t) => [...Object.values(WORD[t] || {}), ...(THEME_EXTRA[t] || [])]).map((w) => w.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i')
  const ARTICLE = /とは|コラム|column|how to|what is|意味|作り方|制作|テンプレート|template|教學|是什麼|가이드|방법/i
  const ranked = [...results.values()].map((r) => {
    const text = `${r.title} ${r.desc} ${decodeURIComponent(r.url)}`
    const themeHit = THEME.test(text)
    return { ...r, themeHit, score: (themeHit ? 15 : 0) + (ALBUM.test(text) ? 10 : 0) - (ARTICLE.test(r.title) ? 12 : 0) + (r.type === 'stock' ? -8 : 0) + (r.type === 'paid' ? -6 : 0) + (r.thumb ? 1 : 0) }
  }).sort((a, b) => b.score - a.score)
  const perHost = new Map<string, number>()
  const limit = run.mode === 'quick' ? 8 : run.mode === 'deep' ? 20 : Math.min(30, run.maxCalls * 3)
  const pick = ranked.filter((r) => { const n = perHost.get(r.host) || 0; if (n >= 2) return false; perHost.set(r.host, n + 1); return true }).slice(0, limit)
  step(run, 'free', 'running', `實際開啟 ${pick.length} 個公開網頁檢查（遵守 robots.txt，不登入、不繞過）`)
  const inspected: any[] = []
  for (let i = 0; i < pick.length; i += 3) {
    const batch = pick.slice(i, i + 3)
    const out = await Promise.all(batch.map((r) => tool(run, 'inspect_source', { url: r.url }, (d) => `${d.level} ${d.label}${d.images ? `・${d.images} 張` : ''}`).then((d) => ({ ...r, ins: d })).catch((e) => ({ ...r, ins: { level: 'F', label: FREE_LABEL.F, evidence: [e.message] } }))))
    inspected.push(...out)
    run.stats.pages = inspected.length
    step(run, 'free', 'running', `已檢查 ${inspected.length}／${pick.length}`)
  }
  const cnt = (l: string) => inspected.filter((x) => x.ins.level === l && !x.ins.excluded).length
  step(run, 'free', 'done', `A 完整 ${cnt('A')}・B 部分 ${cnt('B')}・C 試閱 ${cnt('C')}・D 需登入 ${cnt('D')}・E 付費 ${cnt('E')}・F 待確認 ${cnt('F')}`)
  // 深度探索：直接讀取被拒（403／CAPTCHA）的頁面，改用 Brave LLM Context 取得摘要作為參考（仍標示待確認）
  step(run, 'album', 'running')
  if (run.mode !== 'quick') {
    const blocked = inspected.filter((x) => x.ins.level === 'F' && x.ins.blocked && !x.ins.excluded).slice(0, 2)
    for (const b of blocked) {
      if (run.stats.api >= run.maxCalls) break
      try {
        const c = await gwSearch(run, 'context', { q: `${b.title} ${b.host}`.slice(0, 200), urls: 3 })
        if (!c.ok || !c.sources?.length) continue
        const s = c.sources.find((x: any) => x.host === b.host) || c.sources[0]
        if (s?.snippets?.length) b.ins.evidence = [...(b.ins.evidence || []), `LLM Context 摘要（僅供參考，未能直接確認）：${s.snippets[0].replace(/\s+/g, ' ').slice(0, 140)}`]
      } catch { /* 額度不足或失敗就略過 */ }
    }
  }
  const albums = inspected.filter((x) => ['A', 'B', 'C'].includes(x.ins.level) && !x.ins.excluded)
  run.stats.albums = albums.length
  run.stats.photos = albums.reduce((a, x) => a + (x.ins.images || 0), 0)
  step(run, 'album', 'done', `${albums.length} 個可瀏覽相簿／專題，共約 ${run.stats.photos} 張；${albums.filter((x) => x.ins.paginated).length} 個有分頁`)
  step(run, 'quality', 'running')
  const qTargets = albums.sort((a, b) => LEVEL_ORDER.indexOf(a.ins.level) - LEVEL_ORDER.indexOf(b.ins.level) || (b.ins.images || 0) - (a.ins.images || 0)).slice(0, plan.hq || run.mode === 'deep' ? 10 : 6)
  for (const a of qTargets) {
    const urls = (a.ins.sample || []).slice(0, 3).map((s: any) => s.url)
    if (!urls.length) continue
    try {
      const q = await tool(run, 'check_image_quality', { urls }, (d) => `${d.grade}${d.max_edge ? `（長邊 ${d.max_edge}px）` : ''}`)
      a.quality = q.grade; a.edge = q.max_edge
    } catch { a.quality = '解析度待確認' }
    step(run, 'quality', 'running', `已確認 ${qTargets.indexOf(a) + 1}／${qTargets.length}`)
  }
  step(run, 'quality', 'done', `${qTargets.filter((a) => (a.edge || 0) >= 2000).length} 個高畫質（長邊 ≥ 2000px）`)
  step(run, 'exclude', 'running')
  const seenFinal = new Set<string>()
  const keep = inspected.filter((x) => {
    if (x.ins.excluded) { ex(run, x.ins.excluded === 'repost' ? '轉載整理站' : '不適當內容'); return false }
    const f = (x.ins.final_url || x.url).replace(/[?#].*$/, '')
    if (seenFinal.has(f)) { ex(run, '重複網頁'); return false }
    seenFinal.add(f)
    if (x.ins.level === 'F' && /404|410|無法取得/.test((x.ins.evidence || []).join())) { ex(run, '失效網頁'); return false }
    if (plan.nologin && ['D', 'E'].includes(x.ins.level)) { ex(run, plan.nologin ? '需登入或付費（依需求排除）' : ''); return false }
    if (plan.hq && x.edge && x.edge < 1080) { ex(run, '畫質不足'); return false }
    return true
  })
  step(run, 'exclude', 'done', `保留 ${keep.length} 個，排除 ${Object.values(run.excluded).reduce((a, b) => a + b, 0)} 個`)
  step(run, 'organize', 'running')
  run.cards = keep.sort((a, b) => Number(b.themeHit) - Number(a.themeHit) || LEVEL_ORDER.indexOf(a.ins.level) - LEVEL_ORDER.indexOf(b.ins.level) || (b.edge || 0) - (a.edge || 0) || (b.ins.images || 0) - (a.ins.images || 0))
    .map((x) => ({ id: x.url, kind: 'site', title: x.ins.title || x.title, sub: `${x.ins.kind || '網頁'}・${x.host}${x.themeHit ? '' : '・主題相關度較低'}`, url: x.ins.final_url || x.url, host: x.host, thumb: x.thumb,
      level: x.ins.level, levelLabel: x.ins.label, evidence: x.ins.evidence, images: x.ins.images || 0, quality: x.quality || (x.ins.images ? '解析度待確認' : ''), edge: x.edge,
      login: x.ins.level === 'D', sample: x.ins.sample, theme: plan.themes[0] }))
  const lv = (l: string) => run.cards.filter((c) => c.level === l).length
  run.summary = `找到 ${run.stats.sites} 個網站、${run.cards.length} 個候選頁面；其中完整免費 ${lv('A')} 個、部分免費 ${lv('B')} 個、試閱 ${lv('C')} 個、需登入 ${lv('D')} 個、付費 ${lv('E')} 個、待確認 ${lv('F')} 個。` +
    `共約 ${run.stats.photos} 張照片；使用 Brave API ${run.stats.api} 次，耗時 ${Math.round((Date.now() - run.startedAt) / 1000)} 秒。所有網址都來自實際搜尋與頁面檢查。`
  step(run, 'organize', 'done', `${run.cards.length} 個結果`)
}

// ── 搜尋公開圖片 ──
async function taskImages(run: Run, plan: Plan) {
  step(run, 'keywords', 'done', '依主題與地區產生多國語言關鍵字（Unsplash／Pixabay 以英文標籤為主）')
  step(run, 'search', 'running')
  const theme = STOCK_THEME[plan.themes[0]] || 'fashion'
  const d = await tool(run, 'union_search', { theme, region: STOCK_REGION[plan.regions[0]] || 'global', q: plan.extra[0] || '', target: 200, brave_calls: Math.max(0, Math.min(2, run.maxCalls - run.stats.api - 2)), min_edge: plan.hq ? 2048 : 0 },
    (d) => `${d.totals.shown} 張（Brave 補充 ${d.totals.brave_calls} 次）`, 'free')
  run.stats.photos = d.totals.shown; run.stats.sites = d.totals.photographers
  step(run, 'search', 'done', Object.entries(d.per_engine).map(([k, s]: any) => `${ENG_ZH[k] || k} ${s.valid || 0}`).join('、'))
  step(run, 'exclude', 'done', `已排除裸露 ${d.totals.hidden_nsfw}、未成年線索 ${d.totals.hidden_minor_hint}、插畫／動漫 ${d.totals.hidden_art}，並去除重複`)
  run.cards = d.items.map(itemCard)
  run.summary = `找到 ${d.totals.shown} 張（長邊 ≥2048 共 ${d.totals.hires_2048} 張，可站內瀏覽 ${d.totals.inline} 張），免費圖庫優先，Brave 補充 ${d.totals.brave_calls} 次。`
  step(run, 'organize', 'done', `${run.cards.length} 張`)
}

// ── 免費圖庫：AI／規則判斷來源 → 呼叫 wp-free 工具（Unsplash、Pixabay、Openverse、Commons、Archive，必要時 Brave 補充）──
const STOCK_THEME: Record<string, string> = { swimwear: 'swimwear', bikini: 'bikini', lingerie: 'lingerie', fashion: 'fashion', lookbook: 'fashion', magazine: 'magazine', event: 'fashion', gravure: 'portfolio' }
const STOCK_EN: Record<string, string> = { swimwear: 'swimsuit fashion model', bikini: 'bikini beach fashion', lingerie: 'lingerie fashion', fashion: 'fashion model editorial', magazine: 'fashion editorial magazine', portfolio: 'model portrait studio' }
const STOCK_REGION: Record<string, string> = { jp: 'jp', kr: 'kr', tw: 'tw', th: 'th', br: 'br', west: 'us', global: 'global' }
function pickSource(q: string) {
  if (/收藏集|collection/i.test(q)) return 'unsplash_collections'
  if (/unsplash/i.test(q)) return 'unsplash'
  if (/pixabay/i.test(q)) return 'pixabay'
  if (/openverse/i.test(q)) return 'openverse'
  if (/commons|維基/i.test(q)) return 'commons'
  if (/archive|典藏/i.test(q)) return 'archive'
  return 'union'
}
const SOURCE_ZH: Record<string, string> = { union: '多引擎聯合（免費圖庫優先，不足由 Brave 補充）', unsplash: 'Unsplash', unsplash_collections: 'Unsplash 公開收藏集', pixabay: 'Pixabay', openverse: 'Openverse', commons: 'Wikimedia Commons', archive: 'Internet Archive' }
const itemCard = (it: any) => ({ id: it.key || it.image_url, kind: 'image' as const, title: it.title, sub: it.author ? `${it.author}・${ENG_ZH[it.engine] || it.engine}` : ENG_ZH[it.engine] || it.host,
  url: it.page_url, host: it.host, thumb: it.thumb_url || it.thumb, edge: Math.max(it.width || 0, it.height || 0), quality: it.width ? `${it.width}×${it.height}` : '' })
const ENG_ZH: Record<string, string> = { unsplash: 'Unsplash', pixabay: 'Pixabay', openverse: 'Openverse', commons: 'Commons', internet_archive: 'Archive', brave_images: 'Brave' }
async function taskStock(run: Run, plan: Plan) {
  const src = pickSource(run.prompt)
  step(run, 'source', 'done', SOURCE_ZH[src])
  const theme = STOCK_THEME[plan.themes[0]] || 'fashion'
  const region = STOCK_REGION[plan.regions[0]] || 'global'
  const q = plan.extra.find((x) => /[a-z]/i.test(x)) || STOCK_EN[theme] || 'fashion model'
  run.queries = [q]
  step(run, 'keywords', 'done', `「${q}」・主題 ${theme}・地區 ${region}`)
  step(run, 'search', 'running')
  let items: any[] = []
  if (src === 'unsplash_collections') {
    const d = await tool(run, 'search_unsplash_collections', { q }, (d) => `${d.collections.length} 個收藏集`, 'free')
    run.stats.albums = d.collections.length
    for (const c of d.collections.slice(0, 3)) {
      const p = await tool(run, 'unsplash_collection_photos', { id: c.id }, (x) => `「${c.title}」${x.items.length} 張`, 'free')
      items.push(...p.items)
    }
    run.summary = `找到 ${d.collections.length} 個 Unsplash 公開收藏集（例如 ${d.collections.slice(0, 3).map((c: any) => `「${c.title}」${c.total_photos} 張`).join('、')}），已載入前 3 個收藏集共 ${items.length} 張。`
  } else if (src === 'union') {
    const d = await tool(run, 'union_search', { theme, region, q: plan.extra[0] || '', target: 150, brave_calls: Math.max(0, Math.min(2, run.maxCalls - run.stats.api - 2)) }, (d) => `${d.totals.shown} 張（Brave 補充 ${d.totals.brave_calls} 次）`, 'free')
    items = d.items
    const used = Object.entries(d.per_engine).filter(([, s]: any) => s.valid).map(([k, s]: any) => `${ENG_ZH[k] || k} ${s.valid}`).join('、')
    run.summary = `聯合搜尋找到 ${d.totals.shown} 張（${used || '無'}），長邊 ≥2048 的有 ${d.totals.hires_2048} 張，可站內瀏覽 ${d.totals.inline} 張；Brave 補充 ${d.totals.brave_calls} 次。`
  } else {
    const name = { unsplash: 'search_unsplash', pixabay: 'search_pixabay', openverse: 'search_openverse', commons: 'search_commons', archive: 'search_archive' }[src]!
    const d = await tool(run, name, { q, lang: region === 'jp' ? 'ja' : region === 'kr' ? 'ko' : region === 'tw' ? 'zh' : 'en' }, (d) => `${d.items.length} 張`, 'free')
    items = d.items
    run.summary = `${SOURCE_ZH[src]} 找到 ${items.length} 張，長邊 ≥2048 的有 ${items.filter((x) => Math.max(x.width || 0, x.height || 0) >= 2048).length} 張。`
  }
  run.stats.photos = items.length
  run.stats.sites = new Set(items.map((x) => x.album_key).filter(Boolean)).size
  step(run, 'search', 'done', `${items.length} 張`)
  step(run, 'exclude', 'done', '已排除插畫、向量圖、裸露、未成年線索與重複照片')
  run.cards = items.slice(0, 200).map(itemCard)
  run.summary += ' 依攝影師分組可在「多引擎搜尋 → 依來源相簿」整理成虛擬寫真集；照片標示攝影師並連回原站。'
  step(run, 'organize', 'done', `${run.stats.sites} 位攝影師`)
}

// ── 檢查／修復失效來源 ──
async function taskRepair(run: Run, doRepair: boolean) {
  step(run, 'library', 'running')
  const lib = await tool(run, 'search_library', { what: 'failing_sources', limit: 50 }, (d) => `${d.sources.length} 個需要處理`)
  // 「等待權限」不是失效：需要使用者自己確認網站條款，AI 不會代為宣稱取得授權
  const waiting = lib.sources.filter((s: any) => s.enabled && s.status === 'pending_permission')
  const bad = lib.sources.filter((s: any) => s.enabled && s.status !== 'pending_permission')
  step(run, 'library', 'done', (bad.length ? `${bad.length} 個來源失效` : '目前沒有失效的來源') + (waiting.length ? `；${waiting.length} 個等待你確認網站條款（不屬於失效）` : ''))
  const toCard = (s: any, extra = ''): Card => ({ id: 'src' + s.id, kind: 'source', title: s.name, sub: `${s.adapter}・${(s.site_url || s.base_url || '').replace(/^https?:\/\//, '').slice(0, 40)}`,
    url: s.site_url || s.base_url, host: '', thumb: '', status: s.status, sourceId: s.id, evidence: [s.status_detail || s.last_error || '', extra].filter(Boolean) })
  if (!bad.length) {
    run.cards = waiting.map((s: any) => toCard(s, '等待你到「來源管理」確認網站使用條款後再啟用自動蒐集'))
    if (doRepair) { step(run, 'repair', 'skipped', '沒有需要修復的來源'); step(run, 'verify', 'skipped') }
    run.summary = '目前沒有失效的來源，不需要修復。' + (waiting.length ? `另有 ${waiting.length} 個來源正在等待你確認網站條款，這需要你本人判斷，AI 不會代為授權。` : '')
    step(run, 'organize', 'done'); return
  }
  if (!doRepair) {
    run.cards = bad.map((s: any) => toCard(s))
    run.summary = `有 ${bad.length} 個來源需要處理。可以輸入「修復目前失效的網站來源」或按下方「一鍵修復」。`
    step(run, 'organize', 'done', `${bad.length} 個`)
    return
  }
  step(run, 'repair', 'running', `修復 ${bad.length} 個來源（重新偵測 RSS／Sitemap，不使用 Brave 額度）`)
  const r = await tool(run, 'repair_source', { ids: bad.map((s: any) => s.id) }, (d) => `${(d.results || []).filter((x: any) => x.ok).length}／${(d.results || []).length} 成功`)
  step(run, 'repair', 'done', `${(r.results || []).filter((x: any) => x.ok).length} 個恢復正常`)
  step(run, 'verify', 'running')
  const after = await tool(run, 'search_library', { what: 'sources', limit: 200 }, (d) => `${d.sources.length} 個來源`)
  const map = new Map(after.sources.map((s: any) => [s.id, s]))
  run.cards = bad.map((s: any) => { const n: any = map.get(s.id) || s; const res = (r.results || []).find((x: any) => x.id === s.id); return toCard(n, res ? `修復結果：${res.status || res.error || res.skipped || ''}${res.added ? `，新增 ${res.added} 張` : ''}` : '') })
  const fixed = run.cards.filter((c) => ['ok', 'ok_no_new', 'brave_fallback'].includes(c.status || '')).length
  step(run, 'verify', 'done', `${fixed}／${bad.length} 個已正常`)
  run.summary = `已修復 ${fixed}／${bad.length} 個來源；其餘多半需要你確認網站條款（等待權限）或網站本身拒絕程式存取，詳見每張卡片。`
  step(run, 'organize', 'done')
}

// ── 整理已搜尋的照片 ──
async function taskOrganize(run: Run) {
  step(run, 'library', 'running')
  const lib = await tool(run, 'search_library', { what: 'recent_photos', limit: 500 }, (d) => `${d.photos.length} 張`)
  step(run, 'library', 'done', `最近 ${lib.photos.length} 張`)
  step(run, 'dedupe', 'running')
  const d = await tool(run, 'find_duplicates', { items: lib.photos.map((p: any) => ({ url: p.image_url, w: p.width || 0, id: p.id })) }, (d) => `重複 ${d.duplicates} 張`)
  step(run, 'dedupe', 'done', `去除 ${d.duplicates} 張重複，剩 ${d.unique.length} 張`)
  step(run, 'group', 'running')
  const ids = new Set(d.unique.map((x: any) => x.id))
  const groups = new Map<string, any[]>()
  for (const p of lib.photos) {
    if (!ids.has(p.id)) continue
    let host = ''; try { host = new URL(p.page_url).hostname.replace(/^www\./, '') } catch { /* 略過 */ }
    const k = p.group_title || host || p.engine
    if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(p)
  }
  const list = [...groups.entries()].filter(([, v]) => v.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 30)
  step(run, 'group', 'done', `${list.length} 組（每組至少 3 張）`)
  run.cards = list.map(([k, v]) => ({ id: 'g' + k, kind: 'group', title: k, sub: `${v.length} 張・${[...new Set(v.flatMap((p: any) => p.themes || []))].slice(0, 3).join('、') || '未分類'}`,
    url: v[0].page_url, host: k, thumb: v.find((p: any) => p.display_allowed && p.thumb_url)?.thumb_url || '', images: v.length, photoIds: v.map((p: any) => p.id), theme: (v[0].themes || [])[0] || '' }))
  run.stats.photos = d.unique.length; run.stats.albums = list.length
  run.summary = `整理了 ${d.unique.length} 張照片，分成 ${list.length} 組；按「建立虛擬寫真集」即可把一組變成寫真集（系統整理，非官方）。`
  step(run, 'organize', 'done')
}

async function taskLibrary(run: Run) {
  step(run, 'library', 'running')
  const q = run.prompt.replace(/幫我|查詢|資料庫|已收錄|我的收藏|裡面?|的|有沒有|找/g, '').trim().slice(0, 30)
  const lib = await tool(run, 'search_library', { what: 'photos', q, limit: 100 }, (d) => `${d.photos.length} 張`)
  step(run, 'library', 'done', `${lib.photos.length} 張`)
  run.cards = lib.photos.map((p: any) => ({ id: 'p' + p.id, kind: 'image', title: p.title, sub: p.group_title || '', url: p.page_url, host: '', thumb: p.display_allowed ? (p.thumb_url || p.image_url) : p.thumb_url, edge: Math.max(p.width || 0, p.height || 0) }))
  run.summary = `資料庫中符合「${q || '全部'}」的照片 ${lib.photos.length} 張。`
  step(run, 'organize', 'done')
}

// ── 結果卡片上的動作（都經過後端工具）──
export async function cardRegister(run: Run, c: Card) {
  const d = await tool(run, 'register_source', { url: c.url, name: c.title.slice(0, 60), lang: '', keywords: run.plan?.themes || [] }, (d) => d.exists ? '已在來源庫' : `已新增（#${d.id}）`)
  c.added = true
  return d
}
export async function cardAlbum(run: Run, c: Card) {
  if (c.photoIds?.length) return await tool(run, 'create_album', { title: c.title, page_url: c.url, theme: c.theme || '', photo_ids: c.photoIds, images: [] }, (d) => `寫真集 #${d.album_id}（${d.photos} 張）`)
  const full = await tool(run, 'inspect_album', { url: c.url }, (d) => `${d.images} 張`)
  const d = await tool(run, 'create_album', { title: c.title, page_url: c.url, theme: c.theme || '', images: (full.sample || []).map((s: any) => ({ url: s.url, w: s.w || 0, alt: s.alt || '' })) }, (d) => `寫真集 #${d.album_id}（${d.photos} 張）`)
  c.albumId = d.album_id; c.note = d.note
  return d
}
