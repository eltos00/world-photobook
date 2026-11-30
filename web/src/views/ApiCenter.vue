<template>
  <div class="page apic">
    <div class="eyebrow">API SETTINGS</div>
    <h1 class="page-title">API 設定中心</h1>
    <p class="muted small">所有金鑰只保存在雲端安全後端（私密資料表），網頁無法讀回，只會顯示「已設定／未設定」。搜尋時會自動限流，避免超過官方額度。</p>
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
import { freeCall } from '../api'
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
onMounted(load)
onActivated(load)
</script>

<style scoped>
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
