import { diagnostic } from './image-analysis/diagnostics'
import { enrichAlbumPhotos } from './image-analysis/album-photo-metadata'
// 雲端版 API：把網頁原本的 /api/* 呼叫轉成 Supabase 資料庫函式、資料表與雲端引擎呼叫
import { reactive } from 'vue'
import { sb, SUPABASE_KEY, SUPABASE_URL } from './sb'
import { getDictionary, multilingualQueries, searchGroups, setUserDictionary, expandTerm, norm } from './query'
import { resolveName } from './names'
import { appVersion } from './version'

export const authState = reactive({ needLogin: false, ready: false, email: '', userId: '', isOwner: false, hasOwner: true })

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

function isPrivate(): boolean {
  try { return sessionStorage.getItem('wp-private') === '1' } catch { return false }
}

const unwrap = <T>(r: { data: T; error: any }): T => {
  if (r.error) {
    if (r.error.code === 'PGRST301' || /JWT/i.test(r.error.message || '')) authState.needLogin = true
    throw new ApiError(400, r.error.message || '操作失敗')
  }
  return r.data
}
const rpc = async (fn: string, args: any = {}) => unwrap(await sb.rpc(fn, args))

export async function engine(action: string, body: any = {}) {
  const { data, error } = await sb.functions.invoke('wp-engine', { body: { action, ...body } })
  if (error) {
    let msg = error.message
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error } catch { /* 保留原訊息 */ }
    throw new ApiError(400, msg)
  }
  if (data?.error) throw new ApiError(400, data.error)
  return data
}

// 搜尋引擎服務（wp-search）：多引擎圖片搜尋、引擎管理、搜尋診斷
export async function searchEngine(action: string, body: any = {}) {
  const { data, error } = await sb.functions.invoke('wp-search', { body: { action, ...body } })
  if (error) {
    let msg = error.message
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error } catch { /* 保留原訊息 */ }
    throw new ApiError(400, msg)
  }
  if (data?.error) throw new ApiError(400, data.error)
  return data
}

// V3.0 AI 探索代理人（wp-agent）：統一工具調度介面
export async function agentCall(action: string, body: any = {}) {
  const { data, error } = await sb.functions.invoke('wp-agent', { body: { action, ...body } })
  if (error) {
    let msg = error.message
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error } catch { /* 保留原訊息 */ }
    throw new ApiError(400, msg)
  }
  if (data?.error && action !== 'tool') throw new ApiError(400, data.error)
  return data
}

const ADAPTERS = [
  { key: 'wikimedia_commons', name: 'Wikimedia Commons', kind: 'api', description: '自由授權（CC／公有領域）攝影作品，以分類作為相簿，可完整站內瀏覽。', legal_notes: '官方公開 API；逐張標示作者與授權。', default_display_allowed: true, default_base_url: 'https://commons.wikimedia.org/w/api.php', config_fields: [{ key: 'categories', label: '指定分類（每行一個）', type: 'textarea' }, { key: 'min_files', label: '分類最少檔案數', type: 'number', placeholder: '4' }] },
  { key: 'internet_archive', name: 'Internet Archive（圖片館藏）', kind: 'api', description: 'archive.org 公開圖片館藏；具 CC／公有領域授權者可站內瀏覽。', legal_notes: '官方公開 API。', default_display_allowed: true, default_base_url: 'https://archive.org/advancedsearch.php', config_fields: [] },
  { key: 'openverse', name: 'Openverse（CC 授權圖片）', kind: 'api', description: '整合多平台的 CC 授權照片。目前官方 API 需要免費申請的 OAuth Token。', legal_notes: '官方 API；需標示作者。', default_display_allowed: true, default_base_url: 'https://api.openverse.org/v1/images/', config_fields: [{ key: 'token', label: 'OAuth Access Token（必填）', type: 'password' }, { key: 'min_photos', label: '每組最少照片數', type: 'number', placeholder: '3' }] },
  { key: 'rss', name: 'RSS / Atom 訂閱', kind: 'rss', description: '讀取網站公開提供的 RSS／Atom，依關鍵字篩選寫真相關文章，導向原站瀏覽。', legal_notes: '只讀取 RSS 提供的標題、摘要、連結與縮圖。', default_display_allowed: false, default_base_url: '', config_fields: [{ key: 'filter', label: '只收錄符合關鍵字的項目', type: 'checkbox' }, { key: 'enrich', label: '逐篇讀取原文頁面補足封面、照片數與免費狀態', type: 'checkbox' }] },
  { key: 'sitemap', name: 'Sitemap 網站地圖', kind: 'sitemap', description: '讀取 sitemap.xml，依網址規則找出相簿頁並建立索引。', legal_notes: '逐頁讀取前檢查 robots.txt。', default_display_allowed: false, default_base_url: '', config_fields: [{ key: 'include', label: '相簿網址規則（正規表示式）', type: 'text', placeholder: '/gallery/' }, { key: 'exclude', label: '排除網址規則', type: 'text' }, { key: 'max_pages', label: '每次最多讀取頁數', type: 'number', placeholder: '20' }] },
  { key: 'html_index', name: '公開相簿索引頁', kind: 'html', description: '讀取允許擷取的相簿列表頁，以 CSS 選擇器找出相簿連結。', legal_notes: '', default_display_allowed: false, default_base_url: '', config_fields: [{ key: 'selector', label: '相簿連結 CSS 選擇器', type: 'text', placeholder: 'a.gallery' }, { key: 'include', label: '連結網址規則', type: 'text' }, { key: 'pages', label: '額外列表頁網址（每行一個）', type: 'textarea' }, { key: 'max_pages', label: '每次最多讀取相簿數', type: 'number', placeholder: '15' }] },
]

