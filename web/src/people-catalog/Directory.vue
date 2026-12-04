<template>
  <div class="page">
    <h1 class="page-title">人物圖鑑</h1>
    <div class="row actions">
      <router-link to="/people/manage" class="btn small">資料庫管理</router-link>
      <router-link to="/cloud-people" class="btn small">雲端人物</router-link>
    </div>
    <div class="filters">
      <input v-model.trim="query" class="input" aria-label="搜尋姓名或別名" placeholder="搜尋姓名或別名" />
      <select v-model="region" class="select" aria-label="地區"><option value="">全部地區</option><option value="TW">台灣</option><option value="JP">日本</option></select>
      <select v-model="occupation" class="select" aria-label="職業"><option value="">全部職業</option><option v-for="job in occupations" :key="job">{{ job }}</option></select>
      <select v-model="sort" class="select" aria-label="排序"><option v-for="(label,key) in sortLabels" :key="key" :value="key">{{ label }}</option></select>
      <select v-model="photoFilter" class="select" aria-label="照片篩選"><option value="">全部人物</option><option value="has">已有照片</option><option value="empty">尚無照片</option></select>
      <label><input v-model="favoriteOnly" type="checkbox" /> 只看已收藏</label>
    </div>
    <div class="row actions">
      <span class="muted">共 {{ filtered.length }} 名</span>
      <label class="only-mobile">手機欄數
        <select v-model.number="columns" class="select" aria-label="手機欄數"><option :value="2">2 欄</option><option :value="3">3 欄</option><option :value="4">4 欄</option></select>
      </label>
    </div>
    <div v-if="error" class="empty" role="alert">{{ error }}</div>
    <div v-else-if="!filtered.length" class="empty">{{ people.length ? '沒有符合條件的人物。' : '尚無本機人物，請到資料庫管理匯入 TXT 或 JSON。' }}</div>
    <div v-else ref="grid" class="catalog-grid" :style="{ '--columns': gridColumns, '--row-height': rowHeight+'px', '--grid-gap': gap+'px' }">
      <div v-if="windowRows.start" class="space" :style="{ height: spacer(windowRows.start)+'px' }" aria-hidden="true"></div>
      <router-link v-for="{person, count} in displayed" :key="person.id" :to="{name:'catalog-person',params:{id:person.id}}" class="person-card">
        <div class="cover">
          <img v-if="covers[person.id]" :src="covers[person.id]" :alt="person.name+'封面'" loading="lazy" referrerpolicy="no-referrer" />
          <span v-else class="serif" aria-hidden="true">{{ person.name.charAt(0) }}</span>
        </div>
        <b>{{ person.name }} <small v-if="person.favorite" class="gold" aria-label="已收藏">♥</small></b>
        <small v-if="nativeName(person)" class="muted">{{ nativeName(person) }}</small>
        <small class="muted">{{ person.region === 'TW' ? '台灣' : '日本' }} · {{ person.categories.join('、') }}</small>
        <small>{{ count }} 張 · {{ person.works.length }} 本</small>
      </router-link>
      <div v-if="windowRows.after" class="space" :style="{ height: spacer(windowRows.after)+'px' }" aria-hidden="true"></div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue'
import { ageFromBirth } from '../image-analysis/profile-fields'
import { normalizeName, occupations, personNames, type Person } from './import'
import { catalogChanged, listPeople, personCounts, getPhoto } from './store'
defineOptions({name:'CatalogDirectory'})
const people=shallowRef<Person[]>([])
const counts=shallowRef(new Map<string,number>())
const error=ref('')
const query=ref(''),region=ref(''),occupation=ref(''),photoFilter=ref('')
const sortLabels={name:'姓名排序',young:'年齡由小至大',old:'年齡由大至小',visited:'最近瀏覽',updated:'最近更新',photos:'照片數量',works:'寫真作品數量',favorite:'收藏優先'}
const sort=ref<keyof typeof sortLabels>('name')
const favoriteOnly=ref(false)
const savedColumns=Number(localStorage.getItem('wp-people-columns'))
const columns=ref([2,3,4].includes(savedColumns) ? savedColumns : 3)
const grid=ref<HTMLElement>()
const screenWidth=ref(window.innerWidth)
const width=ref(Math.max(260,window.innerWidth-32))
const viewport=shallowRef({top:0,height:window.innerHeight})
const mobile=computed(()=>screenWidth.value<=760)
const gridColumns=computed(()=>mobile.value ? columns.value : Math.max(1,Math.floor((width.value+gap.value)/(155+gap.value))))
const gap=computed(()=>mobile.value ? 10 : 18)
const rowHeight=computed(()=>Math.ceil((width.value-gap.value*(gridColumns.value-1))/gridColumns.value*4/3)+87)
const rowPitch=computed(()=>rowHeight.value+gap.value)
const covers=shallowRef<Record<string,string>>({})
const nativeName=(p:Person)=>p.original!==p.name && p.original || p.english || ''
const indexed=computed(()=>people.value.map(person=>({person,names:personNames(person).map(normalizeName),
 count:counts.value.get(person.id) || 0,age:person.birth ? ageFromBirth(person.birth) : null})))
