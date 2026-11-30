<template>
  <div class="page apic">
    <div class="eyebrow">API SETTINGS</div>
    <h1 class="page-title">API 設定中心</h1>
    <p class="muted small">所有金鑰只保存在雲端安全後端（私密資料表），網頁無法讀回，只會顯示「已設定／未設定」。搜尋時會自動限流，避免超過官方額度。</p>
    <h2 class="serif sect">網頁搜尋來源（自動切換順序：Brave → Google Serper → SerpApi → Gemini）</h2>
    <p class="muted tiny">AI 探索的網頁／圖片搜尋會依序使用「已啟用、已設定金鑰、還有剩餘免費額度」的來源；額度不足或失敗時自動切換。每次請求前都會在資料庫原子化預留額度，並行搜尋也不會超出上限。上限一律不能調高到超過官方免費額度，避免未經同意的費用。Google 舊版 Custom Search JSON API 將於 2027/1/1 停止，不採用。</p>
    <div class="list">
      <section v-for="p in gw" :key="p.key" class="panel eng" :class="{ off: !p.enabled }">
        <div class="row head">
          <b class="serif">{{ p.name }}</b>
          <span class="badge" :class="p.enabled && (p.has_key || p.key === 'brave') ? 'a' : 'c'">{{ !p.enabled ? '已停用' : p.has_key ? '可用' : '未設定金鑰' }}</span>
          <span class="muted tiny">{{ [p.kinds.web && '網頁', p.kinds.images && '圖片', p.kinds.context && 'LLM Context'].filter(Boolean).join('・') }}</span>
          <span class="spacer" />
          <label class="switch small"><input type="checkbox" :checked="p.enabled" @change="gwToggle(p, ($event.target as HTMLInputElement).checked)" />啟用</label>
        </div>
        <div class="muted tiny">官方：{{ p.official }}</div>
        <div v-if="p.key !== 'brave'" class="row keyrow">
          <input v-model="gwKeys[p.key]" class="input" type="password" autocomplete="off" :placeholder="p.has_key ? '已設定（輸入新值可更換）' : `貼上 ${p.name} 金鑰`" />
          <button class="btn small primary" :disabled="!gwKeys[p.key]" @click="gwSaveKey(p)">儲存</button>
          <button v-if="p.has_key" class="btn small" @click="gwClearKey(p)">清除</button>
          <a v-if="GW_LINKS[p.key]" class="btn small" :href="GW_LINKS[p.key]" target="_blank" rel="noopener noreferrer">取得金鑰</a>
        </div>
        <label v-if="p.key === 'gemini'" class="check small warnbox"><input type="checkbox" :checked="p.confirm_free" @change="gwCaps(p, { confirm_free: ($event.target as HTMLInputElement).checked })" />我確認這把 Gemini 金鑰屬於「未綁定帳單」的免費專案（綁定帳單的專案使用 Google 搜尋接地會收費）</label>
        <div class="stats">
          <div><span class="muted tiny">今日</span><b>{{ p.usage.today }}</b><span v-if="p.caps.daily" class="muted tiny">／{{ p.caps.daily }}</span></div>
          <div><span class="muted tiny">本月</span><b>{{ p.usage.month }}</b><span v-if="p.caps.monthly" class="muted tiny">／{{ p.caps.monthly }}</span></div>
          <div v-if="p.caps.total"><span class="muted tiny">累計（一次性額度）</span><b>{{ p.usage.total }}</b><span class="muted tiny">／{{ p.caps.total }}</span></div>
          <div><span class="muted tiny">剩餘</span><b>{{ p.remaining.daily ?? '—' }}</b><span class="muted tiny"> 今日／{{ p.remaining.monthly ?? '—' }} 本月<template v-if="p.remaining.total != null">／{{ p.remaining.total }} 總量</template></span></div>
          <div><span class="muted tiny">成功率（本月）</span><b>{{ p.success_rate == null ? '—' : p.success_rate + '%' }}</b></div>
          <div><span class="muted tiny">重置</span><b class="tiny">每日 {{ fmt(p.daily_reset_at) }}</b><span class="muted tiny">每月 {{ fmt(p.monthly_reset_at) }}；官方：{{ p.reset }}</span></div>
        </div>
        <details class="caps">
          <summary class="tiny muted">調整本專案的上限（不可超過官方免費額度）</summary>
          <div class="row caprow">
            <label class="tiny">每日 <input v-model.number="gwCap[p.key].daily_cap" class="input small n" type="number" min="0" /></label>
            <label class="tiny">每月 <input v-model.number="gwCap[p.key].monthly_cap" class="input small n" type="number" min="0" :max="p.hard.monthly || undefined" /></label>
            <label v-if="p.hard.total" class="tiny">總量 <input v-model.number="gwCap[p.key].total_cap" class="input small n" type="number" min="0" :max="p.hard.total" /></label>
            <button class="btn small" @click="gwCaps(p, gwCap[p.key])">儲存上限</button>
          </div>
          <div class="muted tiny">官方免費上限：<template v-if="p.hard.daily">每日 {{ p.hard.daily }}　</template><template v-if="p.hard.monthly">每月 {{ p.hard.monthly }}　</template><template v-if="p.hard.total">一次性 {{ p.hard.total }}</template>；0 代表使用官方上限。</div>
        </details>
        <div class="row">
          <button class="btn small" :disabled="gwTesting === p.key || (!p.has_key && p.key !== 'brave')" @click="gwTest(p)">{{ gwTesting === p.key ? '測試中…' : '連線測試（消耗 1 次）' }}</button>
        </div>
        <div v-if="gwMsg[p.key]" class="notice small" :class="{ warn: !gwMsg[p.key].ok }">{{ gwMsg[p.key].message }}</div>
      </section>
    </div>

    <h2 class="serif sect">免費圖庫</h2>
    <div v-if="loading" class="muted">讀取中…</div>
    <div class="list">
      <section v-for="e in list" :key="e.key" class="panel eng" :class="{ off: !e.enabled }">
        <div class="row head">
          <b class="serif">{{ e.name }}</b>
          <span class="badge" :class="e.reserved ? 'c' : !e.ready ? 'c' : e.enabled ? 'a' : 'c'">{{ e.reserved ? '預留' : !e.ready ? '未設定金鑰' : e.enabled ? '啟用中' : '已停用' }}</span>
          <span class="spacer" />
          <label v-if="!e.reserved" class="switch small"><input type="checkbox" :checked="e.enabled" @change="toggle(e, ($event.target as HTMLInputElement).checked)" />啟用</label>
        </div>
        <div class="muted tiny">{{ e.free_quota }}<template v-if="e.terms"> · {{ e.terms }}</template></div>
        <div v-if="e.needs_key && !e.reserved && e.key !== 'brave_images'" class="row keyrow">
          <input v-model="keys[e.key]" class="input" type="password" autocomplete="off" :placeholder="e.has_key ? '已設定（輸入新值可更換）' : KEY_HINT[e.key] || '貼上金鑰'" />
          <button class="btn small primary" :disabled="!keys[e.key]" @click="saveKey(e)">儲存</button>
          <button v-if="e.has_key" class="btn small" @click="clearKey(e)">清除</button>
        </div>
        <div v-if="e.reserved" class="notice small">Pexels 官方目前暫停新金鑰申請，此欄位先保留，不列為必要功能。</div>
        <div v-if="e.key === 'brave_images'" class="muted tiny">Brave 金鑰在「設定 → 全球新來源探索服務」設定；用量為網頁＋圖片＋LLM 合計。</div>
        <div v-if="!e.reserved" class="stats">
          <div><span class="muted tiny">今日</span><b>{{ e.usage.today }}</b><span v-if="e.caps.daily" class="muted tiny">／{{ e.caps.daily }}</span></div>
          <div><span class="muted tiny">本月</span><b>{{ e.usage.month }}</b><span v-if="e.caps.monthly" class="muted tiny">／{{ e.caps.monthly }}</span></div>
          <div v-if="e.caps.hourly"><span class="muted tiny">本小時</span><b>{{ e.usage.hour }}</b><span class="muted tiny">／{{ e.caps.hourly }}</span></div>
          <div v-if="e.caps.minute"><span class="muted tiny">每分鐘上限</span><b>{{ e.caps.minute }}</b></div>
          <div><span class="muted tiny">剩餘（今日／本月）</span><b>{{ e.remaining.daily ?? '不限' }}</b><span class="muted tiny"> ／ {{ e.remaining.monthly ?? '不限' }}</span></div>
          <div><span class="muted tiny">成功率</span><b>{{ e.success_rate == null ? '—' : e.success_rate + '%' }}</b></div>
          <div v-if="e.avg_edge"><span class="muted tiny">平均長邊</span><b>{{ e.avg_edge }}px</b></div>
        </div>
        <details v-if="!e.reserved && e.key !== 'brave_images' && e.needs_key" class="caps">
          <summary class="tiny muted">調整自動限流上限</summary>
          <div class="row caprow">
            <label v-if="e.key === 'unsplash'" class="tiny">每小時 <input v-model.number="caps[e.key].hourly_cap" class="input small n" type="number" min="1" /></label>
            <label v-if="e.key === 'pixabay'" class="tiny">每分鐘 <input v-model.number="caps[e.key].minute_cap" class="input small n" type="number" min="1" max="100" /></label>
            <label class="tiny">每日 <input v-model.number="caps[e.key].daily_cap" class="input small n" type="number" min="0" /></label>
            <label class="tiny">每月 <input v-model.number="caps[e.key].monthly_cap" class="input small n" type="number" min="0" /></label>
            <button class="btn small" @click="saveCaps(e)">儲存上限</button>
          </div>
          <div class="muted tiny">Unsplash 示範模式每小時 50 次，申請正式核准後可提高到 5,000 次；Pixabay 官方上限為每 60 秒 100 次。</div>
        </details>
        <div class="row">
          <button v-if="!e.reserved" class="btn small" :disabled="testing === e.key || !e.ready" @click="test(e)">{{ testing === e.key ? '測試中…' : '連線測試' }}</button>
          <a v-if="LINKS[e.key]" class="btn small" :href="LINKS[e.key]" target="_blank" rel="noopener noreferrer">申請金鑰</a>
          <span v-if="e.last_error && !msgs[e.key]" class="tiny warn">最近錯誤：{{ e.last_error }}</span>
        </div>
        <div v-if="msgs[e.key]" class="notice small" :class="{ warn: !msgs[e.key].ok }">{{ msgs[e.key].message }}<template v-if="msgs[e.key]?.ms"> · {{ ((msgs[e.key]?.ms || 0) / 1000).toFixed(1) }} 秒</template></div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onActivated, onMounted, reactive, ref } from 'vue'