const SETTING_DEFAULTS: Record<string, any> = { auto_update: true, auto_linkcheck: true, personalization: true, private_mode: false, theme: 'blackgold',
  view_mode: 'masonry', default_interval: 12, slideshow_sec: 4, auto_photobooks: true, discovery: { searxng_url: '' }, ai: { enabled: false, provider: 'openai', endpoint: 'https://api.openai.com/v1', model: 'gpt-4o-mini' } }

async function settingsObject() {
  const rows = unwrap(await sb.from('wp_settings').select('key,value')) as any[]
  const out: Record<string, any> = { ...SETTING_DEFAULTS }
  for (const r of rows) out[r.key] = r.value
  return out
}

function meta(counts: any) {
  const d = getDictionary()
  return {
    categories: Object.entries<any>(d.categories).map(([key, v]) => ({ key, zh: v.zh, sensitive: !!v.sensitive, home: !!v.home })),
    countries: Object.entries<any>(d.countries).map(([key, v]) => ({ key, zh: v.zh, group: v.group || 'other' })),
    groups: Object.entries<any>(d.groups).map(([key, zh]) => ({ key, zh })),
    free_status: { full_free: '完整免費', free_preview: '免費試閱', free_registration: '免費但需要註冊', partial_paid: '部分付費', paid: '完全付費', unconfirmed: '尚未確認' },
    source_status: { ok: '正常', pending: '等待驗證', temp_fail: '暫時失效', login_required: '需要登入', no_auto: '不允許自動蒐集', no_display: '不允許站內展示', disabled: '已停用' },
    counts,
  }
}

const EXTERNAL = [['Google', 'https://www.google.com/search?q='], ['Bing', 'https://www.bing.com/search?q='], ['DuckDuckGo', 'https://duckduckgo.com/?q='],
  ['Yahoo! JAPAN', 'https://search.yahoo.co.jp/search?p='], ['Naver', 'https://search.naver.com/search.naver?query='], ['Yandex', 'https://yandex.com/search/?text=']]

async function searchAlbums(q: any) {
  const sg = q.q ? await searchGroups(String(q.q)) : { parsed: null as any, groups: [] as string[][] }
  const parsed = sg.parsed
  let groups = sg.groups
  // 人名自動跨語言：關鍵字是某位人物（任何語言）時，改用該人物所有語言的名稱一起搜尋
  let name = null as any
  if (parsed?.keywords?.length) {
    name = await resolveName(parsed.keywords.join(' ')).catch(() => null)
    if (name) groups = [[...new Set<string>(name.names.map((x: string) => norm(x)).filter((x: string) => x.length >= 2))]]
  }
  const cats = [...arr(q.category), ...(parsed?.categories || [])]
  const ctry = [...arr(q.country), ...(parsed?.countries || [])]
  let sort = q.sort || 'relevance', free = q.free || ''
  if (parsed?.modifiers.includes('newest') && sort === 'relevance') sort = 'newest'
  if ((parsed?.modifiers.includes('free_only') || parsed?.modifiers.includes('no_register')) && !free) free = 'full_free'
  const r: any = await rpc('wp_search', { p: {
    groups, categories: [...new Set(cats)], countries: [...new Set(ctry)], free, sort, page: Number(q.page || 1), page_size: Number(q.page_size || 30),
    person_id: q.person_id || null, source_id: q.source_id || null, include_pending: !!q.include_pending, unviewed: !!q.unviewed,
    adult_only: parsed?.modifiers.includes('adult') || false, seed: q.seed, kwlike: parsed?.keywords?.[0] || '', fuzzy_text: parsed?.keywords?.join(' ') || '' } })
  r.parsed = parsed
  r.name = name
  r.effective = { categories: cats, countries: ctry, free, sort }
  return r
}
const arr = (v: any): string[] => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v.map(String) : [String(v)])

type Handler = (m: RegExpMatchArray, q: any, body: any) => Promise<any>
const routes: [string, RegExp, Handler][] = []
const on = (method: string, pattern: string, h: Handler) => routes.push([method, new RegExp('^' + pattern.replace(/:(\w+)/g, '([^/]+)') + '$'), h])

// ---------- 一般
on('GET', '/meta', async () => meta(await rpc('wp_meta_counts')))
on('GET', '/settings', async () => ({ ...(await settingsObject()), email: authState.email, version: appVersion, cloud: true }))
on('PUT', '/settings', async (_m, _q, b) => {
  const rows = Object.entries(b).filter(([k]) => k in SETTING_DEFAULTS || ['discovery', 'ai'].includes(k)).map(([key, value]) => ({ key, value }))
  if (b.apply_interval_all && b.default_interval !== undefined) unwrap(await sb.from('wp_sources').update({ sched_hours: Number(b.default_interval) || 12, interval_hours: 0, next_run_at: null }).neq('adapter', 'manual'))
  if (rows.length) unwrap(await sb.from('wp_settings').upsert(rows))
  return { ...(await settingsObject()), email: authState.email }
})
on('GET', '/home', async () => rpc('wp_home'))
// V2.4 照片瀑布流與自動寫真集（不需要人物姓名）
on('GET', '/photos/feed', async (_m, q) => rpc('wp_photo_feed', { q: q.q || '', theme: q.theme || '', ctry: q.country || '', min_edge: Number(q.res || 0),
  sort: q.sort || 'relevance', lim: Math.min(120, Number(q.lim || 60)), off: Number(q.off || 0), gkey: q.group || '' }))
