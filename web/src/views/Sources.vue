<template>
  <div class="page">
    <div class="eyebrow">SOURCES</div>
    <h1 class="page-title">來源管理中心</h1>
    <p class="page-sub">每個來源需先「測試連線」確認可用性、robots.txt 與免費瀏覽狀態，並由你確認網站條款後才啟用。系統不會繞過登入、付費牆、CAPTCHA 或反爬蟲限制。</p>
    <div class="row bar">
      <button class="btn primary" @click="openNew()"><Icon name="plus" :size="16" />新增來源</button>
      <button class="btn" @click="detectOpen = true"><Icon name="search" :size="16" />自動偵測 RSS／Sitemap</button>
      <button class="btn" @click="importOpen = true"><Icon name="download" :size="16" />匯入公開相簿網址</button>
      <span class="spacer" />
      <router-link to="/review" class="btn small">待審核 <span class="badge warn">{{ app.meta?.counts.pending ?? 0 }}</span></router-link>
      <button class="btn small primary" @click="repairAllOpen()"><Icon name="refresh" :size="14" />一鍵修復全部失效來源</button>
      <button class="btn small" :disabled="allBusy" @click="runAll"><Icon name="refresh" :size="14" />{{ allBusy ? '更新中…' : '全部更新' }}</button>
      <button class="btn small" :disabled="linkBusy" @click="linkCheck">{{ linkBusy ? '檢查中…' : '檢查失效連結' }}</button>
      <button class="btn small" @click="exportSrc"><Icon name="download" :size="14" />匯出設定</button>
      <label class="btn small"><Icon name="upload" :size="14" />匯入設定<input type="file" accept="application/json" hidden @change="importSrc" /></label>
    </div>

    <PhotoSites />
    <div class="list">
      <div v-for="s in items" :key="s.id" class="src panel" :class="{ off: !s.enabled }">
        <div class="main">
          <div class="row">
            <b class="name">{{ s.name }}</b>
            <span class="badge" :class="statusCls(s.status)">{{ s.status_label || app.meta?.source_status[s.status] || s.status }}</span>
            <span class="badge">{{ s.adapter_name }}</span>
            <span v-if="s.display_allowed" class="badge ok">可站內展示</span>
            <span v-if="s.running" class="badge warn">更新中…</span>
          </div>
          <div class="muted small url">{{ s.site_url || s.base_url }}<template v-if="s.feed_url && s.feed_url !== (s.site_url || s.base_url)"> · RSS：{{ s.feed_url }}</template></div>
          <div v-if="s.counts" class="row small stats">
            <span>照片 <b>{{ s.counts.photos }}</b></span><span>正式相簿 {{ s.counts.albums }}</span><span>虛擬寫真集 {{ s.counts.virtual_books }}</span>
            <span>高解析 {{ s.counts.hires }}</span><span>最近新增 {{ s.counts.last_added }}</span><span>重複 {{ s.counts.duplicates }}</span>
            <span>站內展示 {{ s.counts.inline }}</span><span>僅原站 {{ s.counts.origin_only }}</span>
            <span v-if="s.stats?.brave_last">Brave 上次 {{ s.stats.brave_last.images }} 張／{{ s.stats.brave_last.calls }} 次</span>
          </div>
          <div class="row small muted stats">
            <span>方式：{{ methodText(s) }}</span>
            <span>頻率：{{ intervalName(s.sched_hours ?? s.interval_hours) }}</span>
            <span>最近更新：{{ tpe(s.last_run_at) || '從未' }}</span>
            <span v-if="s.next_run_at && s.enabled && s.adapter !== 'manual'">下次（{{ KIND[s.next_kind] || '正常排程' }}）：{{ tpe(s.next_run_at) }}</span>
          </div>
          <div v-if="s.status_detail" class="muted small">{{ s.status_detail }}</div>
          <div v-if="s.last_error" class="err small">{{ s.last_error }}</div>
          <div v-if="s.fix_hint" class="hint small">修復方式：{{ s.fix_hint }}</div>
          <div v-if="s.terms_note" class="muted small">備註：{{ s.terms_note }}</div>
        </div>
        <div class="ops">
          <label class="switch" :title="s.enabled ? '停用' : '啟用'"><input type="checkbox" :checked="!!s.enabled" @change="toggle(s)" /><span /></label>
          <template v-if="s.adapter !== 'manual'">
            <button class="btn small primary" :disabled="!!busy[s.id]" @click="act(s, 'source_repair', '自動修復')">{{ busy[s.id] === 'source_repair' ? '修復中…' : '自動修復' }}</button>
            <button class="btn small" :disabled="!!busy[s.id]" @click="act(s, 'source_run', '立即更新')">{{ busy[s.id] === 'source_run' ? '更新中…' : '立即更新' }}</button>
            <button class="btn small" :disabled="!!busy[s.id]" @click="act(s, 'source_detect', '重新偵測')">{{ busy[s.id] === 'source_detect' ? '偵測中…' : '重新偵測' }}</button>
            <button class="btn small" :disabled="!!busy[s.id]" @click="act(s, 'deep', '深度探索')">{{ busy[s.id] === 'deep' ? '探索中…' : '深度探索' }}</button>
            <button class="btn small" :disabled="!!busy[s.id]" @click="braveSite(s)">{{ busy[s.id] === 'brave' ? '搜尋中…' : `Brave 指定網站（≤${s.brave_max_calls || 3} 次）` }}</button>
            <button class="btn small" :disabled="!!busy[s.id]" @click="act(s, 'source_test_all', '測試所有方式')">{{ busy[s.id] === 'source_test_all' ? '測試中…' : '測試所有方式' }}</button>
            <button class="btn small" @click="showDetail(s)">詳細錯誤</button>
          </template>
          <button class="btn small" @click="openEdit(s)">設定</button>
          <button class="btn small" @click="showLogs(s)">紀錄</button>
          <button class="btn small" @click="browseSource(s)">相簿</button>
          <button v-if="siteUrl(s.site_url || s.base_url)" class="btn small primary" @click="read(s)">閱讀網頁</button>
          <FavButton type="source" :id="s.id" :on="hearts.has(s.id)" @change="v => v ? hearts.add(s.id) : hearts.delete(s.id)" />
          <button v-if="s.adapter !== 'manual'" class="btn small danger" @click="remove(s)">刪除</button>
        </div>
      </div>
    </div>

    <Modal :open="editOpen" :title="ed.id ? '來源設定' : '新增來源'" width="680px" @close="editOpen = false">
      <label class="field">來源類型
        <select v-model="ed.adapter" class="select" :disabled="!!ed.id" @change="onAdapter">
          <option v-for="a in adapters" :key="a.key" :value="a.key">{{ a.name }}</option>
        </select>
      </label>
      <div v-if="adapter" class="muted small">{{ adapter.description }} {{ adapter.legal_notes }}</div>
      <div class="grid2">
        <label class="field">名稱<input v-model="ed.name" class="input" /></label>
        <label class="field">網站首頁網址（RSS 會自動偵測）<input v-model="ed.base_url" class="input" placeholder="https://" /></label>
        <label class="field">實際 RSS／Atom 訂閱網址（選填，留空自動偵測）<input v-model="ed.feed_url" class="input" placeholder="https://…/feed" /></label>
        <label class="field">Brave 指定網站搜尋：每次最多 API 請求<input v-model.number="ed.brave_max_calls" class="input" type="number" min="1" max="10" /></label>
      </div>
      <label class="field">搜尋關鍵字（每行一個，空白則使用預設；可用多語言）<textarea v-model="ed.keywordsText" class="textarea" placeholder="swimsuit model&#10;水着 グラビア&#10;비키니 화보" /></label>
      <div class="grid2">
        <label class="field">更新頻率
          <select v-model.number="ed.interval_hours" class="select">
            <option :value="1">每小時</option><option :value="6">每 6 小時</option><option :value="12">每 12 小時（預設）</option>
            <option :value="24">每日</option><option :value="168">每週</option><option :value="0">僅手動更新</option>
          </select>
        </label>
        <label class="field">狀態
          <select v-model="ed.status" class="select"><option v-for="(v, k) in app.meta?.source_status || {}" :key="k" :value="k">{{ v }}</option></select>
        </label>
      </div>
      <template v-for="f in adapter?.config_fields || []" :key="f.key">
        <label v-if="f.type === 'checkbox'" class="check"><input v-model="ed.config[f.key]" type="checkbox" />{{ f.label }}</label>
        <label v-else class="field">{{ f.label }}
          <textarea v-if="f.type === 'textarea'" v-model="ed.config[f.key]" class="textarea" />
          <input v-else v-model="ed.config[f.key]" class="input" :type="f.type === 'password' ? 'password' : f.type === 'number' ? 'number' : 'text'" :placeholder="f.placeholder" />
        </label>
      </template>
      <div class="grid2">
        <label class="field">預設寫真類型（選填）
          <select v-model="ed.config.default_categories" class="select" multiple size="4"><option v-for="c in app.meta?.categories || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select>
        </label>
        <label class="field">預設國家（選填）
          <select v-model="ed.config.default_country" class="select"><option value="">自動判斷</option><option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select>
        </label>
      </div>
      <div class="panel legal">
        <b>使用權限確認</b>
        <label class="check"><input v-model="ed.auto_collect_allowed" type="checkbox" />我已確認此網站的使用條款與 robots.txt 允許自動讀取公開索引</label>
        <label class="check"><input v-model="ed.display_allowed" type="checkbox" />此來源的圖片授權允許站內展示（例如 CC、公有領域、官方 API 授權）</label>
        <label class="check"><input v-model="ed.cover_hotlink" type="checkbox" />顯示來源提供的封面縮圖（由瀏覽器直接向原站載入，不經代理）</label>
        <label class="check"><input v-model="ed.adult_verified_source" type="checkbox" />此來源只刊登已成年人物（例如成年模特兒經紀公司官方網站）</label>
      </div>
      <label class="field">網站條款備註<textarea v-model="ed.terms_note" class="textarea" style="min-height:60px" /></label>
      <template #footer><button class="btn" @click="editOpen = false">取消</button><button class="btn primary" @click="save">儲存</button></template>
    </Modal>

    <Modal :open="detectOpen" title="自動偵測 RSS／Sitemap" @close="detectOpen = false">
      <div class="row"><input v-model="detectUrl" class="input" style="flex:1" placeholder="網站首頁，例如 https://www.example.com/" /><button class="btn primary" :disabled="detectBusy" @click="detect">{{ detectBusy ? '偵測中…' : '偵測' }}</button></div>
      <template v-if="detected">
        <div v-for="n in detected.notes" :key="n" class="err small">{{ n }}</div>
        <div v-if="detected.robots_allowed === false" class="err small">robots.txt 不允許自動讀取此網站，建議不要新增。</div>
        <b>RSS／Atom</b>
        <div v-for="f in detected.feeds" :key="f.url" class="row"><span class="small" style="flex:1;word-break:break-all">{{ f.title || f.url }}<br /><span class="muted">{{ f.url }}</span></span><button class="btn small" @click="openNew('rss', f.url, f.title)">使用</button></div>
        <div v-if="!detected.feeds.length" class="muted small">沒有找到 RSS。</div>
        <b>Sitemap</b>
        <div v-for="u in detected.sitemaps" :key="u" class="row"><span class="small muted" style="flex:1;word-break:break-all">{{ u }}</span><button class="btn small" @click="openNew('sitemap', u)">使用</button></div>
        <div v-if="!detected.sitemaps.length" class="muted small">robots.txt 未列出 Sitemap。</div>
      </template>
    </Modal>

    <Modal :open="detailOpen" :title="`詳細資訊：${detailSrc?.name || ''}`" width="760px" @close="detailOpen = false">
      <div v-if="detailRes" class="small detail">
        <div v-if="detailRes.status_label"><b>結果：</b>{{ detailRes.status_label }}<span v-if="detailRes.added !== undefined"> · 新增 {{ detailRes.added }} 張</span><span v-if="detailRes.elapsed_ms"> · {{ (detailRes.elapsed_ms / 1000).toFixed(1) }} 秒</span></div>
        <div v-if="detailRes.fix_hint" class="hint">修復方式：{{ detailRes.fix_hint }}</div>
        <div v-for="(r, k) in detailRes.report || {}" :key="k" class="layer"><b>{{ LAYER[k] || k }}</b>：<span :class="r.ok ? 'ok' : 'err'">{{ r.ok ? '可用' : (labels[r.status] || r.status || '不適用') }}</span> {{ r.message }}</div>
        <template v-if="detailRes.http || detailRes.rss">
          <div class="layer"><b>HTTP</b>：{{ detailRes.http?.status ?? '—' }} · {{ detailRes.http?.content_type }} {{ detailRes.http?.error }}</div>
          <div class="layer"><b>robots.txt</b>：{{ { allowed: '允許', disallowed: '不允許（只能原站瀏覽）', none: '未提供' }[detailRes.robots as string] || detailRes.robots }}</div>
          <div class="layer"><b>RSS／Atom</b>：<template v-if="detailRes.rss?.ok"><div v-for="f in detailRes.rss.feeds" :key="f.url">{{ f.kind }} · {{ f.items }} 則 · 圖片 {{ f.images }} · <span class="muted">{{ f.url }}</span></div></template><span v-else class="err">{{ detailRes.rss?.message }}</span></div>
          <div class="layer"><b>Sitemap</b>：{{ detailRes.sitemap?.ok ? detailRes.sitemap.sitemaps.length + ' 個' : '未提供' }}</div>
          <div v-if="detailRes.image" class="layer"><b>圖片載入</b>：<span :class="detailRes.image.ok ? 'ok' : 'err'">{{ detailRes.image.ok ? '正常' : '失敗' }}</span> {{ detailRes.image.content_type || detailRes.image.message }}</div>
          <div class="layer"><b>Brave 指定網站</b>：預計 {{ detailRes.brave?.estimated_calls }} 次請求 · {{ detailRes.brave?.queries?.join('、') }}</div>
          <div class="layer"><b>權限</b>：自動蒐集 {{ detailRes.permission?.auto_collect_allowed ? '已確認' : '未確認' }} · 站內展示 {{ detailRes.permission?.display_allowed ? '允許' : '不允許' }} · <span class="muted">{{ detailRes.permission?.note }}</span></div>
        </template>
        <template v-if="detailRes.feeds && !detailRes.rss"><div v-for="f in detailRes.feeds" :key="f.url" class="layer">{{ f.kind }} · {{ f.items }} 則 · <span class="muted">{{ f.url }}</span></div><div v-if="!detailRes.feeds.length" class="err">沒有找到 RSS／Atom</div></template>
      </div>
      <div v-else-if="detailSrc" class="small detail">
        <div><b>狀態：</b>{{ detailSrc.status_label }}</div>
        <div v-if="detailSrc.last_error" class="err">{{ detailSrc.last_error }}</div>
        <div v-if="detailSrc.fix_hint" class="hint">修復方式：{{ detailSrc.fix_hint }}</div>
        <div class="layer"><b>RSS 網址</b>：{{ detailSrc.feed_url || '未偵測到' }}</div>
        <div class="layer"><b>可用方式</b>：{{ methodText(detailSrc) }}</div>
        <div v-for="n in detailSrc.last_checks?.notes || []" :key="n" class="layer muted">{{ n }}</div>
        <div class="layer muted">檢查時間：{{ tpe(detailSrc.last_checks?.at) }}</div>
      </div>
    </Modal>

    <Modal :open="braveOpen" :title="`Brave 指定網站搜尋：${braveSrc?.name || ''}`" width="900px" @close="braveOpen = false">
      <div v-if="braveRes" class="small">{{ braveRes.message }}<span v-if="braveRes.hidden_nsfw || braveRes.hidden_minor_hint" class="muted"> · 已排除：裸露 {{ braveRes.hidden_nsfw }}、未成年線索 {{ braveRes.hidden_minor_hint }}</span></div>
      <div v-if="braveRes" class="muted small">關鍵字：{{ braveRes.queries?.join('、') }}</div>
      <div class="bmasonry">
        <button v-for="(p, i) in braveRes?.items || []" :key="p.id" class="btile" @click="vStart = i; vOpen = true">
          <img :src="p.thumb_url" loading="lazy" referrerpolicy="no-referrer" alt="" />
        </button>
      </div>
    </Modal>
    <ImmersiveViewer v-if="vOpen" :photos="braveRes?.items || []" :start="vStart" :title="braveSrc?.name" @close="vOpen = false" />

    <Modal :open="repairOpen" title="一鍵修復全部失效來源" @close="repairOpen = false">
      <div v-if="repairEst" class="small">
        <p>將重新偵測並依序嘗試 RSS → 官方 API → Sitemap{{ repairBrave ? ' → Brave 指定網站搜尋' : '' }}。</p>
        <div v-for="e in repairEst.estimate" :key="e.id" class="layer">{{ e.name }}（{{ labels[e.status] || e.status }}）：網站請求約 {{ e.site_requests }} 次<span v-if="e.brave_calls">、Brave {{ e.brave_calls }} 次</span></div>
        <div v-if="!repairEst.estimate.length" class="muted">目前沒有失效的來源。</div>
        <p><b>預估：{{ repairEst.summary.sources }} 個來源、網站請求約 {{ repairEst.summary.site_requests }} 次、Brave API {{ repairEst.summary.brave_calls }} 次</b></p>
        <label class="check"><input v-model="repairBrave" type="checkbox" @change="repairAllOpen(true)" />同時使用 Brave 指定網站搜尋（會消耗額度）</label>
        <div v-if="repairRes" class="detail"><div v-for="r in repairRes.results" :key="r.id" class="layer">{{ r.name }}：<span :class="r.ok ? 'ok' : 'err'">{{ r.status || r.error || r.skipped }}</span><span v-if="r.added"> · 新增 {{ r.added }}</span><span v-if="r.used?.length"> · {{ r.used.map((x: string) => LAYER[x] || x).join('+') }}</span></div></div>
      </div>
      <template #footer><button class="btn primary" :disabled="repairBusy || !repairEst?.estimate.length" @click="repairRun">{{ repairBusy ? '修復中…' : '確認執行' }}</button></template>
    </Modal>

    <Modal :open="logOpen" :title="`更新紀錄：${logSrc?.name || ''}`" width="720px" @close="logOpen = false">
      <table class="table">
        <thead><tr><th>時間</th><th>等級</th><th>內容</th></tr></thead>
        <tbody><tr v-for="(l, i) in logSrc?.logs || []" :key="i"><td class="small">{{ l.at.slice(0, 19).replace('T', ' ') }}</td><td><span class="badge" :class="{ bad: l.level === 'error', warn: l.level === 'warn' }">{{ l.level }}</span></td><td class="small">{{ l.message }}</td></tr></tbody>
      </table>
      <div v-if="!(logSrc?.logs || []).length" class="muted">尚無紀錄</div>
    </Modal>

    <ImportDialog :url="importUrlFinal" @close="importUrlFinal = ''" @done="importUrlFinal = ''; load()" />
    <Modal :open="importOpen" title="匯入公開相簿網址" @close="importOpen = false">
      <input v-model="importUrl" class="input" placeholder="https://…" />
      <template #footer><button class="btn primary" @click="importOpen = false; importUrlFinal = importUrl">下一步</button></template>
    </Modal>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import PhotoSites from '../components/PhotoSites.vue'