const filtered=computed(()=>{
  const needle=normalizeName(query.value)
  return indexed.value.filter(({person,names,count})=>
    (!needle||names.some(name=>name.includes(needle))) && (!region.value||person.region===region.value) &&
    (!occupation.value||person.categories.includes(occupation.value)) && (!favoriteOnly.value||person.favorite) &&
    (!photoFilter.value || (photoFilter.value==='has' ? count>0 : count===0)))
    .sort((a,b)=>{
      let delta=0
      if (sort.value==='young' || sort.value==='old') {
        delta=a.age===null ? Number(b.age!==null) : b.age===null ? -1 : (a.age-b.age)*(sort.value==='young'?1:-1)
      }
      if (sort.value==='photos') delta=b.count-a.count
      if (sort.value==='works') delta=b.person.works.length-a.person.works.length
      if (sort.value==='favorite') delta=Number(!!b.person.favorite)-Number(!!a.person.favorite)
      if (sort.value==='visited') delta=(b.person.visited || '').localeCompare(a.person.visited || '')
      if (sort.value==='updated') delta=b.person.updated.localeCompare(a.person.updated)
      return delta || a.person.name.localeCompare(b.person.name,'zh-Hant')
    })
})
const windowRows=computed(()=>{
  const total=Math.ceil(filtered.value.length/gridColumns.value)
  const start=Math.max(0,Math.min(total-1,Math.floor(viewport.value.top/rowPitch.value)-2))
  const end=Math.max(start,Math.min(total,Math.ceil((viewport.value.top+viewport.value.height)/rowPitch.value)+3))
  return {start,end,after:total-end}
})
const displayed=computed(()=>filtered.value.slice(windowRows.value.start*gridColumns.value,windowRows.value.end*gridColumns.value))
const spacer=(rows:number)=>rows*rowPitch.value-gap.value
let frame=0
function measure() {
  cancelAnimationFrame(frame)
  frame=requestAnimationFrame(()=>{
    screenWidth.value=window.innerWidth
    const rect=grid.value?.getBoundingClientRect()
    if (!rect?.width) return
    width.value=rect.width
    viewport.value={top:Math.max(0,-rect.top),height:window.innerHeight}
  })
}
function attach() {
  window.addEventListener('scroll',measure,{passive:true})
  window.addEventListener('resize',measure,{passive:true})
  measure()
}
function detach() {
  window.removeEventListener('scroll',measure)
  window.removeEventListener('resize',measure)
  cancelAnimationFrame(frame)
}
async function load() {
  try {
    const [records,photoCounts]=await Promise.all([listPeople(),personCounts()])
    people.value=records.filter(p=>!p.mergedInto)
    counts.value=photoCounts
    error.value=''
  } catch (e) {error.value=(e as Error).message}
}
onMounted(attach)
onActivated(()=>{attach();void load()})
onDeactivated(detach)
onBeforeUnmount(detach)
watch(catalogChanged,load)
watch(grid,measure,{flush:'post'})
watch([query,region,occupation,photoFilter,sort,favoriteOnly],async()=>{
  window.scrollTo({top:0,behavior:'instant'})
  viewport.value={top:0,height:window.innerHeight}
  await nextTick()
  measure()
})
watch(columns,n=>localStorage.setItem('wp-people-columns',String(n)))
watch(displayed,async(items,_,cleanup)=>{
  let live=true
  cleanup(()=>{live=false})
  covers.value={}
  const entries=await Promise.all(items.filter(({person,count})=>person.cover && count).map(async({person})=>{
    const cover=await getPhoto(person.cover!).catch(()=>undefined)
    return [person.id,cover?.thumb_url || ''] as const
  }))
  if (live) covers.value=Object.fromEntries(entries)
})
</script>
<style scoped>
.actions { margin:12px 0 }
.filters {display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;align-items:center}
.catalog-grid {display:grid; grid-template-columns:repeat(var(--columns),minmax(0,1fr));gap:var(--grid-gap); margin-top:12px}
.space {grid-column:1/-1}
.person-card {display:grid;gap:4px;min-width:0;height:var(--row-height);align-content:start;overflow:hidden}
.person-card :is(b,small) {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cover {aspect-ratio:3/4;display:grid;place-items:center;overflow:hidden;background:linear-gradient(140deg,var(--bg3),var(--bg));border:1px solid var(--line);border-radius:12px;color:var(--gold);font-size:32px}
.cover img {width:100%;height:100%;object-fit:cover}
@media(max-width:760px){.person-card{font-size:14px}}
</style>