// 待審核區與自動套用規則
on('GET', '/check/queue', async (_m, q) => rpc('wp_review_queue2', { reason: q.reason || '', lim: 300, off: Number(q.off || 0), cat: q.cat || '' }))
on('POST', '/check/decide', async (_m, _q, b) => rpc('wp_review_decide2', { ids: b.ids?.length ? b.ids : null, gkey: b.gkey || '', reason: b.reason || '', decision: b.decision,
  basis: b.basis || '', make_rule: b.make_rule || '', rule_match: b.rule_match || '', rule_label: b.rule_label || '', cat: b.cat || '' }))
on('GET', '/check/count', async () => { const r = await sb.from('wp_photos').select('id', { count: 'exact', head: true }).eq('review_state', 'queued'); return { count: r.count || 0 } })
on('GET', '/check/rules', async () => ({ items: await rpc('wp_review_rules_list') }))
on('DELETE', '/check/rules/:id', async (m) => { unwrap(await sb.from('wp_review_rules').update({ enabled: false }).eq('id', Number(m[1]))); return { ok: true } })
// 探索過程中新找到的照片（未成年線索、裸露關鍵字的項目不提供縮圖）
on('GET', '/discovery/found', async (_m, q) => {
  const rows = unwrap(await sb.from('wp_photos').select('id,title,thumb_url,preview_url,image_url,page_url,width,height,display_allowed,license_name,photographer,review_state,review_reason')
    .gte('created_at', String(q.since)).neq('status', 'duplicate').neq('review_state', 'rejected').order('created_at', { ascending: false }).limit(80))
  return { items: (rows || []).filter((p: any) => !['minor_hint', 'nsfw_keyword'].includes(p.review_reason) && p.thumb_url)
    .map((p: any) => ({ ...p, author: p.photographer, license: p.license_name })) }
})
on('GET', '/photos/groups', async (_m, q) => ({ items: await rpc('wp_photo_groups', { theme: q.theme || '', ctry: q.country || '', lim: 80 }) }))
on('GET', '/albums', async (_m, q) => searchAlbums(q))
on('GET', '/search', async (_m, q) => {
  const r = await searchAlbums(q)
  r.people = q.q && Number(q.page || 1) === 1 ? await rpc('wp_people_list', { q: r.name?.in_db ? r.name.label : (r.parsed?.keywords || []).join(' ') || q.q }) : []
  if (q.q && Number(q.page || 1) === 1) r.books = await rpc('wp_bibliography_search', { q: (r.parsed?.keywords || []).join(' ') || q.q, lim: 12 }).catch(() => [])
  return r
})
on('POST', '/search/live', async (_m, _q, b) => {
  const nm = await resolveName(b.q, true).catch(() => null)
  const live = await engine('live_search', { queries: b.queries?.length ? b.queries.slice(0, 3) : nm ? [...new Set([nm.label, ...nm.names.filter((x: string) => /[a-z\u3040-\u30ff\uac00-\ud7af]/i.test(x))])].slice(0, 3) : (await multilingualQueries(b.q)).slice(0, 3) })
  const r = await searchAlbums({ q: b.q })
  r.live = live
  return r
})
on('GET', '/discover', async (_m, q) => {
  const queries = await multilingualQueries(q.q)
  const res = await engine('discover_web', { queries })
  const ext = queries.slice(0, 4).flatMap((x) => EXTERNAL.map(([engineName, base]) => ({ engine: engineName, query: x, url: base + encodeURIComponent(x) })))
  const urls = res.results.map((r: any) => r.url)
  const known = urls.length ? (unwrap(await sb.from('wp_album_links').select('url').in('url', urls)) as any[]).map((x) => x.url) : []
  return { ...res, queries, external_links: ext, results: res.results.map((r: any) => ({ ...r, categories: [], verified: false, already_indexed: known.includes(r.url) })),
    limitation: res.providers.length ? null : '尚未設定可程式存取的搜尋服務（SearXNG 或 Brave Search API）。系統不會爬取搜尋引擎結果頁；請使用下方外部搜尋連結，找到相簿後貼上網址手動匯入。' }
})
on('GET', '/explore/random', async (_m, q) => ({ items: await rpc('wp_random', { mode: q.mode || 'global', ctry: q.country || '', cat: q.category || '', lim: Number(q.limit || 24) }) }))
on('GET', '/recommend', async (_m, q) => ({ items: await rpc('wp_recommend', { lim: Number(q.limit || 24) }) }))
on('GET', '/dictionary/expand', async (_m, q) => ({ term: { terms: await expandTerm(q.q) }, queries: await multilingualQueries(q.q) }))
on('GET', '/dictionary', async () => {
  const r: any = unwrap(await sb.from('wp_settings').select('value').eq('key', 'dictionary_user').maybeSingle())
  const user = r?.value || { categories: {}, countries: {}, concepts: {} }
  setUserDictionary(user)
  return { merged: getDictionary(), user }
})
on('PUT', '/dictionary', async (_m, _q, b) => {
  unwrap(await sb.from('wp_settings').upsert({ key: 'dictionary_user', value: b }))
  setUserDictionary(b)
  return { ok: true, merged: getDictionary() }
})

