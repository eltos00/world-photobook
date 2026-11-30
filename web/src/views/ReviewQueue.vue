<template>
  <div class="page rq">
    <h1 class="serif">待審核照片</h1>
    <p class="muted small">系統不自行判定：不確定的照片都放在這裡，依原因分類。你判定時可勾選「以後同類自動套用」，之後同一活動、同一關鍵字或同類項目就會自動處理。</p>

    <div class="tabs">
      <button v-for="r in REASONS" :key="r.key" class="tab" :class="{ on: reason === r.key }" @click="setReason(r.key)">
        {{ r.label }} <b>{{ counts[r.key] || 0 }}</b>
      </button>
    </div>
    <div class="desc muted small">{{ cur.desc }}</div>
    <div class="cats">
      <span class="muted small">內容分類（系統初步整理，供你找規律）：</span>
      <button class="chip" :class="{ on: !cat }" @click="setCat('')">全部 {{ catTotal }}</button>
      <button v-for="c in CATS.filter((x) => cats[x.key])" :key="c.key" class="chip" :class="{ on: cat === c.key }" @click="setCat(c.key)">{{ c.label }} {{ cats[c.key] }}</button>
    </div>
    <div v-if="cat" class="catbar">
      <span class="small">目前檢視：<b>{{ catLabel(cat) }}</b>（{{ cats[cat] || 0 }} 張）。看完覺得這一類都一樣，可以整類處理：</span>
      <select v-if="reason === 'age_unconfirmed' && CAT_APPROVABLE.includes(cat)" v-model="catBasis" class="input small">
        <option value="">核准依據…</option>
        <option v-for="b in BASES" :key="b" :value="b">{{ b }}</option>
      </select>
      <label class="small"><input v-model="catRule" type="checkbox" /> 以後這一類自動套用</label>
      <button class="btn small primary" :disabled="busy || !canApproveCat" @click="decideCat('approve')">核准這一類</button>
      <button class="btn small danger" :disabled="busy" @click="decideCat('reject')">排除這一類</button>
      <span v-if="!canApproveCat" class="muted tiny">{{ catBlockMsg }}</span>
    </div>

    <div v-if="loading" class="muted">載入中…</div>
    <div v-else-if="!groups.length" class="muted empty">這一類目前沒有待審照片。</div>

    <div v-for="g in groups" :key="g.group_key" class="group">
      <div class="ghead" @click="toggle(g.group_key)">
        <div>
          <div class="gt">{{ g.title }}</div>
          <div class="muted small">{{ catLabel(g.category) }} · {{ g.count }} 張<span v-if="g.hint === 'professional_context'" class="hint"> · 系統建議：看起來是品牌大秀／伸展台等專業活動</span></div>
        </div>
        <span class="muted">{{ open[g.group_key] ? '收合' : '展開' }}</span>
      </div>

      <div v-if="open[g.group_key]" class="gbody">
        <div class="grid">
          <label v-for="p in itemsOf(g.group_key)" :key="p.id" class="item" :class="{ sel: sel[p.id] }">
            <input v-model="sel[p.id]" type="checkbox" />
            <img v-if="p.thumb_url" :src="p.thumb_url.replace(/\/\d+px-/, '/250px-')" loading="lazy" referrerpolicy="no-referrer" alt="" />
            <div v-else class="noimg">此類不顯示縮圖</div>
            <div class="cap">{{ p.title }}</div>
            <a v-if="p.page_url" :href="p.page_url" target="_blank" rel="noopener noreferrer" class="gold tiny" @click.stop>原始頁面</a>
          </label>
        </div>
        <div v-if="itemsOf(g.group_key).length < g.count" class="muted tiny">（只列出前 {{ itemsOf(g.group_key).length }} 張；判定「整組」會套用到全部 {{ g.count }} 張）</div>

        <div class="actions">
          <div v-if="reason === 'age_unconfirmed'" class="basis">
            <label class="small">核准依據（依公開資訊，不是依外貌判斷）</label>
            <select v-model="basis[g.group_key]" class="input small">
              <option value="">請選擇依據…</option>
              <option v-for="b in BASES" :key="b" :value="b">{{ b }}</option>
            </select>
          </div>
          <div class="rule">
            <label class="small"><input v-model="ruleOn[g.group_key]" type="checkbox" /> 以後同類自動套用</label>
            <select v-if="ruleOn[g.group_key]" v-model="ruleKind[g.group_key]" class="input small">
              <option value="group">同一活動／相簿／攝影師系列</option>
              <option value="keyword">標題或分類含有關鍵字</option>
              <option value="category">同一內容分類（{{ catLabel(g.category) }}）</option>
              <option v-if="cur.allowAll" value="all">這一類全部（僅限無安全疑慮的類型）</option>
              <option v-else value="all_reject">這一類全部（只能用於「排除」）</option>
            </select>
            <input v-if="ruleOn[g.group_key] && ruleKind[g.group_key] === 'keyword'" v-model="ruleKw[g.group_key]" class="input small" placeholder="關鍵字，例如活動或品牌名稱" />
          </div>
          <div class="btns">
            <button class="btn small primary" :disabled="busy || !canApprove(g)" @click="decide(g, 'approve', false)">核准整組</button>
            <button class="btn small" :disabled="busy || !canApprove(g) || !selectedIn(g).length" @click="decide(g, 'approve', true)">核准勾選（{{ selectedIn(g).length }}）</button>
            <button class="btn small danger" :disabled="busy" @click="decide(g, 'reject', false)">排除整組</button>
            <button class="btn small danger" :disabled="busy || !selectedIn(g).length" @click="decide(g, 'reject', true)">排除勾選</button>
          </div>
          <div v-if="reason === 'minor_hint'" class="warn small">泳裝、內衣、寫真偶像類照片若有未成年線索，依規定不能核准，只能排除；其他主題（例如時尚設計科系的服裝秀）若確認是誤判可以核准。</div>
        </div>
      </div>
    </div>

    <h2 class="serif">自動套用規則</h2>
    <div v-if="!rules.length" class="muted small">尚未建立規則。</div>
    <div v-for="r in rules" :key="r.id" class="rulerow" :class="{ off: !r.enabled }">
      <span>{{ r.decision === 'approve' ? '核准' : '排除' }} · {{ labelOf(r.reason) }} · {{ r.kind === 'group' ? '活動：' + (r.label || r.match) : r.kind === 'keyword' ? '關鍵字：' + r.match : r.kind === 'category' ? '分類：' + catLabel(r.match) : '這一類全部' }}</span>
      <span class="muted tiny">{{ r.basis ? '依據：' + r.basis + ' · ' : '' }}已自動處理 {{ r.applied }} 張</span>
      <button v-if="r.enabled" class="btn small" @click="disableRule(r)">停用</button>
      <span v-else class="muted tiny">已停用</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { del, get, post } from '../api'
