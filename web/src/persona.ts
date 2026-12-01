// 《世界寫真館》AI 寫真人物資訊：只從「原始網頁文字」「本機影像分析」「使用者自己輸入」三種來源取得資料。
// 原則：不做人臉身分辨識、不以臉部估計年齡、不從照片推測他人身形尺寸、不產生隨機或虛構數字；沒有可靠資料一律顯示「未確認」。
import { normKey } from './srstore'

export type Src = 'official' | 'page' | 'ai' | 'user' | 'none'
export const SRC_LABEL: Record<Src, string> = { official: '官方公開資料', page: '原始網頁資料', ai: '本機 AI 視覺估算', user: '使用者提供', none: '未確認' }
export interface Field { value: string; src: Src; note?: string }
const none = (note = ''): Field => ({ value: '未確認', src: 'none', note })
const f = (value: string, src: Src, note = ''): Field => ({ value, src, note })

// ── 設定 ──
const SET_KEY = 'wp-persona'
export const personaEnabled = () => { try { return localStorage.getItem(SET_KEY) !== '0' } catch { return true } }
export const setPersonaEnabled = (on: boolean) => { try { localStorage.setItem(SET_KEY, on ? '1' : '0') } catch { /* 略過 */ } }

// ── 日本規格（JIS）罩杯：胸圍與下胸圍的差 ──
// AA 7.5、A 10、B 12.5 … K 35 公分，每級 2.5 公分；以中心值 ±1.25 公分判斷
export const JP_CUPS = ['AA', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']
// 以日本罩杯差值的級距重建參考表，J／K 順延同一級距。
export const JP_CUP_REFERENCE = JP_CUPS.map((label, i) => ({ label, differenceCm: 7.5 + i * 2.5 }))
export function jpCup(bust: number, under: number): string {
  const d = bust - under
  if (!Number.isFinite(d) || !(bust > 0 && under > 0) || d < 6.25) return ''
  return JP_CUP_REFERENCE.find((row) => d < row.differenceCm + 1.25)?.label || 'K 以上'
}
const CUP_RE = '(AA|[A-K]|[Ａ-Ｋ])'
const toHalf = (s: string) => s.replace(/[Ａ-Ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))

// ── 從原始網頁文字擷取 ──
const SURNAMES = '王李張張劉陳楊黃趙吳周徐孫馬朱胡郭何高林羅鄭梁謝宋唐許韓馮鄧曹彭曾蕭田董袁潘于蔣蔡余杜葉程蘇魏呂丁任沈姚盧姜崔鍾譚陸汪范金石廖賈夏韋付方白鄒孟熊秦邱江尹薛閻段雷侯龍史陶黎賀顧毛郝龔邵萬錢嚴覃武戴莫孔向湯巫賴簡洪游詹施柯翁凃涂溫鄔楊連卓藍歐殷甘紀翟童岳伍阮顏莊彭溫倪'
const ZH_ROLE = '(?:啦啦隊女神|啦啦隊女孩|啦啦隊|女神|寫真女星|女星|模特兒|模特|正妹|網紅|藝人|女團|偶像|主播|女優)'
const JA_NAME = '([一-龯々ぁ-んァ-ヶー]{2,7})'
export interface PageInfo {
  names: string[]; age?: number; minor: boolean; height?: number; bust?: number; waist?: number; hip?: number; cup?: string
  nationality?: string; country?: string; countryNote?: string; clothing?: string; style?: string
}
const NAT: [RegExp, string][] = [
  [/(台灣|臺灣|台湾)/, '台灣'], [/(日本|日本人)/, '日本'], [/(韓國|韩国|韓国|한국)/, '韓國'], [/(中國|中国|大陸)/, '中國'], [/(香港)/, '香港'],
  [/(泰國|泰国|タイ)/, '泰國'], [/(越南|ベトナム)/, '越南'], [/(美國|美国|アメリカ)/, '美國'], [/(俄羅斯|ロシア)/, '俄羅斯'], [/(巴西|ブラジル)/, '巴西'],
]
const TLD: Record<string, string> = { jp: '日本', kr: '韓國', tw: '台灣', hk: '香港', cn: '中國', th: '泰國', vn: '越南', fr: '法國', de: '德國', it: '義大利', es: '西班牙', uk: '英國', br: '巴西', ru: '俄羅斯' }
export const EUROPE = new Set(['法國', '德國', '義大利', '西班牙', '英國', '俄羅斯'])
const CLOTH: [RegExp, string][] = [
  [/比基尼|bikini|ビキニ|비키니|biquíni/i, '比基尼'], [/泳裝|泳衣|水着|水著|swimsuit|swimwear|수영복|maillot/i, '泳裝'], [/內衣|lingerie|ランジェリー|란제리/i, '內衣'],
  [/洋裝|連身裙|ワンピース|dress|원피스/i, '洋裝'], [/和服|kimono|着物/i, '和服'], [/浴衣|yukata/i, '浴衣'], [/旗袍/, '旗袍'], [/婚紗|wedding dress|ウェディングドレス/i, '婚紗'],
  [/啦啦隊|cheerleader|チア/i, '啦啦隊服'], [/運動服|瑜珈|yoga|sportswear|ヨガ/i, '運動服'], [/禮服|gown|ドレス/i, '禮服'], [/牛仔|jeans|denim|デニム/i, '牛仔'],
]
const STYLE: [RegExp, string][] = [
  [/海灘|海邊|沙灘|beach|ビーチ|海辺|해변|seaside/i, '海灘'], [/花園|花海|garden|花畑|ガーデン/i, '花園'], [/棚拍|studio|スタジオ|스튜디오/i, '棚拍'],
  [/街拍|street|ストリート/i, '街頭'], [/夜景|夜|night|ナイト/i, '夜色'], [/森林|山|森|forest|mountain/i, '山林'], [/泳池|pool|プール/i, '泳池'], [/雜誌|雑誌|magazine|화보|グラビア/i, '雜誌寫真'],
]
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, '') } catch { return '' } }

