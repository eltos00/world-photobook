<template>
  <section class="fiction-card">
    <header><b>角色設定</b><span>{{ confirmedName ? '已確認人物 · 缺少資料的欄位以虛構補充' : '虛構設定 · 僅供角色創作' }}</span></header>
    <div v-if="character">
      <strong>{{ confirmedName || character.name }}</strong>
      <details v-if="stylePrompt" class="size-settings">
        <summary>照片風格提示</summary><p lang="en">{{ stylePrompt }}</p>
      </details>
      <div class="facts">
        <span>年齡<br>{{ sourceAge || character.age }} 歲 <small>{{ sourceAge ? '人物資料' : '虛構' }}</small></span><span>身高<br>{{ displayValue('height') }} <small>{{ knownFields?.height ? '人物資料' : '虛構' }}</small></span>
      </div>
      <div v-if="showSizes" class="size-settings">
        <p>尺寸設定</p>
        <div class="facts dimensions">
          <span>上胸圍<br>{{ displayValue('bust') }} <small>{{ knownFields?.bust ? '人物資料' : '虛構' }}</small></span><span>腰圍<br>{{ displayValue('waist') }} <small>{{ knownFields?.waist ? '人物資料' : '虛構' }}</small></span>
          <span>臀圍<br>{{ displayValue('hip') }} <small>{{ knownFields?.hip ? '人物資料' : '虛構' }}</small></span><span>日規參考尺碼<br>{{ knownFields?.cup || japaneseSize || '—' }} <small>{{ knownFields?.cup ? '人物資料' : '虛構' }}</small></span>
        </div>
        <p>設定下胸圍 {{ character.under }} cm · 差值 {{ difference === null ? '—' : difference + ' cm' }}</p>
        <a href="https://www.wacoal.jp/advice/contents/post-15.html" target="_blank" rel="noopener noreferrer">日規換算參考 ↗</a>
      </div>
      <div class="actions">
        <button class="chip" :aria-expanded="showSizes" @click="showSizes = !showSizes">{{ showSizes ? '隱藏角色尺寸' : '查看角色尺寸' }}</button>
        <button class="chip" :disabled="saving || !ready" @click="generate('all')">隨機生成</button>
        <button class="chip" @click="editing = !editing">{{ editing ? '完成' : '編輯與鎖定' }}</button>
      </div>
      <template v-if="editing">
        <button v-if="!previewOnly && albumPhotos.length > 1" class="chip" :disabled="saving || !ready" @click="shareAlbum">與此寫真集共用角色</button>
        <div class="actions">
          <label>姓名語系
            <select v-model="language" class="input">
              <option value="">自動（預設華語）</option>
              <option v-for="(label, key) in nameLanguages" :key="key" :value="key">{{ label }}</option>
            </select>
          </label>
          <label>成年角色年齡範圍
            <select v-model="ageRange" class="input">
              <option v-for="range in Object.keys(fictionAgeRanges)" :key="range" :value="range">{{ range }}</option>
            </select>
          </label>
          <label>體型設定
            <select v-model.number="bodyType" class="input">
              <option v-for="(label, index) in bodyTypes" :key="label" :value="index">{{ label }}</option>
            </select>
          </label>
        </div>
        <div class="actions">
          <button class="chip" :disabled="saving || !ready" @click="generate('name')" v-if="!confirmedName">更換姓名</button>
          <button class="chip" :disabled="saving || !ready" @click="generate('age')" v-if="!sourceAge">更換年齡</button>
          <button class="chip" :disabled="saving || !ready" @click="generate('body')">更換體型</button>
          <button class="chip" :disabled="saving || !ready" @click="restore">恢復原始設定</button>
        </div>
        <label v-for="(label, key) in editableFields" :key="key" class="edit-field">
          {{ label }}
          <input :type="key === 'name' ? 'text' : 'number'" :value="character[key]" :disabled="saving || !ready || character.locks.includes(key)"
            class="input" maxlength="80" @change="change(key, $event)" />
          <span><input type="checkbox" :checked="character.locks.includes(key)" :disabled="saving || !ready" @change="lock(key)" /> 鎖定</span>
        </label>
      </template>
    </div>
    <p v-if="status" role="status">{{ status }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { sb } from '../../sb'
import { photoTagRows } from '../people-store'
import { nameLanguages, type NameLanguage } from './names'
import { bodyTypes, fictionalCup, fictionalJapaneseSize } from './templates'
import { fictionAgeRanges, type FictionAgeRange, fictionFields, fictionalProfile, isFictionProfile, photoSeed, regenerate, upgradeFictionName, type FictionField, type FictionProfile } from './profile'

const props = defineProps<{ photoKey: string; photo: unknown; albumPhotos: unknown[]; initialLanguage: NameLanguage | ''; stylePrompt?: string; sourceAge?: number; confirmedName?: string; knownFields?: Record<string,string> }>()
const character = ref<FictionProfile>()
const showSizes = ref(false)
const upper = computed(() => props.knownFields?.bust ? Number.parseFloat(props.knownFields.bust) : character.value?.bust)
const japaneseSize = computed(() => character.value && upper.value ? fictionalJapaneseSize(upper.value, character.value.under) : '')
const difference = computed(() => character.value && upper.value && upper.value > character.value.under
  ? Math.round((upper.value - character.value.under) * 100) / 100 : null)
const editableFields = computed(() => Object.fromEntries(Object.entries(fictionFields).filter(([key]) =>
  !props.knownFields?.[key] && !(key === 'name' && props.confirmedName) && !(key === 'age' && props.sourceAge))) as Partial<typeof fictionFields>)
function displayValue(key: 'height' | 'bust' | 'waist' | 'hip') {
  return props.knownFields?.[key] || (character.value ? character.value[key] + ' cm' : '—')
}
const original = ref<FictionProfile>()
const status = ref('')
const ready = ref(false)
const previewOnly = ref(false)
const previewMessage = '角色設定已保存在此裝置，雲端同步暫不可用。'
let localScope = ''
const localKey = () => 'wp-fiction-local-v1:' + localScope + ':' + props.photoKey
const saving = ref(false)
const editing = ref(false)
const language = ref<NameLanguage | ''>('')
const bodyType = ref(0)
const ageRange = ref<FictionAgeRange>('20–29')
let generation = 0

watch(() => props.photoKey, async (key) => {
  const current = ++generation
  saving.value = false
  showSizes.value = false
  ageRange.value = '20–29'
  editing.value = false
  ready.value = false
  localScope = ''
  previewOnly.value = false
  if (!key) { character.value = undefined; status.value = '目前照片沒有可保存的來源識別'; return }
  original.value = fictionalProfile(photoSeed(key), props.initialLanguage)
  character.value = original.value
  language.value = original.value.language
  bodyType.value = original.value.type
  status.value = '正在讀取角色設定'
  const session = await sb.auth.getSession().catch(() => null)
  if (current !== generation) return
  localScope = session?.data.session?.user.id || ''
  let saved: unknown
  if (localScope) {
    try { saved = JSON.parse(localStorage.getItem(localKey()) || 'null') } catch { /* 本機儲存不可用 */ }
  }
  const { data, error } = await sb.from('wp_fictional_profiles').select('settings').eq('photo_key', key).maybeSingle()
  if (current !== generation) return
  const unavailable = !localScope || !!error
  const selected = !unavailable && isFictionProfile(data?.settings) ? data.settings : saved
  if (isFictionProfile(selected)) {
    character.value = upgradeFictionName(selected)
    language.value = selected.language
    bodyType.value = selected.type
  }
  ready.value = true
  previewOnly.value = unavailable
  status.value = unavailable ? (isFictionProfile(saved) ? previewMessage : '角色可用，雲端暫未連線') : ''
}, { immediate: true })

async function save(next: FictionProfile, related: unknown[] = []) {
  if (!ready.value || saving.value) return
  if (!isFictionProfile(next)) { status.value = '請檢查角色設定，年齡須成年，上胸圍須高於下胸圍'; return }
  const saveLocally = () => {
    character.value = next
    if (localScope) {
      try { localStorage.setItem(localKey(), JSON.stringify(next)); status.value = previewMessage; return } catch { /* 本機儲存不可用 */ }
    }
    status.value = '角色已生成，本次可在頁面查看'
  }
  if (previewOnly.value) { saveLocally(); return }
  const current = generation
  saving.value = true
  const { error } = await sb.rpc('wp_save_fictional_profile', {
    rows: photoTagRows([props.photo, ...related]), payload: next,
  })
  if (current !== generation) return
  saving.value = false
  if (error) { saveLocally(); return }
  if (localScope) { try { localStorage.removeItem(localKey()) } catch { /* 本機儲存不可用 */ } }
  character.value = next
  status.value = '虛構設定已保存'
}
function shareAlbum() {
  if (character.value && window.confirm('確認此寫真集的相關照片要共用同一張虛構角色卡？')) {
    void save(character.value, props.albumPhotos)
  }
}
function generate(target: Parameters<typeof regenerate>[1]) {
  if (!character.value) return
  if (target === 'all' || target === 'body') showSizes.value = true
  void save(regenerate(character.value, target, language.value, bodyType.value, ageRange.value))
}
function restore() {
  const p = character.value, base = original.value
  if (!p || !base) return
  const next = { ...base, locks: [...p.locks] }
  for (const key of p.locks) Object.assign(next, { [key]: p[key] })
  if (p.locks.includes('name')) next.language = p.language
  next.cup = fictionalCup(next.bust, next.under)
  void save(next)
}
function change(key: FictionField, event: Event) {
  if (!character.value) return
  const input = event.target as HTMLInputElement
  const next = { ...character.value, [key]: key === 'name' ? input.value.trim() : Number(input.value) }
  next.cup = fictionalCup(next.bust, next.under)
  input.value = String(character.value[key])
  void save(next)
}
function lock(key: FictionField) {
  const p = character.value
  if (!p) return
  void save({ ...p, locks: p.locks.includes(key) ? p.locks.filter(value => value !== key) : [...p.locks, key] })
}
</script>

<style scoped>
.fiction-card { color: #e1c6ff; display: grid; gap: 5px; }
header, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 4px 0; }
header span { color: #bca2cf; font-size: .85em; }
strong { font-size: 1.15em; }
.facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 5px 0; gap: 6px; }
.size-settings { border-block: 1px solid #59446c; padding-block: 4px; }
.size-settings p { margin-block: 4px; font-size: .9em; }
.size-settings a { color: #dfc2f4; }
.dimensions { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.edit-field { display: grid; grid-template-columns: 6em minmax(0, 1fr) auto; align-items: center; gap: 6px; margin: 4px 0; }
</style>
