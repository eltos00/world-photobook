<template>
  <div class="page">
    <div class="eyebrow">SETTINGS</div>
    <h1 class="page-title">設定</h1>
    <router-link to="/people/manage" class="btn small">人物資料庫管理</router-link>
    <div class="quick row">
      <router-link to="/backup" class="btn small"><Icon name="database" :size="15" />備份與移轉</router-link>
      <router-link to="/sources" class="btn small"><Icon name="database" :size="15" />來源管理</router-link>
      <router-link to="/people" class="btn small"><Icon name="user" :size="15" />人物資料庫</router-link>
      <router-link to="/check" class="btn small"><Icon name="shield" :size="15" />照片待審核</router-link>
      <router-link to="/review" class="btn small"><Icon name="shield" :size="15" />相簿待審核</router-link>
      <router-link to="/history" class="btn small"><Icon name="history" :size="15" />瀏覽紀錄</router-link>
      <router-link to="/discovery" class="btn small"><Icon name="globe" :size="15" />全球探索</router-link>
      <router-link to="/photobooks" class="btn small"><Icon name="image" :size="15" />虛擬寫真集</router-link>
      <router-link to="/photo-review" class="btn small">待確認照片</router-link>
      <router-link to="/install" class="btn small"><Icon name="download" :size="15" />安裝</router-link><router-link to="/ai" class="btn small"><Icon name="sparkle" :size="15" />本機 AI 助手</router-link>
    </div>

    <section v-if="!androidNative" class="panel" aria-labelledby="site-update-title">
      <h2 id="site-update-title" class="serif">版本與更新</h2>
      <div class="row">
        <span>目前版本 <b>V{{ appVersion }}</b></span>
        <span v-if="pwaState.latestVersion" class="muted">線上版本 V{{ pwaState.latestVersion }}</span>
      </div>
      <div class="row">
        <button class="btn small" :disabled="pwaState.checking || pwaState.updating" @click="checkForUpdate">{{ pwaState.checking ? '檢查中…' : '檢查更新' }}</button>
        <button class="btn primary small" :disabled="!pwaState.needRefresh || pwaState.checking || pwaState.updating" @click="applyUpdate">{{ pwaState.updating ? '更新中…' : '立即更新' }}</button>
      </div>
      <p class="muted small" role="status">{{ pwaState.message || (pwaState.needRefresh ? '有新版可用。' : '可隨時手動檢查是否有新版。') }}</p>
    </section>

    <section v-if="androidNative" class="panel">
      <h2 class="serif">Android 版本</h2>
      <p>目前版本 V{{ appVersion }}</p>
      <button class="btn small" :disabled="checkingAndroid" @click="androidUpdate">檢查 Android 更新</button>
      <p v-if="androidMessage" role="status">{{ androidMessage }}</p>
      <div v-if="androidRelease?.newer">
        <p style="white-space:pre-wrap">{{ androidRelease.notes }}</p>
        <a v-if="androidRelease.apk" class="btn primary small" :href="androidRelease.apk" target="_blank" rel="noopener noreferrer">下載 APK ↗</a>
        <a class="btn small" :href="androidRelease.page" target="_blank" rel="noopener noreferrer">正式版與校驗資訊 ↗</a>
      </div>
      <a class="btn small" href="https://github.com/eltos00/world-photobook/releases" target="_blank" rel="noopener noreferrer">查看正式版本與更新內容 ↗</a>
    </section>
    <section class="panel">
      <h2 class="serif">外觀</h2>
      <div class="row">
        <button v-for="t in themes" :key="t.key" class="theme" :class="{ on: app.theme === t.key }" @click="app.setTheme(t.key)">
          <span class="sw" :style="{ background: t.bg, borderColor: t.fg }"><i :style="{ background: t.fg }" /></span>{{ t.label }}
        </button>
      </div>
      <div class="row">
        <span class="muted">預設瀏覽模式</span>
        <button v-for="m in viewModes" :key="m.k" class="chip" :class="{ on: app.viewMode === m.k }" @click="app.setView(m.k)">{{ m.l }}</button>
      </div>
      <label class="field" style="max-width:220px">幻燈片預設秒數<input v-model.number="s.slideshow_sec" class="input" type="number" min="1" max="30" @change="save({ slideshow_sec: s.slideshow_sec })" /></label>
    </section>

    <section class="panel">
      <h2 class="serif">照片瀏覽設定</h2>
      <label v-for="(label, option) in photoToggles" :key="option" class="check">
        <input v-model="photoSettings[option]" type="checkbox" />{{ label }}
      </label>
      <label class="field" style="max-width:220px">預設照片適應方式
        <select v-model="photoSettings.fit" class="select">
          <option v-for="(label, mode) in photoFits" :key="mode" :value="mode">{{ label }}</option>
        </select>
      </label>
    </section>

    <section class="panel">
      <h2 class="serif">隱私</h2>
      <label class="check"><input type="checkbox" :checked="app.privateMode" @change="app.setPrivate(!app.privateMode)" />私人瀏覽模式（本裝置本次工作階段不記錄瀏覽紀錄）</label>
      <label class="check"><input v-model="s.private_mode" type="checkbox" @change="save({ private_mode: s.private_mode })" />全域停用瀏覽紀錄（所有裝置）</label>
      <label class="check"><input v-model="s.personalization" type="checkbox" @change="save({ personalization: s.personalization })" />啟用個人化推薦（依本機收藏與瀏覽紀錄計算）</label>
      <div class="row">
        <button class="btn small danger" @click="clear({ history: true })">清除瀏覽紀錄</button>
        <button class="btn small danger" @click="clear({ recommend: true })">清除推薦紀錄</button>
      </div>
    </section>

    <section class="panel">
      <h2 class="serif">帳號與安全</h2>
      <p class="muted small">網站在雲端執行，只有擁有者帳號（{{ s.email }}）能讀取資料；資料庫已啟用列層級安全（RLS）。</p>
      <div class="grid2">
        <label class="field">新密碼（至少 8 字元）<input v-model="pw.new" class="input" type="password" autocomplete="new-password" /></label>
        <label class="field">再次輸入新密碼<input v-model="pw.again" class="input" type="password" autocomplete="new-password" /></label>
      </div>
      <div class="row"><button class="btn primary small" @click="changePw">更新密碼</button><button class="btn small" @click="logout">登出</button>
        <router-link to="/install" class="btn small">安裝到手機主畫面</router-link></div>
    </section>

    <section class="panel">
      <h2 class="serif">雲端自動更新</h2>
      <div class="row">
        <span class="muted">預設更新頻率</span>
        <select v-model.number="s.default_interval" class="select" style="max-width:180px">
          <option :value="1">每小時</option><option :value="6">每 6 小時</option><option :value="12">每 12 小時</option><option :value="24">每日</option><option :value="168">每週</option><option :value="0">手動</option>
        </select>
        <button class="btn small" @click="save({ default_interval: s.default_interval, apply_interval_all: true }, '已套用到所有來源')">套用到所有來源</button>
      </div>
      <label class="check"><input v-model="s.auto_photobooks" type="checkbox" @change="save({ auto_photobooks: s.auto_photobooks })" />人物累積 10 張以上合格照片時，自動建立動態虛擬寫真集</label>
      <div v-if="jobs.length" class="muted small">最近排程：<span v-for="j in jobs.slice(0, 4)" :key="j.id">{{ j.started_at?.slice(5, 16).replace('T', ' ') }} {{ j.message || j.status }}；</span></div>
    </section>

    <section class="panel">
      <h2 class="serif">資料備份與還原</h2>
      <p class="muted small">Supabase 免費方案不含自動每日備份。請定期下載完整備份檔（JSON，包含人物、相簿、照片索引、虛擬寫真集、收藏、瀏覽紀錄與設定），需要時再上傳還原。</p>
      <div class="row">
        <button class="btn primary small" :disabled="backingUp" @click="backup">{{ backingUp ? '匯出中…' : '下載完整備份' }}</button>
        <label class="btn small"><Icon name="upload" :size="14" />從備份檔還原<input type="file" accept="application/json" hidden @change="restore" /></label>
      </div>
    </section>

    <section class="panel">
      <h2 class="serif">全球新來源探索服務</h2>
      <p class="muted small">系統不會爬取搜尋引擎結果頁。若要讓「全球新來源探索」自動列出結果，請設定以下任一合法搜尋服務；未設定時僅提供外部搜尋連結與手動匯入。</p>
      <div class="grid2">
        <label class="field">SearXNG 實例網址（自架，需啟用 JSON 格式）<input v-model="disc.searxng_url" class="input" placeholder="http://127.0.0.1:8888" /></label>
        <label class="field">Brave Search API Key（保存於雲端私密表，網頁無法讀回）<input v-model="disc.brave_key" class="input" type="password" autocomplete="off" :placeholder="hasBrave ? '已設定（輸入新值可更換）' : '未設定'" /></label>
      </div>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <button class="btn small primary" @click="saveDiscovery">儲存</button>
        <button class="btn small" :disabled="!hasBrave || testing" @click="testKey('brave')">測試 Brave 連線</button>
        <router-link to="/api-center" class="btn small">API 設定中心（Unsplash、Pixabay…）</router-link>
        <router-link to="/brave" class="btn small">多引擎圖片搜尋</router-link>
      </div>
      <div v-if="keyMsg" class="notice small" style="margin-top:8px">{{ keyMsg }}</div>
    </section>

    <section class="panel">
      <h2 class="serif">AI 寫真人物資訊</h2>
      <label class="check"><input type="checkbox" :checked="personaOn" @change="setPersona(($event.target as HTMLInputElement).checked)" />在照片檢視器顯示「人物資訊」面板（預設收合）</label>
      <p class="muted small">姓名、年齡、身高、三圍只取自原始網頁文字或你自己輸入的資料；服裝、攝影風格、姿勢、構圖與畫質由本機 AI 在你的裝置上分析（MediaPipe Pose ＋ MobileNetV2，首次使用約下載 35 MB，不消耗任何搜尋 API 額度）。不做人臉辨識、不以外貌推測年齡、國籍或身形尺寸。</p>
      <button class="btn small" @click="clearPersona">清除本機分析紀錄</button>
    </section>
    <section class="panel">
      <h2 class="serif">公開人物資料調查</h2>
      <label class="field">人物網頁搜尋引擎<select v-model="researchSettings.provider" class="select">
        <option value="google">Google Serper</option>
        <option value="brave">Brave Web Search</option>
        <option value="dual">Google 與 Brave 補查</option>
      </select></label>
      <p class="muted small">先使用已保存及可用的公開資料。指定搜尋引擎時，沿用本次選擇。</p>
      <label class="check"><input v-model="researchSettings.auto" type="checkbox" />開啟人物面板時自動補充公開資料</label>
      <label class="check"><input v-model="researchSettings.perField" type="checkbox" />逐欄並行搜尋</label>
      <label class="check"><input v-model="researchSettings.preferHistory" type="checkbox" />優先使用歷史搜尋狀態</label>
      <label class="check"><input v-model="researchSettings.readArticles" type="checkbox" />自動解析允許存取的來源正文</label>
      <div class="grid2">
        <label class="field">每欄最多查詢次數<input v-model.number="researchSettings.maxAttempts" type="number" min="1" max="3" class="input" /></label>
        <label class="field">同時搜尋任務<input v-model.number="researchSettings.concurrency" type="number" min="1" max="2" class="input" /></label>
        <label class="field">每次調查 API 額度上限<input v-model.number="researchSettings.maxCalls" type="number" min="0" max="50" class="input" /></label>
      </div>
    </section>
    <ModelCenter />

    <section class="panel">
      <h2 class="serif">自訂 AI 搜尋輔助（選配）</h2>
      <p class="small">推薦改用免費的 <router-link to="/ai" class="gold">本機 AI 助手</router-link>：模型直接在手機上執行，不需金鑰也不收費。下方雲端 API 設定可留空。</p>
      <p class="muted small">雲端無法連到你電腦上的 Ollama；請使用可從網際網路存取的 OpenAI 相容 API。AI 不是必要功能。只用於翻譯標題、擴充搜尋詞、整理別名；AI 產生的內容一律標記為待確認，不會建立人物、網址或來源資料。</p>
      <label class="check"><input v-model="aiCfg.enabled" type="checkbox" />啟用 AI 輔助</label>
      <div class="grid2">
        <label class="field">服務類型<select v-model="aiCfg.provider" class="select" @change="aiPreset"><option value="openai">OpenAI 相容 API</option><option value="ollama">自架 Ollama（需公開網址）</option></select></label>
        <label class="field">API Endpoint<input v-model="aiCfg.endpoint" class="input" /></label>
        <label class="field">模型名稱<input v-model="aiCfg.model" class="input" /></label>
        <label class="field">API Key（保存於雲端私密表，網頁無法讀回）<input v-model="aiCfg.api_key" class="input" type="password" /></label>
      </div>
      <div class="row"><button class="btn small primary" @click="saveAi">儲存</button><button class="btn small" @click="testAi">測試連線</button><span v-if="aiMsg" class="small muted">{{ aiMsg }}</span></div>
    </section>

    <section class="panel">
      <h2 class="serif">多語言搜尋字典</h2>
      <p class="muted small">輸入繁體中文時，系統會依字典自動產生英、日、韓、泰等其他語言的搜尋詞。可為任一類型或國家新增詞彙。</p>
      <div class="row">
        <select v-model="dictKey" class="select" style="max-width:260px">
          <optgroup label="寫真類型"><option v-for="(v, k) in dict?.merged.categories || {}" :key="'c' + k" :value="'categories:' + k">{{ v.zh }}</option></optgroup>
          <optgroup label="國家"><option v-for="(v, k) in dict?.merged.countries || {}" :key="'n' + k" :value="'countries:' + k">{{ v.zh }}</option></optgroup>
          <optgroup label="概念"><option v-for="(v, k) in dict?.merged.concepts || {}" :key="'p' + k" :value="'concepts:' + k">{{ k }}</option></optgroup>
        </select>
      </div>
      <div v-if="dictTerms" class="chips wrap">
        <span v-for="t in dictTerms" :key="t" class="chip">{{ t }}<button v-if="isUserTerm(t)" class="x" @click="removeTerm(t)">×</button></span>
      </div>
      <div class="row"><input v-model="newTerm" class="input" style="max-width:300px" placeholder="新增詞彙（任何語言）" @keyup.enter="addTerm" /><button class="btn small" @click="addTerm">新增</button></div>
      <div class="row"><input v-model="testQ" class="input" style="max-width:300px" placeholder="測試：輸入繁中詞彙" @keyup.enter="testExpand" /><button class="btn small" @click="testExpand">測試擴充</button></div>
      <div v-if="testOut" class="chips wrap"><span v-for="t in testOut" :key="t" class="chip on">{{ t }}</span></div>
    </section>

    <section class="panel danger">
      <h2 class="serif">一鍵清除資料</h2>
      <p class="muted small">照片本身從未下載或存到網站：雲端只存原站圖片網址、作者、授權與比對用的雜湊值；圖片都是瀏覽時直接從原站（Wikimedia Commons 等）載入。下列項目可分別清除。</p>
      <label class="check"><input v-model="clr.collected" type="checkbox" />雲端收錄資料：人物、相簿、照片索引、寫真集書目、虛擬寫真集、探索紀錄</label>
      <label class="check"><input v-model="clr.personal" type="checkbox" :disabled="clr.collected" />個人紀錄：收藏、追蹤、瀏覽紀錄、閱讀進度{{ clr.collected ? '（清除收錄資料時會一併清除）' : '' }}</label>
      <label class="check"><input v-model="clr.device" type="checkbox" />這台裝置：照片縮圖快取、本機 AI 模型、本機設定（不會登出）</label>
      <p class="muted small">保留：帳號、來源設定、授權規則、字典與系統設定。</p>
      <div class="row">
        <input v-model="clrConfirm" class="input" style="max-width:180px" placeholder="輸入「清除」確認" />
        <button class="btn danger-btn" :disabled="clrBusy || clrConfirm.trim() !== '清除' || !(clr.collected || clr.personal || clr.device)" @click="clearAll">{{ clrBusy ? '清除中…' : '一鍵清除' }}</button>
      </div>
    </section>

    <p class="muted small about">世界寫真館 World Photobook v{{ appVersion }} · 雲端私人版 · 資料只有擁有者帳號可存取</p>
  </div>
