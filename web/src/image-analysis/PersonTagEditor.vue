<template>
  <section class="tag-editor">
    <label>搜尋或建立人物 <input v-model.trim="query" class="input small" maxlength="80" @keydown.enter.prevent="lookup" /></label>
    <div v-if="candidates.length" class="actions">
      <button v-for="name in candidates" :key="name" type="button" class="chip" @click="query = name; lookup()">{{ name }}</button>
    </div>
    <div class="actions">
      <button class="btn small" :disabled="busy || !query" @click="lookup">搜尋站內人物</button>
      <button class="btn small" :disabled="busy || !query" @click="create">建立並標記</button>
    </div>
    <div v-for="person in matches" :key="person.id" class="actions">
      <span>{{ personName(person) }} <small>#{{ person.id }} {{ person.birth_date || '' }}</small></span>
      <button class="chip" :disabled="busy" @click="apply(person.id)">標記此人物</button>
    </div>
    <label v-if="albumPhotos.length > 1"><input v-model="batch" type="checkbox" />
      此寫真集的 {{ albumPhotos.length }} 張照片明確屬於同一人，批次標記
    </label>
    <fieldset>
      <legend>手動修正</legend>
      <label v-for="field in correctionRows.filter(row => !minor || ['name', 'age', 'birth', 'clothing'].includes(row.key))" :key="field.key">{{ field.label }}
        <input :value="fields[field.key] || ''" class="input small" :placeholder="displayed[field.key] || ''"
          maxlength="80" @change="correct(field.key, $event)" />
      </label>
    </fieldset>
    <div v-if="profile" class="actions">
      <button class="btn small" :disabled="busy" @click="refresh">重新搜尋公開資料</button>
      <button class="btn small" :disabled="busy" @click="apply(null)">解除此照片標記</button>
    </div>
    <p v-if="status" role="status" class="muted tiny">{{ status }}</p>
  </section>
</template>
<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { createPerson, findPeople, personName, refreshProfile, tagPhotos, type Person, type Profile } from './people-store'
import { fieldValue, profileKeys, publicLabels } from './profile-fields'
import { correctPhoto, correctProfile, photoCorrections } from './person-corrections'

const props = defineProps<{ photo: any; albumPhotos: any[]; suggested: string; candidates: string[]; profile: Profile | null; displayed: Record<string, string>; minor: boolean }>()
const emit = defineEmits<{ changed: []; updated: [profile: Profile]; saving: [request: Promise<Profile>]; corrected: [] }>()
const query = ref(props.suggested)
const matches = ref<Person[]>([])
const batch = ref(false)
const busy = ref(false)
const status = ref('')
const fields = reactive<Record<string, string>>({})
const correctionRows = [
  { key: 'name', label: '人物名稱修正' }, { key: 'age', label: '年齡修正' },
  ...profileKeys.map(key => ({ key, label: publicLabels[key] + (key === 'birth' ? '（YYYY-MM-DD）' : key === 'cup' ? '' : '（cm）') })),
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
async function writeTag(id: number | null) {
  await tagPhotos(id != null && batch.value ? props.albumPhotos : [props.photo], id)
  batch.value = false
  emit('changed')
}
function apply(id: number | null) { return action(() => writeTag(id)) }
function create() {
  return action(async () => {
    const person = await createPerson(query.value)
    await writeTag(person.id)
  })
}
async function correct(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value.trim()
  const previous = fields[key] || ''
  if (previous === value) return
  if (value && key !== 'name' && key !== 'clothing' && !fieldValue(key, value)) {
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
      emit('saving', request)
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
