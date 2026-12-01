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
    <template v-if="profile">
      <label>人物名稱修正 <input v-model.trim="fields.name" class="input small" maxlength="80" /></label>
      <label v-for="key in profileKeys" :key="key">{{ publicLabels[key] }}
        <input v-model.trim="fields[key]" class="input small" :placeholder="key === 'birth' ? 'YYYY-MM-DD' : key === 'cup' ? '日規' : 'cm'" />
      </label>
      <label>本人或經紀公司官方人物頁 <input v-model.trim="fields.officialUrl" type="url" class="input small" /></label>
      <div class="actions">
        <button class="btn small" :disabled="busy" @click="save">儲存人物修正</button>
        <button class="btn small" :disabled="busy" @click="refresh">重新搜尋公開資料</button>
        <button class="btn small" :disabled="busy" @click="apply(null)">解除此照片標記</button>
      </div>
    </template>
    <p v-if="status" role="status" class="muted tiny">{{ status }}</p>
  </section>
</template>
<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { createPerson, findPeople, personName, refreshProfile, saveOverride, tagPhotos, type Person, type Profile } from './people-store'
import { fieldValue, profileKeys, publicLabels } from './profile-fields'
import { sourceUrl } from './sizes'

const props = defineProps<{ photo: any; albumPhotos: any[]; suggested: string; candidates: string[]; profile: Profile | null }>()
const emit = defineEmits<{ changed: []; updated: [profile: Profile] }>()
const query = ref(props.suggested)
const matches = ref<Person[]>([])
const batch = ref(false)
const busy = ref(false)
const status = ref('')
const fields = reactive<Record<string, string>>({})
watch(() => props.profile, (profile) => {
  for (const key of ['name', 'officialUrl', ...profileKeys]) fields[key] = profile?.overrides[key] || ''
}, { immediate: true })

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
function save() {
  return action(async () => {
    const id = props.profile?.person.id
    if (!id) return
    const valid = { ...fields }
    if (valid.officialUrl && !sourceUrl(valid.officialUrl)) throw new Error('請填入有效的官方人物網址')
    for (const key of profileKeys) {
      if (valid[key] && !fieldValue(key, valid[key])) throw new Error('請檢查' + publicLabels[key] + '的格式')
    }
    emit('updated', await saveOverride(id, valid))
    status.value = '已儲存修正'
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
