<template>
  <div class="page">
    <div v-if="err" class="empty"><div class="serif">{{ err }}</div></div>
    <template v-if="a">
      <div class="top">
        <div class="cover-wrap"><Cover web-album :album="a" ratio="3 / 4" :width="900" /></div>
        <div class="info">
          <div class="eyebrow">{{ a.source_name }}</div>
          <h1 class="serif">{{ a.title_zh || a.title }}</h1>
          <div v-if="a.title_zh" class="muted orig">{{ a.title }} <span v-if="a.title_zh_pending" class="badge warn">AI 翻譯待確認</span></div>
          <div v-else-if="a.title_original && a.title_original !== a.title" class="muted orig">{{ a.title_original }}</div>
          <router-link v-if="a.person" :to="`/person/${a.person.id}`" class="person-link">
            <Icon name="user" :size="16" /> {{ a.person.name_zh || a.person.name_original }}
            <span v-if="a.person.name_original && a.person.name_original !== a.person.name_zh" class="muted">（{{ a.person.name_original }}）</span>
          </router-link>
          <dl class="facts">
            <div><dt>免費狀態</dt><dd><FreeBadge :status="a.free_status" /></dd></div>
            <div><dt>國家／地區</dt><dd>{{ a.country ? app.countryName(a.country) : '未確認' }}</dd></div>
            <div v-if="a.shoot_location"><dt>拍攝地點</dt><dd>{{ a.shoot_location }}</dd></div>
            <div><dt>發布日期</dt><dd>{{ a.published_at ? String(a.published_at).slice(0, 10) : '未知' }}</dd></div>
            <div><dt>照片數量</dt><dd>{{ a.photo_count ?? '未知' }}</dd></div>
            <div v-if="a.photographer"><dt>攝影／作者</dt><dd>{{ a.photographer }}</dd></div>
            <div v-if="a.license"><dt>授權</dt><dd><a v-if="a.license_url" :href="a.license_url" target="_blank" rel="noopener noreferrer" class="gold">{{ a.license }}</a><span v-else>{{ a.license }}</span></dd></div>
            <div><dt>年齡確認</dt><dd><span class="badge" :class="a.age_status === 'confirmed_adult' ? 'ok' : 'warn'">{{ a.age_status === 'confirmed_adult' ? '已確認成年' : '尚未確認' }}</span></dd></div>
            <div><dt>連結狀態</dt><dd><span class="badge" :class="{ ok: a.link_status === 'ok', bad: a.link_status === 'broken', warn: a.link_status === 'temp_fail' }">{{ linkName[a.link_status] }}</span>
              <span v-if="a.last_verified_at" class="muted small"> {{ a.last_verified_at.slice(0, 16).replace('T', ' ') }}</span></dd></div>
            <div><dt>收錄日期</dt><dd>{{ a.collected_at?.slice(0, 10) }}</dd></div>
          </dl>
          <div class="cats"><router-link v-for="c in a.categories" :key="c" :to="`/browse?category=${c}`" class="chip">{{ app.catName(c) }}</router-link></div>
          <div v-if="a.review_status === 'pending_review'" class="panel notice">
            <Icon name="shield" :size="18" />
            <div>此相簿屬於敏感服裝類別且人物年齡尚未確認，因此不會出現在一般列表。請由公開資料（官方簡介、維基資料等）確認人物已成年後再公開。
              <div class="row" style="margin-top:10px"><button class="btn small primary" @click="approve">確認成年並公開</button><button class="btn small danger" @click="hide">隱藏此相簿</button></div>
            </div>
          </div>
          <div class="actions">
            <button v-if="a.display_allowed" class="btn primary" @click="view(a.history?.last_index || 0)">
              <Icon name="play" :size="16" />{{ a.history?.last_index ? `繼續瀏覽（第 ${a.history.last_index + 1} 張）` : '開始瀏覽' }}
            </button>
            <SourceWebLink :url="a.url" :primary="!a.display_allowed" @open="markOpen" />
            <FavButton :id="a.id" :on="!!a.favorite" big @change="v => (a.favorite = v ? {} : null)" />
            <button class="btn" @click="folderOpen = true"><Icon name="folder" :size="16" />加入資料夾</button>
          </div>
          <p v-if="!a.display_allowed" class="muted small">此相簿沒有站內展示授權，系統不會以代理方式繞過原站圖片限制，請於原始網站瀏覽。</p>
          <div v-if="a.links.length > 1" class="links">
            <div class="muted small">其他合法來源：</div>
            <a v-for="l in a.links" :key="l.url" :href="l.url" target="_blank" rel="noopener noreferrer" class="chip" :title="l.url">{{ l.name || '來源' }} · {{ shortUrl(l.url) }}</a>
          </div>
          <div class="tools row">
            <button class="btn small" :disabled="checking" @click="checkLink"><Icon name="refresh" :size="14" />{{ checking ? '檢查中…' : '檢查連結' }}</button>
            <button class="btn small" @click="coverOpen=true"><Icon name="image" :size="14" />自訂封面</button>
            <button class="btn small" @click="editOpen = true"><Icon name="tag" :size="14" />編輯分類與資訊</button>
            <button v-if="aiOn" class="btn small" @click="translate"><Icon name="sparkle" :size="14" />AI 翻譯標題</button>
          </div>
          <p v-if="a.description" class="desc muted">{{ a.description }}</p>
        </div>
      </div>
      <Shelf v-if="related.length" title="相關寫真推薦" :items="related" />
    </template>

    <Modal :open="editOpen" title="編輯寫真資訊" @close="editOpen = false">
      <label class="field">中文翻譯名稱<input v-model="ed.title_zh" class="input" /></label>
      <div class="field">寫真類型<div class="chips wrap"><button v-for="c in app.meta?.categories || []" :key="c.key" class="chip" :class="{ on: ed.categories.includes(c.key) }" @click="toggleCat(c.key)">{{ c.zh }}</button></div></div>
      <div class="grid2">
        <label class="field">人物國籍／活動地區<select v-model="ed.country" class="select"><option value="">未確認</option><option v-for="c in app.meta?.countries || []" :key="c.key" :value="c.key">{{ c.zh }}</option></select></label>
        <label class="field">拍攝地點（與國籍分開）<input v-model="ed.shoot_location" class="input" placeholder="例如：沖繩、峇里島" /></label>
        <label class="field">免費狀態<select v-model="ed.free_status" class="select"><option v-for="(v, k) in app.meta?.free_status || {}" :key="k" :value="k">{{ v }}</option></select></label>
        <label class="field">發布日期<input v-model="ed.published_at" class="input" placeholder="YYYY-MM-DD" /></label>
      </div>
      <label class="check"><input v-model="ed.confirm_adult" type="checkbox" />已由公開資料確認人物為成年人</label>
      <template #footer>
        <button class="btn danger" @click="removeAlbum">刪除索引</button>
        <span class="spacer" />
        <button class="btn" @click="editOpen = false">取消</button>
        <button class="btn primary" @click="saveEdit">儲存</button>
      </template>
    </Modal>
    <Modal :open="coverOpen" title="自訂相簿封面" @close="coverOpen=false">
      <p class="muted small">自訂封面只會保存在此裝置的瀏覽器。</p>
      <label class="field">選取封面照片<input type="file" :accept="acceptedPhotoFiles" :disabled="coverBusy" @change="pickCustomCover" /></label>
      <button class="btn small" :disabled="coverBusy" @click="saveCustomCover()">恢復原本封面</button>
      <p v-if="coverError" role="alert">{{ coverError }}</p>
    </Modal>
    <FolderPicker :open="folderOpen" :album-id="a?.id || 0" @close="folderOpen = false" @saved="load" />
  </div>
