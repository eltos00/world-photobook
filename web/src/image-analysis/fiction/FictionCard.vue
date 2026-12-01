<template>
  <section class="fiction-card">
    <header><b>虛構設定</b><span>僅供角色創作</span></header>
    <div v-if="character">
      <strong>{{ character.name }}</strong>
      <div class="facts">
        <span>設定年齡<br>{{ character.age }} 歲</span><span>設定身高<br>{{ character.height }} cm</span>
      </div>
      <div class="facts dimensions">
        <span>胸圍<br>{{ character.bust }}</span><span>腰圍<br>{{ character.waist }}</span>
        <span>臀圍<br>{{ character.hip }}</span><span>日規罩杯<br>{{ character.cup }}</span>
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
              <option value="">通用暱稱</option>
              <option v-for="(label, key) in nameLanguages" :key="key" :value="key">{{ label }}</option>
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
import { ref, watch } from 'vue'
import { sb } from '../../sb'
import { photoTagRows } from '../people-store'
import { nameLanguages, type NameLanguage } from './names'
import { bodyTypes, fictionalCup } from './templates'
import { fictionFields, fictionalProfile, isFictionProfile, photoSeed, regenerate, type FictionField, type FictionProfile } from './profile'

const props = defineProps<{ photoKey: string; photo: unknown; albumPhotos: unknown[]; initialLanguage: NameLanguage | '' }>()
const character = ref<FictionProfile>()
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
let generation = 0

watch(() => props.photoKey, async (key) => {
  const current = ++generation
  saving.value = false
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
    character.value = selected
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
  if (character.value) void save(regenerate(character.value, target, language.value, bodyType.value))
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
.dimensions { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.edit-field { display: grid; grid-template-columns: 6em minmax(0, 1fr) auto; align-items: center; gap: 6px; margin: 4px 0; }
</style>
