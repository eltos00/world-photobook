<template>
  <div class="page agent">
    <header class="hd">
      <div class="logo"><Icon name="sparkle" :size="26" /></div>
      <div>
        <h1 class="ttl">世界寫真探索助手</h1>
        <div class="muted sub">本機 AI ＋ Brave Search
          <span class="chip" :class="aiState.status === 'ready' ? 'ok' : ''">{{ aiState.status === 'ready' ? '本機 AI 已就緒' : '規則解析模式' }}</span>
        </div>
      </div>
    </header>

    <section v-if="!agent.runs.length" class="intro panel">
      <p>直接告訴我你想找什麼，不需要人物姓名或網站名稱。我會實際搜尋網頁、打開公開頁面確認能不能免費瀏覽、檢查畫質，最後只列出真的找得到的網址。</p>
      <p class="muted tiny">遵守 robots.txt、不登入、不繞過付費牆或人機驗證；裸露、偷拍、外流、疑似未成年、動漫與 cosplay 一律排除。</p>
    </section>

    <article v-for="run in agent.runs" :key="run.id" class="run">
      <div class="bubble">{{ run.prompt }}</div>

      <section class="flow">
        <div class="flow-hd">
          <h2 class="gold">AI 搜尋工作流程</h2>
          <div v-if="run.status === 'running' || run.status === 'paused'" class="ctl">
            <button v-if="run.status === 'running'" class="btn small" @click="pauseRun()">暫停</button>
            <button v-else class="btn small primary" @click="resumeRun()">繼續</button>
            <button class="btn small" @click="stopRun()">停止</button>
          </div>
          <span v-else class="chip" :class="run.offline && run.status === 'done' ? 'paused' : run.status">{{ run.offline && run.status === 'done' ? '已改用本機備援' : STATUS[run.status] }}</span>
        </div>
        <div v-if="run.engine || run.switches.length" class="engine">
          <span class="muted tiny">搜尋來源</span>
          <b class="gold">{{ run.engine || (run.offline ? '本機資料庫與已驗證來源' : '—') }}</b>
          <span v-if="run.quota" class="muted tiny">今日剩餘 {{ run.quota.remaining.daily ?? '不限' }}・本月剩餘 {{ run.quota.remaining.monthly ?? '不限' }}<template v-if="run.quota.remaining.total != null">・免費額度剩餘 {{ run.quota.remaining.total }}</template></span>
        </div>
        <div v-if="run.switches.length" class="switching">
          <span class="ing-dot" />正在切換搜尋來源：
          <span v-for="(w, i) in run.switches" :key="i" class="sw">{{ w.from }}（{{ w.reason }}）</span>
          → <b>{{ run.switches[run.switches.length - 1].to }}</b>
        </div>
        <ol class="steps">
          <li v-for="s in run.steps" :key="s.key" :class="s.state">
            <i class="dot"><template v-if="s.state === 'done'">✓</template></i>
            <div><div class="lbl">{{ s.label }}<span v-if="s.state === 'running'" class="ing">{{ run.status === 'paused' ? '（已暫停）' : '…' }}</span></div>
              <div v-if="s.detail" class="muted tiny">{{ s.detail }}</div></div>
          </li>
        </ol>
        <div class="stats">
          <div><b>{{ run.stats.sites }}</b><span>網站</span></div>
          <div><b>{{ run.stats.albums }}</b><span>相簿</span></div>
          <div><b>{{ run.stats.photos }}</b><span>照片</span></div>
          <div><b>{{ run.stats.api }}<small>／{{ run.maxCalls }}</small></b><span>API 次數</span></div>
          <div><b>{{ (run.stats.ms / 1000).toFixed(0) }}<small>s</small></b><span>耗時</span></div>
        </div>
        <details v-if="run.log.length" class="log">
          <summary class="muted small">工具執行紀錄（{{ run.log.length }}）</summary>
          <div v-for="(l, i) in run.log" :key="i" class="logline" :class="{ bad: !l.ok }">
            <code>{{ l.tool }}</code><span class="muted tiny">{{ l.args }}</span><span class="tiny">→ {{ l.summary }}</span><span class="muted tiny">{{ l.ms }}ms</span>
          </div>
        </details>
        <details v-if="run.queries.length" class="log">
          <summary class="muted small">多國語言搜尋詞（{{ run.queries.length }}）</summary>
          <div class="qs"><span v-for="q in run.queries" :key="q" class="q">{{ q }}</span></div>
        </details>
      </section>

      <p v-if="run.summary" class="summary">{{ run.summary }}</p>
      <section v-if="run.fallback" class="fallback">
        <b class="gold">備援：直接到 Google 搜尋，再手動匯入公開相簿</b>
        <div class="gl">
          <a v-for="g in run.fallback.google" :key="g.url" class="btn small" :href="g.url" target="_blank" rel="noopener noreferrer">Google：{{ g.q }}</a>
        </div>
        <div class="imp">
          <input v-model="importUrl" class="input" placeholder="貼上公開相簿網址（https://…）" />
          <button class="btn small primary" :disabled="!/^https?:\/\//.test(importUrl.trim())" @click="dialogUrl = importUrl.trim()">手動匯入</button>
        </div>
        <p v-if="run.fallback.resetAt" class="muted tiny">Brave 每日額度重置時間：{{ new Date(run.fallback.resetAt).toLocaleString('zh-TW', { hour12: false }) }}（台灣時間；每日 UTC 00:00 重置）。可到 <router-link to="/api-center" class="gold">API 設定中心</router-link> 設定 Google Serper 等備用來源。</p>
      </section>
      <ImportDialog :url="dialogUrl" @close="dialogUrl = ''" @done="dialogUrl = ''; importUrl = ''" />
      <p v-if="run.error" class="err">{{ run.error }}</p>
      <div v-if="Object.keys(run.excluded).length" class="excl muted tiny">已排除：<span v-for="(n, k) in run.excluded" :key="k">{{ k }} {{ n }}</span></div>

      <section v-if="run.cards.length && run.cards[0].kind === 'image'" class="imgs">
        <h2 class="gold">搜尋到的公開圖片</h2>
        <div class="grid">
          <a v-for="c in run.cards" :key="c.id" :href="c.url" target="_blank" rel="noopener noreferrer" class="it" :title="c.title">
            <img v-if="c.thumb" :src="c.thumb" loading="lazy" referrerpolicy="no-referrer" alt="" />
            <span class="cap">{{ c.sub }}<template v-if="c.edge"> · {{ c.edge }}px</template></span>
          </a>
        </div>
      </section>

      <section v-else-if="run.cards.length" class="found">
        <h2 class="gold">{{ run.cards[0].kind === 'source' ? '來源狀態' : run.cards[0].kind === 'group' ? '可建立的寫真集' : 'AI 發現的新來源' }}</h2>
        <div v-for="c in run.cards" :key="c.id" class="card">
          <div class="top">
            <div class="ic"><img v-if="c.thumb" :src="c.thumb" loading="lazy" referrerpolicy="no-referrer" alt="" /><Icon v-else name="image" :size="22" /></div>
            <div class="meta">
              <div class="t">{{ c.title }}</div>
              <div class="muted s">{{ c.sub }}</div>
            </div>
            <span v-if="c.level" class="lv" :class="'l' + c.level">{{ c.level }}</span>
            <span v-else-if="c.status" class="lv" :class="['ok', 'ok_no_new', 'brave_fallback'].includes(c.status) ? 'lA' : 'lF'">{{ c.status }}</span>
          </div>
          <div v-if="c.levelLabel" class="line">{{ c.levelLabel }}<template v-if="['A', 'B', 'C'].includes(c.level || '')">・無須登入</template><template v-if="c.images">・{{ c.images }} 張</template></div>
          <div v-if="c.quality" class="line muted">{{ c.quality }}<template v-if="c.edge">（長邊 {{ c.edge }}px）</template></div>
          <details v-if="c.evidence?.length" class="ev"><summary class="muted tiny">判定依據</summary><ul><li v-for="(e, i) in c.evidence" :key="i" class="tiny">{{ e }}</li></ul></details>
          <p v-if="c.note" class="muted tiny">{{ c.note }}</p>
          <div class="acts">
            <a class="btn" :href="c.url" target="_blank" rel="noopener noreferrer">{{ c.kind === 'source' ? '開啟網站' : '瀏覽相簿' }}</a>
            <button v-if="c.kind === 'site'" class="btn" :disabled="c.added || busy[c.id]" @click="act(run, c, 'reg')">{{ c.added ? '已加入來源庫' : '加入來源庫' }}</button>
            <button v-if="c.kind === 'group'" class="btn" :disabled="!!c.albumId || busy[c.id]" @click="act(run, c, 'album')">{{ c.albumId ? '已建立' : '建立虛擬寫真集' }}</button>
            <router-link v-if="c.kind === 'source'" class="btn" to="/sources">來源管理</router-link>
          </div>
          <div v-if="c.kind === 'site'" class="more">
            <button class="link" :disabled="!!c.albumId || busy[c.id] || !['A', 'B', 'C'].includes(c.level || '')" @click="act(run, c, 'album')">{{ c.albumId ? `已建立寫真集 #${c.albumId}` : '建立虛擬寫真集' }}</button>
            <button class="link" @click="ask(`發掘和「${c.host}」同類型、資料庫尚未收錄的攝影網站`)">搜尋同類攝影網站</button>
            <button class="link" @click="ask(`尋找「${c.host}」同品牌的其他攝影系列 lookbook`)">搜尋同品牌其他系列</button>
          </div>
        </div>
        <button v-if="run.cards[0].kind === 'source' && run.plan?.task === 'check'" class="btn primary" @click="ask('修復目前失效的網站來源')">一鍵修復</button>
      </section>
    </article>

    <section class="quick">
      <div class="muted small">快捷探索指令</div>
      <div class="chips">
        <button v-for="q in QUICK" :key="q.t" class="chip-btn" :disabled="running" @click="ask(q.p)">{{ q.t }}</button>
      </div>
    </section>

    <section class="composer">
      <div class="modes">
        <button v-for="(n, m) in MODE_LABEL" :key="m" :class="{ on: mode === m }" @click="mode = m as Mode">{{ n }}</button>
        <label v-if="mode === 'custom'" class="small">上限 <input v-model.number="custom" class="num" type="number" min="1" max="50" /> 次</label>
        <span v-if="agent.usage?.providers" class="muted tiny use">
          <template v-for="p in agent.usage.providers.filter((x: any) => x.enabled && x.has_key)" :key="p.key">{{ p.name }} 今日 {{ p.usage.today }}／{{ p.caps.daily || '不限' }}<template v-if="p.caps.total">・剩 {{ p.remaining.total }}</template>　</template>
          <router-link to="/api-center" class="gold">額度設定</router-link>
        </span>
      </div>
      <div class="box">
        <textarea v-model="input" rows="2" placeholder="告訴 AI 你想找什麼…" :disabled="running" @keydown.enter.exact.prevent="send" />
        <button class="send" :disabled="running || !input.trim()" aria-label="送出" @click="send"><Icon name="search" :size="20" /></button>
      </div>
      <button class="copy" :disabled="!agent.runs[0]?.queries.length" @click="copyPlan"><Icon name="download" :size="14" />複製探索指令</button>
      <p v-if="aiState.status !== 'ready'" class="muted tiny">提示：到「<router-link to="/ai">本機 AI 助手</router-link>」載入模型後，需求解析會更精準；沒載入時改用內建規則，搜尋功能完全一樣。</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import Icon from '../components/Icon.vue'