// ---------- 相簿
on('GET', '/albums/:id', async (m) => { const r = await rpc('wp_album_detail', { aid: Number(m[1]) }); if (!r) throw new ApiError(404, '找不到此寫真集'); return r })
on('GET', '/albums/:id/related', async (m) => ({ items: await rpc('wp_related', { aid: Number(m[1]) }) }))
on('GET', '/albums/:id/photos', async (m) => {
  const a: any = unwrap(await sb.from('wp_albums').select('id,url,display_allowed,license,license_url,photo_count,title,title_original,title_zh,person_id,person_name').eq('id', Number(m[1])).single())
  if (!a.display_allowed) return { display_allowed: false, photos: [], url: a.url, message: '此相簿沒有站內展示授權，請前往原始網站瀏覽。' }
  let photos = unwrap(await sb.from('wp_album_photos').select('*').eq('album_id', a.id).order('idx')) as any[]
  if (!photos.length || (photos.length < Math.min(a.photo_count || 0, 300) && photos.length < 50)) photos = (await engine('album_photos', { album_id: a.id })).photos
  if (photos.length) {
    try {
      const [rowSet, scope] = await Promise.all([
        sb.from('wp_photos').select('canonical_key,image_url,title,description,person_id,person_confirmed,identity_basis').eq('album_id', a.id),
        sb.from('wp_person_source_associations').select('person_id').eq('scope_key','album:'+a.id).maybeSingle(),
      ])
      if (rowSet.error) diagnostic('公開資料', '相簿照片索引暫不可用')
      const index = rowSet.data || []
      const trustedPersonId = scope.data?.person_id || null
      const ids = [...new Set([a.person_id,trustedPersonId,...index.map(row=>row.person_id)].filter((id):id is number=>typeof id==='number' && id>0))]
      const people = ids.length ? await sb.from('wp_people').select('id,name_zh,name_original,name_en,aliases,merged_into').in('id', ids) : null
      if (people?.error) diagnostic('公開資料', '相簿人物別名暫不可用', { http: people.status || undefined })
      photos = enrichAlbumPhotos(photos, index, people?.data || [], {...a,trustedPersonId})
    } catch {
      diagnostic('公開資料', '相簿照片索引暫不可用')
    }
  }
  return { display_allowed: true, photos, license: a.license, license_url: a.license_url }
})
on('POST', '/albums/:id/history', async (m, _q, b) => isPrivate() ? { saved: false, private: true } : rpc('wp_save_history', { aid: Number(m[1]), idx: Number(b.index || 0), is_open: !!b.open }))
on('PATCH', '/albums/:id', async (m, _q, b) => rpc('wp_edit_album', { aid: Number(m[1]), p: b }))
on('DELETE', '/albums/:id', async (m) => { unwrap(await sb.from('wp_albums').delete().eq('id', Number(m[1]))); return { deleted: true } })
on('POST', '/albums/:id/check-link', async (m) => { await engine('check_links', { album_ids: [Number(m[1])] }); return unwrap(await sb.from('wp_albums').select('link_status,last_verified_at').eq('id', Number(m[1])).single()) })
on('GET', '/review', async (_m, q) => rpc('wp_review_queue', { pg: Number(q.page || 1) }))

// ---------- 人物
on('GET', '/people', async (_m, q) => ({ items: await rpc('wp_people_list', { q: q.q || '', country: q.country || '', review: q.review === true || q.review === 'true', pg: Number(q.page || 1), sort: q.sort || 'albums' }) }))
on('GET', '/people/:id', async (m) => { const r = await rpc('wp_person_detail', { pid: Number(m[1]) }); if (!r) throw new ApiError(404, '找不到此人物'); return r })
on('PATCH', '/people/:id', async (m, _q, b) => rpc('wp_edit_person', { pid: Number(m[1]), p: b }))
on('POST', '/people/:id/merge', async (m, _q, b) => rpc('wp_merge_people', { pid: Number(m[1]), other: Number(b.other_id) }))
on('POST', '/people/:id/split', async (m, _q, b) => rpc('wp_split_person', { pid: Number(m[1]), album_ids: b.album_ids, new_name: b.name || '', nat: b.nationality || '' }))
on('GET', '/people/:id/photos', async (m, q) => rpc('wp_person_photos', { pid: Number(m[1]), sort: q.sort || 'newest', pg: Number(q.page || 1), theme: q.theme || '' }))
on('POST', '/people/:id/enrich', async (m) => engine('enrich_person', { person_id: Number(m[1]) }))
on('POST', '/people/:id/theme-photos', async (m) => engine('theme_photos', { person_id: Number(m[1]) }))
on('PATCH', '/people/:id/intro-ai', async (m, _q, b) => { unwrap(await sb.from('wp_people').update({ intro_zh_ai: String(b.text || '').slice(0, 4000) }).eq('id', Number(m[1]))); return { ok: true } })
on('POST', '/people/add', async (_m, _q, b) => engine('person_add', { qid: b.qid }))
on('GET', '/bibliography', async (_m, q) => rpc('wp_bibliography_search', { q: q.q || '', lim: Number(q.limit || 30) }))
on('GET', '/names', async (_m, q) => rpc('wp_name_lookup', { q: q.q || '', lim: Number(q.limit || 5) }))
on('POST', '/people/:id/discover-photos', async (m) => engine('person_photos_discover', { person_id: Number(m[1]) }))