export function pageInfo(p: any): PageInfo {
  const text = toHalf([p?.title, p?.album_title, p?.brand, p?.desc, p?.description, (p?.tags || []).join?.(' ')].filter(Boolean).join(' ｜ ')).replace(/\s+/g, ' ')
  const out: PageInfo = { names: [], minor: false }
  // 姓名：只取「網頁文字中明確出現在人物稱謂旁」的名字；不認識的一律不填
  const names = new Set<string>()
  for (const m of text.matchAll(new RegExp(`${ZH_ROLE}\\s*[「『]?([${SURNAMES}][一-龥]{1,2})`, 'g'))) names.add(m[1].length === 3 ? m[1] : m[1])
  for (const m of text.matchAll(/(?:^|[\s｜|「『【])([一-龥]{2,3})\s*[（(](\d{2})[）)]/g)) if (SURNAMES.includes(m[1][0])) names.add(m[1])
  for (const m of text.matchAll(new RegExp(`(?:グラビアアイドル|グラドル|モデル|女優|タレント)[・\\s]?${JA_NAME}`, 'g'))) names.add(m[1])
  for (const m of text.matchAll(new RegExp(`${JA_NAME}\\s*[（(](\\d{2})[）)]`, 'g'))) if (!/^[ぁ-ん]+$/.test(m[1])) names.add(m[1])
  for (const m of text.matchAll(new RegExp(`${JA_NAME}\\s*(?:1st|2nd|3rd|ファースト|セカンド|デジタル)?\\s*写真集`, 'g'))) if (!/^[ぁ-ん]+$/.test(m[1]) && !/写真|発売|最新|待望/.test(m[1])) names.add(m[1])
  for (const m of text.matchAll(/([가-힣]{2,4})\s*(?:화보|모델)/g)) names.add(m[1])
  for (const m of text.matchAll(/\b(?:model|featuring|feat\.)\s+([A-Z][a-z]+(?: [A-Z][a-z]+){1,2})/g)) names.add(m[1])
  out.names = [...names].filter((n) => !/女神|寫真|写真|啦啦|模特|正妹|網紅|偶像|最新|限定|公開|発売|待望|話題|初|新作/.test(n) && !/[のをにはがでともへや]/.test(n)).slice(0, 3)
  // 年齡：只採用文字中明寫的歲數
  const ages = [...text.matchAll(/(?:^|[^\d])(\d{2})\s*(?:歳|歲|세|years? old)/gi), ...text.matchAll(/[一-龯ぁ-んァ-ヶー]{2,7}\s*[（(](\d{2})[）)]/g)].map((m) => Number(m[1])).filter((n) => n >= 10 && n <= 80)
  if (ages.length) out.age = ages[0]
  out.minor = (out.age !== undefined && out.age < 18) || /未成年|高中生|國中生|中学生|高校生|女子高生|ジュニアアイドル|미성년|여고생|\b(teen|schoolgirl|junior idol)\b/i.test(text)
  // 身高與三圍：只採用文字中明寫的數字
  const h = text.match(/(?:身長|身高|키)\s*[:：]?\s*(\d{3}(?:\.\d)?)\s*(?:cm|公分|センチ)?/i) || text.match(/\bT\s?(\d{3})\b/)
  if (h) { const v = Number(h[1]); if (v >= 130 && v <= 200) out.height = v }
  const bwh = text.match(new RegExp(`B\\s?(\\d{2,3})\\s*[(（]?${CUP_RE}?[)）]?\\s*[・/,、\\s-]*W\\s?(\\d{2,3})\\s*[・/,、\\s-]*H\\s?(\\d{2,3})`, 'i'))
    || text.match(/(?:三圍|三围|3サイズ|スリーサイズ)\s*[:：]?\s*(\d{2,3})\s*[-/・]\s*()(\d{2,3})\s*[-/・]\s*(\d{2,3})/)
  if (bwh) {
    const [b, w, hp] = [Number(bwh[1]), Number(bwh[3]), Number(bwh[4])]
    if (b >= 60 && b <= 130 && w >= 40 && w <= 100 && hp >= 60 && hp <= 130) { out.bust = b; out.waist = w; out.hip = hp; if (bwh[2]) out.cup = toHalf(bwh[2]).toUpperCase() }
  }
  const cup = text.match(new RegExp(`${CUP_RE}\\s*(?:カップ|罩杯|cup|컵)`, 'i')) || text.match(new RegExp(`(?:罩杯|カップ)\\s*[:：]?\\s*${CUP_RE}`, 'i'))
  if (cup && !out.cup) out.cup = toHalf(cup[1]).toUpperCase()
  // 國籍：只在「國家名＋人物稱謂」相鄰時採用，不從長相推斷
  for (const [re, name] of NAT) {
    if (new RegExp(`${re.source}(?:籍)?\\s*${ZH_ROLE}|${re.source}人?(?:モデル|女優|グラドル|タレント|アイドル)|${re.source}\\s*모델`).test(text)) { out.nationality = name; break }
  }
  // 作品來源國家：原始網頁的國家網域
  const host = hostOf(p?.page_url || '')
  const tld = host.split('.').pop() || ''
  if (TLD[tld]) { out.country = TLD[tld]; out.countryNote = `網域 .${tld}` }
  for (const [re, c] of CLOTH) if (re.test(text)) { out.clothing = c; break }
  for (const [re, s] of STYLE) if (re.test(text)) { out.style = s; break }
  return out
}

