<template>
  <button class="fav" :class="{ on: state, big }" :aria-pressed="state" :title="state ? '取消收藏' : '收藏'" @click.stop.prevent="toggle">
    <Icon name="heart" :size="big ? 22 : 18" :filled="state" />
    <span v-if="big">{{ state ? '已收藏' : '收藏' }}</span>
  </button>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue'
import Icon from './Icon.vue'
import { useApp } from '../stores/app'
const props = withDefaults(defineProps<{ type?: 'album' | 'person' | 'source' | 'photobook'; id: number; on?: boolean; big?: boolean }>(), { type: 'album', on: false, big: false })
const emit = defineEmits<{ change: [boolean] }>()
const app = useApp()
const state = ref(props.on)
watch(() => props.on, v => (state.value = v))
async function toggle() {
  const next = !state.value
  state.value = next
  try { await app.toggleFav(props.type, props.id, next); emit('change', next) }
  catch (e: any) { state.value = !next; app.toast(e.message, 'error') }
}
</script>
<style scoped>
.fav { display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--line); background: var(--glass); color: var(--text);
  width: 36px; height: 36px; justify-content: center; border-radius: 50%; cursor: pointer; backdrop-filter: blur(10px); transition: all .2s; }
.fav.big { width: auto; height: 44px; padding: 0 18px; border-radius: 999px; }
.fav:hover { border-color: var(--fav); }
.fav.on { color: var(--fav); border-color: rgba(212, 87, 74, .6); }
</style>