// ---------- 虛擬寫真集
on('GET', '/photobooks', async (_m, q) => ({ items: await rpc('wp_photobooks', { pid: q.person_id ? Number(q.person_id) : null, lim: 200 }) }))
on('POST', '/photobooks/build', async (_m, _q, b) => rpc('wp_build_photobooks', { p: b }))
on('GET', '/photobooks/:id', async (m) => { const r = await rpc('wp_photobook_open', { vid: Number(m[1]) }); if (!r) throw new ApiError(404, '找不到此寫真集'); return r })
on('PATCH', '/photobooks/:id', async (m, _q, b) => rpc('wp_photobook_update', { vid: Number(m[1]), p: b }))
on('POST', '/photobooks/:id/reorder', async (m, _q, b) => { await rpc('wp_photobook_reorder', { vid: Number(m[1]), ids: b.ids }); return { ok: true } })
on('POST', '/photobooks/:id/progress', async (m, _q, b) => { if (!isPrivate()) await rpc('wp_photobook_progress', { vid: Number(m[1]), pid: Number(b.photo_id), pos: Number(b.position) }); return { ok: true } })
on('POST', '/photobooks/:id/refresh', async (m) => rpc('wp_refresh_photobooks', { only_id: Number(m[1]) }))
on('DELETE', '/photobooks/:id/items/:pid', async (m) => { unwrap(await sb.from('wp_virtual_album_items').delete().eq('album_id', Number(m[1])).eq('photo_id', Number(m[2]))); return { ok: true } })
on('DELETE', '/photobooks/:id', async (m) => { unwrap(await sb.from('wp_virtual_albums').delete().eq('id', Number(m[1]))); return { ok: true } })
on('GET', '/photo-review', async () => ({ items: await rpc('wp_photo_review_list') }))
on('POST', '/photo-review/:id', async (m, _q, b) => rpc('wp_photo_review_resolve', { qid: Number(m[1]), action: b.action, pid: b.person_id ?? null }))
on('POST', '/photos/import', async (_m, _q, b) => engine('import_photo', b))

// ---------- 探索
on('GET', '/discovery', async () => rpc('wp_discovery_status'))
on('POST', '/discovery/start', async () => { throw new ApiError(410, '請在全球智慧搜尋開始新任務') })
on('POST', '/discovery/:id/:action', async (m) => { const r = await rpc('wp_discovery_control', { jid: Number(m[1]), action: m[2] }); return r })
on('PATCH', '/discovery/countries/:c', async (m, _q, b) => { unwrap(await sb.from('wp_discovery_countries').update(b).eq('country', m[1])); return { ok: true } })

// ---------- 收藏、資料夾、追蹤、紀錄
on('GET', '/favorites', async (_m, q) => rpc('wp_favorites_list', { t: q.type || 'album', folder: q.folder_id === undefined || q.folder_id === '' ? null : Number(q.folder_id), tag: q.tag || '', q: q.q || '' }))
on('POST', '/favorites', async (_m, _q, b) => rpc('wp_add_favorite', { t: b.type, tid: Number(b.id), folder: b.folder_id ?? null, tags: b.tags || [], note: b.note || '' }))
on('DELETE', '/favorites/:type/:id', async (m) => { unwrap(await sb.from('wp_favorites').delete().eq('target_type', m[1]).eq('target_id', Number(m[2]))); return { favorited: false } })
on('GET', '/favorites/export', async () => rpc('wp_export_user_data'))
on('POST', '/favorites/import', async (_m, _q, b) => rpc('wp_import_user_data', { d: b }))
on('POST', '/favorites/batch-move', async (_m, _q, b) => { unwrap(await sb.from('wp_favorites').update({ folder_id: b.folder_id || null }).in('id', b.ids)); return { moved: b.ids.length } })
on('POST', '/favorites/batch-tag', async (_m, _q, b) => {
  const rows = unwrap(await sb.from('wp_favorites').select('id,tags').in('id', b.ids)) as any[]
  for (const r of rows) unwrap(await sb.from('wp_favorites').update({ tags: [...new Set([...(r.tags || []), ...(b.add || [])])].filter((t) => !(b.remove || []).includes(t)) }).eq('id', r.id))
  return { ok: true }
})
on('PATCH', '/favorites/:id', async (m, _q, b) => { unwrap(await sb.from('wp_favorites').update(b).eq('id', Number(m[1]))); return { ok: true } })
on('GET', '/folders', async () => rpc('wp_folders_list'))
on('POST', '/folders', async (_m, _q, b) => {
  const name = String(b.name || '').trim().slice(0, 60)
  if (!name) throw new ApiError(400, '請輸入資料夾名稱')
  return unwrap(await sb.from('wp_folders').insert({ name, sort: Date.now() % 1e9 }).select('id').single())
})
on('POST', '/folders/reorder', async (_m, _q, b) => { for (const [i, id] of b.ids.entries()) unwrap(await sb.from('wp_folders').update({ sort: i }).eq('id', id)); return { ok: true } })
on('PATCH', '/folders/:id', async (m, _q, b) => { unwrap(await sb.from('wp_folders').update(b).eq('id', Number(m[1]))); return { ok: true } })
on('DELETE', '/folders/:id', async (m) => { unwrap(await sb.from('wp_favorites').update({ folder_id: null }).eq('folder_id', Number(m[1]))); unwrap(await sb.from('wp_folders').delete().eq('id', Number(m[1]))); return { ok: true } })
on('POST', '/follows/:id', async (m) => { unwrap(await sb.from('wp_follows').upsert({ person_id: Number(m[1]) })); return { following: true } })
on('DELETE', '/follows/:id', async (m) => { unwrap(await sb.from('wp_follows').delete().eq('person_id', Number(m[1]))); return { following: false } })
on('GET', '/history', async (_m, q) => ({ items: await rpc('wp_history_list', { lim: Number(q.limit || 60) }) }))
on('DELETE', '/history', async () => { unwrap(await sb.from('wp_history').delete().gte('album_id', 0)); return { cleared: true } })
on('POST', '/privacy/clear', async (_m, _q, b) => {
  if (b.history || b.recommend) { unwrap(await sb.from('wp_history').delete().gte('album_id', 0)); unwrap(await sb.from('wp_photo_views').delete().gte('photo_id', 0)) }
  return { ok: true }
})

