<template>
  <div class="page brave">
    <div class="eyebrow">BRAVE IMAGE SEARCH</div>
    <h1 class="page-title">全球圖片搜尋</h1>
    <p class="muted small">透過 Brave 官方圖片搜尋 API 搜尋全網公開攝影作品，不需要人物姓名。國家只是搜尋地區偏好，不代表照片人物國籍。站內只顯示 Brave 提供的縮圖，原圖請到原站觀看；結果不永久保存。</p>

    <section class="panel api">
      <div class="row head">
        <b class="serif">API 管理中心</b>
        <span class="badge" :class="st.enabled && st.key_set && st.key_status !== 'invalid' ? 'ok' : 'warn'">{{ statusText }}</span>
        <span class="spacer" />
        <button class="btn small" :disabled="testing || !st.key_set" @click="test">{{ testing ? '測試中…' : 'API 連線測試（10 筆）' }}</button>
        <button class="btn small" :class="st.enabled ? 'danger' : 'primary'" @click="setCfg({ enabled: !st.enabled })">{{ st.enabled ? '停用' : '啟用' }}</button>
      </div>
      <div v-if="!st.key_set" class="warn small">尚未設定金鑰：請到「設定 → 搜尋來源」貼上 Brave Search API Key 並儲存（金鑰只存在雲端，網頁無法讀回）。</div>
      <div class="grid">
        <div><b>{{ st.today_calls ?? 0 }}</b><span>本日請求 / 上限 {{ st.daily_cap }}</span></div>
        <div><b>{{ st.month_calls ?? 0 }}</b><span>本月請求 / 上限 {{ st.monthly_cap }}</span></div>
        <div><b>{{ st.remaining_by_cap ?? 0 }}</b><span>本月剩餘（依你設定的上限）</span></div>
        <div><b>≈{{ st.est_free_remaining ?? 0 }}</b><span>免費額度剩餘（估算）</span></div>
      </div>
      <div class="muted tiny">{{ st.est_note }}</div>
      <div class="row caps">
        <label class="small">每月上限 <input v-model.number="capM" class="input small num" type="number" min="0" /></label>
        <label class="small">每日上限 <input v-model.number="capD" class="input small num" type="number" min="0" /></label>
        <button class="btn small" @click="setCfg({ monthly_cap: capM, daily_cap: capD })">儲存上限</button>
      </div>
      <div v-if="testMsg" class="notice small">{{ testMsg }}</div>
      <details v-if="errs.length" class="small">
        <summary>API 錯誤紀錄（{{ errs.length }}）</summary>
        <div v-for="e in errs" :key="e.id" class="err"><span class="muted">{{ e.at.slice(5, 16).replace('T', ' ') }} · {{ e.status || '—' }}</span> {{ e.message }}</div>
      </details>
    </section>

    <section class="panel">
      <div class="field"><span class="muted small">攝影主題</span>
        <div class="chips"><button v-for="(l, k) in themes" :key="k" class="chip" :class="{ on: theme === k }" @click="theme = String(k)">{{ l }}</button></div>
      </div>
      <input v-if="theme === 'custom'" v-model="custom" class="input" placeholder="自訂關鍵字，例如 swimwear campaign 2026" />
      <div class="row filters">
        <select v-model="region" class="input small"><option v-for="(r, k) in regions" :key="k" :value="k">{{ r.label }}</option></select>
        <div class="seg">
          <button :class="{ on: mode === 'quick' }" @click="mode = 'quick'">快速</button>
          <button :class="{ on: mode === 'deep' }" @click="mode = 'deep'">深度</button>
        </div>
        <select v-model.number="target" class="input small">
          <option v-for="t in mode === 'quick' ? [50, 100, 200] : [200, 500, 1000]" :key="t" :value="t">目標 {{ t }} 張</option>
        </select>
        <select v-model.number="minEdge" class="input small">
          <option :value="0">全部畫質</option><option :value="1280">720p 以上</option><option :value="1920">1080p 以上</option>
          <option :value="2560">2K 以上</option><option :value="3840">4K 以上</option><option :value="-1">解析度待確認</option>
        </select>
        <button class="btn primary" :disabled="busy || !st.key_set || !st.enabled" @click="search">{{ busy ? '搜尋中…' : '搜尋' }}</button>
      </div>
      <div class="muted tiny">預計使用 {{ estCalls }} 次 API 請求（快速 1 次；深度依語言與關鍵字組合，達到目標或上限即停止）。Brave 圖片搜尋沒有分頁，超過 200 張需用不同關鍵字組合。</div>
    </section>

    <div v-if="err" class="notice warn small">{{ err }}</div>
    <div v-if="res" class="row status small">
      <span>API 請求 {{ res.totals.api_calls }} 次 · 原始 {{ res.totals.raw_results }} 筆 · 去重後 {{ res.totals.deduped }} 張 · 高解析 {{ res.totals.hires_1080 }} 張 · 解析度待確認 {{ res.totals.size_unknown }} 張 · 耗時 {{ (res.totals.elapsed_ms / 1000).toFixed(1) }} 秒 · 估計費用 ${{ res.totals.cost_usd_est }}</span>
      <span v-if="res.totals.hidden_nsfw || res.totals.hidden_minor_hint" class="muted"> · 已隱藏：裸露／色情 {{ res.totals.hidden_nsfw }}、未成年線索 {{ res.totals.hidden_minor_hint }}</span>
    </div>
    <div v-if="res?.errors?.length" class="notice warn small">{{ res.errors.join('；') }}</div>

    <div class="masonry">
      <button v-for="(p, i) in shown" :key="p.id" class="tile" @click="open(i)">
        <img :src="p.thumb_url" loading="lazy" referrerpolicy="no-referrer" :alt="p.title" @error="($event.target as HTMLImageElement).closest('button')!.style.display = 'none'" />
        <span class="badge c">{{ p.source_kind === 'social' ? '社群原站' : '原站' }}</span>
        <span class="res">{{ p.size_known ? resLabel(p) : '待確認' }}</span>
        <span class="src">{{ p.host }}</span>
      </button>
    </div>
    <ImmersiveViewer v-if="viewerOpen" :photos="shown" :start="viewerStart" @close="viewerOpen = false" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { searchEngine } from '../api'
