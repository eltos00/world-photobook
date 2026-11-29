<template>
  <Modal :open="open" title="建立虛擬寫真集" width="640px" @close="$emit('close')">
    <p class="muted small">系統會從已確認人物身分、具站內展示授權、通過畫質篩選且去重後的公開攝影作品中自動整理。數量是整理目標，不會為了湊數加入錯誤人物、未授權、重複或 AI 生成的照片。</p>
    <div class="grid2">
      <label class="field">人物<input v-model="personQ" class="input" placeholder="輸入姓名搜尋（不選＝不限人物）" @input="findPeople" />
        <div v-if="people.length && !f.person_id" class="pick"><button v-for="p in people" :key="p.id" type="button" class="chip" @click="choose(p)">{{ p.name_zh || p.name_original }}（{{ p.photo_count }} 張）</button></div>
        <span v-if="f.person_id" class="chip on" @click="f.person_id = null; personQ = ''">{{ personQ }} ✕</span>
      </label>
      <label class="field">攝影主題（寫真集名稱中段）<input v-model="f.theme" class="input" placeholder="例如：公開攝影精選、海灘寫真" /></label>
      <label class="field">國家<select v-model="f.country" class="select"><option value="">不限</option><option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select></label>
      <label class="field">年份<input v-model="f.year" class="input" inputmode="numeric" placeholder="例如 2019（不填＝不限）" /></label>
      <label class="field">寫真類型<select v-model="f.category" class="select"><option value="">不限</option><option v-for="c in app.meta?.categories || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select></label>
      <label class="field">攝影活動／雜誌（關鍵字）<input v-model="f.event" class="input" placeholder="例如 Fashion Week、Cannes" /></label>
      <label class="field">來源<select v-model="f.source_id" class="select"><option :value="null">不限</option><option v-for="s in sources" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
      <label class="field">自訂標籤（逗號分隔）<input v-model="tags" class="input" /></label>
    </div>
    <div class="field">每冊目標照片數
      <div class="chips wrap"><button v-for="n in [10, 20, 30, 50, 100, 200, 0]" :key="n" type="button" class="chip" :class="{ on: f.target_count === n }" @click="f.target_count = n">{{ n ? n + ' 張' : '不限制' }}</button></div>
    </div>
    <div class="field">更新方式
      <div class="chips wrap">
        <button type="button" class="chip" :class="{ on: f.mode === 'dynamic' }" @click="f.mode = 'dynamic'">動態寫真集（有新的合格照片自動加入）</button>
        <button type="button" class="chip" :class="{ on: f.mode === 'fixed' }" @click="f.mode = 'fixed'">固定寫真集（建立後不變）</button>
      </div>
    </div>
    <div class="grid2">
      <label class="field">最低畫質分數（0–100）<input v-model.number="f.min_quality" class="input" type="number" min="0" max="100" /></label>
      <label class="field">最短邊至少（像素）<input v-model.number="f.min_short_side" class="input" type="number" min="200" step="100" /></label>
    </div>
    <div v-if="diag" class="panel notice small">
      <b>目前沒有足夠的合格照片</b>
      <div>人物照片總數 {{ diag.person_photos }}；身分待確認 {{ diag.unconfirmed }}；無展示授權 {{ diag.no_display }}；分析中 {{ diag.pending_analysis }}；畫質不足 {{ diag.low_quality }}；重複 {{ diag.duplicates }}</div>
      <div class="muted">可到人物頁按「蒐集公開照片」，或稍等背景分析完成後再試。</div>
    </div>
    <template #footer><button class="btn" @click="$emit('close')">取消</button><button class="btn primary" :disabled="busy" @click="build">{{ busy ? '整理中…' : '建立寫真集' }}</button></template>
  </Modal>
</template>
<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import Modal from './Modal.vue'
import { get, post } from '../api'
import { useApp } from '../stores/app'
const props = defineProps<{ open: boolean; person?: any }>()
const emit = defineEmits<{ close: []; built: [any] }>()
const app = useApp()
const f = reactive<any>({ person_id: null, theme: '', country: '', year: '', category: '', event: '', source_id: null, target_count: 30, mode: 'dynamic', min_quality: 40, min_short_side: 600 })
const tags = ref(''); const personQ = ref(''); const people = ref<any[]>([]); const sources = ref<any[]>([]); const busy = ref(false); const diag = ref<any>(null)
watch(() => props.open, async (o) => {
  if (!o) return
  diag.value = null
  if (props.person) { f.person_id = props.person.id; personQ.value = props.person.name_zh || props.person.name_original; f.theme ||= '公開攝影精選' }
  sources.value = (await get('/sources')).items.filter((s: any) => s.adapter !== 'manual')
})
let t = 0
function findPeople() { clearTimeout(t); t = window.setTimeout(async () => { people.value = personQ.value ? (await get('/people', { q: personQ.value })).items.slice(0, 8) : [] }, 300) }
function choose(p: any) { f.person_id = p.id; personQ.value = p.name_zh || p.name_original; people.value = [] }
async function build() {
  busy.value = true; diag.value = null
  try {
    const theme = f.theme || (f.category ? app.catName(f.category) : f.event || '精選寫真')
    const r = await post('/photobooks/build', { ...f, theme, year: f.year || null, tags: tags.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean) })
    if (!r.created) { diag.value = r.diagnostics; return }
    app.toast(`已建立 ${r.created} 冊，共 ${r.photos} 張`)
    emit('built', r)
  } catch (e: any) { app.toast(e.message, 'error') } finally { busy.value = false }
}
</script>
<style scoped>.small{font-size:12.5px}.wrap{flex-wrap:wrap}.pick{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.notice{display:grid;gap:4px;border-color:rgba(230,170,90,.5)}</style>
