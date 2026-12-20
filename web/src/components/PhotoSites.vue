<template>
  <section>
    <div class="row">
      <button class="btn small primary" @click="editing=true">＋ 新增網頁</button>
      <button v-for="s in sites" :key="s.url" class="chip" @click="read(s.url)">{{ s.name }}</button>
      <button v-if="sites.length" class="btn small" @click="managing=!managing">{{ managing?'完成':'管理網頁' }}</button>
    </div>
    <div v-if="managing" v-for="s in sites" :key="s.url" class="row">
      <span class="muted address">{{ s.url }}</span>
      <button class="btn small danger" @click="remove(s)">移除</button>
    </div>
    <Modal :open="editing" title="新增網頁" @close="editing=false">
      <label class="field">公開網站或文章網址<input class="input" type="url" v-model.trim="url" placeholder="https://" /></label>
      <label class="field">名稱（選填）<input class="input" v-model.trim="name" maxlength="48" /></label>
      <p class="muted">書籤只存於此裝置，請勿輸入含有登入憑證的連結。{{ androidNative?'可在程式內看圖、縮放及點開站內文章。':'網頁版會在新分頁開啟原站。' }}</p>
      <template #footer><button class="btn primary" @click="save">儲存並開啟</button></template>
    </Modal>
  </section>
</template>
<script setup lang="ts">
import { ref, onActivated, watch } from 'vue'
import { catalogOwner } from '../people-catalog/store'
import { useApp } from '../stores/app'
import { androidNative } from '../android/platform'
import { siteUrl, openSite } from '../photo-browsing/sites'
import Modal from './Modal.vue'
type Site = {url:string;name:string}
const app = useApp()
const editing=ref(false), managing=ref(false), name=ref(''), url=ref('')
const sites=ref<Site[]>([])
function key(){return 'wp-photo-sites:'+catalogOwner.value}
function load(){
  try { sites.value=JSON.parse(localStorage.getItem(key()) || '[]').filter((s:Site)=>siteUrl(s.url)) }
  catch { sites.value=[] }
}
watch(catalogOwner,load,{immediate:true})
onActivated(load)
function commit(next:Site[]){
  try { localStorage.setItem(key(),JSON.stringify(next)); sites.value=next; return true }
  catch { app.toast('無法儲存網頁，請檢查裝置空間','error'); return false }
}
function remove(s:Site){
  if(confirm('移除網頁「'+s.name+'」？'))commit(sites.value.filter(item=>item.url!==s.url))
}
function read(link:string){openSite(link).catch(e=>app.toast(e.message,'error'))}
function save(){
  const link=siteUrl(url.value)
  if(!link || /token|secret|password|credential|signature|session|auth|api.?key|cookie/i.test(new URL(link).search+new URL(link).hash))
    return app.toast('請輸入不含憑證的公開 HTTPS 網址','error')
  const site={url:link,name:name.value || new URL(link).hostname}
  if(!commit([site,...sites.value.filter(s=>s.url!==link)]))return
  name.value=url.value=''
  editing.value=false
  read(link)
}
</script>
<style scoped>
section { margin: 12px 0 }
.address { overflow-wrap:anywhere; flex:1; min-width:0 }
.chip { max-width:100%; overflow:hidden; text-overflow:ellipsis }
</style>
