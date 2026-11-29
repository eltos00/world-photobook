<template>
  <div class="page">
    <div v-if="err" class="empty"><div class="serif">{{ err }}</div></div>
    <template v-if="p">
      <div class="head">
        <div class="avatar"><img v-if="p.cover_url || p.latest_cover" :src="p.cover_url || p.latest_cover" referrerpolicy="no-referrer" alt="" /><span v-else class="serif">{{ (p.name_zh || p.name_en || '?').charAt(0) }}</span></div>
        <div class="info">
          <div class="eyebrow">PROFILE</div>
          <h1 class="serif">{{ p.name_zh || p.name_original }}</h1>
          <div class="names muted">
            <span v-if="p.name_original && p.name_original !== p.name_zh">原文：{{ p.name_original }}</span>
            <span v-if="p.name_en">英文：{{ p.name_en }}</span>
          </div>
          <div v-if="p.name_zh_source === 'original'" class="muted small">無正式中文譯名，保留原文</div>
          <div v-else-if="p.name_zh_source === 'machine'" class="badge warn">中文名稱為機器翻譯</div>
          <div v-if="otherAliases.length" class="muted small">其他藝名／別名：{{ otherAliases.join('、') }}</div>
          <div class="row facts">
            <span v-if="p.nationality" class="badge">國籍：{{ app.countryName(p.nationality) }}</span>
            <span v-if="p.active_region" class="badge">活動地區：{{ p.active_region }}</span>
            <span v-if="p.profession" class="badge">{{ p.profession }}</span>
            <span class="badge" :class="p.age_status === 'confirmed_adult' ? 'ok' : 'warn'">{{ p.age_status === 'confirmed_adult' ? '已確認成年' : '年齡未確認' }}</span>
            <span class="badge free">已收錄 {{ p.album_total }} 套</span>
            <a v-if="p.wikidata_id" class="badge" :href="`https://www.wikidata.org/wiki/${p.wikidata_id}`" target="_blank" rel="noopener noreferrer">Wikidata {{ p.wikidata_id }}</a>
          </div>
          <div class="row">
            <button class="btn" :class="{ primary: !p.following }" @click="toggleFollow">{{ p.following ? '已追蹤' : '追蹤' }}</button>
            <FavButton type="person" :id="p.id" :on="p.fav" big />
            <button class="btn" @click="editOpen = true">編輯資料</button>
          </div>
          <div v-if="p.needs_review || p.same_name.length" class="panel notice">
            <b>同名人物確認</b>
            <p class="muted small">系統不使用臉部辨識。若下列人物與此人是同一人，可合併；若此頁混入不同人物的相簿，可勾選後分離。</p>
            <div v-for="s in p.same_name" :key="s.id" class="row">
              <router-link :to="`/person/${s.id}`" class="gold">{{ s.name_zh || s.name_original }}（{{ app.countryName(s.nationality) || '國籍未知' }}）</router-link>
              <button class="btn small" @click="merge(s.id)">合併到此人物</button>
            </div>
            <div class="row"><button class="btn small" :class="{ primary: splitMode }" @click="splitMode = !splitMode">{{ splitMode ? '取消選取' : '選取相簿以分離' }}</button>
              <button v-if="splitMode" class="btn small primary" :disabled="!picked.length" @click="split">分離 {{ picked.length }} 套為新人物</button>
              <button v-if="p.needs_review" class="btn small" @click="markReviewed">確認無誤</button></div>
          </div>
        </div>
      </div>
      <div class="row pbtools">
        <button class="btn primary small" :disabled="building" @click="autoBuild"><Icon name="sparkle" :size="14" />{{ building ? '整理中…' : '自動建立寫真集' }}</button>
        <button class="btn small" @click="builderOpen = true">自訂寫真集</button>
        <button class="btn small" :disabled="harvesting" @click="harvest">{{ harvesting ? '蒐集中…' : '蒐集公開照片' }}</button>
      </div>
      <div class="tabs">
        <button v-for="t in tabs" :key="t.k" :class="{ on: tab === t.k }" @click="setTab(t.k)">{{ t.n }} <small>{{ t.c }}</small></button>
      </div>
      <template v-if="tab === 'official'">
        <div v-if="splitMode" class="pick">
          <label v-for="a in p.albums" :key="a.id" class="check"><input v-model="picked" type="checkbox" :value="a.id" />{{ a.title }}</label>
        </div>
        <template v-else>
          <div v-for="y in years" :key="y.year" class="year">
            <div class="y serif">{{ y.year }}</div>
            <AlbumGrid :items="y.items" :show-modes="false" />
          </div>
          <div v-if="!p.albums.length" class="empty">尚無原始寫真集。可使用「自動建立寫真集」把公開授權攝影作品整理成虛擬寫真集。</div>
        </template>
      </template>
      <div v-else-if="tab === 'virtual'" class="books">
        <PhotobookCard v-for="b in p.photobooks" :key="b.id" :b="b" />
        <div v-if="!p.photobooks.length" class="empty">尚無虛擬寫真集。</div>
      </div>
      <template v-else>
        <div class="pgrid">
          <a v-for="ph in photos" :key="ph.id" :href="ph.page_url || ph.image_url" target="_blank" rel="noopener noreferrer" class="pcell" :title="`${ph.photographer || ''} · ${ph.license_name}`">
            <img :src="(ph.thumb_url || ph.image_url).replace(/\/\d+px-/, '/400px-')" loading="lazy" referrerpolicy="no-referrer" alt="" />
          </a>
        </div>
        <div v-if="!photos.length" class="empty">尚無已確認身分且具展示授權的照片。按「蒐集公開照片」從 Wikimedia Commons 取得此人物的公開授權作品（依公開署名資料，不使用臉部辨識）。</div>
        <div class="muted small" style="margin-top:10px">共 {{ photoTotal }} 張；照片分析與畫質篩選在雲端背景進行。</div>
      </template>
    </template>
    <PhotobookBuilder :open="builderOpen" :person="p" @close="builderOpen = false" @built="onBuilt" />
    <Modal :open="editOpen" title="編輯人物資料" @close="editOpen = false">
      <div class="grid2">
        <label class="field">中文姓名<input v-model="ed.name_zh" class="input" /></label>
        <label class="field">原文姓名<input v-model="ed.name_original" class="input" /></label>
        <label class="field">英文姓名<input v-model="ed.name_en" class="input" /></label>
        <label class="field">國籍<select v-model="ed.nationality" class="select"><option value="">未確認</option><option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select></label>
        <label class="field">活動地區<input v-model="ed.active_region" class="input" /></label>
        <label class="field">公開職業資訊<input v-model="ed.profession" class="input" /></label>
      </div>
      <label class="field">其他藝名／別名（每行一個）<textarea v-model="ed.aliases" class="textarea" /></label>
      <label class="check"><input v-model="ed.confirm_adult" type="checkbox" />已由公開資料確認為成年人</label>
      <template #footer><button class="btn" @click="editOpen = false">取消</button><button class="btn primary" @click="save">儲存</button></template>
    </Modal>
  </div>