import { siteUrl, openSite } from '../photo-browsing/sites'
import FavButton from '../components/FavButton.vue'
import Icon from '../components/Icon.vue'
import ImportDialog from '../components/ImportDialog.vue'
import Modal from '../components/Modal.vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { api, del, get, patch, post, searchEngine } from '../api'
import { useApp } from '../stores/app'
const app = useApp()
const router = useRouter()
const items = ref<any[]>([]); const adapters = ref<any[]>([])
const busy = reactive<Record<number, string>>({})
const editOpen = ref(false); const detectOpen = ref(false); const logOpen = ref(false); const importOpen = ref(router.currentRoute.value.query.import === 'album')
const ed = reactive<any>({ config: {} })
const adapter = computed(() => adapters.value.find(a => a.key === ed.adapter))
const detectUrl = ref(''); const detected = ref<any>(null); const detectBusy = ref(false)
const logSrc = ref<any>(null); const linkBusy = ref(false)
const importUrl = ref(''); const importUrlFinal = ref('')
const intervalName = (h: number) => ({ 0: '手動', 1: '每小時', 6: '每 6 小時', 12: '每 12 小時', 24: '每日', 168: '每週' } as any)[h] || `${h} 小時`
const statusCls = (s: string) => ({ ok: 'ok', ok_no_new: 'ok', brave_fallback: 'warn', pending: 'warn', pending_permission: 'warn', no_feed: 'warn', rate_limited: 'warn', timeout: 'warn',
  feed_url_bad: 'bad', feed_unsupported: 'bad', forbidden: 'bad', origin_only: 'bad', api_unauthorized: 'bad', disabled: '' } as any)[s] || 'warn'
