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
      <button class="btn small" @click="runAll"><Icon name="refresh" :size="14" />全部更新</button>
      <button class="btn small" :disabled="linkBusy" @click="linkCheck">{{ linkBusy ? '檢查中…' : '檢查失效連結' }}</button>
      <button class="btn small" @click="exportSrc"><Icon name="download" :size="14" />匯出設定</button>
      <label class="btn small"><Icon name="upload" :size="14" />匯入設定<input type="file" accept="application/json" hidden @change="importSrc" /></label>
    </div>

    <div class="list">
      <div v-for="s in items" :key="s.id" class="src panel" :class="{ off: !s.enabled }">
        <div class="main">
          <div class="row">
            <b class="name">{{ s.name }}</b>
            <span class="badge" :class="statusCls(s.status)">{{ app.meta?.source_status[s.status] || s.status }}</span>
            <span class="badge">{{ s.adapter_name }}</span>
            <span v-if="s.display_allowed" class="badge ok">可站內展示</span>
            <span v-if="s.running" class="badge warn">更新中…</span>
          </div>
          <div class="muted small url">{{ s.base_url }}</div>
          <div class="row small muted stats">
            <span>收錄 {{ s.item_count }} 套</span>
            <span>頻率：{{ intervalName(s.interval_hours) }}</span>
            <span>最近更新：{{ s.last_run_at ? s.last_run_at.slice(0, 16).replace('T', ' ') : '從未' }}</span>
            <span v-if="s.next_run_at && s.interval_hours && s.enabled">下次：{{ s.next_run_at.slice(0, 16).replace('T', ' ') }}</span>
          </div>
          <div v-if="s.last_error" class="err small">{{ s.last_error }}</div>
          <div v-if="s.terms_note" class="muted small">備註：{{ s.terms_note }}</div>
        </div>
        <div class="ops">
          <label class="switch" :title="s.enabled ? '停用' : '啟用'"><input type="checkbox" :checked="!!s.enabled" @change="toggle(s)" /><span /></label>
          <button class="btn small" :disabled="!!busy[s.id]" @click="test(s)">{{ busy[s.id] === 'test' ? '測試中…' : '測試連線' }}</button>
          <button class="btn small" :disabled="!!busy[s.id] || s.adapter === 'manual'" @click="run(s)">{{ busy[s.id] === 'run' ? '更新中…' : '立即更新' }}</button>
          <button class="btn small" @click="openEdit(s)">設定</button>
          <button class="btn small" @click="showLogs(s)">紀錄</button>
          <button class="btn small" @click="browseSource(s)">相簿</button>
          <FavButton type="source" :id="s.id" :on="false" />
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
        <label class="field">網址（API／RSS／Sitemap／列表頁）<input v-model="ed.base_url" class="input" placeholder="https://" /></label>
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
import FavButton from '../components/FavButton.vue'
import Icon from '../components/Icon.vue'
import ImportDialog from '../components/ImportDialog.vue'
import Modal from '../components/Modal.vue'
import { api, del, get, patch, post } from '../api'
import { useApp } from '../stores/app'
const app = useApp()
const router = useRouter()
const items = ref<any[]>([]); const adapters = ref<any[]>([])
const busy = reactive<Record<number, string>>({})
const editOpen = ref(false); const detectOpen = ref(false); const logOpen = ref(false); const importOpen = ref(false)
const ed = reactive<any>({ config: {} })
const adapter = computed(() => adapters.value.find(a => a.key === ed.adapter))
const detectUrl = ref(''); const detected = ref<any>(null); const detectBusy = ref(false)
const logSrc = ref<any>(null); const linkBusy = ref(false)
const importUrl = ref(''); const importUrlFinal = ref('')
const intervalName = (h: number) => ({ 0: '手動', 1: '每小時', 6: '每 6 小時', 12: '每 12 小時', 24: '每日', 168: '每週' } as any)[h] || `${h} 小時`
const statusCls = (s: string) => ({ ok: 'ok', pending: 'warn', temp_fail: 'warn', login_required: 'bad', no_auto: 'bad', no_display: 'warn', disabled: '' } as any)[s]
async function load() { items.value = (await get('/sources')).items; app.loadMeta() }
let poll = 0
onMounted(async () => { adapters.value = (await get('/adapters')).items; load(); poll = window.setInterval(() => { if (items.value.some(s => s.running)) load() }, 5000) })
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
  Object.assign(ed, { ...s, keywordsText: (s.keywords || []).join('\n'), config: { default_categories: [], default_country: '', ...s.config },
    auto_collect_allowed: !!s.auto_collect_allowed, display_allowed: !!s.display_allowed, cover_hotlink: !!s.cover_hotlink, adult_verified_source: !!s.adult_verified_source })
  editOpen.value = true
}
async function save() {
  const body = { name: ed.name, adapter: ed.adapter, base_url: ed.base_url, keywords: String(ed.keywordsText || '').split('\n').map((s: string) => s.trim()).filter(Boolean),
    interval_hours: ed.interval_hours, config: ed.config, auto_collect_allowed: ed.auto_collect_allowed, display_allowed: ed.display_allowed,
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
async function runAll() { await post('/sources/run-all'); app.toast('已在背景更新所有啟用的來源'); setTimeout(load, 1500) }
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