// ---------- 來源
on('GET', '/adapters', async () => ({ items: ADAPTERS }))
const adapterName = (k: string) => ADAPTERS.find((a) => a.key === k)?.name || (k === 'manual' ? '手動匯入' : k)
const sourceOut = (s: any) => ({ ...s, adapter_name: adapterName(s.adapter), config: Object.fromEntries(Object.entries(s.config || {}).map(([k, v]) => [k, /token|key/.test(k) && v ? '••••••••' : v])) })
on('GET', '/sources', async () => ({ items: (unwrap(await sb.from('wp_sources').select('*').order('enabled', { ascending: false }).order('id')) as any[]).map(sourceOut) }))
on('GET', '/sources-export', async () => {
  const rows = unwrap(await sb.from('wp_sources').select('name,adapter,base_url,config,keywords,enabled,interval_hours,auto_collect_allowed,display_allowed,cover_hotlink,adult_verified_source,terms_note').neq('adapter', 'manual')) as any[]
  return { app: 'WorldPhotobook', kind: 'sources', version: 2, sources: rows.map((r) => ({ ...r, config: Object.fromEntries(Object.entries(r.config || {}).map(([k, v]) => [k, /token|key/.test(k) ? '' : v])) })) }
})
on('POST', '/sources-import', async (_m, _q, b) => {
  if (b.app !== 'WorldPhotobook' || b.kind !== 'sources') throw new ApiError(400, '不是世界寫真館來源設定匯出檔')
  const rows = (b.sources || []).filter((s: any) => ADAPTERS.some((a) => a.key === s.adapter)).map((s: any) => ({ ...s, enabled: false, status: 'pending' }))
  if (rows.length) unwrap(await sb.from('wp_sources').insert(rows))
  return { imported: rows.length }
})
on('GET', '/sources/:id', async (m) => {
  const id = Number(m[1])
  const s = unwrap(await sb.from('wp_sources').select('*').eq('id', id).single())
  const logs = unwrap(await sb.from('wp_source_logs').select('at,level,message').eq('source_id', id).order('id', { ascending: false }).limit(100))
  const runs = unwrap(await sb.from('wp_job_runs').select('*').eq('source_id', id).order('id', { ascending: false }).limit(20))
  return { ...sourceOut(s), logs, runs }
})
function validSource(b: any, partial: boolean) {
  const out: any = {}
  if (!partial || 'adapter' in b) { if (!ADAPTERS.some((a) => a.key === b.adapter)) throw new ApiError(400, '請選擇正確的來源類型'); out.adapter = b.adapter }
  if (!partial || 'name' in b) { if (!String(b.name || '').trim()) throw new ApiError(400, '請輸入來源名稱'); out.name = String(b.name).trim().slice(0, 100) }
  if (!partial || 'base_url' in b) {
    const u = String(b.base_url || '').trim() || ADAPTERS.find((a) => a.key === b.adapter)?.default_base_url || ''
    if (u) { let p: URL; try { p = new URL(u) } catch { throw new ApiError(400, '網址格式不正確') }
      if (!['http:', 'https:'].includes(p.protocol)) throw new ApiError(400, '只允許 http／https 網址')
      if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(p.hostname)) throw new ApiError(400, '不允許內部網址') }
    out.base_url = u
  }
  for (const k of ['enabled', 'auto_collect_allowed', 'display_allowed', 'cover_hotlink', 'adult_verified_source']) if (k in b) out[k] = !!b[k]
  // V2.6：排程改由搜尋服務（多層探索）執行，舊引擎的 interval_hours 固定為 0，頻率存於 sched_hours
  if ('interval_hours' in b) { if (![0, 1, 6, 12, 24, 168].includes(Number(b.interval_hours))) throw new ApiError(400, '更新頻率不正確'); out.sched_hours = Number(b.interval_hours); out.interval_hours = 0; out.next_run_at = null; out.next_kind = 'scheduled' }
  if (out.base_url !== undefined) { out.site_url = out.base_url; if (!('feed_url' in b)) out.feed_url = '' }
  if ('feed_url' in b) { const f = String(b.feed_url || '').trim(); if (f && !/^https?:\/\//.test(f)) throw new ApiError(400, 'RSS 網址格式不正確'); out.feed_url = f }
  if ('brave_max_calls' in b) out.brave_max_calls = Math.max(1, Math.min(10, Number(b.brave_max_calls) || 3))
  if ('keywords' in b) out.keywords = (b.keywords || []).map(String).filter(Boolean).slice(0, 40)
  if ('status' in b) out.status = b.status
  if ('terms_note' in b) out.terms_note = String(b.terms_note || '').slice(0, 1000)
  return out
}
on('POST', '/sources', async (_m, _q, b) => {
  const row = { ...validSource(b, false), config: b.config || {}, status: 'pending' }
  return sourceOut(unwrap(await sb.from('wp_sources').insert(row).select('*').single()))
})
on('PATCH', '/sources/:id', async (m, _q, b) => {
  const id = Number(m[1])
  const cur: any = unwrap(await sb.from('wp_sources').select('*').eq('id', id).single())
  const patch = validSource(b, true)
  if (b.config) patch.config = Object.fromEntries(Object.entries(b.config).map(([k, v]: any) => [k, typeof v === 'string' && v.startsWith('••••') ? cur.config?.[k] || '' : v]))
  if (patch.enabled === false) patch.status = 'disabled'
  else if (patch.enabled === true && cur.status === 'disabled') patch.status = 'pending'
  unwrap(await sb.from('wp_sources').update(patch).eq('id', id))
  return { ok: true }
})
on('DELETE', '/sources/:id', async (m) => {
  const s: any = unwrap(await sb.from('wp_sources').select('adapter').eq('id', Number(m[1])).single())
  if (s.adapter === 'manual') throw new ApiError(400, '手動匯入來源不可刪除')
  unwrap(await sb.from('wp_sources').delete().eq('id', Number(m[1])))
  return { deleted: true }
})
on('POST', '/sources/:id/test', async (m) => engine('test_source', { id: Number(m[1]) }))
on('POST', '/sources/:id/run', async (m) => engine('run_source', { id: Number(m[1]) }))
on('POST', '/sources/run-all', async () => { throw new ApiError(410, '請開啟指定來源並手動搜尋') })
on('POST', '/sources/detect', async (_m, _q, b) => engine('detect_feeds', { url: b.url }))
on('POST', '/import-url', async (_m, _q, b) => engine('import_url', b))
on('POST', '/link-check', async (_m, _q, b) => engine('check_links', { limit: b.limit || 10 }))
on('GET', '/jobs', async () => ({ runs: unwrap(await sb.from('wp_job_runs').select('*').order('id', { ascending: false }).limit(50)) }))

// ---------- AI 與機密
on('GET', '/ai', async () => { const s = await settingsObject(); const k = await engine('secret_status'); return { ...s.ai, api_key: k.keys.includes('ai_key') ? '••••••••' : '', has_key: k.keys.includes('ai_key') } })
on('PUT', '/ai', async (_m, _q, b) => {
  const { api_key, has_key, ...cfg } = b
  unwrap(await sb.from('wp_settings').upsert({ key: 'ai', value: cfg }))
  if (api_key && !String(api_key).includes('•')) await engine('set_secret', { key: 'ai_key', value: api_key })
  return { ...cfg, api_key: api_key ? '••••••••' : '' }
})
on('POST', '/ai/test', async () => engine('ai_test'))
on('POST', '/ai/translate/:id', async (m) => engine('ai_translate', { album_id: Number(m[1]) }))
on('POST', '/secret', async (_m, _q, b) => engine('set_secret', b))
on('GET', '/secrets', async () => engine('secret_status'))

// ---------- 完整備份與還原（下載 JSON 檔）
export const BACKUP_TABLES = ['wp_settings', 'wp_sources', 'wp_people', 'wp_albums', 'wp_album_categories', 'wp_album_links', 'wp_album_photos', 'wp_photo_licenses',
  'wp_photos', 'wp_photo_sources', 'wp_album_rules', 'wp_virtual_albums', 'wp_virtual_album_items', 'wp_folders', 'wp_favorites', 'wp_follows', 'wp_history',
  'wp_reading_progress', 'wp_photo_views', 'wp_photo_review_queue', 'wp_discovery_countries']
const KEYS: Record<string, string> = { wp_settings: 'key', wp_album_categories: 'album_id,category', wp_follows: 'person_id', wp_history: 'album_id', wp_virtual_album_items: 'album_id,photo_id',
  wp_reading_progress: 'target_type,target_id', wp_photo_views: 'photo_id', wp_discovery_countries: 'country' }
on('GET', '/backup', async () => {
  const out: any = { app: 'WorldPhotobook', kind: 'full-backup', version: 2, exported_at: new Date().toISOString(), tables: {} }
  for (const t of BACKUP_TABLES) {
    const rows: any[] = []
    for (let from = 0; ; from += 1000) {
      const chunk = unwrap(await sb.from(t).select('*').range(from, from + 999)) as any[]
      rows.push(...chunk)
      if (chunk.length < 1000) break
    }
    out.tables[t] = rows
  }
  return out
})
on('POST', '/restore', async (_m, _q, b) => {
  if (b.app !== 'WorldPhotobook' || b.kind !== 'full-backup') throw new ApiError(400, '不是世界寫真館完整備份檔')
  let n = 0
  for (const t of BACKUP_TABLES) {
    const rows = b.tables?.[t] || []
    for (let i = 0; i < rows.length; i += 500) {
      unwrap(await sb.from(t).upsert(rows.slice(i, i + 500), { onConflict: KEYS[t] || 'id' }))
      n += Math.min(500, rows.length - i)
    }
  }
  return { restored: n }
})

export async function api<T = any>(path: string, opts: { method?: string; body?: any; query?: Record<string, any> } = {}): Promise<T> {
  const method = opts.method || (opts.body !== undefined ? 'POST' : 'GET')
  const p = path.split('?')[0]
  for (const [m, re, h] of routes) {
    if (m !== method) continue
    const mm = p.match(re)
    if (mm) return h(mm, opts.query || {}, opts.body || {})
  }
  throw new ApiError(404, `找不到操作：${method} ${p}`)
}

export const get = <T = any>(p: string, query?: Record<string, any>) => api<T>(p, { query })
export const post = <T = any>(p: string, body: any = {}) => api<T>(p, { method: 'POST', body })
export const patch = <T = any>(p: string, body: any) => api<T>(p, { method: 'PATCH', body })
export const put = <T = any>(p: string, body: any) => api<T>(p, { method: 'PUT', body })
export const del = <T = any>(p: string) => api<T>(p, { method: 'DELETE' })

export interface AlbumCard {
  id: number; title: string; title_zh?: string; person_id?: number; person_name?: string; country?: string
  categories: string[]; cover_url?: string; photo_count?: number; free_status: string; published_at?: string
  collected_at?: string; display_allowed?: boolean | number; link_status?: string; source_name?: string; fav?: boolean
  last_index?: number | null; review_status?: string; age_status?: string; missing?: boolean
}

export async function refreshAuth() {
  const { data } = await sb.auth.getSession()
  const s = data.session
  authState.email = s?.user?.email || ''
  authState.userId = s?.user?.id || ''
  if (!s) { authState.needLogin = true; authState.ready = true; return false }
  const st: any = (await sb.rpc('wp_owner_status')).data || {}
  authState.hasOwner = !!st.has_owner
  authState.isOwner = !!st.is_owner
  authState.needLogin = !st.is_owner
  authState.ready = true
  return !!st.is_owner
}

// V3.1 免費圖片搜尋引擎（Unsplash、Pixabay、聯合搜尋、API 設定中心、AI 工具）
export async function freeCall(action: string, body: any = {}) {
  const { data, error } = await sb.functions.invoke('wp-free', { body: { action, ...body } })
  if (error) {
    let msg = error.message
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error } catch { /* 保留原訊息 */ }
    throw new ApiError(400, msg)
  }
  if (data?.error && action !== 'tool') throw new ApiError(400, data.error)
  return data
}