const KIND: Record<string, string> = { scheduled: '正常排程', retry: '失敗重試', rate_limit: '限流等待', manual: '手動更新' }
const LAYER: Record<string, string> = { rss: 'RSS／Atom', api: '官方 API', sitemap: 'Sitemap', brave: 'Brave 指定網站' }
const labels = ref<Record<string, string>>({})
const tpe = (iso?: string) => iso ? new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
function methodText(s: any) {
  if (['wikimedia_commons', 'openverse', 'internet_archive'].includes(s.adapter)) return '官方 API'
  const m = s.methods || {}
  const list = [m.rss === 'available' && 'RSS', m.sitemap === 'available' && 'Sitemap', 'Brave（手動）'].filter(Boolean)
  return (s.last_method && s.last_method !== '-' ? `上次使用 ${s.last_method.split('+').map((x: string) => LAYER[x] || x).join('+')}；` : '') + '可用 ' + list.join('、')
}
const hearts = ref(new Set<number>())
function read(s:any){ openSite(s.site_url || s.base_url).catch(e=>app.toast(e.message,'error')) }
async function load() {
  const [a, b] = await Promise.all([get('/sources'), searchEngine('sources_stats').catch(() => ({ sources: [], labels: {} }))])
  const byId = new Map((b.sources || []).map((x: any) => [x.id, x]))
  labels.value = b.labels || {}
  items.value = a.items.map((s: any) => ({ ...s, ...(byId.get(s.id) || {}) }))
  app.loadMeta()
}
const detailOpen = ref(false); const detailSrc = ref<any>(null); const detailRes = ref<any>(null)
const braveOpen = ref(false); const braveSrc = ref<any>(null); const braveRes = ref<any>(null); const vOpen = ref(false); const vStart = ref(0)
const repairOpen = ref(false); const repairEst = ref<any>(null); const repairRes = ref<any>(null); const repairBusy = ref(false); const repairBrave = ref(false)
const allBusy = ref(false)
async function act(s: any, action: string, label: string) {
  busy[s.id] = action
  try {
    const r = action === 'deep' ? await searchEngine('source_run', { id: s.id, detect: true, layers: ['api', 'rss', 'sitemap'] }) : await searchEngine(action, { id: s.id })
    detailSrc.value = s; detailRes.value = r; detailOpen.value = true
    app.toast(`${label}：${r.status_label || (r.ok === false ? '失敗' : '完成')}`, r.ok === false ? 'error' : 'info')
  } catch (e: any) { app.toast(`${label}失敗：${e.message}`, 'error') } finally { delete busy[s.id]; load() }
}
function showDetail(s: any) { detailSrc.value = s; detailRes.value = null; detailOpen.value = true }
async function braveSite(s: any) {
  if (!confirm(`使用 Brave 指定網站搜尋「${s.name}」，最多 ${s.brave_max_calls || 3} 次 API 請求，確定？`)) return
  busy[s.id] = 'brave'
  try { braveSrc.value = s; braveRes.value = await searchEngine('source_brave', { id: s.id }); braveOpen.value = true }
  catch (e: any) { app.toast(e.message, 'error') } finally { delete busy[s.id]; load() }
}
async function repairAllOpen(refresh = false) {
  if (!refresh) { repairRes.value = null; repairOpen.value = true }
  repairEst.value = await searchEngine('sources_repair_all', { dry_run: true, brave: repairBrave.value })
}
async function repairRun() {
  repairBusy.value = true
  try { repairRes.value = await searchEngine('sources_repair_all', { dry_run: false, brave: repairBrave.value }) }
  catch (e: any) { app.toast(e.message, 'error') } finally { repairBusy.value = false; load() }
}
let poll = 0
onMounted(async () => { try {
    const favorites = await get('/favorites',{type:'source'})
    hearts.value = new Set(favorites.items.map((i:any)=>Number(i.favorite.target_id)))
  } catch { app.toast('無法讀取來源收藏','error') }
  adapters.value = (await get('/adapters')).items; load(); poll = window.setInterval(() => { if (items.value.some(s => s.running)) load() }, 5000) })
