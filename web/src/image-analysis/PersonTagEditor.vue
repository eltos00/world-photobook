<template>
  <section class="tag-editor">
    <p v-if="suggested" class="muted">原本人物名稱 {{ suggested }}</p>
    <label>正確人物姓名 <input v-model.trim="query" class="input small" maxlength="80" @keydown.enter.prevent="lookup" /></label>
    <div v-if="candidates.length" class="actions">
      <button v-for="name in candidates" :key="name" type="button" class="chip" @click="query = name; lookup()">{{ name }}</button>
    </div>
    <p v-if="related?.confirmed || related?.fiction" class="muted">
      已確認照片 {{ related.confirmed }} 張 · 同角色照片 {{ related.fiction }} 張
    </p>
    <div class="actions">
      <button class="btn small" :disabled="busy || !query" @click="lookup">搜尋站內人物</button>
      <button v-if="profile && !onlyPhoto" class="btn small" :disabled="busy || !query" @click="rename">確認並同步修正姓名</button>
      <button v-else class="btn small" :disabled="busy || !query" @click="create">建立並標記</button>
    </div>
    <div v-for="person in matches" :key="person.id" class="actions">
      <span>{{ personName(person) }} <small>#{{ person.id }} {{ person.birth_date || '' }}</small></span>
      <button class="chip" :disabled="busy" @click="apply(person.id)">標記此人物</button>
      <button v-if="related && profile && profile.person.id !== person.id" class="chip" :disabled="busy" @click="merge(person)">合併人物</button>
    </div>
    <label v-if="profile"><input v-model="onlyPhoto" type="checkbox" /> 只更改目前照片的人物關聯</label>
    <label v-if="!profile && (related?.fiction || 0) > 1"><input v-model="syncFiction" type="checkbox" />
      同步更新已確認共用此虛構角色的照片
    </label>
    <label v-if="albumPhotos.length > 1"><input v-model="batch" type="checkbox" />
      此寫真集的 {{ albumPhotos.length }} 張照片明確屬於同一人，批次標記
    </label>
    <details v-if="related" @toggle="loadHistory">
      <summary>修正紀錄與復原</summary>
      <div v-for="record in history" :key="record.id" class="actions">
        <span>{{ record.kind === 'merge' ? '人物合併' : record.kind === 'tags' ? '人物關聯' : '人物欄位' }} {{ new Date(record.occurred_at).toLocaleString() }}</span>
        <button v-if="!record.undone_at" class="chip" :disabled="busy" @click="undo(record.id)">復原</button>
      </div>
    </details>
    <fieldset>
      <legend>手動修正</legend>
      <label v-for="field in correctionRows.filter(row => (related || row.key !== 'aliases') && (!minor || ['age', 'birth', 'clothing'].includes(row.key)))" :key="field.key">{{ field.label }}
        <input :value="fields[field.key] || ''" class="input small" :placeholder="displayed[field.key] || ''"
          maxlength="80" @change="correct(field.key, $event)" />
      </label>
    </fieldset>
    <div v-if="profile" class="actions">
      <button class="btn small" :disabled="busy || profile.overrides.locked === '1'" @click="refresh">重新搜尋公開資料</button>
      <button class="btn small" :disabled="busy" @click="apply(null)">解除此照片標記</button>
      <button v-if="related" class="btn small" :disabled="busy" @click="toggleLock">{{ profile.overrides.locked === '1' ? '解除資料鎖定' : '鎖定人物資料' }}</button>
      <button v-if="related && albumScope(photo)" class="btn small" :disabled="busy" @click="forgetScope">移除寫真集學習關聯</button>
    </div>
    <p v-if="status" role="status" class="muted tiny">{{ status }}</p>
  </section>
</template>
<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { albumScope, correctionHistory, findPeople, forgetPersonScope, mergePhotoPeople, personName, personRelatedCount, refreshProfile, revertCorrection, tagPhotos, type Person, type Profile } from './people-store'
import { fieldValue, profileKeys, publicLabels } from './profile-fields'
import { correctPhoto, correctProfile, photoCorrections } from './person-corrections'

