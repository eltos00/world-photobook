<template>
  <Modal :open="!!person" :title="'自訂人物封面 · '+(person?.name || '')" @close="$emit('close')">
    <p class="muted">可選擇已確認的人物相簿照片，或上傳你有權使用的圖片。</p>
    <label class="field">上傳圖片<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" :disabled="busy" @change="upload" /></label>
    <div v-if="photos.length" class="cover-grid">
      <button v-for="photo in photos" :key="photo.id" class="btn" :disabled="busy" @click="choose(photo)">
        <img :src="photo.thumb_url" :alt="photo.title" loading="lazy" referrerpolicy="no-referrer" />設為封面
      </button>
    </div>
    <p v-if="status" role="status">{{ status }}</p>
  </Modal>
</template>
<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'
import Modal from '../components/Modal.vue'
import { uploadedCover } from './cover-search'
import { personPhotos, updatePerson, type Photo } from './store'
import type { Person } from './import'
const props=defineProps<{person?:Person}>()
const emit=defineEmits<{close:[]}>()
const photos=shallowRef<Photo[]>([])
const busy=ref(false),status=ref('')
watch(()=>props.person,async(person,_,cleanup)=>{
  let live=true
  cleanup(()=>{live=false})
  photos.value=[];status.value=''
  if(!person) return
  try {const result=await personPhotos(person.id);if(live) photos.value=result}
  catch(error){if(live) status.value=(error as Error).message}
})
async function store(operation:()=>Promise<unknown>) {
  busy.value=true
  try {await operation();emit('close')}
  catch(error){status.value=(error as Error).message}
  finally{busy.value=false}
}
function upload(event:Event){
  const file=(event.target as HTMLInputElement).files?.[0]
  const person=props.person
  if (file && person) void store(async()=>{
    const cover=await uploadedCover(person.id,file)
    await updatePerson(person.id,{cover:null,coverLocked:true,catalogCover:cover})
  })
}
function choose(photo:Photo){
  const person=props.person
  if(person) void store(()=>updatePerson(person.id,{cover:photo.id,coverLocked:true}))
}
</script>
<style scoped>
.cover-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(105px,1fr));gap:8px}
.cover-grid button{display:grid;gap:4px}.cover-grid img{width:100%;aspect-ratio:3/4;object-fit:cover;object-position:center 25%}
</style>