</template>
<script setup lang="ts">
import { checkAndroidUpdate } from '../android/updates'
import { androidNative } from '../android/platform'
import { applyUpdate, checkForUpdate, pwaState } from '../pwa'
import { appVersion } from '../version'
import { photoFits, photoSettings, photoToggles } from '../photo-browsing/preferences'
import { computed, onMounted, reactive, ref } from 'vue'
import Icon from '../components/Icon.vue'
import { researchSettings } from '../image-analysis/person-research-queue'
import { api, get, post, put, searchEngine } from '../api'
import { sb } from '../sb'
import { useApp } from '../stores/app'
import { personaEnabled, setPersonaEnabled } from '../persona'
import ModelCenter from '../components/ModelCenter.vue'
const checkingAndroid=ref(false),androidMessage=ref('')
const androidRelease=ref<Awaited<ReturnType<typeof checkAndroidUpdate>>>()
async function androidUpdate(){
  checkingAndroid.value=true
  try {
    androidRelease.value=await checkAndroidUpdate(appVersion)
    androidMessage.value=androidRelease.value?
      androidRelease.value.newer?`已發布 Android V${androidRelease.value.version}`:'目前已是最新正式版本':
      '目前尚無 Android 正式簽章版本'
  } catch(error){androidMessage.value=error instanceof Error?error.message:'無法檢查更新'}
  finally{checkingAndroid.value=false}
}