</template>
<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Cover from '../components/Cover.vue'
import FreeBadge from '../components/FreeBadge.vue'
import FavButton from '../components/FavButton.vue'
import FolderPicker from '../components/FolderPicker.vue'
import Icon from '../components/Icon.vue'
import Modal from '../components/Modal.vue'
import Shelf from '../components/Shelf.vue'
import SourceWebLink from '../components/SourceWebLink.vue'
import { get, patch, post } from '../api'
import { useApp } from '../stores/app'
import { catalogOwner } from '../people-catalog/store'
import { acceptedPhotoFiles, changeWebAlbumCover } from '../photo-browsing/device-albums'
const props = defineProps<{ id: string }>()
const app = useApp()
const router = useRouter()
const a = ref<any>(null)
const err = ref('')
const related = ref<any[]>([])
const checking = ref(false)
const editOpen = ref(false)
const folderOpen = ref(false)
const coverOpen = ref(false), coverBusy = ref(false), coverError = ref('')
async function saveCustomCover(file?: File) {
  coverBusy.value = true
  coverError.value = ''
  try {
    await changeWebAlbumCover(catalogOwner.value, Number(props.id), file)
    coverOpen.value = false
    app.toast(file ? '已更新自訂封面' : '已恢復原本封面')
  } catch { coverError.value = '無法儲存封面，請確認檔案可開啟及裝置空間充足。' }
  finally { coverBusy.value = false }
}
function pickCustomCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void saveCustomCover(file)
}
const aiOn = ref(false)
const linkName: Record<string, string> = { ok: '正常', broken: '已失效', temp_fail: '暫時無法連線', unchecked: '尚未檢查' }
const ed = reactive({ title_zh: '', categories: [] as string[], country: '', shoot_location: '', free_status: '', published_at: '', confirm_adult: false })
function shortUrl(u: string) { try { const x = new URL(u); return decodeURIComponent(x.pathname.split('/').filter(Boolean).pop() || x.hostname).slice(0, 28) } catch { return u.slice(0, 28) } }
async function load() {
  err.value = ''
  try {
    a.value = await get(`/albums/${props.id}`)
    Object.assign(ed, { title_zh: a.value.title_zh, categories: [...a.value.categories], country: a.value.country, shoot_location: a.value.shoot_location,
      free_status: a.value.free_status, published_at: a.value.published_at, confirm_adult: a.value.age_status === 'confirmed_adult' })
    get(`/albums/${props.id}/related`).then(r => (related.value = r.items))
  } catch (e: any) { err.value = e.message }
}
watch(() => props.id, load, { immediate: true })
get('/ai').then(r => (aiOn.value = !!r.enabled)).catch(() => {})
function view(i: number) { router.push({ name: 'viewer', params: { id: props.id }, query: { i: String(i) } }) }
function markOpen() { post(`/albums/${props.id}/history`, { index: 0, open: true }).catch(() => {}) }
async function checkLink() {
  checking.value = true
  try { const r = await post(`/albums/${props.id}/check-link`); a.value.link_status = r.link_status; a.value.last_verified_at = r.last_verified_at; app.toast('連結狀態：' + linkName[r.link_status]) }
  finally { checking.value = false }
}
function toggleCat(k: string) { const i = ed.categories.indexOf(k); i >= 0 ? ed.categories.splice(i, 1) : ed.categories.push(k) }
async function saveEdit() {
  try { a.value = await patch(`/albums/${props.id}`, { ...ed }); editOpen.value = false; app.toast('已儲存') } catch (e: any) { app.toast(e.message, 'error') }
}
async function approve() {
  try { a.value = await patch(`/albums/${props.id}`, { review_status: 'visible', confirm_adult: true }); app.toast('已公開') } catch (e: any) { app.toast(e.message, 'error') }
}
async function hide() { a.value = await patch(`/albums/${props.id}`, { review_status: 'hidden' }); app.toast('已隱藏') }
async function removeAlbum() {
  if (!confirm('確定要刪除此相簿索引？（收藏會保留快照）')) return
  try { await app.deleteAlbumIndex(Number(props.id)); router.back() }
  catch (e) { app.toast((e as Error).message, 'error') }
}
async function translate() {
  try { const r = await post(`/ai/translate/${props.id}`); a.value.title_zh = r.title_zh; a.value.title_zh_pending = 1; app.toast('AI 翻譯完成（待確認）') }
  catch (e: any) { app.toast(e.message, 'error') }
}
</script>
<style scoped>
.top { display: grid; grid-template-columns: minmax(260px, 440px) 1fr; gap: clamp(20px, 4vw, 56px); margin-top: 10px; }
.cover-wrap { border-radius: 18px; overflow: hidden; border: 1px solid var(--line-strong); box-shadow: var(--shadow); align-self: start; position: sticky; top: 130px; }
h1 { margin: 6px 0 4px; font-size: clamp(24px, 3vw, 38px); font-weight: 500; line-height: 1.25; }
.orig { font-size: 14px; }
.person-link { display: inline-flex; gap: 6px; align-items: center; color: var(--gold); margin: 12px 0 4px; font-size: 16px; }
.facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px 20px; margin: 18px 0; }
.facts dt { font-size: 12px; color: var(--muted); }
.facts dd { margin: 2px 0 0; }
.cats { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
.actions { display: flex; gap: 10px; flex-wrap: wrap; margin: 18px 0 8px; }
.links { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 12px; }
.tools { margin-top: 16px; }
.desc { margin-top: 18px; font-size: 14px; white-space: pre-line; }
.notice { display: flex; gap: 10px; font-size: 14px; border-color: rgba(230,170,90,.5); margin: 14px 0; }
.small { font-size: 12.5px; }
.wrap { flex-wrap: wrap; }
@media (max-width: 860px) { .top { grid-template-columns: 1fr; } .cover-wrap { position: static; max-width: 420px; } .actions .btn { flex: 1 1 140px; } .actions :deep(.source-link) { flex: 1 1 100%; } }
</style>