// V3.2 搜尋閘道：多搜尋引擎自動切換＋原子化額度（Brave → Google Serper → SerpApi → Gemini）
export async function gwCall(action: string, body: any = {}, signal?: AbortSignal) {
  if (signal) {
    const {data:{session}}=await sb.auth.getSession()
    const response=await fetch(SUPABASE_URL+'/functions/v1/wp-gw',{
      method:'POST',signal,headers:{'Content-Type':'application/json',apikey:SUPABASE_KEY,
        Authorization:'Bearer '+(session?.access_token || SUPABASE_KEY)},body:JSON.stringify({action,...body}),
    })
    const data=await response.json().catch(()=>undefined)
    if (!response.ok || !data || data.error) {
      throw Object.assign(new ApiError(response.status,typeof data?.error==='string' ? data.error : '圖片搜尋閘道 HTTP '+response.status),
        {retryAfter:response.headers.get('Retry-After')})
    }
    return data
  }

  const { data, error } = await sb.functions.invoke('wp-gw', { body: { action, ...body } })
  if (error) {
    const response: unknown = error.context
    const status = response instanceof Response ? response.status : 0
    let message = error.message
    try {
      if (response instanceof Response) {
        const json = await response.json()
        if (typeof json?.error === 'string') message = json.error
      }
    } catch { /* 保留原訊息 */ }
    diagnostic('Supabase 閘道', status ? '閘道回應錯誤' : '閘道連線未取得 HTTP 回應', { http: status || undefined })
    throw new ApiError(status, message)
  }
  if (data?.error) {
    diagnostic('Supabase 閘道', '閘道已回應，操作失敗', { http: 200 })
    throw new ApiError(200, data.error)
  }
  diagnostic('Supabase 閘道', data?.all_unavailable ? '閘道已回應，搜尋來源暫不可用' : '閘道已回應', { http: 200 })
  return data
}
