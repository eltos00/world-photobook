<template>
  <div class="page msearch">
    <h1 class="page-title gallery-chrome">多引擎圖片搜尋</h1>
    <header class="search-tab-bar gallery-chrome" data-photo-controls>
      <div class="seg search-tabs" role="tablist" aria-label="多引擎圖片搜尋">
        <button id="search-form-tab" role="tab" aria-controls="search-form-panel" :aria-selected="tab === 'form'" :class="{ on: tab === 'form' }" @click="selectTab('form')">搜尋設定</button>
        <button id="search-results-tab" role="tab" aria-controls="search-results-panel" :aria-selected="tab === 'results'" :class="{ on: tab === 'results' }" @click="selectTab('results')">搜尋結果（{{ resultCount }}）</button>
      </div>
    </header>
    <div v-if="busy && !viewerOpen" class="run-status" data-photo-controls role="status">
      <span>{{ stopping ? '即將停止' : '搜尋中' }} · {{ elapsed }} 秒 · 已取得 {{ runCount }} 張</span>
      <button class="btn small" :disabled="stopping" @click="stopCurrentSearch">停止搜尋</button>
    </div>
    <div v-if="err" class="notice warn small">{{ err }}</div>

    <div v-show="tab === 'form'" id="search-form-panel" role="tabpanel" aria-labelledby="search-form-tab" data-photo-controls>
    <form class="panel" @submit.prevent="search()">
      <label class="field" for="image-search-keyword">搜尋關鍵字</label>
      <div class="kwbox">
        <input id="image-search-keyword" ref="keywordInput" v-model="custom" class="input" enterkeyhint="search" maxlength="200" placeholder="例如：台灣啦啦隊寫真" @input="keywordEdited" />
        <button v-if="custom" type="button" class="clear" aria-label="清除關鍵字" @click="setKeyword('')">×</button>
      </div>
      <div class="muted small">實際關鍵字 <b class="gold">{{ finalQ || '請輸入關鍵字或選擇主題' }}</b></div>
      <div class="muted tiny">地區 {{ regionLabel }} · 語言 {{ languageLabel }}</div>
      <div class="row search-actions">
        <button class="btn primary" :disabled="busy || !finalQ">開始搜尋</button>
        <button type="button" class="btn" @click="showHistory">歷史搜尋結果</button>
      </div>
      <div v-if="sameHit" class="notice small hist-hint">
        <div>上次搜尋 {{ fmtTime(sameHit.at) }} · {{ sameHit.count }} 張<span v-if="savedCount(sameHit) !== sameHit.count">（可恢復 {{ savedCount(sameHit) }} 張）</span></div>
        <div class="row history-actions">
          <button type="button" class="link gold" :disabled="busy" @click="openHistory(sameHit.id)">直接開啟歷史結果</button>
          <button type="button" class="link gold" :disabled="busy" @click="continueHistory(sameHit.id)">繼續搜尋更多照片</button>
          <button type="button" class="link gold" :disabled="busy" @click="search()">重新搜尋</button>
        </div>
      </div>
      <div class="field"><span class="muted small">攝影主題</span>
        <div class="chips">
          <button type="button" class="chip" :class="{ on: theme === 'custom' }" @click="theme = 'custom'; withTheme = false">不限</button>
          <button v-for="(l, k) in themes" v-show="k !== 'custom'" :key="k" type="button" class="chip" :class="{ on: theme === k }" @click="theme = String(k)">{{ l }}</button>
        </div>
      </div>
      <label v-if="theme !== 'custom'" class="check small"><input v-model="withTheme" type="checkbox" />自動附加攝影主題</label>
      <div class="form-filters">
        <label>搜尋地區<select v-model="region" class="input small"><option value="auto">自動</option><option value="global">全球</option><option v-for="(r, k) in regions" v-show="k !== 'global'" :key="k" :value="k">{{ r.label }}</option></select></label>
        <label>搜尋語言<select v-model="language" class="input small"><option value="auto">自動</option><option v-for="(l, k) in LANGUAGES" :key="k" :value="k">{{ l }}</option></select></label>
        <label>搜尋數量<select v-model.number="target" class="input small"><option v-for="n in [50, 100, 200, 500, 1000]" :key="n" :value="n">{{ n }} 張</option></select></label>
        <label>畫質條件<select v-model.number="minEdge" class="input small"><option :value="0">全部畫質</option><option :value="1080">長邊 1080 以上</option><option :value="2048">長邊 2048 以上</option><option :value="3840">長邊 3840 以上</option></select></label>
      </div>
      <div class="field"><span class="muted small">搜尋引擎</span>
        <div class="seg modes">
          <button v-for="(l, k) in MODES" :key="k" type="button" :class="{ on: mode === k }" @click="setMode(String(k))">{{ l }}</button>
        </div>
        <div class="engines">
          <label v-for="e in engineList" :key="e.key" class="check small" :class="{ dim: !e.ready || !e.enabled }">
            <input v-model="pick" type="checkbox" :value="e.key" :disabled="!e.ready || !e.enabled" />{{ e.name }}
            <span v-if="!e.ready" class="muted">（未設定金鑰）</span><span v-else-if="!e.enabled" class="muted">（已停用）</span>
          </label>
        </div>
      </div>
      <div v-if="hints.length" class="field"><span class="muted tiny">輔助提示</span>
        <div class="chips"><button v-for="h in hints" :key="h" type="button" class="chip" @click="addWord(h)">{{ h }}</button></div>
      </div>
      <div v-if="history.length" class="field"><span class="muted tiny">最近搜尋</span>
        <div class="chips">
          <button v-for="h in history" :key="h" type="button" class="chip" @click="setKeyword(h)">{{ h }}</button>
          <button type="button" class="chip ghost" @click="clearHistory">清除</button>
        </div>
      </div>
      <details class="advanced">
        <summary>進階搜尋設定</summary>
        <p class="muted tiny">{{ modeHint }} <router-link to="/api-center" class="gold">API 設定中心</router-link></p>
        <div class="row filters">
          <label class="small">Brave 請求上限 <input v-model.number="maxCalls" class="input small num" type="number" min="1" max="100" /></label>
          <label class="small">最久往回<select v-model.number="recentYears" class="input small"><option v-for="n in [1, 2, 3, 5, 10, 0]" :key="n" :value="n">{{ n ? n + ' 年' : '不限' }}</option></select></label>
          <label class="small">搜尋碼 <input v-model="seedInput" class="input small seed" placeholder="留空＝每次隨機" maxlength="32" /></label>
          <label class="check small"><input v-model="excludeSeen" type="checkbox" />排除之前看過的照片</label>
          <select v-model="orientation" class="input small" aria-label="照片方向"><option value="">直式＋橫式</option><option value="portrait">只要直式</option><option value="landscape">只要橫式</option></select>
          <button type="button" class="btn small" @click="clearSeen">清除看過紀錄</button>
          <button type="button" class="btn small" :disabled="colBusy" @click="searchCollections">Unsplash 收藏集</button>
          <button v-if="googleReady" type="button" class="btn small" :disabled="busy" @click="search(['google_images'])">用 Google 搜圖</button>
          <a v-else class="btn small" :href="googleUrl" target="_blank" rel="noopener noreferrer">用 Google 搜圖</a>
        </div>
      </details>
    </form>

    <details ref="historyPanel" class="panel hist" :open="histOpen" @toggle="histOpen = ($event.target as HTMLDetailsElement).open">
      <summary class="serif">搜尋紀錄（{{ searchLog.length }}）</summary>
      <p v-if="searchLog.length" class="muted tiny">開啟歷史照片不消耗額度。跨工作階段可恢復的數量依來源授權而定。</p>
      <p v-if="!searchLog.length" class="muted small">這台裝置還沒有搜尋紀錄。</p>
      <div class="hist-list">
        <div v-for="h in searchLog" :key="h.id" class="hist-row" :class="{ on: h.id === historyId }">
          <button class="hist-open" :disabled="busy" @click="openHistory(h.id)">
            <img v-if="h.cover" :src="h.cover" alt="" loading="lazy" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'" />
            <span class="hist-txt"><b>{{ h.label }}</b><span class="muted tiny">{{ fmtTime(h.at) }}・{{ h.count }} 張<span v-if="savedCount(h) !== h.count">（可恢復 {{ savedCount(h) }} 張）</span>・{{ h.mode }}・當時用 {{ h.apiCalls }} 次 API</span></span>
          </button>
          <button class="x" :aria-label="'刪除 ' + h.label" @click="removeHistory(h.id)">✕</button>
        </div>
      </div>
      <button v-if="searchLog.length" class="btn small" @click="clearSearchLog">清除全部紀錄</button>
    </details>

    <details class="panel">
      <summary class="serif">原站搜尋</summary>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <a class="btn small" :href="`https://www.instagram.com/explore/tags/${encodeURIComponent(tagWord)}/`" target="_blank" rel="noopener noreferrer">Instagram #{{ tagWord }}</a>
        <!-- Facebook 主題標籤頁常是空的，且手機 App 會忽略 hashtag 網址；改用 Facebook 搜尋頁（相片、全部），另提供 Google 只搜 Facebook 的圖片 -->
        <a class="btn small" :href="`https://www.facebook.com/search/photos/?q=${encodeURIComponent(fbWord)}`" target="_blank" rel="noopener noreferrer">Facebook 相片：{{ fbWord }}</a>
        <a class="btn small" :href="`https://www.facebook.com/search/top/?q=${encodeURIComponent(fbWord)}`" target="_blank" rel="noopener noreferrer">Facebook 搜尋</a>
        <a class="btn small" :href="`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(fbWord + ' site:facebook.com')}`" target="_blank" rel="noopener noreferrer">Google 搜 Facebook 圖片</a>
      </div>
    </details>

    <details class="panel" :open="statsOpen" @toggle="statsOpen = ($event.target as HTMLDetailsElement).open">
      <summary class="serif">引擎統計（額度、成功率、耗時、有效照片）</summary>
      <table class="tbl small">
        <thead><tr><th>引擎</th><th>啟用</th><th>今日／本月請求</th><th>成功率</th><th>平均耗時</th><th>每次有效照片</th><th>平均長邊</th><th>免費額度</th></tr></thead>
        <tbody>
          <tr v-for="e in engineList" :key="e.key">
            <td>{{ e.name }}<div v-if="e.last_error" class="warn tiny">{{ e.last_error }}</div></td>
            <td><label class="switch"><input type="checkbox" :checked="e.enabled" @change="toggle(e)" /><span /></label></td>
            <td>{{ e.today_calls }} / {{ e.month_calls }}</td>
            <td>{{ e.success_rate ?? '—' }}<span v-if="e.success_rate !== null">%</span></td>
            <td>{{ e.avg_ms ? (e.avg_ms / 1000).toFixed(1) + ' 秒' : '—' }}</td>
            <td>{{ e.valid_per_call ?? '—' }}</td>
            <td>{{ e.avg_long_edge ? e.avg_long_edge + 'px' : '—' }}</td>
            <td class="tiny">{{ e.free_quota || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </details>

    <details class="panel api">
      <summary class="serif">Brave API 管理中心 <span class="badge" :class="st.enabled && st.key_set && st.key_status !== 'invalid' ? 'ok' : 'warn'">{{ braveText }}</span></summary>
      <div v-if="!st.key_set" class="warn small">尚未設定金鑰：請到「設定 → 搜尋服務」貼上 Brave Search API Key 並儲存（金鑰只存在雲端，網頁無法讀回）。</div>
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
        <button class="btn small" :disabled="testing || !st.key_set" @click="test('brave')">連線測試（10 筆）</button>
        <button class="btn small" :class="st.enabled ? 'danger' : 'primary'" @click="setCfg({ enabled: !st.enabled })">{{ st.enabled ? '停用 Brave' : '啟用 Brave' }}</button>
      </div>
      <div v-if="testMsg" class="notice small">{{ testMsg }}</div>
      <details v-if="errs.length" class="small">
        <summary>API 錯誤紀錄（{{ errs.length }}）</summary>
        <div v-for="e in errs" :key="e.id" class="err"><span class="muted">{{ tpe(e.at) }} · {{ e.status || '—' }}</span> {{ e.message }}</div>
      </details>
    </details>

    </div>

    <div v-if="currentResearch" class="notice small gallery-chrome" data-photo-controls>
      <span role="status">{{ currentResearch.subject.name }} · {{ currentResearch.queue.status.value }} · 人物網頁 API {{ currentResearch.queue.calls.value }} 次</span>
      <button v-if="currentResearch.queue.running.value" class="chip" @click="currentResearch.queue.pause()">停止人物查詢</button>
    </div>
    <div v-show="tab === 'results'" id="search-results-panel" role="tabpanel" aria-labelledby="search-results-tab">
    <p v-if="!resultCount && !busy && !cols && !rel" class="muted small">目前沒有照片。可開始搜尋或開啟歷史結果。</p>
    <div v-if="historyId && res" class="notice small gallery-chrome">已開啟 {{ fmtTime(historyAt) }} 的歷史照片，未發送搜尋請求。</div>
    <p v-if="res?.personSearch?.targetPersonName" class="small gallery-chrome">
      搜尋人物 {{ res.personSearch.targetPersonName }}
      <RouterLink v-if="res.personSearch.targetPersonId" :to="{name:'person',params:{id:res.personSearch.targetPersonId}}" class="gold">人物檔案 ↗</RouterLink>
    </p>
    <div v-if="res" class="panel small stat gallery-chrome">
      <div>搜尋碼 <b class="gold">{{ res.seed }}</b> <button class="link tiny" @click="seedInput = res.seed">重用</button> · 時間範圍：最近 {{ t.years_used || '不限' }}{{ t.years_used ? ' 年' : '' }}</div>
      <div>{{ res.mode_label }}：API 請求 <b>{{ t.api_calls }}</b>/{{ t.max_calls }} 次 · 候選 {{ t.candidates }} · 去重後 {{ t.deduped }} · 顯示 <b>{{ t.shown }}</b> 張 · 耗時 {{ (t.elapsed_ms / 1000).toFixed(1) }} 秒</div>
      <div class="muted">長邊 ≥1080：{{ t.hires_1080 }} · ≥2048：{{ t.hires_2048 }} · ≥3840：{{ t.hires_3840 }} · 解析度待確認 {{ t.size_unknown }} · 站內大圖 {{ t.inline }} · 僅原站 {{ t.link_only }}<span v-if="t.filtered_by_size"> · 因畫質篩選隱藏 {{ t.filtered_by_size }}</span><span v-if="t.hidden_old"> · 超出時間範圍 {{ t.hidden_old }}</span><span v-if="t.hidden_seen"> · 已看過 {{ t.hidden_seen }}</span><span v-if="t.hidden_art"> · 動漫／cosplay {{ t.hidden_art }}</span><span v-if="t.hidden_nsfw || t.hidden_minor_hint"> · 已排除：裸露 {{ t.hidden_nsfw }}、未成年線索 {{ t.hidden_minor_hint }}</span><span v-if="t.brave_cost_usd_est"> · Brave 估計 ${{ t.brave_cost_usd_est }}</span></div>
      <div class="pe">
        <span v-for="(s, k) in res.per_engine" :key="k" class="pill" :class="s.status">{{ s.name || k }}：{{ statusText(s) }}</span>
      </div>
      <div v-for="h in engineHints" :key="h" class="muted hint">{{ h }}</div>
      <div v-if="res.errors?.length" class="warn">{{ res.errors.map((e: any) => e.message).join('；') }}</div>
    </div>

    <section v-if="cols || colBusy" class="panel" data-photo-controls>
      <div class="row relhead"><b class="serif">Unsplash 公開收藏集</b><span class="muted small">{{ colBusy ? '搜尋中…' : `「${colQ}」${cols?.length || 0} 個` }}</span><span class="spacer" /><button class="btn small" @click="cols = null">收起</button></div>
      <div v-if="colErr" class="warn small">{{ colErr }}</div>
      <div class="albums">
        <button v-for="c in cols || []" :key="c.id" class="alb" @click="openCollection(c)">
          <img v-if="c.cover" :src="c.cover" alt="" loading="lazy" class="acover" />
          <span class="ak">收藏集 · {{ c.total_photos }} 張</span>
          <span class="at">{{ c.title }}</span>
          <span class="muted tiny">{{ c.owner }}</span>
        </button>
      </div>
    </section>

    <div v-if="res?.items?.length" class="groups gallery-chrome">
      <div class="seg">
        <button v-for="g in GROUPS" :key="g.k" :class="{ on: groupBy === g.k }" @click="groupBy = g.k; group = ''">{{ g.n }}</button>
      </div>
      <div v-if="groupBy !== 'all'" class="chips">
        <button v-for="g in groupList" :key="g.key" class="chip" :class="{ on: group === g.key }" @click="group = group === g.key ? '' : g.key">{{ g.title }} <span class="muted">{{ g.n }}</span></button>
      </div>
      <div v-if="group" class="row book">
        <span class="small">系統自動整理的虛擬寫真集・非官方出版品 · {{ shown.length }} 張</span>
        <button class="btn small primary" @click="open(0)">全螢幕瀏覽</button>
      </div>
    </div>

    <section v-if="rel || relBusy" class="panel relsec">
      <div class="row relhead gallery-chrome">
        <b class="serif">相關圖片推薦</b>
        <span class="muted small">{{ relBusy ? `搜尋「${relQ}」中…` : `與「${relQ}」相關・${rel?.items?.length || 0} 張` }}</span>
        <span class="spacer" />
        <button class="btn small" @click="rel = null">收起</button>
      </div>
      <div v-if="relErr" class="warn small">{{ relErr }}</div>
      <form class="row relform gallery-chrome" @submit.prevent="relatedSearch(relEdit)">
        <input ref="relInput" v-model="relEdit" class="input" enterkeyhint="search" placeholder="修改相關圖片的關鍵字後按搜尋" />
        <button v-if="relEdit" type="button" class="btn small" @click="relEdit = ''; relInput?.focus()">清除</button>
        <button class="btn small primary" :disabled="relBusy || !relEdit.trim()">搜尋</button>
      </form>
      <div v-if="relKeys.length" class="chips gallery-chrome">
        <button v-for="k in relKeys" :key="k" class="chip" :class="{ on: relEdit === k }" :disabled="relBusy" @click="pickRelKey(k)">{{ k }}</button>
      </div>
      <div class="muted tiny">點提示詞會放進上方輸入框，可直接增刪文字後再搜尋。</div>
      <div v-if="rel?.items?.length" class="masonry" data-photo-wall>
        <button v-for="(p, i) in rel.items" :key="p.id" class="tile" @click="openList(rel.items, i, `相關：${relQ}`)">
          <img :src="p.thumb_url" :width="p.width || undefined" :height="p.height || undefined" loading="lazy" decoding="async" referrerpolicy="no-referrer" :alt="p.title" @error="($event.target as HTMLImageElement).closest('button')!.style.display = 'none'" />
          <span class="res">{{ p.size_known ? resLabel(p) : '待確認' }}</span>
        </button>
      </div>
    </section>

    <div class="masonry" data-photo-wall>
      <button v-for="(p, i) in shown" :key="p.id" class="tile" @click="open(i)">
        <img :src="p.thumb_url" :width="p.width || undefined" :height="p.height || undefined" loading="lazy" decoding="async" referrerpolicy="no-referrer" :alt="p.title" @error="($event.target as HTMLImageElement).closest('button')!.style.display = 'none'" />
        <span class="badge" :class="hasSr(p) ? 'sr' : p.display ? 'a' : 'c'">{{ hasSr(p) ? 'AI 超高清' : p.display ? '站內大圖' : p.source_kind === 'social' ? '社群原站' : '原站' }}</span>
        <span class="res">{{ p.size_known ? resLabel(p) : '待確認' }}<template v-if="p.date"> · {{ p.date.slice(0, 4) }}</template></span>
        <span class="src">{{ engineName(p.engine) }}<template v-if="p.engines.length > 1"> +{{ p.engines.length - 1 }}</template></span>
      </button>
    </div>

    </div>

    <ImmersiveViewer v-if="viewerOpen" :photos="viewerList" :start="viewerStart" :title="viewerTitle" :actions="[{ key: 'related', label: '相關圖片' }]"
      @action="onViewerAction" @close="viewerOpen = false" />
  </div>
</template>

<script setup lang="ts">
import { imageSearchMode } from '../photo-browsing/modes'
import { requestPhotoFullscreen } from '../photo-browsing/fullscreen'
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import ImmersiveViewer from '../components/ImmersiveViewer.vue'
import { hasSr } from '../srstore'
import { saveSearch, listSearches, getSearch, deleteSearch, clearSearches, type HistoryMeta } from '../searchHistory'
import { photoSearchContext, resolveTarget, searchContext, searchResearch, startSearchResearch, stopSearchResearch } from '../image-analysis/person-search-context'
import { freeCall, searchEngine } from '../api'
import { useApp } from '../stores/app'

defineOptions({ name: 'Brave' })
const app = useApp()
const route = useRoute()
const MODES: Record<string, string> = { brave: '全網搜尋（Brave／Google）', union: '聯合搜尋（推薦）', free: '免費圖庫', hq: '高畫質搜尋' }
const FREE_ENGINES = ['unsplash', 'pixabay', 'openverse', 'commons', 'internet_archive']
const MODE_ENGINES: Record<string, string[]> = { free: FREE_ENGINES, union: [...FREE_ENGINES, 'google_images', 'brave_images'], hq: [...FREE_ENGINES, 'google_images', 'brave_images'], brave: ['brave_images', 'google_images'] }
const MODE_HINT: Record<string, string> = {
  free: '只用免費圖庫（Unsplash、Pixabay、Openverse、Commons、Archive），不消耗 Brave 額度。Unsplash／Pixabay 需先在 API 設定中心填入金鑰。',
  union: '免費圖庫＋Google 圖片（Serper／SerpApi，每次 1 次請求）一起搜尋，數量不足時才由 Brave 補充（下方「最多 API 請求」為 Brave 補充上限，建議 1～2 次）。高畫質優先、依來源輪流排列、自動去重。',
  hq: '只保留長邊 2048px 以上的照片；免費圖庫優先，不足再由 Brave 補充。',
  brave: '搜整個網路：Brave（1 次最多 200 張）與 Google 圖片（Serper／SerpApi）；Brave 停用或當日額度用完時自動改用 Google 圖片。',
}
const GROUPS = [{ k: 'all', n: '全部' }, { k: 'theme', n: '依主題' }, { k: 'brand', n: '依品牌' }, { k: 'album', n: '依來源相簿' }] as const
const THEME_ZH: Record<string, string> = { bikini: '比基尼', swimsuit: '泳裝', lingerie: '內衣', beach: '海灘', gravure: '日系寫真', cheerleader: '啦啦隊', race_queen: '賽車模特兒',
  magazine: '雜誌', fashion: '時尚', fitness: '運動', classical: '古典服裝', travel: '度假', studio: '棚拍', promo: '宣傳照', art: '藝術' }
const ENGINE_ZH: Record<string, string> = { google_images: 'Google', unsplash: 'Unsplash', pixabay: 'Pixabay', commons: 'Commons', openverse: 'Openverse', internet_archive: 'Archive', brave_images: 'Brave' }

const st = ref<any>({})
const errs = ref<any[]>([])
const themes = ref<Record<string, string>>({})
const regions = ref<Record<string, any>>({})
const engineList = ref<any[]>([])
const mode = ref(MODES[localStorage.getItem('wp-ms-mode2') || ''] ? localStorage.getItem('wp-ms-mode2')! : 'union')
const orientation = ref(LS0('orient', ''))
watch(orientation, (v) => localStorage.setItem('wp-ms-orient', v))
const pick = ref<string[]>([])
function LS0(k: string, d: string) { return localStorage.getItem('wp-ms-' + k) ?? d }
const LS = (k: string, d: string) => localStorage.getItem('wp-ms-' + k) ?? d
const LANGUAGES: Record<string, string> = { 'zh-hant': '繁體中文', 'zh-hans': '簡體中文', en: '英文', ja: '日文', ko: '韓文', th: '泰文', fr: '法文', de: '德文', es: '西班牙文', pt: '葡萄牙文' }
const REGION_NAMES: Record<string, string> = { global: '全球', tw: '台灣', jp: '日本', kr: '韓國', hk: '香港', th: '泰國' }
const REGION_LANG: Record<string, string> = { tw: 'zh-hant', hk: 'zh-hant', jp: 'ja', kr: 'ko', th: 'th', fr: 'fr', de: 'de', es: 'es', mx: 'es', br: 'pt' }
const DRAFT = 'wp-ms-draft-v2'
let savedDraft: { keyword?: string; submitted?: string | null; theme?: string; append?: boolean; region?: string; language?: string } = {}
try { savedDraft = JSON.parse(localStorage.getItem(DRAFT) || '{}') || {} } catch { /* 使用預設值 */ }
const routeKeyword = typeof route.query.q === 'string' ? route.query.q : undefined
const sameDraft = routeKeyword === undefined || routeKeyword === savedDraft.keyword
const keywordInput = ref<HTMLInputElement | null>(null)
const custom = ref(routeKeyword ?? savedDraft.keyword ?? localStorage.getItem('wp-ms-kw') ?? '')
const submitted = ref<string | null>(sameDraft ? savedDraft.submitted ?? null : null)
const theme = ref(sameDraft ? savedDraft.theme || 'custom' : 'custom')
const withTheme = ref(sameDraft && !!savedDraft.append)
const region = ref(sameDraft ? savedDraft.region || 'auto' : 'auto')
const language = ref(sameDraft ? savedDraft.language || 'auto' : 'auto')
function keywordEdited() {
  if (submitted.value === null || submitted.value === custom.value.trim()) return
  submitted.value = null
  theme.value = 'custom'
  withTheme.value = false
  region.value = 'auto'
  language.value = 'auto'
}
function setKeyword(value: string) {
  custom.value = value
  keywordEdited()
}
watch([custom, submitted, theme, withTheme, region, language], () => localStorage.setItem(DRAFT, JSON.stringify({
  keyword: custom.value, submitted: submitted.value, theme: theme.value, append: withTheme.value, region: region.value, language: language.value,
})))
const history = ref<string[]>(JSON.parse(localStorage.getItem('wp-ms-hist') || '[]'))
function clearHistory() { history.value = []; localStorage.removeItem('wp-ms-hist') }
const finalQ = computed(() => {
  const keyword = custom.value.trim()
  const topic = theme.value === 'custom' ? '' : themes.value[theme.value] || ''
  return (keyword && (!withTheme.value || keyword.includes(topic)) ? keyword : [keyword, topic].filter(Boolean).join(' ')).slice(0, 200)
})
function recommend(keyword: string) {
  if (/台灣|臺灣|台湾|Taiwan/i.test(keyword)) return { region: 'tw', lang: 'zh-hant' }
  if (/香港|Hong Kong/i.test(keyword)) return { region: 'hk', lang: 'zh-hant' }
  if (/[ぁ-ゟァ-ヿ]|日本|Japan/i.test(keyword)) return { region: 'jp', lang: 'ja' }
  if (/[가-힣]|韓國|韩国|Korea/i.test(keyword)) return { region: 'kr', lang: 'ko' }
  if (/[ก-๛]|泰國|泰国|Thailand/i.test(keyword)) return { region: 'th', lang: 'th' }
  if (/[㐀-鿿]/.test(keyword)) return { region: 'global', lang: /台湾|写真|摄影|时尚|队/.test(keyword) && !/寫|攝|臺|灣|隊/.test(keyword) ? 'zh-hans' : 'zh-hant' }
  return { region: 'global', lang: 'en' }
}
function locale(keyword: string) {
  const preferred = recommend(keyword)
  return {
    region: region.value === 'auto' ? preferred.region : region.value,
    lang: language.value !== 'auto' ? language.value : region.value === 'auto' || region.value === 'global' ? preferred.lang : REGION_LANG[region.value] || 'en',
  }
}
const effectiveLocale = computed(() => locale(custom.value.trim()))
const regionLabel = computed(() => regions.value[effectiveLocale.value.region]?.label || REGION_NAMES[effectiveLocale.value.region] || effectiveLocale.value.region)
const languageLabel = computed(() => LANGUAGES[effectiveLocale.value.lang])
const HINTS: Record<string, string[]> = {
  ja: ['撮影', '写真集', '公式'],
  ko: ['화보', '촬영', '공식'],
  'zh-hant': ['寫真', '形象照', '攝影', '官方', '活動'],
  'zh-hans': ['写真', '摄影', '官方'],
  en: ['photoshoot', 'lookbook', 'campaign', 'editorial', 'official'],
}
const hints = computed(() => [...(HINTS[effectiveLocale.value.lang] || []), String(new Date().getFullYear())])
function addWord(word: string) {
  const keyword = custom.value.trim()
  if (!keyword.split(/\s+/).includes(word)) setKeyword([keyword, word].filter(Boolean).join(' '))
}
const target = ref(Number(LS('target', '200')))
const maxCalls = ref(20)
const minEdge = ref(Number(LS('minedge', '0')))
const recentYears = ref(Number(LS('years', '5')))
watch(recentYears, (value) => localStorage.setItem('wp-ms-years', String(value)))
const seedInput = ref('')
const excludeSeen = ref(localStorage.getItem('wp-ms-seen') !== '0')
watch(excludeSeen, (v) => localStorage.setItem('wp-ms-seen', v ? '1' : '0'))
const busy = ref(false)
const stopping = ref(false)
const runCount = ref(0)
const tab = ref<'form' | 'results'>('form')
const positions = { form: 0, results: 0 }
const resultCount = computed(() => res.value?.items?.length || 0)
let active = true
watch([tab, busy, () => route.name], () => {
  if (active && route.name === 'brave') imageSearchMode.value = tab.value === 'results' ? 'SEARCH_RESULTS' : busy.value ? 'SEARCH_RUNNING' : 'SEARCH_FORM'
}, { immediate: true })
async function selectTab(next: 'form' | 'results', reset = false) {
  if (tab.value === next && !reset) return
  if (active && route.name === 'brave') positions[tab.value] = window.scrollY
  if (reset) positions[next] = 0
  tab.value = next
  await nextTick()
  if (active && route.name === 'brave' && tab.value === next) window.scrollTo({ top: positions[next], behavior: 'instant' })
  saveState()
}
let lastRouteKeyword = routeKeyword
watch(() => route.query.q, (value) => {
  if (route.name !== 'brave' || typeof value !== 'string' || value === lastRouteKeyword) return
  lastRouteKeyword = value
  setKeyword(value)
  void selectTab('form', true)
})
const elapsed = ref(0)
const testing = ref(false)
const testMsg = ref('')
const err = ref('')
const res = ref<any>(null)
const capM = ref(500)
const capD = ref(100)
const statsOpen = ref(false)
const groupBy = ref<'all' | 'theme' | 'brand' | 'album'>('all')
const group = ref('')
const viewerOpen = ref(false)
const viewerStart = ref(0)

const t = computed(() => res.value?.totals || {})
const modeHint = computed(() => MODE_HINT[mode.value])
const braveText = computed(() => !st.value.key_set ? '未設定金鑰' : !st.value.enabled ? '已停用' : st.value.key_status === 'invalid' ? '金鑰無效' : st.value.key_status === 'valid' ? '可用' : '尚未測試')
const edge = (p: any) => Math.max(p.width || 0, p.height || 0)
const resLabel = (p: any) => { const e = edge(p); return e >= 3840 ? '4K' : e >= 2048 ? '2K' : e >= 1080 ? '1080+' : `${e}px` }
const engineName = (k: string) => ENGINE_ZH[k] || k
const googleUrl = computed(() => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent((finalQ.value || themes.value[theme.value] || '泳裝') + ' -cosplay -動漫 -anime')}`)
const tagWord = computed(() => (custom.value.trim() || themes.value[theme.value] || 'swimwear').replace(/\s+/g, ''))
const fbWord = computed(() => (custom.value.trim() || themes.value[theme.value] || 'swimwear').trim().slice(0, 80))
const tpe = (iso: string) => iso ? new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
// 成功但 0 張時說明原因（例如 Brave 安全搜尋過濾內衣類關鍵字）；Google 續頁時標示頁數
const engineHints = computed(() => Object.values(res.value?.per_engine || {}).flatMap((s: any) =>
  s?.hint ? [`${s.name}：${s.hint}`] : s?.pages > 1 ? [`${s.name}：結果偏少，已多取到第 ${s.pages} 頁（每頁 1 點）`] : []))
function statusText(s: any) {
  if (s.status === 'not_configured') return '未設定金鑰'
  if (s.status === 'not_used') return '未使用'
  if (s.status === 'off_by_user') return '已關閉'
  if (s.status === 'disabled') return '已停用'
  const base = `${s.calls} 次 · 有效 ${s.valid} 張${s.hires ? `（≥2048：${s.hires}）` : ''} · ${(s.ms / 1000).toFixed(1)} 秒`
  return s.status === 'failed' ? `失敗（${base}）` : base
}
const keyOf = (p: any, by: string) => by === 'theme' ? (p.themes[0] || '') : by === 'brand' ? p.brand : p.album_key
const titleOf = (p: any, by: string) => by === 'theme' ? (THEME_ZH[p.themes[0]] || p.themes[0]) : by === 'brand' ? p.brand : p.album_title
const groupList = computed(() => {
  const m = new Map<string, { key: string; title: string; n: number }>()
  for (const p of res.value?.items || []) {
    const keys = groupBy.value === 'theme' ? p.themes : [keyOf(p, groupBy.value)]
    for (const k of keys) {
      if (!k) continue
      const g = m.get(k) || { key: k, title: groupBy.value === 'theme' ? (THEME_ZH[k] || k) : titleOf(p, groupBy.value) || k, n: 0 }
      g.n++; m.set(k, g)
    }
  }
  return [...m.values()].filter((g) => g.n >= (groupBy.value === 'album' ? 3 : 1)).sort((a, b) => b.n - a.n).slice(0, 40)
})
const groupTitle = computed(() => groupList.value.find((g) => g.key === group.value)?.title || '')
const shown = computed(() => {
  let list = res.value?.items || []
  if (group.value) list = list.filter((p: any) => groupBy.value === 'theme' ? p.themes.includes(group.value) : keyOf(p, groupBy.value) === group.value)
  return list
})

function setMode(m: string) {
  mode.value = m; localStorage.setItem('wp-ms-mode2', m)
  const usable = (k: string) => !!engineList.value.find((e) => e.key === k && e.ready && e.enabled)
  let saved: string[] | null = null
  try { saved = JSON.parse(localStorage.getItem('wp-ms-pick:' + m) || 'null') } catch { saved = null }
  const fromSaved = (saved || []).filter(usable)
  pick.value = fromSaved.length ? fromSaved : MODE_ENGINES[m].filter(usable)
  // 新增的 Google 圖片來源：第一次可用時自動勾選（之後依使用者選擇記住）
  if ((m === 'union' || m === 'hq' || m === 'brave') && usable('google_images') && !pick.value.includes('google_images') && !localStorage.getItem('wp-ms-gseen:' + m)) {
    pick.value = [...pick.value, 'google_images']; localStorage.setItem('wp-ms-gseen:' + m, '1')
  }
  if (m === 'hq' && minEdge.value < 2048) minEdge.value = 2048
  maxCalls.value = Number(localStorage.getItem('wp-ms-max:' + m) || (m === 'brave' ? 20 : 1))
}
watch(maxCalls, (v) => localStorage.setItem('wp-ms-max:' + mode.value, String(v)))
// 勾選與篩選全部記在這台裝置上，下次打開不用重新勾
watch(target, (v) => localStorage.setItem('wp-ms-target', String(v)))
watch(minEdge, (v) => localStorage.setItem('wp-ms-minedge', String(v)))
watch(pick, (v) => { if (engineList.value.length) localStorage.setItem('wp-ms-pick:' + mode.value, JSON.stringify(v)) }, { deep: true })

async function load(preserveSelection = false) {
  const [b, s] = await Promise.all([searchEngine('brave_status'), searchEngine('engine_stats')])
  st.value = b.usage; errs.value = b.errors; themes.value = b.themes; regions.value = b.regions
  capM.value = b.usage.monthly_cap; capD.value = b.usage.daily_cap
  try { engineList.value = (await freeCall('engines')).engines.filter((e: any) => !e.reserved) }
  catch { engineList.value = s.engines.filter((e: any) => !['searxng', 'flickr'].includes(e.key)) }
  if (s.prefs && localStorage.getItem('wp-ms-years') === null) recentYears.value = s.prefs.recent_years
  if (!preserveSelection) setMode(mode.value)
}
// 近期優先：存到雲端，所有搜尋（含來源自動更新）共用
async function clearSeen() {
  if (!confirm('清除「看過的照片」紀錄？之後搜尋可能再出現看過的照片。')) return
  const r = await searchEngine('clear_seen'); app.toast(`已清除 ${r.cleared} 筆看過紀錄`)
}
async function setCfg(p: any) { const r = await searchEngine('brave_config', p); st.value = r.usage; app.toast('已更新'); load() }
async function toggle(e: any) { await searchEngine('engine_toggle', { key: e.key, enabled: !e.enabled }); await load(); setMode(mode.value) }
async function test(k: 'brave') {
  testing.value = true; testMsg.value = '測試中…'
  try {
    const r = await searchEngine(k === 'brave' ? 'brave_test' : 'flickr_test')
    testMsg.value = r.ok ? (k === 'brave' ? `Brave 連線成功：${r.results} 筆，耗時 ${(r.ms / 1000).toFixed(1)} 秒，金鑰有效。` : `Flickr 連線成功：${r.results} 筆（高解析 ${r.large}、創用 CC ${r.cc}）。`) : `測試失敗：${r.error}`
  } catch (e: any) { testMsg.value = '測試失敗：' + e.message } finally { testing.value = false; load() }
}
// ── 搜尋紀錄 ──
const searchLog = ref<HistoryMeta[]>([])
const historyId = ref(0)
const resultHistoryId = ref(0)
const historyAt = ref(0)
const histOpen = ref(false)
const historyPanel = ref<HTMLDetailsElement | null>(null)
const fmtTime = (t: number) => new Date(t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const requestOptions = computed(() => ({
  mode: mode.value,
  theme: custom.value.trim() && !withTheme.value ? 'custom' : theme.value,
  q: finalQ.value,
  ...effectiveLocale.value,
  target: target.value,
  max_calls: maxCalls.value,
  min_edge: mode.value === 'hq' ? Math.max(2048, minEdge.value) : minEdge.value,
  orientation: orientation.value,
  recent_years: recentYears.value,
  exclude_seen: excludeSeen.value,
  engines: [...pick.value].sort(),
}))
const signature = (options: typeof requestOptions.value) => JSON.stringify(options)
const sameHit = computed(() => finalQ.value && searchLog.value.find((h) => h.criteria === signature(requestOptions.value)))
async function refreshHistory() { searchLog.value = await listSearches() }
function showHistory() {
  histOpen.value = true
  historyPanel.value?.scrollIntoView({ block: 'start' })
}
function savedCount(h: HistoryMeta) {
  return resultHistoryId.value === h.id ? resultCount.value : h.savedCount ?? h.count
}
async function openHistory(id: number) {
  if (busy.value) return
  const h = await getSearch(id)
  if (!h || busy.value) return
  const newResult = resultHistoryId.value !== id
  if (newResult) { res.value = h.res; group.value = ''; groupBy.value = 'all' }
  else if (!res.value?.personSearch && h.personSearch) {
    const context = h.personSearch
    res.value = {...res.value,personSearch:context,items:(res.value?.items || h.res.items).map((item:any)=>({...item,personSearch:photoSearchContext(item,context)}))}
  }
  resultHistoryId.value = id
  err.value = ''
  historyId.value = id
  historyAt.value = h.at
  await selectTab('results', newResult)
}
async function continueHistory(id: number) {
  if (busy.value) return
  const h = await getSearch(id)
  if (h?.criteria !== signature(requestOptions.value)) return
  await search(undefined, resultHistoryId.value === id ? res.value : h.res)
}
async function removeHistory(id: number) { await deleteSearch(id); if (historyId.value === id) historyId.value = 0; await refreshHistory() }
async function clearSearchLog() { if (!confirm('清除全部搜尋紀錄？（只刪除這支裝置上的紀錄）')) return; await clearSearches(); historyId.value = 0; await refreshHistory() }
refreshHistory()
const googleReady = computed(() => !!engineList.value.find((e: any) => e.key === 'google_images' && e.ready && e.enabled))
const activePersonSession = ref('')
const currentResearch = computed(() => searchResearch(busy.value ? activePersonSession.value : (res.value?.personSearch?.searchSessionId || activePersonSession.value)))
function stopCurrentSearch() {
  stopping.value = true
  stopSearchResearch(activePersonSession.value)
}
async function search(only?: string[], previous?: any) {
  const options = { ...requestOptions.value, engines: only || requestOptions.value.engines }
  if (busy.value || !options.q) return
  if (!options.engines.length) { app.toast('請至少勾選一個可用的搜尋引擎'); return }
  keywordInput.value?.blur()
  const criteria = signature(options)
  const seed = seedInput.value.trim()
  submitted.value = custom.value.trim()
  history.value = [custom.value.trim() || options.q, ...history.value.filter((keyword) => keyword !== (custom.value.trim() || options.q))].slice(0, 8)
  localStorage.setItem('wp-ms-hist', JSON.stringify(history.value))
  busy.value = true
  const google = options.engines.includes('google_images')
  const brave = options.engines.includes('brave_images')
  const provider = google && !brave ? 'google' : brave && !google ? 'brave' : 'dual'
  const initial = previous?.personSearch || searchContext(crypto.randomUUID(),custom.value.trim() || options.q,provider)
  activePersonSession.value = initial.searchSessionId
  stopping.value = false
  err.value = ''
  elapsed.value = 0
  runCount.value = 0
  const clock = window.setInterval(() => elapsed.value++, 1000)
  const started = performance.now()
  const nextPages: Record<string, number> = { ...previous?.next_pages }
  let target = initial
  const all = [...(previous?.items || [])]
  const photoKey = (p: any) => String(p.image_url || p.thumb_url || p.id).replace(/^https?:\/\//i, '').replace(/[?#].*$/, '')
  const seen = new Set(all.map(photoKey))
  let result = previous
  let requested = 0
  let failure = ''
  function accept(batch: any) {
    if (!result) result = { ...batch, totals: {}, items: [], per_engine: {}, errors: [] }
    requested += Number(batch.totals?.api_calls || 0)
    for (const item of batch.items || []) {
      if (!item.thumb_url || seen.has(photoKey(item))) continue
      if (runCount.value >= options.target) break
      seen.add(photoKey(item))
      all.push({...item,personSearch:photoSearchContext(item,target)})
      runCount.value++
    }
    const perEngine = { ...result.per_engine }
    for (const [key, stat] of Object.entries(batch.per_engine || {}) as [string, any][]) {
      if (!['off_by_user', 'not_used'].includes(stat.status) || !perEngine[key]) perEngine[key] = stat
    }
    const totals = { ...batch.totals, api_calls: requested, max_calls: requested, elapsed_ms: Math.round(performance.now() - started), shown: all.length }
    for (const field of ['candidates', 'deduped', 'filtered_by_size', 'hidden_old', 'hidden_seen', 'hidden_art', 'hidden_nsfw', 'hidden_minor_hint', 'brave_cost_usd_est'] as const)
      if (result !== previous) totals[field] = Number(result.totals?.[field] || 0) + Number(batch.totals?.[field] || 0)
    for (const size of [1080, 2048, 3840]) totals['hires_' + size] = all.filter((item) => edge(item) >= size).length
    totals.size_unknown = all.filter((item) => !item.size_known).length
    totals.inline = all.filter((item) => item.display).length
    totals.link_only = all.length - totals.inline
    result = { ...batch, seed, personSearch:target, per_engine: perEngine, items: [...all], totals, errors: [...(result === previous ? [] : result.errors || []), ...(batch.errors || [])] }
  }
  try {
    target = await resolveTarget(initial).catch(()=>initial)
    if (!stopping.value) void startSearchResearch(target,options.lang,all)
    const free = options.engines.filter((key) => FREE_ENGINES.includes(key))
    const stages = [free, options.engines.filter((key) => key === 'google_images'), options.engines.filter((key) => key === 'brave_images' && options.mode !== 'free')].filter((keys) => keys.length)
    const seedForRun = seed || crypto.randomUUID().slice(0, 8)
    for (const engines of stages) {
      if (stopping.value || runCount.value >= options.target) break
      try {
        const stage = engines.length === 1 && !FREE_ENGINES.includes(engines[0]) ? engines[0] : 'stock'
        const page = nextPages[stage] || (previous ? 2 : 1)
        if ((stage === 'google_images' && page > 5) || (stage === 'stock' && page > 10)) continue
        const payload = { ...options, engines, seed: seedForRun, target: options.target - runCount.value, page }
        const startCount = runCount.value
        const singleBrave = options.mode === 'brave' && engines.length === 1 && engines[0] === 'brave_images'
        const batch = singleBrave
          ? await searchEngine('multi_search', payload)
          : await freeCall('union', { ...payload, mode: options.mode === 'free' ? 'free' : 'union',
            brave_calls: engines.includes('brave_images') ? options.max_calls : 0 })
        const why = Object.values(batch.per_engine || {}).filter((x: any) => x.status === 'failed' && x.note).map((x: any) => `${x.name}：${x.note}`)
        if (why.length) failure = why.join('；')
        if (stopping.value) break
        nextPages[stage] = Number(batch.per_engine?.google_images?.pages || page) + 1
        accept(batch)
        void startSearchResearch(target,options.lang,all)
        if (runCount.value > startCount) {
          if (!startCount) {
            historyId.value = 0
            resultHistoryId.value = 0
            group.value = ''
            groupBy.value = 'all'
          }
          res.value = { ...result, seed: seedForRun, mode_label: only ? 'Google 圖片' : MODES[options.mode], next_pages: { ...nextPages } }
          if (!startCount) await selectTab('results', true)
        }
      } catch (e) { failure = (e as Error).message }
    }
    if (runCount.value) {
      res.value = { ...res.value, next_pages: { ...nextPages } }
      const id = await saveSearch({ label: options.q, mode: res.value.mode_label, engines: options.engines, criteria, res: res.value, personSearch:target })
      resultHistoryId.value = id || 0
      await refreshHistory()
      saveState()
    }
    if (stopping.value) {
      stopSearchResearch(target.searchSessionId)
      err.value = `已停止搜尋，保留 ${runCount.value} 張新照片。已送出的請求仍可能計入額度。`
    }
    else if (!runCount.value) err.value = failure || (previous ? '這次沒有取得更多照片。' : '沒有找到符合條件的照片，可調整關鍵字、引擎或畫質。')
    else if (failure) err.value = `部分來源未完成。已保留 ${runCount.value} 張照片。 ${failure}`
  } finally {
    clearInterval(clock)
    busy.value = false
    void load(true).catch(() => {})
  }
}
// Unsplash 公開收藏集：搜尋收藏集 → 點開載入收藏集照片（依官方網址直接顯示並標示攝影師）
const cols = ref<any[] | null>(null)
const colQ = ref('')
const colBusy = ref(false)
const colErr = ref('')
async function searchCollections() {
  colQ.value = finalQ.value || themes.value[theme.value] || 'fashion'
  colBusy.value = true; colErr.value = ''
  try { cols.value = (await freeCall('collections', { q: colQ.value })).collections; await selectTab('results') }
  catch (e: any) { colErr.value = e.message; cols.value = [] } finally { colBusy.value = false }
}
async function openCollection(c: any) {
  try {
    const d = await freeCall('collection_photos', { id: c.id })
    if (!d.items.length) { app.toast('這個收藏集沒有可顯示的照片'); return }
    openList(d.items, 0, `Unsplash 收藏集：${c.title}`)
  } catch (e: any) { app.toast(e.message, 'error') }
}
const viewerList = ref<any[]>([])
const viewerTitle = ref('')
function open(i: number) { openList(shown.value, i, group.value ? groupTitle.value : res.value?.mode_label || '') }
function openList(list: any[], i: number, title: string) { requestPhotoFullscreen(); viewerList.value = list; viewerTitle.value = title; viewerStart.value = i; viewerOpen.value = true }

// 相關圖片：以這張照片的標題（去掉網站名稱）再做 1 次 Brave 圖片搜尋，不額外抓取原站
const rel = ref<any>(null)
const relQ = ref('')
const relBusy = ref(false)
const relErr = ref('')
const relKeys = ref<string[]>([])
const relEdit = ref('')
const relInput = ref<HTMLInputElement | null>(null)
function pickRelKey(k: string) {
  relEdit.value = k
  nextTick(() => { const el = relInput.value; if (!el) return; el.focus(); el.setSelectionRange(k.length, k.length) })
}
function cleanTitle(tt: string) {
  return String(tt || '').replace(/<[^>]+>/g, '').split(/\s[|｜–—-]\s|｜|\|/)[0].replace(/[【】「」『』\[\]()（）!！?？]/g, ' ')
    .replace(/\b(jpg|jpeg|png|webp|image|photo|stock|download|free)\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
}
function keysFrom(p: any) {
  const ks = [cleanTitle(p.title), p.album_title, p.brand].map((x) => cleanTitle(String(x || ''))).filter((x) => x && x.length >= 2)
  const words = cleanTitle(p.title).split(' ').filter((w) => w.length >= 2).slice(0, 4)
  if (words.length >= 2) ks.push(words.slice(0, 2).join(' '))
  return [...new Set(ks)].slice(0, 5)
}
function onViewerAction(key: string, i: number) {
  if (key !== 'related') return
  const p = viewerList.value[i]
  if (!p) return
  relKeys.value = keysFrom(p)
  const q = relKeys.value[0]
  if (!q) { app.toast('這張照片沒有可用的標題，無法推薦相關圖片'); return }
  viewerOpen.value = false
  relatedSearch(q)
}
async function relatedSearch(q0: string) {
  const q = String(q0 || '').trim().slice(0, 200)
  if (!q) return
  relInput.value?.blur()
  relEdit.value = q
  if (!relKeys.value.includes(q)) relKeys.value = [q, ...relKeys.value].slice(0, 8)
  relQ.value = q; relBusy.value = true; relErr.value = ''
  setTimeout(() => document.querySelector('.relsec')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  try {
    // Brave 可用時用 Brave（1 次請求）；Brave 停用或額度用完時改用 Google 圖片（Serper／SerpApi，1 次請求）
    const braveOk = !!engineList.value.find((e: any) => e.key === 'brave_images' && e.ready && e.enabled)
    const googleOk = !!engineList.value.find((e: any) => e.key === 'google_images' && e.ready && e.enabled)
    let r: any = braveOk ? await searchEngine('multi_search', { mode: 'brave', theme: 'custom', q, ...locale(q), target: 100, max_calls: 1, min_edge: minEdge.value,
      engines: ['brave_images'], seed: '', exclude_seen: false }).catch(() => null) : null
    if ((!r || !r.items?.length) && googleOk) r = await freeCall('union', { mode: 'union', theme: 'custom', q, ...locale(q), target: 100, brave_calls: 0, min_edge: minEdge.value, engines: ['google_images'] })
    if (!r) throw new Error('目前沒有可用的全網搜尋來源（Brave 已停用或額度用完，且未設定 Google 圖片金鑰）')
    const seen = new Set((res.value?.items || []).map((x: any) => x.thumb_url))
    rel.value = { ...r, items: (r.items || []).filter((x: any) => !seen.has(x.thumb_url)) }
    if (!rel.value.items.length) relErr.value = '沒有找到相關圖片，可點下方其他關鍵字再試。'
  } catch (e: any) { relErr.value = e.message } finally { relBusy.value = false; void load(true).catch(() => {}) }
}
// 搜尋結果保存在這個瀏覽器分頁（關閉分頁才清除）：切到別頁、看完照片返回、網站自動更新重新整理後，都回到原本的結果與捲動位置
const SS = 'wp-brave-state'
function saveState() {
  try { sessionStorage.setItem(SS, JSON.stringify({ res: res.value, rel: rel.value, relQ: relQ.value, relKeys: relKeys.value, relEdit: relEdit.value,
    groupBy: groupBy.value, group: group.value, positions, historyId: historyId.value, historyAt: historyAt.value, resultHistoryId: resultHistoryId.value })) } catch { /* 空間不足時略過 */ }
}
try {
  const previous = JSON.parse(sessionStorage.getItem(SS) || 'null')
  if (previous) {
    res.value = previous.res
    rel.value = previous.rel
    relQ.value = previous.relQ || ''
    relKeys.value = previous.relKeys || []
    relEdit.value = previous.relEdit || previous.relQ || ''
    groupBy.value = previous.groupBy || 'all'
    group.value = previous.group || ''
    positions.form = previous.positions?.form || 0
    positions.results = previous.positions?.results ?? previous.y ?? 0
    historyId.value = previous.historyId || 0
    historyAt.value = previous.historyAt || 0
    resultHistoryId.value = previous.resultHistoryId || 0
  }
} catch { /* 使用空白結果 */ }
if (res.value && !res.value.personSearch && resultHistoryId.value) {
  const snapshot = res.value
  void getSearch(resultHistoryId.value).then(saved=>{
    if (res.value!==snapshot || !saved?.personSearch) return
    const context = saved.personSearch
    res.value = {...snapshot,personSearch:context,items:(snapshot.items || []).map((item:any)=>({...item,personSearch:photoSearchContext(item,context)}))}
  })
}
watch([res, rel, groupBy, group], saveState)
let scrollTimer = 0
function rememberScroll() {
  if (!active || route.name !== 'brave' || viewerOpen.value) return
  positions[tab.value] = window.scrollY
  clearTimeout(scrollTimer)
  scrollTimer = window.setTimeout(saveState, 150)
}
onActivated(() => {
  active = true
  imageSearchMode.value = tab.value === 'results' ? 'SEARCH_RESULTS' : busy.value ? 'SEARCH_RUNNING' : 'SEARCH_FORM'
})
onDeactivated(() => { saveState(); active = false })
onBeforeUnmount(() => {
  removeEventListener('scroll', rememberScroll)
  clearTimeout(scrollTimer)
  stopping.value = true
})
onMounted(() => {
  addEventListener('scroll', rememberScroll, { passive: true })
  load().catch((e) => { err.value = e.message })
})
</script>

<style scoped>
.msearch { padding-bottom: 100px; }
.small { font-size: 13px; } .tiny { font-size: 11px; }
.search-tab-bar { position: sticky; top: var(--top-height, 0px); z-index: 20; padding: 5px 0; background: var(--bg); }
.search-tabs { display: flex; }
.search-tabs button { flex: 1; min-width: 0; }
.search-actions, .history-actions { gap: 8px; flex-wrap: wrap; }
.form-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.form-filters label { min-width: 0; display: grid; gap: 4px; font-size: .85rem; }
.form-filters select { width: 100%; min-width: 0; }
.field, .kwbox, .chips { min-width: 0; }
.chips { max-width: 100%; }
.advanced { margin-top: 6px; }
.hist { scroll-margin-top: calc(var(--top-height, 0px) + 50px); }
.run-status { position: fixed; z-index: 45; left: 50%; transform: translateX(-50%); bottom: calc(70px + env(safe-area-inset-bottom)); width: max-content; max-width: calc(100% - 24px); display: flex; align-items: center; gap: 10px; padding: 6px 10px; background: var(--bg); border: 1px solid var(--line); border-radius: 14px; font-size: .8rem; }
:global(.gallery-hidden) .run-status { bottom: calc(30px + env(safe-area-inset-bottom)); }
form.panel, section.panel, details.panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; margin: 14px 0; }
.msearch { max-width: 100%; overflow-x: clip; }
.msearch > * { min-width: 0; }
.filters select, .filters .input { max-width: 100%; }
.kwbox { position: relative; }
.kwbox .input { width: 100%; padding-right: 40px; font-size: 15px; }
.clear { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 30px; height: 30px; border-radius: 50%; border: 0; background: #333; color: #ddd; font-size: 18px; line-height: 1; }
.hint { align-items: center; }
.chip.ghost { opacity: .6; }
.albums { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: 8px; }
.alb { display: grid; gap: 2px; padding: 10px 12px; border: 1px solid var(--line, #333); border-radius: 10px; color: inherit; text-decoration: none; }
.acover { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; }
button.alb { background: none; text-align: left; cursor: pointer; }
.alb:hover { border-color: var(--gold, #d4b46a); }
.ak { font-size: 11px; color: var(--gold, #d4b46a); } .at { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.relform { gap: 8px; margin: 8px 0; flex-wrap: nowrap; }
.relform .input { flex: 1; min-width: 0; }
.relhead { gap: 10px; align-items: center; flex-wrap: wrap; }
.spacer { flex: 1; }
summary { cursor: pointer; }
.grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
@media (min-width: 760px) { .grid { grid-template-columns: repeat(4, 1fr); } }
.grid > div { border: 1px solid var(--line, #333); border-radius: 10px; padding: 8px 10px; display: grid; }
.grid b { font-size: 20px; color: var(--gold, #d4b46a); } .grid span { font-size: 12px; color: #999; }
.caps, .filters { gap: 8px; flex-wrap: wrap; align-items: center; }
.num { width: 76px; } .seed { width: 120px; font-family: monospace; }
.link { background: none; border: 0; color: var(--gold, #d4b46a); padding: 0 4px; text-decoration: underline; }
.input.small { padding: 6px 8px; font-size: 13px; }
.chips { display: flex; gap: 6px; flex-wrap: nowrap; overflow-x: auto; }
.chip { white-space: nowrap; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--line, #333); background: transparent; color: inherit; }
.chip.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.seg { display: inline-flex; border: 1px solid var(--line, #333); border-radius: 999px; overflow-x: auto; max-width: 100%; }
.seg button { background: transparent; border: 0; color: inherit; padding: 7px 14px; white-space: nowrap; }
.seg button.on { background: var(--gold, #d4b46a); color: #111; }
.engines { display: flex; gap: 12px; flex-wrap: wrap; }
.check { display: inline-flex; gap: 6px; align-items: center; } .dim { opacity: .55; }
.notice { padding: 8px 12px; border: 1px solid var(--line, #333); border-radius: 10px; }
.warn { color: #e5a59b; }
.err { padding: 4px 0; border-bottom: 1px solid var(--line, #222); }
.stat { display: grid; gap: 6px; }
.pe { display: flex; gap: 6px; flex-wrap: wrap; }
.pill { font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--line, #333); }
.pill.used { border-color: #6a8f5a; } .pill.failed { border-color: #a55; color: #e5a59b; }
.groups { display: grid; gap: 8px; margin: 10px 0; }
.book { gap: 10px; align-items: center; justify-content: space-between; }
.masonry { columns: 2 160px; column-gap: 8px; }
@media (min-width: 900px) { .masonry { columns: 4 200px; } }
.tile { position: relative; display: block; width: 100%; margin: 0 0 8px; padding: 0; border: 0; background: #1a1a1d; border-radius: 10px; overflow: hidden; break-inside: avoid; cursor: zoom-in; }
.tile img { display: block; width: 100%; height: auto; }
.badge, .res, .src { position: absolute; font-size: 11px; padding: 2px 6px; border-radius: 6px; background: #000a; color: #eee; }
.badge { top: 6px; left: 6px; } .badge.sr { color: #9bd3e5; } .badge.a { color: #9be59b; } .badge.c { color: #e5c99b; }
.res { bottom: 6px; right: 6px; } .src { bottom: 6px; left: 6px; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tbl { width: 100%; border-collapse: collapse; display: block; overflow-x: auto; }
.tbl th, .tbl td { padding: 6px 8px; border-bottom: 1px solid var(--line, #222); text-align: left; white-space: nowrap; }
.switch { position: relative; display: inline-block; width: 36px; height: 20px; }
.switch input { opacity: 0; width: 0; height: 0; }
.switch span { position: absolute; inset: 0; background: #444; border-radius: 20px; transition: .2s; }
.switch span::before { content: ''; position: absolute; width: 16px; height: 16px; left: 2px; top: 2px; background: #ddd; border-radius: 50%; transition: .2s; }
.switch input:checked + span { background: var(--gold, #d4b46a); } .switch input:checked + span::before { transform: translateX(16px); }
.badge.ok { position: static; color: #9be59b; } .badge.warn { position: static; color: #e5a59b; }
.hist summary { cursor: pointer; padding: 4px 0; font-size: 16px; }
.hist-list { display: grid; gap: 6px; margin: 8px 0; max-height: 360px; overflow-y: auto; }
.hist-row { display: flex; align-items: center; gap: 6px; border: 1px solid rgba(212, 175, 55, .18); border-radius: 10px; padding: 4px; }
.hist-row.on { border-color: #e9c46a; }
.hist-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; background: none; border: 0; color: inherit; text-align: left; padding: 0; }
.hist-open img { width: 48px; height: 48px; object-fit: cover; border-radius: 8px; flex: none; background: #1a1a1d; }
.hist-txt { display: grid; min-width: 0; }
.hist-txt b, .hist-txt span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hist-row .x { background: none; border: 0; color: #999; font-size: 15px; padding: 6px 8px; }
.hist-hint .link { margin-left: 4px; }
</style>