import ImportDialog from '../components/ImportDialog.vue'
import { aiState } from '../ai'
import { agent, cardAlbum, cardRegister, newRun, pauseRun, refreshUsage, resumeRun, runAgent, stopRun, type Card, type Mode, type Run } from '../agent'
import { useApp } from '../stores/app'

defineOptions({ name: 'AgentTools' })
const app = useApp()
const MODE_LABEL: Record<Mode, string> = { quick: '快速探索（合計 3 次）', deep: '深度探索（合計 10 次）', custom: '自訂探索' }
const importUrl = ref('')
const dialogUrl = ref('')
const STATUS: Record<string, string> = { done: '完成', stopped: '已停止', error: '發生錯誤', running: '執行中', paused: '已暫停' }
const QUICK = [
  { t: '尋找免費完整寫真集', p: '幫我尋找可以免費完整瀏覽的寫真集與公開攝影相簿，不需要登入，優先完整相簿' },
  { t: '發掘新的攝影網站', p: '幫我發掘資料庫尚未收錄的攝影網站' },
  { t: '探索全球高畫質相簿', p: '找出全球高畫質完整攝影相簿' },
  { t: '尋找日本最新泳裝攝影', p: '尋找免費公開的日本泳裝品牌攝影相簿' },
  { t: '搜尋韓國時尚寫真', p: '尋找韓國高畫質時尚攝影作品' },
  { t: '全球 Lookbook', p: '尋找全球免費公開攝影 Lookbook' },
  { t: '免費圖庫高畫質', p: '從免費圖庫找高畫質泳裝時尚攝影' },
  { t: 'Unsplash 收藏集', p: '找 Unsplash 公開的時尚攝影收藏集' },
  { t: '修復失效的照片來源', p: '修復目前失效的網站來源' },
  { t: '整理搜尋到的照片', p: '幫我整理目前搜尋到的照片' },
]
const mode = ref<Mode>((localStorage.getItem('wp-agent-mode') as Mode) || 'quick')
const custom = ref(Number(localStorage.getItem('wp-agent-custom') || 5))
const input = ref('')
const busy = reactive<Record<string, boolean>>({})
const running = computed(() => agent.runs.some((r) => r.status === 'running' || r.status === 'paused'))