const props = defineProps<{ photo: any; albumPhotos: any[]; suggested: string; candidates: string[]; profile: Profile | null; displayed: Record<string, string>; minor: boolean }>()
const emit = defineEmits<{ changed: []; updated: [profile: Profile]; saving: [request: Promise<Profile>]; corrected: [] }>()
const query = ref(props.suggested)
const matches = ref<Person[]>([])
const batch = ref(false)
const onlyPhoto = ref(false)
const syncFiction = ref(true)
const related = ref<Awaited<ReturnType<typeof personRelatedCount>>>(null)
watch(() => [props.photo, props.profile?.person.id] as const, async ([photo, id], _, cleanup) => {
  let active = true
  cleanup(() => { active = false })
  const result = await personRelatedCount(photo, id || null).catch(() => null)
  if (active) related.value = result
}, { immediate: true })
const history = ref<Awaited<ReturnType<typeof correctionHistory>>>([])
const busy = ref(false)
const status = ref('')
const fields = reactive<Record<string, string>>({})
const correctionRows = [
  { key: 'age', label: '年齡修正' },
  ...profileKeys.map(key => ({ key, label: publicLabels[key] + (key === 'birth' ? '（YYYY-MM-DD）' : key === 'cup' ? '' : '（cm）') })),
  { key: 'aliases', label: '藝名及別名（以逗號分隔）' },
  { key: 'clothing', label: '這張照片的服裝風格' },
]
const pending = new Map<string, string>()
watch(() => props.profile, (profile) => {
  const local = photoCorrections(props.photo)
  for (const row of correctionRows) {
    if (!pending.has(row.key)) fields[row.key] = (profile && row.key !== 'clothing' ? profile.overrides[row.key] : local[row.key]) || ''
  }
}, { immediate: true })
watch(() => props.suggested, (value, previous) => { if (!query.value || query.value === previous) query.value = value })

async function action(fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  status.value = ''
  try { await fn() }
  catch (e) { status.value = e instanceof Error ? e.message : '無法完成操作' }
  finally { busy.value = false }
}
function lookup() {
  return action(async () => {
    matches.value = await findPeople(query.value)
    if (!matches.value.length) status.value = '沒有符合的人物'
  })
}
async function writeTag(id: number | null, newName?: string) {
  const many = (id != null || !!newName) && batch.value && !onlyPhoto.value
  const result = await tagPhotos(many ? props.albumPhotos : [props.photo], id,
    { newName, rememberAlbum: many, formerName: props.suggested, syncFiction: !props.profile && syncFiction.value })
  batch.value = false
  emit('changed')
  status.value = result.historyAvailable ? `已記住此次修正，更新 ${result.count} 張照片` : `已更新 ${result.count} 張照片`
}
function apply(id: number | null) { return action(() => writeTag(id)) }
function create() { return action(() => writeTag(null, query.value)) }
function rename() {
  return action(async () => {
    if (!props.profile || !query.value.trim() || query.value === props.suggested) return
    const request = correctProfile(props.profile.person.id, 'name', query.value)
    emit('saving', request.then(result => result.profile))
    const result = await request
    emit('changed')
    status.value = result.count === null ? '姓名已儲存並套用至已確認照片' : `已記住姓名修正，同步更新 ${result.count} 張已確認照片`
  })
}
async function loadHistory(event: Event) {
  if (!(event.target as HTMLDetailsElement).open) return
  try { history.value = await correctionHistory() }
  catch { status.value = '修正紀錄暫無法取得' }
}
function undo(id: number) {
  return action(async () => {
    await revertCorrection(id)
    history.value = await correctionHistory()
    emit('changed')
    status.value = '已復原修正'
  })
}
async function correct(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value.trim()
  const previous = fields[key] || ''
  if (previous === value) return
  if (value && key !== 'name' && key !== 'clothing' && key !== 'aliases' && !fieldValue(key, value)) {
    input.value = previous
    status.value = '請檢查資料格式'
    return
  }
  fields[key] = value
  pending.set(key, value)
  status.value = '正在儲存修正'
  try {
    const current = props.profile
    if (current && key !== 'clothing') {
      const request = correctProfile(current.person.id, key, value)
      emit('saving', request.then(result => result.profile))
      await request
    } else {
      correctPhoto(props.photo, key, value)
      emit('corrected')
    }
    status.value = '已自動儲存'
  } catch (e) {
    if (pending.get(key) === value) { fields[key] = previous; input.value = previous }
    status.value = e instanceof Error ? e.message : '無法儲存修正'
  } finally {
    if (pending.get(key) === value) pending.delete(key)
  }
}
function merge(person: Person) {
  return action(async () => {
    const target = props.profile?.person.id
    if (!target || !window.confirm(`確認「${personName(person)}」與目前人物是同一人，合併全部相關照片？`)) return
    await mergePhotoPeople(target, person.id)
    matches.value = []
    emit('changed')
    status.value = '人物與已確認照片已合併'
  })
}
function toggleLock() {
  return action(async () => {
    const profile = props.profile
    if (!profile) return
    const request = correctProfile(profile.person.id, 'locked', profile.overrides.locked === '1' ? '' : '1')
    emit('saving', request.then(result => result.profile))
    await request
    status.value = '已保存人物資料鎖定設定'
  })
}
function forgetScope() {
  return action(async () => {
    await forgetPersonScope(props.photo)
    emit('changed')
    status.value = '已移除寫真集學習關聯'
  })
}
function refresh() {
  return action(async () => {
    const id = props.profile?.person.id
    if (!id) return
    emit('updated', await refreshProfile(id, true))
    status.value = '已讀取公開資料'
  })
}
</script>
<style scoped>
.tag-editor, .tag-editor label { display: grid; gap: 6px; padding: 3px 0; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
</style>