import { useApp } from '../stores/app'

const REASONS = [
  { key: 'age_unconfirmed', label: '待確認成年', allowAll: false, desc: '泳裝、比基尼、內衣類照片，沒有已確認成年的具名人物。請依公開資訊（品牌大秀、原頁面載明等）判斷，不要依外貌判斷年齡。' },
  { key: 'scenery', label: '沒有人物線索', allowAll: true, desc: '標題與分類看不出有人物，可能只是風景、建築或商品照。' },
  { key: 'archive', label: '目錄／插畫／典藏', allowAll: true, desc: '可能是古董目錄、插畫、繪畫或圖書館典藏掃描，而不是攝影寫真。' },
  { key: 'nsfw_keyword', label: '裸露／色情關鍵字', allowAll: false, desc: '文字含有裸露、色情、偷拍等字詞。不顯示縮圖；若只是誤判（例如「裸妝」以外的正常用語）可到原頁面確認後核准。偷拍、外流等非自願影像請一律排除。' },
  { key: 'minor_hint', label: '可能涉及未成年', allowAll: false, desc: '文字含有學生、teen 等未成年線索。不顯示縮圖。' },
]
const CATS = [
  { key: 'runway', label: '時裝秀／伸展台' }, { key: 'campaign', label: '品牌形象／廣告／雜誌' }, { key: 'event', label: '活動／展場／車展' },
  { key: 'cosplay', label: '動漫展／Cosplay' }, { key: 'portrait', label: '人像／寫真拍攝' }, { key: 'vintage_photo', label: '早期老照片／典藏' }, { key: 'illustration', label: '插畫／目錄／繪畫' },
  { key: 'adult_ad', label: '成人娛樂／滑稽秀廣告' }, { key: 'scenery', label: '風景／建築／商品' }, { key: 'other', label: '其他' },
]
// 安全限制：待確認成年只有這三類可以整類核准；裸露關鍵字、未成年線索不能整類核准
const CAT_APPROVABLE = ['runway', 'campaign', 'event']
const BASES = ['品牌大秀／伸展台／時裝週', '品牌官方形象拍攝', '車展／賽車模特等商業活動', '原始頁面載明為成年模特兒', '已知成年藝人的公開活動']
const app = useApp()
const route = useRoute()
const router = useRouter()
const reason = ref(String(route.query.reason || 'age_unconfirmed'))
const cur = computed(() => REASONS.find((r) => r.key === reason.value) || REASONS[0])
const counts = ref<Record<string, number>>({})
const groups = ref<any[]>([])
const items = ref<any[]>([])
const rules = ref<any[]>([])
const loading = ref(false)
const busy = ref(false)
const open = reactive<Record<string, boolean>>({})
const sel = reactive<Record<number, boolean>>({})
const basis = reactive<Record<string, string>>({})
const ruleOn = reactive<Record<string, boolean>>({})
const ruleKind = reactive<Record<string, string>>({})
const ruleKw = reactive<Record<string, string>>({})

