<template>
  <Modal :open="open" title="加入收藏資料夾" width="440px" @close="$emit('close')">
    <div class="list">
      <button class="item" :class="{ on: sel === null }" @click="sel = null"><Icon name="heart" :size="16" />未分類</button>
      <button v-for="f in folders" :key="f.id" class="item" :class="{ on: sel === f.id }" @click="sel = f.id"><Icon name="folder" :size="16" />{{ f.name }}<span class="muted">{{ f.count }}</span></button>
    </div>
    <div class="row"><input v-model="newName" class="input" style="flex:1" placeholder="新資料夾名稱" @keyup.enter="create" /><button class="btn" @click="create">建立</button></div>
    <label class="field">標籤（以逗號分隔）<input v-model="tags" class="input" placeholder="例如：精選, 夏季" /></label>
    <template #footer><button class="btn" @click="$emit('close')">取消</button><button class="btn primary" @click="save">儲存</button></template>
  </Modal>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import { get, post } from '../api'
import { useApp } from '../stores/app'
const props = defineProps<{ open: boolean; albumId: number }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const app = useApp()
const folders = ref<any[]>([])
const sel = ref<number | null>(null)
const newName = ref('')
const tags = ref('')
watch(() => props.open, async o => { if (o) folders.value = (await get('/folders')).items })
async function create() {
  if (!newName.value.trim()) return
  const r = await post('/folders', { name: newName.value.trim() })
  newName.value = ''
  folders.value = (await get('/folders')).items
  sel.value = r.id
}
async function save() {
  await post('/favorites', { type: 'album', id: props.albumId, folder_id: sel.value, tags: tags.value.split(/[,，]/).map(s => s.trim()).filter(Boolean) })
  app.toast('已加入收藏'); emit('saved'); emit('close')
}
</script>
<style scoped>
.list { display: grid; gap: 6px; max-height: 280px; overflow: auto; }
.item { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: transparent; cursor: pointer; text-align: left; }
.item span { margin-left: auto; }
.item.on { border-color: var(--gold); color: var(--gold); }
</style>