const app = useApp()
const personaOn = ref(personaEnabled())
function setPersona(on: boolean) { setPersonaEnabled(on); personaOn.value = on; app.toast(on ? '已啟用（重新打開照片後生效）' : '已停用') }
function clearPersona() { try { localStorage.removeItem('wp-persona-vision') } catch { /* 略過 */ } app.toast('已清除本機 AI 分析紀錄（你輸入的人物資料保留）') }
const s = reactive<any>({})
const themes = [
  { key: 'blackgold', label: '黑金', bg: '#0b0b0d', fg: '#c9a96e' },
  { key: 'black', label: '純黑', bg: '#000', fg: '#e8e8e8' },
  { key: 'ivory', label: '象牙白', bg: '#f6f1e7', fg: '#9a7a3f' },
]
const viewModes = [{ k: 'masonry' as const, l: '瀑布流' }, { k: 'grid' as const, l: '固定網格' }, { k: 'large' as const, l: '大型封面' }]
const pw = reactive({ new: '', again: '' })
const jobs = ref<any[]>([])
const disc = reactive<any>({ searxng_url: '', brave_key: '', flickr_key: '' })
const hasFlickr = ref(false)
const testing = ref(false)
const keyMsg = ref('')
const hasBrave = ref(false)
const aiCfg = reactive<any>({}); const aiMsg = ref('')
const backingUp = ref(false)
const dict = ref<any>(null); const dictKey = ref('categories:bikini'); const newTerm = ref(''); const testQ = ref(''); const testOut = ref<string[] | null>(null)