onBeforeUnmount(() => clearInterval(poll))

function openNew(adapterKey = 'rss', url = '', name = '') {
  Object.assign(ed, { id: null, adapter: adapterKey, name: name || '', base_url: url, keywordsText: '', interval_hours: 12, status: 'pending',
    config: { default_categories: [], default_country: '' }, auto_collect_allowed: false, display_allowed: false, cover_hotlink: true, adult_verified_source: false, terms_note: '' })
  onAdapter(); detectOpen.value = false; editOpen.value = true
}
function onAdapter() {
  const a = adapter.value
  if (a && !ed.id) { if (!ed.base_url) ed.base_url = a.default_base_url || ''; ed.display_allowed = a.default_display_allowed }
}
function openEdit(s: any) {
  Object.assign(ed, { ...s, interval_hours: s.sched_hours ?? s.interval_hours, keywordsText: (s.keywords || []).join('\n'), config: { default_categories: [], default_country: '', ...s.config },
    auto_collect_allowed: !!s.auto_collect_allowed, display_allowed: !!s.display_allowed, cover_hotlink: !!s.cover_hotlink, adult_verified_source: !!s.adult_verified_source })
  editOpen.value = true
}
async function save() {
  const body = { name: ed.name, adapter: ed.adapter, base_url: ed.base_url, keywords: String(ed.keywordsText || '').split('\n').map((s: string) => s.trim()).filter(Boolean),
    interval_hours: ed.interval_hours, feed_url: ed.feed_url || '', brave_max_calls: ed.brave_max_calls || 3, config: ed.config, auto_collect_allowed: ed.auto_collect_allowed, display_allowed: ed.display_allowed,
    cover_hotlink: ed.cover_hotlink, adult_verified_source: ed.adult_verified_source, terms_note: ed.terms_note, status: ed.status }
  try {
    if (ed.id) await patch(`/sources/${ed.id}`, body)
    else await post('/sources', { ...body, enabled: true })
    editOpen.value = false; app.toast('已儲存，請按「測試連線」驗證'); load()
  } catch (e: any) { app.toast(e.message, 'error') }
}
async function toggle(s: any) { await patch(`/sources/${s.id}`, { enabled: !s.enabled }); load() }
async function test(s: any) {
  busy[s.id] = 'test'
  try { const r = await post(`/sources/${s.id}/test`); app.toast(r.message, r.ok ? 'info' : 'error') } finally { delete busy[s.id]; load() }
}
async function run(s: any) {
  busy[s.id] = 'run'
  try { const r = await post(`/sources/${s.id}/run`, { background: false }); app.toast(r.message, r.ok ? 'info' : 'error') }
  catch (e: any) { app.toast(e.message, 'error') } finally { delete busy[s.id]; load() }
}
async function runAll() {
  allBusy.value = true
  let n = 0
  try {
    for (const s of items.value.filter((x) => x.enabled && x.adapter !== 'manual')) { try { const r = await searchEngine('source_run', { id: s.id }); n += r.added || 0 } catch { /* 個別失敗不中斷 */ } }
    app.toast(`全部更新完成，新增 ${n} 張照片`)
  } finally { allBusy.value = false; load() }
}
async function remove(s: any) {
  if (!confirm(`刪除來源「${s.name}」？\n已收錄的相簿與收藏會保留。`)) return
  await del(`/sources/${s.id}`); load()
}
async function showLogs(s: any) { logSrc.value = await get(`/sources/${s.id}`); logOpen.value = true }
async function detect() {
  detectBusy.value = true
  try { detected.value = await post('/sources/detect', { url: detectUrl.value }) } catch (e: any) { app.toast(e.message, 'error') } finally { detectBusy.value = false }
}
async function linkCheck() {
  linkBusy.value = true
  try { const r = await post('/link-check', { limit: 50 }); app.toast(`正常 ${r.ok}、失效 ${r.broken}、暫時無法連線 ${r.temp_fail}`) } finally { linkBusy.value = false }
}
function browseSource(s: any) { router.push({ path: '/browse', query: { source: String(s.id) } }) }
async function exportSrc() {
  const data = await get('/sources-export')
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'worldphotobook-sources.json'; a.click()
}
async function importSrc(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return
  try { const r = await api('/sources-import', { method: 'POST', body: JSON.parse(await file.text()) }); app.toast(`已匯入 ${r.imported} 個來源（預設停用，需重新驗證）`); load() }
  catch (err: any) { app.toast(err.message, 'error') }
}
</script>
<style scoped>
.bar { margin-bottom: 18px; }
.list { display: grid; gap: 12px; }
.src { display: grid; grid-template-columns: 1fr auto; gap: 16px; padding: 16px 18px; }
.src.off { opacity: .65; }
.main { display: grid; gap: 5px; min-width: 0; }
.name { font-size: 16px; }
.url { word-break: break-all; }
.stats { gap: 14px; }
.small { font-size: 12.5px; }
.err { color: #f0a399; }
.ok { color: #9be59b; }
.hint { color: #e5d79b; }
.detail { display: grid; gap: 6px; }
.layer { padding: 4px 0; border-bottom: 1px solid var(--line); word-break: break-all; }
.bmasonry { columns: 3 140px; column-gap: 6px; margin-top: 10px; }
.btile { display: block; width: 100%; margin: 0 0 6px; padding: 0; border: 0; border-radius: 8px; overflow: hidden; break-inside: avoid; background: #111; }
.btile img { display: block; width: 100%; height: auto; opacity: 1; }
.ops { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; justify-content: flex-end; max-width: 460px; }
.legal { display: grid; gap: 10px; padding: 14px; }
.switch { position: relative; width: 46px; height: 26px; cursor: pointer; }
.switch input { opacity: 0; width: 0; height: 0; }
.switch span { position: absolute; inset: 0; border-radius: 999px; background: var(--bg3); border: 1px solid var(--line); transition: .25s; }
.switch span::after { content: ''; position: absolute; width: 18px; height: 18px; left: 3px; top: 3px; border-radius: 50%; background: var(--muted); transition: .25s; }
.switch input:checked + span { background: rgba(201,169,110,.25); border-color: var(--gold); }
.switch input:checked + span::after { left: 23px; background: var(--gold); }
@media (max-width: 860px) { .src { grid-template-columns: 1fr; } .ops { justify-content: flex-start; max-width: none; } }
</style>