onMounted(refreshUsage)
function ask(p: string) { input.value = p; send() }
async function send() {
  const q = input.value.trim()
  if (!q || running.value) return
  localStorage.setItem('wp-agent-mode', mode.value); localStorage.setItem('wp-agent-custom', String(custom.value))
  input.value = ''
  const run = newRun(q, mode.value, custom.value)
  window.scrollTo({ top: 0, behavior: 'smooth' })
  await runAgent(run)
}
async function act(run: Run, c: Card, what: 'reg' | 'album') {
  busy[c.id] = true
  try {
    if (what === 'reg') { const d = await cardRegister(run, c); app.toast(d.exists ? '這個網站已經在來源庫' : '已加入來源庫（需確認網站條款後才會自動蒐集）') }
    else { const d = await cardAlbum(run, c); c.albumId = d.album_id; app.toast(`已建立虛擬寫真集（${d.photos} 張）${d.note ? '；' + d.note : ''}`) }
  } catch (e: any) { app.toast(e.message, 'error') } finally { busy[c.id] = false }
}
async function copyPlan() {
  const r = agent.runs[0]
  const text = [`需求：${r.prompt}`, `模式：${MODE_LABEL[r.mode]}`, '搜尋詞：', ...r.queries.map((q) => `- ${q}`)].join('\n')
  try { await navigator.clipboard.writeText(text); app.toast('已複製探索指令') } catch { app.toast('無法複製', 'error') }
}
</script>

