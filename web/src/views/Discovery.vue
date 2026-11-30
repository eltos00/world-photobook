<template>
  <div class="page">
    <div class="eyebrow">GLOBAL DISCOVERY</div>
    <h1 class="page-title">全球人物與寫真探索</h1>
    <p class="page-sub">不需要輸入任何人名。系統從 Wikidata 公開人物資料、Wikimedia Commons 等合法來源自動找出成年公眾人物與公開授權相簿，並在雲端背景持續執行，電腦或手機關閉也不影響。</p>

    <section v-if="running" class="panel live">
      <div class="row head">
        <span class="pulse" :class="running.status" />
        <b class="serif">{{ modeName[running.mode] || running.mode }}</b>
        <span class="badge" :class="running.status === 'running' ? 'ok' : 'warn'">{{ statusName[running.status] }}</span>
        <span class="muted small">任務 #{{ running.id }} · 目標 {{ running.target ? running.target + ' 張照片（達到自動停止）' : '持續探索（需手動停止）' }}</span>
        <span class="spacer" />
        <button v-if="running.status === 'running'" class="btn small" @click="control(running.id, 'pause')">暫停</button>
        <button v-if="running.status === 'paused' || running.status === 'queued'" class="btn small primary" @click="control(running.id, 'resume')">繼續</button>
        <button class="btn small danger" @click="control(running.id, 'stop')">停止</button>
      </div>
      <div class="now">
        <div><span class="muted small">目前探索國家</span><b>{{ countryName(running.current_country) || '—' }}</b></div>
        <div class="src"><span class="muted small">目前搜尋來源</span><b>{{ running.current_source || '等待排程（每分鐘執行一次）' }}</b></div>
        <div><span class="muted small">探索耗時</span><b>{{ elapsed(running) }}</b></div>
      </div>
      <div class="stats">
        <div v-for="s in statDefs" :key="s.k" class="stat"><b>{{ running.stats?.[s.k] ?? 0 }}</b><span>{{ s.l }}</span></div>
      </div>
      <div v-if="running.target" class="bar"><i :style="{ width: Math.min(100, (running.stats?.photos_new || 0) / running.target * 100) + '%' }" /></div>
      <div v-if="Object.keys(running.by_country || {}).length" class="byc">
        <span v-for="(v, c) in running.by_country" :key="c" class="chip">{{ countryName(String(c)) }} · {{ v.albums }} 套</span>
      </div>
      <div v-if="found.length" class="found">
        <div class="muted small">本次找到的照片（點擊即可全螢幕預覽；標「待審」的需到待審核區判定後才會出現在照片頁）</div>
        <div class="strip">
          <button v-for="(p, i) in found" :key="p.id" class="ph" @click="openAt(i)">
            <img :src="(p.thumb_url || '').replace(/\/\d+px-/, '/250px-')" loading="lazy" referrerpolicy="no-referrer" alt="" />
            <span v-if="p.review_state === 'queued'" class="tag">待審</span>
          </button>
        </div>
      </div>
      <details v-if="running.errors?.length" class="errs">
        <summary>失效來源與錯誤紀錄（{{ running.errors.length }}）</summary>
        <div v-for="(e, i) in running.errors" :key="i" class="small"><span class="muted">{{ e.at.slice(5, 16).replace('T', ' ') }} {{ countryName(e.country) }}</span> {{ e.message }}</div>
      </details>
    </section>

    <section class="panel">
      <h2 class="serif">開始新的探索</h2>
      <div class="field"><span class="muted small">探索模式</span>
        <div class="chips wrap"><button v-for="(v, k) in modeName" :key="k" class="chip" :class="{ on: f.mode === k }" @click="f.mode = String(k)">{{ v }}</button></div>
      </div>
      <div class="field"><span class="muted small">國家／地區（可多選；不選＝全球輪替）</span>
        <div class="chips wrap">
          <button v-for="g in app.meta?.groups.filter((x) => x.key !== 'other') || []" :key="g.key" class="chip" :class="{ on: f.countries.includes(g.key) }" @click="toggle(f.countries, g.key)">{{ g.zh }}</button>
          <button v-for="c in app.meta?.countries.filter((x) => x.key !== 'other') || []" :key="c.key" class="chip" :class="{ on: f.countries.includes(c.key) }" @click="toggle(f.countries, c.key)">{{ c.zh }}</button>
        </div>
      </div>
      <div class="field"><span class="muted small">寫真類型（可多選；不選＝全部）</span>
        <div class="chips wrap"><button v-for="c in app.meta?.categories || []" :key="c.key" class="chip" :class="{ on: f.categories.includes(c.key) }" @click="toggle(f.categories, c.key)">{{ c.zh }}</button></div>
      </div>
      <div class="field"><span class="muted small">本次目標照片數（找到這麼多張就自動停止；不保證一定找得到）</span>
        <div class="chips wrap"><button v-for="t in [50, 100, 300, 500, 1000, 0]" :key="t" class="chip" :class="{ on: f.target === t }" @click="f.target = t">{{ t ? t + ' 張' : '持續探索' }}</button></div>
      </div>
      <div class="row"><button class="btn primary" :disabled="busy" @click="start"><Icon name="globe" :size="16" />開始全球探索</button>
        <span class="muted small">任務會排隊依序執行；已驗證的結果會立即出現在網站中。</span></div>
    </section>

    <section class="panel">
      <h2 class="serif">國家探索平衡</h2>
      <p class="muted small">各國獨立輪替分配探索資源，避免資料集中在少數國家。可設定優先國家（權重越高越常被分配）或暫時排除。</p>
      <div class="ctable">
        <div v-for="c in data?.countries || []" :key="c.country" class="crow" :class="{ off: c.excluded }">
          <b>{{ countryName(c.country) }}</b>
          <span class="muted small">已探索 {{ c.units }} 次 · 新增 {{ c.found }} 套{{ c.fail_count ? ` · 失敗 ${c.fail_count}` : '' }}</span>
          <span class="spacer" />
          <select class="select sm" :value="c.priority" @change="setCountry(c.country, { priority: Number(($event.target as HTMLSelectElement).value) })">
            <option :value="1">一般</option><option :value="2">優先</option><option :value="3">最優先</option>
          </select>
          <label class="check small"><input type="checkbox" :checked="c.excluded" @change="setCountry(c.country, { excluded: !c.excluded })" />排除</label>
        </div>
      </div>
    </section>

    <section class="panel">
      <h2 class="serif">探索紀錄</h2>
      <table class="table">
        <thead><tr><th>任務</th><th>模式</th><th>狀態</th><th>新增相簿</th><th>新人物</th><th>新照片</th><th>耗時</th><th></th></tr></thead>
        <tbody>
          <tr v-for="j in data?.jobs || []" :key="j.id">
            <td>#{{ j.id }}</td><td>{{ modeName[j.mode] || j.mode }}<div class="muted small">{{ (j.countries || []).map(countryName).join('、') || '全球' }}</div></td>
            <td><span class="badge" :class="{ ok: j.status === 'done' || j.status === 'running', warn: j.status === 'paused' || j.status === 'queued' }">{{ statusName[j.status] }}</span></td>
            <td>{{ j.stats?.albums_new || 0 }}</td><td>{{ j.stats?.people_new || 0 }}</td><td>{{ j.stats?.photos_new || 0 }}</td><td>{{ elapsed(j) }}</td>
            <td class="row"><button v-if="['done', 'stopped'].includes(j.status)" class="btn small" @click="control(j.id, 'restart')">重新探索</button>
              <button v-else-if="j.status !== 'running'" class="btn small" @click="control(j.id, 'resume')">繼續</button></td>
          </tr>
        </tbody>
      </table>
    </section>
    <ImmersiveViewer v-if="viewerOpen" :photos="viewerPhotos" :start="viewerStart" @close="viewerOpen = false" />
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import Icon from '../components/Icon.vue'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { get, patch, post } from '../api'
import { useApp } from '../stores/app'
defineOptions({ name: 'Discovery' })
const app = useApp()
const data = ref<any>(null)
const busy = ref(false)
const now = ref(Date.now())
const f = reactive({ mode: 'global', countries: [] as string[], categories: [] as string[], target: 100 })
// 探索過程中可點擊預覽新找到的照片
const found = ref<any[]>([])
const viewerOpen = ref(false)
const viewerStart = ref(0)
const viewerPhotos = computed(() => found.value.filter((p) => p.review_state !== 'queued' || p.thumb_url).map((p) => ({ ...p, display: p.display_allowed })))
function openAt(i: number) { viewerStart.value = viewerPhotos.value.findIndex((x) => x.id === found.value[i].id); viewerOpen.value = true }
const modeName: Record<string, string> = { global: '全球探索', country: '指定國家探索', category: '指定寫真類型探索', new_people: '新人物探索', latest: '最新公開寫真探索',
  historical: '歷年公開寫真探索', random: '隨機探索', unindexed: '尚未收錄的公開相簿探索' }