// ── 使用者自己輸入的資料（只存在這支裝置）──
export const USER_KEYS = ['name', 'display', 'nationality', 'country', 'age', 'height', 'bust', 'under', 'waist', 'hip', 'cup', 'clothing', 'style', 'quality', 'source'] as const
export type UserKey = typeof USER_KEYS[number]
export type UserData = Partial<Record<UserKey, string>> & { consent?: boolean; at?: number }
const UKEY = 'wp-persona-user'
const readAll = (): Record<string, UserData> => { try { return JSON.parse(localStorage.getItem(UKEY) || '{}') } catch { return {} } }
export const photoKey = (p: any) => normKey(p?.image_url || '') || normKey(p?.thumb_url || '') || normKey(p?.page_url || '') || (p?.id ? String(p.id) : '')
export function getUser(p: any, name?: string): { data: UserData; via: 'photo' | 'name' } | null {
  const all = readAll()
  const k = photoKey(p)
  if (k && all['p:' + k]) return { data: all['p:' + k], via: 'photo' }
  if (name && all['n:' + name]) return { data: all['n:' + name], via: 'name' }
  return null
}
export function setUser(p: any, d: UserData | null) {
  const all = readAll()
  const k = photoKey(p)
  if (!k) return
  if (!d) { delete all['p:' + k] } else {
    const clean: UserData = { at: Date.now(), consent: !!d.consent }
    for (const key of USER_KEYS) { const v = String(d[key] ?? '').trim().slice(0, key === 'source' ? 500 : 60); if (v) clean[key] = v }
    if (clean.source && !/^https?:\/\//i.test(clean.source)) delete clean.source // 只接受 http(s) 網址，避免 javascript: 之類的連結
    if (Object.keys(clean).length <= 2) { delete all['p:' + k] } else {
      all['p:' + k] = clean
      // 同名人物的其他照片也套用「人物本身」的資料（不含這張照片的服裝、風格、畫質、網址）
      if (clean.name) { const person: UserData = { at: clean.at, consent: clean.consent }; for (const key of ['name', 'nationality', 'age', 'height', 'bust', 'under', 'waist', 'hip', 'cup'] as const) if (clean[key]) person[key] = clean[key]; all['n:' + clean.name] = person }
    }
  }
  try { localStorage.setItem(UKEY, JSON.stringify(all)) } catch { /* 空間不足 */ }
}

// ── 本機影像分析結果（只存在這支裝置）──
export interface Vision {
  ok: boolean; error?: string; ms: number; device?: string
  people: number; shot?: string; facing?: string; pose?: string; angle?: string; composition?: string
  clothing?: { label: string; p: number }[]; scene?: { label: string; p: number }[]; nonPhoto?: boolean
  quality: { level: '高' | '中' | '低' | '無法判斷'; w: number; h: number; sharp: number; luma: number }
  tone?: string
}
const VKEY = 'wp-persona-vision'
let vcache: Record<string, Vision> | null = null
const vload = () => vcache ||= (() => { try { return JSON.parse(localStorage.getItem(VKEY) || '{}') } catch { return {} } })()
export const getVision = (p: any) => vload()[photoKey(p)] || null
export function forgetVision(p: any) { const all = vload(); delete all[photoKey(p)]; try { localStorage.setItem(VKEY, JSON.stringify(all)) } catch { /* 略過 */ } }
export function putVision(p: any, v: Vision) {
  const all = vload(); const k = photoKey(p); if (!k) return
  all[k] = v
  const keys = Object.keys(all); if (keys.length > 400) for (const x of keys.slice(0, keys.length - 400)) delete all[x]
  try { localStorage.setItem(VKEY, JSON.stringify(all)) } catch { /* 空間不足 */ }
}

// ── 組合成面板欄位 ──
export interface Persona { minor: boolean; fields: Record<string, Field>; names: string[] }
const STYLE_WORD: Record<string, string> = { 海灘: '海灘陽光', 泳池: '夏日', 花園: '花園浪漫', 棚拍: '棚拍', 街頭: '街頭', 夜色: '夜色', 山林: '山林清新', 雜誌寫真: '雜誌風', 明亮清新: '清新', 暗調: '暗調' }
export function displayName(nat?: string, country?: string, style?: string) {
  const w = style ? STYLE_WORD[style] || '' : ''
  const c = nat || country
  if (c && EUROPE.has(c)) return '歐洲時尚寫真'
  if (c && w) return `${c}寫真・${w}麗人`
  if (c) return `${c}美麗女性`
  if (w) return `${w}麗人`
  return '無名麗人'
}
/** 擴充分析模組（web/src/image-analysis）回傳的欄位；只在網頁與使用者都沒有資料時才採用，並附上估算方式與誤差範圍 */
export type ExtraField = { value: string | number | null; unit?: string; source: Src; method: string; confidence?: number; range?: [number, number]; note?: string }
export function buildPersona(p: any, v: Vision | null, extra: Record<string, ExtraField> = {}, options?: { exactPhotoUser?: boolean }): Persona {
  const pg = pageInfo(p)
  const official = p?.source_kind === 'official' || !!p?.official
  const ps: Src = official ? 'official' : 'page'
  const nameHint = pg.names[0]
  const u = getUser(p, options?.exactPhotoUser ? undefined : nameHint)
  const ud = u?.data || {}
  const uNote = u?.via === 'name' ? '同名人物的其他照片中由你輸入' : ''
  const F: Record<string, Field> = {}
  const num = (x?: string) => (x && /^\d+(\.\d+)?$/.test(x) ? Number(x) : 0)
  // 姓名
  F.name = ud.name ? f(ud.name, 'user', uNote) : pg.names.length ? f(pg.names.join('、'), ps, pg.names.length > 1 ? '網頁標題提到多位人物，未確認照片中是哪一位' : '取自網頁標題／說明文字') : none('網頁文字沒有可辨識的姓名（不使用人臉辨識）')
  // 國籍、作品來源國家
  F.nationality = ud.nationality ? f(ud.nationality, 'user', uNote) : pg.nationality ? f(pg.nationality, ps, '網頁文字明寫') : none('不從外貌推斷國籍')
  F.country = ud.country ? f(ud.country, 'user') : pg.country ? f(pg.country, 'page', pg.countryNote) : none('原始網頁不是國家網域')
  // 年齡
  F.age = ud.age ? f(ud.age + ' 歲', 'user', uNote) : pg.age ? f(pg.age + ' 歲', ps, '網頁文字明寫（可能是發布當時的年齡）') : none()
  // 身形
  const fromUser = (k: 'height' | 'bust' | 'waist' | 'hip', unit = ' cm') => num(ud[k]) ? f(ud[k] + unit, 'user', ud.consent ? '本人同意的皮尺實測' : uNote || '你輸入的資料') : null
  F.height = fromUser('height') || (pg.height ? f(pg.height + ' cm', ps) : none())
  F.bust = fromUser('bust') || (pg.bust ? f(pg.bust + ' cm', ps) : none('不從照片推測身形尺寸'))
  F.waist = fromUser('waist') || (pg.waist ? f(pg.waist + ' cm', ps) : none('不從照片推測身形尺寸'))
  F.hip = fromUser('hip') || (pg.hip ? f(pg.hip + ' cm', ps) : none('不從照片推測身形尺寸'))
  const uc = num(ud.bust) && num(ud.under) ? jpCup(num(ud.bust), num(ud.under)) : ''
  F.cup = ud.cup ? f(ud.cup, 'user', uc && uc !== ud.cup ? `依胸圍／下胸圍換算為 ${uc}` : uNote) : uc ? f(uc, 'user', `依 JIS 規格由胸圍 ${ud.bust}／下胸圍 ${ud.under} cm 換算（皮尺誤差約 ±1 級）`) : pg.cup ? f(pg.cup, ps) : none('需本人提供胸圍與下胸圍')
  // 本機 AI
  const top = (a?: { label: string; p: number }[]) => (a && a[0] && a[0].p >= 0.15 ? a[0] : null)
  const vc = top(v?.clothing)
  F.clothing = ud.clothing ? f(ud.clothing, 'user') : pg.clothing ? f(pg.clothing, 'page', vc ? `AI 判斷：${vc.label}` : '') : vc ? f(vc.label, 'ai', `信心 ${Math.round(vc.p * 100)}%`) : none(v ? 'AI 無法判斷' : '')
  const vs = top(v?.scene)
  const style = ud.style || pg.style || vs?.label || v?.tone
  F.style = ud.style ? f(ud.style, 'user') : pg.style ? f(pg.style, 'page') : vs ? f(vs.label + (v?.tone ? `・${v.tone}` : ''), 'ai', `信心 ${Math.round(vs.p * 100)}%`) : v?.tone ? f(v.tone, 'ai', '依整體亮度與色彩') : none()
  F.angle = v?.ok && (v.shot || v.facing || v.angle) ? f([v.shot, v.facing, v.angle].filter(Boolean).join('・'), 'ai') : none(v && !v.ok ? v.error : '')
  F.pose = v?.ok && v.pose ? f(v.pose, 'ai', v.people > 1 ? `畫面中約 ${v.people} 人` : '') : none()
  F.composition = v?.ok && v.composition ? f(v.composition, 'ai') : none()
  F.quality = ud.quality ? f(ud.quality, 'user') : v ? f(v.quality.level === '無法判斷' ? '無法判斷' : `${v.quality.level}（分析 ${v.quality.w}×${v.quality.h}）`, v.quality.level === '無法判斷' ? 'none' : 'ai', v.quality.level === '低' ? '照片品質不足，以上 AI 估算僅供參考' : '') : none()
  F.source = ud.source ? f(ud.source, 'user') : p?.page_url ? f(p.page_url, official ? 'official' : 'page', hostOf(p.page_url)) : none()
  // AI 展示名稱：只用已確認（非 AI）的國籍／來源國家，加上攝影風格
  const natOk = F.nationality.src !== 'none' && F.nationality.src !== 'ai' ? F.nationality.value : ''
  const ctry = F.country.src !== 'none' ? F.country.value : ''
  F.display = ud.display ? f(ud.display, 'user') : f(displayName(natOk, ctry, style), 'ai', '依已確認的國籍或來源國家與攝影風格自動命名（不使用外貌）')
  // 擴充模組（例如本人同意的校準測量）：只補「未確認」的欄位；估算數字一律顯示誤差範圍
  for (const [k, x] of Object.entries(extra)) {
    if (!F[k] || F[k].src !== 'none' || x.value === null || x.value === '') continue
    const unit = x.unit ? ' ' + x.unit : ''
    const shown = typeof x.value === 'number' && x.range ? `約 ${x.value}${unit}（${x.range[0]}～${x.range[1]}${unit}）` : `${x.value}${unit}`
    F[k] = f(shown, x.source, [x.note, `方法：${x.method}`, x.confidence != null ? `信心 ${Math.round(x.confidence * 100)}%` : ''].filter(Boolean).join('｜'))
  }
  // 疑似未成年：不顯示任何身形資訊
  const minor = pg.minor || (num(ud.age) > 0 && num(ud.age) < 18)
  if (minor) for (const k of ['height', 'bust', 'waist', 'hip', 'cup']) F[k] = none('疑似未成年，不顯示身形資訊')
  return { minor, fields: F, names: pg.names }
}
