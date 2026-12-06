<template>
  <aside v-if="round && (searchState.running || round.status==='paused')" class="global-status panel" aria-label="全站搜尋進度">
    <RouterLink to="/discovery" class="gold">{{ searchState.running ? '搜尋中' : '搜尋已暫停' }} {{ round.keys.length }}/{{ round.settings.target }}</RouterLink>
    <span v-if="searchState.working" class="muted small">{{ searchState.working.query }} · {{ searchState.working.locale }} / {{ searchState.working.country }} · {{ sourceNames[searchState.working.source] }}</span>
    <small>任務 {{ round.records.length }} · 原始 {{ totals.raw }} · 重複 {{ totals.duplicates }} · 請求 {{ totals.calls }} 次</small>
    <small v-if="lastError" class="muted">{{ lastError }}</small>
    <button v-if="searchState.running" class="chip" @click="stopRound('paused')">暫停</button>
    <button v-if="searchState.running" class="chip" @click="stopRound()">停止</button>
    <button v-else class="chip" @click="resumeRound">繼續</button>
  </aside>
</template>
<script setup lang="ts">
import { computed,onMounted,onBeforeUnmount,watch } from 'vue'
import { useRoute,useRouter } from 'vue-router'
import { authState } from '../api'
import { sb } from '../sb'
import { searchState,openSearchMemory,resumeRound,stopRound } from '../global-search/engine'
import { sourceNames } from '../global-search/plan'
const round=computed(()=>searchState.rounds[searchState.current])
const totals=computed(()=>(round.value?.records||[]).reduce((a,r)=>({raw:a.raw+r.raw,
  duplicates:a.duplicates+(r.excluded['重複圖片']||0),calls:a.calls+r.calls}),{raw:0,duplicates:0,calls:0}))
const lastError=computed(()=>{
  const rows=round.value?.records||[]
  return rows[rows.length-1]?.error||''
})
const route=useRoute(), router=useRouter()
let initial=true
const openedHome=/^(?:#\/?)?$/.test(location.hash)
function routeKey(owner:string) { return 'wp-v8-route:'+owner }
watch(()=>route.fullPath,path=>{
  if (sessionStorage.getItem('wp-private')==='1' || initial || !searchState.owner || !authState.isOwner || path.includes('access_token') || path.includes('code=')) return
  try { localStorage.setItem(routeKey(searchState.owner),path) } catch { /* 裝置儲存不可用 */ }
})
watch(()=>authState.isOwner,async(owner)=> {
  if (!owner) { await openSearchMemory(''); return }
  const {data}=await sb.auth.getSession()
  if (authState.isOwner) {
    const id=data.session?.user.id||''
    await openSearchMemory(id)
    // 等路由讀完使用者指定的網址，避免把初始的空路由誤判成首頁。
    await router.isReady()
    if (initial && openedHome && authState.isOwner && id && route.fullPath==='/') {
      try {
        const previous=localStorage.getItem(routeKey(id))||''
        if (/^\/(?!\/)/.test(previous) && router.resolve(previous).matched[0]?.path!=='/:pathMatch(.*)*') await router.replace(previous)
      } catch { /* 裝置儲存不可用 */ }
    }
    initial=false
  }
},{immediate:true})
const onClose=()=>stopRound('paused')
onMounted(()=>window.addEventListener('pagehide',onClose))
onBeforeUnmount(()=>{window.removeEventListener('pagehide',onClose);onClose()})
</script>
<style scoped>
.global-status { position:fixed; z-index:230; inset:auto 8px max(64px,env(safe-area-inset-bottom)) auto; max-width:min(94vw,30rem);
 display:flex; align-items:center; flex-wrap:wrap; padding:5px 8px; gap:6px; font-size:.85rem; }
</style>
