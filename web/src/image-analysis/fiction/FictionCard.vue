<template>
  <section class="fiction-card">
    <header><b>虛構設定</b><span>獨立角色 · 僅供角色創作</span></header>
    <div v-if="character">
      <strong>{{ character.name }}</strong>
      <details v-if="stylePrompt" class="size-settings">
        <summary>照片風格提示</summary><p lang="en">{{ stylePrompt }}</p>
      </details>
      <div class="facts">
        <span>設定年齡<br>{{ character.age }} 歲</span><span>設定身高<br>{{ character.height }} cm</span>
      </div>
      <div class="size-settings">
        <div class="facts">
          <span>胸－腰－臀（英吋）<br><b>{{ triple }}</b><br>
            <small>{{ character.bust }}－{{ character.waist }}－{{ character.hip }} cm</small></span>
          <span>內衣參考尺碼<br><b>{{ brandSize || japaneseSize || '—' }}</b><br>
            <small>{{ brandSize ? 'Wacoal 新加坡・英式標法' : '日規參考' }}</small></span>
        </div>
        <p>設定下胸圍 {{ measuredInches(character.under) }} 吋 <small>（{{ character.under }} cm）</small> · 日規 {{ japaneseSize || '—' }}</p>
        <a v-if="brandSize" :href="wacoalSizeSource" target="_blank" rel="noopener noreferrer">品牌尺寸表 ↗</a>
        <a v-else href="https://www.wacoal.jp/advice/contents/post-15.html" target="_blank" rel="noopener noreferrer">日規換算參考 ↗</a>
      </div>
      <div class="actions">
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
          <button class="chip" :disabled="saving || !ready" @click="generate('name')">更換姓名</button>
          <button class="chip" :disabled="saving || !ready" @click="generate('age')">更換年齡</button>
          <button class="chip" :disabled="saving || !ready" @click="generate('body')">更換體型</button>
          <button class="chip" :disabled="saving || !ready" @click="restore">恢復原始設定</button>
        </div>
        <label v-for="(label, key) in fictionFields" :key="key" class="edit-field">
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
import { fictionalBrandSize, measuredInches, wacoalSizeSource } from '../measurement-display'
import { fictionAgeRanges, type FictionAgeRange, fictionFields, fictionalProfile, isFictionProfile, photoSeed, regenerate, upgradeFictionName, type FictionField, type FictionProfile } from './profile'

const props = defineProps<{ photoKey: string; photo: unknown; albumPhotos: unknown[]; initialLanguage: NameLanguage | ''; stylePrompt?: string }>()
const character = ref<FictionProfile>()
const japaneseSize = computed(() => character.value ? fictionalJapaneseSize(character.value.bust, character.value.under) : '')
const brandSize = computed(() => character.value ? fictionalBrandSize(character.value.bust, character.value.under) : '')
const triple = computed(() => character.value ? [character.value.bust,character.value.waist,character.value.hip].map(measuredInches).join('－') : '')
const original = ref<FictionProfile>()
const status = ref('')
const ready = ref(false)
const previewOnly = ref(false)
const previewMessage = '角色設定已保存在此裝置，雲端同步暫不可用。'
let localScope = ''
const localKey = () => 'wp-fiction-local-v1:' + (localScope || 'device') + ':' + props.photoKey
function writeLocal(settings: FictionProfile, dirty: boolean) {
  localStorage.setItem(localKey(), JSON.stringify({ settings, at:Date.now(), dirty }))
}
const saving = ref(false)
const editing = ref(false)
const language = ref<NameLanguage | ''>('')
const bodyType = ref(0)
const ageRange = ref<FictionAgeRange>('20–29')
let generation = 0

watch(() => props.photoKey, async (key) => {
  const current = ++generation
  saving.value = false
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
  let stored: { settings?: unknown; at?: number; dirty?: boolean } = {}
  try {
    const existing = JSON.parse(localStorage.getItem(localKey()) || 'null')
    stored = isFictionProfile(existing) ? { settings:existing, at:Date.now(), dirty:true } : existing || {}
  } catch { /* 本機儲存不可用 */ }
  const { data, error } = localScope ? await sb.from('wp_fictional_profiles').select('settings,updated_at').eq('photo_key', key).maybeSingle() :
    { data:null,error:null }
  if (current !== generation) return
  const unavailable = !localScope || !!error
  const cloud = isFictionProfile(data?.settings) ? data.settings : undefined
  const local = isFictionProfile(stored.settings) ? stored.settings : undefined
  const useLocal = !!local && (!cloud || (!!stored.dirty && Number(stored.at) > Date.parse(data?.updated_at || '')))
  const selected = useLocal ? local : cloud || original.value
  character.value = upgradeFictionName(selected)
  language.value = character.value.language
  bodyType.value = character.value.type
  ready.value = true
  previewOnly.value = unavailable
  status.value = unavailable ? '角色保存在此裝置' : ''
  if (useLocal && stored.dirty && !unavailable) { void save(character.value); return }
  try { writeLocal(character.value, !!(useLocal && stored.dirty)) } catch { /* 本機儲存不可用 */ }
  if (!unavailable && !cloud && !local) {
    const [row] = photoTagRows([props.photo])
    if (row) {
      void sb.from('wp_fictional_profiles').upsert({ ...row, owner_id:localScope, settings:character.value },
        { onConflict:'owner_id,photo_key', ignoreDuplicates:true }).then(()=>undefined)
    }
  }
}, { immediate: true })

async function save(next: FictionProfile, related: unknown[] = []) {
  if (!ready.value || saving.value) return
  if (!isFictionProfile(next)) { status.value = '請檢查角色設定，年齡須成年，上胸圍須高於下胸圍'; return }
  const saveLocally = () => {
    character.value = next
    try { writeLocal(next, true); status.value = previewMessage; return } catch { /* 本機儲存不可用 */ }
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
  try { writeLocal(next, false) } catch { /* 本機儲存不可用 */ }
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
.edit-field { display: grid; grid-template-columns: 6em minmax(0, 1fr) auto; align-items: center; gap: 6px; margin: 4px 0; }
</style>