const cat = ref(String(route.query.cat || ''))
const cats = ref<Record<string, number>>({})
const catTotal = computed(() => Object.values(cats.value).reduce((a, b) => a + b, 0))
const catBasis = ref('')
const catRule = ref(false)
const catLabel = (k: string) => CATS.find((c) => c.key === k)?.label || '其他'
const canApproveCat = computed(() => {
  if (['nsfw_keyword', 'minor_hint'].includes(reason.value)) return false
  if (reason.value === 'age_unconfirmed') return CAT_APPROVABLE.includes(cat.value) && !!catBasis.value
  return true
})
const catBlockMsg = computed(() => ['nsfw_keyword', 'minor_hint'].includes(reason.value) ? '此原因不能整類核准，請逐組判斷' :
  reason.value === 'age_unconfirmed' && !CAT_APPROVABLE.includes(cat.value) ? '待確認成年只有時裝秀、品牌形象、活動三類能整類核准' : '請先選擇核准依據')
function setCat(k: string) { cat.value = k; router.replace({ query: { reason: reason.value, cat: k || undefined } }); load() }
async function decideCat(decision: 'approve' | 'reject') {
  if (!confirm(`確定要${decision === 'approve' ? '核准' : '排除'}「${catLabel(cat.value)}」這一類的 ${cats.value[cat.value] || 0} 張？`)) return
  busy.value = true
  try {
    const r = await post('/check/decide', { reason: reason.value, cat: cat.value, decision, basis: catBasis.value, make_rule: catRule.value ? 'category' : '', rule_label: catLabel(cat.value) })
    app.toast(`已${decision === 'approve' ? '核准' : '排除'} ${r.changed} 張` + (r.rule_id ? `，已建立規則並自動處理 ${r.rule_applied} 張` : ''))
    await load()
  } catch (e: any) { app.toast('失敗：' + e.message) } finally { busy.value = false }
}
const labelOf = (k: string) => REASONS.find((r) => r.key === k)?.label || k
const itemsOf = (gk: string) => items.value.filter((p) => p.group_key === gk)
const selectedIn = (g: any) => itemsOf(g.group_key).filter((p) => sel[p.id]).map((p) => p.id)
const SENSITIVE = ['bikini', 'swimsuit', 'lingerie', 'gravure']
function canApprove(g: any) {
  if (reason.value === 'age_unconfirmed' && !basis[g.group_key]) return false
  if (reason.value === 'minor_hint' && itemsOf(g.group_key).some((p) => (p.themes || []).some((t: string) => SENSITIVE.includes(t)))) return false
  return true
}
function toggle(k: string) { open[k] = !open[k]; ruleKind[k] ||= 'group' }
async function load() {
  loading.value = true
  try {
    const r = await get('/check/queue', { reason: reason.value, cat: cat.value })
    counts.value = r.counts || {}; cats.value = r.categories || {}; groups.value = r.groups || []; items.value = r.items || []
    if (groups.value.length === 1) toggle(groups.value[0].group_key)
    rules.value = (await get('/check/rules')).items
  } finally { loading.value = false }
}
function setReason(k: string) { reason.value = k; cat.value = ''; router.replace({ query: { reason: k } }); load() }
async function decide(g: any, decision: 'approve' | 'reject', onlySelected: boolean) {
  const kind = ruleOn[g.group_key] ? (ruleKind[g.group_key] === 'all_reject' ? 'all' : ruleKind[g.group_key]) : ''
  if (kind === 'category' && decision === 'approve' && (['nsfw_keyword', 'minor_hint'].includes(reason.value) || (reason.value === 'age_unconfirmed' && !CAT_APPROVABLE.includes(g.category)))) {
    app.toast('這個分類不能建立整類核准規則'); return
  }
  if (kind === 'all' && decision === 'approve' && !cur.value.allowAll) { app.toast('此類型不能整類核准，請改用「同一活動」或「關鍵字」'); return }
  if (kind === 'keyword' && (ruleKw[g.group_key] || '').trim().length < 2) { app.toast('請輸入至少 2 個字的關鍵字'); return }
  busy.value = true
  try {
    const r = await post('/check/decide', { ids: onlySelected ? selectedIn(g) : null, gkey: onlySelected ? '' : g.group_key, reason: reason.value, decision,
      basis: basis[g.group_key] || '', make_rule: kind, rule_match: (ruleKw[g.group_key] || '').trim(), rule_label: kind === 'category' ? catLabel(g.category) : g.title,
      cat: kind === 'category' ? g.category : '' })
    app.toast(`已${decision === 'approve' ? '核准' : '排除'} ${r.changed} 張` + (r.blocked ? `，${r.blocked} 張依規定不能核准` : '') + (r.rule_id ? `，已建立規則並自動處理 ${r.rule_applied} 張` : ''))
    await load()
  } catch (e: any) { app.toast('失敗：' + e.message) } finally { busy.value = false }
}
async function disableRule(r: any) { await del(`/check/rules/${r.id}`); await load() }
onMounted(load)
</script>

