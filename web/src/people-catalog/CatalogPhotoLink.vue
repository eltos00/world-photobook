<template>
  <button v-if="photo" type="button" class="chip" @click="open = !open">{{ open ? '收合人物關聯' : '加入人物相簿' }}</button>
  <section v-if="open && photo" class="catalog-link">
    <label class="field">搜尋人物圖鑑<input class="input" v-model.trim="query" type="search" /></label>
    <p v-if="!query && suggested.length" class="muted tiny">依來源文字建議，請勾選照片中的人物。</p>
    <div class="catalog-matches">
      <label v-for="person in choices" :key="person.id">
        <input type="checkbox" v-model="selected" :value="person.id" /> {{ person.name }} · {{ person.region === 'TW' ? '台灣' : '日本' }}
      </label>
      <p v-if="!choices.length" class="muted tiny">{{ query ? '沒有相符人物' : '請輸入姓名或別名' }}</p>
    </div>
    <label v-if="batch.length>1"><input type="checkbox" v-model="all" /> 批次指定本相簿 {{ batch.length }} 張可展示照片</label>
    <div class="catalog-actions">
      <button type="button" class="chip gold" :disabled="!selected.length || saving" @click="confirm">確認人物關聯</button>
      <button type="button" class="chip" :disabled="saving" @click="pending">留待確認</button>
      <router-link class="chip" to="/people">人物圖鑑</router-link>
    </div>
    <p v-if="status" role="status">{{ status }}</p>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { namesFromPhoto, preservedPhotoText } from '../image-analysis/person-evidence'
import { normalizeName, personNames, type Person } from './import'
import { eligiblePhoto, linkPhotos, listPeople, matchingPeople, removePending, savePending, type Photo } from './store'

const props = defineProps<{raw:Record<string,unknown>; items?:Record<string,unknown>[]; confirmedCloudId?:number}>()
const photo = computed(() => eligiblePhoto(props.raw))
const batch = computed(() => (props.items || []).map(eligiblePhoto).filter((item):item is Photo=>!!item))
const people = shallowRef<Person[]>([])
const open = ref(false)
const query = ref('')
const selected = ref<string[]>([])
const all = ref(false)
const saving = ref(false)
const status = ref('')
const suggested = computed(() => matchingPeople(people.value,Object.values(preservedPhotoText(props.raw)).flat().filter((value):value is string=>typeof value==='string')))
const choices = computed(() => {
  const key = normalizeName(query.value)
  return (key ? people.value.filter(person=>personNames(person).some(name=>normalizeName(name).includes(key))) : suggested.value).slice(0,50)
})
watch(() => photo.value?.id, () => { open.value=false; query.value=''; selected.value=[]; all.value=false; status.value='' })
watch([() => photo.value?.id, () => props.confirmedCloudId], async (_, __, onCleanup) => {
  const current=photo.value
  if (!current || sessionStorage.getItem('wp-private')==='1') return
  let active=true
  onCleanup(()=>{active=false})
  try {
    people.value=(await listPeople()).filter(person=>!person.mergedInto)
    if (!active) return
    const evidence=namesFromPhoto(props.raw)
    const associated=props.confirmedCloudId ? people.value.filter(person=>person.cloudId===props.confirmedCloudId) : []
    const matches=suggested.value
    const candidates=associated.length ? associated : matches
    if (associated.length===1 || matches.length===1 && evidence.association==='image' &&
        personNames(matches[0]).some(name=>normalizeName(name)===normalizeName(evidence.name))) {
      await savePending(current,[candidates[0].id],'來源文字相符，待使用者選擇是否加入')
    } else if (candidates.length>1 || evidence.association==='ambiguous') {
      await savePending(current,candidates.map(person=>person.id),'來源文字有多人或關聯待確認')
    }
  } catch (error) {
    if (active) status.value=String((error as Error).message)
  }
}, {immediate:true})
watch(open,async visible => {
  if (!visible) return
  try { people.value=(await listPeople()).filter(person=>!person.mergedInto) }
  catch (error) { status.value=String((error as Error).message) }
})
async function confirm() {
  const current=photo.value
  if (!current) return
  const items=all.value && batch.value.length>1 ? batch.value : [current]
  if (items.length>1 && !window.confirm(`確認所選人物出現在全部 ${items.length} 張照片？`)) return
  saving.value=true
  try {
    for (const id of selected.value) await linkPhotos(id,items)
    await Promise.all(items.map(item=>removePending(item.id)))
    status.value='已保存至本機人物相簿'
  } catch (error) { status.value=String((error as Error).message) }
  finally { saving.value=false }
}
async function pending() {
  if (!photo.value) return
  saving.value=true
  try {
    await savePending(photo.value,selected.value.length ? selected.value : suggested.value.map(person=>person.id),'照片人物關聯待確認')
    status.value='已加入待確認資料'
  } catch (error) { status.value=String((error as Error).message) }
  finally { saving.value=false }
}
</script>
<style scoped>
.catalog-link { width:100%; border-top:1px solid var(--line); padding-top:.5rem; }
.catalog-matches { display:grid; gap:.25rem; max-height:12rem; overflow:auto; }
.catalog-actions { display:flex; flex-wrap:wrap; gap:.35rem; margin-top:.5rem; }
</style>