import { useApp } from '../stores/app'

const app = useApp()
const route = useRoute()
const st = ref<any>({})
const errs = ref<any[]>([])
const themes = ref<Record<string, string>>({})
const regions = ref<Record<string, any>>({})
const theme = ref('swimwear')
const custom = ref(String(route.query.q || ''))
const region = ref('global')
const mode = ref<'quick' | 'deep'>('quick')
const target = ref(100)
const minEdge = ref(0)
const busy = ref(false)
const testing = ref(false)
const testMsg = ref('')
const err = ref('')
const res = ref<any>(null)
const capM = ref(500)
const capD = ref(100)
const viewerOpen = ref(false)
const viewerStart = ref(0)

const statusText = computed(() => !st.value.key_set ? '未設定金鑰' : !st.value.enabled ? '已停用' : st.value.key_status === 'invalid' ? '金鑰無效' : st.value.key_status === 'valid' ? '可用（已測試）' : '已設定，尚未測試')
const estCalls = computed(() => mode.value === 'quick' ? 1 : `最多 ${Math.ceil(target.value / 200) + 4}`)
const edge = (p: any) => Math.max(p.width || 0, p.height || 0)
const resLabel = (p: any) => { const e = edge(p); return e >= 3840 ? '4K' : e >= 2560 ? '2K' : e >= 1920 ? '1080p' : e >= 1280 ? '720p' : `${e}px` }
const shown = computed(() => (res.value?.items || []).filter((p: any) => minEdge.value === 0 ? true : minEdge.value < 0 ? !p.size_known : edge(p) >= minEdge.value))

async function load() {
  const r = await searchEngine('brave_status')
  st.value = r.usage; errs.value = r.errors; themes.value = r.themes; regions.value = r.regions
  capM.value = r.usage.monthly_cap; capD.value = r.usage.daily_cap
}
async function setCfg(p: any) { const r = await searchEngine('brave_config', p); st.value = r.usage; app.toast('已更新') }
async function test() {
  testing.value = true; testMsg.value = ''
  try {
    const r = await searchEngine('brave_test')
    testMsg.value = r.ok ? `連線成功：取得 ${r.results} 筆結果，耗時 ${(r.ms / 1000).toFixed(1)} 秒。金鑰有效。` : `測試失敗：${r.error}`
  } catch (e: any) { testMsg.value = '測試失敗：' + e.message } finally { testing.value = false; load() }
}
async function search() {
  if (theme.value === 'custom' && !custom.value.trim()) { app.toast('請輸入自訂關鍵字'); return }
  busy.value = true; err.value = ''
  try {
    res.value = await searchEngine('brave_search', { theme: theme.value, region: region.value, mode: mode.value, target: target.value, q: theme.value === 'custom' ? custom.value : '' })
  } catch (e: any) { err.value = e.message } finally { busy.value = false; load() }
}
function open(i: number) { viewerStart.value = i; viewerOpen.value = true }
onMounted(() => { if (custom.value) theme.value = 'custom'; load().catch((e) => { err.value = e.message }) })
</script>

<style scoped>
.brave { padding-bottom: 100px; }
.small { font-size: 13px; } .tiny { font-size: 11px; }
section.panel { display: grid; gap: 10px; margin: 14px 0; }
.head { gap: 8px; align-items: center; flex-wrap: wrap; }
.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
@media (min-width: 760px) { .grid { grid-template-columns: repeat(4, 1fr); } }
.grid > div { border: 1px solid var(--line, #333); border-radius: 10px; padding: 8px 10px; display: grid; }
.grid b { font-size: 20px; color: var(--gold, #d4b46a); } .grid span { font-size: 12px; color: #999; }
.caps, .filters { gap: 8px; flex-wrap: wrap; align-items: center; }
.num { width: 90px; }
.input.small { padding: 6px 8px; font-size: 13px; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { white-space: nowrap; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--line, #333); background: transparent; color: inherit; }
.chip.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.seg { display: inline-flex; border: 1px solid var(--line, #333); border-radius: 999px; overflow: hidden; }
.seg button { background: transparent; border: 0; color: inherit; padding: 6px 14px; }
.seg button.on { background: var(--gold, #d4b46a); color: #111; }
.notice { padding: 8px 12px; border: 1px solid var(--line, #333); border-radius: 10px; }
.warn { color: #e5a59b; }
.err { padding: 4px 0; border-bottom: 1px solid var(--line, #222); }
.status { margin: 8px 0; gap: 4px; flex-wrap: wrap; }
.masonry { columns: 2 160px; column-gap: 8px; }
@media (min-width: 900px) { .masonry { columns: 4 200px; } }
.tile { position: relative; display: block; width: 100%; margin: 0 0 8px; padding: 0; border: 0; background: #1a1a1d; border-radius: 10px; overflow: hidden; break-inside: avoid; cursor: zoom-in; }
.tile img { display: block; width: 100%; height: auto; }
.badge, .res, .src { position: absolute; font-size: 11px; padding: 2px 6px; border-radius: 6px; background: #000a; color: #eee; }
.badge { top: 6px; left: 6px; color: #e5c99b; } .res { bottom: 6px; right: 6px; } .src { bottom: 6px; left: 6px; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