<style scoped>
.agent { max-width: 760px; margin: 0 auto; padding-bottom: 120px; }
.hd { display: flex; gap: 14px; align-items: center; margin: 6px 0 18px; }
.logo { width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, var(--gold) 22%, var(--bg3)); color: var(--gold); flex: none; }
.ttl { margin: 0; font-size: 26px; color: var(--gold); font-weight: 600; letter-spacing: .04em; }
.sub { font-size: 14px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.chip { font-size: 11px; padding: 2px 8px; border-radius: 99px; border: 1px solid var(--line); color: var(--muted); }
.chip.ok, .chip.done { color: var(--gold); border-color: var(--line-strong); }
.chip.error { color: #f0a399; }
.intro { padding: 16px; display: grid; gap: 8px; margin-bottom: 16px; }
.intro p { margin: 0; line-height: 1.7; }
.run { margin-bottom: 26px; }
.bubble { background: var(--bg3); border-radius: 18px; padding: 16px 18px; font-size: 17px; line-height: 1.7; margin-bottom: 18px; }
.gold { color: var(--gold); font-size: 19px; margin: 0 0 10px; font-weight: 600; }
.flow { border-bottom: 1px solid var(--line); padding-bottom: 14px; }
.flow-hd { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.ctl { display: flex; gap: 6px; }
.steps { list-style: none; margin: 4px 0 12px; padding: 0; display: grid; gap: 12px; }
.steps li { display: flex; gap: 12px; align-items: flex-start; font-size: 16px; }
.dot { width: 20px; height: 20px; border-radius: 50%; flex: none; margin-top: 2px; display: grid; place-items: center; border: 2px solid var(--line-strong); color: #111; font-style: normal; }
.done .dot { background: var(--gold); border-color: var(--gold); }
.running .dot { border-color: var(--gold); animation: pulse 1.1s ease-in-out infinite; }
.error .dot { border-color: #f0a399; background: #f0a39955; }
.skipped .lbl { color: var(--muted); text-decoration: line-through; }
.pending .lbl { color: var(--muted); }
.ing { color: var(--gold); }
@keyframes pulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--gold) 60%, transparent); } 50% { box-shadow: 0 0 0 6px transparent; background: color-mix(in srgb, var(--gold) 50%, transparent); } }
.stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; text-align: center; margin: 6px 0 10px; }
.stats div { background: var(--bg2); border: 1px solid var(--line); border-radius: 12px; padding: 8px 2px; display: grid; }
.stats b { font-size: 18px; color: var(--gold); } .stats small { font-size: 11px; color: var(--muted); } .stats span { font-size: 11px; color: var(--muted); }
.log { margin-top: 6px; }
.logline { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; padding: 6px 0; border-top: 1px dashed var(--line); font-size: 12px; word-break: break-all; }
.logline code { color: var(--gold); } .logline.bad code { color: #f0a399; }
.qs { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 6px; } .q { font-size: 12px; border: 1px solid var(--line); border-radius: 8px; padding: 3px 8px; }
.summary { line-height: 1.7; margin: 14px 0 6px; }
.err { color: #f0a399; }
.excl span { margin-right: 10px; }
.found, .imgs { margin-top: 14px; }
.card { border: 1px solid var(--line-strong); border-radius: 18px; padding: 16px; margin-bottom: 14px; display: grid; gap: 8px; background: var(--bg2); }
.top { display: flex; gap: 12px; align-items: flex-start; }
.ic { width: 52px; height: 52px; border-radius: 10px; overflow: hidden; flex: none; display: grid; place-items: center; color: var(--gold); border: 1px solid var(--line); }
.ic img { width: 100%; height: 100%; object-fit: cover; }
.meta { flex: 1; min-width: 0; }
.t { font-size: 18px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
.s { font-size: 14px; margin-top: 2px; overflow-wrap: anywhere; }
.lv { font-weight: 700; border-radius: 8px; padding: 2px 9px; font-size: 13px; border: 1px solid; flex: none; }
.lA { color: #9fd89f; border-color: #9fd89f88; } .lB { color: var(--gold); border-color: var(--line-strong); } .lC { color: #e6c77a; border-color: #e6c77a88; }
.lD { color: #a9b8e8; border-color: #a9b8e888; } .lE { color: #f0a399; border-color: #f0a39988; } .lF { color: var(--muted); border-color: var(--line); }
.line { font-size: 15px; }
.ev ul { margin: 6px 0 0; padding-left: 18px; display: grid; gap: 3px; }
.acts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }
.acts .btn { justify-content: center; border-color: var(--line-strong); border-radius: 14px; padding: 12px; font-size: 16px; color: var(--gold); text-align: center; }
.more { display: flex; flex-wrap: wrap; gap: 4px 14px; }
.link { background: none; border: 0; color: var(--muted); font-size: 13px; padding: 2px 0; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.link:disabled { opacity: .5; cursor: default; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
.it { position: relative; border-radius: 10px; overflow: hidden; background: var(--bg3); aspect-ratio: 3/4; display: block; }
.it img { width: 100%; height: 100%; object-fit: cover; }
.cap { position: absolute; left: 0; right: 0; bottom: 0; font-size: 11px; padding: 14px 6px 5px; background: linear-gradient(transparent, #000c); color: #fff; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.quick { border-top: 1px solid var(--line); padding-top: 16px; margin-top: 10px; }
.chips { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
.chip-btn { border: 1px solid var(--line-strong); background: transparent; color: var(--text); border-radius: 99px; padding: 9px 16px; font-size: 15px; cursor: pointer; }
.chip-btn:disabled { opacity: .5; }
.composer { position: sticky; bottom: 70px; margin-top: 16px; background: var(--bg); padding: 10px 0 6px; display: grid; gap: 8px; }
.modes { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.modes button { border: 1px solid var(--line); background: transparent; color: var(--muted); border-radius: 99px; padding: 5px 12px; font-size: 13px; cursor: pointer; }
.modes button.on { color: var(--gold); border-color: var(--gold); }
.num { width: 52px; background: var(--bg3); border: 1px solid var(--line); color: var(--text); border-radius: 6px; padding: 3px; }
.use { margin-left: auto; }
.box { position: relative; }
.box textarea { width: 100%; box-sizing: border-box; background: var(--bg2); border: 1px solid var(--line-strong); border-radius: 18px; color: var(--text); padding: 16px 56px 16px 18px; font-size: 17px; resize: none; font-family: inherit; }
.send { position: absolute; right: 10px; bottom: 12px; width: 40px; height: 40px; border-radius: 50%; border: 0; background: var(--gold); color: #111; display: grid; place-items: center; cursor: pointer; }
.send:disabled { opacity: .4; }
.copy { display: flex; gap: 8px; align-items: center; justify-content: center; background: var(--bg3); border: 0; color: var(--muted); border-radius: 14px; padding: 12px; font-size: 15px; cursor: pointer; }
.copy:disabled { opacity: .5; }
.small { font-size: 13px; } .tiny { font-size: 12px; }
@media (min-width: 900px) { .composer { bottom: 0; } }
.engine { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; margin: 4px 0 8px; }
.switching { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; font-size: 12.5px; color: #e9d29a; background: #2a2414; border: 1px solid #c9a85c44; border-radius: 10px; padding: 8px 10px; margin-bottom: 10px; }
.switching .sw { color: #bbb; }
.ing-dot { width: 8px; height: 8px; border-radius: 50%; background: #e9c46a; animation: pulse 1.2s infinite; }
@keyframes pulse { 50% { opacity: .3; } }
.fallback { display: grid; gap: 8px; border: 1px solid #c9a85c55; border-radius: 14px; padding: 12px; margin: 10px 0; }
.fallback .gl { display: flex; gap: 6px; flex-wrap: wrap; }
.fallback .imp { display: flex; gap: 6px; }
.fallback .imp .input { flex: 1; min-width: 0; }
</style>