</template>
<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AlbumGrid from '../components/AlbumGrid.vue'
import FavButton from '../components/FavButton.vue'
import Modal from '../components/Modal.vue'
import Icon from '../components/Icon.vue'
import PhotobookBuilder from '../components/PhotobookBuilder.vue'
import PhotobookCard from '../components/PhotobookCard.vue'
import { del, get, patch, post } from '../api'
import { useApp } from '../stores/app'
const props = defineProps<{ id: string }>()
const app = useApp()
const router = useRouter()
const p = ref<any>(null)
const err = ref('')
const editOpen = ref(false)
const splitMode = ref(false)
const picked = ref<number[]>([])
const ed = reactive<any>({})
const tab = ref('official')
const photos = ref<any[]>([]); const photoTotal = ref(0)
const builderOpen = ref(false); const building = ref(false); const harvesting = ref(false)
const tabs = computed(() => [
  { k: 'official', n: '官方寫真集', c: p.value?.album_total ?? '' }, { k: 'virtual', n: '系統虛擬寫真集', c: p.value?.photobook_count ?? '' },
  { k: 'photos', n: '全部合法展示照片', c: p.value?.photo_count ?? '' }, { k: 'latest', n: '最新新增照片', c: '' }])
async function setTab(k: string) {
  tab.value = k
  if (k === 'photos' || k === 'latest') { const r = await get(`/people/${props.id}/photos`, { sort: k === 'latest' ? 'added' : 'newest' }); photos.value = r.items; photoTotal.value = r.total }
}
async function autoBuild() {
  building.value = true
  try {
    const r = await post('/photobooks/build', { person_id: p.value.id, theme: '公開攝影精選', target_count: 30, mode: 'dynamic' })
    if (!r.created) app.toast('目前合格照片不足，請先「蒐集公開照片」並等待分析完成', 'error')
    else { app.toast(`已建立 ${r.created} 冊（${r.photos} 張）`); onBuilt(r) }
  } catch (e: any) { app.toast(e.message, 'error') } finally { building.value = false }
}
function onBuilt(r: any) { builderOpen.value = false; load(); if (r.ids?.[0]) router.push(`/photobook/${r.ids[0]}`) }
async function harvest() {
  harvesting.value = true
  try { const r = await post(`/people/${props.id}/discover-photos`); app.toast(r.message || `新增 ${r.added} 張照片，已分析 ${r.analyzed} 張，其餘在背景分析`); await load(); if (tab.value !== 'official') setTab(tab.value) }
  catch (e: any) { app.toast(e.message, 'error') } finally { harvesting.value = false }
}
const otherAliases = computed(() => (p.value?.aliases || []).filter((a: string) => ![p.value.name_zh, p.value.name_original, p.value.name_en].includes(a)).slice(0, 12))
const years = computed(() => {
  const m: Record<string, any[]> = {}
  for (const a of p.value?.albums || []) (m[(a.published_at || a.collected_at || '').slice(0, 4) || '未知'] ||= []).push(a)
  return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0])).map(([year, items]) => ({ year, items }))
})
async function load() {
  try {
    p.value = await get(`/people/${props.id}`)
    Object.assign(ed, { ...p.value, aliases: (p.value.aliases || []).join('\n'), confirm_adult: p.value.age_status === 'confirmed_adult' })
  } catch (e: any) { err.value = e.message }
}
watch(() => props.id, load, { immediate: true })
async function toggleFollow() {
  if (p.value.following) await del(`/follows/${p.value.id}`); else await post(`/follows/${p.value.id}`)
  p.value.following = !p.value.following
  app.toast(p.value.following ? '已追蹤，新寫真會出現在首頁' : '已取消追蹤')
}
async function save() {
  p.value = await patch(`/people/${props.id}`, { ...ed, aliases: String(ed.aliases).split('\n').map((s: string) => s.trim()).filter(Boolean) })
  editOpen.value = false; app.toast('已儲存')
}
async function merge(other: number) { if (confirm('確定這兩位是同一人並合併？')) { p.value = await post(`/people/${props.id}/merge`, { other_id: other }); app.toast('已合併') } }
async function split() {
  const name = prompt('新人物名稱', p.value.name_zh) || p.value.name_zh
  const r = await post(`/people/${props.id}/split`, { album_ids: picked.value, name })
  splitMode.value = false; picked.value = []; app.toast('已分離'); router.push(`/person/${r.new_person_id}`)
}
async function markReviewed() { p.value = await patch(`/people/${props.id}`, { needs_review: false }) }
</script>
<style scoped>
.head { display: grid; grid-template-columns: 180px 1fr; gap: 28px; align-items: start; margin-top: 10px; }
.avatar { width: 180px; height: 240px; border-radius: 16px; overflow: hidden; border: 1px solid var(--line-strong); background: var(--bg3); display: grid; place-items: center; font-size: 60px; color: var(--gold); }
.avatar img { width: 100%; height: 100%; object-fit: cover; }
h1 { margin: 4px 0; font-size: clamp(26px, 3.4vw, 42px); font-weight: 500; }
.names { display: flex; gap: 16px; flex-wrap: wrap; }
.facts { margin: 14px 0; }
.info { display: grid; gap: 8px; }
.sec { margin: 34px 0 14px; font-weight: 500; }
.year { margin-bottom: 10px; }
.y { color: var(--gold); font-size: 20px; margin-bottom: 10px; border-bottom: 1px solid var(--line); padding-bottom: 6px; }
.notice { display: grid; gap: 8px; margin-top: 14px; }
.small { font-size: 12.5px; }
.pick { display: grid; gap: 8px; }
.pbtools { margin: 26px 0 6px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin: 10px 0 18px; overflow-x: auto; }
.tabs button { background: none; border: 0; padding: 12px 14px; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; white-space: nowrap; }
.tabs button.on { color: var(--gold); border-bottom-color: var(--gold); }
.tabs small { margin-left: 4px; }
.books { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 20px 16px; }
.pgrid { columns: 5 180px; column-gap: 10px; }
.pcell { display: block; margin-bottom: 10px; border-radius: 8px; overflow: hidden; break-inside: avoid; }
.pcell img { width: 100%; display: block; }
@media (max-width: 700px) { .head { grid-template-columns: 1fr; } .avatar { width: 130px; height: 170px; } }
</style>