<style scoped>
.rq { padding-bottom: 100px; }
.small { font-size: 13px; } .tiny { font-size: 11px; }
.tabs { display: flex; gap: 6px; overflow-x: auto; margin: 12px 0 6px; }
.tab { white-space: nowrap; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--line, #333); background: transparent; color: inherit; }
.tab.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.desc { margin: 4px 0 8px; }
.cats { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.chip { white-space: nowrap; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--line, #333); background: transparent; color: inherit; font-size: 13px; }
.chip.on { border-color: var(--gold, #d4b46a); color: var(--gold, #d4b46a); }
.catbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; padding: 10px; border: 1px dashed var(--line, #444); border-radius: 10px; margin-bottom: 12px; }
.empty { padding: 20px 0; }
.group { border: 1px solid var(--line, #333); border-radius: 12px; margin-bottom: 10px; overflow: hidden; }
.ghead { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; cursor: pointer; }
.gt { font-size: 15px; }
.hint { color: var(--gold, #d4b46a); }
.gbody { padding: 0 12px 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 8px; }
.item { position: relative; display: block; border: 1px solid transparent; border-radius: 8px; overflow: hidden; background: #1a1a1d; }
.item.sel { border-color: var(--gold, #d4b46a); }
.item input { position: absolute; top: 4px; left: 4px; z-index: 1; }
.item img { width: 100%; aspect-ratio: 3/4; object-fit: cover; display: block; }
.noimg { aspect-ratio: 3/4; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #888; padding: 6px; text-align: center; }
.cap { font-size: 11px; padding: 4px 6px 0; max-height: 2.6em; overflow: hidden; }
.item a { display: block; padding: 2px 6px 6px; }
.actions { display: grid; gap: 8px; margin-top: 10px; }
.basis, .rule { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.btns { display: flex; gap: 6px; flex-wrap: wrap; }
.warn { color: #e5a59b; }
.rulerow { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--line, #333); }
.rulerow.off { opacity: .5; }
h2 { margin-top: 24px; }
</style>