const statusName: Record<string, string> = { running: '執行中', paused: '已暫停', queued: '排隊中', stopped: '已停止', done: '已完成', error: '錯誤' }
const statDefs = [
  { k: 'people_found', l: '已發現人物' }, { k: 'people_new', l: '新增人物' }, { k: 'albums_found', l: '已發現相簿' }, { k: 'albums_new', l: '新增相簿' },
  { k: 'full_free', l: '完整免費' }, { k: 'free_preview', l: '免費試閱' }, { k: 'photos_new', l: '新增授權照片' }, { k: 'duplicates', l: '跳過的重複資料' },
  { k: 'pending_review', l: '等待驗證' }, { k: 'failed_sources', l: '失效來源' }, { k: 'skipped_unverified', l: '年齡無法確認而略過' }, { k: 'no_public_photos', l: '無公開授權照片' },
]
const running = computed(() => (data.value?.jobs || []).find((j: any) => ['running', 'paused', 'queued'].includes(j.status)))
const countryName = (c: string) => (c ? app.countryName(c) : '')
function elapsed(j: any) {
  let s = j.elapsed_sec || 0
  if (j.status === 'running' && j.last_tick_at) s += Math.max(0, Math.round((now.value - Date.parse(j.last_tick_at)) / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h ? `${h} 小時 ${m} 分` : m ? `${m} 分 ${s % 60} 秒` : `${s} 秒`
}
const toggle = (list: string[], k: string) => { const i = list.indexOf(k); i >= 0 ? list.splice(i, 1) : list.push(k) }
async function load() {
  data.value = await get('/discovery')
  const j = running.value || (data.value?.jobs || [])[0]
  if (j?.started_at) found.value = (await get('/discovery/found', { since: j.started_at })).items
}
async function start() {
  busy.value = true
  try {
    const mode = f.mode === 'country' && !f.countries.length ? 'global' : f.mode
    const r = await post('/discovery/start', { ...f, mode })
    app.toast(r.queued ? '已加入探索佇列' : '已開始探索，約 1 分鐘內會看到第一批結果')
    await load()
  } catch (e: any) { app.toast(e.message, 'error') } finally { busy.value = false }
}
async function control(id: number, action: string) {
  try { await post(`/discovery/${id}/${action}`); app.toast({ pause: '已暫停', resume: '已繼續', stop: '已停止', restart: '已重新開始' }[action] || '完成'); await load() }
  catch (e: any) { app.toast(e.message, 'error') }
}
async function setCountry(c: string, p: any) { await patch(`/discovery/countries/${c}`, p); await load() }
let t1 = 0, t2 = 0
onMounted(() => { load(); t1 = window.setInterval(load, 4000); t2 = window.setInterval(() => (now.value = Date.now()), 1000) })
onBeforeUnmount(() => { clearInterval(t1); clearInterval(t2) })
</script>
<style scoped>
.found { display: grid; gap: 6px; }
.strip { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
.ph { position: relative; flex: 0 0 auto; width: 84px; height: 112px; padding: 0; border: 0; border-radius: 8px; overflow: hidden; background: #1a1a1d; }
.ph img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ph .tag { position: absolute; left: 4px; top: 4px; font-size: 10px; padding: 1px 5px; border-radius: 5px; background: #000b; color: #e5c99b; }
section.panel { margin-bottom: 18px; display: grid; gap: 14px; }
h2 { margin: 0; font-weight: 500; font-size: 20px; }
.head { gap: 10px; }
.pulse { width: 10px; height: 10px; border-radius: 50%; background: var(--muted); }
.pulse.running { background: var(--gold); box-shadow: 0 0 0 0 rgba(201, 169, 110, .6); animation: pulse 1.6s infinite; }
@keyframes pulse { to { box-shadow: 0 0 0 12px rgba(201, 169, 110, 0) } }
.now { display: grid; grid-template-columns: 160px 1fr 160px; gap: 14px; }
.now > div { display: grid; gap: 2px; }
.src b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 10px; }
.stat { border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; display: grid; }
.stat b { font-size: 22px; color: var(--gold); font-variant-numeric: tabular-nums; }
.stat span { font-size: 12px; color: var(--muted); }
.bar { height: 6px; background: var(--bg3); border-radius: 3px; overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--gold); transition: width .6s; }
.byc { display: flex; gap: 6px; flex-wrap: wrap; }
.errs summary { cursor: pointer; color: var(--muted); font-size: 13px; }
.field { display: grid; gap: 6px; }
.wrap { flex-wrap: wrap; }
.small { font-size: 12.5px; }
.ctable { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 6px 18px; }
.crow { display: flex; align-items: center; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.crow.off { opacity: .5; }
.select.sm { width: auto; min-height: 34px; padding: 4px 10px; }
@media (max-width: 760px) { .now { grid-template-columns: 1fr 1fr; } .now .src { grid-column: 1 / -1; order: -1; } .table { font-size: 12px; } }
</style>
