<template>
  <Modal :open="!!capture" title="確認匯入章節連結" @close="!busy&&emit('close')">
    <template v-if="capture">
      <p>{{ capture.title||'作品目錄' }} · {{ rows.length }} 個候選 · 已選 {{ chosen.length }}</p>
      <div class="row">
        <button class="btn small" @click="selectScope(true)">選取本段</button>
        <button class="btn small" @click="selectScope(false)">排除本段</button>
        <button class="btn small" @click="inRange.forEach(row=>row.selected=row.suggested)">採用自動辨識</button>
      </div>
      <div class="capture-options">
        <label>候選範圍起點<input v-model.number="first" step="1" min="1" type="number" class="input"></label>
        <label>候選範圍終點<input v-model.number="last" step="1" min="1" type="number" class="input"></label>
        <label>編號方式<select v-model="numbering" class="select"><option value="source">沿用來源章名</option><option value="sequence">依連結順序編號</option></select></label>
        <label>章節排列<select v-model="order" class="select"><option value="asc">由舊至新</option><option value="desc">由新至舊</option></select></label>
        <template v-if="numbering==='sequence'">
          <label>自訂起始章節<input v-model.number="start" class="input" min="0" step="1" type="number"></label>
          <label>自訂結束章節（選填）<input v-model.number="end" class="input" min="0" step="1" type="number"></label>
        </template>
        <label>預計總章節數（選填）<input v-model.number="expected" class="input" min="0" step="1" type="number"></label>
      </div>
      <p v-if="rangeError" role="alert">{{ rangeError }}</p>
      <div class="capture-rows">
        <article v-for="row in currentPage" :key="row.url">
          <label><input v-model="row.selected" type="checkbox"> {{ row.title }} <small v-if="!row.suggested" class="muted">待確認</small></label>
          <small class="muted">{{ pathLabel(row.url) }}</small>
          <input v-model.trim="row.custom" class="input" maxlength="120" :aria-label="'自訂章名 '+row.title" :placeholder="names.get(row.url)||'自訂章名'">
        </article>
      </div>
      <div v-if="pageCount>1" class="row">
        <button class="btn small" :disabled="page===0" @click="page--">上一段</button>
        <span>{{ page+1 }}／{{ pageCount }}</span>
        <button class="btn small" :disabled="page>=pageCount-1" @click="page++">下一段</button>
      </div>
      <button class="btn primary" :disabled="busy||!chosen.length||!!rangeError" @click="submit">確認匯入 {{ chosen.length }} 章</button>
    </template>
  </Modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Modal from '../components/Modal.vue'
import type { MangaCaptureResult } from '../android/platform'
import { captureNumber, type CaptureOptions } from './web-capture'

const props=defineProps<{capture?:MangaCaptureResult;busy:boolean}>()
const emit=defineEmits<{close:[];save:[options:CaptureOptions]}>()
const rows=ref<{url:string;title:string;suggested:boolean;selected:boolean;custom:string}[]>([])
const numbering=ref<'source'|'sequence'>('source'),order=ref<'asc'|'desc'>('asc')
const first=ref(1),last=ref(1),start=ref(1),end=ref<number|''>(''),expected=ref<number|''>(''),page=ref(0)
watch(()=>props.capture,capture=>{
  rows.value=[...new Map((capture?.links||[]).map(row=>[row.url,{...row,selected:row.suggested,custom:''}])).values()]
  first.value=1;last.value=rows.value.length||1;start.value=1;end.value=expected.value=''
  numbering.value='source';order.value='asc';page.value=0
})
const inRange=computed(()=>rows.value.slice(Math.max(0,first.value-1),Math.max(0,last.value)))
const chosen=computed(()=>inRange.value.filter(row=>row.selected))
const pageCount=computed(()=>Math.ceil(inRange.value.length/40))
const currentPage=computed(()=>inRange.value.slice(page.value*40,(page.value+1)*40))
watch([first,last],()=>{page.value=0})
const validCount=(value:number)=>Number.isSafeInteger(value)&&value>=0&&value<=100_000
const rangeError=computed(()=>{
  if(!validCount(first.value)||!validCount(last.value)||first.value<1||last.value<first.value)return '請輸入有效的候選範圍。'
  if(expected.value!==''&&!validCount(expected.value))return '預計章節數需為有效整數。'
  if(numbering.value!=='sequence')return ''
  if(!validCount(start.value))return '起始章節需為有效整數。'
  if(end.value!==''&&(!validCount(end.value)||end.value!==start.value+chosen.value.length-1))
    return '起始至結束章節的數量需與已選的實際連結數一致。'
  return ''
})
const numbers=computed(()=>new Map(chosen.value.map((row,index)=>[row.url,numbering.value==='sequence'
  ?start.value+(order.value==='desc'?chosen.value.length-index-1:index):captureNumber(row.title)])))
const names=computed(()=>new Map(chosen.value.map(row=>[row.url,numbering.value==='sequence'?'第'+numbers.value.get(row.url)+'話':row.title])))
function selectScope(value:boolean){inRange.value.forEach(row=>row.selected=value)}
function pathLabel(url:string){try {return new URL(url).pathname} catch {return ''}}
function submit(){
  const chapters=chosen.value.map(row=>({url:row.url,title:row.title,number:numbering.value==='sequence'?numbers.value.get(row.url):undefined,
    custom:row.custom||(numbering.value==='sequence'?names.value.get(row.url):undefined)}))
  emit('save',{chapters,order:order.value,expected:expected.value===''?undefined:expected.value})
}
</script>

<style scoped>
.capture-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0}
.capture-options label,.capture-rows article{display:grid;gap:4px;min-width:0}
.capture-rows{max-height:34vh;overflow:auto;margin-bottom:12px;overscroll-behavior:contain}
.capture-rows article{border-top:1px solid var(--line);padding:8px 0;overflow-wrap:anywhere}
</style>
