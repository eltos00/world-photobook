<template>
  <section class="panel hidden-panel">
    <h2 class="serif">已隱藏人物（{{ hidden.length }}）</h2>
    <div class="row">
      <label class="field">姓名或別名<input v-model.trim="query" type="search" class="input" /></label>
      <label class="field">地區<select v-model="region" class="select"><option value="">全部地區</option><option v-for="item in regions" :key="item">{{ item }}</option></select></label>
    </div>
    <p v-if="!shown.length" class="muted">沒有符合條件的已隱藏人物。</p>
    <div class="hidden-items">
      <div v-for="person in shown" :key="person.id" class="row person">
        <label><input v-model="checked" :value="person.id" type="checkbox" /> {{ person.name }} · {{ person.region }}</label>
        <router-link class="chip" :to="{name:'catalog-person',params:{id:person.id}}">查看人物資料</router-link>
        <button class="chip" :disabled="busy" @click="restore([person.id])">恢復顯示</button>
      </div>
    </div>
    <div v-if="hidden.length" class="row">
      <button class="btn small" :disabled="!checked.length || busy" @click="restore(checked)">恢復所選（{{ checked.length }}）</button>
      <button class="btn small" :disabled="busy" @click="restoreAll">全部恢復顯示</button>
    </div>
    <p v-if="status" role="status">{{ status }}</p>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { normalizeName, personNames, type Person } from './import'
import { catalogChanged, listPeople, setPeopleHidden } from './store'
const people=shallowRef<Person[]>([])
const query=ref(''),region=ref(''),status=ref(''),busy=ref(false)
const checked=ref<string[]>([])
const hidden=computed(()=>people.value.filter(person=>person.isHidden && !person.mergedInto))
const regions=computed(()=>[...new Set(hidden.value.map(person=>person.region))])
const shown=computed(()=>hidden.value.filter(person=>(!region.value || person.region===region.value) &&
  personNames(person).some(name=>normalizeName(name).includes(normalizeName(query.value)))))
async function load(){try {people.value=await listPeople()} catch(error){status.value=(error as Error).message}}
watch(catalogChanged,load,{immediate:true})
async function restore(ids:string[]) {
  busy.value=true
  try{await setPeopleHidden(ids,false);checked.value=checked.value.filter(id=>!ids.includes(id));await load();status.value='已恢復 '+ids.length+' 名人物'}
  catch(error){status.value=(error as Error).message}
  finally{busy.value=false}
}
function restoreAll(){if(confirm('恢復全部 '+hidden.value.length+' 名人物？')) void restore(hidden.value.map(person=>person.id))}
</script>
<style scoped>
.hidden-panel{padding:14px;margin:12px 0}.hidden-items{max-height:360px;overflow:auto}.person{gap:8px;padding:6px 0;border-bottom:1px solid var(--line)}
.hidden-panel .row{gap:8px}
</style>