async function loadAll() {
  Object.assign(s, await get('/settings'))
  disc.searxng_url = s.discovery?.searxng_url || ''
  jobs.value = (await get('/jobs')).runs
  Object.assign(aiCfg, await get('/ai'))
  const keys = (await get('/secrets')).keys
  hasBrave.value = keys.includes('brave_key'); hasFlickr.value = keys.includes('flickr_key')
  dict.value = await get('/dictionary')
}
onMounted(loadAll)
async function save(patch: any, msg = '已儲存') {
  try { Object.assign(s, await app.saveSettings(patch)); app.toast(msg) } catch (e: any) { app.toast(e.message, 'error'); loadAll() }
}
async function saveDiscovery() {
  await save({ discovery: { searxng_url: disc.searxng_url.trim() } }, '已儲存搜尋服務設定')
  if (disc.brave_key && !disc.brave_key.includes('•')) { await post('/secret', { key: 'brave_key', value: disc.brave_key.trim() }); disc.brave_key = ''; hasBrave.value = true }
}
// 金鑰只在雲端使用：測試由後端以金鑰呼叫官方 API，回應不含金鑰
async function testKey(k: 'brave' | 'flickr') {
  testing.value = true; keyMsg.value = '測試中…'
  try {
    const r = await searchEngine(k === 'brave' ? 'brave_test' : 'flickr_test')
    keyMsg.value = r.ok ? (k === 'brave' ? `Brave 連線成功：${r.results} 筆，耗時 ${(r.ms / 1000).toFixed(1)} 秒` : `Flickr 連線成功：${r.results} 筆（其中高解析 ${r.large}、創用 CC ${r.cc}），共 ${r.total} 筆可搜尋`) : `${k === 'brave' ? 'Brave' : 'Flickr'} 測試失敗：${r.error}`
  } catch (e: any) { keyMsg.value = '測試失敗：' + e.message } finally { testing.value = false }
}
async function changePw() {
  if (pw.new.length < 8) return app.toast('密碼至少 8 個字元', 'error')
  if (pw.new !== pw.again) return app.toast('兩次輸入的密碼不同', 'error')
  const { error } = await sb.auth.updateUser({ password: pw.new })
  if (error) app.toast(error.message, 'error'); else { pw.new = pw.again = ''; app.toast('密碼已更新') }
}
async function logout() { await sb.auth.signOut(); location.reload() }
const clr = reactive({ collected: false, personal: false, device: false })
const clrConfirm = ref('')
const clrBusy = ref(false)
async function clearAll() {
  if (!confirm('確定清除所選資料？此動作無法復原。')) return
  clrBusy.value = true
  const done: string[] = []
  try {
    const scopes = [clr.collected && 'collected', (clr.personal || clr.collected) && 'personal'].filter(Boolean)
    if (scopes.length) {
      const { error } = await sb.rpc('wp_clear_data', { scopes, restart: false })
      if (error) throw new Error(error.message)
      done.push(clr.collected ? '雲端收錄資料與個人紀錄' : '個人紀錄')
    }
    if (clr.device) {
      try { const { deleteModels } = await import('../ai'); await deleteModels() } catch { /* 未使用過 AI */ }
      for (const k of await caches.keys()) if (!/workbox-precache/i.test(k)) await caches.delete(k)
      for (const k of Object.keys(localStorage)) if (k.startsWith('wp-') && k !== 'wp-auth') localStorage.removeItem(k)
      sessionStorage.clear()
      done.push('這台裝置的快取')
    }
    app.toast('已清除：' + done.join('、'))
    clrConfirm.value = ''
    setTimeout(() => location.reload(), 900)
  } catch (e: any) { app.toast(e.message, 'error') } finally { clrBusy.value = false }
}
async function clear(body: any) { if (!confirm('確定要清除？')) return; await post('/privacy/clear', body); app.toast('已清除') }
async function backup() {
  backingUp.value = true
  try {
    const data = await get('/backup')
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `worldphotobook-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click()
    URL.revokeObjectURL(a.href)
    app.toast('已下載完整備份')
  } catch (e: any) { app.toast(e.message, 'error') } finally { backingUp.value = false }
}
async function restore(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return
  if (!confirm(`以「${f.name}」還原資料？備份中的資料會覆寫雲端同一筆資料。`)) return
  try { const r = await api('/restore', { method: 'POST', body: JSON.parse(await f.text()) }); app.toast(`已還原 ${r.restored} 筆資料`); setTimeout(() => location.reload(), 1200) }
  catch (err: any) { app.toast(err.message, 'error') }
}
function aiPreset() { if (aiCfg.provider === 'openai' && !aiCfg.endpoint) aiCfg.endpoint = 'https://api.openai.com/v1' }
async function saveAi() { try { Object.assign(aiCfg, await put('/ai', aiCfg)); app.toast('AI 設定已儲存') } catch (e: any) { app.toast(e.message, 'error') } }
async function testAi() { aiMsg.value = '測試中…'; await saveAi(); try { aiMsg.value = (await post('/ai/test')).message } catch (e: any) { aiMsg.value = e.message } }

const dictTerms = computed<string[] | null>(() => {
  if (!dict.value) return null
  const [sec, key] = dictKey.value.split(':')
  const v = dict.value.merged[sec]?.[key]
  return sec === 'concepts' ? v : v?.terms
})
function userEntry() {
  const [sec, key] = dictKey.value.split(':')
  const u = dict.value.user
  u[sec] ||= {}
  if (sec === 'concepts') { u[sec][key] ||= []; return { list: u[sec][key] as string[] } }
  u[sec][key] ||= { terms: [] }
  u[sec][key].terms ||= []
  return { list: u[sec][key].terms as string[] }
}
const isUserTerm = (t: string) => { try { return userEntry().list.includes(t) } catch { return false } }
async function addTerm() {
  const t = newTerm.value.trim(); if (!t) return
  const e = userEntry(); if (!e.list.includes(t)) e.list.push(t)
  dict.value = { ...(await put('/dictionary', dict.value.user)), user: dict.value.user }
  newTerm.value = ''; app.toast('已新增詞彙')
}
async function removeTerm(t: string) {
  const e = userEntry(); const i = e.list.indexOf(t); if (i >= 0) e.list.splice(i, 1)
  dict.value = { ...(await put('/dictionary', dict.value.user)), user: dict.value.user }
}
async function testExpand() { const r = await get('/dictionary/expand', { q: testQ.value }); testOut.value = r.term.terms }
</script>
<style scoped>
section.panel { margin-bottom: 18px; display: grid; gap: 14px; }
h2 { margin: 0; font-weight: 500; font-size: 20px; letter-spacing: .05em; }
.quick { margin-bottom: 18px; }
.theme { display: flex; align-items: center; gap: 10px; padding: 8px 16px 8px 8px; border-radius: 999px; border: 1px solid var(--line); background: transparent; cursor: pointer; }
.theme.on { border-color: var(--gold); color: var(--gold); }
.sw { width: 30px; height: 30px; border-radius: 50%; border: 2px solid; display: grid; place-items: center; }
.sw i { width: 10px; height: 10px; border-radius: 50%; }
.small { font-size: 12.5px; }
.wrap { flex-wrap: wrap; }
.x { border: 0; background: none; color: var(--fav); cursor: pointer; padding: 0 0 0 4px; }
.warnline { color: #f0c48a; font-size: 13px; margin: 0; }
.about { text-align: center; margin-top: 30px; }
.danger { border-color: rgba(240, 120, 100, .45); }
.check.sub { margin-left: 26px; }
.danger-btn { background: #b84a3a; color: #fff; border-color: #b84a3a; }
.danger-btn:disabled { opacity: .45; }
</style>