import { freeCall, gwCall } from '../api'
import { useApp } from '../stores/app'

const app = useApp()
const list = ref<any[]>([])
const loading = ref(true)
const keys = reactive<Record<string, string>>({})
const caps = reactive<Record<string, any>>({})
const msgs = reactive<Record<string, { ok: boolean; message: string; ms?: number }>>({})
const testing = ref('')
const KEY_HINT: Record<string, string> = { unsplash: '貼上 Unsplash Access Key', pixabay: '貼上 Pixabay API Key', pexels: '暫停申請' }
const LINKS: Record<string, string> = { unsplash: 'https://unsplash.com/oauth/applications', pixabay: 'https://pixabay.com/api/docs/' }

async function load() {
  loading.value = true
  try {
    const d = await freeCall('engines')
    list.value = d.engines
    for (const e of d.engines) caps[e.key] = { hourly_cap: e.caps.hourly, minute_cap: e.caps.minute, daily_cap: e.caps.daily, monthly_cap: e.caps.monthly }
  } catch (e: any) { app.toast(e.message, 'error') } finally { loading.value = false }
}
async function saveKey(e: any) {
  try { await freeCall('set_key', { engine: e.key, key: keys[e.key] }); keys[e.key] = ''; app.toast('金鑰已安全保存'); await load(); await test(e) } catch (err: any) { app.toast(err.message, 'error') }
}
async function clearKey(e: any) {
  if (!confirm(`清除 ${e.name} 的金鑰？`)) return
  try { await freeCall('set_key', { engine: e.key, key: '' }); await load() } catch (err: any) { app.toast(err.message, 'error') }
}
async function toggle(e: any, on: boolean) {
  try { await freeCall('toggle', { engine: e.key, enabled: on }); e.enabled = on } catch (err: any) { app.toast(err.message, 'error') }
}
async function saveCaps(e: any) {
  try { await freeCall('set_caps', { engine: e.key, ...caps[e.key] }); app.toast('已更新上限'); await load() } catch (err: any) { app.toast(err.message, 'error') }
}
async function test(e: any) {
  testing.value = e.key
  try { msgs[e.key] = await freeCall('test', { engine: e.key }) } catch (err: any) { msgs[e.key] = { ok: false, message: err.message } }
  finally { testing.value = ''; load() }
}
// ── 網頁搜尋來源（wp-gw）──
const gw = ref<any[]>([])
const gwKeys = reactive<Record<string, string>>({})
const gwCap = reactive<Record<string, any>>({})
const gwMsg = reactive<Record<string, { ok: boolean; message: string }>>({})
const gwTesting = ref('')
const GW_LINKS: Record<string, string> = { serper: 'https://serper.dev/', serpapi: 'https://serpapi.com/users/sign_up', gemini: 'https://aistudio.google.com/apikey' }
const fmt = (iso: string) => iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'
async function loadGw() {
  try {
    const d = await gwCall('status')
    gw.value = d.providers
    for (const p of d.providers) gwCap[p.key] = { daily_cap: p.caps.daily, monthly_cap: p.caps.monthly, total_cap: p.caps.total }
  } catch (e: any) { app.toast(e.message, 'error') }
}
async function gwSaveKey(p: any) { try { await gwCall('set_key', { provider: p.key, key: gwKeys[p.key] }); gwKeys[p.key] = ''; app.toast('金鑰已安全保存'); await loadGw() } catch (e: any) { app.toast(e.message, 'error') } }
async function gwClearKey(p: any) { if (!confirm(`清除 ${p.name} 的金鑰？`)) return; try { await gwCall('set_key', { provider: p.key, key: '' }); await loadGw() } catch (e: any) { app.toast(e.message, 'error') } }
async function gwToggle(p: any, on: boolean) { try { await gwCall('toggle', { provider: p.key, enabled: on }); p.enabled = on } catch (e: any) { app.toast(e.message, 'error') } }
async function gwCaps(p: any, body: any) {
  try { const r = await gwCall('set_caps', { provider: p.key, ...body }); app.toast(r.clamped ? '已儲存（超過官方免費額度的部分已自動限制）' : '已儲存'); await loadGw() } catch (e: any) { app.toast(e.message, 'error') }
}
async function gwTest(p: any) {
  if (!confirm(`連線測試會消耗 ${p.name} 1 次額度，確定？`)) return
  gwTesting.value = p.key
  try { gwMsg[p.key] = await gwCall('test', { provider: p.key }) } catch (e: any) { gwMsg[p.key] = { ok: false, message: e.message } } finally { gwTesting.value = ''; loadGw() }
}
onMounted(() => { load(); loadGw() })
onActivated(() => { load(); loadGw() })
</script>

<style scoped>
.sect { margin: 18px 0 4px; font-size: 18px; }
.warnbox { color: #e9c46a; }
.list { display: grid; gap: 12px; margin-top: 12px; }
.eng { display: grid; gap: 8px; }
.eng.off { opacity: .75; }
.head { gap: 8px; align-items: center; flex-wrap: wrap; }
.spacer { flex: 1; }
.keyrow { gap: 6px; flex-wrap: wrap; }
.keyrow .input { flex: 1; min-width: 180px; }
.stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr)); gap: 6px; }
.stats > div { display: grid; padding: 6px 8px; border: 1px solid var(--line, #333); border-radius: 8px; }
.caprow { gap: 8px; flex-wrap: wrap; align-items: center; margin: 6px 0; }
.n { width: 90px; }
.tiny { font-size: 11.5px; } .small { font-size: 13px; }
.warn { color: #e5a59b; }
</style>
